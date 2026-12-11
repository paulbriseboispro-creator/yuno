-- Smoke du socle Tables VIP (migrations 20270102100000 → 130000, après S1 20270101100000).
-- ANNULÉ : tout finit par RAISE EXCEPTION 'SMOKE_OK …'. Répétition :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-socle.sql 20270101100000_vip_host_event_scope.sql \
--     20270102100000_vip_categories_plan.sql 20270102110000_vip_service_gestures.sql 20270102120000_vip_table_qr.sql \
--     20270102130000_vip_reads.sql
-- Rôles : organisateur démo (organizer@), serveur VIP de l'organisateur (alex.door@, poste org_staff), client ANONYME du QR,
-- propriétaire du club womber. Soirées : « Rooftop Session » (sans club) et « Nuit de l'Asso » (autre organisation).
DO $smoke$
DECLARE
  c_rooftop  constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_other    constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000b1';
  c_org      constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9'; -- organizer@womber.fr
  c_host     constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5'; -- alex.door@womber.fr
  c_owner    constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72'; -- propriétaire de womber
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid();
  v_zone uuid; v_res1 uuid; v_other_res uuid; v_menu uuid; v_hidden uuid; v_mixer uuid;
  v_j jsonb; v_k jsonb; v_code text; v_token text; v_client text; v_order uuid; v_order2 uuid; v_req uuid;
  v_rq uuid := gen_random_uuid(); v_plan_at timestamptz; v_saved uuid; v_cat jsonb; v_n int; v_log text := '';
  v_err text;
