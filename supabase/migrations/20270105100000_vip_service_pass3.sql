-- Socle VIP, troisième passe (demandes de vip-app-serveur et vip-reservations, 09/12). Additive, patchs ciblés des
-- définitions VIVANTES (pas de recopie). Contenu :
--   1. vip_tonight : engagement de la réservation AVEC la différence à régler sur place (« commitment ») ;
--   2. moments de service (anniversaire, bouteille à 1 h) : vip_save_moment / vip_set_moment_status, rejouables ;
--   3. « Encaisser » : vip_record_sale, vente à une table OU au comptoir (sans table), montant libre, moyen de paiement,
--      dans le MÊME grand livre (vip_consumptions) ;
--   4. vip_plan_check : deux tables au même numéro refusées à l'enregistrement (les plans existants restent lisibles) ;
--   7. push du serveur VIP (app Pro) : appel du QR, addition, arrivé non installé depuis 10 min, moment dans 10 min.

SET lock_timeout = '3s';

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

-- ── 1. Engagement ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- commitment = prix de la table + différence à régler sur place posée par un déplacement D3 (même règle que tableMoney
-- de l'app : un surclassement offert n'ajoute rien).
SELECT pg_temp.vip_patch('public.vip_tonight(uuid, integer)'::regprocedure, ARRAY[
  '''total_price'', r.total_price, ''minimum_spend'', r.minimum_spend,',
  '''total_price'', r.total_price, ''minimum_spend'', r.minimum_spend,
        ''placement_adjustment_amount'', r.placement_adjustment_amount,
        ''commitment'', round(GREATEST(COALESCE(r.total_price, 0), 0)
                              + CASE WHEN r.placement_adjustment = ''pay_on_site''
                                     THEN GREATEST(COALESCE(r.placement_adjustment_amount, 0), 0) ELSE 0 END, 2),']);

-- ── 2. Moments de service ─────────────────────────────────────────────────────────────────────────────────────────────
-- Un moment appartient à une réservation de la soirée ; mêmes portes que les gestes (_vip_lock_reservation, serveur
-- compris). Rejouables par p_request_id. Fil d'activité : moment_planned / moment_updated / moment_done / moment_cancelled.
CREATE OR REPLACE FUNCTION public._vip_moment_json(m public.vip_service_moments)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object('id', m.id, 'reservation_id', m.table_reservation_id, 'event_id', m.event_id, 'kind', m.kind,
                            'label', m.label, 'scheduled_at', m.scheduled_at, 'status', m.status,
                            'created_at', m.created_at, 'done_at', m.done_at);
$$;
REVOKE ALL ON FUNCTION public._vip_moment_json(public.vip_service_moments) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_moment_json(public.vip_service_moments) TO service_role;

-- Créer (p_moment_id NULL) ou modifier un moment prévu. kind : 1 à 40 caractères (« birthday », « bottle_parade »…).
CREATE OR REPLACE FUNCTION public.vip_save_moment(
  p_reservation_id uuid, p_kind text, p_scheduled_at timestamptz, p_request_id uuid,
  p_label text DEFAULT NULL, p_moment_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  m public.vip_service_moments%ROWTYPE;
  v_venue text;
  v_kind text := btrim(COALESCE(p_kind, ''));
  v_label text := NULLIF(left(btrim(COALESCE(p_label, '')), 120), '');
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'moment_save');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF char_length(v_kind) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'vip_moment_invalid:kind' USING ERRCODE = '22023'; END IF;
  IF p_scheduled_at IS NULL THEN RAISE EXCEPTION 'vip_moment_invalid:time' USING ERRCODE = '22023'; END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF NOT public._vip_resa_live(r.status, r.created_at, r.vip_status) THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  SELECT COALESCE(e.venue_id, e.partner_venue_id) INTO v_venue FROM public.events e WHERE e.id = r.event_id;

  IF p_moment_id IS NULL THEN
    INSERT INTO public.vip_service_moments (venue_id, event_id, table_reservation_id, kind, label, scheduled_at, status, created_by)
    VALUES (v_venue, r.event_id, r.id, v_kind, v_label, p_scheduled_at, 'scheduled', auth.uid())
    RETURNING * INTO m;
    PERFORM public._vip_log(r.event_id, 'moment_planned', 'staff', r.id, r.assigned_table_id::text, NULL,
                            jsonb_build_object('moment_id', m.id, 'kind', v_kind, 'label', v_label, 'scheduled_at', p_scheduled_at));
  ELSE
    SELECT * INTO m FROM public.vip_service_moments WHERE id = p_moment_id FOR UPDATE;
    IF NOT FOUND OR m.table_reservation_id IS DISTINCT FROM r.id THEN
      RAISE EXCEPTION 'vip_moment_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF m.status <> 'scheduled' THEN RAISE EXCEPTION 'vip_moment_state:%', m.status USING ERRCODE = 'YU010'; END IF;
    UPDATE public.vip_service_moments SET kind = v_kind, label = v_label, scheduled_at = p_scheduled_at
     WHERE id = m.id RETURNING * INTO m;
    PERFORM public._vip_log(r.event_id, 'moment_updated', 'staff', r.id, r.assigned_table_id::text, NULL,
                            jsonb_build_object('moment_id', m.id, 'kind', v_kind, 'label', v_label, 'scheduled_at', p_scheduled_at));
  END IF;
  RETURN public._vip_gesture_end(p_request_id, 'moment_save', public._vip_moment_json(m));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_save_moment(uuid, text, timestamptz, uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_save_moment(uuid, text, timestamptz, uuid, text, uuid) TO authenticated, service_role;

-- Marquer fait (« vu ») ou annuler un moment ; 'scheduled' le rouvre. Même statut demandé deux fois = sans effet.
CREATE OR REPLACE FUNCTION public.vip_set_moment_status(p_moment_id uuid, p_status text, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  m public.vip_service_moments%ROWTYPE;
  r public.table_reservations%ROWTYPE;
BEGIN
  v_prev := public._vip_gesture_begin(p_request_id, 'moment_status');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF p_status IS NULL OR p_status NOT IN ('scheduled', 'done', 'cancelled') THEN
    RAISE EXCEPTION 'vip_moment_invalid:status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO m FROM public.vip_service_moments WHERE id = p_moment_id;
  IF NOT FOUND OR m.table_reservation_id IS NULL THEN RAISE EXCEPTION 'vip_moment_not_found' USING ERRCODE = 'P0002'; END IF;
  r := public._vip_lock_reservation(m.table_reservation_id);
  SELECT * INTO m FROM public.vip_service_moments WHERE id = p_moment_id FOR UPDATE;
  IF m.status <> p_status THEN
    UPDATE public.vip_service_moments
       SET status = p_status, done_at = CASE WHEN p_status = 'done' THEN now() WHEN p_status = 'scheduled' THEN NULL ELSE done_at END
     WHERE id = m.id RETURNING * INTO m;
    PERFORM public._vip_log(r.event_id, CASE p_status WHEN 'done' THEN 'moment_done' WHEN 'cancelled' THEN 'moment_cancelled'
                                                      ELSE 'moment_planned' END,
                            'staff', r.id, r.assigned_table_id::text, NULL,
                            jsonb_build_object('moment_id', m.id, 'kind', m.kind, 'label', m.label));
  END IF;
  RETURN public._vip_gesture_end(p_request_id, 'moment_status', public._vip_moment_json(m));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_moment_status(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_moment_status(uuid, text, uuid) TO authenticated, service_role;

-- Les moments de la soirée dans la lecture du service.
SELECT pg_temp.vip_patch('public.vip_tonight(uuid, integer)'::regprocedure, ARRAY[
  '''sessions'', COALESCE((',
  '''moments'', COALESCE((SELECT jsonb_agg(public._vip_moment_json(m) ORDER BY m.scheduled_at NULLS LAST, m.created_at)
                            FROM public.vip_service_moments m
                           WHERE m.event_id = p_event_id AND m.status IN (''scheduled'', ''done'')), ''[]''::jsonb),
    ''sessions'', COALESCE((']);

-- ── 3. Encaisser ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- Un seul grand livre : vip_consumptions. Une vente au comptoir VIP (sans table) est une ligne SANS réservation
-- (table_reservation_id NULL, event_id posé) ; une vente à une table reste une ligne de la réservation. Les lecteurs qui
-- passent par la réservation (dépense d'une table, note ouverte, règlement d'une collab) ne voient pas le comptoir ; la
-- soirée, si (vip_tonight.counter, _vip_event_figures.counter_sales).
ALTER TABLE public.vip_consumptions ALTER COLUMN table_reservation_id DROP NOT NULL;
ALTER TABLE public.vip_consumptions ADD COLUMN IF NOT EXISTS payment_method text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_consumptions_payment_method_chk') THEN
    ALTER TABLE public.vip_consumptions ADD CONSTRAINT vip_consumptions_payment_method_chk
      CHECK (payment_method IS NULL OR payment_method IN ('cash', 'card', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_consumptions_counter_scope_chk') THEN
    -- Une ligne sans réservation a toujours sa soirée.
    ALTER TABLE public.vip_consumptions ADD CONSTRAINT vip_consumptions_counter_scope_chk
      CHECK (table_reservation_id IS NOT NULL OR event_id IS NOT NULL);
  END IF;
END $$;
COMMENT ON COLUMN public.vip_consumptions.payment_method IS
  'Moyen de paiement au club d''une vente encaissée par le serveur VIP (cash | card | other). NULL = réglé avec la table.';
CREATE INDEX IF NOT EXISTS idx_vip_consumptions_counter ON public.vip_consumptions (event_id, served_at)
  WHERE table_reservation_id IS NULL;

-- p_items : [{menu_item_id, quantity}] (carte de la soirée, bouteilles cachées aux clients comprises ; à une table, le
-- format complet de vip_serve_items est accepté : boutons rapides, mixers). p_free_amount + p_free_label : une ligne à
-- montant libre. Au moins l'un des deux. Rend {reservation_id | null, counter: bool, lines, total, payment_method}.
CREATE OR REPLACE FUNCTION public.vip_record_sale(
  p_event_id uuid, p_request_id uuid, p_reservation_id uuid DEFAULT NULL, p_items jsonb DEFAULT '[]'::jsonb,
  p_free_amount numeric DEFAULT NULL, p_free_label text DEFAULT NULL, p_payment_method text DEFAULT NULL,
  p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_venue text;
  v_items jsonb := COALESCE(p_items, '[]'::jsonb);
  v_item jsonb;
  v_menu record;
  v_qty int;
  v_lines int := 0;
  v_label text := NULLIF(left(btrim(COALESCE(p_free_label, '')), 80), '');
  v_note text := NULLIF(left(btrim(COALESCE(p_note, '')), 200), '');
  v_since timestamptz := now();  -- début de la transaction : les lignes de CE geste (created_at = now())
  v_total numeric;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
  v_prev := public._vip_gesture_begin(p_request_id, 'sale');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF jsonb_typeof(v_items) <> 'array' THEN RAISE EXCEPTION 'vip_sale_invalid:items' USING ERRCODE = '22023'; END IF;
  IF p_free_amount IS NOT NULL AND (p_free_amount <= 0 OR p_free_amount > 100000) THEN
    RAISE EXCEPTION 'vip_sale_invalid:amount' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method IS NOT NULL AND p_payment_method NOT IN ('cash', 'card', 'other') THEN
    RAISE EXCEPTION 'vip_sale_invalid:method' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_items) = 0 AND p_free_amount IS NULL THEN
    RAISE EXCEPTION 'vip_sale_empty' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(e.venue_id, e.partner_venue_id) INTO v_venue FROM public.events e WHERE e.id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;

  IF p_reservation_id IS NOT NULL THEN
    -- À une table : mêmes portes et même service que vip_serve_items (qui reste la seule écriture des articles).
    r := public._vip_lock_reservation(p_reservation_id);
    IF r.event_id IS DISTINCT FROM p_event_id THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
    IF r.status NOT IN ('paid', 'confirmed') OR COALESCE(r.vip_status, 'waiting') IN ('finished', 'no_show', 'denied') THEN
      RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
    END IF;
    IF jsonb_array_length(v_items) > 0 THEN
      v_lines := v_lines + public.vip_serve_items(p_reservation_id, v_items, v_note, NULL);
    END IF;
  ELSE
    -- Au comptoir : serveur VIP de la soirée, ou qui gère ses tables.
    IF NOT (public._vip_can_manage(v_uid, v_venue, p_event_id)
            OR (v_venue IS NOT NULL AND public.can_run_vip_service(v_uid, v_venue, false))
            OR COALESCE(public._is_event_org_vip_staff(v_uid, p_event_id), false)) THEN
      RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
    END IF;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_items) LOOP
      v_qty := LEAST(GREATEST(COALESCE((v_item->>'quantity')::int, 1), 1), 99);
      SELECT id, name, category, brand, price INTO v_menu
        FROM public.vip_menu_items
       WHERE id = NULLIF(v_item->>'menu_item_id', '')::uuid AND is_active
         AND ((venue_id IS NOT NULL AND venue_id = v_venue) OR (event_id IS NOT NULL AND event_id = p_event_id));
      IF NOT FOUND THEN RAISE EXCEPTION 'menu item unavailable' USING ERRCODE = '22023'; END IF;
      INSERT INTO public.vip_consumptions (table_reservation_id, venue_id, event_id, item_name, item_type, quantity,
        unit_price, total_price, served_by, menu_item_id, category, brand, source, notes, payment_method)
      VALUES (NULL, v_venue, p_event_id, v_menu.name, public.vip_consumption_item_type(v_menu.category), v_qty,
        COALESCE(v_menu.price, 0), COALESCE(v_menu.price, 0) * v_qty, v_uid, v_menu.id, v_menu.category, v_menu.brand,
        'counter', v_note, p_payment_method);
      v_lines := v_lines + 1;
    END LOOP;
  END IF;

  IF p_free_amount IS NOT NULL THEN
    INSERT INTO public.vip_consumptions (table_reservation_id, venue_id, event_id, item_name, item_type, quantity,
      unit_price, total_price, served_by, source, notes, payment_method)
    VALUES (p_reservation_id, v_venue, p_event_id, COALESCE(v_label, 'Montant libre'), 'service', 1,
      round(p_free_amount, 2), round(p_free_amount, 2), v_uid,
      CASE WHEN p_reservation_id IS NULL THEN 'counter' ELSE 'staff' END, v_note, p_payment_method);
    v_lines := v_lines + 1;
  END IF;

  -- Moyen de paiement sur toutes les lignes de CE geste (vip_serve_items ne le connaît pas).
  IF p_payment_method IS NOT NULL AND p_reservation_id IS NOT NULL THEN
    UPDATE public.vip_consumptions SET payment_method = p_payment_method
     WHERE table_reservation_id = p_reservation_id AND served_by = v_uid AND created_at >= v_since AND payment_method IS NULL;
  END IF;
  SELECT COALESCE(sum(c.total_price), 0) INTO v_total FROM public.vip_consumptions c
   WHERE c.served_by = v_uid AND c.created_at >= v_since AND c.event_id IS NOT DISTINCT FROM p_event_id
     AND c.table_reservation_id IS NOT DISTINCT FROM p_reservation_id;

  PERFORM public._vip_log(p_event_id, 'sale', 'staff', p_reservation_id,
                          CASE WHEN p_reservation_id IS NOT NULL THEN r.assigned_table_id::text END, NULL,
                          jsonb_build_object('lines', v_lines, 'total', v_total, 'payment_method', p_payment_method,
                                             'counter', p_reservation_id IS NULL));
  RETURN public._vip_gesture_end(p_request_id, 'sale', jsonb_build_object(
    'reservation_id', p_reservation_id, 'counter', p_reservation_id IS NULL, 'lines', v_lines, 'total', v_total,
    'payment_method', p_payment_method));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_record_sale(uuid, uuid, uuid, jsonb, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_record_sale(uuid, uuid, uuid, jsonb, numeric, text, text, text) TO authenticated, service_role;

-- La soirée voit le comptoir : liste dans vip_tonight, total dans les chiffres (sous la règle de l'argent).
SELECT pg_temp.vip_patch('public.vip_tonight(uuid, integer)'::regprocedure, ARRAY[
  '''sessions'', COALESCE((',
  '''counter'', COALESCE((SELECT jsonb_agg(jsonb_build_object(''id'', c.id, ''item_name'', c.item_name, ''quantity'', c.quantity,
                             ''total_price'', c.total_price, ''payment_method'', c.payment_method, ''menu_item_id'', c.menu_item_id,
                             ''served_by'', c.served_by, ''served_at'', c.served_at) ORDER BY c.served_at DESC)
                            FROM public.vip_consumptions c WHERE c.event_id = p_event_id AND c.table_reservation_id IS NULL), ''[]''::jsonb),
    ''sessions'', COALESCE((']);
SELECT pg_temp.vip_patch('public._vip_event_figures(uuid, boolean)'::regprocedure, ARRAY[
  '''paid_online'', CASE WHEN p_money',
  '''counter_sales'', CASE WHEN p_money THEN (SELECT COALESCE(sum(c.total_price), 0) FROM public.vip_consumptions c
                                              WHERE c.event_id = p_event_id AND c.table_reservation_id IS NULL) END,
    ''paid_online'', CASE WHEN p_money']);

-- ── 4. Numéros de table uniques dans un plan (à l'enregistrement seulement) ───────────────────────────────────────────
-- Le numéro lu = number, sinon le nom sans « Table / Mesa » (règle tableNumber de src/vip/lib/plan.ts), comparé sans
-- casse ni espaces. Code stable : vip_plan_invalid:duplicate_number:<numéro> (22023).
CREATE OR REPLACE FUNCTION public._vip_table_number(t jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(NULLIF(btrim(t->>'number'), ''),
                  NULLIF(btrim(regexp_replace(btrim(COALESCE(t->>'name', '')), '^(table|mesa)\s+', '', 'i')), ''));
$$;
SELECT pg_temp.vip_patch('public.vip_plan_check(jsonb)'::regprocedure, ARRAY[
  '  IF v_n > 0 THEN RAISE EXCEPTION ''vip_plan_invalid:duplicate_table'' USING ERRCODE = ''22023''; END IF;',
  '  IF v_n > 0 THEN RAISE EXCEPTION ''vip_plan_invalid:duplicate_table'' USING ERRCODE = ''22023''; END IF;
  -- Deux tables au même numéro (20270105100000) : la porte, le plan imprimé et le serveur ne sauraient pas laquelle.
  SELECT min(public._vip_table_number(t)) INTO v_dup
    FROM jsonb_array_elements(COALESCE(p_layout->''tables'', ''[]''::jsonb)) t
   WHERE public._vip_table_number(t) IS NOT NULL
   GROUP BY lower(regexp_replace(public._vip_table_number(t), ''\s+'', '''', ''g''))
  HAVING count(*) > 1
   LIMIT 1;
  IF v_dup IS NOT NULL THEN
    RAISE EXCEPTION ''vip_plan_invalid:duplicate_number:%'', v_dup USING ERRCODE = ''22023'';
  END IF;',
  '  v_n int;', '  v_n int;
  v_dup text;']);

-- ── 7. Push du serveur VIP (app Pro) ──────────────────────────────────────────────────────────────────────────────────
-- Même circuit que vip_entry / vip_order_request : une ligne staff_notifications (rôle vip_host) → trg_staff_notification_push
-- → send-push-notification (action staff_notification), qui lit le registre (platform_notification_settings, clés
-- vip_host_*) et le texte (AUTO_PUSH, audience pro), et n'envoie que sur l'app Pro. Clés semées ÉTEINTES.
-- Club de la soirée ET soirée elle-même (serveurs d'un organisateur), comme notify_vip_host_on_arrival.
-- Dédoublonnage par dedup_key (unique) ; deux lignes par fait au plus (club, soirée).
CREATE OR REPLACE FUNCTION public._vip_host_notify(
  p_event_id uuid, p_type text, p_title text, p_message text, p_reservation_id uuid, p_meta jsonb, p_dedup text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_venue text;
BEGIN
  SELECT COALESCE(e.venue_id, e.partner_venue_id) INTO v_venue FROM public.events e WHERE e.id = p_event_id;
  IF NOT FOUND OR public.is_demo_event_id(p_event_id) THEN RETURN; END IF;
  IF v_venue IS NOT NULL THEN
    PERFORM public.emit_staff_notification(v_venue, 'vip_host', p_type, p_title, p_message, 'high',
      'table_reservation', p_reservation_id, p_event_id, p_meta, p_dedup || ':v');
  END IF;
  IF v_venue IS NULL OR EXISTS (SELECT 1 FROM public.vip_event_host_user_ids(p_event_id)) THEN
    PERFORM public.emit_staff_notification(NULL, 'vip_host', p_type, p_title, p_message, 'high',
      'table_reservation', p_reservation_id, p_event_id, p_meta, p_dedup || ':e');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '_vip_host_notify: %', SQLERRM; -- une notification ne fait jamais échouer un geste
END;
$$;
REVOKE ALL ON FUNCTION public._vip_host_notify(uuid, text, text, text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_host_notify(uuid, text, text, text, uuid, jsonb, text) TO service_role;

-- Démo : jamais de push (même porte que le reste, demo_event_ids).
CREATE OR REPLACE FUNCTION public.is_demo_event_id(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_event_id = ANY (public.demo_event_ids());
$$;
REVOKE ALL ON FUNCTION public.is_demo_event_id(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_demo_event_id(uuid) TO service_role;

-- Appel / addition du QR : un push par table et par type toutes les 3 minutes au plus (pas de rafale si le client insiste).
CREATE OR REPLACE FUNCTION public.vip_request_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r public.table_reservations%ROWTYPE;
BEGIN
  IF NEW.status <> 'open' THEN RETURN NEW; END IF;
  SELECT * INTO r FROM public.table_reservations WHERE id = NEW.reservation_id;
  PERFORM public._vip_host_notify(NEW.event_id,
    CASE NEW.kind WHEN 'bill' THEN 'vip_bill_request' ELSE 'vip_client_call' END,
    CASE NEW.kind WHEN 'bill' THEN 'Addition demandée' ELSE 'Appel d''une table' END,
    COALESCE(public._vip_table_label(NEW.event_id, NEW.table_id), 'Table') || ' — '
      || COALESCE(NEW.client_first_name, public._vip_short_name(r.guest_first_name, r.guest_last_name, r.full_name), 'Client'),
    NEW.reservation_id,
    jsonb_build_object('table_label', public._vip_table_label(NEW.event_id, NEW.table_id),
                       'guest_name', COALESCE(NEW.client_first_name, public._vip_short_name(r.guest_first_name, r.guest_last_name, r.full_name)),
                       'request_id', NEW.id, 'reservation_id', NEW.reservation_id),
    'vipreq:' || NEW.kind || ':' || COALESCE(NEW.reservation_id::text, NEW.table_id) || ':'
      || floor(extract(epoch FROM now()) / 180)::bigint);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_request_push() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_vip_request_push ON public.vip_table_requests;
CREATE TRIGGER trg_vip_request_push AFTER INSERT ON public.vip_table_requests
  FOR EACH ROW EXECUTE FUNCTION public.vip_request_push();

-- Arrivé non installé depuis 10 min, moment dans 10 min : balayage toutes les 5 minutes, une fois par fait.
CREATE OR REPLACE FUNCTION public.vip_host_push_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  x record;
  v_n int := 0;
BEGIN
  FOR x IN
    SELECT r.id, r.event_id, r.assigned_table_id, r.guest_count,
           public._vip_short_name(r.guest_first_name, r.guest_last_name, r.full_name) AS name,
           COALESCE(r.entry_scanned_at, r.checked_in_at) AS arrived_at
      FROM public.table_reservations r
     WHERE r.status IN ('paid', 'confirmed') AND COALESCE(r.vip_status, 'waiting') = 'waiting'
       AND COALESCE(r.entry_scanned_at, r.checked_in_at) BETWEEN now() - interval '2 hours' AND now() - interval '10 minutes'
  LOOP
    PERFORM public._vip_host_notify(x.event_id, 'vip_arrived_waiting', 'Client à installer',
      COALESCE(x.name, 'Client') || ' attend depuis 10 min', x.id,
      jsonb_build_object('guest_name', x.name, 'guest_count', x.guest_count, 'reservation_id', x.id,
                         'table_label', CASE WHEN x.assigned_table_id IS NOT NULL
                                             THEN public._vip_table_label(x.event_id, x.assigned_table_id::text) END),
      'vipwait:' || x.id);
    v_n := v_n + 1;
  END LOOP;
  FOR x IN
    SELECT m.id, m.event_id, m.kind, m.label, m.scheduled_at, m.table_reservation_id, r.assigned_table_id,
           public._vip_short_name(r.guest_first_name, r.guest_last_name, r.full_name) AS name
      FROM public.vip_service_moments m
      JOIN public.table_reservations r ON r.id = m.table_reservation_id
     WHERE m.status = 'scheduled' AND m.scheduled_at BETWEEN now() AND now() + interval '10 minutes'
       AND public._vip_resa_live(r.status, r.created_at, r.vip_status)
  LOOP
    PERFORM public._vip_host_notify(x.event_id, 'vip_moment_soon', 'Moment dans 10 min',
      COALESCE(x.label, x.kind) || ' — ' || COALESCE(public._vip_table_label(x.event_id, x.assigned_table_id::text), x.name, 'Table'),
      x.table_reservation_id,
      jsonb_build_object('moment_id', x.id, 'moment_label', COALESCE(x.label, x.kind), 'guest_name', x.name,
                         'reservation_id', x.table_reservation_id, 'scheduled_at', x.scheduled_at,
                         'table_label', CASE WHEN x.assigned_table_id IS NOT NULL
                                             THEN public._vip_table_label(x.event_id, x.assigned_table_id::text) END),
      'vipmoment:' || x.id);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_host_push_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vip_host_push_sweep() TO service_role;

DO $$ BEGIN
  PERFORM cron.unschedule('vip-host-push-sweep') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'vip-host-push-sweep');
  PERFORM cron.schedule('vip-host-push-sweep', '*/5 * * * *', 'SELECT public.vip_host_push_sweep()');
END $$;

-- Les quatre types entrent dans la liste blanche du déclencheur d'envoi.
DROP TRIGGER IF EXISTS trg_staff_notification_push ON public.staff_notifications;
CREATE TRIGGER trg_staff_notification_push AFTER INSERT ON public.staff_notifications FOR EACH ROW
  WHEN (NEW.notification_type = ANY (ARRAY['vip_entry', 'vip_order_request', 'bar_order_new', 'door_incident', 'station_call',
        'night_brief', 'event_prep_6h', 'support_access_requested', 'support_access_session', 'support_access_ended',
        'vip_client_call', 'vip_bill_request', 'vip_arrived_waiting', 'vip_moment_soon']))
  EXECUTE FUNCTION private.notify_staff_push();

-- Registre : semées ÉTEINTES (le super admin les allume dans /admin/system).
INSERT INTO public.platform_notification_settings (notification_key, enabled, category)
VALUES ('vip_host_call', false, 'transactional'), ('vip_host_bill', false, 'transactional'),
       ('vip_host_waiting', false, 'reminder'), ('vip_host_moment', false, 'reminder')
ON CONFLICT (notification_key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
