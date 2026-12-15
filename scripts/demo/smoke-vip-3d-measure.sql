-- Smoke de la mesure de la réservation en 3D (migration 20270114100000_vip_3d_measure.sql, après le socle).
-- ANNULÉ : finit par RAISE EXCEPTION 'SMOKE_OK …'. Répétition :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-3d-measure.sql 20270114100000_vip_3d_measure.sql
-- Périmètre DÉMO : club womber et une de ses soirées à venir, organisateur organizer@womber.fr.
-- Joue : la ref `plan3d` du tunnel (acceptée, dédoublonnée, une ref inconnue toujours refusée), la lecture
-- `vip_3d_stats` (droits, comptes, rien avant l'activation), et la réactivation qui annule la demande née de la coupure.
DO $smoke$
DECLARE
  c_venue    constant text := 'womber';
  c_owner    constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  c_org      constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9';
  c_nobody   constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5';
  v_event uuid; v_other uuid; v_p1 uuid := gen_random_uuid(); v_plan0 jsonb; v_plan jsonb; v_bg text; v_at timestamptz;
  v_j jsonb; v_n int; v_res uuid; v_req uuid; v_log text := ''; v_tag text := 'smoke3d-' || left(gen_random_uuid()::text, 8);
BEGIN
  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  DELETE FROM vip_3d_packages WHERE venue_id = c_venue OR organizer_user_id = c_org;
  DELETE FROM vip_3d_requests WHERE venue_id = c_venue OR organizer_user_id = c_org;
  -- De préférence une soirée qui a déjà une réservation de table payée (pour jouer « réservations passées par la 3D »).
  SELECT e.id INTO v_event FROM events e WHERE e.venue_id = c_venue AND e.is_active
   ORDER BY EXISTS (SELECT 1 FROM table_reservations tr WHERE tr.event_id = e.id AND tr.status IN ('paid', 'confirmed')) DESC,
            (e.start_at > now()) DESC, e.start_at
   LIMIT 1;
  SELECT id INTO v_other FROM events WHERE venue_id = c_venue AND is_active AND id <> v_event ORDER BY start_at DESC LIMIT 1;
  SELECT layout, background_image_url, updated_at INTO v_plan0, v_bg, v_at FROM venue_floor_plans WHERE venue_id = c_venue AND event_id IS NULL;
  IF v_event IS NULL OR v_other IS NULL OR v_plan0 IS NULL THEN RAISE EXCEPTION 'SMOKE_SETUP données démo absentes'; END IF;
  DELETE FROM event_funnel_events WHERE event_id IN (v_event, v_other) AND step = 'opened' AND ref_id = 'plan3d';
  -- Paquet actif depuis une heure : ce qui s'est passé avant ne compte pas.
  INSERT INTO vip_3d_packages (id, venue_id, manifest, storage_prefix, plan_fingerprint, plan_snapshot, status, activated_at)
  VALUES (v_p1, c_venue, '{"format": 1}', 'v-womber/' || v_p1 || '/', vip_plan_geometry_fingerprint(v_plan0), v_plan0, 'active', now() - interval '1 hour');

  -- ── 1. Le tunnel accepte `plan3d`, refuse toujours une ref inconnue, et ne compte pas deux fois ───────────────────
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('role', 'anon', true);
  PERFORM track_event_funnel(v_tag || '-A', v_event, 'opened', 'tables', 'plan3d', NULL, NULL, NULL, 'mobile', 'social');
  PERFORM track_event_funnel(v_tag || '-A', v_event, 'opened', 'tables', 'plan3d', NULL, NULL, NULL, 'mobile', 'social');
  PERFORM track_event_funnel(v_tag || '-A', v_event, 'opened', 'tables', 'plan3d_autre');
  PERFORM track_event_funnel(v_tag || '-A', v_event, 'opened', 'tables', 'plan');
  PERFORM track_event_funnel(v_tag || '-A', v_event, 'selected', 'tables', gen_random_uuid()::text, 1, 50000);
  PERFORM track_event_funnel(v_tag || '-B', v_event, 'opened', 'tables', 'plan3d');
  PERFORM track_event_funnel(v_tag || '-B', v_event, 'selected', 'tickets', gen_random_uuid()::text, 2, 4000);
  PERFORM track_event_funnel(v_tag || '-C', v_event, 'selected', 'tables', gen_random_uuid()::text, 1, 50000);
  PERFORM track_event_funnel(v_tag || '-E', v_other, 'opened', 'tables', 'plan3d');

  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM event_funnel_events WHERE session_id = v_tag || '-A' AND step = 'opened';
  IF v_n <> 2 OR (SELECT count(*) FROM event_funnel_events WHERE session_id = v_tag || '-A' AND step = 'opened' AND ref_id = 'plan3d' AND pillar = 'tables') <> 1
     OR EXISTS (SELECT 1 FROM event_funnel_events WHERE session_id LIKE v_tag || '%' AND ref_id = 'plan3d_autre') THEN
    RAISE EXCEPTION 'SMOKE_FAIL tunnel : % ouvertures pour la visite A (attendu 2 : plan3d une fois, plan une fois)', v_n;
  END IF;
  -- Une visite d'AVANT l'activation, et une réservation née de la visite A (une autre née de la visite C, sans 3D).
  INSERT INTO event_funnel_events (session_id, event_id, step, pillar, ref_id, created_at)
  VALUES (v_tag || '-D', v_event, 'opened', 'tables', 'plan3d', now() - interval '2 hours');
  SELECT id INTO v_res FROM table_reservations WHERE event_id = v_event AND status IN ('paid', 'confirmed') ORDER BY created_at LIMIT 1;
  IF v_res IS NOT NULL THEN
    UPDATE table_reservations SET tracking_funnel_sid = v_tag || '-A', created_at = now() WHERE id = v_res;
    UPDATE table_reservations SET tracking_funnel_sid = v_tag || '-C'
     WHERE id = (SELECT id FROM table_reservations WHERE event_id = v_event AND status IN ('paid', 'confirmed') AND id <> v_res LIMIT 1);
  END IF;
  v_log := v_log || 'tunnel : plan3d accepté une fois, ref inconnue refusée · ';

  -- ── 2. La lecture : droits ────────────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_nobody, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_nobody::text, true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    PERFORM vip_3d_stats(c_venue);
    RAISE EXCEPTION 'SMOKE_FAIL lecture ouverte à un compte sans droit';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'not_allowed%' THEN RAISE EXCEPTION 'SMOKE_FAIL sans droit : %', SQLERRM; END IF;
  END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  BEGIN
    PERFORM vip_3d_stats(c_venue);
    RAISE EXCEPTION 'SMOKE_FAIL l''organisateur lit les chiffres du club';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'not_allowed%' THEN RAISE EXCEPTION 'SMOKE_FAIL organisateur sur le club : %', SQLERRM; END IF;
  END;
  BEGIN
    PERFORM vip_3d_stats(c_venue, c_org);
    RAISE EXCEPTION 'SMOKE_FAIL deux portées acceptées';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_scope_required%' THEN RAISE EXCEPTION 'SMOKE_FAIL deux portées : %', SQLERRM; END IF;
  END;
  -- Sans paquet : rien, sans erreur.
  v_j := vip_3d_stats(NULL, c_org);
  IF v_j->'since' <> 'null'::jsonb OR (v_j->>'opened')::int <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL organisateur sans paquet %', v_j; END IF;

  -- ── 3. La lecture : comptes ───────────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  v_j := vip_3d_stats(c_venue);
  v_n := (v_res IS NOT NULL)::int;
  -- Ouvertures : A, B (soirée 1) et E (soirée 2) ; D est d'avant l'activation. Choix : A seulement (B a choisi un
  -- billet, C n'a pas ouvert la 3D). Réservation : celle née de A.
  IF (v_j->>'opened')::int <> 3 OR (v_j->>'chosen')::int <> 1 OR (v_j->>'events')::int <> 2 OR v_j->>'since' IS NULL
     OR (v_j->>'reserved')::int <> v_n THEN
    RAISE EXCEPTION 'SMOKE_FAIL comptes %', v_j;
  END IF;
  v_log := v_log || format('lecture : 3 visites, 1 table choisie, %s, 2 soirées, rien d''avant l''activation, droits · ',
                           CASE WHEN v_res IS NULL THEN 'réservation non jouée (aucune réservation démo sur la soirée)' ELSE '1 réservation' END);

  -- ── 4. Réactiver la 3D annule la demande de mise à jour née de la coupure ─────────────────────────────────────────
  v_plan := jsonb_set(v_plan0, '{tables,0,x}', to_jsonb(q.x + 30)) FROM (SELECT (v_plan0 #>> '{tables,0,x}')::numeric AS x) q;
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan, v_bg, v_at)->>'updated_at')::timestamptz;
  IF (vip_3d_state(c_venue))->'package'->>'status' <> 'outdated' THEN RAISE EXCEPTION 'SMOKE_FAIL la coupure n''a pas eu lieu'; END IF;
  v_j := vip_3d_request(c_venue, NULL, NULL, NULL, 'Paul Démo', '+33612345678');
  v_req := (v_j->>'request_id')::uuid;
  IF v_j->>'kind' <> 'update' THEN RAISE EXCEPTION 'SMOKE_FAIL demande pas « update »'; END IF;
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan0, v_bg, v_at)->>'updated_at')::timestamptz;
  v_j := vip_3d_reactivate(c_venue);
  IF v_j->>'status' <> 'active' OR (v_j->>'cancelled_requests')::int <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL réactivation %', v_j; END IF;
  v_j := vip_3d_state(c_venue);
  IF v_j->'package'->>'status' <> 'active' OR v_j->'request'->>'status' <> 'cancelled' OR v_j->'request'->>'id' <> v_req::text THEN
    RAISE EXCEPTION 'SMOKE_FAIL la demande née de la coupure est restée ouverte : %', v_j->'request';
  END IF;

  -- Une demande de mise à jour faite AVANT la coupure n'est pas touchée (elle ne vient pas d'elle).
  v_req := (vip_3d_request(c_venue, NULL, NULL, NULL, 'Paul Démo', '+33612345678')->>'request_id')::uuid;
  PERFORM set_config('role', 'postgres', true);
  UPDATE vip_3d_requests SET created_at = now() - interval '1 day' WHERE id = v_req;
  PERFORM set_config('role', 'authenticated', true);
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan, v_bg, v_at)->>'updated_at')::timestamptz;
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan0, v_bg, v_at)->>'updated_at')::timestamptz;
  v_j := vip_3d_reactivate(c_venue);
  IF (v_j->>'cancelled_requests')::int <> 0 OR (vip_3d_state(c_venue))->'request'->>'status' <> 'to_contact' THEN
    RAISE EXCEPTION 'SMOKE_FAIL une demande d''avant la coupure a été annulée';
  END IF;
  v_log := v_log || 'réactivation : demande née de la coupure annulée, demande plus ancienne gardée';

  RAISE EXCEPTION 'SMOKE_OK vip-3d-measure : %', v_log;
END;
$smoke$;
