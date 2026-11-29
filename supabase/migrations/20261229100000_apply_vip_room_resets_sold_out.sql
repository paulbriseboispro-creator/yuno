-- Vague D : appliquer une salle VIP à une soirée remet à zéro ses « Complet »
-- (events.tables_sold_out, events.sold_out_pack_ids) : ils visaient les anciennes formules.
-- Avant, seul l'écran le faisait après coup (filet de la vague C3a, retiré dans le même chantier).
-- Patch ciblé de la définition VIVANTE ; échoue si le motif attendu n'y est plus.
DO $m$
DECLARE
  v_oid oid;
  v_def text;
  v_new text;
BEGIN
  SELECT p.oid INTO v_oid FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'apply_vip_room_to_event'
     AND pg_get_function_identity_arguments(p.oid) = 'p_room_id uuid, p_event_id uuid';
  IF v_oid IS NULL THEN RAISE EXCEPTION 'apply_vip_room_to_event introuvable'; END IF;
  v_def := pg_get_functiondef(v_oid);
  IF position('sold_out_pack_ids' IN v_def) > 0 THEN
    RAISE EXCEPTION 'apply_vip_room_to_event remet déjà les Complet à zéro : migration à revoir';
  END IF;
  v_new := replace(v_def,
    E'         tables_locked_to_venue = false\n   WHERE id = p_event_id;',
    E'         tables_locked_to_venue = false,\n         tables_sold_out        = false,\n         sold_out_pack_ids      = ''{}''::uuid[]\n   WHERE id = p_event_id;');
  IF v_new = v_def THEN
    RAISE EXCEPTION 'apply_vip_room_to_event : motif du UPDATE events introuvable';
  END IF;
  EXECUTE v_new;
END
$m$;

REVOKE ALL ON FUNCTION public.apply_vip_room_to_event(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_vip_room_to_event(uuid, uuid) TO authenticated, service_role;
