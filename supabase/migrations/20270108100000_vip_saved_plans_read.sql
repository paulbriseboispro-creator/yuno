-- Refonte VIP, retour de Paul du 10/12 : « Enregistrer sous » ne semblait rien enregistrer.
-- Cause : la policy de lecture de vip_saved_plans appelle _vip_can_manage / _vip_can_manage_org, que le rôle
-- authenticated n'a pas le droit d'exécuter (helpers privés, REVOKE). La RPC vip_save_saved_plan écrivait bien
-- (200), mais toute lecture de la table par un pro levait 42501 : la liste « Mes plans enregistrés » restait vide.
-- Correctif additif : une porte SECURITY DEFINER qui ne parle QUE de l'appelant (auth.uid()), ouverte à
-- authenticated, et la policy réécrite dessus. Les helpers privés restent privés.

CREATE OR REPLACE FUNCTION public.vip_can_read_saved_plans(p_venue_id text, p_organizer_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN p_venue_id IS NOT NULL THEN COALESCE(public._vip_can_manage(auth.uid(), p_venue_id, NULL::uuid), false)
    WHEN p_organizer_user_id IS NOT NULL THEN COALESCE(public._vip_can_manage_org(auth.uid(), p_organizer_user_id), false)
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION public.vip_can_read_saved_plans(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_can_read_saved_plans(text, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "VIP managers read saved plans" ON public.vip_saved_plans;
CREATE POLICY "VIP managers read saved plans" ON public.vip_saved_plans
  FOR SELECT TO authenticated
  USING (public.vip_can_read_saved_plans(venue_id, organizer_user_id));
