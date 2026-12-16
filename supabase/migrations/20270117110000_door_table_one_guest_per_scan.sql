-- Porte : le QR de la RÉSERVATION d'une table fait entrer UNE personne par scan, AUSSI pour les
-- anciennes versions de l'app Pro (2026-12-16)
--
-- Règle de Paul : un ticket = une personne, « vrai dès maintenant ». L'app à jour (branche
-- porte-table-une-personne) fait entrer la prochaine personne encore dehors, une par scan. Mais les
-- apps Pro déjà installées, et les scans hors ligne qu'elles ont mis en file, font encore entrer toute
-- la table d'un coup par trois chemins. Même modèle que 20261218100000 (billet entier, 18/11) :
--
-- 1. Ancienne app (avant les tickets d'invités) : elle marque la RÉSERVATION ; le trigger
--    door_table_scan_consumes_guests faisait entrer tous les tickets → une seule personne, la
--    prochaine dehors (titulaire d'abord). Son scan suivant dit « déjà scanné » : les autres
--    entrent avec leur propre QR.
-- 2. App de novembre (enterRemainingTableGuests) : un seul UPDATE client sur tous les tickets d'une
--    réservation → le trigger guard_table_guest_one_per_scan ne laisse entrer qu'UN ticket par
--    réservation et par requête client (les autres lignes sont laissées telles quelles, sans erreur).
--    L'app voit « 1 entré » ; le scan suivant fait entrer la personne suivante. L'ordre n'est pas
--    garanti sur ce vieux chemin (Postgres traite les lignes dans l'ordre qu'il veut) : c'est le
--    compte qui est juste, une personne par scan.
--    Ne vise QUE les requêtes d'un client (current_user = authenticated) : les fonctions SECURITY
--    DEFINER (sync_offline_scans qui rejoue plusieurs QR d'invités d'une même table dans une seule
--    transaction, les triggers) ne sont jamais freinées.
-- 3. sync_offline_scans, branche 'table_reservation' (file hors ligne d'une ancienne app) : une
--    personne. Patch ciblé de la définition VIVANTE, jamais recopiée.
--
-- La notification au serveur VIP suit (une par personne, 20270117100000) : rien à faire ici.

-- 1. Réservation marquée directement : une seule personne entre.
CREATE OR REPLACE FUNCTION public.door_table_scan_consumes_guests()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (COALESCE(NEW.entry_scanned, false) AND NOT COALESCE(OLD.entry_scanned, false)) THEN
    RETURN NEW;
  END IF;
  -- Un ticket déjà entré avec son QR a marqué la réservation : rien d'autre à faire.
  IF EXISTS (
    SELECT 1 FROM public.table_reservation_guests
     WHERE reservation_id = NEW.id AND entry_scanned
  ) THEN
    RETURN NEW;
  END IF;
  -- Réservation marquée directement (ancienne app) : UNE personne, la prochaine dehors.
  UPDATE public.table_reservation_guests
     SET entry_scanned = true,
         entry_scanned_at = COALESCE(NEW.entry_scanned_at, now()),
         entry_scanned_by = NEW.entry_scanned_by
   WHERE id = (
     SELECT g.id FROM public.table_reservation_guests g
      WHERE g.reservation_id = NEW.id AND NOT g.entry_scanned
      ORDER BY g.guest_number
      LIMIT 1
   );
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.door_table_scan_consumes_guests() FROM PUBLIC, anon, authenticated;

-- 2. Une requête client ne fait entrer qu'UN ticket par réservation.
CREATE OR REPLACE FUNCTION public.guard_table_guest_one_per_scan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_key text;
BEGIN
  -- Seulement l'entrée d'une personne, demandée directement par un client (jamais une fonction serveur).
  IF current_user <> 'authenticated'
     OR NOT (NEW.entry_scanned AND NOT COALESCE(OLD.entry_scanned, false)) THEN
    RETURN NEW;
  END IF;
  -- Une requête PostgREST = une transaction : la clé vit le temps de la requête.
  v_key := 'yuno.tg_in_' || replace(NEW.reservation_id::text, '-', '');
  IF current_setting(v_key, true) = '1' THEN
    RETURN NULL; -- une personne de cette table est déjà entrée par cette requête : ligne laissée telle quelle
  END IF;
  PERFORM set_config(v_key, '1', true);
  RETURN NEW;
END;
$function$;
-- Trigger SECURITY INVOKER qui discrimine sur current_user : il ne doit JAMAIS devenir DEFINER
-- (il s'exécuterait sous son propriétaire et ne verrait plus le client).
REVOKE ALL ON FUNCTION public.guard_table_guest_one_per_scan() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_aa_guard_table_guest_one_per_scan ON public.table_reservation_guests;
CREATE TRIGGER trg_aa_guard_table_guest_one_per_scan
  BEFORE UPDATE OF entry_scanned ON public.table_reservation_guests
  FOR EACH ROW EXECUTE FUNCTION public.guard_table_guest_one_per_scan();

-- 3. sync_offline_scans : le QR de la réservation rejoué depuis une file hors ligne → une personne.
DO $do$
DECLARE
  v_def text := pg_get_functiondef('public.sync_offline_scans'::regproc);
  v_old text := $o$        UPDATE table_reservation_guests g
           SET entry_scanned = true, entry_scanned_at = v_ts, entry_scanned_by = v_uid
          FROM table_reservations tr
         WHERE g.reservation_id = v_id AND tr.id = g.reservation_id
           AND tr.event_id = v_event_id AND tr.status = 'paid'
           AND NOT g.entry_scanned;$o$;
  v_new text := $n$        -- Une seule personne par scan du QR de la table (16/12), titulaire d'abord.
        UPDATE table_reservation_guests g
           SET entry_scanned = true, entry_scanned_at = v_ts, entry_scanned_by = v_uid
          FROM table_reservations tr
         WHERE tr.id = g.reservation_id AND tr.event_id = v_event_id AND tr.status = 'paid'
           AND g.id = (
             SELECT g2.id FROM table_reservation_guests g2
              WHERE g2.reservation_id = v_id AND NOT g2.entry_scanned
              ORDER BY g2.guest_number
              LIMIT 1
           );$n$;
BEGIN
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'sync_offline_scans : bloc table introuvable, définition vivante différente';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;
