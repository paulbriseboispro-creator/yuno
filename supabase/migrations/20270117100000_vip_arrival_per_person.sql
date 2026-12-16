-- Arrivée d'une table VIP : une notification au serveur VIP PAR PERSONNE qui passe la porte (2026-12-16)
--
-- Règle de Paul : un ticket = une personne. Une table de 5 = 5 tickets (table_reservation_guests),
-- et chaque personne qui entre prévient le serveur VIP, même si toute la table arrive ensemble :
--   - le titulaire entre (premier ou non)      → « Thomas est arrivé »
--   - un invité entre (Thomas là ou pas encore) → « Un invité de Thomas est à la porte »
-- Avant : une seule « Arrivée VIP » par réservation (trigger sur table_reservations), les arrivées
-- suivantes ne prévenaient personne.
--
-- Statut : inchangé. Le premier ticket entré marque déjà la réservation arrivée
-- (door_table_guest_scan_marks_reservation) ; « installée » reste le geste du serveur.
--
-- Une notification par personne, jamais deux : un ticket ne passe à « entré » qu'une fois (mise à
-- jour conditionnelle, jamais de dé-scan, la file hors ligne ne touche que les tickets encore
-- dehors), et le trigger vérifie qu'aucune vip_entry n'existe déjà pour ce ticket (metadata.guest_id).
--
-- Textes : la base garde le français (historique) ; le push (send-push-notification, cas vip_entry)
-- et la bulle de l'app hôte rendent la langue du serveur depuis metadata.arrival.
-- Même circuit qu'avant : club de la zone + serveurs de la soirée, type vip_entry (liste blanche push
-- de trg_staff_notification_push inchangée). reference_id reste la RÉSERVATION (l'app ouvre la table).

-- 1. Une notification par ticket de table qui passe la porte.
CREATE OR REPLACE FUNCTION public.notify_vip_host_on_guest_arrival()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r        public.table_reservations%ROWTYPE;
  v_venue  text;
  v_zone   text;
  v_pack   text;
  v_holder text;
  v_kind   text;
  v_total  int;
  v_in     int;
  v_title  text;
  v_msg    text;
  v_meta   jsonb;
BEGIN
  IF NOT (NEW.entry_scanned AND NOT COALESCE(OLD.entry_scanned, false)) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO r FROM public.table_reservations WHERE id = NEW.reservation_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  SELECT z.venue_id, z.name INTO v_venue, v_zone FROM public.table_zones z WHERE z.id = r.zone_id;
  IF v_venue IS NULL THEN
    SELECT COALESCE(e.venue_id, e.partner_venue_id) INTO v_venue FROM public.events e WHERE e.id = r.event_id;
  END IF;
  IF v_venue IS NULL AND r.event_id IS NULL THEN
    RETURN NEW; -- ni club ni soirée : personne à prévenir
  END IF;

  -- Jamais deux notifications pour la même personne.
  IF EXISTS (
    SELECT 1 FROM public.staff_notifications
     WHERE reference_type = 'table_reservation' AND reference_id = r.id
       AND notification_type = 'vip_entry'
       AND metadata->>'guest_id' = NEW.id::text
  ) THEN
    RETURN NEW;
  END IF;

  SELECT p.name INTO v_pack FROM public.table_packs p WHERE p.id = r.pack_id;
  SELECT count(*)::int, count(*) FILTER (WHERE g.entry_scanned)::int
    INTO v_total, v_in
    FROM public.table_reservation_guests g WHERE g.reservation_id = r.id;

  v_holder := COALESCE(NULLIF(btrim(r.full_name), ''), 'VIP');
  v_kind := CASE WHEN NEW.guest_number <= 0 THEN 'holder' ELSE 'guest' END;
  IF v_kind = 'holder' THEN
    v_title := v_holder || ' est arrivé';
    v_msg := 'Table de ' || v_holder || ' · ' || v_in || '/' || v_total || ' entrés';
  ELSE
    v_title := 'Un invité de ' || v_holder || ' est à la porte';
    v_msg := 'Invité ' || NEW.guest_number || ' · Table de ' || v_holder || ' · ' || v_in || '/' || v_total || ' entrés';
  END IF;
  v_msg := v_msg || COALESCE(' — ' || v_zone, '');

  v_meta := jsonb_build_object(
    'arrival', v_kind,
    'guest_id', NEW.id,
    'guest_number', NEW.guest_number,
    'holder_name', v_holder,
    'guest_name', r.full_name,
    'entered', v_in,
    'total', v_total,
    'guest_count', COALESCE(r.guest_count, v_total),
    'zone_name', v_zone,
    'pack_name', v_pack,
    'deposit', COALESCE(r.deposit, 0),
    'scanned_by', NEW.entry_scanned_by
  );

  IF v_venue IS NOT NULL THEN
    INSERT INTO public.staff_notifications (
      venue_id, event_id, target_role, notification_type, title, message,
      reference_type, reference_id, priority, metadata
    ) VALUES (
      v_venue, r.event_id, 'vip_host', 'vip_entry', v_title, v_msg,
      'table_reservation', r.id, 'high', v_meta
    );
  END IF;

  -- La soirée elle-même (venue_id NULL) : soirée sans club, ou organisateur qui a ses propres serveurs VIP.
  IF r.event_id IS NOT NULL
     AND (v_venue IS NULL OR EXISTS (SELECT 1 FROM public.vip_event_host_user_ids(r.event_id))) THEN
    INSERT INTO public.staff_notifications (
      venue_id, event_id, target_role, notification_type, title, message,
      reference_type, reference_id, priority, metadata
    ) VALUES (
      NULL, r.event_id, 'vip_host', 'vip_entry', v_title, v_msg,
      'table_reservation', r.id, 'high', v_meta
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- une notification ne fait jamais échouer une entrée
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_vip_host_on_guest_arrival() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_vip_host_on_guest_arrival ON public.table_reservation_guests;
CREATE TRIGGER trg_notify_vip_host_on_guest_arrival
  AFTER UPDATE OF entry_scanned ON public.table_reservation_guests
  FOR EACH ROW WHEN (NEW.entry_scanned AND OLD.entry_scanned IS DISTINCT FROM NEW.entry_scanned)
  EXECUTE FUNCTION public.notify_vip_host_on_guest_arrival();

-- 2. La notification de la réservation se tait quand la table a des tickets d'invités (sinon doublon) :
--    elle ne reste que pour une table d'une personne (son QR est son ticket). Patch ciblé de la
--    définition VIVANTE, jamais recopiée.
DO $do$
DECLARE
  v_def text := pg_get_functiondef('public.notify_vip_host_on_arrival'::regproc);
  v_old text := $o$  IF v_venue IS NULL AND NEW.event_id IS NULL THEN
    RETURN NEW; -- ni club ni soirée : personne à prévenir
  END IF;$o$;
  v_new text := $n$  IF v_venue IS NULL AND NEW.event_id IS NULL THEN
    RETURN NEW; -- ni club ni soirée : personne à prévenir
  END IF;
  -- Table à tickets d'invités : chaque personne prévient elle-même le serveur VIP
  -- (notify_vip_host_on_guest_arrival, 16/12). Ici, seulement la table d'une personne.
  IF EXISTS (SELECT 1 FROM public.table_reservation_guests WHERE reservation_id = NEW.id) THEN
    RETURN NEW;
  END IF;$n$;
BEGIN
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'notify_vip_host_on_arrival : bloc introuvable, définition vivante différente';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;
REVOKE ALL ON FUNCTION public.notify_vip_host_on_arrival() FROM PUBLIC, anon, authenticated;
