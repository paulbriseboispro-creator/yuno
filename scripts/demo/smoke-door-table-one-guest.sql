-- Smoke ANNULÉ (RAISE 'SMOKE_OK') de 20270117110000_door_table_one_guest_per_scan.sql (après 20270117100000).
-- Joue, comme le videur démo (bouncer@womber.fr), les trois anciens chemins d'une app Pro pas à jour,
-- chacun sur une table de 3 d'une soirée démo du club womber :
--   A. ancienne app : elle marque la RÉSERVATION (deux scans du QR de réservation) ;
--   B. app de novembre : un UPDATE client sur tous les tickets de la réservation (quatre scans) ;
--   C. file hors ligne : sync_offline_scans avec le QR de la réservation (deux scans), puis un lot de
--      deux QR d'invités d'une autre table dans un seul appel (ils doivent entrer tous les deux).
-- Attendu : une personne par scan, jamais toute la table ; une notification vip_entry par personne.
DO $smoke$
DECLARE
  v_uid uuid;
  v_event uuid;
  v_zone uuid;
  v_pack uuid;
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  d uuid := gen_random_uuid();
  v_n int;
  v_rows int;
  v_res jsonb;
  v_log text := '';
  v_g1 uuid;
  v_g2 uuid;
BEGIN
  SELECT id INTO v_uid FROM auth.users WHERE email = 'bouncer@womber.fr';
  SELECT e.id INTO v_event FROM public.events e
   WHERE e.venue_id = 'womber' AND e.start_at > now() - interval '12 hours'
   ORDER BY e.start_at LIMIT 1;
  SELECT p.id, p.zone_id INTO v_pack, v_zone FROM public.table_packs p
   JOIN public.table_zones z ON z.id = p.zone_id WHERE z.venue_id = 'womber' LIMIT 1;
  IF v_uid IS NULL OR v_event IS NULL OR v_pack IS NULL THEN RAISE EXCEPTION 'démo incomplète'; END IF;

  INSERT INTO public.table_reservations (id, event_id, user_email, total_price, deposit, status, paid_at,
    pack_id, zone_id, guest_count, full_name, qr_code, payment_mode, is_guest)
  SELECT x.id, v_event, 'smoke.porte@demo.womber.fr', 800, 200, 'paid', now(),
         v_pack, v_zone, 3, x.n, 'VP-' || gen_random_uuid(), 'online', true
    FROM (VALUES (a, 'Smoke A'), (b, 'Smoke B'), (c, 'Smoke C'), (d, 'Smoke D')) x(id, n);

  -- Le videur démo, comme une requête PostgREST.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  SET LOCAL ROLE authenticated;

  -- A. Ancienne app : elle marque la réservation.
  UPDATE public.table_reservations SET entry_scanned = true, entry_scanned_at = now(), entry_scanned_by = v_uid,
         checked_in_at = now()
   WHERE id = a AND entry_scanned = false;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'A : la réservation n''a pas été marquée (%)', v_rows; END IF;
  UPDATE public.table_reservations SET entry_scanned = true WHERE id = a AND entry_scanned = false;
  SELECT count(*) FILTER (WHERE entry_scanned) INTO v_n FROM public.table_reservation_guests WHERE reservation_id = a;
  IF v_n <> 1 THEN RAISE EXCEPTION 'A : % personne(s) entrée(s), attendu 1', v_n; END IF;
  v_log := v_log || E'\nA. ancienne app, 2 scans du QR de réservation : 1 entrée (titulaire), le 2e dit « déjà scanné »';

  -- B. App de novembre : un UPDATE sur tous les tickets dehors, quatre scans.
  FOR i IN 1..4 LOOP
    UPDATE public.table_reservation_guests SET entry_scanned = true
     WHERE reservation_id = b AND entry_scanned = false;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_log := v_log || CASE WHEN i = 1 THEN E'\nB. app de novembre, 4 scans : ' ELSE ', ' END || v_rows || ' entrée';
    IF i <= 3 AND v_rows <> 1 THEN RAISE EXCEPTION 'B : scan % a fait entrer % personne(s)', i, v_rows; END IF;
    IF i = 4 AND v_rows <> 0 THEN RAISE EXCEPTION 'B : 4e scan a fait entrer % personne(s)', v_rows; END IF;
    -- Une requête PostgREST = une transaction : on oublie la clé entre deux scans.
    PERFORM set_config('yuno.tg_in_' || replace(b::text, '-', ''), '', true);
  END LOOP;

  -- C. File hors ligne d'une ancienne app : QR de la réservation, deux fois.
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  FOR i IN 1..2 LOOP
    v_res := public.sync_offline_scans(jsonb_build_array(jsonb_build_object(
      'client_id', gen_random_uuid(), 'entity_type', 'table_reservation', 'entity_id', c,
      'qr', 'x', 'scanned_at', now(), 'device_id', 'smoke', 'event_id', v_event)));
  END LOOP;
  SELECT count(*) FILTER (WHERE entry_scanned) INTO v_n FROM public.table_reservation_guests WHERE reservation_id = c;
  IF v_n <> 2 THEN RAISE EXCEPTION 'C : % personne(s) entrée(s) après 2 rejeux, attendu 2', v_n; END IF;
  v_log := v_log || E'\nC. file hors ligne, 2 scans du QR de réservation : 2 entrées';

  -- C bis. Deux QR d'invités d'une même table (D) dans un même lot : les deux entrent.
  SELECT id INTO v_g1 FROM public.table_reservation_guests WHERE reservation_id = d AND guest_number = 1;
  SELECT id INTO v_g2 FROM public.table_reservation_guests WHERE reservation_id = d AND guest_number = 2;
  v_res := public.sync_offline_scans(jsonb_build_array(
    jsonb_build_object('client_id', gen_random_uuid(), 'entity_type', 'table_guest', 'entity_id', v_g1,
      'qr', 'x', 'scanned_at', now(), 'device_id', 'smoke', 'event_id', v_event),
    jsonb_build_object('client_id', gen_random_uuid(), 'entity_type', 'table_guest', 'entity_id', v_g2,
      'qr', 'x', 'scanned_at', now(), 'device_id', 'smoke', 'event_id', v_event)));
  SELECT count(*) FILTER (WHERE entry_scanned) INTO v_n FROM public.table_reservation_guests WHERE reservation_id = d;
  IF v_n <> 2 THEN RAISE EXCEPTION 'C bis : % personne(s) de la table D entrée(s), attendu 2', v_n; END IF;
  v_log := v_log || E'\nC bis. lot hors ligne de 2 QR d''invités d''une même table : les 2 entrent';

  -- Notifications : une par personne entrée (A 1, B 3, C 2, D 2 = 8), jamais deux pour une personne.
  SELECT count(DISTINCT metadata->>'guest_id') INTO v_n FROM public.staff_notifications
   WHERE reference_id IN (a, b, c, d) AND notification_type = 'vip_entry';
  IF v_n <> 8 THEN RAISE EXCEPTION 'notifications : % personnes, attendu 8', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_notifications WHERE reference_id IN (a, b, c, d) AND notification_type = 'vip_entry'
              GROUP BY metadata->>'guest_id', venue_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'doublon de notification';
  END IF;
  v_log := v_log || E'\nServeur VIP : une notification par personne entrée, aucun doublon';

  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END
$smoke$;
