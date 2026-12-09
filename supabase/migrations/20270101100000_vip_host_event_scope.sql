-- App du serveur VIP : elle sert une SOIRÉE, pas un club (S1, 08/12/2026).
-- Journal : docs/audit/2026-12-08-app-hote-vip/S1.md. Analyse : 00-ANALYSE.md (C1 à C3).
--
-- Jusqu'ici, tout l'outil du serveur VIP lisait `profiles.venue_id` : un organisateur ne pouvait pas avoir de serveur VIP,
-- et une soirée sans club (le seul vendeur réel de tables, Amoris chez un club sans compte Yuno) n'avait ni lecture des
-- réservations, ni commande, ni conso, ni moment, ni notification d'arrivée.
--
-- 1. Porte unique `is_event_vip_host(user, soirée)` : « cette personne sert les tables VIP de cette soirée ».
--    a) le club de la soirée ou le club partenaire : son serveur VIP (`vip_host` rattaché par profiles.venue_id), son
--       propriétaire, son manager « tables » — exactement les droits d'avant ;
--    b) le serveur VIP d'un organisateur (`org_staff.role = 'vip_host'`, invitation acceptée) : l'organisateur qui mène,
--       le titulaire des tables, l'organisateur partenaire quand il tient les opérations de la collab ;
--    Modèle : `is_event_door_staff` pour la porte. Les gérants (organisateur, équipe, co-hôte) gardent LEURS droits
--    d'avant : la porte ne leur ouvre rien de plus (revue S1 bis, B1).
--    Écriture directe : `is_event_org_vip_host(soirée)` = le serveur VIP de l'organisateur SEUL (lit auth.uid()), les
--    clubs et gérants gardent leurs policies d'avant. Colonnes bornées par trigger sur les réservations
--    (enforce_vip_host_reservation_columns) ET sur les commandes (guard_vip_table_order_service_write).
-- 2. `org_staff.role` accepte `vip_host` (l'edge `invite-staff` l'ouvre en portée organisateur).
-- 3. Conso, moment, notification d'une soirée sans club : `venue_id` facultatif, avec la soirée obligatoire.
-- 4. Policies ADDITIVES (aucune policy existante n'est retirée : un serveur de club garde son comportement) :
--    table_reservations (lecture + écriture de service, colonnes bornées par enforce_vip_host_reservation_columns),
--    vip_table_orders, vip_table_order_items, vip_consumptions, vip_service_moments, staff_notifications, toutes
--    réservées au serveur VIP d'organisateur (`is_event_org_vip_host`).
-- 5. RPC du service patchées sur leur définition VIVANTE (remplacement ciblé, échec si le texte attendu manque) :
--    vip_create_table_order, vip_serve_items, vip_serve_table_order, _can_manage_table_reservation (donc
--    vip_set_table_placement), create_manual_table_reservation, enforce_vip_host_reservation_columns.
-- 6. `notify_vip_host_on_arrival` et `private.notify_vip_order_request` préviennent aussi le serveur VIP de
--    l'organisateur : une ligne `staff_notifications` portée par la SOIRÉE (venue_id NULL), lue par lui seul (le
--    serveur du club garde SA ligne, une seule par personne). Push : send-push-notification lit `vip_event_host_user_ids`.
-- 8. `org_staff.vip_host` ne pose PAS de rôle global `vip_host` (edge accept-staff-invitation) : un poste chez un
--    organisateur n'ouvre jamais le club inscrit sur le profil de la personne (revue S1 bis, I1).
-- 7. Lectures de l'app : `get_my_vip_events()` (soirées que la personne sert, en cours ou à venir).

