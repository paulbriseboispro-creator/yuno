-- Socle VIP, complément : « combiner deux tables » (maquette Console, « + Table voisine »).
--
-- Une réservation garde UNE table principale (assigned_table_id) et peut tenir des tables VOISINES
-- (table_reservations.extra_table_ids). Une table voisine compte comme prise partout où une table assignée compte :
--   · une SEULE garde, le déclencheur trg_vip_extra_tables (BEFORE INSERT/UPDATE), sous le même verrou consultatif
--     « événement:table » que reserve_table_slot, create_manual_table_reservation, vip_set_table_placement et
--     enforce_assigned_table_exists : aucune table ne peut être principale, demandée ou voisine de deux réservations
--     vivantes (vente en ligne, ajout manuel, placement, installation, walk-in compris, sans réécrire ces fonctions) ;
--   · le même déclencheur VIDE les voisines quand la réservation cesse de vivre (libérée, absente, refusée, annulée,
--     remboursée) et retire de la liste la table qui devient la principale (un déplacement garde les autres voisines) ;
--   · get_event_table_availability, vip_set_table_block, _vip_event_figures (donc vip_tonight / vip_overview) et le
--     QR de table les lisent.
-- Écriture : la seule RPC vip_set_extra_table (mêmes portes que vip_install_table, rejouable, fil d'activité
-- « combined » / « uncombined »). Un client ne l'écrit jamais en direct (protect_table_reservation_immutable_fields).
-- QR d'une table voisine : il ouvre la session (donc le code à 3 chiffres) de la table principale.
-- Additive : une colonne avec défaut constant, un index partiel, un déclencheur, des fonctions.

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

