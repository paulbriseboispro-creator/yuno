-- Tables VIP, corrections avant publication (12/12). Additive : trois fonctions réécrites à signature identique
-- (droits inchangés), depuis leur définition en prod du 12/12.
--  1. vip_open_walkin : sans l'accès à l'argent (_vip_sees_money), une table ouverte sans réservation l'est au
--     minimum de sa catégorie ou d'une formule active du club, jamais « sans minimum » ni « autre montant »
--     (refus 'vip_minimum_not_allowed'). Une table bloquée peut toujours être ouverte (choix de l'écran, signalé).
--  2. vip_set_extra_table : une table bloquée pour la soirée (vip_table_blocks ou plan) ne se prend pas en table
--     voisine (refus 'vip_table_blocked').
--  3. vip_qr_open : rend aussi l'identifiant de la table (le scan du serveur la retrouve par id, plus par numéro).
-- Smoke annulé : scripts/demo/smoke-vip-walkin-extra-guards.sql

CREATE OR REPLACE FUNCTION public.vip_open_walkin(p_event_id uuid, p_table_id text, p_first_name text, p_last_name text, p_guest_count integer, p_request_id uuid, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_zone_id uuid DEFAULT NULL::uuid, p_pack_id uuid DEFAULT NULL::uuid, p_total_price numeric DEFAULT 0, p_minimum_spend numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_prev jsonb;
  v_zone uuid := p_zone_id;
  v_id uuid;
  v_s public.vip_table_sessions%ROWTYPE;
  v_res jsonb;
  v_allowed numeric[];
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'walkin');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF char_length(btrim(COALESCE(p_first_name, ''))) NOT BETWEEN 1 AND 40
     OR char_length(btrim(COALESCE(p_last_name, ''))) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'vip_walkin_invalid:name' USING ERRCODE = '22023';
  END IF;
  IF p_guest_count IS NULL OR p_guest_count NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'vip_walkin_invalid:guests' USING ERRCODE = '22023';
  END IF;
  IF p_table_id IS NULL OR p_table_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;
  IF v_zone IS NULL THEN
    SELECT NULLIF(t->>'zoneId', '')::uuid INTO v_zone
      FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
     WHERE t->>'id' = p_table_id;
  END IF;
  IF v_zone IS NULL THEN RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009'; END IF;
  IF NOT public._can_manage_table_reservation(auth.uid(), p_event_id, v_zone, true) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  -- 20270109 : sans l'accès à l'argent, on ouvre au minimum de la catégorie ou d'une formule du club, rien d'autre
  -- (ni « sans minimum », ni « autre montant »). Le montant demandé doit aussi être le prix total.
  IF NOT public._vip_sees_money(auth.uid(), p_event_id) THEN
    SELECT array_agg(DISTINCT v) INTO v_allowed FROM (
      SELECT COALESCE(NULLIF(tp.minimum_spend, 0), tp.base_price, 0)::numeric AS v
        FROM public.table_packs tp WHERE tp.zone_id = v_zone AND tp.is_active
      UNION ALL
      SELECT z.price::numeric FROM public.table_zones z WHERE z.id = v_zone AND z.price IS NOT NULL
    ) x WHERE v IS NOT NULL;
    -- Une catégorie sans aucun prix : son minimum est 0.
    IF v_allowed IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(v_allowed) a WHERE a > 0) THEN
      v_allowed := array_append(COALESCE(v_allowed, '{}'::numeric[]), 0::numeric);
    END IF;
    IF p_minimum_spend IS NULL OR p_total_price IS DISTINCT FROM p_minimum_spend
       OR NOT (p_minimum_spend = ANY (v_allowed)) THEN
      RAISE EXCEPTION 'vip_minimum_not_allowed' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_id := public.create_manual_table_reservation(
    p_event_id, v_zone, btrim(p_first_name) || ' ' || btrim(p_last_name), p_phone, p_email, p_guest_count,
    p_total_price, p_minimum_spend, p_table_id::uuid, NULL, false, false, p_pack_id);
  -- Le nom vit dans full_name (« Prénom Nom ») : les colonnes d'identité restent fermées au serveur
  -- (enforce_vip_host_reservation_columns). Seule l'arrivée, champ de service, s'écrit ici.
  UPDATE public.table_reservations SET vip_status = 'active', checked_in_at = COALESCE(checked_in_at, now()) WHERE id = v_id;
  v_s := public._vip_open_session(v_id);
  PERFORM public._vip_log(p_event_id, 'walkin', 'staff', v_id, p_table_id, NULL, jsonb_build_object('guests', p_guest_count));
  v_res := jsonb_build_object('reservation_id', v_id, 'table_id', p_table_id,
                              'table_label', public._vip_table_label(p_event_id, p_table_id),
                              'session_id', v_s.id, 'code', v_s.code);
  RETURN public._vip_gesture_end(p_request_id, 'walkin', v_res);
END;
$function$;