-- ─── 1. Porte ────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public._is_event_org_vip_staff(_user_id uuid, _event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  -- Serveur VIP d'un organisateur de la soirée (org_staff accepté). Sans contrôle d'appelant : helper interne.
  SELECT COALESCE((
    SELECT EXISTS (
      SELECT 1 FROM public.org_staff os
       WHERE os.user_id = _user_id
         AND os.role = 'vip_host'
         AND os.invitation_status = 'accepted'
         AND (
           os.organizer_user_id = e.organizer_user_id
           OR os.organizer_user_id = e.tables_owner_user_id
           OR (os.organizer_user_id = e.partner_organizer_id
               AND public.collab_domain_holder(e.collab_responsibilities, e.event_mode, 'operations') IN ('organizer', 'both'))
         )
    )
    FROM public.events e
   WHERE e.id = _event_id AND _user_id IS NOT NULL
  ), false)
$function$;

REVOKE ALL ON FUNCTION public._is_event_org_vip_staff(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._is_event_org_vip_staff(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.is_event_vip_host(_user_id uuid, _event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT _user_id IS NOT NULL
       -- Depuis l'API, on ne renseigne que sur soi (comme coorg_party_level) ; policies et RPC passent auth.uid().
       AND (_user_id = auth.uid() OR session_user IS DISTINCT FROM 'authenticator' OR auth.role() = 'service_role')
       AND (
         -- a) Club de la soirée / club partenaire : droits d'avant (serveur VIP rattaché, propriétaire, manager « tables »).
         EXISTS (
           SELECT 1 FROM unnest(ARRAY[e.venue_id, e.partner_venue_id]) AS v(id)
            WHERE v.id IS NOT NULL
              AND (
                (public.has_role(_user_id, 'vip_host') AND public.get_user_venue_id(_user_id) = v.id)
                OR public.is_venue_owner(_user_id, v.id)
                OR public.manager_has_permission(_user_id, v.id, 'tables')
              )
         )
         -- b) Serveur VIP de l'organisateur.
         OR public._is_event_org_vip_staff(_user_id, e.id)
       )
      FROM public.events e
     WHERE e.id = _event_id
  ), false)
$function$;