-- ── 1. La colonne ─────────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.table_reservations ADD COLUMN IF NOT EXISTS extra_table_ids text[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.table_reservations.extra_table_ids IS
  'Tables VOISINES tenues en plus de la table principale (ids du plan). Écrites par vip_set_extra_table seulement ; '
  'vidées par trg_vip_extra_tables quand la réservation ne vit plus.';
CREATE INDEX IF NOT EXISTS idx_table_reservations_extra_tables
  ON public.table_reservations USING gin (extra_table_ids) WHERE cardinality(extra_table_ids) > 0;

-- Une réservation qui tient encore sa table : vente qui tient (payée, confirmée, en attente < 35 min) et service pas fini.
CREATE OR REPLACE FUNCTION public._vip_resa_live(p_status text, p_created_at timestamptz, p_vip_status text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT public._table_resa_holds(p_status, p_created_at)
     AND COALESCE(p_vip_status, 'waiting') NOT IN ('finished', 'no_show', 'denied');
$$;
REVOKE ALL ON FUNCTION public._vip_resa_live(text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_resa_live(text, timestamptz, text) TO service_role;

-- Qui tient cette table ce soir (en dehors d'une réservation donnée) : principale, demandée ou voisine.
CREATE OR REPLACE FUNCTION public._vip_table_holder(p_event_id uuid, p_table_id text, p_exclude uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT r.id FROM public.table_reservations r
   WHERE r.event_id = p_event_id
     AND r.id IS DISTINCT FROM p_exclude
     AND public._vip_resa_live(r.status, r.created_at, r.vip_status)
     AND (r.assigned_table_id::text = p_table_id
          OR (r.requested_table_id::text = p_table_id AND r.assigned_table_id IS NULL
              AND r.placement_status IN ('requested', 'approved'))
          OR p_table_id = ANY (r.extra_table_ids))
   ORDER BY r.created_at
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._vip_table_holder(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_table_holder(uuid, text, uuid) TO service_role;

-- La réservation qui tient cette table comme VOISINE (vivante), s'il y en a une.
CREATE OR REPLACE FUNCTION public._vip_extra_holder(p_event_id uuid, p_table_id text, p_exclude uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT r.id FROM public.table_reservations r
   WHERE r.event_id = p_event_id
     AND r.id IS DISTINCT FROM p_exclude
     AND cardinality(r.extra_table_ids) > 0
     AND p_table_id = ANY (r.extra_table_ids)
     AND public._vip_resa_live(r.status, r.created_at, r.vip_status)
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._vip_extra_holder(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_extra_holder(uuid, text, uuid) TO service_role;

-- ── 2. La garde unique ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Nom choisi pour passer APRÈS trg_enforce_vip_host_reservation_columns et trg_protect_table_reservation_immutable_fields :
-- ces gardes jugent ce que l'écrivain a demandé, pas le vidage automatique des voisines.
CREATE OR REPLACE FUNCTION public.vip_extra_tables_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_live boolean := public._vip_resa_live(NEW.status, NEW.created_at, NEW.vip_status);
  v_main text := NEW.assigned_table_id::text;
  v_req text := NEW.requested_table_id::text;
  v_old_extras text[] := CASE WHEN TG_OP = 'UPDATE' THEN OLD.extra_table_ids ELSE '{}'::text[] END;
  v_added text[];
  t text;
BEGIN
  -- Liste propre : sans vide, sans doublon, sans la table principale (un déplacement sur une voisine la retire).
  NEW.extra_table_ids := COALESCE(ARRAY(
    SELECT DISTINCT x FROM unnest(COALESCE(NEW.extra_table_ids, '{}'::text[])) x
     WHERE NULLIF(btrim(x), '') IS NOT NULL AND x IS DISTINCT FROM v_main ORDER BY x), '{}'::text[]);
  -- Réservation qui ne vit plus : les voisines sont rendues, rien d'autre à juger.
  IF NOT v_live THEN
    NEW.extra_table_ids := '{}'::text[];
    RETURN NEW;
  END IF;
  -- Plus de table principale : plus de voisines (la table demandée, elle, se juge plus bas).
  IF v_main IS NULL THEN
    NEW.extra_table_ids := '{}'::text[];
  END IF;
  IF NEW.event_id IS NULL THEN RETURN NEW; END IF;

  -- Principale ou demandée nouvelle : jamais une table tenue comme voisine par une autre réservation vivante.
  -- (Les conflits principale / demandée entre elles restent jugés par les fonctions existantes et l'index unique.)
  IF v_main IS NOT NULL AND (TG_OP = 'INSERT' OR v_main IS DISTINCT FROM OLD.assigned_table_id::text
                              OR OLD.vip_status IS DISTINCT FROM NEW.vip_status OR OLD.status IS DISTINCT FROM NEW.status) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.event_id::text || ':' || v_main, 0));
    IF public._vip_extra_holder(NEW.event_id, v_main, NEW.id) IS NOT NULL THEN
      IF TG_OP = 'INSERT' THEN
        RAISE EXCEPTION 'Cette table est déjà prise.' USING ERRCODE = 'unique_violation';
      END IF;
      RAISE EXCEPTION 'table_taken' USING ERRCODE = 'YU007';
    END IF;
  END IF;
  IF v_req IS NOT NULL AND (TG_OP = 'INSERT' OR v_req IS DISTINCT FROM OLD.requested_table_id::text) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.event_id::text || ':' || v_req, 0));
    IF public._vip_extra_holder(NEW.event_id, v_req, NEW.id) IS NOT NULL THEN
      IF TG_OP = 'INSERT' THEN
        -- Même texte que reserve_table_slot : c'est ce que la page de paiement affiche.
        RAISE EXCEPTION 'Cette table vient d''être réservée par quelqu''un d''autre. Choisis une autre table sur le plan.'
          USING ERRCODE = 'check_violation';
      END IF;
      RAISE EXCEPTION 'table_taken' USING ERRCODE = 'YU007';
    END IF;
  END IF;

  -- Voisines ajoutées (ou réservation qui revit) : aucune ne doit être tenue ailleurs, sous quelque forme que ce soit.
  v_added := CASE
    WHEN TG_OP = 'UPDATE' AND public._vip_resa_live(OLD.status, OLD.created_at, OLD.vip_status)
      THEN ARRAY(SELECT x FROM unnest(NEW.extra_table_ids) x WHERE NOT x = ANY (v_old_extras))
    ELSE NEW.extra_table_ids END;
  FOREACH t IN ARRAY COALESCE(v_added, '{}'::text[]) LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.event_id::text || ':' || t, 0));
    IF public._vip_table_holder(NEW.event_id, t, NEW.id) IS NOT NULL THEN
      RAISE EXCEPTION 'table_taken' USING ERRCODE = 'YU007';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_extra_tables_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_vip_extra_tables ON public.table_reservations;
CREATE TRIGGER trg_vip_extra_tables
  BEFORE INSERT OR UPDATE OF assigned_table_id, requested_table_id, extra_table_ids, status, vip_status
  ON public.table_reservations
  FOR EACH ROW EXECUTE FUNCTION public.vip_extra_tables_guard();

-- Un client n'écrit jamais les voisines en direct ; le serveur VIP les écrit par la RPC (gardée par ses portes).
SELECT pg_temp.vip_patch('public.protect_table_reservation_immutable_fields()'::regprocedure, ARRAY[
  '       OR NEW.receipt_token_hash       IS DISTINCT FROM OLD.receipt_token_hash THEN',
  '       OR NEW.receipt_token_hash       IS DISTINCT FROM OLD.receipt_token_hash
       -- Tables voisines : vip_set_extra_table seulement.
       OR NEW.extra_table_ids          IS DISTINCT FROM OLD.extra_table_ids THEN']);
SELECT pg_temp.vip_patch('public.enforce_vip_host_reservation_columns()'::regprocedure, ARRAY[
  '''placement_adjustment'', ''placement_adjustment_amount''',
  '''placement_adjustment'', ''placement_adjustment_amount'',
    -- Tables voisines : vip_set_extra_table (SECURITY DEFINER) ; une écriture directe reste refusée plus haut.
    ''extra_table_ids''']);

-- ── 3. Le geste ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Ajouter (p_on = true) ou retirer (false) une table voisine à une réservation qui a déjà sa table principale.
-- Rend {reservation_id, table_id, table_label, extra_table_ids, extra_tables:[{id,label}], changed, [replayed]}.
-- Erreurs : not_allowed (42501), reservation_not_found (P0002), reservation_not_active (YU008), table_required (22023,
-- pas de table principale), table_is_main (22023), table_unknown (YU009), table_taken (YU007), request_id_* (22023).
CREATE OR REPLACE FUNCTION public.vip_set_extra_table(
  p_reservation_id uuid, p_table_id text, p_on boolean, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_kind text := CASE WHEN p_on THEN 'combine' ELSE 'uncombine' END;
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_extras text[];
  v_changed boolean := false;
  v_res jsonb;
BEGIN
  IF p_on IS NULL THEN RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023'; END IF;
  v_prev := public._vip_gesture_begin(p_request_id, v_kind);
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF p_table_id IS NULL OR p_table_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;
  r := public._vip_lock_reservation(p_reservation_id);
  IF NOT public._vip_resa_live(r.status, r.created_at, r.vip_status) OR r.status NOT IN ('paid', 'confirmed') THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  IF r.assigned_table_id IS NULL THEN
    RAISE EXCEPTION 'table_required' USING ERRCODE = '22023';
  END IF;
  IF r.assigned_table_id::text = lower(p_table_id) THEN
    RAISE EXCEPTION 'table_is_main' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(public._vip_event_layout(r.event_id)->'tables', '[]'::jsonb)) t
                  WHERE t->>'id' = lower(p_table_id)) THEN
    RAISE EXCEPTION 'table_unknown' USING ERRCODE = 'YU009';
  END IF;

  IF p_on THEN
    IF NOT lower(p_table_id) = ANY (r.extra_table_ids) THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(r.event_id::text || ':' || lower(p_table_id), 0));
      IF public._vip_table_holder(r.event_id, lower(p_table_id), r.id) IS NOT NULL THEN
        RAISE EXCEPTION 'table_taken' USING ERRCODE = 'YU007';
      END IF;
      UPDATE public.table_reservations SET extra_table_ids = array_append(extra_table_ids, lower(p_table_id))
       WHERE id = r.id;
      v_changed := true;
    END IF;
  ELSIF lower(p_table_id) = ANY (r.extra_table_ids) THEN
    UPDATE public.table_reservations SET extra_table_ids = array_remove(extra_table_ids, lower(p_table_id))
     WHERE id = r.id;
    v_changed := true;
  END IF;

  SELECT extra_table_ids INTO v_extras FROM public.table_reservations WHERE id = r.id;
  IF v_changed THEN
    PERFORM public._vip_log(r.event_id, CASE WHEN p_on THEN 'combined' ELSE 'uncombined' END, 'staff', r.id,
                            lower(p_table_id), NULL,
                            jsonb_build_object('main_table_id', r.assigned_table_id,
                                               'main_label', public._vip_table_label(r.event_id, r.assigned_table_id::text)));
  END IF;
  v_res := jsonb_build_object(
    'reservation_id', r.id, 'table_id', r.assigned_table_id,
    'table_label', public._vip_table_label(r.event_id, r.assigned_table_id::text),
    'extra_table_ids', to_jsonb(v_extras),
    'extra_tables', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x, 'label', public._vip_table_label(r.event_id, x)))
                                FROM unnest(v_extras) x), '[]'::jsonb),
    'changed', v_changed);
  RETURN public._vip_gesture_end(p_request_id, v_kind, v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_extra_table(uuid, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_extra_table(uuid, text, boolean, uuid) TO authenticated, service_role;

-- ── 4. Les lectures ───────────────────────────────────────────────────────────────────────────────────────────────────────
-- Disponibilité publique (page de soirée, paiement) : une voisine est une table prise. zone_id / pack_id NULL : elle ne
-- consomme pas une place de plus dans la catégorie (le front compte une réservation par ligne qui porte une zone).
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
  SELECT NULL::text, x, 'combined', NULL::integer, NULL::uuid, tr.status, NULL::uuid
    FROM public.table_reservations tr, unnest(tr.extra_table_ids) x
   WHERE tr.event_id = p_event_id
     AND cardinality(tr.extra_table_ids) > 0
     AND public._vip_resa_live(tr.status, tr.created_at, tr.vip_status)
  UNION ALL
  SELECT NULL::text, b.table_id, 'blocked', NULL::integer, NULL::uuid, 'blocked', NULL::uuid
    FROM (
      SELECT vb.table_id FROM public.vip_table_blocks vb WHERE vb.event_id = p_event_id
      UNION
      SELECT t->>'id' FROM jsonb_array_elements(COALESCE(public._vip_event_layout(p_event_id)->'tables', '[]'::jsonb)) t
       WHERE COALESCE((t->>'blocked')::boolean, false)
    ) b;
$function$;

-- Bloquer une table tenue comme voisine est refusé, comme une table principale.
SELECT pg_temp.vip_patch('public.vip_set_table_block(uuid, text, boolean, text)'::regprocedure, ARRAY[
  'AND (r.assigned_table_id::text = p_table_id',
  'AND (r.assigned_table_id::text = p_table_id OR p_table_id = ANY (r.extra_table_ids)']);

-- Chiffres de la soirée : une voisine est une table prise.
SELECT pg_temp.vip_patch('public._vip_event_figures(uuid, boolean)'::regprocedure, ARRAY[
  '''tables_taken'', (SELECT count(DISTINCT assigned_table_id) FROM rs WHERE assigned_table_id IS NOT NULL)',
  '''tables_taken'', (SELECT count(DISTINCT assigned_table_id) FROM rs WHERE assigned_table_id IS NOT NULL)
                    + (SELECT count(DISTINCT x) FROM rs, unnest(rs.extra_table_ids) x
                        WHERE COALESCE(rs.vip_status, ''waiting'') <> ''finished'')']);

-- Réservations de la soirée : les voisines suivent la réservation.
SELECT pg_temp.vip_patch('public.vip_tonight(uuid, integer)'::regprocedure, ARRAY[
  '''assigned_table_id'', r.assigned_table_id, ''requested_table_id'', r.requested_table_id,',
  '''assigned_table_id'', r.assigned_table_id, ''requested_table_id'', r.requested_table_id,
        ''extra_table_ids'', to_jsonb(COALESCE(r.extra_table_ids, ''{}''::text[])),']);

-- QR d'une table voisine : il ouvre la session de la table principale (même code), jamais celle d'un autre groupe.
CREATE OR REPLACE FUNCTION public._vip_session_extras(p_reservation_id uuid)
RETURNS text[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE((SELECT r.extra_table_ids FROM public.table_reservations r
                    WHERE r.id = p_reservation_id
                      AND public._vip_resa_live(r.status, r.created_at, r.vip_status)), '{}'::text[]);
$$;
REVOKE ALL ON FUNCTION public._vip_session_extras(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_session_extras(uuid) TO service_role;

SELECT pg_temp.vip_patch('public._vip_qr_resolve(text)'::regprocedure, ARRAY[
  's.table_id = q.table_id',
  '(s.table_id = q.table_id OR q.table_id = ANY (public._vip_session_extras(s.reservation_id)))']);

NOTIFY pgrst, 'reload schema';
