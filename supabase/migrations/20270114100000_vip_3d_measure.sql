-- Réservation de table en 3D, lot F (mesure). Suite de 20270110100000 (socle), 20270111100000 (langues),
-- 20270112100000 (interrupteur) : aucun de ces fichiers n'est modifié.
--
-- 1. `track_event_funnel` accepte la ref `plan3d` pour l'étape `opened` (la salle ouverte en 3D, `vip_3d_opened`).
--    Reprise de la définition VIVANTE (pg_get_functiondef du 15/12) ; une seule ligne change, la liste blanche.
-- 2. `vip_3d_stats` : ce que la 3D a montré, pour l'onglet 3D de la Console. Mêmes droits que `vip_3d_state`.
-- 3. `vip_3d_reactivate` (définition vivante du 15/12) : une réactivation réussie annule la demande de mise à jour
--    OUVERTE née de la coupure (elle restait « à contacter » alors que la 3D était revenue).
-- Aucune table, colonne ni donnée touchée. Le chemin d'argent n'est pas concerné.

-- ── 1. Tunnel : la ref `plan3d` ─────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.track_event_funnel(p_session_id text, p_event_id uuid, p_step text, p_pillar text DEFAULT NULL::text, p_ref text DEFAULT NULL::text, p_quantity integer DEFAULT NULL::integer, p_amount_cents integer DEFAULT NULL::integer, p_reason text DEFAULT NULL::text, p_device text DEFAULT NULL::text, p_source text DEFAULT NULL::text, p_visit_sid text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sid    text := left(btrim(COALESCE(p_session_id, '')), 80);
  v_pillar text := CASE WHEN p_pillar IN ('tickets', 'tables', 'guest_list') THEN p_pillar END;
  v_device text := CASE WHEN p_device IN ('mobile', 'tablet', 'desktop') THEN p_device END;
  v_source text := CASE WHEN p_source IN ('direct', 'social', 'search', 'email', 'qr', 'paid_search',
                                          'paid_social', 'paid', 'affiliate', 'internal', 'referral') THEN p_source END;
  v_stage  text;
BEGIN
  IF v_sid = '' OR p_event_id IS NULL THEN RETURN; END IF;
  IF p_step IS NULL OR p_step NOT IN ('viewed', 'selected', 'checkout', 'details', 'payment',
                                      'purchased', 'failed', 'waitlist', 'shared', 'followed',
                                      'opened', 'soldout_seen') THEN
    RETURN;
  END IF;
  -- Une ouverture dit ce qui a été ouvert : rien d'autre n'est accepté. `plan3d` = la salle ouverte en 3D
  -- (réservation de table en 3D, événement `vip_3d_opened`).
  IF p_step = 'opened' AND COALESCE(p_ref, '') NOT IN ('lineup', 'plan', 'video', 'plan3d') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id) THEN RETURN; END IF;

  -- L'étape de la VISITE (drapeaux de visitor_sessions + Vue en direct), avant
  -- les dédoublonnages du tunnel : un rechargement ne gonfle pas le tunnel,
  -- mais la visite doit garder son étape.
  v_stage := CASE
               WHEN p_step = 'selected' THEN 'cart'
               WHEN p_step IN ('checkout', 'details', 'payment') THEN 'checkout'
               WHEN p_step = 'purchased' THEN 'paid'
             END;
  IF v_stage IS NOT NULL AND p_visit_sid IS NOT NULL THEN
    PERFORM public._visit_mark_stage(p_visit_sid, p_event_id, v_stage,
                                     CASE WHEN p_step = 'selected' THEN p_amount_cents END);
  END IF;

  -- Anti-flood : 80 lignes par session et par soirée et par heure.
  IF (SELECT count(*) FROM public.event_funnel_events f
       WHERE f.event_id = p_event_id AND f.session_id = v_sid
         AND f.created_at > now() - interval '1 hour') >= 80 THEN
    RETURN;
  END IF;

  -- Une étape « de passage » ne se répète pas : un rechargement de page ne
  -- gonfle ni la vue ni l'entrée au paiement. Un choix se répète seulement
  -- s'il change (autre palier / formule) ou après 2 minutes. Un achat écrit
  -- par le navigateur (anciens bundles) s'efface derrière celui que la base a
  -- relevé sur la vente.
  IF p_step IN ('viewed', 'checkout', 'details', 'payment', 'purchased', 'waitlist', 'shared', 'followed') THEN
    IF EXISTS (SELECT 1 FROM public.event_funnel_events f
                WHERE f.event_id = p_event_id AND f.session_id = v_sid AND f.step = p_step
                  AND f.pillar IS NOT DISTINCT FROM v_pillar
                  AND f.created_at > now() - interval '30 minutes') THEN
      RETURN;
    END IF;
  ELSIF p_step IN ('opened', 'soldout_seen') THEN
    IF EXISTS (SELECT 1 FROM public.event_funnel_events f
                WHERE f.event_id = p_event_id AND f.session_id = v_sid AND f.step = p_step
                  AND f.ref_id IS NOT DISTINCT FROM left(p_ref, 80)
                  AND f.created_at > now() - interval '30 minutes') THEN
      RETURN;
    END IF;
  ELSIF p_step = 'selected' THEN
    IF EXISTS (SELECT 1 FROM public.event_funnel_events f
                WHERE f.event_id = p_event_id AND f.session_id = v_sid AND f.step = 'selected'
                  AND f.pillar IS NOT DISTINCT FROM v_pillar
                  AND f.ref_id IS NOT DISTINCT FROM left(p_ref, 80)
                  AND f.quantity IS NOT DISTINCT FROM (CASE WHEN p_quantity BETWEEN 0 AND 1000 THEN p_quantity END)
                  AND f.created_at > now() - interval '2 minutes') THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.event_funnel_events
    (session_id, event_id, step, pillar, ref_id, quantity, amount_cents, reason, device, source)
  VALUES (
    v_sid, p_event_id, p_step, v_pillar, left(p_ref, 80),
    CASE WHEN p_quantity BETWEEN 0 AND 1000 THEN p_quantity END,
    CASE WHEN p_amount_cents BETWEEN 0 AND 10000000 THEN p_amount_cents END,
    left(p_reason, 40), v_device, v_source
  );