CREATE OR REPLACE FUNCTION public.vip_set_extra_table(p_reservation_id uuid, p_table_id text, p_on boolean, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_kind text := CASE WHEN p_on THEN 'combine' ELSE 'uncombine' END;
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_extras text[];
  v_changed boolean := false;
  v_res jsonb;
BEGIN
  IF p_on IS NULL THEN RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023'; END IF;
  v_prev := public._vip_gesture_begin(p_request_id, v_kind);
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF p_table_id IS NULL OR p_table_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF NOT public._vip_resa_live(r.status, r.created_at, r.vip_status) OR r.status NOT IN ('paid', 'confirmed') THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  IF r.assigned_table_id IS NULL THEN
    RAISE EXCEPTION 'table_required' USING ERRCODE = '22023';
  END IF;
  IF r.assigned_table_id::text = lower(p_table_id) THEN
    RAISE EXCEPTION 'table_is_main' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(public._vip_event_layout(r.event_id)->'tables', '[]'::jsonb)) t
                  WHERE t->>'id' = lower(p_table_id)) THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;

  IF p_on THEN
    IF NOT lower(p_table_id) = ANY (r.extra_table_ids) THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(r.event_id::text || ':' || lower(p_table_id), 0));
      IF public._vip_table_holder(r.event_id, lower(p_table_id), r.id) IS NOT NULL THEN
        RAISE EXCEPTION 'table_taken' USING ERRCODE = 'YU007';
      END IF;
      -- 20270109 : une table bloquée pour la soirée ne se prend pas en table voisine.
      IF public._vip_table_is_blocked(r.event_id, lower(p_table_id)) THEN
        RAISE EXCEPTION 'vip_table_blocked' USING ERRCODE = '22023';
      END IF;
      UPDATE public.table_reservations SET extra_table_ids = array_append(extra_table_ids, lower(p_table_id))
       WHERE id = r.id;
      v_changed := true;
    END IF;
  ELSIF lower(p_table_id) = ANY (r.extra_table_ids) THEN
    UPDATE public.table_reservations SET extra_table_ids = array_remove(extra_table_ids, lower(p_table_id))
     WHERE id = r.id;
    v_changed := true;
  END IF;

  SELECT extra_table_ids INTO v_extras FROM public.table_reservations WHERE id = r.id;
  IF v_changed THEN
    PERFORM public._vip_log(r.event_id, CASE WHEN p_on THEN 'combined' ELSE 'uncombined' END, 'staff', r.id,
                            lower(p_table_id), NULL,
                            jsonb_build_object('main_table_id', r.assigned_table_id,
                                               'main_label', public._vip_table_label(r.event_id, r.assigned_table_id::text)));
  END IF;
  v_res := jsonb_build_object(
    'reservation_id', r.id, 'table_id', r.assigned_table_id,
    'table_label', public._vip_table_label(r.event_id, r.assigned_table_id::text),
    'extra_table_ids', to_jsonb(v_extras),
    'extra_tables', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x, 'label', public._vip_table_label(r.event_id, x)))
                                FROM unnest(v_extras) x), '[]'::jsonb),
    'changed', v_changed);
  RETURN public._vip_gesture_end(p_request_id, v_kind, v_res);
END;
$function$;

CREATE OR REPLACE FUNCTION public.vip_qr_open(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v record;
  e record;
  v_layout jsonb;
  v_table jsonb;
  v_zone record;
BEGIN
  SELECT * INTO v FROM public._vip_qr_resolve(p_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_qr'); END IF;
  IF v.event_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'event', NULL,
      'host_name', (SELECT name FROM public.venues WHERE id = v.venue_id), 'menu', '[]'::jsonb, 'can_order', false);
  END IF;
  SELECT ev.id, ev.title, ev.start_at, COALESCE(vn.name, op.display_name) AS host_name,
         COALESCE(ev.venue_id, ev.partner_venue_id) AS club
    INTO e
    FROM public.events ev
    LEFT JOIN public.venues vn ON vn.id = COALESCE(ev.venue_id, ev.partner_venue_id)
    LEFT JOIN public.organizer_profiles op ON op.user_id = ev.organizer_user_id
   WHERE ev.id = v.event_id;
  v_layout := public._vip_event_layout(v.event_id);
  SELECT t INTO v_table FROM jsonb_array_elements(COALESCE(v_layout->'tables', '[]'::jsonb)) t WHERE t->>'id' = v.table_id;
  SELECT z.name, z.color INTO v_zone FROM public.table_zones z WHERE z.id = NULLIF(v_table->>'zoneId', '')::uuid;
  RETURN jsonb_build_object(
    'ok', true,
    'host_name', e.host_name,
    'event', jsonb_build_object('id', e.id, 'title', e.title, 'start_at', e.start_at),
    'table', jsonb_build_object('id', v.table_id, 'label', COALESCE(NULLIF(v_table->>'number', ''), v_table->>'name'),
                                'category', v_zone.name, 'color', v_zone.color),
    'menu', public.get_table_menu(v.event_id),
    'qr_ordering', public._vip_qr_ordering_open(v.event_id),
    'table_open', v.session_id IS NOT NULL,
    'can_order', v.session_id IS NOT NULL AND public._vip_qr_ordering_open(v.event_id));
END;
$function$;
