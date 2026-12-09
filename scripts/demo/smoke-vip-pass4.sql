-- Smoke de la migration 20270106100000 (quatrième passe du socle VIP). ANNULÉ (RAISE EXCEPTION 'SMOKE_OK …'). Répétition :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-pass4.sql 20270106100000_vip_socle_pass4.sql
-- Rôles : serveur VIP de l'organisateur (alex.door@, sans droit d'argent), organisateur démo (organizer@), propriétaire du
-- club womber ; le même alex.door@ devient, DANS la transaction, manager de womber aux droits tables (sans finance).
DO $smoke$
DECLARE
  c_rooftop constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_disco   constant uuid := '8f4a3b34-9a82-4a53-963b-c77c4e004b51';  -- organizer@ chez womber (partner_venue_id)
  c_org     constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9';
  c_host    constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5';
  c_owner   constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  t1 uuid := gen_random_uuid();
  v_zone uuid; v_res uuid; v_menu uuid; v_j jsonb; v_k jsonb; v_ids uuid[]; v_n int; v_s text; v_log text := '';
BEGIN
  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  SELECT id INTO v_res FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' ORDER BY created_at LIMIT 1;
  SELECT zone_id INTO v_zone FROM table_reservations WHERE id = v_res;
  IF v_res IS NULL THEN RAISE EXCEPTION 'SMOKE_SETUP données démo absentes'; END IF;
  UPDATE events SET start_at = now() - interval '1 hour', end_at = now() + interval '5 hours' WHERE id = c_rooftop;
  UPDATE table_reservations SET assigned_table_id = NULL, requested_table_id = NULL, placement_status = 'none',
         placement_adjustment = 'pay_on_site', placement_adjustment_amount = 200, total_price = 300, deposit = 100,
         payment_mode = 'online', purchase_source = NULL, vip_status = 'waiting', extra_table_ids = '{}', zone_id = v_zone
   WHERE id = v_res;
  DELETE FROM venue_floor_plans WHERE event_id = c_rooftop;
  INSERT INTO venue_floor_plans (venue_id, event_id, layout)
  VALUES (NULL, c_rooftop, jsonb_build_object('version', 2, 'tables', jsonb_build_array(
      jsonb_build_object('id', t1, 'name', 'Table 1', 'zoneId', v_zone, 'x', 10, 'y', 10, 'width', 30, 'height', 30))));
  INSERT INTO vip_menu_items (event_id, name, category, price, is_active, position)
  VALUES (c_rooftop, 'Smoke Magnum', 'champagne', 250, true, 0) RETURNING id INTO v_menu;
  INSERT INTO org_staff (organizer_user_id, user_id, email, display_name, role, invitation_status)
  VALUES (c_org, c_host, 'alex.door@womber.fr', 'Alex (smoke)', 'vip_host', 'accepted')
    ON CONFLICT (organizer_user_id, email, role) DO UPDATE SET invitation_status = 'accepted', user_id = EXCLUDED.user_id;

  -- Le serveur installe la table et sert 150 € ; une vente au comptoir de 80 €.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM vip_install_table(v_res, gen_random_uuid(), t1::text);
  -- L'installation remet le placement à zéro : la différence à régler sur place est posée après (comme un D3).
  PERFORM set_config('role', 'postgres', true);
  UPDATE table_reservations SET placement_adjustment = 'pay_on_site', placement_adjustment_amount = 200 WHERE id = v_res;
  PERFORM set_config('role', 'authenticated', true);
  PERFORM vip_record_sale(c_rooftop, gen_random_uuid(), v_res, '[]'::jsonb, 150, 'Smoke service');
  PERFORM vip_record_sale(c_rooftop, gen_random_uuid(), NULL, '[]'::jsonb, 80, 'Smoke comptoir', 'cash');

  -- ── 1. Le serveur (sans droit d'argent) : aucun montant, mais la balance de la table ──────────────────────────────
  v_j := vip_tonight(c_rooftop);
  IF (v_j->>'money_visible')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL le serveur voit l''argent'; END IF;
  SELECT r INTO v_k FROM jsonb_array_elements(v_j->'reservations') r WHERE r->>'id' = v_res::text;
  IF v_k->'total_price' <> 'null'::jsonb OR v_k->'minimum_spend' <> 'null'::jsonb OR v_k->'commitment' <> 'null'::jsonb
     OR v_k->'consumed' <> 'null'::jsonb OR v_k->'placement_adjustment_amount' <> 'null'::jsonb
     OR v_k->'deposit' <> 'null'::jsonb THEN
    RAISE EXCEPTION 'SMOKE_FAIL montant de réservation visible %', v_k;
  END IF;
  -- engagement 500 (300 + 200 sur place), consommé 150, acompte 100 : reste 350, à régler max(150,500) − 100 = 400.
  IF (v_k->'balance'->>'included_left')::numeric <> 350 OR (v_k->'balance'->>'minimum_reached')::boolean
     OR (v_k->'balance'->>'bill_due')::numeric <> 400 THEN
    RAISE EXCEPTION 'SMOKE_FAIL balance %', v_k->'balance';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'orders') o WHERE o->'total_amount' <> 'null'::jsonb)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'counter') c WHERE c->'total_price' <> 'null'::jsonb)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'activity') a WHERE a->'detail' ? 'total' OR a->'detail' ? 'amount') THEN
    RAISE EXCEPTION 'SMOKE_FAIL montant de commande / comptoir / fil visible';
  END IF;
  -- Aucun nombre à virgule ailleurs que dans la balance et les prix de la carte des lignes : on cherche 150, 80, 300, 500.
  v_s := (v_j - 'activity' - 'categories' - 'plan')::text;
  IF v_s ~ '"(total_price|minimum_spend|commitment|consumed|deposit|refund_amount|total_amount)": [0-9]' THEN
    RAISE EXCEPTION 'SMOKE_FAIL un montant passe encore : %', substring(v_s from '"(total_price|minimum_spend|commitment|consumed|deposit|refund_amount|total_amount)": [0-9]+');
  END IF;
  IF v_j->'figures'->>'revenue' IS NOT NULL OR v_j->'figures'->>'counter_sales' IS NOT NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL chiffres de la soirée visibles %', v_j->'figures';
  END IF;
  v_log := v_log || ' serveur=aucun_montant+balance(reste350,à_régler400)';

  -- ── 1b. L'organisateur (argent) voit tout ──────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  v_j := vip_tonight(c_rooftop);
  SELECT r INTO v_k FROM jsonb_array_elements(v_j->'reservations') r WHERE r->>'id' = v_res::text;
  IF NOT (v_j->>'money_visible')::boolean OR (v_k->>'commitment')::numeric <> 500 OR (v_k->>'consumed')::numeric <> 150
     OR (v_k->>'total_price')::numeric <> 300 OR (v_k->'balance'->>'bill_due')::numeric <> 400 THEN
    RAISE EXCEPTION 'SMOKE_FAIL organisateur %', v_k;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'counter') c WHERE (c->>'total_price')::numeric = 80) THEN
    RAISE EXCEPTION 'SMOKE_FAIL comptoir invisible à l''organisateur';
  END IF;
  v_log := v_log || ' organisateur=tout';

  -- ── 6d. Consigne du soir d'une soirée sans club ────────────────────────────────────────────────────────────────────
  -- L'organisateur travaille depuis la Console : son navigateur envoie l'en-tête de surface.
  PERFORM set_config('request.headers', '{"x-yuno-vip-surface":"console"}', true);
  v_j := vip_set_event_brief(c_rooftop, '  Champagne au frais avant 23 h  ');
  IF v_j->>'body' <> 'Champagne au frais avant 23 h' OR v_j->>'scope' <> 'event' THEN RAISE EXCEPTION 'SMOKE_FAIL consigne %', v_j; END IF;
  IF vip_tonight(c_rooftop)->'brief'->>'body' <> 'Champagne au frais avant 23 h' THEN RAISE EXCEPTION 'SMOKE_FAIL consigne non lue'; END IF;
  IF vip_set_event_brief(c_rooftop, '') IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL consigne non retirée'; END IF;
  v_log := v_log || ' consigne=écrite+lue+retirée';

  -- ── 6c. Geste de la Console tracé « console » ──────────────────────────────────────────────────────────────────────
  PERFORM vip_record_sale(c_rooftop, gen_random_uuid(), NULL, '[]'::jsonb, 10, 'Smoke console', 'card');
  PERFORM set_config('request.headers', '{}', true);
  -- Même transaction = même horodatage : on compte (2 ventes du serveur « staff », 1 de la Console « console »).
  IF (SELECT count(*) FROM vip_activity WHERE event_id = c_rooftop AND kind = 'sale' AND actor_role = 'console') <> 1
     OR (SELECT count(*) FROM vip_activity WHERE event_id = c_rooftop AND kind = 'sale' AND actor_role = 'staff'
           AND created_at = now()) <> 2 THEN
    RAISE EXCEPTION 'SMOKE_FAIL geste console tracé';
  END IF;
  v_log := v_log || ' console=tracé';

  -- ── 6b. Qui est en service ─────────────────────────────────────────────────────────────────────────────────────────
  v_j := vip_event_hosts(c_rooftop);
  SELECT h INTO v_k FROM jsonb_array_elements(v_j) h WHERE h->>'user_id' = c_host::text;
  IF v_k IS NULL OR v_k->>'last_action_at' IS NULL OR v_k->>'name' IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL hôtes %', v_j; END IF;
  -- L'organisateur n'entre pas « en service » par ses gestes de Console de ce soir (une trace « staff » d'avant ce
  -- correctif, posée depuis la Console, peut encore le faire apparaître : on ne regarde que les gestes de la transaction).
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) h
              WHERE h->>'user_id' = c_org::text AND (h->>'last_action_at')::timestamptz >= now()) THEN
    RAISE EXCEPTION 'SMOKE_FAIL l''organisateur (geste console) compté en service %', v_j;
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  BEGIN
    PERFORM vip_event_hosts(c_rooftop);
    RAISE EXCEPTION 'SMOKE_FAIL un serveur lit la liste des serveurs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || ' hôtes=lus+porte';

  -- ── 6a. Ordre des catégories ───────────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  SELECT array_agg((c->>'zone_id')::uuid ORDER BY (c->>'position')::int DESC NULLS LAST)
    INTO v_ids FROM jsonb_array_elements(vip_categories('womber', NULL)) c;
  v_j := vip_reorder_categories('womber', NULL, v_ids);
  IF (SELECT array_agg((c->>'zone_id')::uuid ORDER BY ord) FROM jsonb_array_elements(v_j) WITH ORDINALITY AS x(c, ord)) <> v_ids THEN
    RAISE EXCEPTION 'SMOKE_FAIL ordre %', v_j;
  END IF;
  BEGIN
    PERFORM vip_reorder_categories('womber', NULL, ARRAY[v_zone]);
    RAISE EXCEPTION 'SMOKE_FAIL catégorie d''une autre portée acceptée';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  v_log := v_log || ' ordre=' || array_length(v_ids, 1) || '_catégories_inversées+refus';

  -- ── 5. Soirée d'organisateur chez womber, sans catégorie propre : les catégories du club, en lecture ──────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  v_j := vip_categories(NULL, c_disco);
  IF jsonb_array_length(v_j) <> array_length(v_ids, 1)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) c WHERE NOT (c->>'read_only')::boolean OR c->>'scope' <> 'venue') THEN
    RAISE EXCEPTION 'SMOKE_FAIL catégories du club pour l''organisateur %', v_j;
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(vip_categories(NULL, c_disco)) c WHERE (c->>'read_only')::boolean) THEN
    RAISE EXCEPTION 'SMOKE_FAIL le propriétaire du club lit en lecture seule';
  END IF;
  v_log := v_log || ' club_en_lecture=' || jsonb_array_length(v_j) || '(orga:lecture, club:écriture)';

  -- ── 4. Manager de womber (droits tables, sans finance) : écrit la carte, ne voit pas l'argent ─────────────────────
  PERFORM set_config('role', 'postgres', true);
  INSERT INTO manager_permissions (venue_id, user_id, can_manage_tables, can_view_finance, can_view_analytics)
  VALUES ('womber', c_host, true, false, false);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  INSERT INTO vip_menu_items (venue_id, name, category, price, is_active, position)
  VALUES ('womber', 'Smoke Manager', 'champagne', 199, true, 99) RETURNING id INTO v_menu;
  UPDATE vip_menu_items SET price = 209 WHERE id = v_menu;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL le manager ne modifie pas la carte'; END IF;
  DELETE FROM vip_menu_items WHERE id = v_menu;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL le manager ne retire pas un article'; END IF;
  IF NOT can_manage_venue(c_host, 'womber') THEN RAISE EXCEPTION 'SMOKE_FAIL dossier photo du club fermé au manager'; END IF;
  SELECT e.id INTO v_res FROM events e WHERE e.venue_id = 'womber' AND e.title = 'Amore Night' ORDER BY e.start_at DESC LIMIT 1;
  v_j := vip_tonight(v_res);
  IF (v_j->>'money_visible')::boolean
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'reservations') r WHERE r->'total_price' <> 'null'::jsonb OR r->'consumed' <> 'null'::jsonb) THEN
    RAISE EXCEPTION 'SMOKE_FAIL un manager sans finance voit l''argent de la soirée du club';
  END IF;
  v_log := v_log || ' manager=carte(écrire+modifier+retirer)+photo+aucun_montant';

  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END;
$smoke$;
