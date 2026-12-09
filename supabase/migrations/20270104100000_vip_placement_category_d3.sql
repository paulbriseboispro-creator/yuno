-- Règle D3 sur un plan où une table n'a qu'une CATÉGORIE (docs/audit/2026-11-24-tables-vip/DECISIONS.md) :
--   « Libre dans la même formule. Vers une autre : le pro choisit surclassement offert ou différence à régler sur place
--     (affiché sur la résa et dans l'e-mail). Jamais de nouveau débit en ligne. »
-- vip_set_table_placement n'exigeait l'ajustement que si la table du plan portait un packId différent de la formule de la
-- réservation. Les tables du nouveau plan (numéro + catégorie) et celles du club démo n'ont qu'un zoneId : un déplacement
-- vers une autre catégorie passait sans ajustement, placement_adjustment restait NULL, ni l'écran ni l'e-mail ne le disaient.
--
-- Correctif : table SANS packId → on compare son zoneId à la catégorie (zone_id) de la réservation ; catégorie différente
-- = changement de formule (formule cible : _vip_zone_default_pack), p_adjustment exigé comme aujourd'hui
-- (formula_change_requires_adjustment YU005 ; 'upgrade_free' | 'pay_on_site' + montant), mêmes colonnes écrites
-- (placement_adjustment, placement_adjustment_amount), donc même affichage et même e-mail (send-vip-confirmation).
-- Le sens du prix ne compte pas (D3 ne distingue pas) : vers une catégorie moins chère, le pro choisit aussi
-- (« surclassement offert » sans montant, ou une différence de 0 €). Même catégorie : libre. Table avec packId : inchangé.
-- vip_install_table passe par vip_set_table_placement : couvert. vip_open_walkin crée une réservation dans la catégorie
-- choisie (pas un déplacement) : non concerné. Patch ciblé de la définition VIVANTE (pas de recopie).

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION pg_temp.vip_patch(p_fn regprocedure, p_pairs text[])
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text := pg_get_functiondef(p_fn);
  i int;
BEGIN
  FOR i IN 1 .. array_length(p_pairs, 1) BY 2 LOOP
    IF position(p_pairs[i] IN v_def) = 0 THEN
      RAISE EXCEPTION 'vip_patch: texte introuvable dans % : %', p_fn, left(p_pairs[i], 80);
    END IF;
    v_def := replace(v_def, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v_def;
END;
$$;

SELECT pg_temp.vip_patch('public.vip_set_table_placement(uuid, text, text, text, numeric, text)'::regprocedure, ARRAY[
'    v_needs_adjustment := v_bound IS NOT NULL;
  END IF;
',
'    v_needs_adjustment := v_bound IS NOT NULL;
  END IF;
  -- D3 par catégorie (20270104100000) : table sans formule liée, d''une autre catégorie que la réservation = changement
  -- de formule (formule cible : _vip_zone_default_pack de sa catégorie). Même catégorie, ou table sans catégorie : libre.
  IF NOT v_needs_adjustment
     AND NULLIF(v_table->>''packId'', '''') IS NULL
     AND r.zone_id IS NOT NULL
     AND COALESCE(v_table->>''zoneId'', '''') ~* ''^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$''
     AND (v_table->>''zoneId'')::uuid <> r.zone_id THEN
    v_needs_adjustment := true;
  END IF;
']);

-- ── 2. Ajout à l'avance : la réservation naît EN ATTENTE ──────────────────────────────────────────────────────────────
-- create_manual_table_reservation pose vip_status = 'active' (« installée ») : c'est voulu par ses appelants actuels
-- (ancienne Console ManualReservationDialog, ancienne app hôte, vip_open_walkin), qui ne changent pas. La nouvelle Console
-- (Réservations › Ajouter) passe par vip_add_reservation : même contrôle (droits, catégorie, formule, jauge, table libre,
-- tables voisines comprises), puis le client est remis « en attente » : placé si une table est donnée, à placer sinon. Il
-- ne devient « installé » que par vip_install_table (qui crée le code) ; un client sans réservation ouvert sur place
-- reste vip_open_walkin.
-- Rend {reservation_id, table_id, table_label, zone_id, vip_status: 'waiting', placement_status, reference_code,
-- [replayed]}. Erreurs : celles de create_manual_table_reservation (not authenticated / forbidden 42501, zone not found
-- P0002, guest_count_out_of_range YU011, email_required 22023 si confirmation demandée, zone pleine 23514, table_not_found
-- 23503, « Cette table est déjà prise. » 23505, pack_not_in_event / pack_not_in_zone 22023), plus table_unknown YU009
-- (id de table illisible ou catégorie introuvable), vip_add_invalid:name 22023, request_id_* 22023.
CREATE OR REPLACE FUNCTION public.vip_add_reservation(
  p_event_id uuid, p_full_name text, p_guest_count integer, p_request_id uuid,
  p_zone_id uuid DEFAULT NULL, p_table_id text DEFAULT NULL, p_phone text DEFAULT NULL, p_email text DEFAULT NULL,
  p_pack_id uuid DEFAULT NULL, p_total_price numeric DEFAULT 0, p_minimum_spend numeric DEFAULT 0,
  p_remarks text DEFAULT NULL, p_send_confirmation boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  v_zone uuid := p_zone_id;
  v_table text := NULLIF(btrim(COALESCE(p_table_id, '')), '');
  v_id uuid;
  r public.table_reservations%ROWTYPE;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'add');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF char_length(btrim(COALESCE(p_full_name, ''))) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'vip_add_invalid:name' USING ERRCODE = '22023';
  END IF;
  IF v_table IS NOT NULL AND v_table !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;
  -- Catégorie : celle donnée, sinon celle de la table choisie sur le plan.
  IF v_zone IS NULL AND v_table IS NOT NULL THEN
    SELECT NULLIF(t->>'zoneId', '')::uuid INTO v_zone
      FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
     WHERE t->>'id' = lower(v_table);
  END IF;
  IF v_zone IS NULL THEN RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009'; END IF;

  v_id := public.create_manual_table_reservation(
    p_event_id, v_zone, btrim(p_full_name), p_phone, p_email, p_guest_count, p_total_price, p_minimum_spend,
    lower(v_table)::uuid, p_remarks, false, COALESCE(p_send_confirmation, false), p_pack_id);
  -- En attente : vip_status est un champ de service (ouvert au serveur VIP), checked_in_at n'a jamais été posé.
  UPDATE public.table_reservations SET vip_status = 'waiting' WHERE id = v_id RETURNING * INTO r;

  PERFORM public._vip_log(p_event_id, 'added', 'staff', v_id, r.assigned_table_id::text, NULL,
                          jsonb_build_object('guests', r.guest_count));
  v_res := jsonb_build_object('reservation_id', v_id, 'table_id', r.assigned_table_id,
                              'table_label', CASE WHEN r.assigned_table_id IS NOT NULL
                                                  THEN public._vip_table_label(p_event_id, r.assigned_table_id::text) END,
                              'zone_id', r.zone_id, 'vip_status', r.vip_status, 'placement_status', r.placement_status,
                              'reference_code', r.reference_code);
  RETURN public._vip_gesture_end(p_request_id, 'add', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_add_reservation(uuid, text, integer, uuid, uuid, text, text, text, uuid, numeric, numeric, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_add_reservation(uuid, text, integer, uuid, uuid, text, text, text, uuid, numeric, numeric, text, boolean) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
