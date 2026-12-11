-- Smoke de la migration 20270105100000 (troisième passe du socle VIP). ANNULÉ (RAISE EXCEPTION 'SMOKE_OK …'). Répétition :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-pass3.sql 20270105100000_vip_service_pass3.sql
-- Rôles : serveur VIP de l'organisateur (alex.door@), organisateur démo (organizer@), propriétaire du club womber.
-- Soirée « Rooftop Session » (sans club). La porte démo des push est levée DANS la transaction pour voir naître les
-- notifications (la requête d'envoi qu'elles mettent en file est annulée avec le reste).
DO $smoke$
DECLARE
  c_rooftop constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_org     constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9';
  c_host    constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5';
  c_owner   constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid();
  v_zone uuid; v_res uuid; v_res2 uuid; v_menu uuid; v_j jsonb; v_k jsonb; v_rq uuid := gen_random_uuid(); v_mid uuid;
  v_n int; v_log text := '';
BEGIN
  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  SELECT id INTO v_res FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' ORDER BY created_at LIMIT 1;
  SELECT id INTO v_res2 FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' AND id <> v_res ORDER BY created_at LIMIT 1;
  SELECT zone_id INTO v_zone FROM table_reservations WHERE id = v_res;
  IF v_res IS NULL OR v_res2 IS NULL THEN RAISE EXCEPTION 'SMOKE_SETUP données démo absentes'; END IF;
  UPDATE events SET start_at = now() - interval '1 hour', end_at = now() + interval '5 hours' WHERE id = c_rooftop;
  UPDATE table_reservations SET assigned_table_id = NULL, requested_table_id = NULL, placement_status = 'none',
         placement_adjustment = NULL, placement_adjustment_amount = NULL, vip_status = 'waiting', checked_in_at = NULL,
         entry_scanned = false, entry_scanned_at = NULL, extra_table_ids = '{}', zone_id = v_zone
   WHERE event_id = c_rooftop;
  DELETE FROM venue_floor_plans WHERE event_id = c_rooftop;
  INSERT INTO venue_floor_plans (venue_id, event_id, layout)
  VALUES (NULL, c_rooftop, jsonb_build_object('version', 2, 'tables', jsonb_build_array(
      jsonb_build_object('id', t1, 'name', 'Table 1', 'zoneId', v_zone, 'x', 10, 'y', 10, 'width', 30, 'height', 30),
      jsonb_build_object('id', t2, 'name', 'Table 2', 'zoneId', v_zone, 'x', 50, 'y', 10, 'width', 30, 'height', 30))));
  INSERT INTO vip_menu_items (event_id, name, category, price, is_active, position, hidden_from_clients)
  VALUES (c_rooftop, 'Smoke Magnum', 'champagne', 250, true, 0, true) RETURNING id INTO v_menu;
  INSERT INTO org_staff (organizer_user_id, user_id, email, display_name, role, invitation_status)
  VALUES (c_org, c_host, 'alex.door@womber.fr', 'Alex (smoke)', 'vip_host', 'accepted')
    ON CONFLICT (organizer_user_id, email, role) DO UPDATE SET invitation_status = 'accepted', user_id = EXCLUDED.user_id;
  CREATE OR REPLACE FUNCTION public.is_demo_event_id(p_event_id uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;

  -- ── 1. Engagement = prix + différence à régler sur place ─────────────────────────────────────────────────────────
  UPDATE table_reservations SET total_price = 300, placement_adjustment = 'pay_on_site', placement_adjustment_amount = 200
   WHERE id = v_res;
  UPDATE table_reservations SET total_price = 400, placement_adjustment = 'upgrade_free', placement_adjustment_amount = NULL
   WHERE id = v_res2;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  PERFORM set_config('role', 'authenticated', true);
  -- Lu par l'organisateur : depuis la passe 4, les montants ne partent qu'à qui voit l'argent (le serveur a « balance »).
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  v_j := vip_tonight(c_rooftop);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  SELECT r INTO v_k FROM jsonb_array_elements(v_j->'reservations') r WHERE r->>'id' = v_res::text;
  IF (v_k->>'commitment') IS DISTINCT FROM '500.00' AND (v_k->>'commitment')::numeric IS DISTINCT FROM 500
     OR (v_k->>'placement_adjustment_amount')::numeric IS DISTINCT FROM 200 THEN
    RAISE EXCEPTION 'SMOKE_FAIL engagement %', v_k;
  END IF;
  SELECT r INTO v_k FROM jsonb_array_elements(v_j->'reservations') r WHERE r->>'id' = v_res2::text;
  IF (v_k->>'commitment')::numeric IS DISTINCT FROM 400 THEN RAISE EXCEPTION 'SMOKE_FAIL engagement offert %', v_k; END IF;
  v_log := v_log || ' engagement=500(300+200)';

  -- ── 2. Moments ────────────────────────────────────────────────────────────────────────────────────────────────────
  PERFORM vip_install_table(v_res, gen_random_uuid(), t1::text);
  v_j := vip_save_moment(v_res, 'birthday', now() + interval '1 hour', v_rq, 'Gâteau de Léa');
  v_mid := (v_j->>'id')::uuid;
  IF v_j->>'status' <> 'scheduled' OR v_j->>'label' <> 'Gâteau de Léa' THEN RAISE EXCEPTION 'SMOKE_FAIL moment %', v_j; END IF;
  IF NOT COALESCE((vip_save_moment(v_res, 'birthday', now() + interval '1 hour', v_rq, 'Gâteau de Léa')->>'replayed')::boolean, false) THEN
    RAISE EXCEPTION 'SMOKE_FAIL rejeu du moment';
  END IF;
  v_j := vip_save_moment(v_res, 'bottle_parade', now() + interval '5 minutes', gen_random_uuid(), 'Bouteille à 1 h', v_mid);
  IF v_j->>'kind' <> 'bottle_parade' THEN RAISE EXCEPTION 'SMOKE_FAIL moment modifié %', v_j; END IF;
  BEGIN
    PERFORM vip_set_moment_status(v_mid, 'vu', gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL statut inconnu accepté';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM vip_save_moment(v_res, 'x', NULL, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL moment sans heure accepté';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  IF jsonb_array_length(vip_tonight(c_rooftop)->'moments') < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL moments absents de vip_tonight'; END IF;
  v_log := v_log || ' moments=créer+rejouer+modifier';

  -- ── 7a. Push : moment dans 10 min (balayage), arrivé non installé, appel du QR ───────────────────────────────────
  PERFORM set_config('role', 'postgres', true);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  UPDATE table_reservations SET entry_scanned = true, entry_scanned_at = now() - interval '15 minutes' WHERE id = v_res2;
  PERFORM vip_host_push_sweep();
  PERFORM vip_host_push_sweep();  -- une seule fois par fait
  SELECT count(*) INTO v_n FROM staff_notifications WHERE event_id = c_rooftop AND notification_type = 'vip_moment_soon'
     AND metadata->>'moment_id' = v_mid::text;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL push moment (% lignes)', v_n; END IF;
  SELECT count(*) INTO v_n FROM staff_notifications WHERE event_id = c_rooftop AND notification_type = 'vip_arrived_waiting'
     AND reference_id = v_res2;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL push attente (% lignes)', v_n; END IF;
  INSERT INTO vip_table_requests (event_id, reservation_id, table_id, kind, status, source, client_first_name)
  VALUES (c_rooftop, v_res, t1::text, 'call', 'open', 'client_qr', 'Léa');
  -- Le client rappelle aussitôt (premier appel traité, un seul ouvert à la fois) : pas de second push dans les 3 min.
  UPDATE vip_table_requests SET status = 'done', done_at = now() WHERE reservation_id = v_res AND kind = 'call' AND status = 'open';
  INSERT INTO vip_table_requests (event_id, reservation_id, table_id, kind, status, source, client_first_name)
  VALUES (c_rooftop, v_res, t1::text, 'call', 'open', 'client_qr', 'Léa');
  INSERT INTO vip_table_requests (event_id, reservation_id, table_id, kind, status, source, client_first_name)
  VALUES (c_rooftop, v_res, t1::text, 'bill', 'open', 'client_qr', 'Léa');
  SELECT count(*) INTO v_n FROM staff_notifications WHERE event_id = c_rooftop AND notification_type = 'vip_client_call';
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL push appel (% lignes)', v_n; END IF;
  SELECT count(*) INTO v_n FROM staff_notifications WHERE event_id = c_rooftop AND notification_type = 'vip_bill_request'
     AND reference_id = v_res AND target_role = 'vip_host';
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL push addition (% lignes)', v_n; END IF;
  SELECT count(*) INTO v_n FROM platform_notification_settings
   WHERE notification_key IN ('vip_host_call', 'vip_host_bill', 'vip_host_waiting', 'vip_host_moment') AND NOT enabled;
  IF v_n <> 4 THEN RAISE EXCEPTION 'SMOKE_FAIL registre (% clés éteintes)', v_n; END IF;
  v_log := v_log || ' push=moment+attente+appel+addition(sans_rafale, clés_éteintes)';

  -- Marquer vu, après le balayage.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_j := vip_set_moment_status(v_mid, 'done', gen_random_uuid());
  IF v_j->>'status' <> 'done' OR v_j->>'done_at' IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL moment fait %', v_j; END IF;
  v_log := v_log || ' moment_vu=ok';

  -- ── 3. Encaisser : à la table et au comptoir ─────────────────────────────────────────────────────────────────────
  v_j := vip_record_sale(c_rooftop, gen_random_uuid(), v_res,
           jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)), 50, 'Supplément sparklers', 'cash');
  IF (v_j->>'lines')::int <> 2 OR (v_j->>'total')::numeric <> 300 OR v_j->>'payment_method' <> 'cash' THEN
    RAISE EXCEPTION 'SMOKE_FAIL vente à la table %', v_j;
  END IF;
  v_rq := gen_random_uuid();
  v_j := vip_record_sale(c_rooftop, v_rq, NULL, jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 2)), NULL, NULL, 'card');
  IF NOT (v_j->>'counter')::boolean OR (v_j->>'lines')::int <> 1 OR v_j->>'reservation_id' IS NOT NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL vente au comptoir %', v_j;
  END IF;
  IF NOT COALESCE((vip_record_sale(c_rooftop, v_rq, NULL, '[]'::jsonb, 1)->>'replayed')::boolean, false) THEN
    RAISE EXCEPTION 'SMOKE_FAIL rejeu de la vente';
  END IF;
  BEGIN
    PERFORM vip_record_sale(c_rooftop, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL vente vide acceptée';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM vip_record_sale(c_rooftop, gen_random_uuid(), NULL, '[]'::jsonb, 20, NULL, 'bitcoin');
    RAISE EXCEPTION 'SMOKE_FAIL moyen de paiement inconnu accepté';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM vip_consumptions WHERE event_id = c_rooftop AND table_reservation_id IS NULL
     AND payment_method = 'card' AND total_price = 500;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL ligne de comptoir (%)', v_n; END IF;
  PERFORM set_config('role', 'authenticated', true);
  -- L'organisateur voit le comptoir dans la soirée et dans les chiffres.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  v_j := vip_tonight(c_rooftop);
  IF jsonb_array_length(v_j->'counter') <> 1 OR (v_j->'figures'->>'counter_sales')::numeric <> 500 THEN
    RAISE EXCEPTION 'SMOKE_FAIL comptoir dans la soirée % / %', v_j->'counter', v_j->'figures'->'counter_sales';
  END IF;
  SELECT r INTO v_k FROM jsonb_array_elements(v_j->'reservations') r WHERE r->>'id' = v_res::text;
  IF (v_k->>'consumed')::numeric <> 300 THEN RAISE EXCEPTION 'SMOKE_FAIL consommé de la table %', v_k->>'consumed'; END IF;
  -- Un club sans droit sur la soirée n'encaisse pas.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  BEGIN
    PERFORM vip_record_sale(c_rooftop, gen_random_uuid(), NULL, '[]'::jsonb, 20);
    RAISE EXCEPTION 'SMOKE_FAIL vente par un club étranger';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || ' encaisser=table(300)+comptoir(500,card)+rejeu+refus';

  -- ── 4. Numéros de table uniques à l'enregistrement ───────────────────────────────────────────────────────────────
  PERFORM set_config('role', 'postgres', true);
  BEGIN
    PERFORM vip_plan_check(jsonb_build_object('tables', jsonb_build_array(
      jsonb_build_object('id', gen_random_uuid(), 'name', 'Table 1'),
      jsonb_build_object('id', gen_random_uuid(), 'name', 'T', 'number', ' 1 '))));
    RAISE EXCEPTION 'SMOKE_FAIL numéros en double acceptés';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'vip_plan_invalid:duplicate_number:1' THEN RAISE EXCEPTION 'SMOKE_FAIL code %', SQLERRM; END IF;
  END;
  PERFORM vip_plan_check(jsonb_build_object('tables', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'name', 'Table 1'),
    jsonb_build_object('id', gen_random_uuid(), 'name', 'Table 2'),
    jsonb_build_object('id', gen_random_uuid(), 'name', 'G1'))));
  -- Un plan existant en double reste lisible.
  IF jsonb_array_length(_vip_event_layout('86e2e679-d458-42b5-9efe-3febcfccecb3')->'tables') < 2 THEN
    RAISE EXCEPTION 'SMOKE_FAIL plan existant illisible';
  END IF;
  v_log := v_log || ' numéros=doublon_refusé(code)+lecture_ok';

  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END;
$smoke$;
