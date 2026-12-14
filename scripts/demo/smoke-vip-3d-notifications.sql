-- Smoke des notifications 3D en trois langues (migration 20270111100000_vip_3d_notifications_i18n.sql, après le socle
-- 20270110100000). ANNULÉ : finit par RAISE EXCEPTION 'SMOKE_OK …'. Répétition :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-3d-notifications.sql 20270111100000_vip_3d_notifications_i18n.sql
-- Périmètre DÉMO : club womber (propriétaire passé en anglais le temps du test), organisateur organizer@womber.fr
-- (passé en espagnol) et sa soirée « Rooftop Session ». Joue les VRAIS émetteurs : activation, coupure par le
-- déclencheur du plan (club, puis soirée d'organisateur), refus d'une demande.
DO $smoke$
DECLARE
  c_venue    constant text := 'womber';
  c_rooftop  constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_owner    constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  c_org      constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9';
  c_admin    constant uuid := 'fceae0a5-d888-48f2-8c99-7c32c9559476';
  v_p1 uuid := gen_random_uuid(); v_p2 uuid := gen_random_uuid(); v_p3 uuid := gen_random_uuid();
  v_plan0 jsonb; v_rplan0 jsonb; v_req uuid; v_n record; v_log text := ''; v_k text; v_l text;

BEGIN
  -- ── 0. Les textes, langue par langue ; langue inconnue ou absente → français ──────────────────────────────────────
  FOREACH v_k IN ARRAY ARRAY['live', 'outdated', 'outdated_event'] LOOP
    IF (SELECT count(DISTINCT _vip_3d_notify_text(v_k, l)->>'title') FROM unnest(ARRAY['fr', 'en', 'es']) l) <> 3
       OR (SELECT count(DISTINCT _vip_3d_notify_text(v_k, l)->>'message') FROM unnest(ARRAY['fr', 'en', 'es']) l) <> 3
       OR _vip_3d_notify_text(v_k, 'de') IS DISTINCT FROM _vip_3d_notify_text(v_k, 'fr')
       OR _vip_3d_notify_text(v_k, NULL) IS DISTINCT FROM _vip_3d_notify_text(v_k, 'fr') THEN
      RAISE EXCEPTION 'SMOKE_FAIL textes « % »', v_k;
    END IF;
  END LOOP;
  FOREACH v_l IN ARRAY ARRAY['fr', 'en', 'es'] LOOP
    IF _vip_3d_notify_text('refused', v_l)->>'title' <> '[à valider]' THEN RAISE EXCEPTION 'SMOKE_FAIL refus : mot non validé remplacé'; END IF;
  END LOOP;
  IF _vip_3d_notify_text('inconnu', 'fr') IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL type inconnu'; END IF;

  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  DELETE FROM vip_3d_event_cuts WHERE event_id = c_rooftop;
  DELETE FROM vip_3d_packages WHERE venue_id = c_venue OR organizer_user_id = c_org;
  DELETE FROM vip_3d_requests WHERE venue_id = c_venue OR organizer_user_id = c_org;
  UPDATE profiles SET preferred_language = 'en' WHERE id = c_owner;
  UPDATE profiles SET preferred_language = 'es' WHERE id = c_org;
  SELECT layout INTO v_plan0 FROM venue_floor_plans WHERE venue_id = c_venue AND event_id IS NULL;
  SELECT layout INTO v_rplan0 FROM venue_floor_plans WHERE event_id = c_rooftop;
  IF v_plan0 IS NULL OR v_rplan0 IS NULL THEN RAISE EXCEPTION 'SMOKE_SETUP plans démo absents'; END IF;

  INSERT INTO vip_3d_requests (organizer_user_id, event_id, contact_name, contact_email, plan_fingerprint, plan_snapshot)
  VALUES (c_org, c_rooftop, 'Smoke', 'organizer@womber.fr', vip_plan_geometry_fingerprint(v_rplan0), v_rplan0) RETURNING id INTO v_req;
  INSERT INTO vip_3d_packages (id, venue_id, manifest, storage_prefix, plan_fingerprint, plan_snapshot)
  VALUES (v_p1, c_venue, '{"format": 1}', 'v-womber/' || v_p1 || '/', vip_plan_geometry_fingerprint(v_plan0), v_plan0);
  INSERT INTO vip_3d_packages (id, organizer_user_id, manifest, storage_prefix, plan_fingerprint, plan_snapshot)
  VALUES (v_p2, c_org, '{"format": 1}', 'o-' || c_org || '/' || v_p2 || '/', vip_plan_geometry_fingerprint(v_rplan0), v_rplan0);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  PERFORM set_config('role', 'authenticated', true);

  -- ── 1. Plan 3D en ligne : club en anglais, organisateur en espagnol ───────────────────────────────────────────────
  PERFORM admin_vip_3d_activate(v_p1, 'smoke langues');
  PERFORM admin_vip_3d_activate(v_p2, 'smoke langues');
  -- ── 2. Réponse à une demande (refus) : le repère provisoire, quelle que soit la langue ────────────────────────────
  PERFORM admin_vip_3d_request_set(v_req, 'refuse', NULL, 'smoke langues');

  PERFORM set_config('role', 'postgres', true);
  SELECT title, message INTO v_n FROM staff_notifications WHERE venue_id = c_venue AND notification_type = 'vip_3d_live' AND reference_id = v_p1;
  IF v_n.title IS DISTINCT FROM 'Your 3D floor plan is live' OR v_n.message NOT LIKE 'Your customers can now%' THEN
    RAISE EXCEPTION 'SMOKE_FAIL en ligne, club anglais : % / %', v_n.title, v_n.message;
  END IF;
  SELECT title, message INTO v_n FROM organizer_notifications WHERE organizer_user_id = c_org AND notification_type = 'vip_3d_live' AND reference_id = v_p2;
  IF v_n.title IS DISTINCT FROM 'Tu plano 3D ya está en línea' OR v_n.message NOT LIKE 'Tus clientes ya pueden%' THEN
    RAISE EXCEPTION 'SMOKE_FAIL en ligne, organisateur espagnol : % / %', v_n.title, v_n.message;
  END IF;
  SELECT title, message INTO v_n FROM organizer_notifications WHERE organizer_user_id = c_org AND notification_type = 'vip_3d_refused' AND reference_id = v_req;
  IF v_n.title IS DISTINCT FROM '[à valider]' OR v_n.message IS DISTINCT FROM '[à valider]' THEN
    RAISE EXCEPTION 'SMOKE_FAIL refus : % / %', v_n.title, v_n.message;
  END IF;
  v_log := v_log || 'en ligne : club EN, organisateur ES ; refus : repère provisoire · ';

  -- ── 3. Coupure par le déclencheur du plan ─────────────────────────────────────────────────────────────────────────
  UPDATE venue_floor_plans SET layout = jsonb_set(layout, '{tables,0,x}', to_jsonb((layout #>> '{tables,0,x}')::numeric + 30))
   WHERE venue_id = c_venue AND event_id IS NULL;
  UPDATE venue_floor_plans SET layout = jsonb_set(layout, '{tables,0,y}', to_jsonb((layout #>> '{tables,0,y}')::numeric + 40))
   WHERE event_id = c_rooftop;
  SELECT title, message INTO v_n FROM staff_notifications WHERE venue_id = c_venue AND notification_type = 'vip_3d_outdated' AND reference_id = v_p1;
  IF v_n.title IS DISTINCT FROM 'Your 3D floor plan is switched off' OR v_n.message NOT LIKE 'Your 2D floor plan changed%' THEN
    RAISE EXCEPTION 'SMOKE_FAIL coupure, club anglais : % / %', v_n.title, v_n.message;
  END IF;
  SELECT title, message INTO v_n FROM organizer_notifications WHERE organizer_user_id = c_org AND notification_type = 'vip_3d_outdated' AND reference_id = v_p2;
  IF v_n.title IS DISTINCT FROM 'Tu plano 3D está desactivado para este evento' OR v_n.message NOT LIKE 'El plano 2D del evento%' THEN
    RAISE EXCEPTION 'SMOKE_FAIL coupure de soirée, organisateur espagnol : % / %', v_n.title, v_n.message;
  END IF;
  IF (SELECT status FROM vip_3d_packages WHERE id = v_p1) <> 'outdated' OR NOT EXISTS (SELECT 1 FROM vip_3d_event_cuts WHERE event_id = c_rooftop) THEN
    RAISE EXCEPTION 'SMOKE_FAIL la coupure elle-même n''a pas eu lieu';
  END IF;
  -- L'alerte du super admin ne change pas (titre en français, libellé par type traduit côté front).
  IF (SELECT count(*) FROM admin_notifications WHERE notification_type = 'admin_vip_3d_cut' AND reference_id IN (v_p1::text, v_p2::text) AND title LIKE 'Plan 3D coupé : %') <> 2 THEN
    RAISE EXCEPTION 'SMOKE_FAIL alertes admin de coupure';
  END IF;
  v_log := v_log || 'coupure : club EN, soirée d''organisateur ES, 2 alertes admin inchangées · ';

  -- ── 4. Français par défaut : profil sans langue, ou langue que Yuno ne parle pas ──────────────────────────────────
  UPDATE profiles SET preferred_language = 'fr' WHERE id = c_owner;
  UPDATE vip_3d_packages SET status = 'retired' WHERE id = v_p1;
  UPDATE venue_floor_plans SET layout = v_plan0 WHERE venue_id = c_venue AND event_id IS NULL;
  INSERT INTO vip_3d_packages (id, venue_id, manifest, storage_prefix, plan_fingerprint, plan_snapshot)
  VALUES (v_p3, c_venue, '{"format": 1}', 'v-womber/' || v_p3 || '/', vip_plan_geometry_fingerprint(v_plan0), v_plan0);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM admin_vip_3d_activate(v_p3, 'smoke langues');
  PERFORM set_config('role', 'postgres', true);
  IF (SELECT title FROM staff_notifications WHERE venue_id = c_venue AND notification_type = 'vip_3d_live' AND reference_id = v_p3) IS DISTINCT FROM 'Votre plan 3D est en ligne' THEN
    RAISE EXCEPTION 'SMOKE_FAIL français par défaut';
  END IF;
  IF _pro_notif_lang(gen_random_uuid()) <> 'fr' THEN RAISE EXCEPTION 'SMOKE_FAIL langue d''un compte inconnu'; END IF;
  v_log := v_log || 'français par défaut';

  RAISE EXCEPTION 'SMOKE_OK vip-3d-notifications : %', v_log;
END;
$smoke$;
