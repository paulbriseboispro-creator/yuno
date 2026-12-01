-- Invitation v3 (30/11, décisions de Paul) : « ce que le partenaire gère » voyage avec l'invitation.
--
-- Le parcours de création d'une soirée en collaboration pose trois questions : avec qui, ce que le
-- partenaire gère (Opérations = `operations`, Promotion = `design`), qui reçoit l'argent. La réponse
-- du milieu part dans `principal_terms.responsibilities` ({design, operations} ∈ venue|organizer|both).
-- Jusqu'ici :
--   • `_collab_principal_terms` nettoyait les conditions et JETAIT cette clé (elle ne passait pas
--     l'écriture de `event_cohosts.principal_terms`) ;
--   • `_collab_promote_principal` posait toujours le préréglage du mode à l'acceptation.
-- Désormais la répartition choisie est gardée (valeurs contrôlées, sinon ignorée) et appliquée à
-- l'acceptation ; sans elle, le préréglage du mode reste (comportement d'avant, rien ne change pour
-- les invitations déjà envoyées). `_collab_promote_principal` repart de sa définition VIVANTE (prod
-- du 30/11, identique à 20260930210000) : seules les deux affectations de `collab_responsibilities`
-- changent.
-- `get_cohost_email_invite` (page /accept-cohost d'un organisateur invité par e-mail par un club) rend en
-- plus `role` et `principal_terms`, pour que la page dise « Vous gérez / L'argent » comme celle du club.

CREATE OR REPLACE FUNCTION public._collab_principal_terms(p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'mode', CASE WHEN p->>'mode' IN ('co_event', 'venue_rental', 'org_hosted') THEN p->>'mode' ELSE 'co_event' END,
    'agreement', CASE WHEN p->>'agreement' = 'yuno' THEN 'yuno' ELSE 'external' END,
    'tickets', CASE WHEN p->>'tickets' IN ('organizer', 'venue') THEN p->>'tickets' END,
    'tables', CASE WHEN p->>'tables' IN ('organizer', 'venue') THEN p->>'tables' END,
    'rules', CASE WHEN jsonb_typeof(p->'rules') = 'object' THEN p->'rules' END,
    'responsibilities', CASE
      WHEN p->'responsibilities'->>'design' IN ('venue', 'organizer', 'both')
       AND p->'responsibilities'->>'operations' IN ('venue', 'organizer', 'both')
      THEN jsonb_build_object('design', p->'responsibilities'->>'design', 'operations', p->'responsibilities'->>'operations')
    END
  ));
$function$;

