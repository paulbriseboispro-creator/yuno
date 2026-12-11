-- Smoke « tables voisines » (migration 20270103100000, après S1 et le socle, déjà en prod au 09/12).
-- ANNULÉ : tout finit par RAISE EXCEPTION 'SMOKE_OK …'. Répétition :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-extra-tables.sql 20270103100000_vip_extra_tables.sql
-- Rôles : serveur VIP de l'organisateur (alex.door@), organisateur démo (organizer@), propriétaire du club womber.
-- Soirées : « Rooftop Session » (sans club, plan de soirée posé ici) et « Yuno Reggaeton Party » (club womber, plan du club).
DO $smoke$
DECLARE
  c_rooftop constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_club_ev constant uuid := '86e2e679-d458-42b5-9efe-3febcfccecb3';
  c_org     constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9'; -- organizer@womber.fr
  c_host    constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5'; -- alex.door@womber.fr
  c_owner   constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72'; -- propriétaire de womber
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid(); t4 uuid := gen_random_uuid();
  ca text; cb text;
  v_zone uuid; v_res1 uuid; v_res2 uuid; v_club_res uuid;
  v_j jsonb; v_k jsonb; v_rq uuid := gen_random_uuid(); v_n int; v_log text := ''; v_s1 uuid; v_s2 uuid; v_tok text;
  v_extras text[];