REVOKE ALL ON FUNCTION public.is_event_vip_host(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_event_vip_host(uuid, uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.is_event_vip_host(uuid, uuid) IS
  'Porte de l''app du serveur VIP : cette personne sert les tables VIP de cette soirée (club de la soirée, '
  'serveur VIP de l''organisateur). Lecture de la liste des soirées ; l''écriture directe passe par '
  'is_event_org_vip_host. Modèle : is_event_door_staff. S1 du 08/12/2026.';

-- Écriture / lecture directe du serveur VIP d'organisateur : ne renseigne que sur l'appelant (auth.uid()).
CREATE OR REPLACE FUNCTION public.is_event_org_vip_host(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND p_event_id IS NOT NULL
     AND public._is_event_org_vip_staff(auth.uid(), p_event_id)
$function$;

REVOKE ALL ON FUNCTION public.is_event_org_vip_host(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_event_org_vip_host(uuid) TO authenticated, service_role;

-- Destinataires d'une notification portée par la soirée (venue_id NULL) : les serveurs VIP de l'organisateur.
CREATE OR REPLACE FUNCTION public.vip_event_host_user_ids(p_event_id uuid)
RETURNS TABLE (user_id uuid)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT DISTINCT os.user_id
    FROM public.events e
    JOIN public.org_staff os
      ON os.role = 'vip_host'
     AND os.invitation_status = 'accepted'
     AND os.user_id IS NOT NULL
     AND (
       os.organizer_user_id = e.organizer_user_id
       OR os.organizer_user_id = e.tables_owner_user_id
       OR (os.organizer_user_id = e.partner_organizer_id
           AND public.collab_domain_holder(e.collab_responsibilities, e.event_mode, 'operations') IN ('organizer', 'both'))
     )
   WHERE e.id = p_event_id
$function$;

REVOKE ALL ON FUNCTION public.vip_event_host_user_ids(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vip_event_host_user_ids(uuid) TO service_role;

-- ─── 2. Staff d'organisateur : poste serveur VIP ─────────────────────────────

ALTER TABLE public.org_staff DROP CONSTRAINT IF EXISTS org_staff_role_check;
ALTER TABLE public.org_staff ADD CONSTRAINT org_staff_role_check
  CHECK (role = ANY (ARRAY['barman'::text, 'bouncer'::text, 'cloakroom'::text, 'vip_host'::text]));

-- ─── 3. Club facultatif, soirée obligatoire ──────────────────────────────────

ALTER TABLE public.vip_consumptions ALTER COLUMN venue_id DROP NOT NULL;
ALTER TABLE public.vip_consumptions DROP CONSTRAINT IF EXISTS vip_consumptions_scope_chk;
ALTER TABLE public.vip_consumptions ADD CONSTRAINT vip_consumptions_scope_chk
  CHECK (venue_id IS NOT NULL OR event_id IS NOT NULL) NOT VALID;

ALTER TABLE public.vip_service_moments ALTER COLUMN venue_id DROP NOT NULL;
ALTER TABLE public.vip_service_moments DROP CONSTRAINT IF EXISTS vip_service_moments_scope_chk;
ALTER TABLE public.vip_service_moments ADD CONSTRAINT vip_service_moments_scope_chk
  CHECK (venue_id IS NOT NULL OR event_id IS NOT NULL) NOT VALID;

ALTER TABLE public.staff_notifications ALTER COLUMN venue_id DROP NOT NULL;
ALTER TABLE public.staff_notifications DROP CONSTRAINT IF EXISTS staff_notifications_scope_chk;
ALTER TABLE public.staff_notifications ADD CONSTRAINT staff_notifications_scope_chk
  CHECK (venue_id IS NOT NULL OR event_id IS NOT NULL) NOT VALID;

CREATE INDEX IF NOT EXISTS idx_staff_notifications_event_scoped
  ON public.staff_notifications (event_id, created_at DESC) WHERE venue_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_vip_service_moments_event ON public.vip_service_moments (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vip_consumptions_event ON public.vip_consumptions (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_org_staff_vip_host ON public.org_staff (user_id) WHERE role = 'vip_host';

-- ─── 4. Policies additives ───────────────────────────────────────────────────

DROP POLICY IF EXISTS "Event VIP hosts view event reservations" ON public.table_reservations;
CREATE POLICY "Event VIP hosts view event reservations" ON public.table_reservations
  FOR SELECT TO authenticated
  USING (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id));

-- Écriture de service : les colonnes restent bornées par enforce_vip_host_reservation_columns.
DROP POLICY IF EXISTS "Event VIP hosts update event reservations" ON public.table_reservations;
CREATE POLICY "Event VIP hosts update event reservations" ON public.table_reservations
  FOR UPDATE TO authenticated
  USING (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id))
  WITH CHECK (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id));

DROP POLICY IF EXISTS "Event VIP hosts view event orders" ON public.vip_table_orders;
CREATE POLICY "Event VIP hosts view event orders" ON public.vip_table_orders
  FOR SELECT TO authenticated
  USING (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id));

DROP POLICY IF EXISTS "Event VIP hosts update event orders" ON public.vip_table_orders;
CREATE POLICY "Event VIP hosts update event orders" ON public.vip_table_orders
  FOR UPDATE TO authenticated
  USING (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id))
  WITH CHECK (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id));

DROP POLICY IF EXISTS "Order items visible to event VIP hosts" ON public.vip_table_order_items;
CREATE POLICY "Order items visible to event VIP hosts" ON public.vip_table_order_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.vip_table_orders o
     WHERE o.id = vip_table_order_items.order_id
       AND o.event_id IS NOT NULL
       AND public.is_event_org_vip_host(o.event_id)
  ));

DROP POLICY IF EXISTS "Event VIP hosts view event consumptions" ON public.vip_consumptions;
CREATE POLICY "Event VIP hosts view event consumptions" ON public.vip_consumptions
  FOR SELECT TO authenticated
  USING (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id));

-- Annuler sa propre conso dans les 15 minutes (miroir de la policy club « VIP hosts can delete their own recent consumptions »).
DROP POLICY IF EXISTS "Event VIP hosts delete own recent consumptions" ON public.vip_consumptions;
CREATE POLICY "Event VIP hosts delete own recent consumptions" ON public.vip_consumptions
  FOR DELETE TO authenticated
  USING (
    event_id IS NOT NULL
    AND served_by = auth.uid()
    AND served_at > now() - interval '15 minutes'
    AND public.is_event_org_vip_host(event_id)
  );

DROP POLICY IF EXISTS "Event VIP hosts manage event moments" ON public.vip_service_moments;
CREATE POLICY "Event VIP hosts manage event moments" ON public.vip_service_moments
  FOR ALL TO authenticated
  USING (event_id IS NOT NULL AND public.is_event_org_vip_host(event_id))
  WITH CHECK (
    event_id IS NOT NULL
    AND public.is_event_org_vip_host(event_id)
    -- Un moment ne se range jamais chez un club qui n'est pas celui de la soirée.
    AND (venue_id IS NULL OR EXISTS (
      SELECT 1 FROM public.events e
       WHERE e.id = vip_service_moments.event_id
         AND vip_service_moments.venue_id IN (e.venue_id, e.partner_venue_id)
    ))
  );

