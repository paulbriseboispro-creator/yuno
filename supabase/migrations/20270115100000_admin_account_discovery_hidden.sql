-- V1 Console, lot Xa (R6, 16/12) : le pro ne choisit plus le « Mode marque
-- blanche » (venues.hidden_from_map), mais le super admin garde la main pour
-- retirer un club ou un organisateur de la découverte Yuno.
--
-- Ce que « masquer de la découverte » fait :
--   club         : venues.hidden_from_map = true. La carte du club sort de la
--                  liste / carte d'Explore et de Welcome. Sa page, ses soirées
--                  et ses ventes restent ouvertes par lien (rien à voir avec
--                  venues.is_hidden, qui met le club ENTIER hors ligne).
--   organisateur : organizer_profiles.is_public = false. Le profil /o/ et la
--                  recherche ne le montrent plus. Ses soirées publiques se
--                  retirent une par une par « Dépublier » (Clients › Soirées),
--                  qui pose discovery_status = 'rejected' (déjà durable).
--
-- Le geste est DURABLE : une ligne dans admin_discovery_masks, et un
-- déclencheur rétablit la valeur si quelqu'un d'autre que cette RPC la change
-- (un organisateur qui enregistre son profil, un ancien bundle du club).
-- Rien n'est remis à zéro : les deux clubs déjà en hidden_from_map (ZZG et le
-- club démo) restent tels quels, sans ligne de masque.

CREATE TABLE IF NOT EXISTS public.admin_discovery_masks (
  scope_key      text PRIMARY KEY CHECK (scope_key ~ '^(venue|org):.+$'),
  hidden_at      timestamptz NOT NULL DEFAULT now(),
  hidden_by      uuid,
  reason         text NOT NULL,
  -- organisateur : son choix is_public d'avant le masque, rendu au démasquage.
  previous_public boolean
);
ALTER TABLE public.admin_discovery_masks ENABLE ROW LEVEL SECURITY;
-- Aucune policy : lecture et écriture par les RPC ci-dessous seulement.
REVOKE ALL ON TABLE public.admin_discovery_masks FROM PUBLIC, anon, authenticated;

