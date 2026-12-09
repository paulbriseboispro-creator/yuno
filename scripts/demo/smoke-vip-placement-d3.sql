-- Smoke de la migration 20270104100000 : règle D3 par catégorie, et ajout à l'avance « en attente » (vip_add_reservation). ANNULÉ (RAISE EXCEPTION 'SMOKE_OK …'). Répétition :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-placement-d3.sql 20270104100000_vip_placement_category_d3.sql
-- Club démo womber, soirée « Yuno Reggaeton Party », propriétaire du club. Le plan du club n'a que des catégories
-- (Silver, Gold, Platinium, Diamond), aucune table liée à une formule : c'est le cas qui ne disait rien.
DO $smoke$
DECLARE
  c_ev    constant uuid := '86e2e679-d458-42b5-9efe-3febcfccecb3';
  c_owner constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  v_res uuid; v_zone uuid; v_pack uuid; v_layout jsonb;
  t_same text; t_other text; t_other2 text; t_third text; z_other uuid; z_third uuid; v_other_pack uuid;
  v_j jsonb; v_r table_reservations%ROWTYPE; v_log text := ''; v_rq uuid := gen_random_uuid(); v_id uuid; t_free text;
BEGIN
  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  SELECT id, zone_id, pack_id INTO v_res, v_zone, v_pack FROM table_reservations
   WHERE event_id = c_ev AND status = 'paid' AND pack_id IS NOT NULL ORDER BY created_at LIMIT 1;
  SELECT layout INTO v_layout FROM venue_floor_plans WHERE venue_id = 'womber' AND event_id IS NULL;
  SELECT t->>'id' INTO t_same FROM jsonb_array_elements(v_layout->'tables') t WHERE (t->>'zoneId')::uuid = v_zone LIMIT 1;
  SELECT t->>'id', (t->>'zoneId')::uuid INTO t_other, z_other FROM jsonb_array_elements(v_layout->'tables') t
   WHERE (t->>'zoneId')::uuid <> v_zone ORDER BY t->>'zoneId', t->>'id' LIMIT 1;
  SELECT t->>'id' INTO t_other2 FROM jsonb_array_elements(v_layout->'tables') t
   WHERE (t->>'zoneId')::uuid = z_other AND t->>'id' <> t_other LIMIT 1;
  SELECT t->>'id', (t->>'zoneId')::uuid INTO t_third, z_third FROM jsonb_array_elements(v_layout->'tables') t
   WHERE (t->>'zoneId')::uuid NOT IN (v_zone, z_other) LIMIT 1;
  v_other_pack := _vip_zone_default_pack(z_other);
  IF v_res IS NULL OR t_same IS NULL OR t_other IS NULL OR t_other2 IS NULL OR t_third IS NULL OR v_other_pack IS NULL THEN
    RAISE EXCEPTION 'SMOKE_SETUP données démo absentes (% % % % % %)', v_res, t_same, t_other, t_other2, t_third, v_other_pack;
  END IF;
  UPDATE events SET start_at = now() - interval '1 hour', end_at = now() + interval '5 hours' WHERE id = c_ev;
  UPDATE table_reservations SET assigned_table_id = NULL, requested_table_id = NULL, placement_status = 'none',
         placement_adjustment = NULL, placement_adjustment_amount = NULL, vip_status = 'waiting', checked_in_at = NULL,
         extra_table_ids = '{}'
   WHERE event_id = c_ev;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  PERFORM set_config('role', 'authenticated', true);

  -- ── 1. Même catégorie : libre, aucun ajustement ──────────────────────────────────────────────────────────────────
  v_j := vip_set_table_placement(v_res, 'assign', t_same);
  IF v_j->>'placement_adjustment' IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL même catégorie avec ajustement %', v_j; END IF;
  v_log := v_log || ' même_catégorie=libre';

  -- ── 2. Autre catégorie sans ajustement : refus avec le code existant ─────────────────────────────────────────────
  BEGIN
    PERFORM vip_set_table_placement(v_res, 'assign', t_other);
    RAISE EXCEPTION 'SMOKE_FAIL autre catégorie sans ajustement acceptée';
  EXCEPTION WHEN SQLSTATE 'YU005' THEN NULL;
  END;
  BEGIN
    PERFORM vip_install_table(v_res, gen_random_uuid(), t_other);
    RAISE EXCEPTION 'SMOKE_FAIL installation dans une autre catégorie sans ajustement acceptée';
  EXCEPTION WHEN SQLSTATE 'YU005' THEN NULL;
  END;
  v_log := v_log || ' autre_catégorie_sans_choix=refusé(YU005)';

  -- ── 3. Autre catégorie, différence à régler au club 200 € : enregistrée ──────────────────────────────────────────
  v_j := vip_set_table_placement(v_res, 'assign', t_other, 'pay_on_site', 200);
  PERFORM set_config('role', 'postgres', true);
  SELECT * INTO v_r FROM table_reservations WHERE id = v_res;
  IF v_r.placement_adjustment IS DISTINCT FROM 'pay_on_site' OR v_r.placement_adjustment_amount IS DISTINCT FROM 200
     OR v_r.assigned_table_id::text <> t_other OR v_j->>'notify' IS DISTINCT FROM 'table_changed' THEN
    RAISE EXCEPTION 'SMOKE_FAIL différence non enregistrée % / %', v_j, row_to_json(v_r);
  END IF;
  PERFORM set_config('role', 'authenticated', true);
  -- Même table renvoyée sans rappeler le choix : le choix déjà fait reste (règle existante).
  v_j := vip_set_table_placement(v_res, 'assign', t_other);
  IF v_j->>'placement_adjustment' IS DISTINCT FROM 'pay_on_site' THEN RAISE EXCEPTION 'SMOKE_FAIL même table, choix perdu %', v_j; END IF;
  v_log := v_log || ' différence_200=enregistrée';

  -- ── 4. Sens inverse / autre catégorie : surclassement offert (sans montant) enregistré ───────────────────────────
  v_j := vip_set_table_placement(v_res, 'assign', t_third, 'upgrade_free');
  IF v_j->>'placement_adjustment' IS DISTINCT FROM 'upgrade_free' THEN RAISE EXCEPTION 'SMOKE_FAIL offert %', v_j; END IF;
  -- Retour dans SA catégorie : libre, l'ancien choix est effacé.
  v_j := vip_set_table_placement(v_res, 'assign', t_same);
  IF v_j->>'placement_adjustment' IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL retour, choix resté %', v_j; END IF;
  v_log := v_log || ' offert=enregistré retour=libre';

  -- ── 5. Table liée à une formule (packId) : comportement inchangé ─────────────────────────────────────────────────
  PERFORM set_config('role', 'postgres', true);
  -- t_other2 (autre catégorie) porte la formule de la RÉSERVATION : même formule = libre, quelle que soit la catégorie.
  -- t_same (même catégorie) porte la formule de l'autre catégorie : changement de formule = ajustement exigé.
  UPDATE venue_floor_plans SET layout = jsonb_set(layout, '{tables}', (
      SELECT jsonb_agg(CASE WHEN t->>'id' = t_other2 THEN t || jsonb_build_object('packId', v_pack)
                            WHEN t->>'id' = t_same THEN t || jsonb_build_object('packId', v_other_pack)
                            ELSE t END)
        FROM jsonb_array_elements(layout->'tables') t))
   WHERE venue_id = 'womber' AND event_id IS NULL;
  PERFORM set_config('role', 'authenticated', true);
  v_j := vip_set_table_placement(v_res, 'assign', t_other2);
  IF v_j->>'placement_adjustment' IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL packId identique exige un choix %', v_j; END IF;
  BEGIN
    PERFORM vip_set_table_placement(v_res, 'assign', t_same);
    RAISE EXCEPTION 'SMOKE_FAIL packId différent sans ajustement accepté';
  EXCEPTION WHEN SQLSTATE 'YU005' THEN NULL;
  END;
  v_log := v_log || ' packId=inchangé';

  -- ── 6. Ajout à l'avance : naît en attente (avec table = placée, sans = à placer), installé seulement ensuite ────────
  PERFORM set_config('role', 'postgres', true);
  SELECT t->>'id' INTO t_free FROM jsonb_array_elements(v_layout->'tables') t
   WHERE (t->>'zoneId')::uuid = v_zone AND t->>'id' NOT IN (t_same, t_other2) ORDER BY t->>'id' DESC LIMIT 1;
  UPDATE table_zones SET tables_count = 50 WHERE id = v_zone;  -- la démo se remplit : on teste l'état, pas la jauge
  PERFORM set_config('role', 'authenticated', true);
  v_j := vip_add_reservation(c_ev, 'Smoke Avance', 4, v_rq, v_zone, t_free, '+33600000000', NULL, v_pack, 800, 800);
  IF v_j->>'vip_status' <> 'waiting' OR v_j->>'table_id' <> t_free OR v_j->>'placement_status' <> 'approved'
     OR v_j->>'table_label' IS NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL ajout avec table %', v_j;
  END IF;
  IF NOT COALESCE((vip_add_reservation(c_ev, 'Smoke Avance', 4, v_rq, v_zone, t_free)->>'replayed')::boolean, false) THEN
    RAISE EXCEPTION 'SMOKE_FAIL rejeu de l''ajout';
  END IF;
  v_id := (v_j->>'reservation_id')::uuid;
  PERFORM set_config('role', 'postgres', true);
  SELECT * INTO v_r FROM table_reservations WHERE id = v_id;
  IF v_r.vip_status <> 'waiting' OR v_r.checked_in_at IS NOT NULL OR v_r.status <> 'paid'
     OR EXISTS (SELECT 1 FROM vip_table_sessions WHERE reservation_id = v_id) THEN
    RAISE EXCEPTION 'SMOKE_FAIL ajout pas en attente %', row_to_json(v_r);
  END IF;
  PERFORM set_config('role', 'authenticated', true);
  v_j := vip_add_reservation(c_ev, 'Smoke Plus Tard', 2, gen_random_uuid(), v_zone);
  IF v_j->>'vip_status' <> 'waiting' OR v_j->>'table_id' IS NOT NULL OR v_j->>'placement_status' <> 'none' THEN
    RAISE EXCEPTION 'SMOKE_FAIL ajout sans table %', v_j;
  END IF;
  BEGIN
    PERFORM vip_add_reservation(c_ev, 'Smoke', 2, gen_random_uuid(), NULL, NULL);
    RAISE EXCEPTION 'SMOKE_FAIL ajout sans catégorie ni table';
  EXCEPTION WHEN SQLSTATE 'YU009' THEN NULL;
  END;
  -- Installer ensuite : là seulement, « installée » et un code.
  v_j := vip_install_table(v_id, gen_random_uuid());
  IF v_j->>'code' IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL installation après ajout %', v_j; END IF;
  -- L'ancienne fonction garde son comportement (ancienne Console, ancienne app hôte).
  v_id := create_manual_table_reservation(c_ev, v_zone, 'Smoke Ancien', NULL, NULL, 2);
  PERFORM set_config('role', 'postgres', true);
  IF (SELECT vip_status FROM table_reservations WHERE id = v_id) <> 'active' THEN
    RAISE EXCEPTION 'SMOKE_FAIL create_manual_table_reservation a changé';
  END IF;
  IF (SELECT count(*) FROM vip_activity WHERE event_id = c_ev AND kind = 'added' AND created_at >= now() - interval '1 minute') <> 2 THEN
    RAISE EXCEPTION 'SMOKE_FAIL fil « added »';
  END IF;
  v_log := v_log || ' ajout=en_attente(placé|à_placer) rejeu=ok installer_ensuite=code ancienne_fonction=inchangée';

  PERFORM set_config('role', 'postgres', true);
  RAISE EXCEPTION 'SMOKE_OK%', v_log;
END;
$smoke$;
