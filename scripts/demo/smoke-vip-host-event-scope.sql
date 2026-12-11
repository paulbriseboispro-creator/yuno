-- Smoke S1 « l'app du serveur VIP sert une soirée » (migration 20270101100000_vip_host_event_scope).
-- Rejouable, ANNULÉ : tout se termine par RAISE EXCEPTION 'SMOKE_OK …' (rien n'est écrit).
-- À jouer APRÈS la migration :  supabase db query --linked -f scripts/demo/smoke-vip-host-event-scope.sql
-- (la répétition avant mise en prod l'a joué dans la même transaction que la migration, voir S1.md).
--
-- Rôles joués (comptes démo) :
--   org_host   = alex.door@womber.fr, serveur VIP de l'organisateur démo (org_staff vip_host, SANS rôle global :
--                c'est ce que pose accept-staff-invitation depuis la revue S1 bis)
--   org_host_b = promo.tom@womber.fr, même poste, mais avec le club womber sur son profil (I1 et R1 : aucun accès
--                au club, aucune de ses notifications)
--   club_host  = viphost@womber.fr, serveur VIP du club démo « womber »
--   manager    = promo.chloe@womber.fr, manager « tables » de womber        ┐ B1 : aucune écriture directe
--   editor     = promo.karim@womber.fr, éditeur de l'équipe de l'organisateur ├ d'une colonne d'argent, droits
--   cohost     = bde@womber.fr, co-hôte ÉDITEUR de Rooftop                    ┘ d'avant inchangés
-- Soirées : « Rooftop Session » (organisateur seul, sans club) ; « Nuit de l'Asso » (une AUTRE organisation) ;
--           la dernière soirée du club womber qui a une table payée ; « Disco Sundae » (soirée de l'organisateur
--           CHEZ womber, I2 / I3 : une seule notification par personne, demande de commande reçue des deux côtés).
DO $smoke$
DECLARE
  c_rooftop  constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_other    constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000b1';
  c_org      constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9'; -- organizer@womber.fr
  c_org_host constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5'; -- alex.door@womber.fr
  c_club_host constant uuid := '95958e40-117d-4302-960d-652864d1bb9b'; -- viphost@womber.fr
  c_org_host_b constant uuid := '78f1eb52-367a-454f-8775-059e3389ec12'; -- promo.tom@womber.fr
  c_manager  constant uuid := '691b2c8c-a4ca-4c13-9b90-ea26fd8a736a'; -- promo.chloe@womber.fr
  c_editor   constant uuid := 'f20e1515-aebb-4780-ac21-d370be215262'; -- promo.karim@womber.fr
  c_cohost   constant uuid := '2462e2f2-661c-491e-a5a9-9330f1d47503'; -- bde@womber.fr
  c_disco    constant uuid := '8f4a3b34-9a82-4a53-963b-c77c4e004b51'; -- Disco Sundae (organisateur chez womber)
  v_disco_res uuid; v_disco_order uuid; v_club_order uuid; v_club_zone uuid;
  v_club_event uuid;
  v_zone uuid; v_zone2 uuid;
  v_res1 uuid; v_res2 uuid; v_other_res uuid; v_walkin uuid;
  v_table uuid := gen_random_uuid();
  v_menu uuid;
  v_order uuid;
  v_n int; v_ok_n int; v_j jsonb; v_ok boolean; v_err text;
  v_log text := '';
  v_old_list text; v_new_list text;
  v_club_res_old int; v_club_res_new int;

BEGIN
  -- ── Préparation (postgres) ─────────────────────────────────────────────────
  SELECT id INTO v_zone FROM table_zones WHERE event_id = c_rooftop ORDER BY name LIMIT 1;
  UPDATE table_zones SET tables_count = 50 WHERE event_id = c_rooftop;  -- la démo se remplit : on teste les droits, pas la jauge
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
  DELETE FROM venue_floor_plans WHERE event_id = c_rooftop;  -- la soirée démo peut déjà porter un plan (annulé avec le reste)
  INSERT INTO venue_floor_plans (venue_id, event_id, layout)
  VALUES (NULL, c_rooftop, jsonb_build_object('tables', jsonb_build_array(
    jsonb_build_object('id', v_table, 'name', 'S1', 'zoneId', v_zone, 'x', 10, 'y', 10, 'seats', 6))));
  INSERT INTO vip_menu_items (event_id, name, category, price, is_active, position)
  VALUES (c_rooftop, 'Smoke Champagne', 'champagne', 120, true, 0) RETURNING id INTO v_menu;
  -- Alex et Tom deviennent serveurs VIP de l'organisateur démo, comme après invite-staff + accept-staff-invitation :
  -- le poste org_staff SEUL, aucun rôle global. Tom a le club womber sur son profil (un ancien poste suffit).
  IF EXISTS (SELECT 1 FROM user_roles WHERE user_id IN (c_org_host, c_org_host_b) AND role = 'vip_host') THEN
    RAISE EXCEPTION 'SMOKE_SETUP un serveur d''organisateur démo a déjà le rôle global vip_host';
  END IF;
  INSERT INTO org_staff (organizer_user_id, user_id, email, display_name, role, invitation_status)
  VALUES (c_org, c_org_host, 'alex.door@womber.fr', 'Alex (smoke)', 'vip_host', 'accepted'),
         (c_org, c_org_host_b, 'promo.tom@womber.fr', 'Tom (smoke)', 'vip_host', 'accepted')
    ON CONFLICT (organizer_user_id, email, role) DO UPDATE SET invitation_status = 'accepted', user_id = EXCLUDED.user_id;
  UPDATE profiles SET venue_id = 'womber' WHERE id = c_org_host_b;
  -- Les gérants des droits d'avant : manager « tables » du club, éditeur d'équipe, co-hôte éditeur.
  INSERT INTO manager_permissions (venue_id, user_id, can_manage_tables) VALUES ('womber', c_manager, true)
    ON CONFLICT (user_id, venue_id) DO UPDATE SET can_manage_tables = true;
  INSERT INTO org_members (organizer_user_id, member_user_id, member_email, role, invited_by, invitation_token,
                           invitation_status, expires_at, accepted_at)
  VALUES (c_org, c_editor, 'promo.karim@womber.fr', 'editor', c_org, gen_random_uuid(), 'accepted', now() + interval '1 day', now());
  UPDATE event_cohosts SET access = 'editor', status = 'accepted', ended_at = NULL
   WHERE event_id = c_rooftop AND organizer_user_id = c_cohost;
  IF NOT FOUND THEN
    INSERT INTO event_cohosts (event_id, organizer_user_id, access, status, role)
    VALUES (c_rooftop, c_cohost, 'editor', 'accepted', 'cohost');
  END IF;
  -- Disco Sundae a lieu maintenant, avec une table payée dans une zone du club.
  UPDATE events SET start_at = now() - interval '1 hour', end_at = now() + interval '5 hours' WHERE id = c_disco;
  SELECT id INTO v_club_zone FROM table_zones WHERE venue_id = 'womber' AND event_id IS NULL ORDER BY name LIMIT 1;
  INSERT INTO table_reservations (event_id, zone_id, status, full_name, user_email, guest_count, total_price, deposit, purchase_source)
  VALUES (c_disco, v_club_zone, 'paid', 'Smoke Disco', 'smoke-disco@demo.womber.fr', 2, 0, 0, 'manual')
  RETURNING id INTO v_disco_res;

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
  -- B1 : une commande ne s'écrit pas en direct (montant, « servie ») ; confirmer / annuler reste possible.
  BEGIN
    UPDATE vip_table_orders SET total_amount = 1 WHERE id = v_order;
    RAISE EXCEPTION 'SMOKE_FAIL org_host a écrit le montant d''une commande';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_club_order := vip_create_table_order(p_reservation_id => v_res2,
                    p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
  BEGIN
    UPDATE vip_table_orders SET status = 'served', served_at = now() WHERE id = v_club_order;
    RAISE EXCEPTION 'SMOKE_FAIL org_host a servi une commande hors RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE vip_table_orders SET status = 'cancelled' WHERE id = v_club_order AND status = 'confirmed';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host ne peut pas annuler une commande'; END IF;
  v_log := v_log || ' commande_bornée=ok';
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

  -- ── B1 : les gérants gardent EXACTEMENT leurs droits d'avant (aucune écriture directe d'argent) ──────────
  PERFORM set_config('role', 'postgres', true);
  SELECT r.id INTO v_res1 FROM table_reservations r JOIN table_zones z ON z.id = r.zone_id
   WHERE r.event_id = v_club_event AND r.status = 'paid' AND z.venue_id = 'womber' LIMIT 1;
  -- manager « tables » du club
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_manager, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_manager::text, true);
  PERFORM set_config('role', 'authenticated', true);
  UPDATE table_reservations SET minimum_spend = 999, collab_split = '{}'::jsonb WHERE id = v_res1;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL manager « tables » écrit une réservation en direct'; END IF;
  IF is_event_org_vip_host(v_club_event) THEN RAISE EXCEPTION 'SMOKE_FAIL manager vu comme serveur d''organisateur'; END IF;
  -- éditeur d'équipe de l'organisateur, co-hôte éditeur : sur Rooftop
  FOREACH v_err IN ARRAY ARRAY[c_editor::text, c_cohost::text] LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_err, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_err, true);
    -- Droits d'AVANT (préexistants, hors S1) : la policy « Door staff can scan organizer reservations »
    -- (is_event_door_staff : équipe admin / éditeur / scanner, co-hôte éditeur) et « Event table managers update event
    -- orders » (can_manage_event_vip_tables). S1 ne doit RIEN y ajouter : on attend exactement ces lignes-là.
    SELECT count(*) INTO v_ok_n FROM table_reservations r
     WHERE r.event_id = c_rooftop AND is_event_door_staff(v_err::uuid, r.event_id);
    UPDATE table_reservations SET minimum_spend = 999, collab_split = '{}'::jsonb, newsletter_opt_in = true
     WHERE event_id = c_rooftop;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> v_ok_n THEN RAISE EXCEPTION 'SMOKE_FAIL % écrit % réservation(s) de Rooftop (droits d''avant : %)', v_err, v_n, v_ok_n; END IF;
    v_log := v_log || format(' %s:résas_avant=%s', left(v_err, 4), v_ok_n);
    SELECT count(*) INTO v_ok_n FROM vip_table_orders o
     WHERE o.event_id = c_rooftop AND can_manage_event_vip_tables(v_err::uuid, o.event_id);
    UPDATE vip_table_orders SET notes = notes WHERE event_id = c_rooftop;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> v_ok_n THEN RAISE EXCEPTION 'SMOKE_FAIL % écrit % commande(s) de Rooftop (droits d''avant : %)', v_err, v_n, v_ok_n; END IF;
    IF is_event_org_vip_host(c_rooftop) THEN RAISE EXCEPTION 'SMOKE_FAIL % vu comme serveur d''organisateur', v_err; END IF;
  END LOOP;
  v_log := v_log || ' gérants_inchangés=ok';

  -- ── I1 : un poste chez un organisateur n'ouvre pas le club du profil ──────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org_host_b, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org_host_b::text, true);
  IF NOT is_event_org_vip_host(c_rooftop) THEN RAISE EXCEPTION 'SMOKE_FAIL org_host_b pas serveur de sa soirée'; END IF;
  IF is_event_vip_host(c_org_host_b, v_club_event) THEN RAISE EXCEPTION 'SMOKE_FAIL org_host_b serveur du club de son profil'; END IF;
  SELECT count(*) INTO v_n FROM table_reservations WHERE event_id = v_club_event;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host_b lit % réservation(s) du club de son profil', v_n; END IF;
  SELECT count(*) INTO v_n FROM get_my_vip_events() g WHERE g.event_id = v_club_event;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL soirée du club listée pour org_host_b'; END IF;
  SELECT count(*) INTO v_n FROM vip_quick_items WHERE venue_id = 'womber';
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL boutons rapides du club lisibles par org_host_b'; END IF;
  SELECT count(*) INTO v_n FROM vip_consumptions WHERE venue_id = 'womber';
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL consos du club lisibles par org_host_b'; END IF;
  UPDATE table_reservations SET vip_status = vip_status WHERE id = v_res1;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host_b écrit une réservation du club'; END IF;
  BEGIN
    PERFORM vip_serve_items(p_reservation_id => v_res1,
              p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
    RAISE EXCEPTION 'SMOKE_FAIL org_host_b sert une table du club';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM create_manual_table_reservation(p_event_id => v_club_event, p_zone_id => v_club_zone, p_full_name => 'X');
    RAISE EXCEPTION 'SMOKE_FAIL org_host_b crée un walk-in au club';
  EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL;
  END;
  v_log := v_log || ' club_du_profil_fermé=ok';

  -- ── I2 / I3 : soirée de l'organisateur CHEZ un club ──────────────────────────────────────────────────────
  PERFORM set_config('role', 'postgres', true);
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  UPDATE table_reservations SET entry_scanned = true, checked_in_at = now() WHERE id = v_disco_res;      -- la porte
  INSERT INTO vip_table_orders (table_reservation_id, venue_id, status, total_amount, notes)           -- le client
  VALUES (v_disco_res, 'womber', 'pending', 10, 'smoke') RETURNING id INTO v_disco_order;
  PERFORM set_config('role', 'authenticated', true);
  FOREACH v_err IN ARRAY ARRAY[c_org_host::text, c_club_host::text] LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_err, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_err, true);
    SELECT count(*) INTO v_n FROM staff_notifications
     WHERE reference_id = v_disco_res AND notification_type = 'vip_entry' AND target_role = 'vip_host';
    IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL % lit % arrivée(s) VIP pour une seule table', v_err, v_n; END IF;
    SELECT count(*) INTO v_n FROM staff_notifications
     WHERE reference_id = v_disco_order AND notification_type = 'vip_order_request' AND target_role = 'vip_host';
    IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL % lit % demande(s) de commande', v_err, v_n; END IF;
  END LOOP;
  v_log := v_log || ' une_notif_par_personne=ok demande_commande_orga=ok';

  -- ── R1 : le club « fantôme » du profil d'un serveur d'organisateur ne donne aucune notification de ce club ──────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org_host_b, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org_host_b::text, true);
  SELECT count(*) INTO v_n FROM staff_notifications WHERE venue_id = 'womber';
  IF v_n <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host_b lit % notification(s) du club de son profil', v_n; END IF;
  SELECT count(*) INTO v_n FROM staff_notifications WHERE reference_id IN (v_disco_res, v_disco_order);
  IF v_n <> 2 THEN RAISE EXCEPTION 'SMOKE_FAIL org_host_b lit % notification(s) de Disco au lieu de 2 (arrivée + commande)', v_n; END IF;
  -- Les lecteurs légitimes du club gardent ce qu'ils lisaient : leur poste et « tout le staff » (videur, barman,
  -- vestiaire, serveur VIP) ; tout (propriétaire). Référence = règle d'avant, évaluée en postgres.
  FOREACH v_err IN ARRAY ARRAY[
      'c9559229-023c-470e-b5e2-339c0708b061:bouncer', 'd9f3f907-0167-46dd-bd12-be1e5942e339:barman',
      'd4cbb67c-8f6d-47e1-8320-5dd64bf99755:cloakroom', '95958e40-117d-4302-960d-652864d1bb9b:vip_host',
      'a810aed8-1b10-4e41-b325-4bf07f657d72:*'] LOOP
    PERFORM set_config('role', 'postgres', true);
    SELECT count(*) INTO v_ok_n FROM staff_notifications n
     WHERE n.venue_id = 'womber'
       AND (split_part(v_err, ':', 2) = '*' OR n.target_role IN (split_part(v_err, ':', 2), 'all_staff'));
    PERFORM set_config('role', 'authenticated', true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', split_part(v_err, ':', 1), 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', split_part(v_err, ':', 1), true);
    SELECT count(*) INTO v_n FROM staff_notifications n
     WHERE n.venue_id = 'womber'
       AND (split_part(v_err, ':', 2) = '*' OR n.target_role IN (split_part(v_err, ':', 2), 'all_staff'));
    IF v_n <> v_ok_n THEN
      RAISE EXCEPTION 'SMOKE_FAIL lecteur légitime % : % notification(s) au lieu de %', split_part(v_err, ':', 2), v_n, v_ok_n;
    END IF;
  END LOOP;
  v_log := v_log || ' club_fantôme_sans_notif=ok lecteurs_club_inchangés=ok';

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
    v_club_order := vip_create_table_order(p_reservation_id => v_res1,
                      p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_menu, 'quantity', 1)));
    BEGIN
      UPDATE vip_table_orders SET total_amount = 1 WHERE id = v_club_order;
      RAISE EXCEPTION 'SMOKE_FAIL serveur de club écrit le montant d''une commande';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    UPDATE vip_table_orders SET status = 'cancelled' WHERE id = v_club_order AND status = 'confirmed';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL serveur de club ne peut plus annuler une commande'; END IF;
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