BEGIN
  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  SELECT id INTO v_zone FROM table_zones WHERE event_id = c_rooftop ORDER BY name LIMIT 1;
  SELECT id INTO v_res1 FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' AND zone_id = v_zone ORDER BY created_at LIMIT 1;
  IF v_res1 IS NULL THEN
    SELECT id INTO v_res1 FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' ORDER BY created_at LIMIT 1;
    SELECT zone_id INTO v_zone FROM table_reservations WHERE id = v_res1;
  END IF;
  SELECT id INTO v_other_res FROM table_reservations WHERE event_id = c_other AND status = 'paid' LIMIT 1;
  IF v_zone IS NULL OR v_res1 IS NULL OR v_other_res IS NULL THEN
    RAISE EXCEPTION 'SMOKE_SETUP données démo absentes (zone %, res %, other %)', v_zone, v_res1, v_other_res;
  END IF;
  UPDATE events SET start_at = now() - interval '1 hour', end_at = now() + interval '5 hours', vip_qr_ordering_enabled = true
   WHERE id = c_rooftop;
  UPDATE table_reservations SET assigned_table_id = NULL, requested_table_id = NULL, placement_status = 'none',
         vip_status = 'waiting', checked_in_at = NULL, total_price = 600
   WHERE id = v_res1;
  DELETE FROM venue_floor_plans WHERE event_id = c_rooftop;  -- la soirée démo peut déjà porter un plan (annulé avec le reste)
  INSERT INTO venue_floor_plans (venue_id, event_id, layout)
  VALUES (NULL, c_rooftop, jsonb_build_object('version', 2, 'canvas', jsonb_build_object('width', 600, 'height', 400),
    'walls', jsonb_build_array(jsonb_build_object('id', 'w1', 'points', '[[0,0],[600,0],[600,400]]'::jsonb)),
    'elements', jsonb_build_array(jsonb_build_object('id', 'e1', 'kind', 'dj', 'x', 300, 'y', 20, 'width', 60, 'height', 30, 'rotation', 37)),
    'tables', jsonb_build_array(
      jsonb_build_object('id', t1, 'name', 'Table 1', 'number', '1', 'zoneId', v_zone, 'x', 10, 'y', 10, 'width', 30, 'height', 30, 'shape', 'round', 'capacity', 6),
      jsonb_build_object('id', t2, 'name', 'Table 2', 'number', '2', 'zoneId', v_zone, 'x', 60, 'y', 10, 'width', 30, 'height', 30, 'shape', 'square', 'capacity', 6),
      jsonb_build_object('id', t3, 'name', 'Table 3', 'number', '3', 'zoneId', v_zone, 'x', 110, 'y', 10, 'width', 30, 'height', 30, 'capacity', 6))));
  INSERT INTO vip_menu_items (event_id, name, category, price, is_active, position)
  VALUES (c_rooftop, 'Smoke Champagne', 'champagne', 120, true, 0) RETURNING id INTO v_menu;
  INSERT INTO vip_menu_items (event_id, name, category, price, is_active, position, hidden_from_clients)
  VALUES (c_rooftop, 'Smoke Réserve', 'champagne', 900, true, 1, true) RETURNING id INTO v_hidden;
  INSERT INTO org_staff (organizer_user_id, user_id, email, display_name, role, invitation_status)
  VALUES (c_org, c_host, 'alex.door@womber.fr', 'Alex (smoke)', 'vip_host', 'accepted')
    ON CONFLICT (organizer_user_id, email, role) DO UPDATE SET invitation_status = 'accepted', user_id = EXCLUDED.user_id;

  -- ── 1. Organisateur : catégories, tarifs, blocage, plan, QR, carte ───────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  PERFORM set_config('role', 'authenticated', true);

  v_cat := vip_categories(NULL, c_rooftop);
  IF jsonb_array_length(v_cat) < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL aucune catégorie lue'; END IF;
  v_j := vip_save_category(NULL, c_rooftop, NULL, 'Smoke Ultra', '#F59E0B', 10, 1500, 'deposit', 500);
  v_k := vip_categories(NULL, c_rooftop);
  SELECT c INTO v_k FROM jsonb_array_elements(v_k) c WHERE c->>'zone_id' = v_j->>'zone_id';
  IF (v_k->>'price')::numeric <> 1500 OR (v_k->>'deposit')::numeric <> 500 OR (v_k->>'capacity')::int <> 10
     OR NOT (v_k->>'is_marked')::boolean THEN
    RAISE EXCEPTION 'SMOKE_FAIL catégorie mal relue %', v_k;
  END IF;
  -- La même catégorie, réglée sur place : acompte 0, mode on_site, même formule.
  v_k := vip_save_category(NULL, c_rooftop, (v_j->>'zone_id')::uuid, 'Smoke Ultra', '#F59E0B', 10, 1500, 'on_site');
  IF v_k->>'pack_id' <> v_j->>'pack_id' THEN RAISE EXCEPTION 'SMOKE_FAIL la formule par défaut a changé'; END IF;
  BEGIN
    PERFORM vip_save_category(NULL, c_rooftop, NULL, 'X', '#F59E0B', 4, 100, 'deposit', 200);
    RAISE EXCEPTION 'SMOKE_FAIL acompte > prix accepté';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM vip_archive_category((v_j->>'zone_id')::uuid);
  v_log := v_log || ' catégories=ok';

  v_k := vip_set_event_rates(c_rooftop, 50);
  IF jsonb_array_length(v_k->'custom_prices') < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL tarif de soirée vide'; END IF;
  PERFORM vip_set_event_rates(c_rooftop);
  v_log := v_log || ' tarifs=ok';

  PERFORM vip_set_table_block(c_rooftop, t2::text, true, 'Pour la maison');
  SELECT count(*) INTO v_n FROM get_event_table_availability(c_rooftop) a WHERE a.status = 'blocked' AND a.assigned_table_id = t2::text;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL table bloquée absente de la disponibilité'; END IF;
  v_log := v_log || ' blocage=ok';

  -- Le smoke tient dans UNE transaction (now() figé) : le plan est daté d'avant pour que la version change.
  PERFORM set_config('role', 'postgres', true);
  UPDATE venue_floor_plans SET updated_at = now() - interval '1 minute' WHERE event_id = c_rooftop;
  PERFORM set_config('role', 'authenticated', true);
  SELECT updated_at INTO v_plan_at FROM venue_floor_plans WHERE event_id = c_rooftop;
  v_k := vip_save_floor_plan(NULL, c_rooftop, (SELECT layout FROM venue_floor_plans WHERE event_id = c_rooftop)
                                                || jsonb_build_object('labels', '[{"id":"l1","text":"FLOOR","x":200,"y":150}]'::jsonb),
                             NULL, v_plan_at);
  BEGIN
    PERFORM vip_save_floor_plan(NULL, c_rooftop, '{"tables":[]}'::jsonb, NULL, v_plan_at);
    RAISE EXCEPTION 'SMOKE_FAIL plan périmé accepté';
  EXCEPTION WHEN SQLSTATE 'YU004' THEN NULL;
  END;
  v_saved := vip_save_saved_plan(NULL, NULL, c_org, 'Rooftop été', (SELECT layout FROM venue_floor_plans WHERE event_id = c_rooftop));
  PERFORM vip_apply_saved_plan(v_saved, NULL, c_rooftop, (v_k->>'updated_at')::timestamptz);
  v_log := v_log || ' plan=ok';

  v_k := vip_table_qr_ensure(NULL, c_rooftop);
  SELECT q->>'token' INTO v_token FROM jsonb_array_elements(v_k) q WHERE q->>'table_id' = t1::text;
  IF v_token IS NULL OR jsonb_array_length(v_k) <> 3 THEN RAISE EXCEPTION 'SMOKE_FAIL QR %', v_k; END IF;
  IF (SELECT q->>'token' FROM jsonb_array_elements(vip_table_qr_ensure(NULL, c_rooftop)) q WHERE q->>'table_id' = t1::text) <> v_token THEN
    RAISE EXCEPTION 'SMOKE_FAIL un QR imprimé a changé';
  END IF;
  v_k := vip_menu_admin(NULL, c_rooftop);
  IF jsonb_array_length(v_k->'items') < 2 THEN RAISE EXCEPTION 'SMOKE_FAIL carte admin'; END IF;
  v_k := vip_overview(NULL, c_org);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_k) x WHERE x->>'event_id' = c_rooftop::text AND (x->>'money_visible')::boolean) THEN
    RAISE EXCEPTION 'SMOKE_FAIL vue d''ensemble %', left(v_k::text, 300);
  END IF;
  v_log := v_log || ' qr+carte+vue=ok';

  -- ── 2. Vente : une table bloquée ne se vend pas ──────────────────────────────────────────────────────────────────
  PERFORM set_config('role', 'postgres', true);
  BEGIN
    INSERT INTO table_reservations (event_id, zone_id, user_email, total_price, service_fee, status, requested_table_id, placement_status)
    VALUES (c_rooftop, v_zone, 'smoke@example.com', 100, 0, 'pending', t2, 'requested');
    RAISE EXCEPTION 'SMOKE_FAIL table bloquée vendue';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  v_log := v_log || ' vente_bloquée=refusée';

  -- ── 3. Serveur VIP de l'organisateur : installer, code, rejouer, commande ───────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_k := vip_tonight(c_rooftop);
  IF v_k->'figures' IS NULL OR (v_k->>'money_visible')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL tonight serveur %', left(v_k::text, 200); END IF;
  v_j := vip_install_table(v_res1, v_rq, t1::text);
  v_code := v_j->>'code';
  IF v_code !~ '^[0-9]{3}$' THEN RAISE EXCEPTION 'SMOKE_FAIL pas de code %', v_j; END IF;
  v_k := vip_install_table(v_res1, v_rq, t1::text);
  IF NOT COALESCE((v_k->>'replayed')::boolean, false) OR v_k->>'code' <> v_code THEN RAISE EXCEPTION 'SMOKE_FAIL rejeu %', v_k; END IF;
  v_j := vip_take_order(v_res1, jsonb_build_array(jsonb_build_object('menu_item_id', v_hidden, 'quantity', 1)), gen_random_uuid());
  IF v_j->>'status' <> 'confirmed' THEN RAISE EXCEPTION 'SMOKE_FAIL commande serveur %', v_j; END IF;
  PERFORM vip_deliver_order((v_j->>'order_id')::uuid, gen_random_uuid());
  v_log := v_log || ' installer+rejeu+commande=ok';

  -- Isolation : rien sur la soirée d'une autre organisation.
  BEGIN
    PERFORM vip_tonight(c_other);
    RAISE EXCEPTION 'SMOKE_FAIL serveur lit une autre organisation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM vip_install_table(v_other_res, gen_random_uuid(), NULL);
    RAISE EXCEPTION 'SMOKE_FAIL serveur installe ailleurs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || ' isolation=ok';

  -- ── 4. Client ANONYME par le QR ─────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('role', 'anon', true);
  v_k := vip_qr_open(v_token);
  IF NOT (v_k->>'can_order')::boolean OR v_k::text LIKE '%"' || v_code || '"%' THEN RAISE EXCEPTION 'SMOKE_FAIL qr_open %', v_k; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_k->'menu') m WHERE m->>'id' = v_hidden::text) THEN
    RAISE EXCEPTION 'SMOKE_FAIL bouteille cachée visible au client';
  END IF;
  FOR v_n IN 1..3 LOOP
    v_k := vip_qr_verify_code(v_token, CASE WHEN v_code = '999' THEN '998' ELSE '999' END, 'appareil-smoke-0001');
  END LOOP;
  IF v_k->>'reason' <> 'device_blocked' THEN RAISE EXCEPTION 'SMOKE_FAIL 3 erreurs %', v_k; END IF;
  v_k := vip_qr_verify_code(v_token, v_code, 'appareil-smoke-0001');
  IF v_k->>'reason' <> 'device_blocked' THEN RAISE EXCEPTION 'SMOKE_FAIL appareil bloqué débloqué %', v_k; END IF;
  v_k := vip_qr_verify_code(v_token, v_code, 'appareil-smoke-0002', 'Léa');
  v_client := v_k->>'token';
  IF v_client IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL bon code refusé %', v_k; END IF;
  v_k := vip_qr_order(v_client, jsonb_build_array(jsonb_build_object('menu_item_id', v_hidden, 'quantity', 1)));
  IF v_k->>'reason' <> 'item_unavailable' THEN RAISE EXCEPTION 'SMOKE_FAIL bouteille cachée commandée %', v_k; END IF;
  v_k := vip_qr_order(v_client, jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 2)), 'Léa');
  v_order := (v_k->>'order_id')::uuid;
  IF v_order IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL commande client %', v_k; END IF;
  v_k := vip_qr_order(v_client, jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
  IF v_k->>'reason' <> 'too_many_orders' THEN RAISE EXCEPTION 'SMOKE_FAIL anti-flood commande %', v_k; END IF;
  v_k := vip_qr_request(v_client, 'call');
  v_req := (v_k->>'request_id')::uuid;
  v_k := vip_qr_request(v_client, 'call');
  IF NOT COALESCE((v_k->>'already')::boolean, false) THEN RAISE EXCEPTION 'SMOKE_FAIL appel doublé'; END IF;
  v_k := vip_qr_status(v_client);
  -- Crédit 600 €, consommé 900 € (bouteille cachée servie) : plus aucun montant.
  IF v_k->'included_left' <> 'null'::jsonb OR v_k->>'first_name' <> 'Léa' OR jsonb_array_length(v_k->'orders') <> 1 THEN
    RAISE EXCEPTION 'SMOKE_FAIL statut client %', v_k;
  END IF;
  BEGIN
    PERFORM vip_tonight(c_rooftop);
    RAISE EXCEPTION 'SMOKE_FAIL anon lit la soirée';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || ' client_qr=ok';

  -- ── 5. Serveur : relire, appel, code renouvelé, libérer ─────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM vip_accept_order(v_order, gen_random_uuid(), jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
  IF (SELECT total_amount FROM vip_table_orders WHERE id = v_order) <> 120 THEN RAISE EXCEPTION 'SMOKE_FAIL commande modifiée'; END IF;
  PERFORM vip_update_request(v_req, 'ack', gen_random_uuid());
  PERFORM vip_update_request(v_req, 'done', gen_random_uuid());
  BEGIN
    PERFORM vip_finish_table(v_res1, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL table libérée avec une commande à livrer';
  EXCEPTION WHEN SQLSTATE 'YU011' THEN NULL;
  END;
  PERFORM vip_deliver_order(v_order, gen_random_uuid());
  v_j := vip_regenerate_table_code(v_res1, gen_random_uuid());
  PERFORM set_config('role', 'anon', true);
  IF (vip_qr_status(v_client)->>'reason') <> 'session_closed' THEN RAISE EXCEPTION 'SMOKE_FAIL ancien code vivant'; END IF;
  PERFORM set_config('role', 'authenticated', true);
  PERFORM vip_finish_table(v_res1, gen_random_uuid());
  IF (SELECT count(*) FROM vip_table_sessions WHERE reservation_id = v_res1 AND closed_at IS NULL) <> 0 THEN
    RAISE EXCEPTION 'SMOKE_FAIL code vivant après libération';
  END IF;
  v_j := vip_reopen_table(v_res1, gen_random_uuid());
  PERFORM vip_finish_table(v_res1, gen_random_uuid());
  v_j := vip_open_walkin(c_rooftop, t3::text, 'Jean', 'Dupont', 4, gen_random_uuid());
  IF v_j->>'code' !~ '^[0-9]{3}$' THEN RAISE EXCEPTION 'SMOKE_FAIL walk-in %', v_j; END IF;
  v_log := v_log || ' relire+appel+libérer+walkin=ok';

  -- ── 6. Fil d'activité lisible par l'organisateur, pas par l'autre organisation ────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  SELECT count(*) INTO v_n FROM vip_activity WHERE event_id = c_rooftop;
  IF v_n < 10 THEN RAISE EXCEPTION 'SMOKE_FAIL fil trop court (%)', v_n; END IF;
  v_k := vip_tonight(c_rooftop);
  IF NOT (v_k->>'money_visible')::boolean OR jsonb_array_length(v_k->'activity') < 10 THEN RAISE EXCEPTION 'SMOKE_FAIL tonight organisateur'; END IF;
  v_log := v_log || format(' fil=%s', v_n);

  -- ── 7. Club : catégories et vue d'ensemble du propriétaire ; refus pour un autre compte ─────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  PERFORM vip_categories('womber', NULL);
  PERFORM vip_overview('womber', NULL);
  PERFORM vip_menu_admin('womber', NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  BEGIN
    PERFORM vip_save_category('womber', NULL, NULL, 'Pirate', '#FF0000', 4, 10, 'full');
    RAISE EXCEPTION 'SMOKE_FAIL serveur écrit une catégorie du club';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || ' club=ok';

  PERFORM set_config('role', 'postgres', true);
  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END
$smoke$;
