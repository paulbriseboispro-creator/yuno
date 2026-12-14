-- Réservation de table en 3D, lot D (admin) : l'interrupteur général `app_settings.vip_3d_enabled`.
-- ADDITIVE : une fonction neuve, rien d'existant modifié. Le socle (20270110100000) a posé la colonne, éteinte ; il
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
