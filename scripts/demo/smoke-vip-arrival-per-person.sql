-- Smoke ANNULÉ (RAISE 'SMOKE_OK') de 20270117100000_vip_arrival_per_person.sql.
-- Rejouer : node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-arrival-per-person.sql \
--             supabase/migrations/20270117100000_vip_arrival_per_person.sql
-- Table de 3 sur une soirée démo (club womber) : l'Invité 2 entre AVANT le titulaire, puis le
-- titulaire, un scan répété, puis l'Invité 1. Attendu : une vip_entry par personne, jamais deux,
-- réservation « arrivée » au premier entré. Plus une table d'une personne : l'ancienne notification.
DO $smoke$
DECLARE
  v_event uuid;
  v_res uuid := gen_random_uuid();
  v_solo uuid := gen_random_uuid();
  v_zone uuid;
  v_pack uuid;
  v_n int;
  v_rows int;
  v_checked timestamptz;
  v_log text := '';
  v_titles text;
BEGIN
  SELECT e.id INTO v_event FROM public.events e
   WHERE e.venue_id = 'womber' AND e.start_at > now() - interval '12 hours'
   ORDER BY e.start_at LIMIT 1;
  SELECT p.id, p.zone_id INTO v_pack, v_zone FROM public.table_packs p
   JOIN public.table_zones z ON z.id = p.zone_id WHERE z.venue_id = 'womber' LIMIT 1;
  IF v_event IS NULL OR v_pack IS NULL THEN RAISE EXCEPTION 'pas de soirée / formule démo'; END IF;

  INSERT INTO public.table_reservations (id, event_id, user_email, total_price, deposit, status, paid_at,
    pack_id, zone_id, guest_count, full_name, qr_code, payment_mode, is_guest)
  VALUES (v_res, v_event, 'smoke.arrivee@demo.womber.fr', 800, 200, 'paid', now(),
    v_pack, v_zone, 3, 'Thomas Smoke', 'VP-' || gen_random_uuid(), 'online', true);
  SELECT count(*) INTO v_n FROM public.table_reservation_guests WHERE reservation_id = v_res;
  IF v_n <> 3 THEN RAISE EXCEPTION 'tickets attendus 3, vus %', v_n; END IF;

  -- 1. L'Invité 2 entre en premier.
  UPDATE public.table_reservation_guests SET entry_scanned = true
   WHERE reservation_id = v_res AND guest_number = 2 AND NOT entry_scanned;
  SELECT checked_in_at INTO v_checked FROM public.table_reservations WHERE id = v_res;
  IF v_checked IS NULL THEN RAISE EXCEPTION 'réservation pas arrivée au premier entré'; END IF;
  SELECT count(DISTINCT metadata->>'guest_id') INTO v_n FROM public.staff_notifications
   WHERE reference_id = v_res AND notification_type = 'vip_entry';
  IF v_n <> 1 THEN RAISE EXCEPTION 'après Invité 2 : % personne(s) notifiée(s)', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_notifications WHERE reference_id = v_res
               AND notification_type = 'vip_entry' AND metadata->>'guest_id' IS NULL) THEN
    RAISE EXCEPTION 'ancienne notification de réservation émise en doublon';
  END IF;

  -- 2. Le titulaire arrive, puis son QR est rescanné (0 ligne : rien de plus).
  UPDATE public.table_reservation_guests SET entry_scanned = true
   WHERE reservation_id = v_res AND guest_number = 0 AND NOT entry_scanned;
  UPDATE public.table_reservation_guests SET entry_scanned = true
   WHERE reservation_id = v_res AND guest_number = 0 AND NOT entry_scanned;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'un ticket entré a pu re-entrer'; END IF;

  -- 3. L'Invité 1 arrive en retard.
  UPDATE public.table_reservation_guests SET entry_scanned = true
   WHERE reservation_id = v_res AND guest_number = 1 AND NOT entry_scanned;

  SELECT count(DISTINCT metadata->>'guest_id') INTO v_n FROM public.staff_notifications
   WHERE reference_id = v_res AND notification_type = 'vip_entry';
  IF v_n <> 3 THEN RAISE EXCEPTION 'attendu 3 personnes notifiées, vu %', v_n; END IF;
  -- Jamais deux notifications pour une même personne et un même destinataire (club / soirée).
  IF EXISTS (SELECT 1 FROM public.staff_notifications WHERE reference_id = v_res AND notification_type = 'vip_entry'
              GROUP BY metadata->>'guest_id', venue_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'doublon de notification';
  END IF;
  SELECT string_agg(title || ' | ' || message, E'\n' ORDER BY created_at, (metadata->>'guest_number')::int)
    INTO v_titles
    FROM (SELECT DISTINCT ON (metadata->>'guest_id') * FROM public.staff_notifications
           WHERE reference_id = v_res AND notification_type = 'vip_entry'
           ORDER BY metadata->>'guest_id', created_at) x;
  v_log := v_log || E'\nTable de 3 (Invité 2, titulaire, rescan, Invité 1) :\n' || v_titles;

  -- 4. Table d'une personne : son QR est son ticket, l'ancienne « Arrivée VIP » reste.
  INSERT INTO public.table_reservations (id, event_id, user_email, total_price, deposit, status, paid_at,
    pack_id, zone_id, guest_count, full_name, qr_code, payment_mode, is_guest)
  VALUES (v_solo, v_event, 'smoke.solo@demo.womber.fr', 300, 100, 'paid', now(),
    v_pack, v_zone, 1, 'Solo Smoke', 'VP-' || gen_random_uuid(), 'online', true);
  UPDATE public.table_reservations SET entry_scanned = true WHERE id = v_solo;
  SELECT count(*) INTO v_n FROM public.staff_notifications
   WHERE reference_id = v_solo AND notification_type = 'vip_entry' AND venue_id = 'womber';
  IF v_n <> 1 THEN RAISE EXCEPTION 'table d''une personne : % notification(s) club', v_n; END IF;
  v_log := v_log || E'\nTable d''une personne : 1 « ' ||
    (SELECT title FROM public.staff_notifications WHERE reference_id = v_solo LIMIT 1) || ' »';

  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END
$smoke$;