CREATE OR REPLACE FUNCTION public._collab_promote_principal(p_cohost_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c        public.event_cohosts%ROWTYPE;
  e        record;
  v_terms  jsonb;
  v_mode   public.event_mode;
  v_venue  text;
  v_org    uuid;
  v_lead   text;
  v_tickets text;
  v_tables  text;
  v_rules  jsonb;
  v_part   uuid;
BEGIN
  SELECT * INTO c FROM public.event_cohosts WHERE id = p_cohost_id FOR UPDATE;
  IF NOT FOUND OR c.role <> 'principal' THEN RETURN; END IF;

  SELECT * INTO e FROM public.events WHERE id = c.event_id FOR UPDATE;
  -- La place a pu être prise entre l'invitation et la réponse.
  IF e.venue_id IS NULL THEN
    IF c.venue_id IS NULL OR e.partner_venue_id IS NOT NULL THEN RAISE EXCEPTION 'principal_slot_taken'; END IF;
  ELSE
    IF c.organizer_user_id IS NULL OR e.organizer_user_id IS NOT NULL OR e.partner_organizer_id IS NOT NULL THEN
      RAISE EXCEPTION 'principal_slot_taken';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.event_collab_contracts x WHERE x.event_id = e.id AND x.status <> 'cancelled') THEN
    RAISE EXCEPTION 'principal_slot_taken';
  END IF;

  v_terms := public._collab_principal_terms(c.principal_terms);
  v_mode := (v_terms->>'mode')::public.event_mode;
  v_lead := CASE WHEN e.venue_id IS NOT NULL THEN 'venue' ELSE 'organizer' END;

  IF v_lead = 'organizer' THEN
    UPDATE public.events
       SET partner_venue_id = c.venue_id, event_mode = v_mode,
           collab_responsibilities = COALESCE(v_terms->'responsibilities', public.default_collab_responsibilities(v_mode))
     WHERE id = e.id;
    v_venue := c.venue_id; v_org := e.organizer_user_id;
  ELSE
    UPDATE public.events
       SET partner_organizer_id = c.organizer_user_id, event_mode = v_mode,
           collab_responsibilities = COALESCE(v_terms->'responsibilities', public.default_collab_responsibilities(v_mode))
     WHERE id = e.id;
    v_venue := e.venue_id; v_org := c.organizer_user_id;
  END IF;

  IF v_terms->>'agreement' = 'external' THEN
    -- Même partage que set_event_collab_external_agreement.
    v_tickets := COALESCE(v_terms->>'tickets', 'organizer');
    v_tables  := COALESCE(v_terms->>'tables', CASE WHEN v_mode = 'org_hosted' THEN 'organizer' ELSE 'venue' END);
    v_rules := jsonb_build_object(
      'agreement', 'external',
      'tickets', jsonb_build_object(
        'organizer_pct', CASE WHEN v_tickets = 'organizer' THEN 100 ELSE 0 END,
        'venue_pct',     CASE WHEN v_tickets = 'organizer' THEN 0 ELSE 100 END),
      'tables', jsonb_build_object(
        'organizer_pct', CASE WHEN v_tables = 'organizer' THEN 100 ELSE 0 END,
        'venue_pct',     CASE WHEN v_tables = 'organizer' THEN 0 ELSE 100 END),
      'drinks', jsonb_build_object('organizer_pct', 0, 'venue_pct', 100));
    UPDATE public.events
       SET revenue_split_rules = v_rules, revenue_split_proposal = NULL,
           split_proposed_by = NULL, split_proposed_at = NULL,
           split_approved_by_venue = false, split_approved_by_organizer = false
     WHERE id = e.id;
  ELSE
    -- Contrat Yuno : les conditions choisies par le lead (sinon le partage par
    -- défaut), réglées par VIREMENT — l'encaisseur est le lead. Pré-signé par
    -- le lead ; l'invité signe depuis la page de la soirée.
    v_rules := COALESCE(v_terms->'rules', jsonb_build_object(
      'tickets', jsonb_build_object('organizer_pct', 50, 'venue_pct', 50),
      'tables',  jsonb_build_object('organizer_pct', 0,  'venue_pct', 100),
      'drinks',  jsonb_build_object('organizer_pct', 0,  'venue_pct', 100)));
    IF v_rules->'settlement' IS NULL THEN
      v_rules := v_rules || jsonb_build_object('settlement', jsonb_build_object(
        'mode', 'transfer', 'collector', v_lead, 'payment_terms_days', 15));
    END IF;
    v_rules := public.enforce_drinks_alcohol_gate(v_rules, v_org);
    SELECT id INTO v_part FROM public.venue_organizer_partnerships
     WHERE venue_id = v_venue AND organizer_user_id = v_org AND status = 'active' LIMIT 1;

    INSERT INTO public.event_collab_contracts (
      event_id, partnership_id, venue_id, organizer_user_id, created_by,
      status, split_rules, cancellation_policy, auto_release_at,
      venue_signed_at, venue_signed_by, org_signed_at, org_signed_by
    ) VALUES (
      e.id, v_part, v_venue, v_org, c.invited_by,
      'pending_signatures', v_rules, 'pro_rata_refund', COALESCE(e.end_at, e.start_at) + interval '2 days',
      CASE WHEN v_lead = 'venue' THEN now() END, CASE WHEN v_lead = 'venue' THEN c.invited_by END,
      CASE WHEN v_lead = 'organizer' THEN now() END, CASE WHEN v_lead = 'organizer' THEN c.invited_by END
    );
    UPDATE public.events
       SET revenue_split_proposal = v_rules, split_proposed_by = c.invited_by, split_proposed_at = now(),
           split_approved_by_venue = (v_lead = 'venue'), split_approved_by_organizer = (v_lead = 'organizer')
     WHERE id = e.id;
  END IF;

  UPDATE public.event_cohosts SET status = 'promoted', updated_at = now() WHERE id = c.id;
