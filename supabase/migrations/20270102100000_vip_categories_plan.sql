-- Refonte Tables VIP, socle (1/4) : catégories, plan 2D v2, tables bloquées, plans enregistrés.
-- Contrat : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md (section « Contrat »).
-- ADDITIVE : aucune colonne retirée, aucune ligne réécrite. Le checkout, les factures et le placement ne changent pas.
--
-- 1. Catégorie = une zone + SA formule par défaut (`table_packs.is_category_default`, au plus une par zone). Sans marquage,
--    la lecture prend la première formule active de la zone : aucun compte n'est migré de force.
-- 2. `vip_categories` (lecture), `vip_save_category` / `vip_archive_category` (écriture atomique), `vip_set_event_rates`
--    (tarif d'une soirée = `event_table_settings.custom_prices`, déjà lu par create-table-checkout).
-- 3. Tables bloquées pour UNE soirée (`vip_table_blocks`) + table hors service dans le plan (`tables[].blocked`) : refusées
--    à la vente (trigger sur table_reservations, lignes « blocked » dans get_event_table_availability).
-- 4. `vip_save_floor_plan` : enregistre un plan (v1 ou v2) du club ou d'une soirée avec contrôle de forme et de version.
-- 5. `vip_saved_plans` : bibliothèque de plans nommés d'un club ou d'un organisateur, `vip_apply_saved_plan`.

-- ── Portes ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Gérer le VIP d'une portée : soirée → can_manage_event_tables ; club → propriétaire ou manager « tables ».
CREATE OR REPLACE FUNCTION public._vip_can_manage(p_uid uuid, p_venue_id text, p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL AND (
       public.is_super_admin()
    OR (p_event_id IS NOT NULL AND public.can_manage_event_tables(p_uid, p_event_id))
    OR (p_event_id IS NULL AND p_venue_id IS NOT NULL AND (
          EXISTS (SELECT 1 FROM public.venues v WHERE v.id = p_venue_id AND v.owner_id = p_uid)
          OR public.manager_has_permission(p_uid, p_venue_id, 'tables')))
  );
$$;
REVOKE ALL ON FUNCTION public._vip_can_manage(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_can_manage(uuid, text, uuid) TO service_role;

-- Gérer les plans enregistrés d'un organisateur : lui ou son équipe (admin / éditeur).
CREATE OR REPLACE FUNCTION public._vip_can_manage_org(p_uid uuid, p_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL AND p_org IS NOT NULL
     AND (p_uid = p_org OR public.is_org_team_member(p_uid, p_org, 'editor') OR public.is_super_admin());
$$;
REVOKE ALL ON FUNCTION public._vip_can_manage_org(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_can_manage_org(uuid, uuid) TO service_role;

-- Porte des POLICIES (exécutée en tant que l'appelant) : ne renseigne que sur soi (auth.uid()), sert ou gère la soirée.
CREATE OR REPLACE FUNCTION public.vip_can_read_event(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public._can_manage_table_reservation(auth.uid(), p_event_id, NULL, true);
$$;
REVOKE ALL ON FUNCTION public.vip_can_read_event(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_can_read_event(uuid) TO authenticated, service_role;

-- Exactement une portée : un club OU une soirée.
CREATE OR REPLACE FUNCTION public._vip_one_scope(p_venue_id text, p_event_id uuid)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF (p_venue_id IS NULL) = (p_event_id IS NULL) THEN
    RAISE EXCEPTION 'vip_scope_required' USING ERRCODE = '22023';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_one_scope(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_one_scope(text, uuid) TO service_role;

-- Plan vivant d'une soirée : le sien, sinon celui de son club (hôte, sinon partenaire). Même règle que reserve_table_slot.
CREATE OR REPLACE FUNCTION public._vip_event_layout(p_event_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    (SELECT fp.layout FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id LIMIT 1),
    (SELECT fp.layout FROM public.venue_floor_plans fp
       JOIN public.events e ON e.id = p_event_id
      WHERE fp.event_id IS NULL AND fp.venue_id = COALESCE(e.venue_id, e.partner_venue_id) LIMIT 1));
$$;
REVOKE ALL ON FUNCTION public._vip_event_layout(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_event_layout(uuid) TO service_role;

-- ── 1. Catégorie = zone + formule par défaut ───────────────────────────────────────────────────────────────────────────
ALTER TABLE public.table_packs ADD COLUMN IF NOT EXISTS is_category_default boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS uq_table_packs_category_default ON public.table_packs (zone_id) WHERE is_category_default;
COMMENT ON COLUMN public.table_packs.is_category_default IS
  'Formule qui porte la catégorie de sa zone (refonte VIP). Au plus une par zone. Sans marquage, la première formule active de la zone.';

-- Formule par défaut d'une zone (marquée, sinon la première active, sinon la première).
CREATE OR REPLACE FUNCTION public._vip_zone_default_pack(p_zone_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p.id FROM public.table_packs p
   WHERE p.zone_id = p_zone_id
   ORDER BY p.is_category_default DESC, p.is_active DESC, p.position NULLS LAST, p.created_at, p.id
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._vip_zone_default_pack(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_zone_default_pack(uuid) TO service_role;

-- Lecture des catégories d'une portée (club OU soirée). Rend aussi les formules avancées (plusieurs par zone) et le nombre
-- de tables posées sur le plan vivant. Lisible par qui gère la portée ou y sert (serveur VIP).
CREATE OR REPLACE FUNCTION public.vip_categories(p_venue_id text DEFAULT NULL, p_event_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_layout jsonb;
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT (public._vip_can_manage(v_uid, p_venue_id, p_event_id)
          OR (p_event_id IS NOT NULL AND public._can_manage_table_reservation(v_uid, p_event_id, NULL, true))
          OR (p_venue_id IS NOT NULL AND public.can_run_vip_service(v_uid, p_venue_id, false))) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;

  IF p_event_id IS NOT NULL THEN
    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id LIMIT 1;
  ELSE
    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL LIMIT 1;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(c ORDER BY (c->>'position')::int NULLS LAST, c->>'name')
      FROM (
        SELECT jsonb_build_object(
                 'zone_id', z.id, 'name', z.name, 'color', z.color, 'position', z.position,
                 'tables_count', z.tables_count,
                 'default_pack_id', dp.id,
                 'capacity', dp.base_capacity, 'price', dp.base_price, 'minimum_spend', dp.minimum_spend,
                 'deposit', dp.deposit, 'deposit_type', dp.deposit_type, 'payment_mode', dp.payment_mode,
                 'extra_person_price', dp.extra_person_price, 'max_extra_persons', dp.max_extra_persons,
                 'is_active', COALESCE(dp.is_active, false),
                 'is_marked', COALESCE(dp.is_category_default, false),
                 'advanced', (SELECT count(*) FROM public.table_packs p WHERE p.zone_id = z.id AND p.is_active) > 1,
                 'plan_tables', (SELECT count(*) FROM jsonb_array_elements(COALESCE(v_layout->'tables', '[]'::jsonb)) t
                                  WHERE t->>'zoneId' = z.id::text),
                 'packs', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                             'id', p.id, 'name', p.name, 'base_price', p.base_price, 'base_capacity', p.base_capacity,
                             'deposit', p.deposit, 'deposit_type', p.deposit_type, 'payment_mode', p.payment_mode,
                             'minimum_spend', p.minimum_spend, 'is_active', p.is_active, 'is_default', p.id = dp.id,
                             'position', p.position) ORDER BY p.position NULLS LAST, p.created_at)
                            FROM public.table_packs p WHERE p.zone_id = z.id), '[]'::jsonb)
               ) AS c
          FROM public.table_zones z
          LEFT JOIN public.table_packs dp ON dp.id = public._vip_zone_default_pack(z.id)
         WHERE (p_event_id IS NOT NULL AND z.event_id = p_event_id)
            OR (p_venue_id IS NOT NULL AND z.venue_id = p_venue_id AND z.event_id IS NULL)
      ) s), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_categories(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_categories(text, uuid) TO authenticated, service_role;

-- Enregistrer une catégorie : zone + formule par défaut, dans UNE transaction.
--   p_payment : 'deposit' (acompte en ligne, p_deposit > 0) | 'full' (tout en ligne) | 'on_site' (règle au club).
-- Erreurs (22023) : vip_category_invalid:<champ>. Une zone à plusieurs formules garde le nom de sa formule par défaut.
CREATE OR REPLACE FUNCTION public.vip_save_category(
  p_venue_id text, p_event_id uuid, p_zone_id uuid, p_name text, p_color text, p_capacity integer, p_price numeric,
  p_payment text, p_deposit numeric DEFAULT NULL, p_position integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(COALESCE(p_name, ''));
  v_zone public.table_zones%ROWTYPE;
  v_pack uuid;
  v_active int;
  v_deposit numeric;
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT public._vip_can_manage(v_uid, p_venue_id, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'vip_category_invalid:name' USING ERRCODE = '22023'; END IF;
  IF p_color IS NULL OR p_color !~ '^#[0-9A-Fa-f]{6}$' THEN RAISE EXCEPTION 'vip_category_invalid:color' USING ERRCODE = '22023'; END IF;
  IF p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'vip_category_invalid:capacity' USING ERRCODE = '22023'; END IF;
  IF p_price IS NULL OR p_price < 0 OR p_price > 1000000 THEN RAISE EXCEPTION 'vip_category_invalid:price' USING ERRCODE = '22023'; END IF;
  IF p_payment IS NULL OR p_payment NOT IN ('deposit', 'full', 'on_site') THEN
    RAISE EXCEPTION 'vip_category_invalid:payment' USING ERRCODE = '22023';
  END IF;
  IF p_payment = 'deposit' AND (p_deposit IS NULL OR p_deposit <= 0 OR p_deposit > p_price) THEN
    RAISE EXCEPTION 'vip_category_invalid:deposit' USING ERRCODE = '22023';
  END IF;
  v_deposit := CASE WHEN p_payment = 'deposit' THEN p_deposit ELSE 0 END;

  IF p_zone_id IS NULL THEN
    INSERT INTO public.table_zones (venue_id, event_id, name, color, price, position, tables_count, created_by_user_id)
    VALUES (p_venue_id, p_event_id, v_name, p_color, p_price,
            COALESCE(p_position, (SELECT COALESCE(max(position), -1) + 1 FROM public.table_zones
                                   WHERE (p_event_id IS NOT NULL AND event_id = p_event_id)
                                      OR (p_venue_id IS NOT NULL AND venue_id = p_venue_id AND event_id IS NULL))),
            1, v_uid)
    RETURNING * INTO v_zone;
  ELSE
    SELECT * INTO v_zone FROM public.table_zones WHERE id = p_zone_id FOR UPDATE;
    IF NOT FOUND
       OR (p_event_id IS NOT NULL AND v_zone.event_id IS DISTINCT FROM p_event_id)
       OR (p_venue_id IS NOT NULL AND (v_zone.venue_id IS DISTINCT FROM p_venue_id OR v_zone.event_id IS NOT NULL)) THEN
      RAISE EXCEPTION 'vip_category_not_found' USING ERRCODE = 'P0002';
    END IF;
    UPDATE public.table_zones
       SET name = v_name, color = p_color, price = p_price, position = COALESCE(p_position, position)
     WHERE id = v_zone.id
     RETURNING * INTO v_zone;
  END IF;

  v_pack := public._vip_zone_default_pack(v_zone.id);
  SELECT count(*) INTO v_active FROM public.table_packs WHERE zone_id = v_zone.id AND is_active;

  IF v_pack IS NULL THEN
    INSERT INTO public.table_packs (zone_id, venue_id, event_id, name, base_price, base_capacity, minimum_spend, deposit,
                                    deposit_type, payment_mode, position, is_active, tables_count, limit_tables,
                                    is_category_default, created_by_user_id)
    VALUES (v_zone.id, p_venue_id, p_event_id, v_name, p_price, p_capacity, p_price, v_deposit, 'fixed',
            CASE WHEN p_payment = 'on_site' THEN 'on_site' ELSE 'online' END, 0, true,
            GREATEST(COALESCE(v_zone.tables_count, 1), 1), false, true, v_uid)
    RETURNING id INTO v_pack;
  ELSE
    UPDATE public.table_packs SET is_category_default = false
     WHERE zone_id = v_zone.id AND is_category_default AND id <> v_pack;
    UPDATE public.table_packs
       SET name = CASE WHEN v_active > 1 THEN name ELSE v_name END,
           base_price = p_price, minimum_spend = p_price, base_capacity = p_capacity,
           deposit = v_deposit, deposit_type = 'fixed',
           payment_mode = CASE WHEN p_payment = 'on_site' THEN 'on_site' ELSE 'online' END,
           is_active = true, is_category_default = true
     WHERE id = v_pack;
  END IF;

  RETURN jsonb_build_object('zone_id', v_zone.id, 'pack_id', v_pack);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_save_category(text, uuid, uuid, text, text, integer, numeric, text, numeric, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_save_category(text, uuid, uuid, text, text, integer, numeric, text, numeric, integer) TO authenticated, service_role;

-- Retirer une catégorie de la vente : ses formules passent inactives (jamais un DELETE : une réservation peut la tenir).
-- Refusé si une table du plan vivant y est encore rangée (vip_category_has_tables).
CREATE OR REPLACE FUNCTION public.vip_archive_category(p_zone_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_zone public.table_zones%ROWTYPE;
  v_layout jsonb;
  v_n int;
BEGIN
  SELECT * INTO v_zone FROM public.table_zones WHERE id = p_zone_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_category_not_found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public._vip_can_manage(v_uid, CASE WHEN v_zone.event_id IS NULL THEN v_zone.venue_id END, v_zone.event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF v_zone.event_id IS NOT NULL THEN
    SELECT layout INTO v_layout FROM public.venue_floor_plans WHERE event_id = v_zone.event_id LIMIT 1;
  ELSE
    SELECT layout INTO v_layout FROM public.venue_floor_plans WHERE venue_id = v_zone.venue_id AND event_id IS NULL LIMIT 1;
  END IF;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(COALESCE(v_layout->'tables', '[]'::jsonb)) t WHERE t->>'zoneId' = p_zone_id::text;
  IF v_n > 0 THEN
    RAISE EXCEPTION 'vip_category_has_tables:%', v_n USING ERRCODE = '22023';
  END IF;
  UPDATE public.table_packs SET is_active = false WHERE zone_id = p_zone_id AND is_active;
  RETURN jsonb_build_object('zone_id', p_zone_id, 'archived', true);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_archive_category(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_archive_category(uuid) TO authenticated, service_role;

-- Tarif d'une soirée : un pourcentage (p_percent, -90 à +500) appliqué à toutes les formules par défaut de la portée de la
-- soirée, OU des prix par formule (p_prices = [{packId, price}]). Écrit event_table_settings.custom_prices (lu par
-- create-table-checkout). p_percent NULL et p_prices NULL = tarifs habituels (custom_prices vidé, preset retiré).
CREATE OR REPLACE FUNCTION public.vip_set_event_rates(p_event_id uuid, p_percent numeric DEFAULT NULL, p_prices jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_club text;
  v_out jsonb := '[]'::jsonb;
  v_p record;
  v_price numeric;
BEGIN
  IF NOT public._vip_can_manage(v_uid, NULL, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF p_percent IS NOT NULL AND (p_percent < -90 OR p_percent > 500) THEN
    RAISE EXCEPTION 'vip_rates_invalid:percent' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(venue_id, partner_venue_id) INTO v_club FROM public.events WHERE id = p_event_id;

  IF p_percent IS NOT NULL THEN
    FOR v_p IN
      SELECT p.id, p.base_price FROM public.table_zones z
        JOIN public.table_packs p ON p.id = public._vip_zone_default_pack(z.id)
       WHERE z.event_id = p_event_id OR (v_club IS NOT NULL AND z.venue_id = v_club AND z.event_id IS NULL)
    LOOP
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'packId', v_p.id, 'customPrice', round(v_p.base_price * (1 + p_percent / 100.0), 2), 'percent', p_percent));
    END LOOP;
  ELSIF p_prices IS NOT NULL THEN
    IF jsonb_typeof(p_prices) <> 'array' OR jsonb_array_length(p_prices) > 50 THEN
      RAISE EXCEPTION 'vip_rates_invalid:prices' USING ERRCODE = '22023';
    END IF;
    FOR v_p IN SELECT e FROM jsonb_array_elements(p_prices) e LOOP
      v_price := NULLIF(v_p.e->>'price', '')::numeric;
      IF v_price IS NULL OR v_price < 0 OR v_price > 1000000 OR NOT EXISTS (
        SELECT 1 FROM public.table_packs p
         WHERE p.id = NULLIF(v_p.e->>'packId', '')::uuid
           AND (p.event_id = p_event_id OR (v_club IS NOT NULL AND p.venue_id = v_club AND p.event_id IS NULL))) THEN
        RAISE EXCEPTION 'vip_rates_invalid:pack' USING ERRCODE = '22023';
      END IF;
      v_out := v_out || jsonb_build_array(jsonb_build_object('packId', v_p.e->>'packId', 'customPrice', v_price));
    END LOOP;
  END IF;

  INSERT INTO public.event_table_settings (event_id, preset_id, custom_prices)
  VALUES (p_event_id, NULL, v_out)
  ON CONFLICT (event_id) DO UPDATE SET preset_id = NULL, custom_prices = EXCLUDED.custom_prices, updated_at = now();
  RETURN jsonb_build_object('event_id', p_event_id, 'custom_prices', v_out);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_event_rates(uuid, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_event_rates(uuid, numeric, jsonb) TO authenticated, service_role;

-- ── 3. Tables bloquées ─────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_table_blocks (
  event_id   uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  table_id   text NOT NULL CHECK (table_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  reason     text CHECK (reason IS NULL OR char_length(reason) <= 120),
  blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, table_id)
);
ALTER TABLE public.vip_table_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_table_blocks FROM anon;
GRANT SELECT ON public.vip_table_blocks TO authenticated;
DROP POLICY IF EXISTS "VIP staff read table blocks" ON public.vip_table_blocks;
CREATE POLICY "VIP staff read table blocks" ON public.vip_table_blocks FOR SELECT TO authenticated
  USING (public.vip_can_read_event(event_id));

-- Table bloquée pour une soirée : par le plan (permanente) ou par vip_table_blocks.
CREATE OR REPLACE FUNCTION public._vip_table_is_blocked(p_event_id uuid, p_table_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.vip_table_blocks b WHERE b.event_id = p_event_id AND b.table_id = p_table_id)
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
                  WHERE t->>'id' = p_table_id AND COALESCE((t->>'blocked')::boolean, false));
$$;
REVOKE ALL ON FUNCTION public._vip_table_is_blocked(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_table_is_blocked(uuid, text) TO service_role;

-- La vente (INSERT d'une réservation qui demande une table) refuse une table bloquée. Le placement par le personnel reste
-- permis (UPDATE, vip_set_table_placement) : l'écran le dit en double validation.
CREATE OR REPLACE FUNCTION public.vip_block_sale_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.requested_table_id IS NOT NULL
     AND public._vip_table_is_blocked(NEW.event_id, NEW.requested_table_id::text) THEN
    RAISE EXCEPTION 'Cette table n''est pas disponible. Choisis une autre table sur le plan.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_block_sale_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_vip_block_sale ON public.table_reservations;
CREATE TRIGGER trg_vip_block_sale BEFORE INSERT ON public.table_reservations
  FOR EACH ROW EXECUTE FUNCTION public.vip_block_sale_guard();

-- Disponibilité publique : les tables bloquées sortent comme tenues (assigned_table_id), sans zone ni formule (aucune place
-- comptée). Même forme de retour qu'avant.
CREATE OR REPLACE FUNCTION public.get_event_table_availability(p_event_id uuid)
 RETURNS TABLE(requested_table_id text, assigned_table_id text, placement_status text, guest_count integer, zone_id uuid, status text, pack_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    tr.requested_table_id::text,
    tr.assigned_table_id::text,
    tr.placement_status,
    tr.guest_count,
    tr.zone_id,
    tr.status,
    tr.pack_id
  FROM public.table_reservations tr
  WHERE tr.event_id = p_event_id
    AND public._table_resa_holds(tr.status, tr.created_at)
  UNION ALL
  SELECT NULL::text, b.table_id, 'blocked', NULL::integer, NULL::uuid, 'blocked', NULL::uuid
    FROM (
      SELECT vb.table_id FROM public.vip_table_blocks vb WHERE vb.event_id = p_event_id
      UNION
      SELECT t->>'id' FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
       WHERE COALESCE((t->>'blocked')::boolean, false)
    ) b;
$function$;

-- Bloquer / débloquer une table pour une soirée. Refusé si une réservation active la tient (vip_table_held).
CREATE OR REPLACE FUNCTION public.vip_set_table_block(p_event_id uuid, p_table_id text, p_blocked boolean, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF NOT public._can_manage_table_reservation(v_uid, p_event_id, NULL, false) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF p_table_id IS NULL OR p_table_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
                     WHERE t->>'id' = p_table_id) THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_event_id::text || ':' || p_table_id, 0));
  IF p_blocked THEN
    IF EXISTS (
      SELECT 1 FROM public.table_reservations r
       WHERE r.event_id = p_event_id AND public._table_resa_holds(r.status, r.created_at)
         AND COALESCE(r.vip_status, 'waiting') NOT IN ('finished', 'no_show', 'denied')
         AND (r.assigned_table_id::text = p_table_id
              OR (r.requested_table_id::text = p_table_id AND r.placement_status IN ('requested', 'approved')))) THEN
      RAISE EXCEPTION 'vip_table_held' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.vip_table_blocks (event_id, table_id, reason, blocked_by)
    VALUES (p_event_id, p_table_id, NULLIF(left(btrim(COALESCE(p_reason, '')), 120), ''), v_uid)
    ON CONFLICT (event_id, table_id) DO UPDATE SET reason = EXCLUDED.reason, blocked_by = EXCLUDED.blocked_by;
  ELSE
    DELETE FROM public.vip_table_blocks WHERE event_id = p_event_id AND table_id = p_table_id;
  END IF;
  RETURN jsonb_build_object('event_id', p_event_id, 'table_id', p_table_id, 'blocked', p_blocked);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_table_block(uuid, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_table_block(uuid, text, boolean, text) TO authenticated, service_role;

-- ── 4. Enregistrer un plan (v1 ou v2) ──────────────────────────────────────────────────────────────────────────────────
-- Forme minimale vérifiée en base (le front vérifie le reste) : objet, tables[] ≤ 300 aux id uuid uniques, murs ≤ 200,
-- éléments ≤ 100, étiquettes ≤ 100, 2 Mo au plus.
CREATE OR REPLACE FUNCTION public.vip_plan_check(p_layout jsonb)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_n int;
BEGIN
  IF p_layout IS NULL OR jsonb_typeof(p_layout) <> 'object' THEN RAISE EXCEPTION 'vip_plan_invalid:shape' USING ERRCODE = '22023'; END IF;
  IF octet_length(p_layout::text) > 2000000 THEN RAISE EXCEPTION 'vip_plan_invalid:size' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(COALESCE(p_layout->'tables', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'vip_plan_invalid:tables' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(COALESCE(p_layout->'tables', '[]'::jsonb)) > 300 THEN RAISE EXCEPTION 'vip_plan_invalid:too_many_tables' USING ERRCODE = '22023'; END IF;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(COALESCE(p_layout->'tables', '[]'::jsonb)) t
   WHERE NOT (t->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
  IF v_n > 0 THEN RAISE EXCEPTION 'vip_plan_invalid:table_id' USING ERRCODE = '22023'; END IF;
  SELECT count(*) - count(DISTINCT t->>'id') INTO v_n FROM jsonb_array_elements(COALESCE(p_layout->'tables', '[]'::jsonb)) t;
  IF v_n > 0 THEN RAISE EXCEPTION 'vip_plan_invalid:duplicate_table' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(COALESCE(p_layout->'walls', '[]'::jsonb)) <> 'array' OR jsonb_array_length(COALESCE(p_layout->'walls', '[]'::jsonb)) > 200
     OR jsonb_typeof(COALESCE(p_layout->'elements', '[]'::jsonb)) <> 'array' OR jsonb_array_length(COALESCE(p_layout->'elements', '[]'::jsonb)) > 100
     OR jsonb_typeof(COALESCE(p_layout->'labels', '[]'::jsonb)) <> 'array' OR jsonb_array_length(COALESCE(p_layout->'labels', '[]'::jsonb)) > 100 THEN
    RAISE EXCEPTION 'vip_plan_invalid:parts' USING ERRCODE = '22023';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_plan_check(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_plan_check(jsonb) TO authenticated, service_role;

-- Enregistre le plan vivant du club (p_venue_id) ou d'une soirée (p_event_id). p_expected_updated_at : version lue
-- (NULL = création) ; un autre enregistrement entre-temps lève vip_plan_changed. Les gardes existants
-- (table vendue retirée, limites de formules) restent sur la table.
CREATE OR REPLACE FUNCTION public.vip_save_floor_plan(
  p_venue_id text, p_event_id uuid, p_layout jsonb, p_background_image_url text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.venue_floor_plans%ROWTYPE;
  v_club text;
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT public._vip_can_manage(v_uid, p_venue_id, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  PERFORM public.vip_plan_check(p_layout);
  IF p_background_image_url IS NOT NULL AND p_background_image_url !~ '^https://' THEN
    RAISE EXCEPTION 'vip_plan_invalid:background' USING ERRCODE = '22023';
  END IF;

  IF p_event_id IS NOT NULL THEN
    SELECT * INTO v_row FROM public.venue_floor_plans WHERE event_id = p_event_id FOR UPDATE;
  ELSE
    SELECT * INTO v_row FROM public.venue_floor_plans WHERE venue_id = p_venue_id AND event_id IS NULL FOR UPDATE;
  END IF;

  IF FOUND THEN
    IF p_expected_updated_at IS NULL OR v_row.updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'vip_plan_changed' USING ERRCODE = 'YU004';
    END IF;
    UPDATE public.venue_floor_plans
       SET layout = p_layout, background_image_url = p_background_image_url, updated_at = now()
     WHERE id = v_row.id
     RETURNING * INTO v_row;
  ELSE
    IF p_event_id IS NOT NULL THEN
      SELECT COALESCE(venue_id, partner_venue_id) INTO v_club FROM public.events WHERE id = p_event_id;
    END IF;
    INSERT INTO public.venue_floor_plans (venue_id, event_id, layout, background_image_url, owner_user_id)
    VALUES (CASE WHEN p_event_id IS NULL THEN p_venue_id ELSE v_club END, p_event_id, p_layout, p_background_image_url, v_uid)
    RETURNING * INTO v_row;
  END IF;
  RETURN jsonb_build_object('id', v_row.id, 'updated_at', v_row.updated_at);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_save_floor_plan(text, uuid, jsonb, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_save_floor_plan(text, uuid, jsonb, text, timestamptz) TO authenticated, service_role;

-- ── 5. Plans enregistrés (bibliothèque) ─────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_saved_plans (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id             text REFERENCES public.venues(id) ON DELETE CASCADE,
  organizer_user_id    uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name                 text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  layout               jsonb NOT NULL,
  background_image_url text,
  created_by           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vip_saved_plans_scope_chk CHECK ((venue_id IS NOT NULL) <> (organizer_user_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_vip_saved_plans_venue ON public.vip_saved_plans (venue_id) WHERE venue_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vip_saved_plans_org ON public.vip_saved_plans (organizer_user_id) WHERE organizer_user_id IS NOT NULL;
ALTER TABLE public.vip_saved_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_saved_plans FROM anon;
GRANT SELECT ON public.vip_saved_plans TO authenticated;
DROP POLICY IF EXISTS "VIP managers read saved plans" ON public.vip_saved_plans;
CREATE POLICY "VIP managers read saved plans" ON public.vip_saved_plans FOR SELECT TO authenticated
  USING ((venue_id IS NOT NULL AND public._vip_can_manage(auth.uid(), venue_id, NULL))
      OR (organizer_user_id IS NOT NULL AND public._vip_can_manage_org(auth.uid(), organizer_user_id)));

-- Créer (p_id NULL) ou renommer / remplacer un plan enregistré. p_layout NULL = renommer seulement.
CREATE OR REPLACE FUNCTION public.vip_save_saved_plan(
  p_id uuid, p_venue_id text, p_organizer_user_id uuid, p_name text, p_layout jsonb, p_background_image_url text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.vip_saved_plans%ROWTYPE;
  v_id uuid;
BEGIN
  IF p_id IS NOT NULL THEN
    SELECT * INTO v_row FROM public.vip_saved_plans WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'vip_saved_plan_not_found' USING ERRCODE = 'P0002'; END IF;
  ELSE
    IF (p_venue_id IS NULL) = (p_organizer_user_id IS NULL) THEN RAISE EXCEPTION 'vip_scope_required' USING ERRCODE = '22023'; END IF;
    v_row.venue_id := p_venue_id; v_row.organizer_user_id := p_organizer_user_id;
  END IF;
  IF NOT ((v_row.venue_id IS NOT NULL AND public._vip_can_manage(v_uid, v_row.venue_id, NULL))
       OR (v_row.organizer_user_id IS NOT NULL AND public._vip_can_manage_org(v_uid, v_row.organizer_user_id))) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF p_layout IS NOT NULL THEN PERFORM public.vip_plan_check(p_layout); END IF;
  IF p_id IS NULL THEN
    IF p_layout IS NULL THEN RAISE EXCEPTION 'vip_plan_invalid:shape' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.vip_saved_plans (venue_id, organizer_user_id, name, layout, background_image_url, created_by)
    VALUES (v_row.venue_id, v_row.organizer_user_id, btrim(p_name), p_layout, p_background_image_url, v_uid)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.vip_saved_plans
       SET name = btrim(p_name),
           layout = COALESCE(p_layout, layout),
           background_image_url = CASE WHEN p_layout IS NULL THEN background_image_url ELSE p_background_image_url END,
           updated_at = now()
     WHERE id = p_id RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_save_saved_plan(uuid, text, uuid, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_save_saved_plan(uuid, text, uuid, text, jsonb, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.vip_delete_saved_plan(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.vip_saved_plans%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.vip_saved_plans WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT ((v_row.venue_id IS NOT NULL AND public._vip_can_manage(auth.uid(), v_row.venue_id, NULL))
       OR (v_row.organizer_user_id IS NOT NULL AND public._vip_can_manage_org(auth.uid(), v_row.organizer_user_id))) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.vip_saved_plans WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_delete_saved_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_delete_saved_plan(uuid) TO authenticated, service_role;

-- Appliquer un plan enregistré au plan vivant d'une portée (même règles et gardes que vip_save_floor_plan). Le plan
-- enregistré doit appartenir à la même portée : club → plan du club ou d'une de ses soirées ; organisateur → une soirée
-- qu'il gère.
CREATE OR REPLACE FUNCTION public.vip_apply_saved_plan(p_id uuid, p_venue_id text, p_event_id uuid, p_expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.vip_saved_plans%ROWTYPE;
  v_ev record;
BEGIN
  SELECT * INTO v_row FROM public.vip_saved_plans WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_saved_plan_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_event_id IS NOT NULL THEN
    SELECT venue_id, partner_venue_id, organizer_user_id, tables_owner_user_id INTO v_ev FROM public.events WHERE id = p_event_id;
    IF NOT ((v_row.venue_id IS NOT NULL AND v_row.venue_id IN (v_ev.venue_id, v_ev.partner_venue_id))
         OR (v_row.organizer_user_id IS NOT NULL AND v_row.organizer_user_id IN (v_ev.organizer_user_id, v_ev.tables_owner_user_id))) THEN
      RAISE EXCEPTION 'vip_saved_plan_scope' USING ERRCODE = '22023';
    END IF;
  ELSIF v_row.venue_id IS DISTINCT FROM p_venue_id THEN
    RAISE EXCEPTION 'vip_saved_plan_scope' USING ERRCODE = '22023';
  END IF;
  RETURN public.vip_save_floor_plan(p_venue_id, p_event_id, v_row.layout, v_row.background_image_url, p_expected_updated_at);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_apply_saved_plan(uuid, text, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_apply_saved_plan(uuid, text, uuid, timestamptz) TO authenticated, service_role;
