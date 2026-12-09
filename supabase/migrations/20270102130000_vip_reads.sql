-- Refonte Tables VIP, socle (4/4) : lectures agrégées des pages VIP.
-- Contrat : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md. À jouer après 20270102120000.
--
-- vip_overview (Vue d'ensemble, club OU organisateur), vip_tonight (Réservations / Ce soir / app du serveur : une soirée),
-- vip_menu_admin (Carte des bouteilles). Lecture seule, aucune table temporaire (aperçu démo compatible).
-- Argent (« Payé en ligne », « À régler au club », acomptes) rendu seulement à qui voit l'argent (_vip_sees_money) ;
-- sinon NULL. Payé en ligne = acomptes encaissés en ligne moins remboursés ; à régler au club = prix − acompte des
-- réservations actives (même règle que la fiche de la table et la facture d'acompte, D5).

CREATE OR REPLACE FUNCTION public._vip_sees_money(p_uid uuid, p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL AND (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.events e
       WHERE e.id = p_event_id AND (
            e.organizer_user_id = p_uid OR e.tables_owner_user_id = p_uid OR e.partner_organizer_id = p_uid
         OR public.org_member_has_permission(p_uid, e.organizer_user_id, 'view_finance')
         OR public.org_member_has_permission(p_uid, e.tables_owner_user_id, 'view_finance')
         OR EXISTS (SELECT 1 FROM public.venues v
                     WHERE v.id IN (e.venue_id, e.partner_venue_id)
                       AND (v.owner_id = p_uid
                            OR public.manager_has_permission(p_uid, v.id, 'finance')
                            OR public.manager_has_permission(p_uid, v.id, 'analytics'))))));
$$;
REVOKE ALL ON FUNCTION public._vip_sees_money(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_sees_money(uuid, uuid) TO service_role;

-- Chiffres d'une soirée (un objet). p_money = rendre les montants.
CREATE OR REPLACE FUNCTION public._vip_event_figures(p_event_id uuid, p_money boolean)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH l AS (SELECT public._vip_event_layout(p_event_id) AS layout),
  tb AS (
    SELECT t->>'id' AS id, t->>'zoneId' AS zone_id, COALESCE((t->>'blocked')::boolean, false) AS plan_blocked
      FROM l, jsonb_array_elements(COALESCE(l.layout->'tables', '[]'::jsonb)) t),
  blk AS (
    SELECT id FROM tb WHERE plan_blocked
    UNION SELECT table_id FROM public.vip_table_blocks WHERE event_id = p_event_id),
  rs AS (
    SELECT r.* FROM public.table_reservations r
     WHERE r.event_id = p_event_id AND r.status IN ('paid', 'confirmed')
       AND COALESCE(r.vip_status, 'waiting') NOT IN ('no_show', 'denied'))
  SELECT jsonb_build_object(
    'tables_total', (SELECT count(*) FROM tb),
    'tables_blocked', (SELECT count(*) FROM blk),
    'tables_taken', (SELECT count(DISTINCT assigned_table_id) FROM rs WHERE assigned_table_id IS NOT NULL)
                    + (SELECT count(*) FROM rs WHERE assigned_table_id IS NULL),
    'reservations', (SELECT count(*) FROM rs),
    'to_place', (SELECT count(*) FROM rs WHERE assigned_table_id IS NULL AND COALESCE(vip_status, 'waiting') = 'waiting'),
    'expected', (SELECT COALESCE(sum(COALESCE(guest_count, 1)), 0) FROM rs),
    'entered', (SELECT COALESCE(sum(CASE
                    WHEN EXISTS (SELECT 1 FROM public.table_reservation_guests g WHERE g.reservation_id = rs.id)
                      THEN (SELECT count(*) FROM public.table_reservation_guests g WHERE g.reservation_id = rs.id AND g.entry_scanned)
                    WHEN COALESCE(rs.entry_scanned, false) OR rs.vip_status IN ('active', 'finished') THEN COALESCE(rs.guest_count, 1)
                    ELSE 0 END), 0) FROM rs),
    'seated', (SELECT count(*) FROM rs WHERE vip_status = 'active'),
    'preorders', (SELECT count(*) FROM public.vip_table_orders o JOIN rs ON rs.id = o.table_reservation_id WHERE o.status = 'preorder'),
    'orders_to_review', (SELECT count(*) FROM public.vip_table_orders o JOIN rs ON rs.id = o.table_reservation_id WHERE o.status = 'pending'),
    'orders_to_deliver', (SELECT count(*) FROM public.vip_table_orders o JOIN rs ON rs.id = o.table_reservation_id
                           WHERE o.status IN ('confirmed', 'preparing')),
    'requests_open', (SELECT count(*) FROM public.vip_table_requests q WHERE q.event_id = p_event_id AND q.status IN ('open', 'ack')),
    'paid_online', CASE WHEN p_money THEN (SELECT COALESCE(sum(GREATEST(COALESCE(deposit, 0) - COALESCE(refund_amount, 0), 0)), 0)
                                             FROM rs WHERE payment_mode = 'online') END,
    'on_site_due', CASE WHEN p_money THEN (SELECT COALESCE(sum(GREATEST(COALESCE(total_price, 0) - COALESCE(deposit, 0), 0)), 0)
                                             FROM rs WHERE vip_status IS DISTINCT FROM 'finished') END,
    'by_category', COALESCE((
       SELECT jsonb_agg(jsonb_build_object('zone_id', z.id, 'name', z.name, 'color', z.color, 'position', z.position,
                 'tables', (SELECT count(*) FROM tb WHERE tb.zone_id = z.id::text),
                 'taken', (SELECT count(*) FROM rs WHERE rs.zone_id = z.id)) ORDER BY z.position, z.name)
         FROM public.table_zones z
        WHERE z.id::text IN (SELECT zone_id FROM tb) OR z.id IN (SELECT zone_id FROM rs)), '[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public._vip_event_figures(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_event_figures(uuid, boolean) TO service_role;

-- Vue d'ensemble : les soirées à venir (ou en cours) de la portée, la plus proche d'abord, avec leurs chiffres.
-- Club : p_venue_id (hôte ou partenaire) ; organisateur : p_organizer_user_id (qui mène, titulaire des tables, partenaire).
CREATE OR REPLACE FUNCTION public.vip_overview(p_venue_id text DEFAULT NULL, p_organizer_user_id uuid DEFAULT NULL, p_limit integer DEFAULT 8)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_out jsonb := '[]'::jsonb;
  e record;
  v_money boolean;
BEGIN
  IF (p_venue_id IS NULL) = (p_organizer_user_id IS NULL) THEN RAISE EXCEPTION 'vip_scope_required' USING ERRCODE = '22023'; END IF;
  IF NOT ((p_venue_id IS NOT NULL AND public._vip_can_manage(v_uid, p_venue_id, NULL))
          OR (p_organizer_user_id IS NOT NULL AND public._vip_can_manage_org(v_uid, p_organizer_user_id))) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  FOR e IN
    SELECT ev.id, ev.title, ev.start_at, ev.end_at, ev.tables_enabled, ev.tables_sold_out, ev.venue_id, ev.partner_venue_id,
           ev.image_url
      FROM public.events ev
     WHERE ev.is_active AND ev.cancelled_at IS NULL
       AND COALESCE(ev.end_at, ev.start_at + interval '8 hours') >= now()
       AND ((p_venue_id IS NOT NULL AND (ev.venue_id = p_venue_id OR ev.partner_venue_id = p_venue_id))
         OR (p_organizer_user_id IS NOT NULL AND (ev.organizer_user_id = p_organizer_user_id
              OR ev.tables_owner_user_id = p_organizer_user_id OR ev.partner_organizer_id = p_organizer_user_id)))
       AND ev.external_source IS NULL
     ORDER BY ev.start_at
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 8), 1), 30)
  LOOP
    v_money := public._vip_sees_money(v_uid, e.id);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'event_id', e.id, 'title', e.title, 'start_at', e.start_at, 'end_at', e.end_at,
      'image_url', e.image_url,
      'tables_enabled', COALESCE(e.tables_enabled, false), 'tables_sold_out', COALESCE(e.tables_sold_out, false),
      'live', e.start_at <= now() + interval '6 hours' AND COALESCE(e.end_at, e.start_at + interval '8 hours') >= now(),
      'hosts', (SELECT count(DISTINCT u) FROM (
                  SELECT user_id AS u FROM public.vip_event_host_user_ids(e.id)
                  UNION
                  SELECT p.id FROM public.profiles p JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role = 'vip_host'
                   WHERE p.venue_id IN (e.venue_id, e.partner_venue_id)) h),
      'money_visible', v_money,
      'figures', public._vip_event_figures(e.id, v_money)));
  END LOOP;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_overview(text, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_overview(text, uuid, integer) TO authenticated, service_role;

-- Une soirée en service : plan vivant, blocages, catégories, réservations, commandes, demandes, sessions (code visible au
-- personnel), fil récent, chiffres. Lisible par toute personne qui sert ou gère la soirée.
CREATE OR REPLACE FUNCTION public.vip_tonight(p_event_id uuid, p_activity_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_money boolean;
  v_club text;
  v_plan record;
BEGIN
  IF NOT public._can_manage_table_reservation(v_uid, p_event_id, NULL, true) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  v_money := public._vip_sees_money(v_uid, p_event_id);
  SELECT COALESCE(venue_id, partner_venue_id) INTO v_club FROM public.events WHERE id = p_event_id;
  SELECT fp.id, fp.event_id, fp.updated_at, fp.background_image_url, fp.layout INTO v_plan
    FROM public.venue_floor_plans fp
   WHERE fp.event_id = p_event_id OR (fp.event_id IS NULL AND fp.venue_id = v_club)
   ORDER BY (fp.event_id IS NOT NULL) DESC LIMIT 1;

  RETURN jsonb_build_object(
    'event', (SELECT jsonb_build_object('id', e.id, 'title', e.title, 'start_at', e.start_at, 'end_at', e.end_at,
                       'venue_id', v_club, 'organizer_user_id', e.organizer_user_id, 'timezone', e.timezone,
                       'tables_enabled', COALESCE(e.tables_enabled, false), 'tables_sold_out', COALESCE(e.tables_sold_out, false))
                FROM public.events e WHERE e.id = p_event_id),
    'money_visible', v_money,
    'plan', CASE WHEN v_plan.id IS NULL THEN NULL ELSE jsonb_build_object(
              'id', v_plan.id, 'scope', CASE WHEN v_plan.event_id IS NULL THEN 'venue' ELSE 'event' END,
              'updated_at', v_plan.updated_at, 'background_image_url', v_plan.background_image_url, 'layout', v_plan.layout) END,
    'blocks', COALESCE((SELECT jsonb_agg(jsonb_build_object('table_id', b.table_id, 'reason', b.reason, 'created_at', b.created_at))
                          FROM public.vip_table_blocks b WHERE b.event_id = p_event_id), '[]'::jsonb),
    'categories', COALESCE((SELECT jsonb_agg(jsonb_build_object('zone_id', z.id, 'name', z.name, 'color', z.color,
                              'position', z.position, 'default_pack_id', public._vip_zone_default_pack(z.id)) ORDER BY z.position, z.name)
                              FROM public.table_zones z
                             WHERE z.event_id = p_event_id OR (v_club IS NOT NULL AND z.venue_id = v_club AND z.event_id IS NULL)), '[]'::jsonb),
    'reservations', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'full_name', r.full_name,
        'short_name', public._vip_short_name(r.guest_first_name, r.guest_last_name, r.full_name),
        'phone', r.phone, 'guest_count', r.guest_count, 'zone_id', r.zone_id, 'pack_id', r.pack_id,
        'status', r.status, 'vip_status', COALESCE(r.vip_status, 'waiting'),
        'assigned_table_id', r.assigned_table_id, 'requested_table_id', r.requested_table_id,
        'placement_status', r.placement_status, 'placement_adjustment', r.placement_adjustment,
        'checked_in_at', r.checked_in_at, 'entry_scanned', COALESCE(r.entry_scanned, false), 'entry_scanned_at', r.entry_scanned_at,
        'finished_at', r.finished_at, 'created_at', r.created_at, 'remarks', r.remarks,
        'payment_mode', r.payment_mode, 'purchase_source', r.purchase_source,
        'attribution_channel', r.attribution_channel, 'attribution_label', r.attribution_label,
        'arrival_deadline', (SELECT p.arrival_deadline FROM public.table_packs p WHERE p.id = r.pack_id),
        'total_price', r.total_price, 'minimum_spend', r.minimum_spend,
        'deposit', CASE WHEN v_money THEN r.deposit END,
        'refund_amount', CASE WHEN v_money THEN r.refund_amount END,
        'consumed', (SELECT COALESCE(sum(c.total_price), 0) FROM public.vip_consumptions c WHERE c.table_reservation_id = r.id),
        'guests_total', (SELECT count(*) FROM public.table_reservation_guests g WHERE g.reservation_id = r.id),
        'guests_in', (SELECT count(*) FROM public.table_reservation_guests g WHERE g.reservation_id = r.id AND g.entry_scanned)
      ) ORDER BY r.created_at)
      FROM public.table_reservations r
     WHERE r.event_id = p_event_id
       AND (r.status IN ('paid', 'confirmed', 'refunded', 'cancelled')
            OR (r.status = 'pending' AND public._table_resa_holds(r.status, r.created_at)))), '[]'::jsonb),
    'orders', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', o.id, 'reservation_id', o.table_reservation_id, 'status', o.status, 'source', COALESCE(o.source, 'server'),
        'total_amount', o.total_amount, 'notes', o.notes, 'client_first_name', o.client_first_name,
        'created_at', o.created_at, 'confirmed_at', o.confirmed_at, 'served_at', o.served_at,
        'refused_at', o.refused_at, 'cancelled_at', o.cancelled_at,
        'items', (SELECT COALESCE(jsonb_agg(jsonb_build_object('menu_item_id', i.menu_item_id, 'name', m.name,
                                   'quantity', i.quantity, 'unit_price', i.unit_price, 'parent_order_item_id', i.parent_order_item_id)
                                   ORDER BY i.created_at), '[]'::jsonb)
                    FROM public.vip_table_order_items i LEFT JOIN public.vip_menu_items m ON m.id = i.menu_item_id
                   WHERE i.order_id = o.id)) ORDER BY o.created_at)
      FROM public.vip_table_orders o JOIN public.table_reservations r ON r.id = o.table_reservation_id
     WHERE r.event_id = p_event_id), '[]'::jsonb),
    'requests', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', q.id, 'reservation_id', q.reservation_id, 'table_id', q.table_id,
                             'kind', q.kind, 'status', q.status, 'source', q.source, 'client_first_name', q.client_first_name,
                             'created_at', q.created_at, 'ack_at', q.ack_at) ORDER BY q.created_at)
                            FROM public.vip_table_requests q WHERE q.event_id = p_event_id AND q.status IN ('open', 'ack')), '[]'::jsonb),
    'sessions', COALESCE((SELECT jsonb_agg(jsonb_build_object('reservation_id', s.reservation_id, 'table_id', s.table_id,
                             'code', s.code, 'locked', s.locked_at IS NOT NULL, 'opened_at', s.opened_at))
                            FROM public.vip_table_sessions s WHERE s.event_id = p_event_id AND s.closed_at IS NULL), '[]'::jsonb),
    'activity', COALESCE((SELECT jsonb_agg(a ORDER BY (a->>'created_at') DESC) FROM (
                  SELECT jsonb_build_object('id', x.id, 'kind', x.kind, 'actor_role', x.actor_role, 'actor_name', x.actor_name,
                           'reservation_id', x.reservation_id, 'table_id', x.table_id, 'table_label', x.table_label,
                           'guest_name', x.guest_name, 'order_id', x.order_id, 'detail', x.detail, 'created_at', x.created_at) AS a
                    FROM public.vip_activity x WHERE x.event_id = p_event_id
                   ORDER BY x.created_at DESC LIMIT LEAST(GREATEST(COALESCE(p_activity_limit, 50), 1), 200)) s), '[]'::jsonb),
    'my_sections', (SELECT to_jsonb(hs.zone_ids) FROM public.vip_host_sections hs WHERE hs.event_id = p_event_id AND hs.user_id = v_uid),
    'figures', public._vip_event_figures(p_event_id, v_money));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_tonight(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_tonight(uuid, integer) TO authenticated, service_role;

-- Carte des bouteilles (Console) : toutes les bouteilles de la portée (inactives et cachées comprises), commandes du mois,
-- réglages. Club : p_venue_id ; soirée sans club : p_event_id.
CREATE OR REPLACE FUNCTION public.vip_menu_admin(p_venue_id text DEFAULT NULL, p_event_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT public._vip_can_manage(v_uid, p_venue_id, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'settings', CASE WHEN p_venue_id IS NOT NULL THEN
                  (SELECT jsonb_build_object('show_menu', v.vip_menu_visibility IS DISTINCT FROM 'hidden',
                          'menu_visibility', v.vip_menu_visibility, 'preorder', COALESCE(v.vip_preorder_enabled, false),
                          'qr_ordering', v.vip_qr_ordering_enabled)
                     FROM public.venues v WHERE v.id = p_venue_id)
                ELSE jsonb_build_object('show_menu', true, 'menu_visibility', 'visible', 'preorder', true,
                                        'qr_ordering', public._vip_qr_ordering_open(p_event_id)) END,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'description', m.description, 'category', m.category, 'brand', m.brand,
        'volume_cl', m.volume_cl, 'price', m.price, 'image_url', m.image_url, 'is_active', COALESCE(m.is_active, true),
        'hidden_from_clients', m.hidden_from_clients, 'position', m.position, 'needs_mixer', m.needs_mixer,
        'max_mixers', m.max_mixers,
        'ordered_this_month', (SELECT count(DISTINCT i.order_id) FROM public.vip_table_order_items i
                                 JOIN public.vip_table_orders o ON o.id = i.order_id
                                WHERE i.menu_item_id = m.id AND o.status IN ('preorder', 'confirmed', 'preparing', 'served')
                                  AND o.created_at >= date_trunc('month', now()))
      ) ORDER BY m.category, m.position NULLS LAST, m.created_at)
      FROM public.vip_menu_items m
     WHERE (p_venue_id IS NOT NULL AND m.venue_id = p_venue_id) OR (p_event_id IS NOT NULL AND m.event_id = p_event_id)), '[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_menu_admin(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_menu_admin(text, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