-- Notifications portées par la soirée (venue_id NULL) : lues par ceux qui servent les tables de cette soirée.
DROP POLICY IF EXISTS "Event VIP hosts read event notifications" ON public.staff_notifications;
CREATE POLICY "Event VIP hosts read event notifications" ON public.staff_notifications
  FOR SELECT TO authenticated
  USING (venue_id IS NULL AND event_id IS NOT NULL AND target_role = 'vip_host'
         AND public.is_event_org_vip_host(event_id));

DROP POLICY IF EXISTS "Event VIP hosts mark event notifications" ON public.staff_notifications;
CREATE POLICY "Event VIP hosts mark event notifications" ON public.staff_notifications
  FOR UPDATE TO authenticated
  USING (venue_id IS NULL AND event_id IS NOT NULL AND target_role = 'vip_host'
         AND public.is_event_org_vip_host(event_id))
  WITH CHECK (venue_id IS NULL AND event_id IS NOT NULL AND target_role = 'vip_host'
              AND public.is_event_org_vip_host(event_id));

-- ─── 5. RPC du service : remplacement ciblé sur la définition vivante ────────

CREATE OR REPLACE FUNCTION pg_temp.yuno_patch(p_fn regprocedure, p_pairs text[])
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_def text := pg_get_functiondef(p_fn);
  i int;
