-- Smoke du lot D de la réservation de table en 3D (Pros › Plans 3D) : le parcours que l'écran admin enchaîne, joué
-- par les RPC, plus l'interrupteur général (migration 20270112100000_vip_3d_switch.sql).
-- ANNULÉ : tout finit par RAISE EXCEPTION 'SMOKE_OK …' (rien n'est écrit). Répétition, migration PUIS smoke dans UNE
-- transaction (le socle 20270110100000 est déjà en prod) :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-3d-admin.sql 20270112100000_vip_3d_switch.sql
-- Périmètre DÉMO seulement : club womber. Rôles joués (set_config des claims) : propriétaire du club, super admin,
-- compte sans droit (videur démo).
DO $smoke$
DECLARE
  c_venue  constant text := 'womber';
  c_owner  constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72'; -- propriétaire de womber
  c_admin  constant uuid := 'fceae0a5-d888-48f2-8c99-7c32c9559476'; -- super admin
  c_nobody constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5'; -- alex.door@womber.fr (videur)
  v_log text := '';
  v_plan jsonb; v_fp text; v_req uuid; v_pkg uuid := gen_random_uuid(); v_prefix text; v_man jsonb; v_j jsonb; v_row jsonb;
  v_was boolean; v_n int;
BEGIN
  -- ── Préparation (postgres) ──────────────────────────────────────────────────────────────────────────────────────
  DELETE FROM vip_3d_packages WHERE venue_id = c_venue;
  DELETE FROM vip_3d_requests WHERE venue_id = c_venue;
  SELECT vip_3d_enabled INTO v_was FROM app_settings WHERE id = 'global';
  SELECT layout INTO v_plan FROM venue_floor_plans WHERE venue_id = c_venue AND event_id IS NULL;
  IF v_plan IS NULL OR (SELECT count(*) FROM _vip_plan_geometry_tables(v_plan)) < 2 THEN
    RAISE EXCEPTION 'SMOKE_SETUP plan du club démo absent';
  END IF;
  v_fp := vip_plan_geometry_fingerprint(v_plan);

  -- ── 1. Interrupteur général : refusé sans droit, refusé sans motif ────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_nobody, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_nobody::text, true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    PERFORM admin_vip_3d_set_enabled(true, 'Ouverture de la 3D');
    RAISE EXCEPTION 'SMOKE_FAIL interrupteur sans droit accepté';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'not_allowed%' THEN RAISE EXCEPTION 'SMOKE_FAIL interrupteur sans droit : %', SQLERRM; END IF;
  END;
  BEGIN
    PERFORM admin_vip_3d_plan_drift();
    RAISE EXCEPTION 'SMOKE_FAIL écart des plans lisible sans droit';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'not_allowed%' THEN RAISE EXCEPTION 'SMOKE_FAIL écart sans droit : %', SQLERRM; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('role', 'anon', true);
  BEGIN
    PERFORM admin_vip_3d_set_enabled(true, 'Ouverture de la 3D');
    RAISE EXCEPTION 'SMOKE_FAIL interrupteur ouvert à anon';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    PERFORM admin_vip_3d_set_enabled(true, ' ok ');
    RAISE EXCEPTION 'SMOKE_FAIL interrupteur sans motif accepté';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'reason_required%' THEN RAISE EXCEPTION 'SMOKE_FAIL interrupteur motif : %', SQLERRM; END IF;
  END;
  v_j := admin_vip_3d_set_enabled(true, 'Smoke : ouverture de la 3D');
  IF NOT (v_j->>'enabled')::boolean OR NOT (admin_vip_3d_requests()->>'enabled')::boolean THEN
    RAISE EXCEPTION 'SMOKE_FAIL interrupteur non allumé %', v_j;
  END IF;
  v_j := admin_vip_3d_set_enabled(false, 'Smoke : on referme');
  IF (v_j->>'enabled')::boolean OR NOT (v_j->>'was')::boolean OR (admin_vip_3d_requests()->>'enabled')::boolean THEN
    RAISE EXCEPTION 'SMOKE_FAIL interrupteur non éteint %', v_j;
  END IF;
  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM admin_audit_log
   WHERE admin_id = c_admin AND action = 'platform_switch_set' AND entity_type = 'platform_switch' AND entity_id = 'vip_3d_enabled'
     AND metadata->>'reason' IN ('Smoke : ouverture de la 3D', 'Smoke : on referme');
  IF v_n <> 2 THEN RAISE EXCEPTION 'SMOKE_FAIL journal de l''interrupteur : % ligne(s)', v_n; END IF;
  v_log := v_log || 'interrupteur et écart des plans : sans droit refusés, sans motif refusé, allumé puis éteint, 2 lignes au journal · ';

  -- ── 2. Demande du club ──────────────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_req := (vip_3d_request(c_venue, NULL, NULL, NULL, 'Paul Démo', '+33612345678', 'owner@womber.fr', 'Salle refaite')->>'request_id')::uuid;

  -- ── 3. Super admin : la liste (filtre par état), la demande, la fabrication, la note ──────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  SELECT r INTO v_row FROM jsonb_array_elements(admin_vip_3d_requests('to_contact')->'requests') r WHERE (r->>'id')::uuid = v_req;
  IF v_row IS NULL OR v_row->'account'->>'key' <> 'venue:womber' OR v_row->>'contact_phone' <> '+33612345678'
     OR (v_row->'plan'->>'tables')::int < 2 OR v_row->'package_status' <> 'null'::jsonb THEN
    RAISE EXCEPTION 'SMOKE_FAIL ligne de la liste %', v_row;
  END IF;
  v_j := admin_vip_3d_request(v_req);
  IF v_j->'plan_snapshot' IS DISTINCT FROM v_plan OR v_j->'live_plan'->>'fingerprint' <> v_fp
     OR (v_j->'changed_since_request'->>'changed')::boolean OR jsonb_array_length(v_j->'packages') <> 0 THEN
    RAISE EXCEPTION 'SMOKE_FAIL fiche de la demande';
  END IF;
  IF (admin_vip_3d_plan_drift()->(v_req::text)->>'changed')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'SMOKE_FAIL écart du plan dans la liste %', admin_vip_3d_plan_drift()->(v_req::text);
  END IF;
  v_j := admin_vip_3d_request_set(v_req, 'start');
  IF v_j->>'status' <> 'in_progress' THEN RAISE EXCEPTION 'SMOKE_FAIL fabrication %', v_j; END IF;
  BEGIN
    PERFORM admin_vip_3d_request_set(v_req, 'start');
    RAISE EXCEPTION 'SMOKE_FAIL fabrication deux fois';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_3d_request_closed%' THEN RAISE EXCEPTION 'SMOKE_FAIL fabrication deux fois : %', SQLERRM; END IF;
  END;
  v_j := admin_vip_3d_request_set(v_req, 'note', 'Photos mardi 18 h');
  IF v_j->>'admin_note' <> 'Photos mardi 18 h' THEN RAISE EXCEPTION 'SMOKE_FAIL note %', v_j; END IF;
  IF jsonb_array_length(admin_vip_3d_requests('in_progress')->'requests') < 1 THEN RAISE EXCEPTION 'SMOKE_FAIL filtre « en fabrication »'; END IF;
  v_log := v_log || 'demande listée (plan inchangé), ouverte, passée en fabrication, notée · ';

  -- ── 4. Paquet : fichiers déposés (lignes du seau posées à la main), enregistré, activé ────────────────────────────
  v_prefix := 'v-' || c_venue || '/' || v_pkg || '/';
  PERFORM set_config('role', 'postgres', true);
  SELECT jsonb_build_object(
           'format', 1, 'plan_fingerprint', v_fp,
           'views', jsonb_build_object('top', jsonb_build_object('image', 'top.webp', 'size', '[1755, 2700]'::jsonb)),
           'sectors', '[]'::jsonb, 'marks', '{}'::jsonb, 'flights', '[]'::jsonb,
           'tables', jsonb_object_agg(t.id,
              jsonb_build_object('at', jsonb_build_object('top', jsonb_build_object('c', jsonb_build_array(0.5, 0.05 * t.rn), 'r', 50)))
              || CASE WHEN t.rn > 1 THEN jsonb_build_object('seat', jsonb_build_object('image', 'seat_' || t.rn || '.jpg')) ELSE '{}'::jsonb END))
    INTO v_man
    FROM (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM _vip_plan_geometry_tables(v_plan)) t;
  INSERT INTO storage.objects (bucket_id, name, metadata)
  SELECT 'vip-3d', v_prefix || f.name, jsonb_build_object('size', 120000, 'mimetype', 'image/webp', 'cacheControl', 'max-age=31536000')
    FROM (SELECT DISTINCT name FROM _vip_3d_manifest_files(v_man)) f;
  PERFORM set_config('role', 'authenticated', true);
  v_j := admin_vip_3d_register_package(v_pkg, v_man, v_req);
  IF NOT (v_j->>'ok')::boolean OR v_j->>'storage_prefix' <> v_prefix
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'code' = 'seat_missing' AND c->>'level' = 'warning')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'level' = 'error') THEN
    RAISE EXCEPTION 'SMOKE_FAIL enregistrement %', v_j;
  END IF;
  v_j := admin_vip_3d_request(v_req);
  IF jsonb_array_length(v_j->'packages') <> 1 OR v_j->'packages'->0->>'status' <> 'checked'
     OR jsonb_array_length(v_j->'packages'->0->'checks') < 6 OR v_j->'packages'->0->'manifest'->>'plan_fingerprint' <> v_fp THEN
    RAISE EXCEPTION 'SMOKE_FAIL paquet relu dans la fiche %', v_j->'packages';
  END IF;
  v_j := admin_vip_3d_activate(v_pkg, 'Smoke : livraison démo');
  IF v_j->>'status' <> 'active' THEN RAISE EXCEPTION 'SMOKE_FAIL activation %', v_j; END IF;
  SELECT r INTO v_row FROM jsonb_array_elements(admin_vip_3d_requests()->'requests') r WHERE (r->>'id')::uuid = v_req;
  IF v_row->>'status' <> 'delivered' OR v_row->>'package_status' <> 'active' THEN RAISE EXCEPTION 'SMOKE_FAIL livrée et en ligne %', v_row; END IF;
  v_log := v_log || 'paquet enregistré (1 avertissement), activé, demande livrée · ';

  -- ── 5. Coupé par Yuno, puis rallumé par Yuno ────────────────────────────────────────────────────────────────────
  BEGIN
    PERFORM admin_vip_3d_disable(v_pkg, '');
    RAISE EXCEPTION 'SMOKE_FAIL coupure sans motif';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'reason_required%' THEN RAISE EXCEPTION 'SMOKE_FAIL coupure sans motif : %', SQLERRM; END IF;
  END;
  v_j := admin_vip_3d_disable(v_pkg, 'Smoke : coupure Yuno');
  IF v_j->>'status' <> 'outdated' OR v_j->>'disabled_reason' <> 'yuno' THEN RAISE EXCEPTION 'SMOKE_FAIL coupure %', v_j; END IF;
  SELECT p INTO v_row FROM jsonb_array_elements(admin_vip_3d_requests()->'packages') p WHERE (p->>'id')::uuid = v_pkg;
  IF v_row->>'status' <> 'outdated' OR v_row->>'disabled_reason' <> 'yuno' THEN RAISE EXCEPTION 'SMOKE_FAIL coupure relue %', v_row; END IF;
  -- Le pro ne la rallume pas (coupure Yuno).
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  BEGIN
    PERFORM vip_3d_reactivate(c_venue);
    RAISE EXCEPTION 'SMOKE_FAIL le club rallume une coupure Yuno';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SMOKE_FAIL%' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  IF admin_vip_3d_activate(v_pkg, 'Smoke : rallumé')->>'status' <> 'active' THEN RAISE EXCEPTION 'SMOKE_FAIL rallumage'; END IF;

  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM admin_audit_log
   WHERE admin_id = c_admin AND entity_id IN (v_req::text, v_pkg::text)
     AND action IN ('vip_3d_request_start', 'vip_3d_activate', 'vip_3d_disable');
  IF v_n <> 4 THEN RAISE EXCEPTION 'SMOKE_FAIL journal du parcours : % ligne(s) au lieu de 4', v_n; END IF;
  IF (SELECT vip_3d_enabled FROM app_settings WHERE id = 'global') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'SMOKE_FAIL interrupteur resté allumé';
  END IF;
  v_log := v_log || 'coupé par Yuno (le club ne rallume pas), rallumé, 4 lignes au journal';

  RAISE EXCEPTION 'SMOKE_OK vip-3d-admin : % (interrupteur au départ : %)', v_log, v_was;
END
$smoke$;
