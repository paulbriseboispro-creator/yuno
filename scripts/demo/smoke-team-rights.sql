-- Smoke des gardes de droits d'équipe (migration 20270117100000_team_rights_guards).
-- Rejouable, ANNULÉ : tout part avec RAISE EXCEPTION 'SMOKE_OK …'.
-- Périmètre démo seul : club `womber`, son propriétaire, manager@ / bouncer@womber.fr,
-- l'organisation organizer@womber.fr.
--
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-team-rights.sql 20270117100000_team_rights_guards.sql
--
-- Ce qu'il prouve :
--   a. un manager sans « Finances » qui donne les finances → refusé (UPDATE et UPSERT),
--      et il ne touche pas à sa propre ligne, ni ne supprime une ligne ;
--   b. le même qui donne un droit qu'il a → accepté (UPDATE, UPSERT identique) ;
--   c. le propriétaire donne les finances → accepté ;
--   d. en session d'assistance, toute écriture sur manager_permissions → refusée ;
--      un admin d'organisation ne s'invite pas, un scanneur si ;
--   e. le fondateur d'une organisation, hors assistance, écrit org_members → accepté ;
--   f. staff_invitations : un manager ne crée pas d'invitation de manager avec les
--      finances, et `invited_by` devient l'auteur réel même s'il en écrit un autre.
--   (a à f jouent les GARDES en propriétaire de la base, RLS ignorée ; la suite
--    rejoue sous le rôle `authenticated` réel : RLS + gardes ensemble.)
--   a'/f'. manager connecté : finances refusées (RLS ou garde), invitation de manager
--      sans droit ou avec les finances refusée, avec un droit qu'il a acceptée ;
--   g. I1 : un manager ne rouvre pas une ancienne invitation de manager du propriétaire,
--      ne change pas son jeton ; rouvrir une invitation de porte le rend émetteur ;
--   h. I2 : une invitation « manager » d'organisation est refusée ;
--   i. UPSERT du propriétaire connecté sur manager_permissions → accepté ;
--   d'. propriétaire connecté en session d'assistance → manager_permissions refusé ;
--   j. suppression d'un club de test en cascade (JWT d'un manager borné) → non bloquée.
DO $$
DECLARE
  v_owner  uuid;
  v_mgr    uuid;
  v_target uuid;
  v_org    uuid;
  v_grant  uuid;
  v_auth   uuid := gen_random_uuid();
  v_member uuid;
  v_inv    uuid;
  v_msg    text;
  v_val    boolean;
  v_by     uuid;
  v_done   text[] := ARRAY[]::text[];
  v_n      integer;
  v_old    uuid;
  v_door   uuid;
  v_pend   uuid;
  v_tv     text := 'smoke-team-rights-' || substr(md5(random()::text), 1, 8);
