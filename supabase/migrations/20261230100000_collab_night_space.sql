-- Espace de collaboration v3, lot 5 : la page d'une soirée partagée lit UNE fonction.
--
-- `get_collab_night_space(soirée)` rend tout ce que la page montre, pour l'une ou
-- l'autre partie (club, organisateur, membres de leur équipe) : la soirée, les
-- parties, les ventes (CA club de fees.ts, remboursements déduits), ce qui est
-- prêt (billets, tables, plan, page, liens PAR PARTIE, équipe de porte PAR
-- PARTIE, compte bancaire de l'encaisseur), la porte en direct le soir J et le
-- bilan après la soirée. Avant, la page faisait onze lectures sous la RLS de la
-- partie qui regarde : l'équipe de porte et les liens de l'autre partie ne se
-- lisaient pas.
--
-- `get_collab_night_peek(soirée, outil)` rend ce que montrent trois volets
-- « Voir » que la RLS cachait : l'équipe de la porte, les liens de partage de
-- chaque partie, les partenaires faits à la main de chaque partie.
--
-- Portes, les mêmes que `get_collab_party_breakdown` : une partie principale de
-- la soirée (`event_parties`, rôle lead / partner) où l'appelant a un niveau ≥ 1
-- (`coorg_party_level`), sinon refus. Les montants ne partent qu'à un niveau
-- argent (3) d'une partie qui voit l'argent de la soirée (`coorg_sees_event_money`).
-- Aucun nom complet, e-mail ni téléphone : un nom se lit « Prénom N. ».
-- Une seule requête par fonction, sans table temporaire (lisible en aperçu démo).

-- Un nom de personne affiché à l'autre partie : « Prénom N. ».
CREATE OR REPLACE FUNCTION public._collab_short_name(p_first text, p_last text DEFAULT NULL)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  WITH s AS (
    SELECT btrim(COALESCE(p_first, '')) AS f, btrim(COALESCE(p_last, '')) AS l
  ), w AS (
    SELECT CASE WHEN s.l = '' AND position(' ' IN s.f) > 0
                THEN split_part(s.f, ' ', 1) ELSE s.f END AS first,
           CASE WHEN s.l <> '' THEN s.l
                WHEN position(' ' IN s.f) > 0 THEN btrim(substr(s.f, position(' ' IN s.f) + 1))
                ELSE '' END AS last
      FROM s
  )
  SELECT NULLIF(btrim(initcap(w.first) || CASE WHEN w.last <> '' THEN ' ' || upper(left(w.last, 1)) || '.' ELSE '' END), '')
    FROM w;
$$;

REVOKE ALL ON FUNCTION public._collab_short_name(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._collab_short_name(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_collab_night_space(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_admin   boolean := public.is_super_admin();
  v_ev      public.events%ROWTYPE;
  v_mine    text;
  v_level   int := 0;
  v_money   boolean;
  v_tz      text;
  v_club    text;
  v_end     timestamptz;
  v_out     jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated'); END IF;
  SELECT * INTO v_ev FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;

  -- La partie de l'appelant : la principale où il a le niveau le plus haut.
  SELECT p.party_key, public.coorg_party_level(v_uid, p.party_key)
    INTO v_mine, v_level
    FROM public.event_parties(p_event_id) p
   WHERE p.role IN ('lead', 'partner')
   ORDER BY public.coorg_party_level(v_uid, p.party_key) DESC, p.ord
   LIMIT 1;
  IF COALESCE(v_level, 0) < 1 AND NOT v_admin THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;

  v_money := v_admin OR (v_level >= 3 AND public.coorg_sees_event_money(p_event_id, v_mine));
  v_tz := COALESCE(NULLIF(v_ev.timezone, ''), 'Europe/Paris');
  v_club := COALESCE(v_ev.venue_id, v_ev.partner_venue_id);
  v_end := COALESCE(v_ev.end_at, v_ev.start_at + interval '8 hours');

  WITH
  parties AS (
    SELECT p.party_key, p.kind, p.role, p.display_name, p.avatar_url, p.venue_id, p.organizer_user_id, p.ord
      FROM public.event_parties(p_event_id) p
  ),
  tk AS (
    SELECT t.id, lower(btrim(t.user_email)) AS email, COALESCE(t.quantity, 1) AS qty, t.created_at, COALESCE(t.paid_at, t.created_at) AS sold_at,
           t.full_name, t.guest_first_name, t.guest_last_name,
           COALESCE(t.entry_scanned, false) AS scanned, t.entry_scanned_at, t.entry_scanned_by,
           EXISTS (SELECT 1 FROM public.ticket_attendees a WHERE a.ticket_id = t.id) AS nominative,
           t.stripe_payment_intent_id IS NOT NULL OR t.stripe_session_id IS NOT NULL AS online,
           COALESCE(t.total_price, 0) AS paid,
           greatest(COALESCE(t.total_price, 0) - COALESCE(t.service_fee, 0) - COALESCE(t.insurance_fee, 0), 0) AS gross,
           least(greatest(COALESCE(t.refund_amount, 0), 0),
                 greatest(COALESCE(t.total_price, 0) - COALESCE(t.service_fee, 0) - COALESCE(t.insurance_fee, 0), 0)) AS refund
      FROM public.tickets t
     WHERE t.event_id = p_event_id AND t.status IN ('paid', 'used', 'served')
  ),
  tr AS (
    SELECT r.id, lower(btrim(r.user_email)) AS email, greatest(COALESCE(r.guest_count, 1), 1) AS guests, r.created_at, COALESCE(r.paid_at, r.created_at) AS sold_at,
           r.full_name, r.guest_first_name, r.guest_last_name,
           COALESCE(r.entry_scanned, false) OR r.checked_in_at IS NOT NULL AS arrived,
           COALESCE(r.entry_scanned, false) AS scanned, r.entry_scanned_at, r.entry_scanned_by,
           EXISTS (SELECT 1 FROM public.table_reservation_guests g WHERE g.reservation_id = r.id) AS nominative,
           COALESCE(r.payment_mode, '') <> 'on_site' AND (r.stripe_payment_intent_id IS NOT NULL OR r.stripe_session_id IS NOT NULL) AS online,
           COALESCE(r.deposit, r.total_price, 0) AS paid,
           greatest(COALESCE(r.total_price, 0) - COALESCE(r.service_fee, 0)
                    - CASE WHEN COALESCE(r.fee_absorbed, false) THEN COALESCE(r.management_fee, 0) ELSE 0 END, 0) AS gross,
           least(greatest(COALESCE(r.refund_amount, 0), 0),
                 greatest(COALESCE(r.total_price, 0) - COALESCE(r.service_fee, 0)
                          - CASE WHEN COALESCE(r.fee_absorbed, false) THEN COALESCE(r.management_fee, 0) ELSE 0 END, 0)) AS refund
      FROM public.table_reservations r
     WHERE r.event_id = p_event_id AND r.status IN ('paid', 'confirmed', 'served')
  ),
  gle AS (
    SELECT g.id, lower(btrim(g.email)) AS email, g.created_at, g.full_name, COALESCE(g.entry_scanned, false) AS scanned, g.entry_scanned_at, g.entry_scanned_by
      FROM public.guest_list_entries g
      JOIN public.guest_lists gl ON gl.id = g.guest_list_id
     WHERE gl.event_id = p_event_id AND g.status IS DISTINCT FROM 'cancelled'
  ),
  -- Chaque entrée scannée, une ligne par personne (même règle que `_door_headcount`).
  scans AS (
    SELECT 'tickets'::text AS kind, a.entry_scanned_at AS at, a.entry_scanned_by AS by_uid,
           COALESCE(a.full_name, tk.full_name) AS name, NULL::text AS last, 1 AS n
      FROM public.ticket_attendees a JOIN tk ON tk.id = a.ticket_id
     WHERE a.entry_scanned
    UNION ALL
    SELECT 'tickets', tk.entry_scanned_at, tk.entry_scanned_by,
           COALESCE(NULLIF(tk.guest_first_name, ''), tk.full_name), NULLIF(tk.guest_last_name, ''), tk.qty
      FROM tk WHERE NOT tk.nominative AND tk.scanned
    UNION ALL
    SELECT 'tables', g.entry_scanned_at, g.entry_scanned_by, g.full_name, NULL, 1
      FROM public.table_reservation_guests g JOIN tr ON tr.id = g.reservation_id
     WHERE g.entry_scanned
    UNION ALL
    SELECT 'tables', tr.entry_scanned_at, tr.entry_scanned_by,
           COALESCE(NULLIF(tr.guest_first_name, ''), tr.full_name), NULLIF(tr.guest_last_name, ''), tr.guests
      FROM tr WHERE NOT tr.nominative AND tr.scanned
    UNION ALL
    SELECT 'guestlist', gle.entry_scanned_at, gle.entry_scanned_by, gle.full_name, NULL, 1
      FROM gle WHERE gle.scanned
  ),
  -- Ce que chaque partie a posé comme liens de partage (hors liens de partenaires faits à la main).
  links AS (
    SELECT CASE WHEN tl.organizer_user_id IS NOT NULL THEN 'org:' || tl.organizer_user_id
                WHEN tl.venue_id IS NOT NULL THEN 'venue:' || tl.venue_id END AS pkey,
           tl.partner_name IS NOT NULL AS is_partner
      FROM public.tracked_links tl
     WHERE tl.event_id = p_event_id AND tl.archived_at IS NULL AND tl.guest_pass_id IS NULL
  ),
  -- L'équipe de la porte de chaque partie : videurs, hôtes VIP, scanneurs, staff de la soirée.
  door AS (
    SELECT 'venue:' || pr.venue_id AS pkey, pr.id AS uid
      FROM public.profiles pr
     WHERE pr.venue_id IN (SELECT p.venue_id FROM parties p WHERE p.kind = 'venue')
       AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = pr.id
                    AND ur.role::text IN ('bouncer', 'vip_host'))
    UNION
    SELECT 'org:' || os.organizer_user_id, os.user_id
      FROM public.org_staff os
     WHERE os.organizer_user_id IN (SELECT p.organizer_user_id FROM parties p WHERE p.kind = 'org')
       AND os.invitation_status = 'accepted' AND os.role = 'bouncer'
    UNION
    SELECT 'org:' || om.organizer_user_id, om.member_user_id
      FROM public.org_members om
     WHERE om.organizer_user_id IN (SELECT p.organizer_user_id FROM parties p WHERE p.kind = 'org')
       AND om.invitation_status = 'accepted' AND om.role = 'scanner'
    UNION
    SELECT COALESCE(ds.invited_by_party, 'event'), ds.user_id
      FROM public.event_door_staff ds
     WHERE ds.event_id = p_event_id AND ds.status = 'accepted' AND ds.revoked_at IS NULL
  ),
  halfhours AS (
    SELECT date_trunc('hour', s.at AT TIME ZONE v_tz)
             + CASE WHEN extract(minute FROM s.at AT TIME ZONE v_tz) >= 30 THEN interval '30 minutes' ELSE interval '0' END AS slot,
           sum(s.n) AS n
      FROM scans s WHERE s.at IS NOT NULL
     GROUP BY 1
  ),
  today AS (SELECT (now() AT TIME ZONE v_tz)::date AS d),
  -- Bilan seulement : les soirées des deux parties AVANT celle-ci (« déjà venus », soirée précédente).
  before AS MATERIALIZED (
    SELECT pe.id, pe.title, pe.start_at, pe.venue_id, pe.partner_venue_id, pe.organizer_user_id, pe.partner_organizer_id
      FROM public.events pe
     WHERE now() >= v_end AND pe.id <> p_event_id AND pe.start_at < v_ev.start_at AND pe.cancelled_at IS NULL
       AND (pe.venue_id IN (SELECT p.venue_id FROM parties p WHERE p.kind = 'venue')
            OR pe.partner_venue_id IN (SELECT p.venue_id FROM parties p WHERE p.kind = 'venue')
            OR pe.organizer_user_id IN (SELECT p.organizer_user_id FROM parties p WHERE p.kind = 'org')
            OR pe.partner_organizer_id IN (SELECT p.organizer_user_id FROM parties p WHERE p.kind = 'org'))
  ),
  buyers AS MATERIALIZED (
    SELECT DISTINCT b.email FROM (
      SELECT email FROM tk UNION ALL SELECT email FROM tr UNION ALL SELECT email FROM gle) b
     WHERE now() >= v_end AND b.email IS NOT NULL AND b.email <> ''
  ),
  seen AS MATERIALIZED (
    SELECT DISTINCT lower(btrim(t.user_email)) AS email FROM public.tickets t
     WHERE t.event_id IN (SELECT id FROM before) AND t.status IN ('paid', 'used', 'served')
       AND lower(btrim(t.user_email)) IN (SELECT email FROM buyers)
    UNION
    SELECT lower(btrim(r.user_email)) FROM public.table_reservations r
     WHERE r.event_id IN (SELECT id FROM before) AND r.status IN ('paid', 'confirmed', 'served')
       AND lower(btrim(r.user_email)) IN (SELECT email FROM buyers)
    UNION
    SELECT lower(btrim(g.email)) FROM public.guest_list_entries g JOIN public.guest_lists gl ON gl.id = g.guest_list_id
     WHERE gl.event_id IN (SELECT id FROM before) AND g.status IS DISTINCT FROM 'cancelled'
       AND lower(btrim(g.email)) IN (SELECT email FROM buyers)
  ),
  -- La soirée précédente des MÊMES deux parties (même club, même organisateur).
  prev AS (
    SELECT b.id, b.title, b.start_at FROM before b
     WHERE COALESCE(b.venue_id, b.partner_venue_id) IS NOT DISTINCT FROM v_club
       AND COALESCE(b.organizer_user_id, b.partner_organizer_id)
           IS NOT DISTINCT FROM COALESCE(v_ev.organizer_user_id, v_ev.partner_organizer_id)
     ORDER BY b.start_at DESC LIMIT 1
  )
  SELECT jsonb_build_object(
    'ok', true,
    'updated_at', now(),
    'me', jsonb_build_object('party_key', v_mine, 'level', v_level, 'sees_money', v_money),
    'event', jsonb_build_object(
      'id', v_ev.id, 'title', v_ev.title, 'poster_url', COALESCE(v_ev.poster_url, v_ev.image_url),
      'start_at', v_ev.start_at, 'end_at', v_end, 'timezone', v_tz,
      'visibility', v_ev.visibility::text, 'location_name', v_ev.location_name, 'location_city', v_ev.location_city,
      'venue_id', v_ev.venue_id, 'partner_venue_id', v_ev.partner_venue_id,
      'organizer_user_id', v_ev.organizer_user_id, 'partner_organizer_id', v_ev.partner_organizer_id,
      'event_mode', v_ev.event_mode, 'collab_responsibilities', v_ev.collab_responsibilities,
      'revenue_split_rules', v_ev.revenue_split_rules, 'collab_paused_at', v_ev.collab_paused_at,
      'cancelled_at', v_ev.cancelled_at),
    'parties', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'party_key', p.party_key, 'kind', p.kind, 'role', p.role, 'name', p.display_name, 'avatar_url', p.avatar_url)
        ORDER BY p.ord, p.party_key) FROM parties p), '[]'::jsonb),
    'sales', jsonb_build_object(
      'tickets', jsonb_build_object(
        'count', (SELECT COALESCE(sum(qty), 0) FROM tk),
        'today', (SELECT COALESCE(sum(qty), 0) FROM tk, today WHERE (tk.sold_at AT TIME ZONE v_tz)::date = today.d),
        'revenue', CASE WHEN v_money THEN (SELECT COALESCE(sum(gross - refund), 0) FROM tk) END),
      'tables', jsonb_build_object(
        'count', (SELECT count(*) FROM tr),
        'guests', (SELECT COALESCE(sum(guests), 0) FROM tr),
        'today', (SELECT count(*) FROM tr, today WHERE (tr.sold_at AT TIME ZONE v_tz)::date = today.d),
        'revenue', CASE WHEN v_money THEN (SELECT COALESCE(sum(gross - refund), 0) FROM tr) END),
      'guestlist', jsonb_build_object(
        'count', (SELECT count(*) FROM gle),
        'today', (SELECT count(*) FROM gle, today WHERE (gle.created_at AT TIME ZONE v_tz)::date = today.d))),
    'readiness', jsonb_build_object(
      'rounds_total', (SELECT count(*) FROM public.ticket_rounds r WHERE r.event_id = p_event_id),
      'rounds_on_sale', (SELECT count(*) FROM public.ticket_rounds r
                          WHERE r.event_id = p_event_id AND r.is_active AND NOT COALESCE(r.hidden, false)),
      'table_packs', (SELECT count(*) FROM public.table_packs tp
                       WHERE tp.is_active AND (tp.event_id = p_event_id OR (v_club IS NOT NULL AND tp.venue_id = v_club AND tp.event_id IS NULL))),
      'tables_on_site', EXISTS (SELECT 1 FROM public.table_packs tp
                       WHERE tp.is_active AND tp.payment_mode = 'on_site'
                         AND (tp.event_id = p_event_id OR (v_club IS NOT NULL AND tp.venue_id = v_club AND tp.event_id IS NULL))),
      'floor_plan', EXISTS (SELECT 1 FROM public.venue_floor_plans fp
                       WHERE fp.event_id = p_event_id OR (v_club IS NOT NULL AND fp.venue_id = v_club)),
      'description', NULLIF(btrim(COALESCE(v_ev.description, '')), '') IS NOT NULL,
      'lineup', (SELECT count(*) FROM public.event_djs d WHERE d.event_id = p_event_id)
              + (SELECT count(*) FROM public.event_guest_artists a WHERE a.event_id = p_event_id),
      'links', COALESCE((SELECT jsonb_object_agg(x.pkey, x.n) FROM (
                  SELECT l.pkey, count(*) AS n FROM links l WHERE NOT l.is_partner AND l.pkey IS NOT NULL GROUP BY 1) x), '{}'::jsonb),
      'partners', (SELECT count(*) FROM links l WHERE l.is_partner),
      'promo_codes', (SELECT count(*) FROM public.promo_codes pc WHERE pc.event_id = p_event_id AND pc.is_active),
      'door_staff', COALESCE((SELECT jsonb_object_agg(x.pkey, x.n) FROM (
                  SELECT d.pkey, count(DISTINCT d.uid) AS n FROM door d WHERE d.uid IS NOT NULL GROUP BY 1) x), '{}'::jsonb),
      'payments_ready', public.event_payments_ready(p_event_id)),
    'night', CASE WHEN now() >= v_ev.start_at - interval '2 hours' THEN jsonb_build_object(
      'entered', jsonb_build_object(
        'tickets', (SELECT COALESCE(sum(n), 0) FROM scans WHERE kind = 'tickets'),
        'tables', (SELECT COALESCE(sum(n), 0) FROM scans WHERE kind = 'tables'),
        'guestlist', (SELECT COALESCE(sum(n), 0) FROM scans WHERE kind = 'guestlist')),
      'expected', jsonb_build_object(
        'tickets', (SELECT COALESCE(sum(qty), 0) FROM tk)
                   - (SELECT count(*) FROM public.ticket_attendees a JOIN tk ON tk.id = a.ticket_id WHERE a.refunded_at IS NOT NULL),
        'tables', (SELECT COALESCE(sum(guests), 0) FROM tr),
        'guestlist', (SELECT count(*) FROM gle)),
      'by_half_hour', COALESCE((SELECT jsonb_agg(jsonb_build_object('at', to_char(h.slot, 'HH24:MI'), 'n', h.n) ORDER BY h.slot)
                         FROM halfhours h), '[]'::jsonb),
      'last_scans', COALESCE((SELECT jsonb_agg(x.o ORDER BY x.at DESC) FROM (
          SELECT s.at, jsonb_build_object(
                   'name', COALESCE(public._collab_short_name(s.name, s.last), '—'),
                   'kind', s.kind,
                   'at', to_char(s.at AT TIME ZONE v_tz, 'HH24:MI'),
                   'by', (SELECT public._collab_short_name(pr.first_name, NULL) FROM public.profiles pr WHERE pr.id = s.by_uid)) AS o
            FROM scans s WHERE s.at IS NOT NULL ORDER BY s.at DESC LIMIT 6) x), '[]'::jsonb),
      'vip', jsonb_build_object('arrived', (SELECT count(*) FROM tr WHERE arrived), 'total', (SELECT count(*) FROM tr)),
      'sales_tonight', CASE WHEN v_money THEN
          (SELECT COALESCE(sum(gross - refund), 0) FROM tk WHERE tk.sold_at >= v_ev.start_at)
        + (SELECT COALESCE(sum(gross - refund), 0) FROM tr WHERE tr.sold_at >= v_ev.start_at) END,
      'sold_tonight', (SELECT COALESCE(sum(qty), 0) FROM tk WHERE tk.sold_at >= v_ev.start_at)
                    + (SELECT count(*) FROM tr WHERE tr.sold_at >= v_ev.start_at))
    END,
    'recap', CASE WHEN now() >= v_end THEN jsonb_build_object(
      'entered', (SELECT COALESCE(sum(n), 0) FROM scans),
      'expected', (SELECT COALESCE(sum(qty), 0) FROM tk) + (SELECT COALESCE(sum(guests), 0) FROM tr) + (SELECT count(*) FROM gle),
      'peak', (SELECT to_char(h.slot, 'HH24:MI') FROM halfhours h ORDER BY h.n DESC, h.slot LIMIT 1),
      'revenue', CASE WHEN v_money THEN (SELECT COALESCE(sum(gross - refund), 0) FROM tk) + (SELECT COALESCE(sum(gross - refund), 0) FROM tr) END,
      'refunds', CASE WHEN v_money THEN (SELECT COALESCE(sum(refund), 0) FROM tk) + (SELECT COALESCE(sum(refund), 0) FROM tr) END,
      -- Estimation, règle de `payoutStrip` (fees.ts) : 1,5 % + 0,25 € par paiement en ligne.
      'stripe_fees', CASE WHEN v_money THEN round(
          (SELECT COALESCE(sum(paid * 0.015 + 0.25), 0) FROM tk WHERE online)
        + (SELECT COALESCE(sum(paid * 0.015 + 0.25), 0) FROM tr WHERE online), 2) END,
      -- Porte mesurée (≥ 10 entrées scannées) : sinon « pas venu » ne veut rien dire.
      'guestlist_no_show', CASE WHEN (SELECT COALESCE(sum(n), 0) FROM scans) >= 10
          THEN (SELECT count(*) FROM gle WHERE NOT gle.scanned) END,
      -- Nouveau = adresse jamais vue à une soirée de l'une des deux parties commencée avant.
      'clients', (SELECT count(*) FROM buyers),
      'returning', (SELECT count(*) FROM seen),
      'prev', (SELECT jsonb_build_object(
          'title', pv.title, 'start_at', pv.start_at,
          'entered', (public._door_headcount(ARRAY[pv.id], NULL) ->> 'entered')::int,
          'revenue', CASE WHEN v_money THEN
              (SELECT COALESCE(sum(greatest(COALESCE(t.total_price, 0) - COALESCE(t.service_fee, 0) - COALESCE(t.insurance_fee, 0), 0)
                                   - least(greatest(COALESCE(t.refund_amount, 0), 0),
                                           greatest(COALESCE(t.total_price, 0) - COALESCE(t.service_fee, 0) - COALESCE(t.insurance_fee, 0), 0))), 0)
                 FROM public.tickets t WHERE t.event_id = pv.id AND t.status IN ('paid', 'used', 'served'))
            + (SELECT COALESCE(sum(greatest(COALESCE(r.total_price, 0) - COALESCE(r.service_fee, 0)
                                            - CASE WHEN COALESCE(r.fee_absorbed, false) THEN COALESCE(r.management_fee, 0) ELSE 0 END, 0)
                                   - least(greatest(COALESCE(r.refund_amount, 0), 0),
                                           greatest(COALESCE(r.total_price, 0) - COALESCE(r.service_fee, 0)
                                                    - CASE WHEN COALESCE(r.fee_absorbed, false) THEN COALESCE(r.management_fee, 0) ELSE 0 END, 0))), 0)
                 FROM public.table_reservations r WHERE r.event_id = pv.id AND r.status IN ('paid', 'confirmed', 'served'))
            END) FROM prev pv)
    ) END
  ) INTO v_out;

  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.get_collab_night_space(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_collab_night_space(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_collab_night_peek(p_event_id uuid, p_tool text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_admin boolean := public.is_super_admin();
  v_mine  text;
  v_level int := 0;
  v_money boolean;
  v_out   jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT p.party_key, public.coorg_party_level(v_uid, p.party_key)
    INTO v_mine, v_level
    FROM public.event_parties(p_event_id) p
   WHERE p.role IN ('lead', 'partner')
   ORDER BY public.coorg_party_level(v_uid, p.party_key) DESC, p.ord
   LIMIT 1;
  IF COALESCE(v_level, 0) < 1 AND NOT v_admin THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  v_money := v_admin OR (v_level >= 3 AND public.coorg_sees_event_money(p_event_id, v_mine));

  IF p_tool = 'door' THEN
    WITH parties AS (SELECT * FROM public.event_parties(p_event_id) p WHERE p.role IN ('lead', 'partner')),
    team AS (
      SELECT p.party_key AS pkey, public._collab_short_name(pr.first_name, pr.last_name) AS name,
             (SELECT CASE WHEN bool_or(ur.role::text = 'vip_host') THEN 'vip_host' ELSE 'bouncer' END
                FROM public.user_roles ur WHERE ur.user_id = pr.id AND ur.role::text IN ('bouncer', 'vip_host')) AS role,
             'accepted'::text AS status
        FROM parties p JOIN public.profiles pr ON pr.venue_id = p.venue_id
       WHERE p.kind = 'venue'
         AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = pr.id AND ur.role::text IN ('bouncer', 'vip_host'))
      UNION ALL
      SELECT p.party_key, COALESCE(public._collab_short_name(si.display_name), split_part(si.email, '@', 1)),
             si.role, 'invited'
        FROM parties p JOIN public.staff_invitations si ON si.venue_id = p.venue_id
       WHERE p.kind = 'venue' AND si.status = 'pending' AND si.role IN ('bouncer', 'vip_host')
         AND (si.expires_at IS NULL OR si.expires_at > now())
      UNION ALL
      SELECT p.party_key,
             COALESCE(public._collab_short_name(pr.first_name, pr.last_name), public._collab_short_name(os.display_name),
                      split_part(os.email, '@', 1)),
             'bouncer', CASE WHEN os.invitation_status = 'accepted' THEN 'accepted' ELSE 'invited' END
        FROM parties p JOIN public.org_staff os ON os.organizer_user_id = p.organizer_user_id
        LEFT JOIN public.profiles pr ON pr.id = os.user_id
       WHERE p.kind = 'org' AND os.role = 'bouncer' AND os.invitation_status IN ('accepted', 'pending')
      UNION ALL
      SELECT p.party_key,
             COALESCE(public._collab_short_name(pr.first_name, pr.last_name), split_part(om.member_email, '@', 1)),
             'scanner', CASE WHEN om.invitation_status = 'accepted' THEN 'accepted' ELSE 'invited' END
        FROM parties p JOIN public.org_members om ON om.organizer_user_id = p.organizer_user_id
        LEFT JOIN public.profiles pr ON pr.id = om.member_user_id
       WHERE p.kind = 'org' AND om.role = 'scanner' AND om.invitation_status IN ('accepted', 'pending')
      UNION ALL
      SELECT COALESCE(ds.invited_by_party, ''),
             COALESCE(public._collab_short_name(pr.first_name, pr.last_name), public._collab_short_name(ds.display_name), '—'),
             'door', CASE WHEN ds.status = 'accepted' THEN 'accepted' ELSE 'invited' END
        FROM public.event_door_staff ds
        LEFT JOIN public.profiles pr ON pr.id = ds.user_id
       WHERE ds.event_id = p_event_id AND ds.revoked_at IS NULL AND ds.status IN ('accepted', 'pending')
    )
    SELECT jsonb_build_object('ok', true, 'team', COALESCE(jsonb_agg(jsonb_build_object(
             'name', t.name, 'role', t.role, 'status', t.status,
             'from', COALESCE((SELECT p.display_name FROM public.event_parties(p_event_id) p WHERE p.party_key = t.pkey), '')
           ) ORDER BY t.pkey, t.status, t.name), '[]'::jsonb))
      INTO v_out FROM team t WHERE t.name IS NOT NULL;
    RETURN v_out;
  END IF;

  IF p_tool IN ('links', 'partners') THEN
    WITH parties AS (SELECT * FROM public.event_parties(p_event_id)),
    tl AS (
      SELECT l.id, l.label, l.utm_source, l.partner_name, l.partner_role, l.created_at,
             COALESCE(l.clicks_count, 0) AS clicks,
             CASE WHEN l.organizer_user_id IS NOT NULL THEN 'org:' || l.organizer_user_id
                  WHEN l.venue_id IS NOT NULL THEN 'venue:' || l.venue_id END AS pkey
        FROM public.tracked_links l
       WHERE l.event_id = p_event_id AND l.archived_at IS NULL AND l.guest_pass_id IS NULL
         AND l.promoter_id IS NULL
         AND (CASE WHEN p_tool = 'partners' THEN l.partner_name IS NOT NULL ELSE l.partner_name IS NULL END)
    ),
    sales AS (
      SELECT t.tracked_link_id AS lid, COALESCE(t.quantity, 1) AS n,
             greatest(COALESCE(t.total_price, 0) - COALESCE(t.service_fee, 0) - COALESCE(t.insurance_fee, 0), 0)
               - least(greatest(COALESCE(t.refund_amount, 0), 0),
                       greatest(COALESCE(t.total_price, 0) - COALESCE(t.service_fee, 0) - COALESCE(t.insurance_fee, 0), 0)) AS ca
        FROM public.tickets t
       WHERE t.event_id = p_event_id AND t.status IN ('paid', 'used', 'served') AND t.tracked_link_id IN (SELECT id FROM tl)
      UNION ALL
      SELECT r.tracked_link_id, 1,
             greatest(COALESCE(r.total_price, 0) - COALESCE(r.service_fee, 0)
                      - CASE WHEN COALESCE(r.fee_absorbed, false) THEN COALESCE(r.management_fee, 0) ELSE 0 END, 0)
               - least(greatest(COALESCE(r.refund_amount, 0), 0),
                       greatest(COALESCE(r.total_price, 0) - COALESCE(r.service_fee, 0)
                                - CASE WHEN COALESCE(r.fee_absorbed, false) THEN COALESCE(r.management_fee, 0) ELSE 0 END, 0))
        FROM public.table_reservations r
       WHERE r.event_id = p_event_id AND r.status IN ('paid', 'confirmed', 'served') AND r.tracked_link_id IN (SELECT id FROM tl)
      UNION ALL
      SELECT g.tracked_link_id, 1, 0
        FROM public.guest_list_entries g
       WHERE g.status IS DISTINCT FROM 'cancelled' AND g.tracked_link_id IN (SELECT id FROM tl)
    )
    SELECT jsonb_build_object('ok', true, 'sees_money', v_money, 'rows', COALESCE(jsonb_agg(jsonb_build_object(
             'owner', COALESCE((SELECT p.display_name FROM parties p WHERE p.party_key = tl.pkey), ''),
             'mine', tl.pkey = v_mine,
             'label', COALESCE(tl.partner_name, tl.label, tl.utm_source, ''),
             'network', COALESCE(tl.utm_source, ''),
             'role', tl.partner_role,
             'clicks', tl.clicks,
             'sales', COALESCE((SELECT sum(s.n) FROM sales s WHERE s.lid = tl.id), 0),
             'revenue', CASE WHEN v_money THEN COALESCE((SELECT sum(s.ca) FROM sales s WHERE s.lid = tl.id), 0) END
           ) ORDER BY tl.pkey = v_mine DESC, tl.clicks DESC, tl.created_at), '[]'::jsonb))
      INTO v_out FROM tl;
    RETURN v_out;
  END IF;

  RETURN jsonb_build_object('ok', false, 'reason', 'unknown_tool');
END;
$$;

REVOKE ALL ON FUNCTION public.get_collab_night_peek(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_collab_night_peek(uuid, text) TO authenticated, service_role;