BEGIN
  FOR i IN 1 .. array_length(p_pairs, 1) BY 2 LOOP
    IF position(p_pairs[i] IN v_def) = 0 THEN
      RAISE EXCEPTION 'S1 patch: texte attendu absent dans % : %', p_fn, left(p_pairs[i], 120);
    END IF;
    v_def := replace(v_def, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v_def;
END $$;

-- vip_create_table_order : club de la zone, sinon club de la soirée, sinon la soirée seule ; serveur VIP de la soirée ;
-- carte du club OU de la soirée (prix toujours lus en base).
SELECT pg_temp.yuno_patch('public.vip_create_table_order(uuid, jsonb, text, uuid)'::regprocedure, ARRAY[
$a$  SELECT tr.id, tr.user_id, tr.status, tr.vip_status, tz.venue_id
    INTO v_res
    FROM public.table_reservations tr
    JOIN public.table_zones tz ON tz.id = tr.zone_id
   WHERE tr.id = p_reservation_id;
  IF NOT FOUND OR v_res.venue_id IS NULL THEN$a$,
$b$  SELECT tr.id, tr.user_id, tr.status, tr.vip_status, tr.event_id,
         COALESCE(tz.venue_id, e.venue_id, e.partner_venue_id) AS venue_id
    INTO v_res
    FROM public.table_reservations tr
    JOIN public.table_zones tz ON tz.id = tr.zone_id
    LEFT JOIN public.events e ON e.id = tr.event_id
   WHERE tr.id = p_reservation_id;
  IF NOT FOUND OR (v_res.venue_id IS NULL AND v_res.event_id IS NULL) THEN$b$,
$a$  v_staff := public.can_run_vip_service(v_uid, v_res.venue_id, false);$a$,
$b$  v_staff := public.can_run_vip_service(v_uid, v_res.venue_id, false)
             OR COALESCE(public._is_event_org_vip_staff(v_uid, v_res.event_id), false);$b$,
$a$     WHERE id = NULLIF(v_item->>'menu_item_id', '')::uuid
       AND venue_id = v_res.venue_id
       AND is_active;$a$,
$b$     WHERE id = NULLIF(v_item->>'menu_item_id', '')::uuid
       AND ((venue_id IS NOT NULL AND venue_id = v_res.venue_id)
            OR (event_id IS NOT NULL AND event_id = v_res.event_id))
       AND is_active;$b$
]);

-- vip_serve_items : même résolution ; boutons rapides inchangés (club seulement).
SELECT pg_temp.yuno_patch('public.vip_serve_items(uuid, jsonb, text, uuid)'::regprocedure, ARRAY[
$a$  SELECT tr.id, tr.event_id, tr.status, tz.venue_id
    INTO v_res
    FROM public.table_reservations tr
    JOIN public.table_zones tz ON tz.id = tr.zone_id
   WHERE tr.id = p_reservation_id;
  IF NOT FOUND OR v_res.venue_id IS NULL THEN$a$,
$b$  SELECT tr.id, tr.event_id, tr.status, COALESCE(tz.venue_id, e.venue_id, e.partner_venue_id) AS venue_id
    INTO v_res
    FROM public.table_reservations tr
    JOIN public.table_zones tz ON tz.id = tr.zone_id
    LEFT JOIN public.events e ON e.id = tr.event_id
   WHERE tr.id = p_reservation_id;
  IF NOT FOUND OR (v_res.venue_id IS NULL AND v_res.event_id IS NULL) THEN$b$,
$a$  IF NOT public.can_run_vip_service(v_uid, v_res.venue_id, false) THEN$a$,
$b$  IF NOT (public.can_run_vip_service(v_uid, v_res.venue_id, false)
          OR COALESCE(public._is_event_org_vip_staff(v_uid, v_res.event_id), false)) THEN$b$,
$a$       WHERE id = (v_item->>'menu_item_id')::uuid AND venue_id = v_res.venue_id AND is_active;$a$,
$b$       WHERE id = (v_item->>'menu_item_id')::uuid AND is_active
         AND ((venue_id IS NOT NULL AND venue_id = v_res.venue_id)
              OR (event_id IS NOT NULL AND event_id = v_res.event_id));$b$,
$a$     WHERE id = NULLIF(v_item->>'menu_item_id', '')::uuid AND venue_id = v_res.venue_id AND is_active;$a$,
$b$     WHERE id = NULLIF(v_item->>'menu_item_id', '')::uuid AND is_active
       AND ((venue_id IS NOT NULL AND venue_id = v_res.venue_id)
            OR (event_id IS NOT NULL AND event_id = v_res.event_id));$b$
]);

-- vip_serve_table_order : le serveur VIP de la soirée de la commande.
SELECT pg_temp.yuno_patch('public.vip_serve_table_order(uuid)'::regprocedure, ARRAY[
$a$  IF NOT public.can_run_vip_service(v_uid, v_order.venue_id, true) THEN$a$,
$b$  IF NOT (public.can_run_vip_service(v_uid, v_order.venue_id, true)
          OR COALESCE(public._is_event_org_vip_staff(v_uid, v_order.event_id), false)) THEN$b$
]);

-- _can_manage_table_reservation (porte de vip_set_table_placement) : serveur VIP de la soirée quand l'appel l'autorise.
SELECT pg_temp.yuno_patch('public._can_manage_table_reservation(uuid, uuid, uuid, boolean)'::regprocedure, ARRAY[
$a$  SELECT venue_id INTO v_zone_venue FROM public.table_zones WHERE id = p_zone_id;$a$,
$b$  IF p_allow_vip_host AND public._is_event_org_vip_staff(p_uid, p_event_id) THEN
    RETURN true;
  END IF;

  SELECT venue_id INTO v_zone_venue FROM public.table_zones WHERE id = p_zone_id;$b$
]);

-- create_manual_table_reservation (walk-in) : le serveur VIP de la soirée, zone du club ou de la soirée.
SELECT pg_temp.yuno_patch(
  'public.create_manual_table_reservation(uuid, uuid, text, text, text, integer, numeric, numeric, uuid, text, boolean, boolean, uuid)'::regprocedure,
  ARRAY[
$a$      OR COALESCE(public.get_user_venue_id(v_uid) = v_venue AND public.has_role(v_uid, 'vip_host'), false)
    ) THEN$a$,
$b$      OR COALESCE(public.get_user_venue_id(v_uid) = v_venue AND public.has_role(v_uid, 'vip_host'), false)
      OR public._is_event_org_vip_staff(v_uid, p_event_id)
    ) THEN$b$,
$a$      OR public.is_event_partner_organizer(v_uid, p_event_id)
    ) THEN$a$,
$b$      OR public.is_event_partner_organizer(v_uid, p_event_id)
      OR public._is_event_org_vip_staff(v_uid, p_event_id)
    ) THEN$b$
]);