BEGIN
  SELECT owner_id INTO v_owner FROM public.venues WHERE id = 'womber';
  SELECT mp.user_id INTO v_mgr
    FROM public.manager_permissions mp JOIN public.profiles p ON p.id = mp.user_id
   WHERE mp.venue_id = 'womber' AND lower(p.email) = 'manager@womber.fr' LIMIT 1;
  SELECT id INTO v_target FROM public.profiles WHERE lower(email) = 'bouncer@womber.fr' AND venue_id = 'womber' LIMIT 1;
  SELECT id INTO v_org FROM public.profiles WHERE lower(email) = 'organizer@womber.fr' LIMIT 1;
  IF v_owner IS NULL OR v_mgr IS NULL OR v_target IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL comptes démo introuvables (owner %, manager %, bouncer %, orga %)', v_owner, v_mgr, v_target, v_org;
  END IF;

  -- Préparation en service role (garde non concernée) : le manager gère le staff et
  -- les soirées, PAS les finances ; la cible a une ligne vide.
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  UPDATE public.manager_permissions
     SET can_manage_staff = true, can_manage_events = true, can_view_finance = false
   WHERE user_id = v_mgr AND venue_id = 'womber';
  DELETE FROM public.manager_permissions WHERE user_id = v_target AND venue_id = 'womber';
  INSERT INTO public.manager_permissions (user_id, venue_id) VALUES (v_target, 'womber');

  -- a. Le manager tente de donner les finances.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_mgr, 'session_id', gen_random_uuid())::text, true);
  v_msg := NULL;
  BEGIN
    UPDATE public.manager_permissions SET can_view_finance = true WHERE user_id = v_target AND venue_id = 'womber';
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL a/update : %', v_msg; END IF;

  v_msg := NULL;
  BEGIN
    INSERT INTO public.manager_permissions (user_id, venue_id, can_view_finance) VALUES (v_target, 'womber', true)
    ON CONFLICT (venue_id, user_id) DO UPDATE SET can_view_finance = true;
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL a/upsert : %', v_msg; END IF;

  v_msg := NULL;
  BEGIN
    UPDATE public.manager_permissions SET can_view_finance = true WHERE user_id = v_mgr AND venue_id = 'womber';
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL a/self : %', v_msg; END IF;

  v_msg := NULL;
  BEGIN
    DELETE FROM public.manager_permissions WHERE user_id = v_target AND venue_id = 'womber';
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_remove' THEN RAISE EXCEPTION 'SMOKE_FAIL a/delete : %', v_msg; END IF;
  v_done := array_append(v_done, 'a');

  -- b. Le même donne un droit qu'il a : accepté, et un UPSERT identique aussi.
  UPDATE public.manager_permissions SET can_manage_events = true WHERE user_id = v_target AND venue_id = 'womber';
  INSERT INTO public.manager_permissions (user_id, venue_id, can_manage_events) VALUES (v_target, 'womber', true)
  ON CONFLICT (venue_id, user_id) DO UPDATE SET can_manage_events = true;
  SELECT can_manage_events INTO v_val FROM public.manager_permissions WHERE user_id = v_target AND venue_id = 'womber';
  IF v_val IS NOT TRUE THEN RAISE EXCEPTION 'SMOKE_FAIL b : droit non posé'; END IF;
  v_done := array_append(v_done, 'b');

  -- f. Une invitation de manager écrite directement par le manager.
  v_msg := NULL;
  BEGIN
    INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by)
    VALUES ('smoke-team-rights@demo.womber.fr', 'womber', 'manager', '{"can_view_finance": true}'::jsonb, v_owner);
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL f/finances : %', v_msg; END IF;

  INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by)
  VALUES ('smoke-team-rights@demo.womber.fr', 'womber', 'manager',
          '{"can_manage_events": true, "venue_id": "autre-club"}'::jsonb, v_owner)
  RETURNING id INTO v_inv;
  SELECT invited_by INTO v_by FROM public.staff_invitations WHERE id = v_inv;
  IF v_by IS DISTINCT FROM v_mgr THEN RAISE EXCEPTION 'SMOKE_FAIL f/invited_by = %', v_by; END IF;
  IF (SELECT manager_permissions ? 'venue_id' FROM public.staff_invitations WHERE id = v_inv) THEN
    RAISE EXCEPTION 'SMOKE_FAIL f/clé venue_id gardée';
  END IF;
  v_done := array_append(v_done, 'f');

  -- c. Le propriétaire donne les finances.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_owner, 'session_id', gen_random_uuid())::text, true);
  UPDATE public.manager_permissions SET can_view_finance = true WHERE user_id = v_target AND venue_id = 'womber';
  SELECT can_view_finance INTO v_val FROM public.manager_permissions WHERE user_id = v_target AND venue_id = 'womber';
  IF v_val IS NOT TRUE THEN RAISE EXCEPTION 'SMOKE_FAIL c : finances non posées'; END IF;
  v_done := array_append(v_done, 'c');

  -- d. Une session d'assistance sur le compte du propriétaire.
  INSERT INTO public.admin_support_grants (target_user_id, requested_by, status, approved_at, expires_at)
  VALUES (v_owner, v_owner, 'active', now(), NULL)
  RETURNING id INTO v_grant;
  INSERT INTO public.admin_support_sessions
    (grant_id, admin_id, target_user_id, auth_session_id, status, registered_at, expires_at)
  VALUES (v_grant, v_owner, v_owner, v_auth, 'active', now(), now() + interval '1 hour');
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_owner, 'session_id', v_auth)::text, true);
  IF NOT public.is_support_session() THEN RAISE EXCEPTION 'SMOKE_FAIL d : session non reconnue'; END IF;

  v_msg := NULL;
  BEGIN
    UPDATE public.manager_permissions SET can_manage_events = false WHERE user_id = v_target AND venue_id = 'womber';
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS NULL OR v_msg NOT LIKE 'support_session_forbidden%' THEN RAISE EXCEPTION 'SMOKE_FAIL d/update : %', v_msg; END IF;

  v_msg := NULL;
  BEGIN
    DELETE FROM public.manager_permissions WHERE user_id = v_target AND venue_id = 'womber';
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS NULL OR v_msg NOT LIKE 'support_session_forbidden%' THEN RAISE EXCEPTION 'SMOKE_FAIL d/delete : %', v_msg; END IF;

  v_msg := NULL;
  BEGIN
    UPDATE public.staff_invitations SET manager_permissions = '{"can_view_finance": true}'::jsonb WHERE id = v_inv;
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS NULL OR v_msg NOT LIKE 'support_session_forbidden%' THEN RAISE EXCEPTION 'SMOKE_FAIL d/invitation : %', v_msg; END IF;
  UPDATE public.staff_invitations SET status = 'revoked' WHERE id = v_inv;   -- fermer reste permis

  -- … et sur une organisation : session d'assistance sur le compte du fondateur.
  UPDATE public.admin_support_sessions SET target_user_id = v_org WHERE auth_session_id = v_auth;
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_org, 'session_id', v_auth)::text, true);
  v_msg := NULL;
  BEGIN
    INSERT INTO public.org_members (organizer_user_id, member_email, role, invited_by)
    VALUES (v_org, 'smoke-admin@demo.womber.fr', 'admin', v_org);
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS NULL OR v_msg NOT LIKE 'support_session_forbidden%' THEN RAISE EXCEPTION 'SMOKE_FAIL d/org admin : %', v_msg; END IF;
  INSERT INTO public.org_members (organizer_user_id, member_email, role, invited_by)
  VALUES (v_org, 'smoke-scanner@demo.womber.fr', 'scanner', v_org);   -- la porte reste permise
  v_done := array_append(v_done, 'd');

  -- e. Le fondateur, hors assistance, écrit son équipe.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_org, 'session_id', gen_random_uuid())::text, true);
  INSERT INTO public.org_members (organizer_user_id, member_email, role, invited_by)
  VALUES (v_org, 'smoke-editor@demo.womber.fr', 'editor', v_org)
  RETURNING id INTO v_member;
  UPDATE public.org_members SET role = 'admin', can_export = true WHERE id = v_member;
  SELECT can_export INTO v_val FROM public.org_members WHERE id = v_member;
  IF v_val IS NOT TRUE THEN RAISE EXCEPTION 'SMOKE_FAIL e : écriture du fondateur perdue'; END IF;
  v_done := array_append(v_done, 'e');

  -- ══ Sous le rôle `authenticated` réel ═══════════════════════════════════════
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  UPDATE public.manager_permissions SET can_view_finance = false, can_manage_events = false
   WHERE user_id = v_target AND venue_id = 'womber';
  -- Anciennes invitations du propriétaire : manager accepté (finances), porte acceptée, manager en attente.
  INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by, status)
  VALUES ('smoke-reopen@demo.womber.fr', 'womber', 'manager',
          '{"can_view_finance": true, "can_manage_events": true}'::jsonb, v_owner, 'accepted')
  RETURNING id INTO v_old;
  INSERT INTO public.staff_invitations (email, venue_id, role, invited_by, status)
  VALUES ('smoke-reopen-door@demo.womber.fr', 'womber', 'bouncer', v_owner, 'accepted')
  RETURNING id INTO v_door;
  INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by)
  VALUES ('smoke-pending@demo.womber.fr', 'womber', 'manager', '{"can_view_finance": true}'::jsonb, v_owner)
  RETURNING id INTO v_pend;

  -- a'. Le manager connecté tente les finances : 0 ligne (RLS) ou refus (garde).
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_mgr, 'session_id', gen_random_uuid())::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_mgr::text, true);
  SET LOCAL ROLE authenticated;
  v_msg := NULL; v_n := 0;
  BEGIN
    UPDATE public.manager_permissions SET can_view_finance = true WHERE user_id = v_target AND venue_id = 'womber';
    GET DIAGNOSTICS v_n = ROW_COUNT;
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS NULL AND v_n > 0 THEN RAISE EXCEPTION 'SMOKE_FAIL a'' : finances posées par un manager'; END IF;

  -- f'. Invitations écrites par le manager connecté.
  v_msg := NULL;
  BEGIN
    INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by)
    VALUES ('smoke-f1@demo.womber.fr', 'womber', 'manager', '{"can_view_finance": true}'::jsonb, v_owner);
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL f''/finances : %', v_msg; END IF;
  v_msg := NULL;
  BEGIN
    INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by)
    VALUES ('smoke-f2@demo.womber.fr', 'womber', 'manager', '{}'::jsonb, v_mgr);
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL f''/sans droit : %', v_msg; END IF;
  INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by)
  VALUES ('smoke-f3@demo.womber.fr', 'womber', 'manager', '{"can_manage_events": true}'::jsonb, v_owner);
  v_done := v_done || ARRAY['a''','f''']::text[];

  -- g. I1 : réouverture d'une invitation de manager du propriétaire → refusée.
  v_msg := NULL;
  BEGIN
    UPDATE public.staff_invitations SET status = 'pending', expires_at = now() + interval '7 days' WHERE id = v_old;
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL g/réouverture : %', v_msg; END IF;
  -- Nouveau jeton sur l'invitation en attente du propriétaire (finances) → refusé.
  v_msg := NULL;
  BEGIN
    UPDATE public.staff_invitations SET token = md5(random()::text) || md5(random()::text) WHERE id = v_pend;
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS DISTINCT FROM 'manager_cannot_grant' THEN RAISE EXCEPTION 'SMOKE_FAIL g/jeton : %', v_msg; END IF;
  -- Rouvrir une invitation de porte : permis, et le manager en devient l'émetteur.
  UPDATE public.staff_invitations SET status = 'pending', expires_at = now() + interval '7 days' WHERE id = v_door;
  -- Fermer l'invitation du propriétaire reste permis (rien n'est accordé).
  UPDATE public.staff_invitations SET status = 'revoked' WHERE id = v_pend;
  RESET ROLE;
  SELECT invited_by INTO v_by FROM public.staff_invitations WHERE id = v_door;
  IF v_by IS DISTINCT FROM v_mgr THEN RAISE EXCEPTION 'SMOKE_FAIL g/émetteur porte = %', v_by; END IF;
  IF (SELECT status FROM public.staff_invitations WHERE id = v_pend) <> 'revoked' THEN
    RAISE EXCEPTION 'SMOKE_FAIL g/fermeture perdue';
  END IF;
  v_done := v_done || ARRAY['g']::text[];

  -- h. I2 : invitation « manager » d'organisation par le fondateur connecté → refusée.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_org, 'session_id', gen_random_uuid())::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_org::text, true);
  SET LOCAL ROLE authenticated;
  v_msg := NULL;
  BEGIN
    INSERT INTO public.staff_invitations (email, organizer_user_id, role, invited_by)
    VALUES ('smoke-orgmanager@demo.womber.fr', v_org, 'manager', v_org);
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS NULL OR (v_msg NOT LIKE 'manager_requires_club%' AND v_msg NOT LIKE '%manager_needs_venue%') THEN
    RAISE EXCEPTION 'SMOKE_FAIL h : %', v_msg;
  END IF;
  v_done := v_done || ARRAY['h']::text[];

  -- i. UPSERT du propriétaire connecté.
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_owner, 'session_id', gen_random_uuid())::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.manager_permissions (user_id, venue_id, can_view_finance, can_manage_events)
  VALUES (v_target, 'womber', true, true)
  ON CONFLICT (venue_id, user_id) DO UPDATE
    SET can_view_finance = EXCLUDED.can_view_finance, can_manage_events = EXCLUDED.can_manage_events;
  RESET ROLE;
  SELECT can_view_finance INTO v_val FROM public.manager_permissions WHERE user_id = v_target AND venue_id = 'womber';
  IF v_val IS NOT TRUE THEN RAISE EXCEPTION 'SMOKE_FAIL i : UPSERT du propriétaire perdu'; END IF;
  v_done := v_done || ARRAY['i']::text[];

  -- d'. Le propriétaire connecté en session d'assistance.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_owner, 'session_id', v_auth)::text, true);
  SET LOCAL ROLE authenticated;
  v_msg := NULL;
  BEGIN
    UPDATE public.manager_permissions SET can_manage_events = false WHERE user_id = v_target AND venue_id = 'womber';
  EXCEPTION WHEN others THEN v_msg := SQLERRM; END;
  IF v_msg IS NULL OR v_msg NOT LIKE 'support_session_forbidden%' THEN RAISE EXCEPTION 'SMOKE_FAIL d'' : %', v_msg; END IF;
  RESET ROLE;
  v_done := v_done || ARRAY['d''']::text[];

  -- j. Club de test supprimé en cascade sous le JWT d'un manager borné : non bloqué.
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  INSERT INTO public.venues (id, name, city, owner_id) VALUES (v_tv, 'Smoke team rights', 'Paris', v_owner);
  INSERT INTO public.manager_permissions (user_id, venue_id, can_manage_events) VALUES (v_target, v_tv, true);
  INSERT INTO public.staff_invitations (email, venue_id, role, manager_permissions, invited_by)
  VALUES ('smoke-cascade@demo.womber.fr', v_tv, 'manager', '{"can_manage_events": true}'::jsonb, v_owner);
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_mgr, 'session_id', gen_random_uuid())::text, true);
  DELETE FROM public.venues WHERE id = v_tv;
  IF EXISTS (SELECT 1 FROM public.manager_permissions WHERE venue_id = v_tv) THEN
    RAISE EXCEPTION 'SMOKE_FAIL j : droits restés après la suppression du club';
  END IF;
  v_done := v_done || ARRAY['j']::text[];

  RAISE EXCEPTION 'SMOKE_OK étapes %', array_to_string(v_done, ',');
END $$;
