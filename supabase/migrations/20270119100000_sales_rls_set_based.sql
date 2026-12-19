-- Lecture des ventes par un pro : les droits se calculent une fois par requête,
-- plus une fois par ligne. AUCUN droit ne change.
--
-- Mesuré le 18/12/2026 sur la prod (club démo, 6 645 billets) : la page
-- Commandes lit les billets par pages de 1 000, et chaque page coûtait 1,5 s
-- côté base, dont 1,4 s dans le filtre de droits de `tickets`. Les policies
-- appelaient une fonction PAR LIGNE (`is_event_door_staff`,
-- `is_event_partner_organizer`, `is_event_partner_venue_owner`,
-- `is_event_partner_venue_staff`, `promoter_owns_ticket`, `is_super_admin`,
-- `has_role`), soit ~0,5 ms par billet hors du club. Sur la guest list, deux
-- fonctions par inscription (`can_manage_guest_list_part`,
-- `is_guest_list_door_staff`) coûtaient 1,3 s par lecture.
--
-- Règle de cette migration : chaque test « f(moi, soirée de la ligne) » devient
-- « soirée de la ligne ∈ { soirées où f(moi, soirée) } », l'ensemble étant
-- calculé UNE fois par requête par une fonction `my_*` ; chaque constante
-- (`auth.uid()`, `has_role(auth.uid(), …)`, `get_user_venue_id(auth.uid())`,
-- `is_super_admin()`) est enveloppée dans `(select …)`. Aucune policy n'est
-- créée ni supprimée, aucun rôle de policy ne change, les sous-requêtes sur
-- `events` / `guest_lists` déjà présentes dans les policies restent mot pour
-- mot (elles sont lues sous la RLS de l'appelant, comme avant).
--
-- Les fonctions d'origine ne sont PAS modifiées : elles servent ailleurs
-- (policies d'`events`, d'écriture, RPC). Une règle changée dans l'une se
-- reporte dans son miroir `my_*` ci-dessous, et inversement :
--   is_event_door_staff            ⇄ my_door_staff_event_ids
--   is_event_partner_organizer     ⇄ my_partner_organizer_event_ids
--   is_event_partner_venue_owner   ⇄ my_partner_venue_owner_event_ids
--   is_event_partner_venue_staff   ⇄ my_partner_venue_staff_event_ids
--   promoter_owns_ticket           ⇄ my_promoter_ticket_ids
--   is_guest_list_door_staff       ⇄ my_door_staff_guest_list_ids
--   can_manage_guest_list_part     ⇄ my_manageable_guest_list_ids (l'appelle)
-- Preuve d'équivalence rejouable : scripts/perf/sales-rls/ (voir LISEZMOI).

SET lock_timeout = '3s';

-- ═══ 1. Les ensembles « mes soirées », calculés une fois par requête ═════════

-- Miroir de is_event_door_staff(auth.uid(), e.id).
CREATE OR REPLACE FUNCTION public.my_door_staff_event_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH o AS MATERIALIZED (
    -- Organisations dont je suis membre d'équipe (admin, éditeur, scanneur)…
    SELECT om.organizer_user_id AS org
      FROM public.org_members om
     WHERE om.member_user_id = auth.uid()
       AND om.invitation_status = 'accepted'
       AND om.role IN ('admin', 'editor', 'scanner')
    UNION
    -- …ou videur.
    SELECT os.organizer_user_id
      FROM public.org_staff os
     WHERE os.user_id = auth.uid()
       AND os.invitation_status = 'accepted'
       AND os.role = 'bouncer'
  )
  SELECT e.id
    FROM public.events e
   WHERE e.organizer_user_id IN (SELECT o.org FROM o)
      OR e.partner_organizer_id IN (SELECT o.org FROM o)
      -- Co-hôtes ÉDITEURS acceptés de la soirée.
      OR e.id IN (
           SELECT c.event_id
             FROM public.event_cohosts c
            WHERE c.status = 'accepted'
              AND c.access = 'editor'
              AND (
                (c.organizer_user_id IS NOT NULL AND (
                   c.organizer_user_id = auth.uid()
                   OR c.organizer_user_id IN (SELECT o.org FROM o)))
                OR (c.venue_id IS NOT NULL AND (
                   EXISTS (SELECT 1 FROM public.venues v
                            WHERE v.id = c.venue_id AND v.owner_id = auth.uid())
                   OR public.can_manage_venue(auth.uid(), c.venue_id)))
              )
         )
      -- Staff de porte de CETTE soirée, jusqu'à 6 h après la fin.
      OR (e.cancelled_at IS NULL
          AND now() <= coalesce(e.end_at, e.start_at + interval '8 hours') + interval '6 hours'
          AND e.id IN (
            SELECT ds.event_id
              FROM public.event_door_staff ds
             WHERE ds.user_id = auth.uid()
               AND ds.status = 'accepted'
               AND (ds.invited_by_kind <> 'guest'
                    OR EXISTS (SELECT 1 FROM public.event_guest_passes gp
                                WHERE gp.id = ds.guest_pass_id
                                  AND gp.door_mode IN ('guest', 'both')))
          ))
$function$;

-- Miroir de is_event_partner_organizer(auth.uid(), e.id).
CREATE OR REPLACE FUNCTION public.my_partner_organizer_event_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT e.id
    FROM public.events e
   WHERE e.organizer_user_id = auth.uid()
      OR e.partner_organizer_id = auth.uid()
      -- is_org_team_member(moi, organisation de la soirée, 'editor')
      OR COALESCE(e.organizer_user_id, e.partner_organizer_id) IN (
           SELECT om.organizer_user_id
             FROM public.org_members om
            WHERE om.member_user_id = auth.uid()
              AND om.invitation_status = 'accepted'
              AND om.role IN ('admin', 'editor'))
$function$;

-- Miroir de is_event_partner_venue_owner(auth.uid(), e.id).
CREATE OR REPLACE FUNCTION public.my_partner_venue_owner_event_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT e.id
    FROM public.events e
    JOIN public.venues v ON v.id = e.partner_venue_id OR v.id = e.venue_id
   WHERE v.owner_id = auth.uid()
$function$;

-- Miroir de is_event_partner_venue_staff(auth.uid(), e.id).
CREATE OR REPLACE FUNCTION public.my_partner_venue_staff_event_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT e.id
    FROM public.events e
    JOIN public.profiles p ON p.id = auth.uid()
    JOIN public.user_roles ur ON ur.user_id = p.id
   WHERE e.partner_venue_id IS NOT NULL
     AND p.venue_id = e.partner_venue_id
     AND ur.role IN ('bouncer', 'vip_host', 'manager')
$function$;

-- Miroir de promoter_owns_ticket(auth.uid(), t.id).
CREATE OR REPLACE FUNCTION public.my_promoter_ticket_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT pc.ticket_id
    FROM public.promoter_conversions pc
    JOIN public.promoters p ON p.id = pc.promoter_id
   WHERE pc.ticket_id IS NOT NULL
     AND pc.conversion_type = 'ticket'
     AND p.user_id = auth.uid()
     AND p.is_active
     AND p.can_scan_entries
$function$;

-- Miroir de is_guest_list_door_staff(auth.uid(), gl.id).
CREATE OR REPLACE FUNCTION public.my_door_staff_guest_list_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT gl.id
    FROM public.guest_lists gl
   WHERE gl.event_id IS NOT NULL
     AND gl.event_id IN (SELECT public.my_door_staff_event_ids())
$function$;

-- can_manage_guest_list_part, appelée une fois par PART (plus une fois par
-- inscription). La règle reste dans can_manage_guest_list_part, seule.
CREATE OR REPLACE FUNCTION public.my_manageable_guest_list_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT gl.id
    FROM public.guest_lists gl
   WHERE public.can_manage_guest_list_part(auth.uid(), gl.id)
$function$;

-- Ces fonctions ne rendent que les soirées de l'APPELANT (auth.uid()). Elles
-- sont lues par des policies ouvertes au rôle `public` : anon doit pouvoir les
-- exécuter (il reçoit un ensemble vide), sinon toute lecture anonyme de ces
-- tables lèverait « permission denied for function ».
REVOKE ALL ON FUNCTION public.my_door_staff_event_ids()          FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_partner_organizer_event_ids()   FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_partner_venue_owner_event_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_partner_venue_staff_event_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_promoter_ticket_ids()           FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_door_staff_guest_list_ids()     FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_manageable_guest_list_ids()     FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_door_staff_event_ids()          TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_partner_organizer_event_ids()   TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_partner_venue_owner_event_ids() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_partner_venue_staff_event_ids() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_promoter_ticket_ids()           TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_door_staff_guest_list_ids()     TO anon, authenticated, service_role;
-- Policy « TO authenticated » seulement, comme can_manage_guest_list_part.
GRANT EXECUTE ON FUNCTION public.my_manageable_guest_list_ids()     TO authenticated, service_role;
-- Les privilèges par défaut du projet l'accordent aussi à anon : on le retire.
REVOKE ALL ON FUNCTION public.my_manageable_guest_list_ids()      FROM anon;

-- ═══ 2. tickets ══════════════════════════════════════════════════════════════

ALTER POLICY "Users can view their own tickets" ON public.tickets
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Super admins can manage all tickets" ON public.tickets
  USING ((SELECT public.is_super_admin()))
  WITH CHECK ((SELECT public.is_super_admin()));

ALTER POLICY "Promoters can view their own attributed tickets" ON public.tickets
  USING (id IN (SELECT public.my_promoter_ticket_ids()));

ALTER POLICY "Partner venue staff can view event tickets" ON public.tickets
  USING (event_id IN (SELECT public.my_partner_venue_staff_event_ids()));

ALTER POLICY "Partner venue can view event tickets" ON public.tickets
  USING (event_id IN (SELECT public.my_partner_venue_owner_event_ids()));

ALTER POLICY "Partner organizer can view event tickets" ON public.tickets
  USING (event_id IN (SELECT public.my_partner_organizer_event_ids()));

ALTER POLICY "Door staff can view organizer tickets" ON public.tickets
  USING (event_id IN (SELECT public.my_door_staff_event_ids()));

ALTER POLICY "Owners can view tickets for their venue events" ON public.tickets
  USING (
    (SELECT public.has_role(auth.uid(), 'owner'::public.app_role))
    AND EXISTS (
      SELECT 1
        FROM public.events e
        JOIN public.venues v ON e.venue_id = v.id
       WHERE e.id = tickets.event_id AND v.owner_id = auth.uid())
  );

ALTER POLICY "Bouncers can view tickets for entry scan" ON public.tickets
  USING (
    (SELECT public.has_role(auth.uid(), 'bouncer'::public.app_role))
    AND EXISTS (
      SELECT 1
        FROM public.events e
       WHERE e.id = tickets.event_id
         AND e.venue_id = (SELECT public.get_user_venue_id(auth.uid())))
  );

ALTER POLICY "Barmen can view tickets for drink redemption" ON public.tickets
  USING (
    (SELECT public.has_role(auth.uid(), 'barman'::public.app_role))
    AND EXISTS (
      SELECT 1
        FROM public.events e
       WHERE e.id = tickets.event_id
         AND e.venue_id = (SELECT public.get_user_venue_id(auth.uid())))
  );

-- Inchangées (déjà calculées une fois par requête) : « Cohosts view
-- co-organized tickets », « Managers can view tickets », « Organizers view
-- their event tickets ».

-- ═══ 3. table_reservations ═══════════════════════════════════════════════════

ALTER POLICY "Users can view their own reservations" ON public.table_reservations
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Super admins can manage all reservations" ON public.table_reservations
  USING ((SELECT public.is_super_admin()))
  WITH CHECK ((SELECT public.is_super_admin()));

ALTER POLICY "Partner venue staff can view co-event reservations" ON public.table_reservations
  USING (event_id IN (SELECT public.my_partner_venue_staff_event_ids()));

ALTER POLICY "Partner venue can view event reservations" ON public.table_reservations
  USING ((event_id IS NOT NULL) AND event_id IN (SELECT public.my_partner_venue_owner_event_ids()));

ALTER POLICY "Partner organizer can view event reservations" ON public.table_reservations
  USING ((event_id IS NOT NULL) AND event_id IN (SELECT public.my_partner_organizer_event_ids()));

ALTER POLICY "Door staff can view organizer reservations" ON public.table_reservations
  USING ((event_id IS NOT NULL) AND event_id IN (SELECT public.my_door_staff_event_ids()));

ALTER POLICY "Owners can view reservations for their venue" ON public.table_reservations
  USING (
    (SELECT public.has_role(auth.uid(), 'owner'::public.app_role))
    AND EXISTS (
      SELECT 1
        FROM public.events e
        JOIN public.venues v ON e.venue_id = v.id
       WHERE e.id = table_reservations.event_id AND v.owner_id = auth.uid())
  );

ALTER POLICY "Bouncers can view reservations for their venue" ON public.table_reservations
  USING (
    (SELECT public.has_role(auth.uid(), 'bouncer'::public.app_role))
    AND EXISTS (
      SELECT 1
        FROM public.events e
       WHERE e.id = table_reservations.event_id
         AND e.venue_id = (SELECT public.get_user_venue_id(auth.uid())))
  );

ALTER POLICY "VIP hosts can view reservations for their venue" ON public.table_reservations
  USING (
    (SELECT public.has_role(auth.uid(), 'vip_host'::public.app_role))
    AND EXISTS (
      SELECT 1
        FROM public.table_zones tz
       WHERE tz.id = table_reservations.zone_id
         AND tz.venue_id = (SELECT public.get_user_venue_id(auth.uid())))
  );

-- Inchangées : « Cohosts view co-organized reservations », « Event VIP hosts
-- view event reservations », « Organizers can view their event reservations ».

-- ═══ 4. guest_list_entries ═══════════════════════════════════════════════════

ALTER POLICY "Door staff can view organizer guest entries" ON public.guest_list_entries
  USING (guest_list_id IN (SELECT public.my_door_staff_guest_list_ids()));

ALTER POLICY "Agency owner views managed guest entries" ON public.guest_list_entries
  USING (guest_list_id IN (SELECT public.my_manageable_guest_list_ids()));

-- Inchangées : les six autres policies de lecture testent déjà la PART par une
-- sous-requête sur guest_lists (une évaluation par part, pas par inscription).

RESET lock_timeout;
