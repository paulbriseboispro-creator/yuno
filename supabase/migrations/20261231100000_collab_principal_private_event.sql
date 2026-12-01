-- Inviter le lieu / l'organisateur d'une soirée PRIVÉE (décision de Paul, 01/12).
--
-- Jusqu'ici `_collab_principal_blocker` refusait toute soirée `private_event`
-- (`principal_private_event`) : une collaboration ne se préparait donc qu'en public, et une
-- soirée publique active est annoncée aux abonnés et visible dans Explore. Une soirée privée
-- (lien direct) est justement la bonne façon de préparer une collaboration ou de la tester.
-- Le reste de la règle ne change pas : le bon type d'invité, une place encore libre, aucun
-- contrat vivant, une seule invitation en attente. Définition reprise de la prod (01/12).

CREATE OR REPLACE FUNCTION public._collab_principal_blocker(p_event_id uuid, p_invitee_kind text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  e record;
BEGIN
  SELECT * INTO e FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN RETURN 'event_not_found'; END IF;
  IF e.venue_id IS NULL THEN
    -- Soirée d'un organisateur : on invite son LIEU (un club).
    IF p_invitee_kind <> 'venue' THEN RETURN 'principal_wrong_kind'; END IF;
    IF e.partner_venue_id IS NOT NULL THEN RETURN 'principal_slot_taken'; END IF;
  ELSE
    -- Soirée d'un club : on invite SON organisateur.
    IF p_invitee_kind <> 'org' THEN RETURN 'principal_wrong_kind'; END IF;
    IF e.organizer_user_id IS NOT NULL OR e.partner_organizer_id IS NOT NULL THEN RETURN 'principal_slot_taken'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.event_collab_contracts c WHERE c.event_id = p_event_id AND c.status <> 'cancelled') THEN
    RETURN 'principal_slot_taken';
  END IF;
  IF EXISTS (SELECT 1 FROM public.event_cohosts c WHERE c.event_id = p_event_id AND c.status = 'pending' AND c.role = 'principal')
     OR EXISTS (SELECT 1 FROM public.event_cohost_email_invites i WHERE i.event_id = p_event_id
                  AND i.status = 'pending' AND i.expires_at > now() AND i.role = 'principal') THEN
    RETURN 'principal_already_invited';
  END IF;
  RETURN NULL;
END;
$function$;