END;
$function$;
REVOKE ALL ON FUNCTION public._collab_promote_principal(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_cohost_email_invite(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid   uuid := auth.uid();
  v_email text;
  i       public.event_cohost_email_invites%ROWTYPE;
  v_ev    record;
  v_opts  jsonb := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR length(p_token) < 20 THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  SELECT * INTO i FROM public.event_cohost_email_invites WHERE token = p_token;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  SELECT e.id, e.title, e.start_at, e.end_at, e.image_url AS cover, e.cancelled_at,
         COALESCE(v.name, pv.name) AS venue_name, COALESCE(v.city, pv.city) AS city
    INTO v_ev
    FROM public.events e
    LEFT JOIN public.venues v ON v.id = e.venue_id
    LEFT JOIN public.venues pv ON pv.id = e.partner_venue_id
   WHERE e.id = i.event_id;

  IF v_uid IS NOT NULL THEN
    SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = v_uid;
    IF v_email = lower(i.email) THEN
      -- Au titre de quoi la personne peut rejoindre : son espace organisateur
      -- (existant ou à créer), les clubs qu'elle possède, les organisations
      -- qu'elle administre.
      SELECT COALESCE(jsonb_agg(o ORDER BY o->>'kind', o->>'name'), '[]'::jsonb) INTO v_opts FROM (
        SELECT jsonb_build_object('party', 'org:' || v_uid, 'kind', 'org',
                 'name', COALESCE(op.display_name, pr.organization_name, i.name, split_part(v_email, '@', 1)),
                 'exists', op.user_id IS NOT NULL) AS o
          FROM (SELECT 1) one
          LEFT JOIN public.organizer_profiles op ON op.user_id = v_uid
          LEFT JOIN public.profiles pr ON pr.id = v_uid
        UNION ALL
        SELECT jsonb_build_object('party', 'venue:' || v.id, 'kind', 'venue', 'name', v.name, 'exists', true)
          FROM public.venues v WHERE v.owner_id = v_uid AND v.decommissioned_at IS NULL
        UNION ALL
        SELECT DISTINCT jsonb_build_object('party', 'org:' || m.organizer_user_id, 'kind', 'org',
                 'name', COALESCE(op.display_name, 'Organisation'), 'exists', true)
          FROM public.org_members m
          LEFT JOIN public.organizer_profiles op ON op.user_id = m.organizer_user_id
         WHERE m.member_user_id = v_uid AND m.organizer_user_id <> v_uid
           AND public.is_org_team_member(v_uid, m.organizer_user_id, 'admin')
      ) s;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'status', CASE WHEN i.status = 'pending' AND i.expires_at <= now() THEN 'expired' ELSE i.status END,
    'email', i.email, 'name', i.name, 'access', i.access, 'share_crm', i.share_crm, 'message', i.message,
    'lang', i.lang, 'expires_at', i.expires_at,
    'inviter_name', (SELECT display_name FROM public.event_parties(i.event_id) WHERE party_key = i.invited_by_party),
    'event', jsonb_build_object('id', v_ev.id, 'title', v_ev.title, 'start_at', v_ev.start_at,
                                'cover', v_ev.cover, 'venue_name', v_ev.venue_name, 'city', v_ev.city,
                                'closed', v_ev.cancelled_at IS NOT NULL OR v_ev.end_at < now()),
    'signed_in', v_uid IS NOT NULL,
    'email_matches', v_email IS NOT NULL AND v_email = lower(i.email),
    'options', v_opts,
    'accepted_party', i.accepted_party,
    -- Parcours v3 : la page dit ce que l'invité gère et qui reçoit l'argent.
    'role', i.role,
    'principal_terms', i.principal_terms
  );
END;
$function$;
