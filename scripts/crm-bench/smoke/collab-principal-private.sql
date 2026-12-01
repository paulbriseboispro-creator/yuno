-- Smoke annulé : un lieu s'invite et accepte sur une soirée PRIVÉE (démo), rien ne reste.
DO $$
DECLARE
  v_org uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9';   -- organizer@womber.fr
  v_own uuid;
  v_ev  uuid;
  v_co  uuid;
  v_blk text;
  r     record;
BEGIN
  SELECT owner_id INTO v_own FROM public.venues WHERE id = 'womber';
  INSERT INTO public.events (title, start_at, end_at, organizer_user_id, is_active, visibility, event_kind, event_mode,
                             location_name, location_address, location_city, timezone)
  VALUES ('SMOKE privée', now() + interval '20 days', now() + interval '20 days 6 hours', v_org, true, 'private', 'private_event',
          'solo_organizer', 'Yuno', '12 rue de Rivoli', 'Paris', 'Europe/Paris')
  RETURNING id INTO v_ev;

  v_blk := public._collab_principal_blocker(v_ev, 'venue');
  IF v_blk IS NOT NULL THEN RAISE EXCEPTION 'blocker rend % sur une soirée privée', v_blk; END IF;
  IF public._collab_principal_blocker(v_ev, 'org') IS DISTINCT FROM 'principal_wrong_kind' THEN RAISE EXCEPTION 'mauvais type accepté'; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_org::text, true);
  v_co := public.invite_event_cohost(v_ev, NULL, 'womber', 'editor', false, NULL, true,
            '{"mode":"co_event","agreement":"external","tickets":"organizer","tables":"organizer","responsibilities":{"design":"organizer","operations":"both"}}'::jsonb);
  IF public._collab_principal_blocker(v_ev, 'venue') IS DISTINCT FROM 'principal_already_invited' THEN RAISE EXCEPTION 'deuxième invitation acceptée'; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_own, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_own::text, true);
  PERFORM public.respond_event_cohost_invitation(v_co, true);

  SELECT event_kind::text AS k, visibility, partner_venue_id, published_at, is_discoverable, collab_responsibilities INTO r FROM public.events WHERE id = v_ev;
  IF r.partner_venue_id IS DISTINCT FROM 'womber' THEN RAISE EXCEPTION 'club non rattaché'; END IF;
  IF r.k <> 'private_event' OR r.visibility <> 'private' OR COALESCE(r.is_discoverable, false) THEN RAISE EXCEPTION 'la soirée n''est plus privée : % % %', r.k, r.visibility, r.is_discoverable; END IF;
  IF public._collab_principal_blocker(v_ev, 'venue') IS DISTINCT FROM 'principal_slot_taken' THEN RAISE EXCEPTION 'place prise non vue'; END IF;
  RAISE EXCEPTION 'SMOKE_OK privée=% visibilité=% club=% publiée=% répartition=%', r.k, r.visibility, r.partner_venue_id, r.published_at, r.collab_responsibilities;
END $$;
