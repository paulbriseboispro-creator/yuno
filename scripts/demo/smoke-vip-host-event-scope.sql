-- Smoke S1 « l'app du serveur VIP sert une soirée » (migration 20270101100000_vip_host_event_scope).
-- Rejouable, ANNULÉ : tout se termine par RAISE EXCEPTION 'SMOKE_OK …' (rien n'est écrit).
-- À jouer APRÈS la migration :  supabase db query --linked -f scripts/demo/smoke-vip-host-event-scope.sql
-- (la répétition avant mise en prod l'a joué dans la même transaction que la migration, voir S1.md).
--
-- Rôles joués (comptes démo) :
--   org_host  = alex.door@womber.fr, fait ici serveur VIP de l'organisateur démo (org_staff vip_host)
--   club_host = viphost@womber.fr, serveur VIP du club démo « womber »
-- Soirées : « Rooftop Session » (organisateur seul, sans club) ; « Nuit de l'Asso » (une AUTRE organisation) ;
--           la dernière soirée du club womber qui a une table payée.
DO $smoke$
DECLARE
  c_rooftop  constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_other    constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000b1';
  c_org      constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9'; -- organizer@womber.fr
  c_org_host constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5'; -- alex.door@womber.fr
  c_club_host constant uuid := '95958e40-117d-4302-960d-652864d1bb9b'; -- viphost@womber.fr
  v_club_event uuid;
  v_zone uuid; v_zone2 uuid;
  v_res1 uuid; v_res2 uuid; v_other_res uuid; v_walkin uuid;
  v_table uuid := gen_random_uuid();
  v_menu uuid;
  v_order uuid;
  v_n int; v_j jsonb; v_ok boolean; v_err text;
  v_log text := '';
  v_old_list text; v_new_list text;
  v_club_res_old int; v_club_res_new int;

BEGIN
  -- ── Préparation (postgres) ─────────────────────────────────────────────────
  SELECT id INTO v_zone FROM table_zones WHERE event_id = c_rooftop ORDER BY name LIMIT 1;
  SELECT id INTO v_zone2 FROM table_zones WHERE event_id = c_rooftop AND id <> v_zone LIMIT 1;
  SELECT id INTO v_res1 FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' ORDER BY created_at LIMIT 1;
  SELECT id INTO v_res2 FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' AND id <> v_res1 LIMIT 1;
  SELECT id INTO v_other_res FROM table_reservations WHERE event_id = c_other AND status = 'paid' LIMIT 1;
  SELECT e.id INTO v_club_event FROM events e
   WHERE e.venue_id = 'womber' AND EXISTS (SELECT 1 FROM table_reservations r JOIN table_zones z ON z.id = r.zone_id
                                            WHERE r.event_id = e.id AND r.status = 'paid' AND z.venue_id = 'womber')
   ORDER BY e.start_at DESC LIMIT 1;
  IF v_zone IS NULL OR v_res1 IS NULL OR v_res2 IS NULL OR v_other_res IS NULL OR v_club_event IS NULL THEN
    RAISE EXCEPTION 'SMOKE_SETUP données démo absentes (zone %, res1 %, res2 %, other %, club %)', v_zone, v_res1, v_res2, v_other_res, v_club_event;
  END IF;

  -- La soirée a lieu maintenant (le smoke est annulé), un plan d'une table, une carte d'une bouteille.
  UPDATE events SET start_at = now() - interval '1 hour', end_at = now() + interval '5 hours' WHERE id = c_rooftop;
  INSERT INTO venue_floor_plans (venue_id, event_id, layout)
  VALUES (NULL, c_rooftop, jsonb_build_object('tables', jsonb_build_array(
    jsonb_build_object('id', v_table, 'name', 'S1', 'zoneId', v_zone, 'x', 10, 'y', 10, 'seats', 6))));
  INSERT INTO vip_menu_items (event_id, name, category, price, is_active, position)
  VALUES (c_rooftop, 'Smoke Champagne', 'champagne', 120, true, 0) RETURNING id INTO v_menu;
  -- Alex devient serveur VIP de l'organisateur démo (comme après invite-staff + accept-staff-invitation).
  INSERT INTO user_roles (user_id, role, email) VALUES (c_org_host, 'vip_host', 'alex.door@womber.fr')
    ON CONFLICT (user_id, role) DO NOTHING;
  INSERT INTO org_staff (organizer_user_id, user_id, email, display_name, role, invitation_status)
  VALUES (c_org, c_org_host, 'alex.door@womber.fr', 'Alex (smoke)', 'vip_host', 'accepted')
    ON CONFLICT (organizer_user_id, email, role) DO UPDATE SET invitation_status = 'accepted', user_id = EXCLUDED.user_id;

  -- Référence « avant » pour le serveur du club : les règles d'AVANT, évaluées à la main.
  SELECT string_agg(id::text, ',' ORDER BY start_at, id) INTO v_old_list FROM events
   WHERE (venue_id = 'womber' OR partner_venue_id = 'womber') AND is_active AND end_at >= now();
  SELECT count(*) INTO v_club_res_old FROM table_reservations r JOIN table_zones z ON z.id = r.zone_id
   WHERE r.event_id = v_club_event AND z.venue_id = 'womber';

  -- ── Serveur VIP de l'organisateur (RLS : authenticated) ───────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org_host::text, true);
  PERFORM set_config('role', 'authenticated', true);

  IF NOT is_event_vip_host(c_org_host, c_rooftop) THEN RAISE EXCEPTION 'SMOKE_FAIL org_host pas serveur de sa soirée'; END IF;
  IF is_event_vip_host(c_org_host, c_other) THEN RAISE EXCEPTION 'SMOKE_FAIL org_host serveur d''une autre organisation'; END IF;

  SELECT count(*) INTO v_n FROM get_my_vip_events() g WHERE g.event_id = c_rooftop;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL Rooftop absente de get_my_vip_events'; END IF;
  SELECT count(*) INTO v_n FROM get_my_vip_events() g WHERE g.event_id = c_other;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL autre organisation listée'; END IF;
  v_log := v_log || ' events=ok';

  -- Lire
  SELECT count(*) INTO v_n FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid';
  IF v_n < 2 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host lit % réservation(s) de Rooftop', v_n; END IF;
  v_log := v_log || ' lit=' || v_n;
  SELECT count(*) INTO v_n FROM table_reservations WHERE event_id = c_other;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host lit % réservation(s) d''une autre organisation', v_n; END IF;
  SELECT count(*) INTO v_n FROM vip_menu_items WHERE event_id = c_rooftop AND is_active;
  IF v_n < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL carte de la soirée invisible'; END IF;
  SELECT count(*) INTO v_n FROM venue_floor_plans WHERE event_id = c_rooftop;
  IF v_n < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL plan de la soirée invisible'; END IF;

  -- Placer (même règle que la Console)
  v_j := vip_set_table_placement(p_reservation_id => v_res1, p_action => 'assign', p_table_id => v_table::text);
  IF NOT EXISTS (SELECT 1 FROM table_reservations WHERE id = v_res1 AND assigned_table_id = v_table) THEN
    RAISE EXCEPTION 'SMOKE_FAIL placement non écrit (%).', v_j;
  END IF;
  -- Installer (écriture de service directe, conditionnelle)
  UPDATE table_reservations SET vip_status = 'placed', placed_at = now(), placed_by = c_org_host
   WHERE id = v_res1 AND vip_status = 'waiting';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL installer = % ligne', v_n; END IF;
  -- Colonne d'argent : refusée
  BEGIN
    UPDATE table_reservations SET total_price = 1 WHERE id = v_res1;
    RAISE EXCEPTION 'SMOKE_FAIL org_host a écrit total_price';
  EXCEPTION WHEN insufficient_privilege THEN v_log := v_log || ' argent=refusé';
  END;
  v_log := v_log || ' place=ok';

  -- Commander puis servir
  v_order := vip_create_table_order(p_reservation_id => v_res1,
               p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 2)),
               p_note => 'smoke', p_request_id => gen_random_uuid());
  SELECT count(*) INTO v_n FROM vip_table_orders WHERE id = v_order AND status = 'confirmed' AND venue_id IS NULL AND event_id = c_rooftop;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL commande non lisible / mauvais périmètre'; END IF;
  SELECT count(*) INTO v_n FROM vip_table_order_items WHERE order_id = v_order;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL lignes de commande invisibles'; END IF;
  v_j := vip_serve_table_order(v_order);
  IF NOT COALESCE((v_j->>'served')::boolean, false) THEN RAISE EXCEPTION 'SMOKE_FAIL servir la commande : %', v_j; END IF;
  v_n := vip_serve_items(p_reservation_id => v_res2,
           p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)),
           p_note => NULL, p_request_id => gen_random_uuid());
  SELECT count(*) INTO v_n FROM vip_consumptions WHERE event_id = c_rooftop;
  IF v_n < 2 THEN RAISE EXCEPTION 'SMOKE_FAIL grand livre : % ligne(s) lisible(s)', v_n; END IF;
  SELECT round(sum(total_price)) INTO v_n FROM vip_consumptions WHERE event_id = c_rooftop;
  IF v_n <> 360 THEN RAISE EXCEPTION 'SMOKE_FAIL prix lus en base : % au lieu de 360', v_n; END IF;
  v_log := v_log || ' commande+service=ok';

  -- Moment de service, sans club
  INSERT INTO vip_service_moments (venue_id, event_id, table_reservation_id, kind, label, scheduled_at, status, created_by)
  VALUES (NULL, c_rooftop, v_res1, 'bottle_parade', 'smoke', now() + interval '1 hour', 'scheduled', c_org_host);
  SELECT count(*) INTO v_n FROM vip_service_moments WHERE event_id = c_rooftop AND status = 'scheduled';
  IF v_n < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL moment invisible'; END IF;
  v_log := v_log || ' moment=ok';

  -- Walk-in dans une zone de la soirée
  BEGIN
    v_walkin := create_manual_table_reservation(p_event_id => c_rooftop, p_zone_id => v_zone2, p_full_name => 'Smoke Walkin',
                  p_guest_count => 2, p_total_price => 0, p_open_tab => true);
  EXCEPTION WHEN OTHERS THEN
    v_walkin := create_manual_table_reservation(p_event_id => c_rooftop, p_zone_id => v_zone, p_full_name => 'Smoke Walkin',
                  p_guest_count => 2, p_total_price => 0, p_open_tab => true);
  END;
  IF NOT EXISTS (SELECT 1 FROM table_reservations WHERE id = v_walkin) THEN RAISE EXCEPTION 'SMOKE_FAIL walk-in invisible'; END IF;
  v_log := v_log || ' walkin=ok';

  -- Rien d'une autre organisation
  BEGIN
    PERFORM vip_set_table_placement(p_reservation_id => v_other_res, p_action => 'assign', p_table_id => v_table::text);
    RAISE EXCEPTION 'SMOKE_FAIL placement sur une autre organisation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM vip_create_table_order(p_reservation_id => v_other_res,
              p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
    RAISE EXCEPTION 'SMOKE_FAIL commande sur une autre organisation';
  EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value OR no_data_found THEN NULL;
  END;
  BEGIN
    PERFORM create_manual_table_reservation(p_event_id => c_other,
              p_zone_id => (SELECT z.id FROM table_zones z WHERE z.event_id = c_other LIMIT 1), p_full_name => 'X');
    RAISE EXCEPTION 'SMOKE_FAIL walk-in sur une autre organisation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT count(*) INTO v_n FROM vip_table_orders WHERE event_id = c_other;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL commandes d''une autre organisation visibles'; END IF;
  SELECT count(*) INTO v_n FROM vip_consumptions WHERE event_id = c_other;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL consos d''une autre organisation visibles'; END IF;
  v_log := v_log || ' isolation=ok';

  -- ── Arrivée VIP à la porte (postgres joue le scan) ────────────────────────
  PERFORM set_config('role', 'postgres', true);
  -- La porte n'est pas le serveur VIP : on quitte son identité le temps du scan.
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  UPDATE table_reservations SET entry_scanned = true, checked_in_at = now() WHERE id = v_walkin;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org_host::text, true);
  SELECT count(*) INTO v_n FROM staff_notifications
   WHERE reference_id = v_walkin AND notification_type = 'vip_entry' AND venue_id IS NULL AND event_id = c_rooftop;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL arrivée VIP sans notification de soirée (%)', v_n; END IF;
  SELECT count(*) INTO v_n FROM vip_event_host_user_ids(c_rooftop) WHERE user_id = c_org_host;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL destinataire push absent'; END IF;

  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO v_n FROM staff_notifications WHERE reference_id = v_walkin AND notification_type = 'vip_entry';
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host ne lit pas l''arrivée (%)', v_n; END IF;
  UPDATE staff_notifications SET read_at = now(), read_by = c_org_host WHERE reference_id = v_walkin AND notification_type = 'vip_entry';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host ne peut pas marquer lu'; END IF;
  v_log := v_log || ' arrivée=ok';

  -- ── Serveur VIP du club : même comportement ───────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_club_host::text, true);

  SELECT string_agg(g.event_id::text, ',' ORDER BY g.start_at, g.event_id) INTO v_new_list FROM get_my_vip_events() g;
  IF v_new_list IS DISTINCT FROM v_old_list THEN
    RAISE EXCEPTION 'SMOKE_FAIL soirées du serveur de club changées : avant [%] après [%]', v_old_list, v_new_list;
  END IF;
  SELECT count(*) INTO v_club_res_new FROM table_reservations WHERE event_id = v_club_event;
  IF v_club_res_new < v_club_res_old THEN
    RAISE EXCEPTION 'SMOKE_FAIL serveur de club : % réservation(s) au lieu de %', v_club_res_new, v_club_res_old;
  END IF;
  SELECT count(*) INTO v_n FROM table_reservations WHERE event_id = c_rooftop;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL serveur de club voit la soirée d''un organisateur'; END IF;
  SELECT count(*) INTO v_n FROM staff_notifications WHERE event_id = c_rooftop;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL serveur de club lit les notifications d''un organisateur'; END IF;
  IF is_event_vip_host(c_club_host, c_rooftop) THEN RAISE EXCEPTION 'SMOKE_FAIL serveur de club serveur de Rooftop'; END IF;
  IF NOT is_event_vip_host(c_club_host, v_club_event) THEN RAISE EXCEPTION 'SMOKE_FAIL serveur de club exclu de son club'; END IF;
  -- Il sert toujours une table de son club (carte du club, prix en base).
  SELECT r.id INTO v_res1 FROM table_reservations r JOIN table_zones z ON z.id = r.zone_id
   WHERE r.event_id = v_club_event AND r.status = 'paid' AND z.venue_id = 'womber'
     AND COALESCE(r.vip_status, 'waiting') NOT IN ('finished', 'no_show', 'denied') LIMIT 1;
  SELECT id INTO v_menu FROM vip_menu_items WHERE venue_id = 'womber' AND is_active LIMIT 1;
  IF v_res1 IS NOT NULL AND v_menu IS NOT NULL THEN
    v_n := vip_serve_items(p_reservation_id => v_res1,
             p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
    IF v_n < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL serveur de club ne sert plus'; END IF;
    v_log := v_log || ' club_sert=ok';
  ELSE
    v_log := v_log || ' club_sert=sans_donnée';
  END IF;
  -- Et il ne sert pas une table de Rooftop.
  BEGIN
    PERFORM vip_serve_items(p_reservation_id => v_res2,
              p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
    RAISE EXCEPTION 'SMOKE_FAIL serveur de club sert Rooftop';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || format(' club=ok(%s→%s résas)', v_club_res_old, v_club_res_new);

  PERFORM set_config('role', 'postgres', true);
  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END
$smoke$;
