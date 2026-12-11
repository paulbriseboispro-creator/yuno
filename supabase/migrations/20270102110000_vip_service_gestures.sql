-- Refonte Tables VIP, socle (2/4) : la soirée en service.
-- Contrat : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md. ADDITIVE, à jouer APRÈS 20270101100000 (S1).
--
-- 1. Carte : `vip_menu_items.hidden_from_clients` (« cachée aux clients » : le serveur la voit toujours) ; get_table_menu et
--    table_preorder_check la respectent (remplacement ciblé sur la définition vivante). Réglage « Commande par le QR de la
--    table » : venues.vip_qr_ordering_enabled (club), events.vip_qr_ordering_enabled (soirée sans club ; NULL = club).
-- 2. Commandes : valeur `refused` ajoutée, `source` (client_qr | server | preorder | console), traces de refus / annulation /
--    livraison, prénom du client QR, session de table. Les valeurs et RPC d'avant ne changent pas.
-- 3. `vip_gestures` : journal d'idempotence des gestes (même request_id = même réponse).
-- 4. `vip_activity` : fil de la soirée (qui a fait quoi), temps réel, écrit par les gestes et par trois triggers
--    (arrivée à la porte, placement, annulation).
-- 5. `vip_table_sessions` (+ appareils) : code à 3 chiffres créé à l'installation, mort à la libération.
-- 6. `vip_table_requests` : appel du serveur, demande d'addition.
-- 7. `vip_host_sections` : les catégories qu'un serveur a en charge ce soir (« Mes tables »).
-- 8. Gestes du serveur, une RPC atomique et rejouable chacun (constats C7 / C8 de l'analyse du 08/12).

-- Remplacement ciblé sur la définition VIVANTE : échoue si un texte attendu manque (jamais une vieille copie rejouée).
CREATE OR REPLACE FUNCTION pg_temp.vip_patch(p_fn regprocedure, p_pairs text[])
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text := pg_get_functiondef(p_fn);
  i int;
BEGIN
  FOR i IN 1 .. array_length(p_pairs, 1) BY 2 LOOP
    IF position(p_pairs[i] IN v_def) = 0 THEN
      RAISE EXCEPTION 'vip_patch: texte introuvable dans % : %', p_fn, left(p_pairs[i], 80);
    END IF;
    v_def := replace(v_def, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v_def;
END;
$$;

-- ── 1. Carte et réglages ───────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.vip_menu_items ADD COLUMN IF NOT EXISTS hidden_from_clients boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.vip_menu_items.hidden_from_clients IS
  'Cachée au client (page de réservation, QR de table, précommande). Le serveur VIP la voit et la sert toujours.';

SELECT pg_temp.vip_patch('public.get_table_menu(uuid)'::regprocedure, ARRAY[
  '      ON m.is_active', '      ON m.is_active AND NOT m.hidden_from_clients']);
SELECT pg_temp.vip_patch('public.table_preorder_check(uuid, jsonb)'::regprocedure, ARRAY[
  'WHERE m.id = v_in.id AND m.is_active', 'WHERE m.id = v_in.id AND m.is_active AND NOT m.hidden_from_clients']);

ALTER TABLE public.venues ADD COLUMN IF NOT EXISTS vip_qr_ordering_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS vip_qr_ordering_enabled boolean;
COMMENT ON COLUMN public.events.vip_qr_ordering_enabled IS
  'Commande par le QR de table pour une soirée SANS club. NULL = réglage du club de la soirée.';

-- Commande par QR ouverte pour une soirée : club (hôte, sinon partenaire) → son réglage ; sinon celui de la soirée.
CREATE OR REPLACE FUNCTION public._vip_qr_ordering_open(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    CASE WHEN COALESCE(e.venue_id, e.partner_venue_id) IS NOT NULL
         THEN (SELECT v.vip_qr_ordering_enabled FROM public.venues v WHERE v.id = COALESCE(e.venue_id, e.partner_venue_id))
         ELSE e.vip_qr_ordering_enabled END, false)
    FROM public.events e WHERE e.id = p_event_id;
$$;
REVOKE ALL ON FUNCTION public._vip_qr_ordering_open(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_qr_ordering_open(uuid) TO service_role;

-- Les trois interrupteurs de « Carte des bouteilles ». Club : p_venue_id ; soirée sans club : p_event_id (la visibilité et
-- la précommande d'une soirée sans club n'ont pas de réglage : seule la commande par QR s'écrit). NULL = inchangé.
CREATE OR REPLACE FUNCTION public.vip_set_menu_settings(
  p_venue_id text, p_event_id uuid, p_show_menu boolean DEFAULT NULL, p_preorder boolean DEFAULT NULL, p_qr_ordering boolean DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT public._vip_can_manage(v_uid, p_venue_id, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF p_venue_id IS NOT NULL THEN
    UPDATE public.venues
       SET vip_menu_visibility = CASE WHEN p_show_menu IS NULL THEN vip_menu_visibility
                                      WHEN p_show_menu THEN CASE WHEN vip_menu_visibility = 'hidden' THEN 'visible' ELSE vip_menu_visibility END
                                      ELSE 'hidden' END,
           vip_preorder_enabled = COALESCE(p_preorder, vip_preorder_enabled),
           vip_qr_ordering_enabled = COALESCE(p_qr_ordering, vip_qr_ordering_enabled)
     WHERE id = p_venue_id;
    RETURN (SELECT jsonb_build_object('show_menu', vip_menu_visibility IS DISTINCT FROM 'hidden',
                                      'menu_visibility', vip_menu_visibility,
                                      'preorder', vip_preorder_enabled, 'qr_ordering', vip_qr_ordering_enabled)
              FROM public.venues WHERE id = p_venue_id);
  END IF;
  UPDATE public.events SET vip_qr_ordering_enabled = COALESCE(p_qr_ordering, vip_qr_ordering_enabled) WHERE id = p_event_id;
  RETURN jsonb_build_object('qr_ordering', public._vip_qr_ordering_open(p_event_id));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_menu_settings(text, uuid, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_menu_settings(text, uuid, boolean, boolean, boolean) TO authenticated, service_role;

-- ── 2. Commandes ──────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.vip_table_orders DROP CONSTRAINT IF EXISTS vip_table_orders_status_check;
ALTER TABLE public.vip_table_orders ADD CONSTRAINT vip_table_orders_status_check
  CHECK (status = ANY (ARRAY['preorder', 'pending', 'confirmed', 'preparing', 'served', 'cancelled', 'refused']));
ALTER TABLE public.vip_table_orders
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS client_first_name text,
  ADD COLUMN IF NOT EXISTS table_session_id uuid,
  ADD COLUMN IF NOT EXISTS refused_at timestamptz,
  ADD COLUMN IF NOT EXISTS refused_by uuid,
  ADD COLUMN IF NOT EXISTS refused_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid,
  ADD COLUMN IF NOT EXISTS delivered_by uuid;
ALTER TABLE public.vip_table_orders DROP CONSTRAINT IF EXISTS vip_table_orders_source_check;
ALTER TABLE public.vip_table_orders ADD CONSTRAINT vip_table_orders_source_check
  CHECK (source IS NULL OR source = ANY (ARRAY['client_qr', 'server', 'preorder', 'console']));
ALTER TABLE public.vip_table_orders DROP CONSTRAINT IF EXISTS vip_table_orders_texts_check;
ALTER TABLE public.vip_table_orders ADD CONSTRAINT vip_table_orders_texts_check
  CHECK ((client_first_name IS NULL OR char_length(client_first_name) <= 40)
     AND (refused_reason IS NULL OR char_length(refused_reason) <= 200));

-- Source par défaut, pour TOUS les écrivains (précommande, ancienne page client, personnel).
CREATE OR REPLACE FUNCTION public.vip_table_orders_set_source()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.source IS NULL THEN
    NEW.source := CASE WHEN NEW.status = 'preorder' THEN 'preorder'
                       WHEN NEW.user_id IS NOT NULL THEN 'client_qr'
                       ELSE 'server' END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_table_orders_set_source() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_vip_table_orders_set_source ON public.vip_table_orders;
CREATE TRIGGER trg_vip_table_orders_set_source BEFORE INSERT ON public.vip_table_orders
  FOR EACH ROW EXECUTE FUNCTION public.vip_table_orders_set_source();

-- ── 3. Idempotence des gestes ──────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_gestures (
  request_id uuid PRIMARY KEY,
  user_id    uuid,
  kind       text NOT NULL,
  result     jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.vip_gestures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_gestures FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public._vip_gesture_begin(p_request_id uuid, p_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev public.vip_gestures%ROWTYPE;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'request_id_required' USING ERRCODE = '22023';
  END IF;
  -- Deux envois simultanés du même geste : le second attend le premier.
  PERFORM pg_advisory_xact_lock(hashtextextended('vip_gesture:' || p_request_id::text, 0));
  SELECT * INTO v_prev FROM public.vip_gestures WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_prev.kind <> p_kind OR v_prev.user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'request_id_reused' USING ERRCODE = '22023';
    END IF;
    RETURN v_prev.result || jsonb_build_object('replayed', true);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_gesture_begin(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_gesture_begin(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public._vip_gesture_end(p_request_id uuid, p_kind text, p_result jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM public.vip_gestures WHERE created_at < now() - interval '7 days';
  INSERT INTO public.vip_gestures (request_id, user_id, kind, result) VALUES (p_request_id, auth.uid(), p_kind, p_result);
  RETURN p_result;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_gesture_end(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_gesture_end(uuid, text, jsonb) TO service_role;

-- ── 4. Fil d'activité ─────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_activity (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  actor_user_id  uuid,
  actor_role     text NOT NULL CHECK (actor_role IN ('staff', 'door', 'console', 'client', 'system')),
  actor_name     text,
  kind           text NOT NULL CHECK (char_length(kind) <= 40),
  reservation_id uuid REFERENCES public.table_reservations(id) ON DELETE CASCADE,
  table_id       text,
  table_label    text,
  guest_name     text,
  order_id       uuid REFERENCES public.vip_table_orders(id) ON DELETE SET NULL,
  detail         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vip_activity_event ON public.vip_activity (event_id, created_at DESC);
ALTER TABLE public.vip_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_activity FROM anon;
GRANT SELECT ON public.vip_activity TO authenticated;
DROP POLICY IF EXISTS "VIP staff read night activity" ON public.vip_activity;
CREATE POLICY "VIP staff read night activity" ON public.vip_activity FOR SELECT TO authenticated
  USING (public.vip_can_read_event(event_id));

-- Libellé d'une table (numéro, sinon nom) dans le plan vivant de la soirée.
CREATE OR REPLACE FUNCTION public._vip_table_label(p_event_id uuid, p_table_id text)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(NULLIF(t->>'number', ''), t->>'name')
    FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
   WHERE t->>'id' = p_table_id LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._vip_table_label(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_table_label(uuid, text) TO service_role;

-- « Thomas S. » : prénom + initiale du nom, jamais l'e-mail ni le téléphone.
CREATE OR REPLACE FUNCTION public._vip_short_name(p_first text, p_last text, p_full text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN NULLIF(btrim(p_first), '') IS NOT NULL
      THEN btrim(p_first) || COALESCE(' ' || upper(left(NULLIF(btrim(p_last), ''), 1)) || '.', '')
    WHEN NULLIF(btrim(p_full), '') IS NOT NULL
      THEN split_part(btrim(p_full), ' ', 1)
           || COALESCE(' ' || upper(left(NULLIF(split_part(btrim(p_full), ' ', 2), ''), 1)) || '.', '')
    ELSE NULL END;
$$;
REVOKE ALL ON FUNCTION public._vip_short_name(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._vip_short_name(text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._vip_log(
  p_event_id uuid, p_kind text, p_actor_role text, p_reservation_id uuid, p_table_id text,
  p_order_id uuid DEFAULT NULL, p_detail jsonb DEFAULT '{}'::jsonb, p_actor_name text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := p_actor_name;
  v_guest text;
  v_table text := p_table_id;
BEGIN
  IF v_actor IS NULL AND v_uid IS NOT NULL AND p_actor_role <> 'client' THEN
    SELECT COALESCE(NULLIF(btrim(staff_display_name), ''), NULLIF(btrim(first_name), ''))
      INTO v_actor FROM public.profiles WHERE id = v_uid;
  END IF;
  IF p_reservation_id IS NOT NULL THEN
    SELECT public._vip_short_name(guest_first_name, guest_last_name, full_name), COALESCE(v_table, assigned_table_id::text)
      INTO v_guest, v_table
      FROM public.table_reservations WHERE id = p_reservation_id;
  END IF;
  INSERT INTO public.vip_activity (event_id, actor_user_id, actor_role, actor_name, kind, reservation_id, table_id,
                                   table_label, guest_name, order_id, detail)
  VALUES (p_event_id, CASE WHEN p_actor_role = 'client' THEN NULL ELSE v_uid END, p_actor_role, left(v_actor, 60), p_kind,
          p_reservation_id, v_table, CASE WHEN v_table IS NOT NULL THEN public._vip_table_label(p_event_id, v_table) END,
          v_guest, p_order_id, COALESCE(p_detail, '{}'::jsonb));
EXCEPTION WHEN OTHERS THEN
  -- Le fil est une trace : il ne fait jamais échouer le geste qu'il raconte.
  RAISE WARNING 'vip_log: %', SQLERRM;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_log(uuid, text, text, uuid, text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_log(uuid, text, text, uuid, text, uuid, jsonb, text) TO service_role;

-- ── 5. Sessions de table et code à 3 chiffres ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_table_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id        uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  reservation_id  uuid NOT NULL REFERENCES public.table_reservations(id) ON DELETE CASCADE,
  table_id        text NOT NULL,
  code            text NOT NULL CHECK (code ~ '^[0-9]{3}$'),
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_at       timestamptz,
  opened_by       uuid,
  opened_at       timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz,
  closed_reason   text CHECK (closed_reason IS NULL OR closed_reason IN ('finished', 'renewed', 'moved', 'cancelled', 'no_show'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_table_sessions_open_table ON public.vip_table_sessions (event_id, table_id) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_table_sessions_open_resa ON public.vip_table_sessions (reservation_id) WHERE closed_at IS NULL;
ALTER TABLE public.vip_table_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_table_sessions FROM anon;
GRANT SELECT ON public.vip_table_sessions TO authenticated;
DROP POLICY IF EXISTS "VIP staff read table sessions" ON public.vip_table_sessions;
CREATE POLICY "VIP staff read table sessions" ON public.vip_table_sessions FOR SELECT TO authenticated
  USING (public.vip_can_read_event(event_id));
ALTER TABLE public.vip_table_orders DROP CONSTRAINT IF EXISTS vip_table_orders_session_fkey;
ALTER TABLE public.vip_table_orders ADD CONSTRAINT vip_table_orders_session_fkey
  FOREIGN KEY (table_session_id) REFERENCES public.vip_table_sessions(id) ON DELETE SET NULL;

-- Un appareil du client sur une session (empreinte hachée côté serveur, jeton client haché). 3 erreurs = appareil bloqué.
CREATE TABLE IF NOT EXISTS public.vip_table_session_devices (
  session_id   uuid NOT NULL REFERENCES public.vip_table_sessions(id) ON DELETE CASCADE,
  device_hash  text NOT NULL,
  failures     integer NOT NULL DEFAULT 0,
  blocked_at   timestamptz,
  token_hash   text UNIQUE,
  first_name   text CHECK (first_name IS NULL OR char_length(first_name) <= 40),
  verified_at  timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, device_hash)
);
ALTER TABLE public.vip_table_session_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_table_session_devices FROM anon, authenticated;

-- Ouvre la session d'une réservation installée (ferme d'abord une session restée ouverte sur la même table).
CREATE OR REPLACE FUNCTION public._vip_open_session(p_reservation_id uuid, p_reason_for_old text DEFAULT 'moved')
RETURNS public.vip_table_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r public.table_reservations%ROWTYPE;
  v_s public.vip_table_sessions%ROWTYPE;
  v_code text;
  i int := 0;
BEGIN
  SELECT * INTO r FROM public.table_reservations WHERE id = p_reservation_id;
  SELECT * INTO v_s FROM public.vip_table_sessions WHERE reservation_id = p_reservation_id AND closed_at IS NULL;
  IF FOUND AND v_s.table_id = r.assigned_table_id::text THEN
    RETURN v_s;
  END IF;
  UPDATE public.vip_table_sessions SET closed_at = now(), closed_reason = p_reason_for_old
   WHERE closed_at IS NULL AND (reservation_id = p_reservation_id
                                OR (event_id = r.event_id AND table_id = r.assigned_table_id::text));
  LOOP
    v_code := lpad((floor(random() * 900) + 100)::int::text, 3, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.vip_table_sessions
                           WHERE event_id = r.event_id AND closed_at IS NULL AND code = v_code);
    i := i + 1;
    EXIT WHEN i > 50;
  END LOOP;
  INSERT INTO public.vip_table_sessions (event_id, reservation_id, table_id, code, opened_by)
  VALUES (r.event_id, r.id, r.assigned_table_id::text, v_code, auth.uid())
  RETURNING * INTO v_s;
  RETURN v_s;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_open_session(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_open_session(uuid, text) TO service_role;

-- ── 6. Appels et additions ────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_table_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES public.table_reservations(id) ON DELETE CASCADE,
  session_id     uuid REFERENCES public.vip_table_sessions(id) ON DELETE SET NULL,
  table_id       text,
  kind           text NOT NULL CHECK (kind IN ('call', 'bill')),
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ack', 'done', 'cancelled')),
  source         text NOT NULL DEFAULT 'client_qr' CHECK (source IN ('client_qr', 'server')),
  client_first_name text CHECK (client_first_name IS NULL OR char_length(client_first_name) <= 40),
  created_at     timestamptz NOT NULL DEFAULT now(),
  ack_by         uuid,
  ack_at         timestamptz,
  done_by        uuid,
  done_at        timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_table_requests_open ON public.vip_table_requests (reservation_id, kind)
  WHERE status IN ('open', 'ack');
CREATE INDEX IF NOT EXISTS idx_vip_table_requests_event ON public.vip_table_requests (event_id, created_at DESC);
ALTER TABLE public.vip_table_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_table_requests FROM anon;
GRANT SELECT ON public.vip_table_requests TO authenticated;
DROP POLICY IF EXISTS "VIP staff read table requests" ON public.vip_table_requests;
CREATE POLICY "VIP staff read table requests" ON public.vip_table_requests FOR SELECT TO authenticated
  USING (public.vip_can_read_event(event_id));

-- ── 7. Les catégories d'un serveur ce soir ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_host_sections (
  event_id   uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  zone_ids   uuid[] NOT NULL DEFAULT '{}',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
ALTER TABLE public.vip_host_sections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_host_sections FROM anon;
GRANT SELECT ON public.vip_host_sections TO authenticated;
DROP POLICY IF EXISTS "VIP staff read host sections" ON public.vip_host_sections;
CREATE POLICY "VIP staff read host sections" ON public.vip_host_sections FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.vip_can_read_event(event_id));

-- Le serveur règle ses propres catégories ; un gérant de la soirée règle celles de n'importe quel serveur.
CREATE OR REPLACE FUNCTION public.vip_set_host_sections(p_event_id uuid, p_user_id uuid, p_zone_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF NOT ((p_user_id = v_uid AND public._can_manage_table_reservation(v_uid, p_event_id, NULL, true))
          OR public._can_manage_table_reservation(v_uid, p_event_id, NULL, false)) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(array_length(p_zone_ids, 1), 0) > 50 THEN RAISE EXCEPTION 'vip_sections_invalid' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.vip_host_sections (event_id, user_id, zone_ids, updated_by)
  VALUES (p_event_id, p_user_id, COALESCE(p_zone_ids, '{}'), v_uid)
  ON CONFLICT (event_id, user_id) DO UPDATE SET zone_ids = EXCLUDED.zone_ids, updated_by = v_uid, updated_at = now();
  RETURN jsonb_build_object('event_id', p_event_id, 'user_id', p_user_id, 'zone_ids', to_jsonb(COALESCE(p_zone_ids, '{}')));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_host_sections(uuid, uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_host_sections(uuid, uuid, uuid[]) TO authenticated, service_role;

-- ── Triggers du fil : porte, placement, annulation ; la session suit la table ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.vip_reservation_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.entry_scanned AND NOT COALESCE(OLD.entry_scanned, false) THEN
    PERFORM public._vip_log(NEW.event_id, 'door_arrived', 'door', NEW.id, NULL);
  END IF;
  IF NEW.assigned_table_id IS DISTINCT FROM OLD.assigned_table_id THEN
    PERFORM public._vip_log(NEW.event_id,
      CASE WHEN NEW.assigned_table_id IS NULL THEN 'unplaced' WHEN OLD.assigned_table_id IS NULL THEN 'placed' ELSE 'moved' END,
      CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'staff' END, NEW.id, NEW.assigned_table_id::text,
      NULL, jsonb_build_object('from', OLD.assigned_table_id,
                               'from_label', public._vip_table_label(NEW.event_id, OLD.assigned_table_id::text)));
    -- Un client installé qui change de table garde son code : la session suit la table.
    IF NEW.assigned_table_id IS NOT NULL THEN
      UPDATE public.vip_table_sessions SET table_id = NEW.assigned_table_id::text
       WHERE reservation_id = NEW.id AND closed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.vip_table_sessions o
                          WHERE o.event_id = NEW.event_id AND o.closed_at IS NULL
                            AND o.table_id = NEW.assigned_table_id::text AND o.reservation_id <> NEW.id);
    END IF;
  END IF;
  IF NEW.status IN ('refunded', 'cancelled') AND OLD.status NOT IN ('refunded', 'cancelled') THEN
    PERFORM public._vip_log(NEW.event_id, 'cancelled', CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'console' END, NEW.id, NULL);
    UPDATE public.vip_table_sessions SET closed_at = now(), closed_reason = 'cancelled'
     WHERE reservation_id = NEW.id AND closed_at IS NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'vip_reservation_activity: %', SQLERRM;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_reservation_activity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_vip_reservation_activity ON public.table_reservations;
CREATE TRIGGER trg_vip_reservation_activity
  AFTER UPDATE OF entry_scanned, assigned_table_id, status ON public.table_reservations
  FOR EACH ROW EXECUTE FUNCTION public.vip_reservation_activity();

-- ── 8. Gestes du serveur ──────────────────────────────────────────────────────────────────────────────────────────────
-- Toutes : p_request_id obligatoire (même id = même réponse, `replayed: true`), porte _can_manage_table_reservation (club de
-- la zone / de la soirée, serveur VIP d'organisateur S1, gérants), fil d'activité. Erreurs stables (codes SQLSTATE) :
--   not_allowed 42501 · reservation_not_found P0002 · reservation_not_active YU008 · table_required 22023 ·
--   order_not_found P0002 · order_state:<statut> YU010 · orders_open:<n> YU011 · request_id_required 22023.

CREATE OR REPLACE FUNCTION public._vip_lock_reservation(p_reservation_id uuid, p_allow_host boolean DEFAULT true)
RETURNS public.table_reservations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r public.table_reservations%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.table_reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'reservation_not_found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public._can_manage_table_reservation(auth.uid(), r.event_id, r.zone_id, p_allow_host) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_lock_reservation(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_lock_reservation(uuid, boolean) TO service_role;

-- Installer : table (placement par la règle D2 / D3 si p_table_id change), client installé, précommandes « à livrer »,
-- code de table créé. Rend {reservation_id, table_id, table_label, code, session_id}.
CREATE OR REPLACE FUNCTION public.vip_install_table(
  p_reservation_id uuid, p_request_id uuid, p_table_id text DEFAULT NULL,
  p_adjustment text DEFAULT NULL, p_adjustment_amount numeric DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_s public.vip_table_sessions%ROWTYPE;
  v_n int;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'install');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF p_table_id IS NOT NULL AND r.assigned_table_id::text IS DISTINCT FROM p_table_id THEN
    PERFORM public.vip_set_table_placement(p_reservation_id, 'assign', p_table_id, p_adjustment, p_adjustment_amount, NULL);
    SELECT * INTO r FROM public.table_reservations WHERE id = p_reservation_id FOR UPDATE;
  END IF;
  IF r.status NOT IN ('paid', 'confirmed') OR COALESCE(r.vip_status, 'waiting') IN ('finished', 'no_show', 'denied') THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  IF r.assigned_table_id IS NULL THEN
    RAISE EXCEPTION 'table_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.table_reservations
     SET vip_status = 'active',
         checked_in_at = COALESCE(checked_in_at, now()),
         placed_at = COALESCE(placed_at, now()),
         placed_by = COALESCE(placed_by, auth.uid())
   WHERE id = r.id;
  UPDATE public.vip_table_orders
     SET status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid()
   WHERE table_reservation_id = r.id AND status = 'preorder';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_s := public._vip_open_session(r.id);

  PERFORM public._vip_log(r.event_id, 'installed', 'staff', r.id, r.assigned_table_id::text, NULL,
                          jsonb_build_object('preorders', v_n));
  v_res := jsonb_build_object('reservation_id', r.id, 'table_id', r.assigned_table_id,
                              'table_label', public._vip_table_label(r.event_id, r.assigned_table_id::text),
                              'session_id', v_s.id, 'code', v_s.code, 'preorders_to_deliver', v_n);
  RETURN public._vip_gesture_end(p_request_id, 'install', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_install_table(uuid, uuid, text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_install_table(uuid, uuid, text, text, numeric) TO authenticated, service_role;

-- Arrivé (à la main, sans QR) : n'écrit que checked_in_at, jamais le compteur de la porte.
CREATE OR REPLACE FUNCTION public.vip_mark_arrived(p_reservation_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'arrived');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF r.status NOT IN ('paid', 'confirmed') OR COALESCE(r.vip_status, 'waiting') <> 'waiting' THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  IF r.checked_in_at IS NULL THEN
    UPDATE public.table_reservations SET checked_in_at = now() WHERE id = r.id;
    PERFORM public._vip_log(r.event_id, 'arrived', 'staff', r.id, NULL);
  END IF;
  v_res := jsonb_build_object('reservation_id', r.id, 'checked_in_at', COALESCE(r.checked_in_at, now()));
  RETURN public._vip_gesture_end(p_request_id, 'arrived', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_mark_arrived(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_mark_arrived(uuid, uuid) TO authenticated, service_role;

-- Absent : seulement un client attendu, ni arrivé ni entré (sinon : reservation_not_active).
CREATE OR REPLACE FUNCTION public.vip_mark_no_show(p_reservation_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'no_show');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF r.status NOT IN ('paid', 'confirmed') OR COALESCE(r.vip_status, 'waiting') <> 'waiting'
     OR r.checked_in_at IS NOT NULL OR COALESCE(r.entry_scanned, false) THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  UPDATE public.table_reservations SET vip_status = 'no_show' WHERE id = r.id;
  UPDATE public.vip_table_sessions SET closed_at = now(), closed_reason = 'no_show' WHERE reservation_id = r.id AND closed_at IS NULL;
  PERFORM public._vip_log(r.event_id, 'no_show', 'staff', r.id, NULL);
  v_res := jsonb_build_object('reservation_id', r.id, 'vip_status', 'no_show');
  RETURN public._vip_gesture_end(p_request_id, 'no_show', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_mark_no_show(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_mark_no_show(uuid, uuid) TO authenticated, service_role;

-- Terminer (« Réglé, libérer ») : le code meurt, les appels se ferment. Une commande à relire ou à livrer bloque sauf
-- p_force (elle reste alors telle quelle, visible dans les commandes).
CREATE OR REPLACE FUNCTION public.vip_finish_table(p_reservation_id uuid, p_request_id uuid, p_force boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_open int;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'finish');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF COALESCE(r.vip_status, 'waiting') NOT IN ('active', 'placed') THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  SELECT count(*) INTO v_open FROM public.vip_table_orders
   WHERE table_reservation_id = r.id AND status IN ('pending', 'confirmed', 'preparing');
  IF v_open > 0 AND NOT COALESCE(p_force, false) THEN
    RAISE EXCEPTION 'orders_open:%', v_open USING ERRCODE = 'YU011';
  END IF;
  UPDATE public.table_reservations SET vip_status = 'finished', finished_at = now() WHERE id = r.id;
  UPDATE public.vip_table_sessions SET closed_at = now(), closed_reason = 'finished' WHERE reservation_id = r.id AND closed_at IS NULL;
  UPDATE public.vip_table_requests SET status = 'done', done_at = now(), done_by = auth.uid()
   WHERE reservation_id = r.id AND status IN ('open', 'ack');
  PERFORM public._vip_log(r.event_id, 'finished', 'staff', r.id, NULL, NULL, jsonb_build_object('orders_open', v_open));
  v_res := jsonb_build_object('reservation_id', r.id, 'vip_status', 'finished', 'orders_open', v_open);
  RETURN public._vip_gesture_end(p_request_id, 'finish', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_finish_table(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_finish_table(uuid, uuid, boolean) TO authenticated, service_role;

-- Rouvrir une table terminée par erreur : client réinstallé, NOUVEAU code. Refusé si la table a été redonnée.
CREATE OR REPLACE FUNCTION public.vip_reopen_table(p_reservation_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_s public.vip_table_sessions%ROWTYPE;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'reopen');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF COALESCE(r.vip_status, 'waiting') <> 'finished' OR r.assigned_table_id IS NULL THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(r.event_id::text || ':' || r.assigned_table_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.table_reservations o
              WHERE o.event_id = r.event_id AND o.id <> r.id AND o.assigned_table_id = r.assigned_table_id
                AND public._table_resa_holds(o.status, o.created_at)
                AND COALESCE(o.vip_status, 'waiting') IN ('waiting', 'placed', 'active')) THEN
    RAISE EXCEPTION 'table_taken' USING ERRCODE = 'YU007';
  END IF;
  UPDATE public.table_reservations SET vip_status = 'active', finished_at = NULL WHERE id = r.id;
  v_s := public._vip_open_session(r.id, 'renewed');
  PERFORM public._vip_log(r.event_id, 'reopened', 'staff', r.id, NULL);
  v_res := jsonb_build_object('reservation_id', r.id, 'session_id', v_s.id, 'code', v_s.code);
  RETURN public._vip_gesture_end(p_request_id, 'reopen', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_reopen_table(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_reopen_table(uuid, uuid) TO authenticated, service_role;

-- Nouveau code pour une table (code dit à la mauvaise personne, code fermé après trop d'erreurs).
CREATE OR REPLACE FUNCTION public.vip_regenerate_table_code(p_reservation_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_s public.vip_table_sessions%ROWTYPE;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'new_code');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF COALESCE(r.vip_status, 'waiting') <> 'active' OR r.assigned_table_id IS NULL THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  UPDATE public.vip_table_sessions SET closed_at = now(), closed_reason = 'renewed' WHERE reservation_id = r.id AND closed_at IS NULL;
  v_s := public._vip_open_session(r.id, 'renewed');
  PERFORM public._vip_log(r.event_id, 'code_renewed', 'staff', r.id, NULL);
  v_res := jsonb_build_object('reservation_id', r.id, 'session_id', v_s.id, 'code', v_s.code);
  RETURN public._vip_gesture_end(p_request_id, 'new_code', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_regenerate_table_code(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_regenerate_table_code(uuid, uuid) TO authenticated, service_role;

-- Ouvrir une table sans réservation : prénom + nom obligatoires, nombre de personnes, e-mail facultatif. Une réservation
-- manuelle (create_manual_table_reservation, inchangée), installée, avec son code.
CREATE OR REPLACE FUNCTION public.vip_open_walkin(
  p_event_id uuid, p_table_id text, p_first_name text, p_last_name text, p_guest_count integer, p_request_id uuid,
  p_email text DEFAULT NULL, p_phone text DEFAULT NULL, p_zone_id uuid DEFAULT NULL, p_pack_id uuid DEFAULT NULL,
  p_total_price numeric DEFAULT 0, p_minimum_spend numeric DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  v_zone uuid := p_zone_id;
  v_id uuid;
  v_s public.vip_table_sessions%ROWTYPE;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'walkin');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF char_length(btrim(COALESCE(p_first_name, ''))) NOT BETWEEN 1 AND 40
     OR char_length(btrim(COALESCE(p_last_name, ''))) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'vip_walkin_invalid:name' USING ERRCODE = '22023';
  END IF;
  IF p_guest_count IS NULL OR p_guest_count NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'vip_walkin_invalid:guests' USING ERRCODE = '22023';
  END IF;
  IF p_table_id IS NULL OR p_table_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;
  IF v_zone IS NULL THEN
    SELECT NULLIF(t->>'zoneId', '')::uuid INTO v_zone
      FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
     WHERE t->>'id' = p_table_id;
  END IF;
  IF v_zone IS NULL THEN RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009'; END IF;
  IF NOT public._can_manage_table_reservation(auth.uid(), p_event_id, v_zone, true) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;

  v_id := public.create_manual_table_reservation(
    p_event_id, v_zone, btrim(p_first_name) || ' ' || btrim(p_last_name), p_phone, p_email, p_guest_count,
    p_total_price, p_minimum_spend, p_table_id::uuid, NULL, false, false, p_pack_id);
  -- Le nom vit dans full_name (« Prénom Nom ») : les colonnes d'identité restent fermées au serveur
  -- (enforce_vip_host_reservation_columns). Seule l'arrivée, champ de service, s'écrit ici.
  UPDATE public.table_reservations SET vip_status = 'active', checked_in_at = COALESCE(checked_in_at, now()) WHERE id = v_id;
  v_s := public._vip_open_session(v_id);
  PERFORM public._vip_log(p_event_id, 'walkin', 'staff', v_id, p_table_id, NULL, jsonb_build_object('guests', p_guest_count));
  v_res := jsonb_build_object('reservation_id', v_id, 'table_id', p_table_id,
                              'table_label', public._vip_table_label(p_event_id, p_table_id),
                              'session_id', v_s.id, 'code', v_s.code);
  RETURN public._vip_gesture_end(p_request_id, 'walkin', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_open_walkin(uuid, text, text, text, integer, uuid, text, text, uuid, uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_open_walkin(uuid, text, text, text, integer, uuid, text, text, uuid, uuid, numeric, numeric) TO authenticated, service_role;

-- Commande prise par le serveur (relue avec le client) : vip_create_table_order (inchangée, prix de la carte, « à livrer »),
-- marquée source « server ». p_items = [{menu_item_id, quantity, parent_menu_item_id?}].
CREATE OR REPLACE FUNCTION public.vip_take_order(p_reservation_id uuid, p_items jsonb, p_request_id uuid, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_order uuid;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'take_order');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF COALESCE(r.vip_status, 'waiting') <> 'active' THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  v_order := public.vip_create_table_order(p_reservation_id, p_items, p_note, NULL);
  UPDATE public.vip_table_orders
     SET source = 'server',
         table_session_id = (SELECT id FROM public.vip_table_sessions WHERE reservation_id = r.id AND closed_at IS NULL)
   WHERE id = v_order;
  PERFORM public._vip_log(r.event_id, 'order_taken', 'staff', r.id, NULL, v_order,
                          jsonb_build_object('total', (SELECT total_amount FROM public.vip_table_orders WHERE id = v_order)));
  v_res := jsonb_build_object('order_id', v_order, 'status', (SELECT status FROM public.vip_table_orders WHERE id = v_order));
  RETURN public._vip_gesture_end(p_request_id, 'take_order', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_take_order(uuid, jsonb, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_take_order(uuid, jsonb, uuid, text) TO authenticated, service_role;

-- Remplace les lignes d'une commande par p_items (prix et noms relus dans la carte de la soirée, cachés compris :
-- c'est le personnel qui écrit). Interne : la porte est vérifiée par l'appelant.
CREATE OR REPLACE FUNCTION public._vip_replace_order_items(p_order_id uuid, p_event_id uuid, p_items jsonb)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_scope record;
  v_it jsonb;
  v_m record;
  v_qty int;
  v_total numeric := 0;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'vip_order_invalid:items' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_scope FROM public._table_menu_scope(p_event_id);
  DELETE FROM public.vip_table_order_items WHERE order_id = p_order_id;
  FOR v_it IN SELECT e FROM jsonb_array_elements(p_items) e LOOP
    SELECT m.id, m.price INTO v_m FROM public.vip_menu_items m
     WHERE m.id = NULLIF(v_it->>'menu_item_id', '')::uuid AND m.is_active
       AND ((v_scope.venue_id IS NOT NULL AND m.venue_id = v_scope.venue_id)
         OR (v_scope.event_id IS NOT NULL AND m.event_id = v_scope.event_id));
    IF NOT FOUND THEN RAISE EXCEPTION 'vip_order_invalid:item' USING ERRCODE = '22023'; END IF;
    v_qty := COALESCE(NULLIF(v_it->>'quantity', '')::int, 1);
    IF v_qty NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'vip_order_invalid:quantity' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.vip_table_order_items (order_id, menu_item_id, quantity, unit_price, is_included)
    VALUES (p_order_id, v_m.id, v_qty, COALESCE(v_m.price, 0), COALESCE(v_m.price, 0) = 0);
    v_total := v_total + COALESCE(v_m.price, 0) * v_qty;
  END LOOP;
  UPDATE public.vip_table_orders SET total_amount = v_total WHERE id = p_order_id;
  RETURN v_total;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_replace_order_items(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_replace_order_items(uuid, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public._vip_lock_order(p_order_id uuid)
RETURNS public.vip_table_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.vip_table_orders%ROWTYPE;
  v_event uuid;
  v_zone uuid;
BEGIN
  SELECT * INTO o FROM public.vip_table_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT event_id, zone_id INTO v_event, v_zone FROM public.table_reservations WHERE id = o.table_reservation_id;
  IF NOT public._can_manage_table_reservation(auth.uid(), v_event, v_zone, true) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  RETURN o;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_lock_order(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_lock_order(uuid) TO service_role;

-- Accepter une commande à relire (client QR, ancienne page client) : « à livrer ». p_items non NULL = la commande modifiée
-- avec le client (« Relire · modifier »), prix relus dans la carte.
CREATE OR REPLACE FUNCTION public.vip_accept_order(p_order_id uuid, p_request_id uuid, p_items jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  o public.vip_table_orders%ROWTYPE;
  v_event uuid;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'accept_order');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  o := public._vip_lock_order(p_order_id);
  IF o.status NOT IN ('pending', 'preorder') THEN
    RAISE EXCEPTION 'order_state:%', o.status USING ERRCODE = 'YU010';
  END IF;
  SELECT event_id INTO v_event FROM public.table_reservations WHERE id = o.table_reservation_id;
  IF p_items IS NOT NULL THEN
    PERFORM public._vip_replace_order_items(o.id, v_event, p_items);
  END IF;
  UPDATE public.vip_table_orders SET status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid() WHERE id = o.id;
  PERFORM public._vip_log(v_event, 'order_accepted', 'staff', o.table_reservation_id, NULL, o.id,
                          jsonb_build_object('edited', p_items IS NOT NULL,
                                             'total', (SELECT total_amount FROM public.vip_table_orders WHERE id = o.id)));
  v_res := jsonb_build_object('order_id', o.id, 'status', 'confirmed');
  RETURN public._vip_gesture_end(p_request_id, 'accept_order', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_accept_order(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_accept_order(uuid, uuid, jsonb) TO authenticated, service_role;

-- Refuser une commande à relire ou une précommande (rien n'entre au compte).
CREATE OR REPLACE FUNCTION public.vip_refuse_order(p_order_id uuid, p_request_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  o public.vip_table_orders%ROWTYPE;
  v_event uuid;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'refuse_order');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  o := public._vip_lock_order(p_order_id);
  IF o.status NOT IN ('pending', 'preorder') THEN
    RAISE EXCEPTION 'order_state:%', o.status USING ERRCODE = 'YU010';
  END IF;
  SELECT event_id INTO v_event FROM public.table_reservations WHERE id = o.table_reservation_id;
  UPDATE public.vip_table_orders
     SET status = 'refused', refused_at = now(), refused_by = auth.uid(),
         refused_reason = NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '')
   WHERE id = o.id;
  PERFORM public._vip_log(v_event, 'order_refused', 'staff', o.table_reservation_id, NULL, o.id);
  v_res := jsonb_build_object('order_id', o.id, 'status', 'refused');
  RETURN public._vip_gesture_end(p_request_id, 'refuse_order', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_refuse_order(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_refuse_order(uuid, uuid, text) TO authenticated, service_role;

-- Annuler une commande acceptée pas encore livrée.
CREATE OR REPLACE FUNCTION public.vip_cancel_order(p_order_id uuid, p_request_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  o public.vip_table_orders%ROWTYPE;
  v_event uuid;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'cancel_order');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  o := public._vip_lock_order(p_order_id);
  IF o.status NOT IN ('confirmed', 'preparing') THEN
    RAISE EXCEPTION 'order_state:%', o.status USING ERRCODE = 'YU010';
  END IF;
  SELECT event_id INTO v_event FROM public.table_reservations WHERE id = o.table_reservation_id;
  UPDATE public.vip_table_orders
     SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         refused_reason = NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '')
   WHERE id = o.id;
  PERFORM public._vip_log(v_event, 'order_cancelled', 'staff', o.table_reservation_id, NULL, o.id);
  v_res := jsonb_build_object('order_id', o.id, 'status', 'cancelled');
  RETURN public._vip_gesture_end(p_request_id, 'cancel_order', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_cancel_order(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_cancel_order(uuid, uuid, text) TO authenticated, service_role;

-- Livrer : vip_serve_table_order (inchangée : consos au compte de la table), tracée. Une commande à relire doit d'abord
-- être acceptée (order_state:pending).
CREATE OR REPLACE FUNCTION public.vip_deliver_order(p_order_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  o public.vip_table_orders%ROWTYPE;
  v_event uuid;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'deliver_order');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  o := public._vip_lock_order(p_order_id);
  IF o.status NOT IN ('confirmed', 'preparing') THEN
    RAISE EXCEPTION 'order_state:%', o.status USING ERRCODE = 'YU010';
  END IF;
  SELECT event_id INTO v_event FROM public.table_reservations WHERE id = o.table_reservation_id;
  PERFORM public.vip_serve_table_order(o.id);
  UPDATE public.vip_table_orders SET delivered_by = auth.uid() WHERE id = o.id;
  PERFORM public._vip_log(v_event, 'order_delivered', 'staff', o.table_reservation_id, NULL, o.id,
                          jsonb_build_object('total', o.total_amount));
  v_res := jsonb_build_object('order_id', o.id, 'status', 'served');
  RETURN public._vip_gesture_end(p_request_id, 'deliver_order', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_deliver_order(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_deliver_order(uuid, uuid) TO authenticated, service_role;

-- Appel / addition : « J'y vais » (ack) puis « Fait » (done). Le serveur peut aussi ouvrir une demande d'addition lui-même.
CREATE OR REPLACE FUNCTION public.vip_update_request(p_request uuid, p_status text, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  q public.vip_table_requests%ROWTYPE;
  v_zone uuid;
  v_res jsonb;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'request_' || COALESCE(p_status, ''));
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF p_status IS NULL OR p_status NOT IN ('ack', 'done', 'cancelled') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO q FROM public.vip_table_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT zone_id INTO v_zone FROM public.table_reservations WHERE id = q.reservation_id;
  IF NOT public._can_manage_table_reservation(auth.uid(), q.event_id, v_zone, true) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF q.status IN ('done', 'cancelled') THEN
    RETURN public._vip_gesture_end(p_request_id, 'request_' || p_status, jsonb_build_object('request', q.id, 'status', q.status));
  END IF;
  UPDATE public.vip_table_requests
     SET status = p_status,
         ack_by = CASE WHEN p_status = 'ack' THEN auth.uid() ELSE ack_by END,
         ack_at = CASE WHEN p_status = 'ack' THEN now() ELSE ack_at END,
         done_by = CASE WHEN p_status IN ('done', 'cancelled') THEN auth.uid() ELSE done_by END,
         done_at = CASE WHEN p_status IN ('done', 'cancelled') THEN now() ELSE done_at END
   WHERE id = q.id;
  PERFORM public._vip_log(q.event_id, q.kind || '_' || p_status, 'staff', q.reservation_id, NULL);
  v_res := jsonb_build_object('request', q.id, 'status', p_status);
  RETURN public._vip_gesture_end(p_request_id, 'request_' || p_status, v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_update_request(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_update_request(uuid, text, uuid) TO authenticated, service_role;

-- Le fil et les demandes en direct dans la Console et l'app.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'vip_activity') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.vip_activity;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'vip_table_requests') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.vip_table_requests;
    END IF;
  END IF;
END $$;