-- enforce_vip_host_reservation_columns : un serveur VIP d'organisateur est borné aux colonnes de service comme celui
-- d'un club (même s'il n'a pas le rôle global) ; l'organisateur et son équipe éditeur+ gardent l'écriture complète,
-- comme le propriétaire du club.
SELECT pg_temp.yuno_patch('public.enforce_vip_host_reservation_columns()'::regprocedure, ARRAY[
$a$  IF NOT public.has_role(auth.uid(), 'vip_host') THEN
    RETURN NEW;
  END IF;$a$,
$b$  IF NOT (public.has_role(auth.uid(), 'vip_host')
          OR (NEW.event_id IS NOT NULL AND public._is_event_org_vip_staff(auth.uid(), NEW.event_id))) THEN
    RETURN NEW;
  END IF;$b$,
$a$  IF public.is_super_admin() THEN
    RETURN NEW;
  END IF;$a$,
$b$  IF public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.event_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.events e
        WHERE e.id = NEW.event_id
          AND public.can_manage_organizer_rooms(auth.uid(), e.organizer_user_id)) THEN
    RETURN NEW;
  END IF;$b$
]);

-- ─── 6. Arrivée VIP ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.notify_vip_host_on_arrival()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_venue text;
  v_zone  text;
  v_pack  text;
  v_meta  jsonb;
  v_msg   text;
BEGIN
  SELECT z.venue_id, z.name INTO v_venue, v_zone FROM public.table_zones z WHERE z.id = NEW.zone_id;
  IF v_venue IS NULL THEN
    SELECT COALESCE(e.venue_id, e.partner_venue_id) INTO v_venue FROM public.events e WHERE e.id = NEW.event_id;
  END IF;
  IF v_venue IS NULL AND NEW.event_id IS NULL THEN
    RETURN NEW; -- ni club ni soirée : personne à prévenir
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.staff_notifications
     WHERE reference_type = 'table_reservation' AND reference_id = NEW.id
       AND notification_type = 'vip_entry'
       AND created_at > now() - interval '6 hours'
  ) THEN
    RETURN NEW;
  END IF;
  SELECT p.name INTO v_pack FROM public.table_packs p WHERE p.id = NEW.pack_id;

  v_msg := COALESCE(NEW.full_name, 'VIP') || ' (' || COALESCE(NEW.guest_count, 1) || ' pers.) est arrivé'
           || COALESCE(' - ' || v_zone, '');
  v_meta := jsonb_build_object(
    'guest_name', NEW.full_name,
    'guest_count', COALESCE(NEW.guest_count, 1),
    'zone_name', v_zone,
    'pack_name', v_pack,
    'deposit', COALESCE(NEW.deposit, 0),
    'scanned_by', NEW.entry_scanned_by
  );

  -- Le club de la soirée : inchangé.
  IF v_venue IS NOT NULL THEN
    INSERT INTO public.staff_notifications (
      venue_id, event_id, target_role, notification_type, title, message,
      reference_type, reference_id, priority, metadata
    ) VALUES (
      v_venue, NEW.event_id, 'vip_host', 'vip_entry', 'Arrivée VIP', v_msg,
      'table_reservation', NEW.id, 'high', v_meta
    );
  END IF;

  -- La soirée elle-même (venue_id NULL) : soirée sans club, ou organisateur qui a ses propres serveurs VIP.
  IF NEW.event_id IS NOT NULL
     AND (v_venue IS NULL OR EXISTS (SELECT 1 FROM public.vip_event_host_user_ids(NEW.event_id))) THEN
    INSERT INTO public.staff_notifications (
      venue_id, event_id, target_role, notification_type, title, message,
      reference_type, reference_id, priority, metadata
    ) VALUES (
      NULL, NEW.event_id, 'vip_host', 'vip_entry', 'Arrivée VIP', v_msg,
      'table_reservation', NEW.id, 'high', v_meta
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- une notification ne fait jamais échouer une entrée
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_vip_host_on_arrival() FROM PUBLIC, anon, authenticated;

-- ─── 7. Soirées que la personne sert ─────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_my_vip_events()
RETURNS TABLE (
  event_id uuid, title text, start_at timestamptz, end_at timestamptz,
  venue_id text, organizer_user_id uuid, host_name text
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  -- En cours ou à venir (pas encore finies), actives, la plus proche d'abord : la même liste que l'app lisait pour un
  -- club (soirées du club ou dont il est partenaire), plus celles des organisateurs dont la personne est serveur VIP.
  WITH me AS (
    SELECT auth.uid() AS uid, public.get_user_venue_id(auth.uid()) AS venue
  ), cand AS (
    SELECT e.id
      FROM public.events e, me
     WHERE me.venue IS NOT NULL AND (e.venue_id = me.venue OR e.partner_venue_id = me.venue)
    UNION
    SELECT e.id
      FROM me
      JOIN public.org_staff os ON os.user_id = me.uid AND os.role = 'vip_host' AND os.invitation_status = 'accepted'
      JOIN public.events e ON os.organizer_user_id IN (e.organizer_user_id, e.partner_organizer_id, e.tables_owner_user_id)
  )
  SELECT e.id, e.title, e.start_at, e.end_at,
         COALESCE(e.venue_id, e.partner_venue_id),
         e.organizer_user_id,
         COALESCE(v.name, op.display_name)
    FROM cand c
    JOIN public.events e ON e.id = c.id
    LEFT JOIN public.venues v ON v.id = COALESCE(e.venue_id, e.partner_venue_id)
    LEFT JOIN public.organizer_profiles op ON op.user_id = e.organizer_user_id
   WHERE e.is_active
     AND COALESCE(e.end_at, e.start_at + interval '8 hours') >= now()
     AND public.is_event_vip_host((SELECT uid FROM me), e.id)
   ORDER BY e.start_at
   LIMIT 30
$function$;

REVOKE ALL ON FUNCTION public.get_my_vip_events() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_vip_events() TO authenticated;

-- ─── 9. Commandes : un serveur VIP n'écrit que « confirmée » ou « annulée » (revue S1 bis, B1) ─────────────────
-- Les seuls gestes directs de l'app (useVipNight : confirmOrder, cancelOrder). « Servie », le grand livre et les
-- montants passent par les RPC SECURITY DEFINER (current_user = propriétaire : ce garde ne s'applique pas). Les gérants
-- (propriétaire du club, gestion des tables de la soirée, super admin) et le reste du staff (bar) gardent leurs droits.
CREATE OR REPLACE FUNCTION public.guard_vip_table_order_service_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;
  IF NOT (public.has_role(auth.uid(), 'vip_host') OR public.is_event_org_vip_host(NEW.event_id)) THEN
    RETURN NEW;
  END IF;
  IF public.is_super_admin()
     OR (NEW.venue_id IS NOT NULL AND public.is_venue_owner(auth.uid(), NEW.venue_id))
     OR (NEW.event_id IS NOT NULL AND public.can_manage_event_vip_tables(auth.uid(), NEW.event_id)) THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'confirmed_at', 'confirmed_by'])
       IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'confirmed_at', 'confirmed_by'])
     OR NOT (
       NEW.status IS NOT DISTINCT FROM OLD.status
       OR (NEW.status = 'confirmed' AND OLD.status IN ('preorder', 'pending'))
       OR (NEW.status = 'cancelled' AND OLD.status IN ('preorder', 'pending', 'confirmed', 'preparing'))
     ) THEN
    RAISE EXCEPTION 'A VIP host may only confirm or cancel an order; serving goes through vip_serve_table_order.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_vip_table_order_service_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_vip_table_order_service_write ON public.vip_table_orders;
