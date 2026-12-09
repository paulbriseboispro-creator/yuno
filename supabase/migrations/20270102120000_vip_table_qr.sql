-- Refonte Tables VIP, socle (3/4) : QR fixe par table et page du client (sans compte).
-- Contrat : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md, section 4. À jouer après 20270102110000.
--
-- Un QR fixe par (club, table) ou (soirée, table) → /q/<jeton>. Sans code : la carte en consultation. Le code à 3 chiffres
-- (créé par vip_install_table) ouvre commander (toujours relu par un serveur), « Appeler le serveur », « Demander
-- l'addition », et « Il vous reste X € inclus » tant qu'il reste du crédit, JAMAIS un cumul au-delà.
-- Les SEULES fonctions anonymes du chantier : vip_qr_open, vip_qr_verify_code, vip_qr_order, vip_qr_request, vip_qr_status.
-- Elles ne rendent ni nom de famille, ni e-mail, ni téléphone, ni montant cumulé, ni le code.

CREATE TABLE IF NOT EXISTS public.vip_table_qr_codes (
  token      text PRIMARY KEY CHECK (token ~ '^[0-9a-f]{24}$'),
  venue_id   text REFERENCES public.venues(id) ON DELETE CASCADE,
  event_id   uuid REFERENCES public.events(id) ON DELETE CASCADE,
  table_id   text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT vip_table_qr_codes_scope_chk CHECK ((venue_id IS NOT NULL) <> (event_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_table_qr_venue ON public.vip_table_qr_codes (venue_id, table_id)
  WHERE venue_id IS NOT NULL AND revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_table_qr_event ON public.vip_table_qr_codes (event_id, table_id)
  WHERE event_id IS NOT NULL AND revoked_at IS NULL;
ALTER TABLE public.vip_table_qr_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_table_qr_codes FROM anon, authenticated;

-- QR des tables d'un plan vivant (club OU soirée) : créés une fois, jamais changés (un QR imprimé reste bon). Rend
-- [{table_id, label, zone_id, token}] dans l'ordre du plan.
CREATE OR REPLACE FUNCTION public.vip_table_qr_ensure(p_venue_id text, p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_layout jsonb;
  v_t jsonb;
  v_out jsonb := '[]'::jsonb;
  v_token text;
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT public._vip_can_manage(v_uid, p_venue_id, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF p_event_id IS NOT NULL THEN
    SELECT layout INTO v_layout FROM public.venue_floor_plans WHERE event_id = p_event_id LIMIT 1;
  ELSE
    SELECT layout INTO v_layout FROM public.venue_floor_plans WHERE venue_id = p_venue_id AND event_id IS NULL LIMIT 1;
  END IF;
  FOR v_t IN SELECT t FROM jsonb_array_elements(COALESCE(v_layout->'tables', '[]'::jsonb)) t LOOP
    SELECT token INTO v_token FROM public.vip_table_qr_codes
     WHERE table_id = v_t->>'id' AND revoked_at IS NULL
       AND ((p_venue_id IS NOT NULL AND venue_id = p_venue_id) OR (p_event_id IS NOT NULL AND event_id = p_event_id));
    IF v_token IS NULL THEN
      v_token := encode(extensions.gen_random_bytes(12), 'hex');
      INSERT INTO public.vip_table_qr_codes (token, venue_id, event_id, table_id, created_by)
      VALUES (v_token, p_venue_id, p_event_id, v_t->>'id', v_uid);
    END IF;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'table_id', v_t->>'id', 'label', COALESCE(NULLIF(v_t->>'number', ''), v_t->>'name'),
      'zone_id', v_t->>'zoneId', 'token', v_token));
    v_token := NULL;
  END LOOP;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_table_qr_ensure(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_table_qr_ensure(text, uuid) TO authenticated, service_role;

-- Jeton → table + soirée de ce soir. Club : la session ouverte sur cette table, sinon la soirée du club en cours (début
-- passé de moins de 12 h, fin pas passée), sinon la prochaine dans les 12 h. Soirée : la soirée du QR.
CREATE OR REPLACE FUNCTION public._vip_qr_resolve(p_token text)
RETURNS TABLE (table_id text, event_id uuid, venue_id text, session_id uuid)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  q public.vip_table_qr_codes%ROWTYPE;
  v_event uuid;
  v_session uuid;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{24}$' THEN RETURN; END IF;
  SELECT * INTO q FROM public.vip_table_qr_codes c WHERE c.token = p_token AND c.revoked_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  IF q.event_id IS NOT NULL THEN
    v_event := q.event_id;
  ELSE
    SELECT s.event_id INTO v_event FROM public.vip_table_sessions s
      JOIN public.events e ON e.id = s.event_id
     WHERE s.table_id = q.table_id AND s.closed_at IS NULL AND (e.venue_id = q.venue_id OR e.partner_venue_id = q.venue_id)
     ORDER BY s.opened_at DESC LIMIT 1;
    IF v_event IS NULL THEN
      SELECT e.id INTO v_event FROM public.events e
       WHERE (e.venue_id = q.venue_id OR e.partner_venue_id = q.venue_id)
         AND e.is_active AND e.cancelled_at IS NULL
         AND e.start_at <= now() + interval '12 hours' AND COALESCE(e.end_at, e.start_at + interval '8 hours') >= now()
       ORDER BY (e.start_at <= now()) DESC, abs(extract(epoch FROM (e.start_at - now()))) LIMIT 1;
    END IF;
  END IF;
  IF v_event IS NOT NULL THEN
    SELECT s.id INTO v_session FROM public.vip_table_sessions s
     WHERE s.event_id = v_event AND s.table_id = q.table_id AND s.closed_at IS NULL LIMIT 1;
  END IF;
  table_id := q.table_id; event_id := v_event; venue_id := q.venue_id; session_id := v_session;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_qr_resolve(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_qr_resolve(text) TO service_role;

-- Page publique, sans code : nom du lieu, soirée, table, catégorie, carte (cachées exclues, prix masqués si le club le
-- veut : get_table_menu), et si l'on peut commander à cette table maintenant. Aucune donnée de client.
CREATE OR REPLACE FUNCTION public.vip_qr_open(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v record;
  e record;
  v_layout jsonb;
  v_table jsonb;
  v_zone record;
BEGIN
  SELECT * INTO v FROM public._vip_qr_resolve(p_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_qr'); END IF;
  IF v.event_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'event', NULL,
      'host_name', (SELECT name FROM public.venues WHERE id = v.venue_id), 'menu', '[]'::jsonb, 'can_order', false);
  END IF;
  SELECT ev.id, ev.title, ev.start_at, COALESCE(vn.name, op.display_name) AS host_name,
         COALESCE(ev.venue_id, ev.partner_venue_id) AS club
    INTO e
    FROM public.events ev
    LEFT JOIN public.venues vn ON vn.id = COALESCE(ev.venue_id, ev.partner_venue_id)
    LEFT JOIN public.organizer_profiles op ON op.user_id = ev.organizer_user_id
   WHERE ev.id = v.event_id;
  v_layout := public._vip_event_layout(v.event_id);
  SELECT t INTO v_table FROM jsonb_array_elements(COALESCE(v_layout->'tables', '[]'::jsonb)) t WHERE t->>'id' = v.table_id;
  SELECT z.name, z.color INTO v_zone FROM public.table_zones z WHERE z.id = NULLIF(v_table->>'zoneId', '')::uuid;
  RETURN jsonb_build_object(
    'ok', true,
    'host_name', e.host_name,
    'event', jsonb_build_object('id', e.id, 'title', e.title, 'start_at', e.start_at),
    'table', jsonb_build_object('label', COALESCE(NULLIF(v_table->>'number', ''), v_table->>'name'),
                                'category', v_zone.name, 'color', v_zone.color),
    'menu', public.get_table_menu(v.event_id),
    'qr_ordering', public._vip_qr_ordering_open(v.event_id),
    'table_open', v.session_id IS NOT NULL,
    'can_order', v.session_id IS NOT NULL AND public._vip_qr_ordering_open(v.event_id));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_qr_open(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vip_qr_open(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public._vip_qr_hash(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$ SELECT encode(extensions.digest(p_value, 'sha256'), 'hex'); $$;
REVOKE ALL ON FUNCTION public._vip_qr_hash(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_qr_hash(text) TO service_role;

-- Vérifier le code. p_device = clé aléatoire tenue par le navigateur (16 à 64 caractères). 3 erreurs bloquent l'appareil
-- pour cette session ; 12 erreurs sur la table ferment le code (le serveur le renouvelle). Rend {ok, token} ou
-- {ok:false, reason: no_session | wrong_code | device_blocked | code_locked | ordering_closed, attempts_left}.
CREATE OR REPLACE FUNCTION public.vip_qr_verify_code(p_token text, p_code text, p_device text, p_first_name text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v record;
  s public.vip_table_sessions%ROWTYPE;
  d public.vip_table_session_devices%ROWTYPE;
  v_dev text;
  v_tok text;
BEGIN
  IF p_device IS NULL OR char_length(p_device) NOT BETWEEN 16 AND 64 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'device_required');
  END IF;
  SELECT * INTO v FROM public._vip_qr_resolve(p_token);
  IF NOT FOUND OR v.session_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_session'); END IF;
  IF NOT public._vip_qr_ordering_open(v.event_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'ordering_closed'); END IF;
  SELECT * INTO s FROM public.vip_table_sessions WHERE id = v.session_id FOR UPDATE;
  IF s.locked_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'code_locked'); END IF;

  v_dev := public._vip_qr_hash('dev:' || s.id::text || ':' || p_device);
  INSERT INTO public.vip_table_session_devices (session_id, device_hash) VALUES (s.id, v_dev)
  ON CONFLICT (session_id, device_hash) DO UPDATE SET last_seen_at = now()
  RETURNING * INTO d;
  IF d.blocked_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'device_blocked'); END IF;

  IF p_code IS NULL OR p_code !~ '^[0-9]{3}$' OR p_code <> s.code THEN
    UPDATE public.vip_table_session_devices
       SET failures = failures + 1, blocked_at = CASE WHEN failures + 1 >= 3 THEN now() END
     WHERE session_id = s.id AND device_hash = v_dev
     RETURNING * INTO d;
    UPDATE public.vip_table_sessions
       SET failed_attempts = failed_attempts + 1, locked_at = CASE WHEN failed_attempts + 1 >= 12 THEN now() END
     WHERE id = s.id RETURNING * INTO s;
    IF s.locked_at IS NOT NULL THEN
      PERFORM public._vip_log(s.event_id, 'code_locked', 'system', s.reservation_id, NULL);
      RETURN jsonb_build_object('ok', false, 'reason', 'code_locked');
    END IF;
    IF d.blocked_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'device_blocked'); END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'wrong_code', 'attempts_left', 3 - d.failures);
  END IF;

  v_tok := encode(extensions.gen_random_bytes(24), 'hex');
  UPDATE public.vip_table_session_devices
     SET token_hash = public._vip_qr_hash('tok:' || v_tok), verified_at = now(), failures = 0,
         first_name = COALESCE(NULLIF(left(btrim(COALESCE(p_first_name, '')), 40), ''), first_name)
   WHERE session_id = s.id AND device_hash = v_dev;
  RETURN jsonb_build_object('ok', true, 'token', v_tok);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_qr_verify_code(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vip_qr_verify_code(text, text, text, text) TO anon, authenticated, service_role;

-- Session vivante d'un jeton client (NULL si la table a été libérée, le code renouvelé ou le jeton inconnu).
CREATE OR REPLACE FUNCTION public._vip_qr_client(p_client_token text)
RETURNS TABLE (session_id uuid, event_id uuid, reservation_id uuid, table_id text, device_hash text, first_name text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT s.id, s.event_id, s.reservation_id, s.table_id, d.device_hash, d.first_name
    FROM public.vip_table_session_devices d
    JOIN public.vip_table_sessions s ON s.id = d.session_id
   WHERE p_client_token ~ '^[0-9a-f]{48}$'
     AND d.token_hash = public._vip_qr_hash('tok:' || p_client_token)
     AND d.blocked_at IS NULL AND s.closed_at IS NULL AND s.locked_at IS NULL
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._vip_qr_client(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_qr_client(text) TO service_role;

-- Commander depuis la table : toujours « à relire » (status pending, source client_qr). Carte visible au client seulement,
-- 1 à 20 par ligne, 20 lignes, prix relus en base. Au plus 1 commande par appareil et par minute, 12 par table et par heure.
-- p_items = [{menu_item_id, quantity}]. Rend {ok, order_id} ou {ok:false, reason}.
CREATE OR REPLACE FUNCTION public.vip_qr_order(p_client_token text, p_items jsonb, p_first_name text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  c record;
  r public.table_reservations%ROWTYPE;
  v_scope record;
  v_club text;
  v_it jsonb;
  v_m record;
  v_qty int;
  v_total numeric := 0;
  v_order uuid;
  v_name text;
BEGIN
  SELECT * INTO c FROM public._vip_qr_client(p_client_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'session_closed'); END IF;
  IF NOT public._vip_qr_ordering_open(c.event_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'ordering_closed'); END IF;
  SELECT * INTO r FROM public.table_reservations WHERE id = c.reservation_id;
  IF r.status NOT IN ('paid', 'confirmed') OR COALESCE(r.vip_status, 'waiting') <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'table_not_open');
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 20 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_items');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('vip_qr_order:' || c.session_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.vip_activity a
              WHERE a.reservation_id = c.reservation_id AND a.kind = 'order_client'
                AND a.detail->>'device' = left(c.device_hash, 12) AND a.created_at > now() - interval '1 minute')
     OR (SELECT count(*) FROM public.vip_table_orders o
          WHERE o.table_session_id = c.session_id AND o.source = 'client_qr' AND o.created_at > now() - interval '1 hour') >= 12 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many_orders');
  END IF;

  SELECT * INTO v_scope FROM public._table_menu_scope(c.event_id);
  SELECT COALESCE(e.venue_id, e.partner_venue_id) INTO v_club FROM public.events e WHERE e.id = c.event_id;
  FOR v_it IN SELECT e FROM jsonb_array_elements(p_items) e LOOP
    SELECT m.id, m.price INTO v_m FROM public.vip_menu_items m
      LEFT JOIN public.venues vn ON vn.id = m.venue_id
     WHERE m.id = CASE WHEN v_it->>'menu_item_id' ~* '^[0-9a-f-]{36}$' THEN (v_it->>'menu_item_id')::uuid END
       AND m.is_active AND NOT m.hidden_from_clients
       AND ((v_scope.venue_id IS NOT NULL AND m.venue_id = v_scope.venue_id AND vn.vip_menu_visibility IS DISTINCT FROM 'hidden')
         OR (v_scope.event_id IS NOT NULL AND m.event_id = v_scope.event_id));
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'item_unavailable'); END IF;
    v_qty := CASE WHEN v_it->>'quantity' ~ '^[0-9]{1,2}$' THEN (v_it->>'quantity')::int ELSE 0 END;
    IF v_qty NOT BETWEEN 1 AND 20 THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_quantity'); END IF;
    v_total := v_total + COALESCE(v_m.price, 0) * v_qty;
  END LOOP;

  v_name := COALESCE(NULLIF(left(btrim(COALESCE(p_first_name, '')), 40), ''), c.first_name);
  INSERT INTO public.vip_table_orders (table_reservation_id, venue_id, event_id, user_id, status, total_amount, notes,
                                       source, client_first_name, table_session_id)
  VALUES (r.id, v_club, c.event_id, NULL, 'pending', v_total, NULLIF(left(btrim(COALESCE(p_note, '')), 200), ''),
          'client_qr', v_name, c.session_id)
  RETURNING id INTO v_order;
  FOR v_it IN SELECT e FROM jsonb_array_elements(p_items) e LOOP
    SELECT m.id, m.price INTO v_m FROM public.vip_menu_items m WHERE m.id = (v_it->>'menu_item_id')::uuid;
    INSERT INTO public.vip_table_order_items (order_id, menu_item_id, quantity, unit_price, is_included)
    VALUES (v_order, v_m.id, (v_it->>'quantity')::int, COALESCE(v_m.price, 0), COALESCE(v_m.price, 0) = 0);
  END LOOP;
  IF v_name IS NOT NULL THEN
    UPDATE public.vip_table_session_devices SET first_name = v_name WHERE session_id = c.session_id AND device_hash = c.device_hash;
  END IF;
  PERFORM public._vip_log(c.event_id, 'order_client', 'client', r.id, NULL, v_order,
                          jsonb_build_object('device', left(c.device_hash, 12), 'total', v_total), v_name);
  RETURN jsonb_build_object('ok', true, 'order_id', v_order, 'status', 'pending');
END;
$$;
REVOKE ALL ON FUNCTION public.vip_qr_order(text, jsonb, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vip_qr_order(text, jsonb, text, text) TO anon, authenticated, service_role;

-- Appeler le serveur (call) ou demander l'addition (bill). Une demande ouverte par table et par type : la redemander rend
-- la même. Après une demande close, 60 s avant la suivante.
CREATE OR REPLACE FUNCTION public.vip_qr_request(p_client_token text, p_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  c record;
  v_id uuid;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('call', 'bill') THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_kind'); END IF;
  SELECT * INTO c FROM public._vip_qr_client(p_client_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'session_closed'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('vip_qr_request:' || c.reservation_id::text || ':' || p_kind, 0));
  SELECT id INTO v_id FROM public.vip_table_requests
   WHERE reservation_id = c.reservation_id AND kind = p_kind AND status IN ('open', 'ack');
  IF v_id IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'request_id', v_id, 'already', true); END IF;
  IF EXISTS (SELECT 1 FROM public.vip_table_requests WHERE reservation_id = c.reservation_id AND kind = p_kind
               AND created_at > now() - interval '60 seconds') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_soon');
  END IF;
  INSERT INTO public.vip_table_requests (event_id, reservation_id, session_id, table_id, kind, source, client_first_name)
  VALUES (c.event_id, c.reservation_id, c.session_id, c.table_id, p_kind, 'client_qr', c.first_name)
  RETURNING id INTO v_id;
  PERFORM public._vip_log(c.event_id, p_kind, 'client', c.reservation_id, c.table_id, NULL, '{}'::jsonb, c.first_name);
  RETURN jsonb_build_object('ok', true, 'request_id', v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_qr_request(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vip_qr_request(text, text) TO anon, authenticated, service_role;

-- Ce que voit le client connecté par code : sa table, son prénom, le crédit restant (included_left > 0, sinon null : jamais
-- un cumul), l'état de SES commandes (sans montant), les demandes ouvertes.
CREATE OR REPLACE FUNCTION public.vip_qr_status(p_client_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  c record;
  r record;
  v_left numeric;
BEGIN
  SELECT * INTO c FROM public._vip_qr_client(p_client_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'session_closed'); END IF;
  SELECT tr.total_price, tr.vip_status INTO r FROM public.table_reservations tr WHERE tr.id = c.reservation_id;
  v_left := COALESCE(r.total_price, 0)
          - COALESCE((SELECT sum(total_price) FROM public.vip_consumptions WHERE table_reservation_id = c.reservation_id), 0);
  RETURN jsonb_build_object(
    'ok', true,
    'first_name', c.first_name,
    'table_label', public._vip_table_label(c.event_id, c.table_id),
    'table_open', r.vip_status = 'active',
    'included_left', CASE WHEN v_left > 0 THEN round(v_left, 2) END,
    'orders', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', o.id, 'status', o.status, 'created_at', o.created_at,
                 'items', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', m.name, 'quantity', i.quantity)), '[]'::jsonb)
                             FROM public.vip_table_order_items i LEFT JOIN public.vip_menu_items m ON m.id = i.menu_item_id
                            WHERE i.order_id = o.id)) ORDER BY o.created_at DESC)
                  FROM public.vip_table_orders o
                 WHERE o.table_session_id = c.session_id AND o.source = 'client_qr'), '[]'::jsonb),
    'requests', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', q.kind, 'status', q.status))
                            FROM public.vip_table_requests q
                           WHERE q.reservation_id = c.reservation_id AND q.status IN ('open', 'ack')), '[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_qr_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vip_qr_status(text) TO anon, authenticated, service_role;
