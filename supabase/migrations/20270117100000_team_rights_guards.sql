-- Droits de l'équipe : ce qu'un manager peut donner, et ce que Yuno ne touche pas
-- en accès assisté (revue V1 Console, vague 3 Réglages, constats I3 et I4 ;
-- décisions de Paul du 16/12).
--
-- Ce que cette migration ferme :
--
--  1. Un manager ne donne JAMAIS un droit qu'il n'a pas.
--     - manager_permissions : garde `guard_manager_rights_grant` (BEFORE INSERT OR
--       UPDATE OR DELETE). Quand l'auteur est un utilisateur connecté (claim JWT
--       role = authenticated) qui n'est ni le propriétaire du club ni super admin :
--       chaque colonne `can_…` qui passe à vrai doit être vraie sur SA propre ligne
--       de ce club, il doit avoir « Gérer le staff », il ne touche jamais à sa
--       propre ligne et ne supprime aucune ligne. Un UPSERT déclenche le BEFORE
--       INSERT même sur une ligne existante : la ligne existante sert alors de
--       « avant » (une réécriture identique passe).
--       Codes : `manager_cannot_grant` (DETAIL = droits refusés), `manager_cannot_remove`.
--     - staff_invitations : la RLS laissait un manager « Gérer le staff » écrire
--       directement une invitation de manager avec des droits arbitraires ET un
--       `invited_by` choisi (celui du propriétaire). Garde
--       `guard_staff_invitation_rights` : `invited_by` = l'auteur réel, droits
--       réduits aux clés `can_…` booléennes (un JSON qui portait `venue_id` était
--       étalé dans manager_permissions à l'acceptation), même borne que ci-dessus,
--       au moins un droit. Toute écriture qui n'est pas une simple fermeture est
--       une NOUVELLE invitation (réouverture, jeton, échéance, adresse, droits) :
--       `invited_by` := l'auteur, aucun droit repris de l'ancienne ligne ; un
--       manager ne rouvre pas une invitation de manager fermée (DETAIL `reopen`).
--     - Un manager n'existe que dans un club : `manager_requires_club` (garde) et
--       contraintes CHECK NOT VALID sur staff_invitations et onboarding_links.
--     Le service role (fonctions edge), les migrations et les tâches planifiées ne
--     sont pas concernés : les fonctions edge portent la même règle
--     (`_shared/team-rights.ts` : invite-staff, accept-staff-invitation).
--
--  2. En accès assisté, Yuno ne crée ni ne modifie un manager, un admin ou un éditeur.
--     - manager_permissions : `block_support_session_write` (toute écriture).
--     - staff_invitations : une invitation de manager ne se crée, ne se modifie ni
--       ne se supprime en session d'assistance ; seule la fermer (statut ≠ pending)
--       reste permis. Le staff de porte s'invite toujours.
--     - org_members : seul un scanneur s'invite, se modifie ou se retire, et ses
--       droits `can_…` ne changent pas. Admin, éditeur, lecteur : refusés.
--     Code : `support_session_forbidden` (ERRCODE P0403, comme block_support_session_write).
--
-- Les gardes discriminent sur le JWT (auth.uid(), auth.jwt()), pas sur current_user :
-- elles peuvent donc être SECURITY DEFINER (lecture des droits de l'auteur sans
-- policy) sans se désactiver, comme les gardes de l'accès assisté.
-- Échappatoire pour un écrivain interne de confiance : SET LOCAL yuno.team_rights_internal = 'on'.
--
-- Smoke : node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-team-rights.sql 20270117100000_team_rights_guards.sql

-- ─── Aides ─────────────────────────────────────────────────────────────────────

-- L'auteur de l'écriture est-il un utilisateur connecté à borner ? (NULL = non)
CREATE OR REPLACE FUNCTION public._team_rights_author()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN COALESCE(current_setting('yuno.team_rights_internal', true), '') = 'on' THEN NULL
    WHEN COALESCE(auth.jwt() ->> 'role', '') <> 'authenticated' THEN NULL
    ELSE auth.uid()
  END;
$$;

-- Le propriétaire du club ou un super admin : jamais borné.
CREATE OR REPLACE FUNCTION public._team_rights_unbounded(p_author uuid, p_venue_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = p_venue_id AND v.owner_id = p_author)
      OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_author AND r.role = 'admin'::app_role);