CREATE TRIGGER trg_guard_vip_table_order_service_write
  BEFORE UPDATE ON public.vip_table_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_vip_table_order_service_write();

-- ─── 10. Demande de commande d'un client : aussi au serveur VIP de l'organisateur (revue S1 bis, I3) ───────────
CREATE OR REPLACE FUNCTION private.notify_vip_order_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  r record;
  v_msg text;
  v_meta jsonb;
BEGIN
  SELECT tr.full_name, tr.guest_count, tr.event_id, z.name AS zone_name
    INTO r
    FROM public.table_reservations tr
    LEFT JOIN public.table_zones z ON z.id = tr.zone_id
   WHERE tr.id = NEW.table_reservation_id;

  v_msg := COALESCE(r.full_name, 'Table VIP') || ' vient de passer une commande' || COALESCE(' — ' || r.zone_name, '');
  v_meta := jsonb_build_object(
    'guest_name', r.full_name,
    'zone_name', r.zone_name,
    'total_amount', COALESCE(NEW.total_amount, 0)
  );

  -- Le club de la commande (inchangé), ou la soirée quand elle n'a pas de club.
  INSERT INTO public.staff_notifications (
    venue_id, event_id, target_role, notification_type, title, message,
    reference_type, reference_id, priority, metadata
  ) VALUES (
    NEW.venue_id, r.event_id, 'vip_host', 'vip_order_request', 'Demande de commande', v_msg,
    'vip_table_order', NEW.id, 'high', v_meta
  );

  -- Soirée d'organisateur CHEZ un club : ses serveurs VIP lisent une ligne portée par la soirée (une seule chacun).
  IF NEW.venue_id IS NOT NULL AND r.event_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.vip_event_host_user_ids(r.event_id)) THEN
    INSERT INTO public.staff_notifications (
      venue_id, event_id, target_role, notification_type, title, message,
      reference_type, reference_id, priority, metadata
    ) VALUES (
      NULL, r.event_id, 'vip_host', 'vip_order_request', 'Demande de commande', v_msg,
      'vip_table_order', NEW.id, 'high', v_meta
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.notify_vip_order_request() FROM PUBLIC, anon, authenticated;

-- ─── 11. Notification portée par la soirée : le serveur ne change que « lue » (revue S1 bis, M7) ───────────────
CREATE OR REPLACE FUNCTION public.guard_event_staff_notification_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user = 'authenticated' AND OLD.venue_id IS NULL
     AND (to_jsonb(NEW) - ARRAY['read_at', 'read_by']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['read_at', 'read_by']) THEN
    RAISE EXCEPTION 'Only read_at / read_by can change on an event notification.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_event_staff_notification_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_event_staff_notification_write ON public.staff_notifications;
CREATE TRIGGER trg_guard_event_staff_notification_write
  BEFORE UPDATE ON public.staff_notifications
  FOR EACH ROW WHEN (OLD.venue_id IS NULL)
  EXECUTE FUNCTION public.guard_event_staff_notification_write();

-- ─── 12. Notifications d'un club : il faut un rôle de club, et celui de la ligne (recontrôle S1 bis, R1) ──────────
-- La porte ne vérifiait aucun rôle : avoir le club dans profiles.venue_id suffisait (un ancien poste, un compte client).
-- Un serveur VIP d'ORGANISATEUR avec un ancien club au profil entre désormais dans l'app VIP : il aurait lu en direct
-- les « Arrivée VIP » et « Demande de commande » de ce club. Règle : propriétaire du club, OU profil rattaché au club ET
--   - ligne d'un poste (vip_host, barman, bouncer, cloakroom) : ce poste, ou manager / owner / manager_permissions ;
--   - autre ligne (all_staff, owner…) : un rôle de staff de club (is_venue_staff) ou manager_permissions ;
-- la condition d'avant sur les lignes « owner » reste. Au 08/12, aucun profil rattaché à un club n'est sans rôle de
-- club : aucune lecture légitime n'est retirée (le smoke compare chaque poste à la règle d'avant).
SELECT pg_temp.yuno_patch('public.can_read_staff_notification(text, text)'::regprocedure, ARRAY[
$a$      _venue_id = public.get_user_venue_id(auth.uid())
      AND ($a$,
$b$      _venue_id = public.get_user_venue_id(auth.uid())
      AND (
        CASE
          WHEN coalesce(_target_role, '') IN ('vip_host', 'barman', 'bouncer', 'cloakroom') THEN
            public.has_role(auth.uid(), _target_role::public.app_role)
            OR public.has_role(auth.uid(), 'manager'::public.app_role)
            OR public.has_role(auth.uid(), 'owner'::public.app_role)
            OR EXISTS (SELECT 1 FROM public.manager_permissions mp0
                        WHERE mp0.user_id = auth.uid() AND mp0.venue_id = _venue_id)
          ELSE
            EXISTS (SELECT 1 FROM public.user_roles ur0
                     WHERE ur0.user_id = auth.uid()
                       AND ur0.role IN ('vip_host', 'barman', 'bouncer', 'cloakroom', 'manager', 'owner', 'dj'))
            OR EXISTS (SELECT 1 FROM public.manager_permissions mp0
                        WHERE mp0.user_id = auth.uid() AND mp0.venue_id = _venue_id)
        END
      )
      AND ($b$
]);

-- L'API doit voir get_my_vip_events / is_event_org_vip_host tout de suite (sinon 404 le temps du rechargement).
NOTIFY pgrst, 'reload schema';
