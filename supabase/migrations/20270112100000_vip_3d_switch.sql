-- Réservation de table en 3D, lot D (admin) : l'interrupteur général `app_settings.vip_3d_enabled`, et l'écart des plans
-- des demandes ouvertes pour la liste de l'admin.
-- ADDITIVE : deux fonctions neuves, rien d'existant modifié. Le socle (20270110100000) a posé la colonne, éteinte ; il
-- n'existait aucune porte pour l'allumer, hors un UPDATE à la main.
--
-- Pourquoi une fonction à part plutôt que d'étendre `admin_set_platform_switch` :
--   - la porte de la maintenance et des paiements reste telle qu'elle est (aucune réécriture d'une fonction vivante
--     depuis pg_get_functiondef, aucun risque pour les deux interrupteurs qui ferment la plateforme) ;
--   - elle parle la langue des fonctions 3D (`not_allowed`, `reason_required`, motif de 4 caractères comme
--     `ReasonDialog`), et le front l'appelle par le même point d'entrée que les autres RPC 3D (src/vip/plan3d/api.ts) ;
--   - le journal garde la même forme que les interrupteurs de la plateforme : entity_type 'platform_switch',
--     entity_id = le nom de la colonne, metadata { reason, enabled, was }.
-- Le front a un second verrou (`VIP_3D_LIVE`, src/vip/lib/flags.ts) : les deux s'allument ensemble, le jour venu.

CREATE OR REPLACE FUNCTION public.admin_vip_3d_set_enabled(p_enabled boolean, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_was boolean;
BEGIN
  PERFORM public._vip_3d_admin_gate();
  IF p_enabled IS NULL THEN RAISE EXCEPTION 'vip_3d_action_unknown' USING ERRCODE = '22023'; END IF;
  IF v_reason IS NULL OR char_length(v_reason) < 4 THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  SELECT a.vip_3d_enabled INTO v_was FROM public.app_settings a WHERE a.id = 'global' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'settings_missing' USING ERRCODE = 'P0002'; END IF;
  IF v_was IS DISTINCT FROM p_enabled THEN
    UPDATE public.app_settings SET vip_3d_enabled = p_enabled, updated_at = now(), updated_by = auth.uid() WHERE id = 'global';
  END IF;
  -- Même un geste sans effet (déjà dans cet état) est écrit : le motif dit pourquoi on a cliqué.
  INSERT INTO public.admin_audit_log (admin_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'platform_switch_set', 'platform_switch', 'vip_3d_enabled',
          jsonb_build_object('reason', v_reason, 'enabled', p_enabled, 'was', v_was));
  RETURN jsonb_build_object('enabled', p_enabled, 'was', v_was);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_set_enabled(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_set_enabled(boolean, text) TO authenticated, service_role;

-- Pour la liste de Pros › Plans 3D : le plan visé par chaque demande OUVERTE a-t-il bougé depuis la demande ?
-- (`admin_vip_3d_requests` ne lit pas le plan vivant ; la fiche d'une demande, si : `changed_since_request`.)
-- Rend { "<id de la demande>": { "changed": bool, "plan_updated_at": … } } ; un plan disparu compte comme changé.
CREATE OR REPLACE FUNCTION public.admin_vip_3d_plan_drift()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public._vip_3d_admin_gate();
  RETURN (
    SELECT COALESCE(jsonb_object_agg(r.id::text, jsonb_build_object(
             'changed', live.plan IS NULL OR public.vip_plan_geometry_fingerprint(live.plan->'layout') IS DISTINCT FROM r.plan_fingerprint,
             'plan_updated_at', live.plan->'updated_at')), '{}'::jsonb)
      FROM public.vip_3d_requests r
      CROSS JOIN LATERAL (SELECT public._vip_3d_target_plan(r.venue_id, r.event_id, r.saved_plan_id) AS plan) live
     WHERE r.status IN ('to_contact', 'in_progress'));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_plan_drift() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_plan_drift() TO authenticated, service_role;