$$;

-- Droits `can_…` vrais dans p_next, pas vrais dans p_prev, que p_author_row n'a pas.
CREATE OR REPLACE FUNCTION public._team_rights_forbidden(p_next jsonb, p_prev jsonb, p_author_row jsonb)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT COALESCE(array_agg(e.k ORDER BY e.k), ARRAY[]::text[])
    FROM jsonb_each(COALESCE(p_next, '{}'::jsonb)) AS e(k, v)
   WHERE e.k ~ '^can_[a-z0-9_]+$'
     AND e.v = 'true'::jsonb
     AND COALESCE(p_prev -> e.k, 'false'::jsonb) <> 'true'::jsonb
     AND COALESCE(p_author_row -> e.k, 'false'::jsonb) <> 'true'::jsonb;
$$;

-- Réduit un JSON de droits aux seules clés `can_…` booléennes.
CREATE OR REPLACE FUNCTION public._team_rights_sanitize(p_rights jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE WHEN p_rights IS NULL OR jsonb_typeof(p_rights) <> 'object' THEN NULL
    ELSE (SELECT COALESCE(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
            FROM jsonb_each(p_rights) AS e(k, v)
           WHERE e.k ~ '^can_[a-z0-9_]+$' AND jsonb_typeof(e.v) = 'boolean')
  END;
$$;

-- ─── 1. manager_permissions : un manager ne donne que ce qu'il a ───────────────

CREATE OR REPLACE FUNCTION public.guard_manager_rights_grant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid    uuid := public._team_rights_author();
  v_prev   jsonb;
  v_author jsonb;
  v_bad    text[];
BEGIN
  IF v_uid IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF public._team_rights_unbounded(v_uid, OLD.venue_id) THEN RETURN OLD; END IF;
    -- Suppression en cascade (club ou compte déjà supprimé dans la même
    -- instruction) : la garde ne bloque jamais la purge d'un club ou d'un compte.
    IF NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = OLD.venue_id)
       OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.user_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'manager_cannot_remove' USING ERRCODE = 'P0001',
      HINT = 'Seul le propriétaire du club retire les droits d''un manager.';
  END IF;

  IF TG_OP = 'UPDATE' AND (NEW.venue_id IS DISTINCT FROM OLD.venue_id OR NEW.user_id IS DISTINCT FROM OLD.user_id)
     AND NOT public._team_rights_unbounded(v_uid, OLD.venue_id) THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = 'scope';
  END IF;

  IF public._team_rights_unbounded(v_uid, NEW.venue_id) THEN RETURN NEW; END IF;

  IF NEW.user_id = v_uid THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = 'self',
      HINT = 'Un manager ne modifie pas ses propres droits.';
  END IF;

  SELECT to_jsonb(mp) INTO v_author
    FROM public.manager_permissions mp WHERE mp.user_id = v_uid AND mp.venue_id = NEW.venue_id;
  IF v_author IS NULL OR COALESCE(v_author -> 'can_manage_staff', 'false'::jsonb) <> 'true'::jsonb THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = 'not_manager';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_prev := to_jsonb(OLD);
  ELSE
    -- UPSERT : le BEFORE INSERT voit la ligne proposée ; la ligne existante est l'« avant ».
    SELECT to_jsonb(mp) INTO v_prev
      FROM public.manager_permissions mp WHERE mp.user_id = NEW.user_id AND mp.venue_id = NEW.venue_id;
  END IF;

  v_bad := public._team_rights_forbidden(to_jsonb(NEW), v_prev, v_author);
  IF cardinality(v_bad) > 0 THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = array_to_string(v_bad, ','),
      HINT = 'Un manager ne donne que des droits qu''il a lui-même sur ce club.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_manager_rights_grant ON public.manager_permissions;
CREATE TRIGGER trg_manager_rights_grant
  BEFORE INSERT OR UPDATE OR DELETE ON public.manager_permissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_manager_rights_grant();

-- ─── 2a. manager_permissions : rien en accès assisté ─────────────────────────────

DROP TRIGGER IF EXISTS trg_support_block_manager_permissions ON public.manager_permissions;
CREATE TRIGGER trg_support_block_manager_permissions
  BEFORE INSERT OR UPDATE OR DELETE ON public.manager_permissions
  FOR EACH ROW EXECUTE FUNCTION public.block_support_session_write();

-- ─── 1 + 2b. staff_invitations ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.guard_staff_invitation_rights()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid    uuid;
  v_author jsonb;
  v_bad    text[];
  v_email  text;
  v_close  boolean;
BEGIN
  -- Un manager n'existe que dans un club (une organisation n'a pas de manager :
  -- son acceptation posait le rôle global `manager` avant d'échouer).
  IF TG_OP <> 'DELETE' AND NEW.role = 'manager' AND NEW.venue_id IS NULL THEN
    RAISE EXCEPTION 'manager_requires_club' USING ERRCODE = 'P0001';
  END IF;

  -- Une mise à jour qui ne fait que FERMER l'invitation (statut ≠ pending, rien
  -- d'autre de ce qui compte ne change) n'accorde rien.
  v_close := TG_OP = 'UPDATE'
    AND NEW.status <> 'pending'
    AND NEW.role IS NOT DISTINCT FROM OLD.role
    AND NEW.email IS NOT DISTINCT FROM OLD.email
    AND NEW.venue_id IS NOT DISTINCT FROM OLD.venue_id
    AND NEW.organizer_user_id IS NOT DISTINCT FROM OLD.organizer_user_id
    AND NEW.manager_permissions IS NOT DISTINCT FROM OLD.manager_permissions
    AND NEW.invited_by IS NOT DISTINCT FROM OLD.invited_by
    AND NEW.token IS NOT DISTINCT FROM OLD.token
    AND NEW.expires_at IS NOT DISTINCT FROM OLD.expires_at;

  -- Accès assisté : une invitation de manager ne se crée, ne se modifie ni ne
  -- se supprime ; la fermer reste permis.
  IF public.is_support_session()
     AND ((TG_OP <> 'DELETE' AND NEW.role = 'manager') OR (TG_OP <> 'INSERT' AND OLD.role = 'manager'))
     AND NOT COALESCE(v_close, false) THEN
    RAISE EXCEPTION 'support_session_forbidden: invitation de manager en mode support'
      USING ERRCODE = 'P0403';
  END IF;

  IF TG_OP = 'DELETE' OR v_close THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  v_uid := public._team_rights_author();
  IF v_uid IS NULL THEN RETURN NEW; END IF;

  -- Les droits d'une invitation : des clés `can_…` booléennes, rien d'autre.
  NEW.manager_permissions := public._team_rights_sanitize(NEW.manager_permissions);

  -- Toute écriture qui n'est pas une simple fermeture est une NOUVELLE invitation
  -- (création, réouverture, nouveau jeton, nouvelle échéance, autre adresse,
  -- autres droits) : l'émetteur est l'auteur réel, et l'acceptation revérifiera
  -- SES droits. Rien n'est repris de l'ancienne ligne comme référence.
  NEW.invited_by := v_uid;

  IF NEW.role <> 'manager' OR public._team_rights_unbounded(v_uid, NEW.venue_id) THEN
    RETURN NEW;
  END IF;

  -- Un manager ne rouvre pas une invitation de manager fermée : il en crée une.
  IF TG_OP = 'UPDATE' AND OLD.status <> 'pending' AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = 'reopen',
      HINT = 'Une invitation fermée ne se rouvre pas : envoyez-en une nouvelle.';
  END IF;

  SELECT lower(p.email) INTO v_email FROM public.profiles p WHERE p.id = v_uid;
  IF v_email IS NOT NULL AND lower(trim(NEW.email)) = v_email THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = 'self';
  END IF;

  SELECT to_jsonb(mp) INTO v_author
    FROM public.manager_permissions mp WHERE mp.user_id = v_uid AND mp.venue_id = NEW.venue_id;
  IF v_author IS NULL OR COALESCE(v_author -> 'can_manage_staff', 'false'::jsonb) <> 'true'::jsonb THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = 'not_manager';
  END IF;

  -- Au moins un droit : un manager sans aucun droit n'aurait que le rôle global.
  IF NOT EXISTS (SELECT 1 FROM jsonb_each(COALESCE(NEW.manager_permissions, '{}'::jsonb)) e(k, v)
                  WHERE e.v = 'true'::jsonb) THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = 'empty',
      HINT = 'Donnez au moins un droit que vous avez vous-même.';
  END IF;

  v_bad := public._team_rights_forbidden(NEW.manager_permissions, NULL, v_author);
  IF cardinality(v_bad) > 0 THEN
    RAISE EXCEPTION 'manager_cannot_grant' USING ERRCODE = 'P0001', DETAIL = array_to_string(v_bad, ','),
      HINT = 'Un manager ne donne que des droits qu''il a lui-même sur ce club.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_staff_invitation_rights ON public.staff_invitations;
CREATE TRIGGER trg_staff_invitation_rights
  BEFORE INSERT OR UPDATE OR DELETE ON public.staff_invitations
  FOR EACH ROW EXECUTE FUNCTION public.guard_staff_invitation_rights();

-- Un manager n'existe que dans un club : contrainte en plus de la garde, pour
-- tout écrivain (service role compris). NOT VALID : les lignes existantes
-- (aucune en défaut au 16/12) ne sont pas relues, toute nouvelle écriture l'est.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_invitations_manager_needs_venue') THEN
    ALTER TABLE public.staff_invitations
      ADD CONSTRAINT staff_invitations_manager_needs_venue CHECK (role <> 'manager' OR venue_id IS NOT NULL) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'onboarding_links_manager_needs_venue') THEN
    ALTER TABLE public.onboarding_links
      ADD CONSTRAINT onboarding_links_manager_needs_venue CHECK (role <> 'manager' OR venue_id IS NOT NULL) NOT VALID;
  END IF;
