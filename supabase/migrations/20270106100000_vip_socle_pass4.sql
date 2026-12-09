-- Socle VIP, quatrième passe (demandes des six sessions de fonctionnalité, 09/12). Additive, patchs ciblés des
-- définitions VIVANTES (pas de recopie). Contenu :
--   1. SÉCURITÉ, vip_tonight : plus aucun montant pour qui ne voit pas l'argent de la soirée (prix de la table,
--      minimum, engagement, différence, consommé, total des commandes, ventes au comptoir, totaux du fil). À la place,
--      pour tous, « balance » d'une table (reste inclus, minimum atteint, à régler sur place) : ce dont le serveur a
--      besoin (D-S6), sans le chiffre d'affaires ;
--   4. un manager de club (droits tables) écrit la carte du club (vip_menu_items) comme le propriétaire ;
--   5. vip_categories(event) d'une soirée sans catégorie propre qui suit le plan de son club : les catégories du club,
--      en lecture (« read_only ») pour qui n'écrit pas le plan du club ;
--   6. vip_reorder_categories ; vip_event_hosts ; geste de la Console tracé actor_role = 'console' ; consigne du soir
--      d'une soirée (vip_event_briefs, lue dans vip_tonight.brief).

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

-- ── 1. L'argent de vip_tonight ────────────────────────────────────────────────────────────────────────────────────────
-- Balance d'une table, lisible par tout le service (le serveur présente l'addition et dit ce qui reste inclus) :
--   included_left   = engagement − consommé, jamais négatif (NULL sans engagement) ;
--   minimum_reached = consommé ≥ engagement (NULL sans engagement) ;
--   bill_due        = ce qui reste à régler sur place : max(consommé, engagement) − payé en ligne, jamais négatif.
-- Engagement = prix de la table + différence à régler sur place (règle de « commitment », passe 3).
-- Payé en ligne = l'acompte, sauf règlement sur place / ajout manuel / sans réservation (rien payé en ligne).
CREATE OR REPLACE FUNCTION public._vip_table_balance(p_reservation_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH r AS (
    SELECT round(GREATEST(COALESCE(tr.total_price, 0), 0)
                 + CASE WHEN tr.placement_adjustment = 'pay_on_site'
                        THEN GREATEST(COALESCE(tr.placement_adjustment_amount, 0), 0) ELSE 0 END, 2) AS commitment,
           CASE WHEN tr.payment_mode = 'on_site' OR tr.purchase_source IN ('manual', 'walkin') THEN 0
                ELSE GREATEST(COALESCE(tr.deposit, 0), 0) END AS paid_online,
           (SELECT COALESCE(sum(c.total_price), 0) FROM public.vip_consumptions c
             WHERE c.table_reservation_id = tr.id) AS consumed
      FROM public.table_reservations tr WHERE tr.id = p_reservation_id)
  SELECT jsonb_build_object(
           'included_left', CASE WHEN r.commitment > 0 THEN round(GREATEST(r.commitment - r.consumed, 0), 2) END,
           'minimum_reached', CASE WHEN r.commitment > 0 THEN r.consumed >= r.commitment END,
           'bill_due', round(GREATEST(GREATEST(r.consumed, r.commitment) - r.paid_online, 0), 2))
    FROM r;
$$;
REVOKE ALL ON FUNCTION public._vip_table_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_table_balance(uuid) TO service_role;

SELECT pg_temp.vip_patch('public.vip_tonight(uuid, integer)'::regprocedure, ARRAY[
  '''total_price'', r.total_price, ''minimum_spend'', r.minimum_spend,',
  '''total_price'', CASE WHEN v_money THEN r.total_price END, ''minimum_spend'', CASE WHEN v_money THEN r.minimum_spend END,',
  '''placement_adjustment_amount'', r.placement_adjustment_amount,',
  '''placement_adjustment_amount'', CASE WHEN v_money THEN r.placement_adjustment_amount END,',
  '''commitment'', round(',
  '''commitment'', CASE WHEN v_money THEN round(',
  'THEN GREATEST(COALESCE(r.placement_adjustment_amount, 0), 0) ELSE 0 END, 2),',
  'THEN GREATEST(COALESCE(r.placement_adjustment_amount, 0), 0) ELSE 0 END, 2) END,',
  '''consumed'', (SELECT COALESCE(sum(c.total_price), 0) FROM public.vip_consumptions c WHERE c.table_reservation_id = r.id),',
  '''consumed'', CASE WHEN v_money THEN (SELECT COALESCE(sum(c.total_price), 0) FROM public.vip_consumptions c WHERE c.table_reservation_id = r.id) END,
        ''balance'', public._vip_table_balance(r.id),',
  '''total_amount'', o.total_amount,',
  '''total_amount'', CASE WHEN v_money THEN o.total_amount END,',
  '''total_price'', c.total_price, ''payment_method'', c.payment_method,',
  '''total_price'', CASE WHEN v_money THEN c.total_price END, ''payment_method'', c.payment_method,',
  '''detail'', x.detail,',
  '''detail'', CASE WHEN v_money THEN x.detail ELSE x.detail - ''total'' - ''amount'' END,',
  '''figures'', public._vip_event_figures(p_event_id, v_money));',
  '''brief'', public._vip_event_brief(p_event_id),
    ''figures'', public._vip_event_figures(p_event_id, v_money));']);

-- ── 6d. Consigne du soir d'une soirée (organisateur sans club compris) ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vip_event_briefs (
  event_id   uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.vip_event_briefs ENABLE ROW LEVEL SECURITY;  -- aucune policy : tout par les RPC.

-- Consigne lue par vip_tonight : celle de la soirée, sinon celle du club pour la nuit de la soirée (staff_briefs).
CREATE OR REPLACE FUNCTION public._vip_event_brief(p_event_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object('body', b.body, 'scope', 'event', 'updated_at', b.updated_at)
       FROM public.vip_event_briefs b WHERE b.event_id = p_event_id),
    (SELECT jsonb_build_object('body', sb.body, 'scope', 'venue', 'updated_at', sb.updated_at)
       FROM public.events e
       JOIN public.staff_briefs sb ON sb.venue_id = COALESCE(e.venue_id, e.partner_venue_id)
                                  AND sb.night_date = public.paris_night_date(e.start_at)
      WHERE e.id = p_event_id
      LIMIT 1));
$$;
REVOKE ALL ON FUNCTION public._vip_event_brief(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_event_brief(uuid) TO service_role;

-- Écrire la consigne d'une soirée : qui gère ses tables. Texte vide = retirer.
CREATE OR REPLACE FUNCTION public.vip_set_event_brief(p_event_id uuid, p_body text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_body text := NULLIF(btrim(COALESCE(p_body, '')), '');
BEGIN
  IF NOT public._vip_can_manage(v_uid, NULL, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF v_body IS NOT NULL AND char_length(v_body) > 2000 THEN
    RAISE EXCEPTION 'vip_brief_invalid:length' USING ERRCODE = '22023';
  END IF;
  IF v_body IS NULL THEN
    DELETE FROM public.vip_event_briefs WHERE event_id = p_event_id;
  ELSE
    INSERT INTO public.vip_event_briefs (event_id, body, updated_by, updated_at)
    VALUES (p_event_id, v_body, v_uid, now())
    ON CONFLICT (event_id) DO UPDATE SET body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = now();
  END IF;
  PERFORM public._vip_log(p_event_id, 'brief_updated', 'staff', NULL, NULL, NULL, '{}'::jsonb);
  RETURN public._vip_event_brief(p_event_id);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_event_brief(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_event_brief(uuid, text) TO authenticated, service_role;

-- ── 6c. Geste de la Console tracé « console » ─────────────────────────────────────────────────────────────────────────
-- La Console envoie l'en-tête « x-yuno-vip-surface: console » (src/vip/lib/rpc.ts) ; l'app du serveur, rien. Un geste
-- « staff » venu de la Console devient « console » au fil : le patron n'apparaît plus comme un serveur en service.
-- Une trace, jamais un droit : l'en-tête ne change aucune porte.
CREATE OR REPLACE FUNCTION public._vip_surface_is_console()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $$
BEGIN
  RETURN COALESCE(NULLIF(current_setting('request.headers', true), '')::jsonb ->> 'x-yuno-vip-surface', '') = 'console';
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_surface_is_console() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_surface_is_console() TO service_role;

SELECT pg_temp.vip_patch('public._vip_log(uuid, text, text, uuid, text, uuid, jsonb, text)'::regprocedure, ARRAY[
  '  IF v_actor IS NULL AND v_uid IS NOT NULL AND p_actor_role <> ''client'' THEN',
  '  IF p_actor_role = ''staff'' AND public._vip_surface_is_console() THEN
    p_actor_role := ''console'';
  END IF;
  IF v_actor IS NULL AND v_uid IS NOT NULL AND p_actor_role <> ''client'' THEN']);

-- ── 4. Carte du club : le manager (droits tables) écrit comme le propriétaire ─────────────────────────────────────────
-- Même règle que vip_set_menu_settings (_vip_can_manage d'une portée club). Le stockage des photos
-- (drink-images/<club>/…) est déjà ouvert au manager par « Venue staff manage venue files » (can_manage_venue).
DROP POLICY IF EXISTS "Venue table managers manage venue menu items" ON public.vip_menu_items;
CREATE POLICY "Venue table managers manage venue menu items" ON public.vip_menu_items
  FOR ALL TO authenticated
  USING (venue_id IS NOT NULL AND public.manager_has_permission(auth.uid(), venue_id, 'tables'))
  WITH CHECK (venue_id IS NOT NULL AND public.manager_has_permission(auth.uid(), venue_id, 'tables'));

-- ── 5. Catégories du club d'une soirée qui suit son plan ──────────────────────────────────────────────────────────────
-- Une soirée SANS catégorie propre, dans un club, suit le plan du club (règle de vip_tonight) : vip_categories(event)
-- rend les catégories du club. « read_only » = l'appelant n'écrit pas le plan du club (seuls le propriétaire du club et
-- un manager aux droits tables l'écrivent, par la portée club).
SELECT pg_temp.vip_patch('public.vip_categories(text, uuid)'::regprocedure, ARRAY[
  '  v_layout jsonb;',
  '  v_layout jsonb;
  v_club text;
  v_ro boolean := false;',
  '    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL LIMIT 1;
  END IF;',
  '    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL LIMIT 1;
  END IF;
  IF p_event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.table_zones WHERE event_id = p_event_id) THEN
    SELECT COALESCE(venue_id, partner_venue_id) INTO v_club FROM public.events WHERE id = p_event_id;
    IF v_club IS NOT NULL THEN
      v_ro := NOT public._vip_can_manage(v_uid, v_club, NULL);
      IF v_layout IS NULL THEN
        SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = v_club AND fp.event_id IS NULL LIMIT 1;
      END IF;
    END IF;
  END IF;',
  '''zone_id'', z.id, ''name'', z.name,',
  '''zone_id'', z.id, ''read_only'', v_ro, ''scope'', CASE WHEN z.event_id IS NULL THEN ''venue'' ELSE ''event'' END, ''name'', z.name,',
  '            OR (p_venue_id IS NOT NULL AND z.venue_id = p_venue_id AND z.event_id IS NULL)',
  '            OR (p_venue_id IS NOT NULL AND z.venue_id = p_venue_id AND z.event_id IS NULL)
            OR (v_club IS NOT NULL AND z.venue_id = v_club AND z.event_id IS NULL)']);

-- ── 6a. Ordre des catégories ──────────────────────────────────────────────────────────────────────────────────────────
-- p_zone_ids = toutes les catégories de la portée, dans l'ordre voulu (position 0, 1, 2…). Une catégorie d'une autre
-- portée : vip_category_not_found. Une catégorie de la portée absente de la liste garde sa place après celles listées.
CREATE OR REPLACE FUNCTION public.vip_reorder_categories(p_venue_id text, p_event_id uuid, p_zone_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_n int := COALESCE(array_length(p_zone_ids, 1), 0);
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT public._vip_can_manage(v_uid, p_venue_id, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF v_n = 0 OR v_n <> (SELECT count(DISTINCT z) FROM unnest(p_zone_ids) z) THEN
    RAISE EXCEPTION 'vip_category_invalid:order' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_zone_ids) z
              WHERE NOT EXISTS (SELECT 1 FROM public.table_zones t WHERE t.id = z
                                   AND ((p_event_id IS NOT NULL AND t.event_id = p_event_id)
                                     OR (p_venue_id IS NOT NULL AND t.venue_id = p_venue_id AND t.event_id IS NULL)))) THEN
    RAISE EXCEPTION 'vip_category_not_found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.table_zones t SET position = o.ord - 1
    FROM unnest(p_zone_ids) WITH ORDINALITY AS o(id, ord)
   WHERE t.id = o.id;
  UPDATE public.table_zones t SET position = v_n + s.rn - 1
    FROM (SELECT id, row_number() OVER (ORDER BY position NULLS LAST, name) AS rn
            FROM public.table_zones
           WHERE id <> ALL (p_zone_ids)
             AND ((p_event_id IS NOT NULL AND event_id = p_event_id)
               OR (p_venue_id IS NOT NULL AND venue_id = p_venue_id AND event_id IS NULL))) s
   WHERE t.id = s.id;
  RETURN public.vip_categories(p_venue_id, p_event_id);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_reorder_categories(text, uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_reorder_categories(text, uuid, uuid[]) TO authenticated, service_role;

-- ── 6b. Qui est en service ────────────────────────────────────────────────────────────────────────────────────────────
-- Serveurs VIP d'une soirée : invités de l'organisateur (vip_event_host_user_ids), staff « vip_host » du club, et toute
-- personne qui a un secteur ou a fait un geste « staff » ce soir. Pour chacun : nom, secteurs, dernier geste (NULL =
-- invité qui n'a encore rien fait). Lisible par qui gère la soirée (ses tables, ou le service VIP de son club).
CREATE OR REPLACE FUNCTION public.vip_event_hosts(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_club text;
BEGIN
  SELECT COALESCE(venue_id, partner_venue_id) INTO v_club FROM public.events WHERE id = p_event_id;
  IF NOT (public._vip_can_manage(v_uid, NULL, p_event_id)
          OR (v_club IS NOT NULL AND public._vip_can_manage(v_uid, v_club, NULL))) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    WITH ids AS (
      SELECT h.user_id FROM public.vip_event_host_user_ids(p_event_id) h
      UNION
      SELECT p.id FROM public.profiles p
       WHERE v_club IS NOT NULL AND p.venue_id = v_club AND public.has_role(p.id, 'vip_host')
      UNION
      SELECT hs.user_id FROM public.vip_host_sections hs WHERE hs.event_id = p_event_id
      UNION
      SELECT a.actor_user_id FROM public.vip_activity a
       WHERE a.event_id = p_event_id AND a.actor_role = 'staff' AND a.actor_user_id IS NOT NULL),
    last AS (
      SELECT DISTINCT ON (a.actor_user_id) a.actor_user_id, a.kind, a.created_at
        FROM public.vip_activity a
       WHERE a.event_id = p_event_id AND a.actor_role = 'staff'
       ORDER BY a.actor_user_id, a.created_at DESC)
    SELECT jsonb_agg(jsonb_build_object(
             'user_id', i.user_id,
             'name', COALESCE(NULLIF(btrim(p.staff_display_name), ''),
                              NULLIF(btrim(concat_ws(' ', p.first_name, left(NULLIF(btrim(p.last_name), ''), 1) || '.')), ''),
                              NULLIF(btrim(p.first_name), '')),
             'sections', COALESCE((SELECT to_jsonb(hs.zone_ids) FROM public.vip_host_sections hs
                                    WHERE hs.event_id = p_event_id AND hs.user_id = i.user_id), '[]'::jsonb),
             'last_action_at', l.created_at,
             'last_kind', l.kind)
           ORDER BY l.created_at DESC NULLS LAST, p.first_name)
      FROM ids i
      LEFT JOIN public.profiles p ON p.id = i.user_id
      LEFT JOIN last l ON l.actor_user_id = i.user_id), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_event_hosts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_event_hosts(uuid) TO authenticated, service_role;