-- ── Garde : un masque posé par Yuno ne se lève que par Yuno ────────────────
-- SECURITY DEFINER : elle lit une table sans policy. Elle ne discrimine ni sur
-- current_user ni sur le rôle, seulement sur le drapeau de transaction posé
-- par la RPC admin (set_config local, jamais exposé à l'API).
CREATE OR REPLACE FUNCTION public.guard_admin_discovery_mask()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(current_setting('yuno.admin_discovery_write', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'venues' THEN
    IF NEW.hidden_from_map IS DISTINCT FROM OLD.hidden_from_map
       AND EXISTS (SELECT 1 FROM public.admin_discovery_masks m WHERE m.scope_key = 'venue:' || OLD.id) THEN
      NEW.hidden_from_map := OLD.hidden_from_map;
    END IF;
  ELSIF TG_TABLE_NAME = 'organizer_profiles' THEN
    IF NEW.is_public IS DISTINCT FROM OLD.is_public
       AND EXISTS (SELECT 1 FROM public.admin_discovery_masks m WHERE m.scope_key = 'org:' || OLD.user_id::text) THEN
      NEW.is_public := OLD.is_public;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_admin_discovery_mask() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_admin_discovery_mask ON public.venues;
CREATE TRIGGER trg_guard_admin_discovery_mask
  BEFORE UPDATE OF hidden_from_map ON public.venues
  FOR EACH ROW EXECUTE FUNCTION public.guard_admin_discovery_mask();

DROP TRIGGER IF EXISTS trg_guard_admin_discovery_mask ON public.organizer_profiles;
CREATE TRIGGER trg_guard_admin_discovery_mask
  BEFORE UPDATE OF is_public ON public.organizer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_admin_discovery_mask();

-- ── Lecture : l'état de découverte d'un compte, pour la fiche ──────────────
CREATE OR REPLACE FUNCTION public.admin_account_discovery(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_kind text; v_ref text; v_hidden boolean; m public.admin_discovery_masks%ROWTYPE;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT x.kind, x.ref INTO v_kind, v_ref FROM public._admin_account_parts(p_key) x;
  IF v_kind = 'venue' THEN
    SELECT COALESCE(v.hidden_from_map, false) INTO v_hidden FROM public.venues v WHERE v.id = v_ref;
  ELSIF v_kind = 'org' THEN
    SELECT NOT COALESCE(o.is_public, true) INTO v_hidden FROM public.organizer_profiles o WHERE o.user_id = v_ref::uuid;
  ELSE
    RETURN jsonb_build_object('supported', false);
  END IF;
  SELECT * INTO m FROM public.admin_discovery_masks WHERE scope_key = p_key;
  RETURN jsonb_build_object(
    'supported', true,
    'kind', v_kind,
    'hidden', COALESCE(v_hidden, false),
    'masked_by_admin', m.scope_key IS NOT NULL,
    'hidden_at', m.hidden_at,
    'reason', m.reason);
END;
$function$;

-- ── Geste : masquer / remettre dans la découverte, motif obligatoire ────────
CREATE OR REPLACE FUNCTION public.admin_set_account_discovery_hidden(p_key text, p_hidden boolean, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_kind text; v_ref text; v_before boolean; v_prev_public boolean; v_restore boolean;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_hidden IS NULL THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = '22023'; END IF;
  IF length(btrim(COALESCE(p_reason, ''))) < 4 THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  SELECT x.kind, x.ref INTO v_kind, v_ref FROM public._admin_account_parts(p_key) x;
  IF v_kind IS NULL OR v_kind NOT IN ('venue', 'org') THEN
    RAISE EXCEPTION 'unsupported' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('yuno.admin_discovery_write', 'on', true);

  IF v_kind = 'venue' THEN
    SELECT COALESCE(v.hidden_from_map, false) INTO v_before FROM public.venues v WHERE v.id = v_ref;
    UPDATE public.venues SET hidden_from_map = p_hidden WHERE id = v_ref;
  ELSE
    SELECT COALESCE(o.is_public, true) INTO v_prev_public FROM public.organizer_profiles o WHERE o.user_id = v_ref::uuid;
    v_before := NOT v_prev_public;
    IF p_hidden THEN
      UPDATE public.organizer_profiles SET is_public = false WHERE user_id = v_ref::uuid;
    ELSE
      -- Rend le choix d'avant le masque ; sans masque connu, profil public.
      SELECT m.previous_public INTO v_restore FROM public.admin_discovery_masks m WHERE m.scope_key = p_key;
      UPDATE public.organizer_profiles SET is_public = COALESCE(v_restore, true) WHERE user_id = v_ref::uuid;
    END IF;
  END IF;

  IF p_hidden THEN
    INSERT INTO public.admin_discovery_masks (scope_key, hidden_at, hidden_by, reason, previous_public)
    VALUES (p_key, now(), auth.uid(), btrim(p_reason), CASE WHEN v_kind = 'org' THEN v_prev_public END)
    ON CONFLICT (scope_key) DO UPDATE
      SET hidden_at = EXCLUDED.hidden_at, hidden_by = EXCLUDED.hidden_by, reason = EXCLUDED.reason;
      -- previous_public garde la valeur du PREMIER masque.
  ELSE
    DELETE FROM public.admin_discovery_masks WHERE scope_key = p_key;
  END IF;

  PERFORM set_config('yuno.admin_discovery_write', 'off', true);

  INSERT INTO public.admin_audit_log (admin_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'pro_account_discovery_hidden', 'pro_account', p_key,
          jsonb_build_object('value', p_hidden, 'before', v_before, 'reason', btrim(p_reason)));

  RETURN public.admin_account_discovery(p_key);
END;
$function$;

-- ── Droits ─────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.admin_account_discovery(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_account_discovery_hidden(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_discovery(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_account_discovery_hidden(text, boolean, text) TO authenticated;