BEGIN
  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  SELECT id INTO v_res1 FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' ORDER BY created_at LIMIT 1;
  SELECT id INTO v_res2 FROM table_reservations WHERE event_id = c_rooftop AND status = 'paid' AND id <> v_res1 ORDER BY created_at LIMIT 1;
  SELECT zone_id INTO v_zone FROM table_reservations WHERE id = v_res1;
  SELECT id INTO v_club_res FROM table_reservations WHERE event_id = c_club_ev AND status = 'paid' ORDER BY created_at LIMIT 1;
  -- Deux tables de la catégorie de la réservation (D3 : une autre catégorie demanderait un ajustement).
  SELECT t->>'id' INTO ca FROM jsonb_array_elements(_vip_event_layout(c_club_ev)->'tables') t
   WHERE t->>'zoneId' = (SELECT zone_id::text FROM table_reservations WHERE id = v_club_res) ORDER BY t->>'id' LIMIT 1;
  SELECT t->>'id' INTO cb FROM jsonb_array_elements(_vip_event_layout(c_club_ev)->'tables') t
   WHERE t->>'zoneId' = (SELECT zone_id::text FROM table_reservations WHERE id = v_club_res) AND t->>'id' <> ca ORDER BY t->>'id' LIMIT 1;
  IF v_res1 IS NULL OR v_res2 IS NULL OR v_club_res IS NULL OR ca IS NULL OR cb IS NULL THEN
    RAISE EXCEPTION 'SMOKE_SETUP données démo absentes (% % % % %)', v_res1, v_res2, v_club_res, ca, cb;
  END IF;
  UPDATE events SET start_at = now() - interval '1 hour', end_at = now() + interval '5 hours', vip_qr_ordering_enabled = true
   WHERE id IN (c_rooftop, c_club_ev);
  UPDATE table_reservations SET assigned_table_id = NULL, requested_table_id = NULL, placement_status = 'none',
         vip_status = 'waiting', checked_in_at = NULL, extra_table_ids = '{}'
   WHERE event_id IN (c_rooftop, c_club_ev);
  UPDATE table_reservations SET zone_id = v_zone WHERE id = v_res2;
  UPDATE table_zones SET tables_count = 20 WHERE id = v_zone;  -- la zone de démo est pleine : on teste la table, pas la jauge
  DELETE FROM venue_floor_plans WHERE event_id = c_rooftop;
  INSERT INTO venue_floor_plans (venue_id, event_id, layout)
  VALUES (NULL, c_rooftop, jsonb_build_object('version', 2, 'tables', jsonb_build_array(
      jsonb_build_object('id', t1, 'name', 'Table 1', 'zoneId', v_zone, 'x', 10, 'y', 10, 'width', 30, 'height', 30, 'capacity', 6),
      jsonb_build_object('id', t2, 'name', 'Table 2', 'zoneId', v_zone, 'x', 50, 'y', 10, 'width', 30, 'height', 30, 'capacity', 6),
      jsonb_build_object('id', t3, 'name', 'Table 3', 'zoneId', v_zone, 'x', 90, 'y', 10, 'width', 30, 'height', 30, 'capacity', 6),
      jsonb_build_object('id', t4, 'name', 'Table 4', 'zoneId', v_zone, 'x', 130, 'y', 10, 'width', 30, 'height', 30, 'capacity', 6))));
  INSERT INTO org_staff (organizer_user_id, user_id, email, display_name, role, invitation_status)
  VALUES (c_org, c_host, 'alex.door@womber.fr', 'Alex (smoke)', 'vip_host', 'accepted')
    ON CONFLICT (organizer_user_id, email, role) DO UPDATE SET invitation_status = 'accepted', user_id = EXCLUDED.user_id;

  -- ── 1. Serveur VIP : installer, combiner, rejouer, refus ──────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  PERFORM set_config('role', 'authenticated', true);

  BEGIN
    PERFORM vip_set_extra_table(v_res1, t2::text, true, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL voisine sans table principale acceptée';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM vip_install_table(v_res1, gen_random_uuid(), t1::text);
  v_j := vip_set_extra_table(v_res1, t2::text, true, v_rq);
  IF NOT (v_j->>'changed')::boolean OR v_j->'extra_table_ids' <> jsonb_build_array(t2::text)
     OR v_j->'extra_tables'->0->>'label' IS NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL combiner %', v_j;
  END IF;
  v_k := vip_set_extra_table(v_res1, t2::text, true, v_rq);
  IF NOT COALESCE((v_k->>'replayed')::boolean, false) THEN RAISE EXCEPTION 'SMOKE_FAIL rejeu %', v_k; END IF;
  BEGIN
    PERFORM vip_set_extra_table(v_res1, t1::text, true, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL table principale ajoutée comme voisine';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM vip_set_extra_table(v_res1, gen_random_uuid()::text, true, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL table hors plan acceptée';
  EXCEPTION WHEN SQLSTATE 'YU009' THEN NULL;
  END;
  -- Écriture directe : refusée (ou invisible), jamais appliquée.
  BEGIN
    UPDATE table_reservations SET extra_table_ids = ARRAY[t4::text] WHERE id = v_res1;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('role', 'postgres', true);
  SELECT extra_table_ids INTO v_extras FROM table_reservations WHERE id = v_res1;
  IF v_extras <> ARRAY[t2::text] THEN RAISE EXCEPTION 'SMOKE_FAIL écriture directe des voisines passée %', v_extras; END IF;
  PERFORM set_config('role', 'authenticated', true);
  v_log := v_log || ' serveur=ok';

  -- ── 2. Conflit entre deux réservations ────────────────────────────────────────────────────────────────────────────
  BEGIN
    PERFORM vip_install_table(v_res2, gen_random_uuid(), t2::text);
    RAISE EXCEPTION 'SMOKE_FAIL installé sur la voisine d''un autre groupe';
  EXCEPTION WHEN SQLSTATE 'YU007' THEN NULL;
  END;
  BEGIN
    PERFORM vip_set_table_placement(v_res2, 'assign', t2::text);
    RAISE EXCEPTION 'SMOKE_FAIL placé sur la voisine d''un autre groupe';
  EXCEPTION WHEN SQLSTATE 'YU007' THEN NULL;
  END;
  PERFORM vip_install_table(v_res2, gen_random_uuid(), t3::text);
  BEGIN
    PERFORM vip_set_extra_table(v_res2, t2::text, true, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL voisine prise deux fois';
  EXCEPTION WHEN SQLSTATE 'YU007' THEN NULL;
  END;
  BEGIN
    PERFORM vip_set_extra_table(v_res2, t1::text, true, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL table principale d''un autre groupe prise comme voisine';
  EXCEPTION WHEN SQLSTATE 'YU007' THEN NULL;
  END;
  v_log := v_log || ' conflit=refusé';

  -- ── 3. Organisateur : ajout manuel et blocage refusés, lectures ──────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  BEGIN
    PERFORM create_manual_table_reservation(c_rooftop, v_zone, 'Smoke Manuel', NULL, 'smoke.manuel@example.com', 2, 0, 0, t2);
    RAISE EXCEPTION 'SMOKE_FAIL ajout manuel sur une voisine';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM vip_set_table_block(c_rooftop, t2::text, true);
    RAISE EXCEPTION 'SMOKE_FAIL voisine bloquée';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  SELECT count(*) INTO v_n FROM get_event_table_availability(c_rooftop)
   WHERE assigned_table_id = t2::text AND placement_status = 'combined' AND zone_id IS NULL;
  IF v_n <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL disponibilité sans la voisine (%)', v_n; END IF;
  v_j := vip_tonight(c_rooftop);
  IF (v_j->'figures'->>'tables_taken')::int < 3 THEN RAISE EXCEPTION 'SMOKE_FAIL tables prises %', v_j->'figures'; END IF;
  SELECT r INTO v_k FROM jsonb_array_elements(v_j->'reservations') r WHERE r->>'id' = v_res1::text;
  IF v_k->'extra_table_ids' <> jsonb_build_array(t2::text) THEN RAISE EXCEPTION 'SMOKE_FAIL vip_tonight %', v_k; END IF;
  PERFORM vip_table_qr_ensure(NULL, c_rooftop);
  -- L'organisateur ne touche pas aux tables d'un club qui ne l'a pas invité.
  BEGIN
    PERFORM vip_set_extra_table(v_club_res, cb, true, gen_random_uuid());
    RAISE EXCEPTION 'SMOKE_FAIL organisateur sur la réservation d''un club';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || ' orga=ok';

  -- ── 4. Vente en ligne de la voisine refusée (chemin du paiement, clé service) ─────────────────────────────────────
  PERFORM set_config('role', 'postgres', true);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  BEGIN
    PERFORM reserve_table_slot(c_rooftop, v_zone, NULL, NULL, NULL, 'smoke.vente@example.com', true, 2, 0, 0, 0,
                               'pending', 'SMOKE-QR-' || gen_random_uuid(), 'Smoke Vente', NULL, NULL, false, false,
                               t2::text, 'requested', NULL);
    RAISE EXCEPTION 'SMOKE_FAIL vente en ligne de la voisine';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  v_log := v_log || ' vente_voisine=refusée';

  -- ── 5. QR de la voisine : même session, même code que la table principale ────────────────────────────────────────
  SELECT id INTO v_s1 FROM vip_table_sessions WHERE reservation_id = v_res1 AND closed_at IS NULL;
  SELECT token INTO v_tok FROM vip_table_qr_codes WHERE event_id = c_rooftop AND table_id = t2::text AND revoked_at IS NULL;
  SELECT session_id INTO v_s2 FROM _vip_qr_resolve(v_tok);
  IF v_s1 IS NULL OR v_s2 IS DISTINCT FROM v_s1 THEN RAISE EXCEPTION 'SMOKE_FAIL QR voisine % ≠ %', v_s2, v_s1; END IF;
  SELECT token INTO v_tok FROM vip_table_qr_codes WHERE event_id = c_rooftop AND table_id = t4::text AND revoked_at IS NULL;
  SELECT session_id INTO v_s2 FROM _vip_qr_resolve(v_tok);
  IF v_s2 IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL QR d''une table libre ouvre une session'; END IF;
  v_log := v_log || ' qr=même_code';

  -- ── 6. Déplacer, retirer, libérer, annuler ────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_host, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_host::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM vip_set_extra_table(v_res1, t4::text, true, gen_random_uuid());
  PERFORM vip_set_table_placement(v_res1, 'assign', t2::text);             -- la principale part sur une voisine
  PERFORM set_config('role', 'postgres', true);
  SELECT extra_table_ids INTO v_extras FROM table_reservations WHERE id = v_res1;
  IF v_extras <> ARRAY[t4::text] THEN RAISE EXCEPTION 'SMOKE_FAIL déplacement : voisines %', v_extras; END IF;
  PERFORM set_config('role', 'authenticated', true);
  v_j := vip_set_extra_table(v_res1, t4::text, false, gen_random_uuid());
  IF v_j->'extra_table_ids' <> '[]'::jsonb THEN RAISE EXCEPTION 'SMOKE_FAIL retirer %', v_j; END IF;
  PERFORM vip_set_extra_table(v_res1, t1::text, true, gen_random_uuid());
  PERFORM vip_finish_table(v_res1, gen_random_uuid(), true);
  PERFORM vip_set_extra_table(v_res2, t4::text, true, gen_random_uuid());
  PERFORM set_config('role', 'postgres', true);
  SELECT extra_table_ids INTO v_extras FROM table_reservations WHERE id = v_res1;
  IF cardinality(v_extras) <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL libérer garde les voisines %', v_extras; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);  -- annulation = remboursement serveur
  PERFORM set_config('request.jwt.claim.sub', '', true);
  UPDATE table_reservations SET status = 'cancelled' WHERE id = v_res2;
  SELECT extra_table_ids INTO v_extras FROM table_reservations WHERE id = v_res2;
  IF cardinality(v_extras) <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL annuler garde les voisines %', v_extras; END IF;
  SELECT count(*) INTO v_n FROM vip_activity WHERE event_id = c_rooftop AND kind IN ('combined', 'uncombined')
     AND created_at >= now() - interval '1 minute';
  IF v_n < 5 THEN RAISE EXCEPTION 'SMOKE_FAIL fil d''activité (% lignes)', v_n; END IF;
  v_log := v_log || ' déplacer+retirer+libérer+annuler=ok fil=' || v_n;

  -- ── 7. Club : le propriétaire combine sur une soirée du club ─────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM vip_install_table(v_club_res, gen_random_uuid(), ca);
  v_j := vip_set_extra_table(v_club_res, cb, true, gen_random_uuid());
  IF v_j->'extra_table_ids' <> jsonb_build_array(cb) THEN RAISE EXCEPTION 'SMOKE_FAIL club %', v_j; END IF;
  v_log := v_log || ' club=ok';

  PERFORM set_config('role', 'postgres', true);
  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END;
$smoke$;