END $$;

-- ─── 2c. org_members : en accès assisté, le scanneur seulement ───────────────────

CREATE OR REPLACE FUNCTION public.guard_org_member_support()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ok boolean;
BEGIN
  IF NOT public.is_support_session() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  v_ok := CASE TG_OP
    WHEN 'INSERT' THEN NEW.role = 'scanner'
      AND NOT COALESCE(NEW.can_view_finance, false) AND NOT COALESCE(NEW.can_refund, false)
      AND NOT COALESCE(NEW.can_export, false) AND NOT COALESCE(NEW.can_manage_team, false)
    WHEN 'UPDATE' THEN OLD.role = 'scanner' AND NEW.role = 'scanner'
      AND NEW.organizer_user_id IS NOT DISTINCT FROM OLD.organizer_user_id
      AND NEW.can_view_finance IS NOT DISTINCT FROM OLD.can_view_finance
      AND NEW.can_refund IS NOT DISTINCT FROM OLD.can_refund
      AND NEW.can_export IS NOT DISTINCT FROM OLD.can_export
      AND NEW.can_manage_team IS NOT DISTINCT FROM OLD.can_manage_team
    ELSE OLD.role = 'scanner'
  END;

  IF NOT v_ok THEN
    RAISE EXCEPTION 'support_session_forbidden: droits d''équipe en mode support' USING ERRCODE = 'P0403';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_org_member_rights ON public.org_members;
CREATE TRIGGER trg_support_org_member_rights
  BEFORE INSERT OR UPDATE OR DELETE ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION public.guard_org_member_support();

-- ─── Droits d'exécution ────────────────────────────────────────────────────────
-- Fonctions de garde et aides internes : personne ne les appelle par l'API.
REVOKE ALL ON FUNCTION public._team_rights_author() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._team_rights_unbounded(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._team_rights_forbidden(jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._team_rights_sanitize(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_manager_rights_grant() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_staff_invitation_rights() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_org_member_support() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._team_rights_author() TO service_role;
GRANT EXECUTE ON FUNCTION public._team_rights_unbounded(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public._team_rights_forbidden(jsonb, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public._team_rights_sanitize(jsonb) TO service_role;