EXCEPTION WHEN OTHERS THEN
  -- Une mesure ne doit jamais faire échouer la page qui la tire.
  RETURN;
END;
$function$;

REVOKE ALL ON FUNCTION public.track_event_funnel(text, uuid, text, text, text, integer, integer, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_event_funnel(text, uuid, text, text, text, integer, integer, text, text, text, text) TO anon, authenticated, service_role;

-- ── 2. Ce que la 3D a montré ────────────────────────────────────────────────────────────────────────────────────────────
-- Pour l'onglet 3D de la Console (« Vue par … · … tables choisies »). Portée du pro, DEPUIS l'activation de son paquet :
--   club         : ses soirées (hôte ou partenaire), depuis l'activation du paquet actif ou à mettre à jour ;
--   organisateur : ses soirées (il les organise ou en tient les tables), depuis sa première 3D activée.
-- Tout vient du tunnel (`event_funnel_events`), compté en VISITES (un onglet = une visite) :
--   opened   : visites qui ont ouvert la salle en 3D (étape `opened`, ref `plan3d`) ;
--   chosen   : parmi elles, celles qui ont ensuite choisi une table ou une formule (étape `selected`, pilier tables) ;
--   reserved : réservations de table payées ou confirmées nées d'une de ces visites (`tracking_funnel_sid`, posé par le
--              paiement depuis toujours). Un nombre de réservations, jamais un montant.
-- Le serveur ne garde RIEN de `from=3d` sur une réservation : ce lien par la visite est la seule trace.
-- Les aperçus (Console « Voir comme un client », admin, accès assisté) n'écrivent pas dans le tunnel : le navigateur ne
-- mesure pas sur une surface pro (`mirrorFunnelEvent`), ils ne sont donc pas comptés.
-- Sans paquet : `since` NULL et des zéros. Lecture seule, sans table temporaire (aperçu démo).
CREATE OR REPLACE FUNCTION public.vip_3d_stats(p_venue_id text DEFAULT NULL, p_organizer_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_since timestamptz;
  v_out jsonb;
BEGIN
  PERFORM public._vip_3d_gate(p_venue_id, p_organizer_user_id);

  IF p_venue_id IS NOT NULL THEN
    SELECT p.activated_at INTO v_since FROM public.vip_3d_packages p
     WHERE p.venue_id = p_venue_id AND p.status IN ('active', 'outdated') AND p.activated_at IS NOT NULL
     ORDER BY (p.status = 'active') DESC, p.activated_at DESC
     LIMIT 1;
  ELSE
    SELECT min(p.activated_at) INTO v_since FROM public.vip_3d_packages p
     WHERE p.organizer_user_id = p_organizer_user_id AND p.status IN ('active', 'outdated');
  END IF;
  IF v_since IS NULL THEN
    RETURN jsonb_build_object('since', NULL, 'opened', 0, 'chosen', 0, 'reserved', 0, 'events', 0, 'last_opened_at', NULL);
  END IF;

  WITH ev AS (
    SELECT e.id FROM public.events e
     WHERE (p_venue_id IS NOT NULL AND (e.venue_id = p_venue_id OR e.partner_venue_id = p_venue_id))
        OR (p_organizer_user_id IS NOT NULL AND p_organizer_user_id IN (e.organizer_user_id, e.tables_owner_user_id))
  ),
  o AS (
    -- Une visite qui a ouvert la 3D : sa première ouverture sur cette soirée.
    SELECT f.event_id, f.session_id, min(f.created_at) AS at
      FROM public.event_funnel_events f JOIN ev ON ev.id = f.event_id
     WHERE f.step = 'opened' AND f.ref_id = 'plan3d' AND f.created_at >= v_since
     GROUP BY f.event_id, f.session_id
  )
  SELECT jsonb_build_object(
           'since', v_since,
           'opened', (SELECT count(*) FROM o),
           'chosen', (SELECT count(*) FROM o WHERE EXISTS (
                        SELECT 1 FROM public.event_funnel_events s
                         WHERE s.event_id = o.event_id AND s.session_id = o.session_id AND s.step = 'selected'
                           AND s.pillar = 'tables' AND s.created_at >= o.at)),
           'reserved', (SELECT count(*) FROM public.table_reservations tr JOIN o ON o.event_id = tr.event_id AND o.session_id = tr.tracking_funnel_sid
                         WHERE tr.status IN ('paid', 'confirmed') AND tr.created_at >= o.at),
           'events', (SELECT count(DISTINCT o.event_id) FROM o),
           'last_opened_at', (SELECT max(o.at) FROM o))
    INTO v_out;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_stats(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_stats(text, uuid) TO authenticated, service_role;

-- ── 3. Réactiver la 3D referme la demande de mise à jour née de la coupure ──────────────────────────────────────────────
-- Seule la demande de type « mise à jour » créée APRÈS la coupure est annulée (à contacter ou en fabrication) ; une
-- demande plus ancienne, ou une première demande, n'est pas touchée. La réponse dit combien (`cancelled_requests`).
CREATE OR REPLACE FUNCTION public.vip_3d_reactivate(p_venue_id text DEFAULT NULL::text, p_organizer_user_id uuid DEFAULT NULL::uuid, p_event_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_layout jsonb;
  v_fp text;
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_cut public.vip_3d_event_cuts%ROWTYPE;
  v_cancelled int := 0;
BEGIN
  PERFORM public._vip_3d_gate(p_venue_id, p_organizer_user_id);
  IF public.is_support_session() THEN RAISE EXCEPTION 'support_session_forbidden' USING ERRCODE = '42501'; END IF;

  IF p_venue_id IS NOT NULL THEN
    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL;
    IF v_layout IS NULL THEN RAISE EXCEPTION 'vip_3d_plan_required' USING ERRCODE = '22023'; END IF;
    v_fp := public.vip_plan_geometry_fingerprint(v_layout);
    SELECT * INTO v_pkg FROM public.vip_3d_packages p
     WHERE p.venue_id = p_venue_id AND p.status = 'outdated' AND p.disabled_reason = 'plan_changed' AND p.plan_fingerprint = v_fp
     FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_plan_differs' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM public.vip_3d_packages p WHERE p.venue_id = p_venue_id AND p.status = 'active') THEN
      RAISE EXCEPTION 'vip_3d_superseded' USING ERRCODE = '22023';
    END IF;
    UPDATE public.vip_3d_packages
       SET status = 'active', disabled_reason = NULL, disabled_at = NULL, plan_diff = NULL, updated_at = now()
     WHERE id = v_pkg.id;
    -- La demande de mise à jour née de CETTE coupure n'a plus d'objet : la 3D est revenue telle quelle.
    UPDATE public.vip_3d_requests r
       SET status = 'cancelled', cancelled_at = now(), updated_at = now()
     WHERE r.venue_id = p_venue_id AND r.kind = 'update' AND r.status IN ('to_contact', 'in_progress')
       AND v_pkg.disabled_at IS NOT NULL AND r.created_at >= v_pkg.disabled_at;
    GET DIAGNOSTICS v_cancelled = ROW_COUNT;
    RETURN jsonb_build_object('package_id', v_pkg.id, 'status', 'active', 'cancelled_requests', v_cancelled);
  END IF;

  IF p_event_id IS NULL THEN RAISE EXCEPTION 'vip_3d_target_required' USING ERRCODE = '22023'; END IF;
  IF NOT public._vip_3d_event_is_org(p_event_id, p_organizer_user_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_cut FROM public.vip_3d_event_cuts c WHERE c.event_id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_package_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_pkg FROM public.vip_3d_packages p WHERE p.id = v_cut.package_id;
  SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id;
  IF v_layout IS NULL OR v_pkg.organizer_user_id IS DISTINCT FROM p_organizer_user_id OR v_pkg.status <> 'active'
     OR public.vip_plan_geometry_fingerprint(v_layout) <> v_pkg.plan_fingerprint THEN
    RAISE EXCEPTION 'vip_3d_plan_differs' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.vip_3d_event_cuts WHERE event_id = p_event_id;
  -- Même règle pour la soirée d'un organisateur : sa demande de mise à jour née de la coupure de CETTE soirée.
  UPDATE public.vip_3d_requests r
     SET status = 'cancelled', cancelled_at = now(), updated_at = now()
   WHERE r.organizer_user_id = p_organizer_user_id AND r.event_id = p_event_id AND r.kind = 'update'
     AND r.status IN ('to_contact', 'in_progress') AND r.created_at >= v_cut.cut_at;
  GET DIAGNOSTICS v_cancelled = ROW_COUNT;
  RETURN jsonb_build_object('package_id', v_pkg.id, 'event_id', p_event_id, 'status', 'active', 'cancelled_requests', v_cancelled);
END;
$function$;

REVOKE ALL ON FUNCTION public.vip_3d_reactivate(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_reactivate(text, uuid, uuid) TO authenticated, service_role;
