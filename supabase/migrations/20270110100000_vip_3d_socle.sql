-- Réservation de table en 3D, socle (lot S). Cahier : docs/audit/2026-12-11-reservation-3d/PLAN-CONSTRUCTION.md § 2.
-- ADDITIVE : aucune table, colonne ni fonction existante n'est modifiée ou retirée (une colonne ajoutée à app_settings,
-- un déclencheur AFTER ajouté à venue_floor_plans, qui ne lève jamais).
--
-- 1. Empreinte de GÉOMÉTRIE d'un plan 2D (`vip_plan_geometry_fingerprint`) et écart (`_vip_plan_geometry_diff`) : seul
--    ce qui déplace quelque chose dans la salle compte (tables : id, position, taille, forme, rotation ; murs ;
--    éléments). Prix, catégorie, couleur, capacité, numéro, nom, blocage, étiquettes, zones dessinées, photo : non (D4).
-- 2. `vip_3d_requests` (demande d'un club OU d'un organisateur), `vip_3d_packages` (paquet livré), `vip_3d_event_cuts`
--    (3D coupée pour UNE soirée d'organisateur). RLS sans policy : tout passe par les RPC.
-- 3. Coupure : déclencheur AFTER UPDATE OF layout sur venue_floor_plans → paquet `outdated` (club) ou coupure de la
--    soirée (organisateur), notification au pro ET au super admin (D6). La 3D ne revient jamais seule (D5).
-- 4. RPC pro (`vip_3d_*`), admin (`admin_vip_3d_*`), publique (`get_event_vip_3d`).
-- 5. Interrupteur `app_settings.vip_3d_enabled` (éteint) : seul le périmètre démo voit la 3D d'ici l'ouverture.
-- 6. Seau public `vip-3d` : lecture publique des fichiers, écriture et liste super admin seulement.

-- ── 1. Empreinte de géométrie ───────────────────────────────────────────────────────────────────────────────────────────
-- Nombre lu comme le front (`num`) : un nombre JSON, ou un texte décimal simple ; sinon la valeur par défaut.
CREATE OR REPLACE FUNCTION public._vip_geo_num(p jsonb, p_default numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN jsonb_typeof(p) = 'number' THEN (p #>> '{}')::numeric
    WHEN jsonb_typeof(p) = 'string' AND btrim(p #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN btrim(p #>> '{}')::numeric
    ELSE p_default
  END;
$$;
REVOKE ALL ON FUNCTION public._vip_geo_num(jsonb, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_geo_num(jsonb, numeric) TO service_role;

-- Arrondi à l'unité du plan (demi loin de zéro), borné à ± 1 000 000 : un glisser d'un demi-pixel annulé ne compte pas.
CREATE OR REPLACE FUNCTION public._vip_geo_int(p numeric)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT round(LEAST(GREATEST(COALESCE(p, 0), -1000000), 1000000))::bigint;
$$;
REVOKE ALL ON FUNCTION public._vip_geo_int(numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_geo_int(numeric) TO service_role;

-- Tables d'un plan, telles que la 3D les dessine. Une table sans id uuid est ignorée (comme `toPlanV2`), un id répété
-- ne compte qu'une fois (le premier). Formes : round ≡ circle → round ; square ≡ rectangle ≡ absent → rect.
CREATE OR REPLACE FUNCTION public._vip_plan_geometry_tables(p_layout jsonb)
RETURNS TABLE(id text, label text, x bigint, y bigint, w bigint, h bigint, shape text, rot bigint)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT DISTINCT ON (lower(e.v->>'id'))
         lower(e.v->>'id'),
         COALESCE(NULLIF(btrim(e.v->>'number'), ''), NULLIF(btrim(e.v->>'name'), ''), ''),
         public._vip_geo_int(public._vip_geo_num(e.v->'x', 0)),
         public._vip_geo_int(public._vip_geo_num(e.v->'y', 0)),
         public._vip_geo_int(GREATEST(1, public._vip_geo_num(e.v->'width', 40))),
         public._vip_geo_int(GREATEST(1, public._vip_geo_num(e.v->'height', 40))),
         CASE WHEN e.v->>'shape' IN ('round', 'circle') THEN 'round'
              WHEN e.v->>'shape' IN ('diamond', 'star') THEN e.v->>'shape'
              ELSE 'rect' END,
         ((public._vip_geo_int(public._vip_geo_num(e.v->'rotation', 0)) % 360) + 360) % 360
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_layout->'tables') = 'array' THEN p_layout->'tables' ELSE '[]'::jsonb END)
         WITH ORDINALITY AS e(v, ord)
   WHERE jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'id') = 'string'
     AND e.v->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   ORDER BY lower(e.v->>'id'), e.ord;
$$;
REVOKE ALL ON FUNCTION public._vip_plan_geometry_tables(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_plan_geometry_tables(jsonb) TO service_role;

-- Murs et éléments d'un plan, une ligne canonique chacun. Leur id ne compte pas (souvent un rang) : seule leur forme.
--   mur     : W|<épaisseur>|x,y;x,y;…   (au moins deux points lisibles, épaisseur 3 par défaut)
--   élément : E|<type>|x|y|largeur|hauteur|rotation   (type inconnu → custom)
CREATE OR REPLACE FUNCTION public._vip_plan_geometry_parts(p_layout jsonb)
RETURNS TABLE(part text, kind text, line text)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 'wall', 'wall',
         'W|' || public._vip_geo_int(public._vip_geo_num(w.v->'thickness', 3)) || '|' || pts.s
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_layout->'walls') = 'array' THEN p_layout->'walls' ELSE '[]'::jsonb END) AS w(v)
    CROSS JOIN LATERAL (
      SELECT string_agg(public._vip_geo_int(public._vip_geo_num(p.v->0, 0)) || ',' || public._vip_geo_int(public._vip_geo_num(p.v->1, 0)), ';' ORDER BY p.ord) AS s,
             count(*) AS n
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w.v->'points') = 'array' THEN w.v->'points' ELSE '[]'::jsonb END)
             WITH ORDINALITY AS p(v, ord)
       WHERE CASE WHEN jsonb_typeof(p.v) = 'array' THEN jsonb_array_length(p.v) >= 2 ELSE false END
    ) pts
   WHERE jsonb_typeof(w.v) = 'object' AND pts.n >= 2
  UNION ALL
  SELECT 'element', k.kind,
         'E|' || k.kind
         || '|' || public._vip_geo_int(public._vip_geo_num(e.v->'x', 0))
         || '|' || public._vip_geo_int(public._vip_geo_num(e.v->'y', 0))
         || '|' || public._vip_geo_int(GREATEST(1, public._vip_geo_num(e.v->'width', 40)))
         || '|' || public._vip_geo_int(GREATEST(1, public._vip_geo_num(e.v->'height', 20)))
         || '|' || (((public._vip_geo_int(public._vip_geo_num(e.v->'rotation', 0)) % 360) + 360) % 360)
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_layout->'elements') = 'array' THEN p_layout->'elements' ELSE '[]'::jsonb END) AS e(v)
    CROSS JOIN LATERAL (
      SELECT CASE WHEN e.v->>'kind' IN ('bar', 'dj', 'stage', 'entrance', 'wc', 'stairs', 'cloakroom') THEN e.v->>'kind' ELSE 'custom' END AS kind
    ) k
   WHERE jsonb_typeof(e.v) = 'object';
$$;
REVOKE ALL ON FUNCTION public._vip_plan_geometry_parts(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_plan_geometry_parts(jsonb) TO service_role;

-- Texte canonique : « vip-geo-1 » puis une ligne par table, mur, élément, triées octet par octet.
--   table : T|<id>|x|y|largeur|hauteur|forme|rotation
-- Miroir : src/vip/plan3d/fingerprint.ts (mêmes cas, src/vip/plan3d/__tests__/fixtures/plan-fingerprints.json).
CREATE OR REPLACE FUNCTION public._vip_plan_geometry_canonical(p_layout jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 'vip-geo-1' || COALESCE(E'\n' || string_agg(l.line, E'\n' ORDER BY l.line COLLATE "C"), '')
    FROM (
      SELECT 'T|' || t.id || '|' || t.x || '|' || t.y || '|' || t.w || '|' || t.h || '|' || t.shape || '|' || t.rot AS line
        FROM public._vip_plan_geometry_tables(p_layout) t
      UNION ALL
      SELECT p.line FROM public._vip_plan_geometry_parts(p_layout) p
    ) l;
$$;
REVOKE ALL ON FUNCTION public._vip_plan_geometry_canonical(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_plan_geometry_canonical(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.vip_plan_geometry_fingerprint(p_layout jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 'sha256:' || encode(sha256(convert_to(public._vip_plan_geometry_canonical(p_layout), 'UTF8')), 'hex');
$$;
REVOKE ALL ON FUNCTION public.vip_plan_geometry_fingerprint(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vip_plan_geometry_fingerprint(jsonb) TO service_role;
COMMENT ON FUNCTION public.vip_plan_geometry_fingerprint(jsonb) IS
  'Empreinte de la géométrie d''un plan 2D (ce que la 3D dessine). Prix, catégories, numéros, blocages ne la changent pas.';

-- Écart de géométrie entre deux plans, pour dire au pro ce qui a changé :
--   { changed, tables: { added, removed, moved, rotated, resized } (chacun [{id, label}]),
--     walls: { added, removed } (nombres), elements: { added, removed, moved } (types) }
-- Un élément du même type retiré ici et ajouté là est rendu « déplacé ».
CREATE OR REPLACE FUNCTION public._vip_plan_geometry_diff(p_old jsonb, p_new jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  WITH o AS (SELECT * FROM public._vip_plan_geometry_tables(p_old)),
       n AS (SELECT * FROM public._vip_plan_geometry_tables(p_new)),
       tb AS (
         SELECT COALESCE(jsonb_agg(jsonb_build_object('id', n.id, 'label', n.label) ORDER BY n.label, n.id) FILTER (WHERE o.id IS NULL), '[]'::jsonb) AS added,
                COALESCE(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) ORDER BY o.label, o.id) FILTER (WHERE n.id IS NULL), '[]'::jsonb) AS removed,
                COALESCE(jsonb_agg(jsonb_build_object('id', n.id, 'label', n.label) ORDER BY n.label, n.id)
                         FILTER (WHERE o.id IS NOT NULL AND n.id IS NOT NULL AND (o.x <> n.x OR o.y <> n.y)), '[]'::jsonb) AS moved,
                COALESCE(jsonb_agg(jsonb_build_object('id', n.id, 'label', n.label) ORDER BY n.label, n.id)
                         FILTER (WHERE o.id IS NOT NULL AND n.id IS NOT NULL AND o.rot <> n.rot), '[]'::jsonb) AS rotated,
                COALESCE(jsonb_agg(jsonb_build_object('id', n.id, 'label', n.label) ORDER BY n.label, n.id)
                         FILTER (WHERE o.id IS NOT NULL AND n.id IS NOT NULL AND (o.w <> n.w OR o.h <> n.h OR o.shape <> n.shape)), '[]'::jsonb) AS resized
           FROM o FULL JOIN n ON n.id = o.id
       ),
       po AS (SELECT part, kind, line, count(*) AS c FROM public._vip_plan_geometry_parts(p_old) GROUP BY 1, 2, 3),
       pn AS (SELECT part, kind, line, count(*) AS c FROM public._vip_plan_geometry_parts(p_new) GROUP BY 1, 2, 3),
       pd AS (
         SELECT COALESCE(po.part, pn.part) AS part, COALESCE(po.kind, pn.kind) AS kind,
                GREATEST(COALESCE(pn.c, 0) - COALESCE(po.c, 0), 0) AS added,
                GREATEST(COALESCE(po.c, 0) - COALESCE(pn.c, 0), 0) AS removed
           FROM po FULL JOIN pn ON pn.part = po.part AND pn.line = po.line
       ),
       pk AS (SELECT part, kind, sum(added)::int AS added, sum(removed)::int AS removed FROM pd GROUP BY 1, 2),
       el AS (
         SELECT COALESCE(jsonb_agg(kind ORDER BY kind) FILTER (WHERE added > removed), '[]'::jsonb) AS added,
                COALESCE(jsonb_agg(kind ORDER BY kind) FILTER (WHERE removed > added), '[]'::jsonb) AS removed,
                COALESCE(jsonb_agg(kind ORDER BY kind) FILTER (WHERE LEAST(added, removed) > 0), '[]'::jsonb) AS moved
           FROM pk WHERE part = 'element'
       ),
       wl AS (SELECT COALESCE(sum(added), 0)::int AS added, COALESCE(sum(removed), 0)::int AS removed FROM pk WHERE part = 'wall')
  SELECT jsonb_build_object(
           'changed', public._vip_plan_geometry_canonical(p_old) <> public._vip_plan_geometry_canonical(p_new),
           'tables', jsonb_build_object('added', tb.added, 'removed', tb.removed, 'moved', tb.moved, 'rotated', tb.rotated, 'resized', tb.resized),
           'walls', jsonb_build_object('added', wl.added, 'removed', wl.removed),
           'elements', jsonb_build_object('added', el.added, 'removed', el.removed, 'moved', el.moved))
    FROM tb, el, wl;
$$;
REVOKE ALL ON FUNCTION public._vip_plan_geometry_diff(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_plan_geometry_diff(jsonb, jsonb) TO service_role;

-- ── 2. Tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Une demande de plan 3D. Portée : un club OU un organisateur. Organisateur : le plan visé est celui d'une de ses
-- soirées (event_id) ou un de ses plans enregistrés (saved_plan_id). Le plan est photographié à la demande.
CREATE TABLE IF NOT EXISTS public.vip_3d_requests (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id           text REFERENCES public.venues(id) ON DELETE CASCADE,
  organizer_user_id  uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  event_id           uuid REFERENCES public.events(id) ON DELETE SET NULL,
  saved_plan_id      uuid REFERENCES public.vip_saved_plans(id) ON DELETE SET NULL,
  kind               text NOT NULL DEFAULT 'new' CHECK (kind IN ('new', 'update')),
  status             text NOT NULL DEFAULT 'to_contact' CHECK (status IN ('to_contact', 'in_progress', 'delivered', 'refused', 'cancelled')),
  contact_name       text NOT NULL CHECK (char_length(contact_name) BETWEEN 1 AND 120),
  contact_phone      text CHECK (contact_phone IS NULL OR char_length(contact_phone) <= 40),
  contact_email      text CHECK (contact_email IS NULL OR char_length(contact_email) <= 200),
  message            text CHECK (message IS NULL OR char_length(message) <= 2000),
  plan_fingerprint   text NOT NULL,
  plan_snapshot      jsonb NOT NULL,
  plan_background_url text,
  requested_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_note         text,
  refused_reason     text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  started_at         timestamptz,
  delivered_at       timestamptz,
  refused_at         timestamptz,
  cancelled_at       timestamptz,
  CONSTRAINT vip_3d_requests_scope_chk CHECK ((venue_id IS NOT NULL) <> (organizer_user_id IS NOT NULL)),
  CONSTRAINT vip_3d_requests_target_chk CHECK (
    (venue_id IS NOT NULL AND event_id IS NULL AND saved_plan_id IS NULL)
    OR (organizer_user_id IS NOT NULL AND NOT (event_id IS NOT NULL AND saved_plan_id IS NOT NULL)))
);
-- Une demande ouverte par portée.
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_3d_requests_open_venue ON public.vip_3d_requests (venue_id)
  WHERE venue_id IS NOT NULL AND status IN ('to_contact', 'in_progress');
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_3d_requests_open_org ON public.vip_3d_requests (organizer_user_id)
  WHERE organizer_user_id IS NOT NULL AND status IN ('to_contact', 'in_progress');
CREATE INDEX IF NOT EXISTS idx_vip_3d_requests_status ON public.vip_3d_requests (status, created_at DESC);
ALTER TABLE public.vip_3d_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_3d_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vip_3d_requests TO service_role;

-- Un paquet livré (images, vidéos, fichier de scène). Les fichiers vivent dans le seau `vip-3d` sous storage_prefix
-- (un dossier neuf par paquet, jamais réécrit). Les clés de manifest.tables sont les ids des tables du plan.
CREATE TABLE IF NOT EXISTS public.vip_3d_packages (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id           text REFERENCES public.venues(id) ON DELETE CASCADE,
  organizer_user_id  uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id         uuid REFERENCES public.vip_3d_requests(id) ON DELETE SET NULL,
  manifest           jsonb NOT NULL,
  storage_prefix     text NOT NULL,
  plan_fingerprint   text NOT NULL,
  plan_snapshot      jsonb NOT NULL,
  status             text NOT NULL DEFAULT 'checked' CHECK (status IN ('checked', 'active', 'outdated', 'retired')),
  owner_visible      boolean NOT NULL DEFAULT true,
  bytes_total        bigint NOT NULL DEFAULT 0,
  checks             jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  activated_at       timestamptz,
  activated_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  disabled_at        timestamptz,
  disabled_reason    text CHECK (disabled_reason IS NULL OR disabled_reason IN ('plan_changed', 'yuno')),
  plan_diff          jsonb,
  CONSTRAINT vip_3d_packages_scope_chk CHECK ((venue_id IS NOT NULL) <> (organizer_user_id IS NOT NULL))
);
-- Un seul paquet actif ou à mettre à jour par portée ET par empreinte d'origine ; un club n'a qu'un paquet actif (un
-- seul plan), un organisateur peut en avoir un par salle.
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_3d_packages_live_venue ON public.vip_3d_packages (venue_id, plan_fingerprint)
  WHERE venue_id IS NOT NULL AND status IN ('active', 'outdated');
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_3d_packages_live_org ON public.vip_3d_packages (organizer_user_id, plan_fingerprint)
  WHERE organizer_user_id IS NOT NULL AND status IN ('active', 'outdated');
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_3d_packages_active_venue ON public.vip_3d_packages (venue_id)
  WHERE venue_id IS NOT NULL AND status = 'active';
ALTER TABLE public.vip_3d_packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_3d_packages FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vip_3d_packages TO service_role;

-- 3D coupée pour UNE soirée d'organisateur (son plan a bougé) : le paquet reste actif pour ses autres soirées.
CREATE TABLE IF NOT EXISTS public.vip_3d_event_cuts (
  event_id     uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  package_id   uuid NOT NULL REFERENCES public.vip_3d_packages(id) ON DELETE CASCADE,
  cut_at       timestamptz NOT NULL DEFAULT now(),
  plan_diff    jsonb
);
CREATE INDEX IF NOT EXISTS idx_vip_3d_event_cuts_package ON public.vip_3d_event_cuts (package_id);
ALTER TABLE public.vip_3d_event_cuts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vip_3d_event_cuts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vip_3d_event_cuts TO service_role;

-- ── 5. Interrupteur (posé avant les fonctions qui le lisent) ────────────────────────────────────────────────────────────
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS vip_3d_enabled boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.app_settings.vip_3d_enabled IS
  'Réservation de table en 3D ouverte aux clients. Éteint : seules les soirées du périmètre démo la montrent (get_event_vip_3d).';

-- ── Aides internes ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- Nom et ville d'une portée, pour les listes et les notifications.
CREATE OR REPLACE FUNCTION public._vip_3d_scope_label(p_venue_id text, p_organizer_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN p_venue_id IS NOT NULL THEN
      (SELECT jsonb_build_object('scope', 'venue', 'key', 'venue:' || v.id, 'name', v.name, 'city', v.city) FROM public.venues v WHERE v.id = p_venue_id)
    ELSE
      COALESCE(
        (SELECT jsonb_build_object('scope', 'organizer', 'key', 'org:' || o.user_id, 'name', o.display_name, 'city', o.city)
           FROM public.organizer_profiles o WHERE o.user_id = p_organizer_user_id),
        jsonb_build_object('scope', 'organizer', 'key', 'org:' || p_organizer_user_id, 'name', NULL, 'city', NULL))
  END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_scope_label(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_scope_label(text, uuid) TO service_role;

-- Notification au pro : club (flux du club, rôle owner) ou organisateur.
CREATE OR REPLACE FUNCTION public._vip_3d_notify_pro(
  p_venue_id text, p_organizer_user_id uuid, p_type text, p_title text, p_message text, p_priority text,
  p_reference_id uuid, p_event_id uuid, p_metadata jsonb, p_dedup_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_venue_id IS NOT NULL THEN
    PERFORM public.emit_staff_notification(p_venue_id, 'owner', p_type, p_title, p_message, p_priority,
                                           'vip_3d', p_reference_id, p_event_id, COALESCE(p_metadata, '{}'::jsonb), p_dedup_key);
  ELSIF p_organizer_user_id IS NOT NULL THEN
    PERFORM public.emit_organizer_notification(p_organizer_user_id, p_type, p_title, p_message, p_priority,
                                               'vip_3d', p_reference_id, p_event_id, COALESCE(p_metadata, '{}'::jsonb), p_dedup_key);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_notify_pro(text, uuid, text, text, text, text, uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_notify_pro(text, uuid, text, text, text, text, uuid, uuid, jsonb, text) TO service_role;

-- Résumé d'un plan : nombre de tables et de catégories (zones) portées par ses tables.
CREATE OR REPLACE FUNCTION public._vip_3d_plan_summary(p_layout jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'tables', (SELECT count(*) FROM public._vip_plan_geometry_tables(p_layout)),
    'categories', (SELECT count(DISTINCT t->>'zoneId')
                     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_layout->'tables') = 'array' THEN p_layout->'tables' ELSE '[]'::jsonb END) t
                    WHERE COALESCE(t->>'zoneId', '') <> ''));
$$;
REVOKE ALL ON FUNCTION public._vip_3d_plan_summary(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_plan_summary(jsonb) TO service_role;

-- Ce qu'un écran pro ou admin lit d'un paquet.
CREATE OR REPLACE FUNCTION public._vip_3d_package_json(p public.vip_3d_packages, p_with_manifest boolean)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', (p).id, 'status', (p).status, 'owner_visible', (p).owner_visible, 'request_id', (p).request_id,
    'plan_fingerprint', (p).plan_fingerprint, 'storage_prefix', (p).storage_prefix, 'bytes_total', (p).bytes_total,
    'created_at', (p).created_at, 'activated_at', (p).activated_at, 'disabled_at', (p).disabled_at,
    'disabled_reason', (p).disabled_reason, 'plan_diff', (p).plan_diff,
    'plan', public._vip_3d_plan_summary((p).plan_snapshot))
    || CASE WHEN p_with_manifest THEN jsonb_build_object('manifest', (p).manifest) ELSE '{}'::jsonb END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_package_json(public.vip_3d_packages, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_package_json(public.vip_3d_packages, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public._vip_3d_request_json(r public.vip_3d_requests)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', (r).id, 'kind', (r).kind, 'status', (r).status, 'event_id', (r).event_id, 'saved_plan_id', (r).saved_plan_id,
    'contact_name', (r).contact_name, 'contact_phone', (r).contact_phone, 'contact_email', (r).contact_email,
    'message', (r).message, 'plan_fingerprint', (r).plan_fingerprint, 'plan', public._vip_3d_plan_summary((r).plan_snapshot),
    'created_at', (r).created_at, 'started_at', (r).started_at, 'delivered_at', (r).delivered_at,
    'refused_at', (r).refused_at, 'refused_reason', (r).refused_reason, 'cancelled_at', (r).cancelled_at);
$$;
REVOKE ALL ON FUNCTION public._vip_3d_request_json(public.vip_3d_requests) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_request_json(public.vip_3d_requests) TO service_role;

-- Une soirée est-elle à cet organisateur (il l'organise ou il en tient les tables) ?
CREATE OR REPLACE FUNCTION public._vip_3d_event_is_org(p_event_id uuid, p_organizer_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.events e
                  WHERE e.id = p_event_id AND p_organizer_user_id IN (e.organizer_user_id, e.tables_owner_user_id));
$$;
REVOKE ALL ON FUNCTION public._vip_3d_event_is_org(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_event_is_org(uuid, uuid) TO service_role;

-- ── 3. Coupure automatique ──────────────────────────────────────────────────────────────────────────────────────────────
-- Couvre TOUS les écrivains du plan (éditeur, plans enregistrés, anciennes pages, scripts). Ne lève jamais : une 3D ne
-- bloque pas l'enregistrement d'un plan.
CREATE OR REPLACE FUNCTION public.vip_3d_on_plan_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_old text;
  v_new text;
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_diff jsonb;
  v_label jsonb;
  v_title text;
BEGIN
  IF NEW.layout IS NOT DISTINCT FROM OLD.layout THEN RETURN NULL; END IF;

  IF NEW.event_id IS NULL THEN
    -- Plan du club : le paquet actif ne correspond plus → « à mettre à jour ».
    IF NEW.venue_id IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO v_pkg FROM public.vip_3d_packages WHERE venue_id = NEW.venue_id AND status = 'active' FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_new := public.vip_plan_geometry_fingerprint(NEW.layout);
    IF v_new = v_pkg.plan_fingerprint THEN RETURN NULL; END IF;
    v_diff := public._vip_plan_geometry_diff(v_pkg.plan_snapshot, NEW.layout);
    UPDATE public.vip_3d_packages
       SET status = 'outdated', disabled_reason = 'plan_changed', disabled_at = now(), plan_diff = v_diff, updated_at = now()
     WHERE id = v_pkg.id;
    v_label := public._vip_3d_scope_label(NEW.venue_id, NULL);
    PERFORM public._vip_3d_notify_pro(NEW.venue_id, NULL, 'vip_3d_outdated',
      'Votre plan 3D est désactivé',
      'Votre plan 2D a changé : vos clients voient le plan 2D jusqu''à la mise à jour de la 3D.',
      'high', v_pkg.id, NULL, jsonb_build_object('package_id', v_pkg.id, 'plan_diff', v_diff),
      'vip3d_outdated:' || v_pkg.id || ':' || v_new);
    v_title := 'Plan 3D coupé : ' || COALESCE(v_label->>'name', NEW.venue_id);
    PERFORM public.emit_admin_notification('admin_vip_3d_cut', v_title,
      'Le plan 2D du club a changé, sa 3D n''est plus montrée.', 'high', 'vip_3d_package', v_pkg.id::text,
      jsonb_build_object('scope_key', v_label->>'key', 'package_id', v_pkg.id, 'request_id', v_pkg.request_id, 'plan_diff', v_diff),
      'vip3d_cut:' || v_pkg.id || ':' || v_new, NULL);
    RETURN NULL;
  END IF;

  -- Plan d'une soirée : la 3D d'un organisateur valait pour cette soirée et ne vaut plus → coupure de CETTE soirée.
  IF EXISTS (SELECT 1 FROM public.vip_3d_event_cuts c WHERE c.event_id = NEW.event_id) THEN RETURN NULL; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.vip_3d_packages p JOIN public.events e ON e.id = NEW.event_id
     WHERE p.status = 'active' AND p.organizer_user_id IN (e.organizer_user_id, e.tables_owner_user_id)) THEN
    RETURN NULL;
  END IF;
  v_old := public.vip_plan_geometry_fingerprint(OLD.layout);
  v_new := public.vip_plan_geometry_fingerprint(NEW.layout);
  IF v_old = v_new THEN RETURN NULL; END IF;
  SELECT p.* INTO v_pkg
    FROM public.vip_3d_packages p JOIN public.events e ON e.id = NEW.event_id
   WHERE p.status = 'active' AND p.organizer_user_id IN (e.organizer_user_id, e.tables_owner_user_id)
     AND p.plan_fingerprint = v_old
   LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_diff := public._vip_plan_geometry_diff(v_pkg.plan_snapshot, NEW.layout);
  INSERT INTO public.vip_3d_event_cuts (event_id, package_id, plan_diff) VALUES (NEW.event_id, v_pkg.id, v_diff)
    ON CONFLICT (event_id) DO NOTHING;
  v_label := public._vip_3d_scope_label(NULL, v_pkg.organizer_user_id);
  PERFORM public._vip_3d_notify_pro(NULL, v_pkg.organizer_user_id, 'vip_3d_outdated',
    'Votre plan 3D est désactivé pour cette soirée',
    'Le plan 2D de la soirée a changé : vos clients voient le plan 2D.',
    'high', v_pkg.id, NEW.event_id, jsonb_build_object('package_id', v_pkg.id, 'event_id', NEW.event_id, 'plan_diff', v_diff),
    'vip3d_outdated:' || v_pkg.id || ':' || NEW.event_id || ':' || v_new);
  v_title := 'Plan 3D coupé : ' || COALESCE(v_label->>'name', 'organisateur');
  PERFORM public.emit_admin_notification('admin_vip_3d_cut', v_title,
    'Le plan 2D d''une soirée a changé, sa 3D n''est plus montrée pour cette soirée.', 'high', 'vip_3d_package', v_pkg.id::text,
    jsonb_build_object('scope_key', v_label->>'key', 'package_id', v_pkg.id, 'request_id', v_pkg.request_id,
                       'event_id', NEW.event_id, 'plan_diff', v_diff),
    'vip3d_cut:' || v_pkg.id || ':' || NEW.event_id || ':' || v_new, NEW.event_id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_on_plan_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_vip_3d_plan_change ON public.venue_floor_plans;
CREATE TRIGGER trg_vip_3d_plan_change AFTER UPDATE OF layout ON public.venue_floor_plans
  FOR EACH ROW EXECUTE FUNCTION public.vip_3d_on_plan_change();

-- ── 4a. RPC du pro ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- Porte commune : exactement une portée, et le droit de gérer le VIP de cette portée.
CREATE OR REPLACE FUNCTION public._vip_3d_gate(p_venue_id text, p_organizer_user_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF (p_venue_id IS NULL) = (p_organizer_user_id IS NULL) THEN
    RAISE EXCEPTION 'vip_scope_required' USING ERRCODE = '22023';
  END IF;
  IF NOT ((p_venue_id IS NOT NULL AND public._vip_can_manage(auth.uid(), p_venue_id, NULL))
       OR (p_organizer_user_id IS NOT NULL AND public._vip_can_manage_org(auth.uid(), p_organizer_user_id))) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_gate(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_gate(text, uuid) TO service_role;

-- État de la 3D d'une portée, pour l'onglet 3D de la Console.
--   club        : vip_3d_state(venue)                       → le plan du club et son paquet
--   organisateur: vip_3d_state(NULL, orga, soirée?)         → ses paquets ; avec une soirée, le plan de CETTE soirée
CREATE OR REPLACE FUNCTION public.vip_3d_state(p_venue_id text DEFAULT NULL, p_organizer_user_id uuid DEFAULT NULL, p_event_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_layout jsonb;
  v_plan_at timestamptz;
  v_fp text;
  v_req public.vip_3d_requests%ROWTYPE;
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_cut public.vip_3d_event_cuts%ROWTYPE;
  v_has_cut boolean := false;
  v_can boolean := false;
  v_packages jsonb := '[]'::jsonb;
  v_contact jsonb;
BEGIN
  PERFORM public._vip_3d_gate(p_venue_id, p_organizer_user_id);

  IF p_venue_id IS NOT NULL THEN
    SELECT fp.layout, fp.updated_at INTO v_layout, v_plan_at
      FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL;
  ELSIF p_event_id IS NOT NULL THEN
    IF NOT public._vip_3d_event_is_org(p_event_id, p_organizer_user_id) THEN
      RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
    END IF;
    SELECT fp.layout, fp.updated_at INTO v_layout, v_plan_at FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id;
  END IF;
  IF v_layout IS NOT NULL THEN v_fp := public.vip_plan_geometry_fingerprint(v_layout); END IF;

  -- La demande ouverte, sinon la dernière.
  SELECT * INTO v_req FROM public.vip_3d_requests r
   WHERE (p_venue_id IS NOT NULL AND r.venue_id = p_venue_id) OR (p_organizer_user_id IS NOT NULL AND r.organizer_user_id = p_organizer_user_id)
   ORDER BY (r.status IN ('to_contact', 'in_progress')) DESC, r.created_at DESC
   LIMIT 1;

  IF p_venue_id IS NOT NULL THEN
    SELECT * INTO v_pkg FROM public.vip_3d_packages p
     WHERE p.venue_id = p_venue_id AND p.status IN ('active', 'outdated')
     ORDER BY (p.status = 'active') DESC, p.activated_at DESC NULLS LAST
     LIMIT 1;
    v_can := v_pkg.id IS NOT NULL AND v_pkg.status = 'outdated' AND v_pkg.disabled_reason = 'plan_changed'
             AND v_fp IS NOT NULL AND v_pkg.plan_fingerprint = v_fp;
  ELSE
    SELECT COALESCE(jsonb_agg(public._vip_3d_package_json(p, false) ORDER BY p.activated_at DESC NULLS LAST), '[]'::jsonb)
      INTO v_packages
      FROM public.vip_3d_packages p
     WHERE p.organizer_user_id = p_organizer_user_id AND p.status IN ('active', 'outdated');
    IF p_event_id IS NOT NULL THEN
      SELECT * INTO v_cut FROM public.vip_3d_event_cuts c WHERE c.event_id = p_event_id;
      v_has_cut := FOUND;
      IF v_has_cut THEN
        SELECT * INTO v_pkg FROM public.vip_3d_packages p WHERE p.id = v_cut.package_id;
        v_can := v_pkg.status = 'active' AND v_fp IS NOT NULL AND v_pkg.plan_fingerprint = v_fp;
      ELSIF v_fp IS NOT NULL THEN
        SELECT * INTO v_pkg FROM public.vip_3d_packages p
         WHERE p.organizer_user_id = p_organizer_user_id AND p.status IN ('active', 'outdated') AND p.plan_fingerprint = v_fp
         ORDER BY (p.status = 'active') DESC
         LIMIT 1;
      END IF;
    END IF;
  END IF;

  SELECT jsonb_build_object(
           'name', NULLIF(btrim(COALESCE(pr.first_name, '') || ' ' || COALESCE(pr.last_name, '')), ''),
           'phone', pr.phone, 'email', pr.email)
    INTO v_contact FROM public.profiles pr WHERE pr.id = v_uid;

  RETURN jsonb_build_object(
    'scope', CASE WHEN p_venue_id IS NOT NULL THEN 'venue' ELSE 'organizer' END,
    'enabled', COALESCE((SELECT a.vip_3d_enabled FROM public.app_settings a WHERE a.id = 'global'), false),
    'plan', CASE WHEN v_layout IS NULL THEN NULL
                 ELSE public._vip_3d_plan_summary(v_layout) || jsonb_build_object('fingerprint', v_fp, 'updated_at', v_plan_at) END,
    'request', CASE WHEN v_req.id IS NULL THEN NULL ELSE public._vip_3d_request_json(v_req) END,
    'package', CASE WHEN v_pkg.id IS NULL THEN NULL ELSE public._vip_3d_package_json(v_pkg, true) END,
    'packages', v_packages,
    'event_cut', CASE WHEN v_has_cut THEN jsonb_build_object('event_id', v_cut.event_id, 'package_id', v_cut.package_id,
                                                              'cut_at', v_cut.cut_at, 'plan_diff', v_cut.plan_diff) END,
    'can_reactivate', COALESCE(v_can, false),
    'contact', COALESCE(v_contact, '{}'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_state(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_state(text, uuid, uuid) TO authenticated, service_role;

-- Demander un plan 3D (ou sa mise à jour). Club : le plan du club. Organisateur : le plan d'une de ses soirées
-- (p_event_id) ou un de ses plans enregistrés (p_saved_plan_id). Une demande ouverte par portée.
CREATE OR REPLACE FUNCTION public.vip_3d_request(
  p_venue_id text DEFAULT NULL, p_organizer_user_id uuid DEFAULT NULL, p_event_id uuid DEFAULT NULL, p_saved_plan_id uuid DEFAULT NULL,
  p_contact_name text DEFAULT NULL, p_contact_phone text DEFAULT NULL, p_contact_email text DEFAULT NULL, p_message text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_layout jsonb;
  v_bg text;
  v_kind text;
  v_id uuid;
  v_name text := NULLIF(btrim(COALESCE(p_contact_name, '')), '');
  v_phone text := NULLIF(btrim(COALESCE(p_contact_phone, '')), '');
  v_email text := NULLIF(btrim(COALESCE(p_contact_email, '')), '');
  v_message text := NULLIF(btrim(COALESCE(p_message, '')), '');
  v_label jsonb;
BEGIN
  PERFORM public._vip_3d_gate(p_venue_id, p_organizer_user_id);
  IF v_name IS NULL OR (v_phone IS NULL AND v_email IS NULL)
     OR char_length(v_name) > 120 OR char_length(COALESCE(v_phone, '')) > 40 OR char_length(COALESCE(v_email, '')) > 200
     OR char_length(COALESCE(v_message, '')) > 2000 THEN
    RAISE EXCEPTION 'vip_3d_contact_required' USING ERRCODE = '22023';
  END IF;

  IF p_venue_id IS NOT NULL THEN
    IF p_event_id IS NOT NULL OR p_saved_plan_id IS NOT NULL THEN RAISE EXCEPTION 'vip_scope_required' USING ERRCODE = '22023'; END IF;
    SELECT fp.layout, fp.background_image_url INTO v_layout, v_bg
      FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL;
  ELSE
    IF (p_event_id IS NULL) = (p_saved_plan_id IS NULL) THEN RAISE EXCEPTION 'vip_3d_target_required' USING ERRCODE = '22023'; END IF;
    IF p_event_id IS NOT NULL THEN
      IF NOT public._vip_3d_event_is_org(p_event_id, p_organizer_user_id) THEN
        RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
      END IF;
      SELECT fp.layout, fp.background_image_url INTO v_layout, v_bg FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id;
    ELSE
      SELECT sp.layout, sp.background_image_url INTO v_layout, v_bg
        FROM public.vip_saved_plans sp WHERE sp.id = p_saved_plan_id AND sp.organizer_user_id = p_organizer_user_id;
    END IF;
  END IF;
  IF v_layout IS NULL OR (SELECT count(*) FROM public._vip_plan_geometry_tables(v_layout)) = 0 THEN
    RAISE EXCEPTION 'vip_3d_plan_required' USING ERRCODE = '22023';
  END IF;

  v_kind := CASE WHEN EXISTS (
      SELECT 1 FROM public.vip_3d_packages p
       WHERE p.status IN ('active', 'outdated')
         AND ((p_venue_id IS NOT NULL AND p.venue_id = p_venue_id) OR (p_organizer_user_id IS NOT NULL AND p.organizer_user_id = p_organizer_user_id)))
    THEN 'update' ELSE 'new' END;

  BEGIN
    INSERT INTO public.vip_3d_requests (venue_id, organizer_user_id, event_id, saved_plan_id, kind, contact_name, contact_phone,
                                        contact_email, message, plan_fingerprint, plan_snapshot, plan_background_url, requested_by)
    VALUES (p_venue_id, p_organizer_user_id, p_event_id, p_saved_plan_id, v_kind, v_name, v_phone, v_email, v_message,
            public.vip_plan_geometry_fingerprint(v_layout), v_layout, v_bg, v_uid)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'vip_3d_request_open' USING ERRCODE = '23505';
  END;

  v_label := public._vip_3d_scope_label(p_venue_id, p_organizer_user_id);
  PERFORM public.emit_admin_notification('admin_vip_3d_request',
    'Demande de plan 3D : ' || COALESCE(v_label->>'name', '?'),
    concat_ws(' · ', NULLIF(v_label->>'city', ''), v_name, COALESCE(v_phone, v_email),
              CASE WHEN v_kind = 'update' THEN 'mise à jour' ELSE 'nouvelle' END),
    'normal', 'vip_3d_request', v_id::text,
    jsonb_build_object('scope_key', v_label->>'key', 'request_id', v_id, 'kind', v_kind),
    'vip3d_request:' || v_id, p_event_id);
  RETURN jsonb_build_object('request_id', v_id, 'kind', v_kind, 'status', 'to_contact');
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_request(text, uuid, uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_request(text, uuid, uuid, uuid, text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.vip_3d_cancel_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_req public.vip_3d_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_req FROM public.vip_3d_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_request_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._vip_3d_gate(v_req.venue_id, v_req.organizer_user_id);
  IF v_req.status NOT IN ('to_contact', 'in_progress') THEN
    RAISE EXCEPTION 'vip_3d_request_closed' USING ERRCODE = '22023';
  END IF;
  UPDATE public.vip_3d_requests SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = p_request_id;
  RETURN jsonb_build_object('request_id', p_request_id, 'status', 'cancelled');
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_cancel_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_cancel_request(uuid) TO authenticated, service_role;

-- « Montrer la 3D à mes clients ». Sans p_package_id : le paquet du club, ou tous ceux de l'organisateur.
CREATE OR REPLACE FUNCTION public.vip_3d_set_visible(
  p_venue_id text DEFAULT NULL, p_organizer_user_id uuid DEFAULT NULL, p_visible boolean DEFAULT true, p_package_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_n int;
BEGIN
  PERFORM public._vip_3d_gate(p_venue_id, p_organizer_user_id);
  IF public.is_support_session() THEN RAISE EXCEPTION 'support_session_forbidden' USING ERRCODE = '42501'; END IF;
  IF p_visible IS NULL THEN RAISE EXCEPTION 'vip_3d_visible_required' USING ERRCODE = '22023'; END IF;
  UPDATE public.vip_3d_packages p
     SET owner_visible = p_visible, updated_at = now()
   WHERE p.status IN ('active', 'outdated')
     AND ((p_venue_id IS NOT NULL AND p.venue_id = p_venue_id) OR (p_organizer_user_id IS NOT NULL AND p.organizer_user_id = p_organizer_user_id))
     AND (p_package_id IS NULL OR p.id = p_package_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE EXCEPTION 'vip_3d_package_not_found' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object('visible', p_visible, 'packages', v_n);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_set_visible(text, uuid, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_set_visible(text, uuid, boolean, uuid) TO authenticated, service_role;

-- « Réactiver la 3D » : seulement si le plan vivant est REDEVENU celui du paquet (vérifié ici). Jamais automatique.
--   club         : le paquet « à mettre à jour » pour cause de plan changé redevient actif ;
--   organisateur : la coupure de la soirée p_event_id est levée.
CREATE OR REPLACE FUNCTION public.vip_3d_reactivate(p_venue_id text DEFAULT NULL, p_organizer_user_id uuid DEFAULT NULL, p_event_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_layout jsonb;
  v_fp text;
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_cut public.vip_3d_event_cuts%ROWTYPE;
BEGIN
  PERFORM public._vip_3d_gate(p_venue_id, p_organizer_user_id);
  IF public.is_support_session() THEN RAISE EXCEPTION 'support_session_forbidden' USING ERRCODE = '42501'; END IF;

  IF p_venue_id IS NOT NULL THEN
    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL;
    IF v_layout IS NULL THEN RAISE EXCEPTION 'vip_3d_plan_required' USING ERRCODE = '22023'; END IF;
    v_fp := public.vip_plan_geometry_fingerprint(v_layout);
    SELECT * INTO v_pkg FROM public.vip_3d_packages p
     WHERE p.venue_id = p_venue_id AND p.status = 'outdated' AND p.disabled_reason = 'plan_changed' AND p.plan_fingerprint = v_fp
     FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_plan_differs' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM public.vip_3d_packages p WHERE p.venue_id = p_venue_id AND p.status = 'active') THEN
      RAISE EXCEPTION 'vip_3d_superseded' USING ERRCODE = '22023';
    END IF;
    UPDATE public.vip_3d_packages
       SET status = 'active', disabled_reason = NULL, disabled_at = NULL, plan_diff = NULL, updated_at = now()
     WHERE id = v_pkg.id;
    RETURN jsonb_build_object('package_id', v_pkg.id, 'status', 'active');
  END IF;

  IF p_event_id IS NULL THEN RAISE EXCEPTION 'vip_3d_target_required' USING ERRCODE = '22023'; END IF;
  IF NOT public._vip_3d_event_is_org(p_event_id, p_organizer_user_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_cut FROM public.vip_3d_event_cuts c WHERE c.event_id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_package_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_pkg FROM public.vip_3d_packages p WHERE p.id = v_cut.package_id;
  SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id;
  IF v_layout IS NULL OR v_pkg.organizer_user_id IS DISTINCT FROM p_organizer_user_id OR v_pkg.status <> 'active'
     OR public.vip_plan_geometry_fingerprint(v_layout) <> v_pkg.plan_fingerprint THEN
    RAISE EXCEPTION 'vip_3d_plan_differs' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.vip_3d_event_cuts WHERE event_id = p_event_id;
  RETURN jsonb_build_object('package_id', v_pkg.id, 'event_id', p_event_id, 'status', 'active');
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_reactivate(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_reactivate(text, uuid, uuid) TO authenticated, service_role;

-- À BLANC : enregistrer ce plan (club p_venue_id, ou soirée p_event_id) couperait-il la 3D, et pourquoi ?
--   cuts            : une 3D montrée aujourd'hui ne le serait plus (fenêtre de double validation)
--   restores        : ce plan est celui d'une 3D coupée → « Réactiver la 3D » sera proposé
--   loses_club_3d   : la soirée suivait le plan du club 3D ; avec un plan propre elle n'aura pas la 3D du club
--   affects_request : une demande est ouverte et ce plan n'est plus celui de la demande
CREATE OR REPLACE FUNCTION public.vip_3d_plan_impact(p_venue_id text, p_event_id uuid, p_layout jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_new text;
  v_cur jsonb;
  v_cur_fp text;
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_req public.vip_3d_requests%ROWTYPE;
  v_ev record;
  v_cuts boolean := false;
  v_restores boolean := false;
  v_loses boolean := false;
  v_affects boolean := false;
  v_diff jsonb;
  v_pkg_id uuid;
BEGIN
  PERFORM public._vip_one_scope(p_venue_id, p_event_id);
  IF NOT public._vip_can_manage(auth.uid(), p_venue_id, p_event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  v_new := public.vip_plan_geometry_fingerprint(p_layout);

  IF p_event_id IS NULL THEN
    SELECT fp.layout INTO v_cur FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL;
    SELECT * INTO v_pkg FROM public.vip_3d_packages p WHERE p.venue_id = p_venue_id AND p.status = 'active';
    IF FOUND THEN
      v_pkg_id := v_pkg.id;
      v_cuts := v_pkg.plan_fingerprint <> v_new;
      IF v_cuts THEN v_diff := public._vip_plan_geometry_diff(v_pkg.plan_snapshot, p_layout); END IF;
    ELSE
      SELECT * INTO v_pkg FROM public.vip_3d_packages p
       WHERE p.venue_id = p_venue_id AND p.status = 'outdated' AND p.disabled_reason = 'plan_changed' AND p.plan_fingerprint = v_new;
      IF FOUND THEN v_pkg_id := v_pkg.id; v_restores := true; END IF;
    END IF;
    SELECT * INTO v_req FROM public.vip_3d_requests r WHERE r.venue_id = p_venue_id AND r.status IN ('to_contact', 'in_progress');
  ELSE
    SELECT e.id, COALESCE(e.venue_id, e.partner_venue_id) AS club, e.organizer_user_id, e.tables_owner_user_id
      INTO v_ev FROM public.events e WHERE e.id = p_event_id;
    SELECT fp.layout INTO v_cur FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id;
    IF v_cur IS NULL THEN
      -- Pas encore de plan propre : la soirée suit le plan du club. Un plan propre lui fait quitter la 3D du club.
      IF v_ev.club IS NOT NULL THEN
        SELECT * INTO v_pkg FROM public.vip_3d_packages p WHERE p.venue_id = v_ev.club AND p.status = 'active';
        IF FOUND AND v_pkg.plan_fingerprint = public.vip_plan_geometry_fingerprint(
             (SELECT fp.layout FROM public.venue_floor_plans fp WHERE fp.venue_id = v_ev.club AND fp.event_id IS NULL)) THEN
          v_loses := true; v_pkg_id := v_pkg.id;
        END IF;
      END IF;
    ELSIF EXISTS (SELECT 1 FROM public.vip_3d_event_cuts c WHERE c.event_id = p_event_id) THEN
      SELECT p.* INTO v_pkg FROM public.vip_3d_event_cuts c JOIN public.vip_3d_packages p ON p.id = c.package_id WHERE c.event_id = p_event_id;
      v_pkg_id := v_pkg.id;
      v_restores := v_pkg.status = 'active' AND v_pkg.plan_fingerprint = v_new;
    ELSE
      v_cur_fp := public.vip_plan_geometry_fingerprint(v_cur);
      SELECT * INTO v_pkg FROM public.vip_3d_packages p
       WHERE p.status = 'active' AND p.organizer_user_id IN (v_ev.organizer_user_id, v_ev.tables_owner_user_id) AND p.plan_fingerprint = v_cur_fp
       LIMIT 1;
      IF FOUND THEN
        v_pkg_id := v_pkg.id;
        v_cuts := v_new <> v_cur_fp;
        IF v_cuts THEN v_diff := public._vip_plan_geometry_diff(v_pkg.plan_snapshot, p_layout); END IF;
      END IF;
    END IF;
    SELECT * INTO v_req FROM public.vip_3d_requests r
     WHERE r.event_id = p_event_id AND r.status IN ('to_contact', 'in_progress') LIMIT 1;
  END IF;

  IF v_req.id IS NOT NULL AND v_req.plan_fingerprint <> v_new THEN
    v_affects := true;
    IF v_diff IS NULL THEN v_diff := public._vip_plan_geometry_diff(v_req.plan_snapshot, p_layout); END IF;
  END IF;
  IF v_cur_fp IS NULL AND v_cur IS NOT NULL THEN v_cur_fp := public.vip_plan_geometry_fingerprint(v_cur); END IF;

  RETURN jsonb_build_object(
    'cuts', v_cuts, 'restores', v_restores, 'loses_club_3d', v_loses, 'affects_request', v_affects,
    'changes_geometry', v_cur IS NULL OR v_cur_fp <> v_new,
    'package_id', v_pkg_id, 'request_id', v_req.id, 'fingerprint', v_new, 'diff', v_diff);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_3d_plan_impact(text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_3d_plan_impact(text, uuid, jsonb) TO authenticated, service_role;

-- ── 4b. RPC publique ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Le paquet 3D à montrer pour une soirée, ou NULL (la page garde alors le parcours 2D d'aujourd'hui).
--   club         : la soirée suit le plan du club (pas de plan propre), paquet actif du club, même empreinte ;
--   organisateur : la soirée a son plan, un paquet actif de son organisateur a cette empreinte, pas de coupure.
-- Rendu : fichier de scène, dossier des fichiers, et le strict nécessaire du plan (ids, catégorie, formule, capacité)
-- pour relier une table à son prix ; le numéro des tables n'est rendu que si le client choisit sa table.
CREATE OR REPLACE FUNCTION public.get_event_vip_3d(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ev record;
  v_layout jsonb;
  v_own boolean;
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_picks boolean := true;
BEGIN
  IF p_event_id IS NULL THEN RETURN NULL; END IF;
  SELECT e.id, e.is_active, e.tables_enabled, e.cancelled_at, e.status, e.tables_mode,
         COALESCE(e.venue_id, e.partner_venue_id) AS club, e.organizer_user_id, e.tables_owner_user_id
    INTO v_ev FROM public.events e WHERE e.id = p_event_id;
  IF NOT FOUND OR NOT COALESCE(v_ev.is_active, false) OR NOT COALESCE(v_ev.tables_enabled, false)
     OR v_ev.cancelled_at IS NOT NULL OR v_ev.status IS DISTINCT FROM 'active' OR v_ev.tables_mode IS NOT DISTINCT FROM 'basic' THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.vip_3d_event_cuts c WHERE c.event_id = p_event_id) THEN RETURN NULL; END IF;

  SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id;
  v_own := FOUND;
  IF NOT v_own THEN
    IF v_ev.club IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO v_pkg FROM public.vip_3d_packages p WHERE p.venue_id = v_ev.club AND p.status = 'active' AND p.owner_visible;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = v_ev.club AND fp.event_id IS NULL;
    IF v_layout IS NULL OR public.vip_plan_geometry_fingerprint(v_layout) <> v_pkg.plan_fingerprint THEN RETURN NULL; END IF;
    SELECT COALESCE(v.vip_placement_enabled, false) INTO v_picks FROM public.venues v WHERE v.id = v_ev.club;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.vip_3d_packages p
                    WHERE p.status = 'active' AND p.owner_visible
                      AND p.organizer_user_id IN (v_ev.organizer_user_id, v_ev.tables_owner_user_id)) THEN
      RETURN NULL;
    END IF;
    SELECT * INTO v_pkg FROM public.vip_3d_packages p
     WHERE p.status = 'active' AND p.owner_visible
       AND p.organizer_user_id IN (v_ev.organizer_user_id, v_ev.tables_owner_user_id)
       AND p.plan_fingerprint = public.vip_plan_geometry_fingerprint(v_layout)
     LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;

  -- Interrupteur : éteint, seules les soirées du périmètre démo montrent la 3D.
  IF NOT COALESCE((SELECT a.vip_3d_enabled FROM public.app_settings a WHERE a.id = 'global'), false)
     AND NOT (p_event_id = ANY (public.demo_event_ids())) THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'package_id', v_pkg.id,
    'scope', CASE WHEN v_pkg.venue_id IS NOT NULL THEN 'venue' ELSE 'organizer' END,
    'bucket', 'vip-3d',
    'storage_prefix', v_pkg.storage_prefix,
    'plan_fingerprint', v_pkg.plan_fingerprint,
    'client_picks', v_picks,
    'manifest', v_pkg.manifest,
    'plan_tables', (
      SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'id', lower(t->>'id'),
               'number', CASE WHEN v_picks THEN COALESCE(NULLIF(btrim(t->>'number'), ''), NULLIF(btrim(t->>'name'), '')) END,
               'zone_id', NULLIF(t->>'zoneId', ''),
               'pack_id', NULLIF(t->>'packId', ''),
               'capacity', public._vip_geo_num(t->'capacity', NULL),
               'max_extra', public._vip_geo_num(t->'maxExtraPersons', NULL),
               'blocked', CASE WHEN t->'blocked' = 'true'::jsonb THEN true END))), '[]'::jsonb)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_layout->'tables') = 'array' THEN v_layout->'tables' ELSE '[]'::jsonb END) t
       WHERE jsonb_typeof(t) = 'object' AND v_pkg.manifest->'tables' ? lower(t->>'id')));
END;
$$;
REVOKE ALL ON FUNCTION public.get_event_vip_3d(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_event_vip_3d(uuid) TO anon, authenticated, service_role;

-- ── 4c. RPC du super admin ──────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._vip_3d_admin_gate()
RETURNS void
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_admin_gate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_admin_gate() TO service_role;

-- Plan VIVANT visé par une demande ou par une portée : club → plan du club ; organisateur → plan de la soirée, ou plan
-- enregistré.
CREATE OR REPLACE FUNCTION public._vip_3d_target_plan(p_venue_id text, p_event_id uuid, p_saved_plan_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN p_venue_id IS NOT NULL THEN
      (SELECT jsonb_build_object('layout', fp.layout, 'background_image_url', fp.background_image_url, 'updated_at', fp.updated_at)
         FROM public.venue_floor_plans fp WHERE fp.venue_id = p_venue_id AND fp.event_id IS NULL)
    WHEN p_event_id IS NOT NULL THEN
      (SELECT jsonb_build_object('layout', fp.layout, 'background_image_url', fp.background_image_url, 'updated_at', fp.updated_at)
         FROM public.venue_floor_plans fp WHERE fp.event_id = p_event_id)
    WHEN p_saved_plan_id IS NOT NULL THEN
      (SELECT jsonb_build_object('layout', sp.layout, 'background_image_url', sp.background_image_url, 'updated_at', sp.updated_at)
         FROM public.vip_saved_plans sp WHERE sp.id = p_saved_plan_id)
  END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_target_plan(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_target_plan(text, uuid, uuid) TO service_role;

-- Liste : les demandes (filtrées par état si p_status) et les paquets vivants (actifs, à mettre à jour, contrôlés).
CREATE OR REPLACE FUNCTION public.admin_vip_3d_requests(p_status text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public._vip_3d_admin_gate();
  RETURN jsonb_build_object(
    'requests', (
      SELECT COALESCE(jsonb_agg(
               public._vip_3d_request_json(r)
               || jsonb_build_object(
                    'account', public._vip_3d_scope_label(r.venue_id, r.organizer_user_id),
                    'admin_note', r.admin_note,
                    'package_status', (SELECT p.status FROM public.vip_3d_packages p
                                        WHERE ((r.venue_id IS NOT NULL AND p.venue_id = r.venue_id)
                                            OR (r.organizer_user_id IS NOT NULL AND p.organizer_user_id = r.organizer_user_id))
                                          AND p.status IN ('active', 'outdated')
                                        ORDER BY (p.status = 'active') DESC LIMIT 1))
               ORDER BY (r.status IN ('to_contact', 'in_progress')) DESC, r.created_at DESC), '[]'::jsonb)
        FROM public.vip_3d_requests r
       WHERE p_status IS NULL OR r.status = p_status),
    'packages', (
      SELECT COALESCE(jsonb_agg(
               public._vip_3d_package_json(p, false)
               || jsonb_build_object(
                    'account', public._vip_3d_scope_label(p.venue_id, p.organizer_user_id),
                    'event_cuts', (SELECT count(*) FROM public.vip_3d_event_cuts c WHERE c.package_id = p.id))
               ORDER BY p.updated_at DESC), '[]'::jsonb)
        FROM public.vip_3d_packages p
       WHERE p.status IN ('active', 'outdated', 'checked')),
    'enabled', COALESCE((SELECT a.vip_3d_enabled FROM public.app_settings a WHERE a.id = 'global'), false));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_requests(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_requests(text) TO authenticated, service_role;

-- Une demande : contact, plan photographié à la demande (base de l'export), plan vivant, écart depuis la demande,
-- historique de la portée, paquets de la portée.
CREATE OR REPLACE FUNCTION public.admin_vip_3d_request(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_req public.vip_3d_requests%ROWTYPE;
  v_live jsonb;
BEGIN
  PERFORM public._vip_3d_admin_gate();
  SELECT * INTO v_req FROM public.vip_3d_requests WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_request_not_found' USING ERRCODE = 'P0002'; END IF;
  v_live := public._vip_3d_target_plan(v_req.venue_id, v_req.event_id, v_req.saved_plan_id);
  RETURN jsonb_build_object(
    'request', public._vip_3d_request_json(v_req) || jsonb_build_object('admin_note', v_req.admin_note, 'requested_by', v_req.requested_by),
    'account', public._vip_3d_scope_label(v_req.venue_id, v_req.organizer_user_id),
    'event', (SELECT jsonb_build_object('id', e.id, 'title', e.title, 'start_at', e.start_at) FROM public.events e WHERE e.id = v_req.event_id),
    'plan_snapshot', v_req.plan_snapshot,
    'plan_background_url', v_req.plan_background_url,
    'live_plan', CASE WHEN v_live IS NULL THEN NULL ELSE
       v_live || jsonb_build_object('fingerprint', public.vip_plan_geometry_fingerprint(v_live->'layout')) END,
    'changed_since_request', CASE WHEN v_live IS NULL THEN NULL ELSE public._vip_plan_geometry_diff(v_req.plan_snapshot, v_live->'layout') END,
    'history', (
      SELECT COALESCE(jsonb_agg(public._vip_3d_request_json(r) ORDER BY r.created_at DESC), '[]'::jsonb)
        FROM public.vip_3d_requests r
       WHERE r.id <> v_req.id
         AND ((v_req.venue_id IS NOT NULL AND r.venue_id = v_req.venue_id)
           OR (v_req.organizer_user_id IS NOT NULL AND r.organizer_user_id = v_req.organizer_user_id))),
    'packages', (
      SELECT COALESCE(jsonb_agg(public._vip_3d_package_json(p, true) || jsonb_build_object('checks', p.checks) ORDER BY p.created_at DESC), '[]'::jsonb)
        FROM public.vip_3d_packages p
       WHERE (v_req.venue_id IS NOT NULL AND p.venue_id = v_req.venue_id)
          OR (v_req.organizer_user_id IS NOT NULL AND p.organizer_user_id = v_req.organizer_user_id)));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_request(uuid) TO authenticated, service_role;

-- Gestes sur une demande : 'start' (accepter : passe en fabrication), 'refuse' (motif obligatoire, le pro est prévenu),
-- 'note' (note interne). Accepter et refuser sont écrits au journal d'audit.
CREATE OR REPLACE FUNCTION public.admin_vip_3d_request_set(p_id uuid, p_action text, p_note text DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_req public.vip_3d_requests%ROWTYPE;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  PERFORM public._vip_3d_admin_gate();
  SELECT * INTO v_req FROM public.vip_3d_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_request_not_found' USING ERRCODE = 'P0002'; END IF;

  IF p_action = 'note' THEN
    UPDATE public.vip_3d_requests SET admin_note = NULLIF(btrim(COALESCE(p_note, '')), ''), updated_at = now() WHERE id = p_id;
  ELSIF p_action = 'start' THEN
    IF v_req.status <> 'to_contact' THEN RAISE EXCEPTION 'vip_3d_request_closed' USING ERRCODE = '22023'; END IF;
    UPDATE public.vip_3d_requests
       SET status = 'in_progress', started_at = now(), updated_at = now(),
           admin_note = COALESCE(NULLIF(btrim(COALESCE(p_note, '')), ''), admin_note)
     WHERE id = p_id;
    INSERT INTO public.admin_audit_log (admin_id, action, entity_type, entity_id, metadata)
    VALUES (auth.uid(), 'vip_3d_request_start', 'vip_3d_request', p_id::text, jsonb_build_object('reason', v_reason));
  ELSIF p_action = 'refuse' THEN
    IF v_req.status NOT IN ('to_contact', 'in_progress') THEN RAISE EXCEPTION 'vip_3d_request_closed' USING ERRCODE = '22023'; END IF;
    IF v_reason IS NULL THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
    UPDATE public.vip_3d_requests
       SET status = 'refused', refused_at = now(), refused_reason = v_reason, updated_at = now(),
           admin_note = COALESCE(NULLIF(btrim(COALESCE(p_note, '')), ''), admin_note)
     WHERE id = p_id;
    INSERT INTO public.admin_audit_log (admin_id, action, entity_type, entity_id, metadata)
    VALUES (auth.uid(), 'vip_3d_request_refuse', 'vip_3d_request', p_id::text, jsonb_build_object('reason', v_reason));
    -- Texte du refus : à valider par Paul (Q5). D'ici là le titre reste un repère, l'écran n'affiche rien.
    PERFORM public._vip_3d_notify_pro(v_req.venue_id, v_req.organizer_user_id, 'vip_3d_refused',
      '[à valider]', '[à valider]', 'normal', p_id, v_req.event_id,
      jsonb_build_object('request_id', p_id), 'vip3d_refused:' || p_id);
  ELSE
    RAISE EXCEPTION 'vip_3d_action_unknown' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req FROM public.vip_3d_requests WHERE id = p_id;
  RETURN public._vip_3d_request_json(v_req) || jsonb_build_object('admin_note', v_req.admin_note);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_request_set(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_request_set(uuid, text, text, text) TO authenticated, service_role;

-- Fichiers cités par un fichier de scène (format v1) : vues (image, lumières), vues assises, vignettes, vols.
CREATE OR REPLACE FUNCTION public._vip_3d_manifest_files(p_manifest jsonb)
RETURNS TABLE(kind text, name text)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 'view', v.value->>'image'
    FROM jsonb_each(CASE WHEN jsonb_typeof(p_manifest->'views') = 'object' THEN p_manifest->'views' ELSE '{}'::jsonb END) v
   WHERE jsonb_typeof(v.value) = 'object' AND COALESCE(v.value->>'image', '') <> ''
  UNION ALL
  SELECT 'view', v.value->>'light'
    FROM jsonb_each(CASE WHEN jsonb_typeof(p_manifest->'views') = 'object' THEN p_manifest->'views' ELSE '{}'::jsonb END) v
   WHERE jsonb_typeof(v.value) = 'object' AND COALESCE(v.value->>'light', '') <> ''
  UNION ALL
  SELECT 'seat', t.value->'seat'->>'image'
    FROM jsonb_each(CASE WHEN jsonb_typeof(p_manifest->'tables') = 'object' THEN p_manifest->'tables' ELSE '{}'::jsonb END) t
   WHERE jsonb_typeof(t.value) = 'object' AND COALESCE(t.value->'seat'->>'image', '') <> ''
  UNION ALL
  SELECT 'thumb', t.value->>'thumb'
    FROM jsonb_each(CASE WHEN jsonb_typeof(p_manifest->'tables') = 'object' THEN p_manifest->'tables' ELSE '{}'::jsonb END) t
   WHERE jsonb_typeof(t.value) = 'object' AND COALESCE(t.value->>'thumb', '') <> ''
  UNION ALL
  SELECT 'flight', f->>'video'
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_manifest->'flights') = 'array' THEN p_manifest->'flights' ELSE '[]'::jsonb END) f
   WHERE jsonb_typeof(f) = 'object' AND COALESCE(f->>'video', '') <> '';
$$;
REVOKE ALL ON FUNCTION public._vip_3d_manifest_files(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_manifest_files(jsonb) TO service_role;

-- Enregistrer un paquet déjà téléversé dans le seau `vip-3d` sous <portée>/<p_package_id>/, après contrôle (D9 : simple).
-- Les clés de p_manifest.tables sont les IDS des tables du plan (le navigateur convertit les numéros de l'export).
-- Cible : la demande p_request_id, sinon une portée explicite (club, ou organisateur + soirée / plan enregistré).
-- BLOQUANT : format v1 ; fichiers cités présents ; chaque table du plan placée sur la vue de haut ; aucune table
-- inconnue ; empreinte du paquet = empreinte du plan visé AUJOURD'HUI. AVERTISSEMENT : table sans vue assise, poids.
-- Rend { ok, checks[] } ; un contrôle bloquant en échec n'écrit rien.
CREATE OR REPLACE FUNCTION public.admin_vip_3d_register_package(
  p_package_id uuid, p_manifest jsonb, p_request_id uuid DEFAULT NULL, p_venue_id text DEFAULT NULL,
  p_organizer_user_id uuid DEFAULT NULL, p_event_id uuid DEFAULT NULL, p_saved_plan_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_req public.vip_3d_requests%ROWTYPE;
  v_venue text := p_venue_id;
  v_org uuid := p_organizer_user_id;
  v_event uuid := p_event_id;
  v_saved uuid := p_saved_plan_id;
  v_plan jsonb;
  v_layout jsonb;
  v_fp text;
  v_prefix text;
  v_checks jsonb := '[]'::jsonb;
  v_ok boolean := true;
  v_list jsonb;
  v_bytes bigint := 0;
  v_existing public.vip_3d_packages%ROWTYPE;
  v_format_ok boolean;
BEGIN
  PERFORM public._vip_3d_admin_gate();
  IF p_package_id IS NULL OR p_manifest IS NULL OR jsonb_typeof(p_manifest) <> 'object' THEN
    RAISE EXCEPTION 'vip_3d_manifest_required' USING ERRCODE = '22023';
  END IF;
  IF octet_length(p_manifest::text) > 2000000 THEN RAISE EXCEPTION 'vip_3d_manifest_too_big' USING ERRCODE = '22023'; END IF;

  IF p_request_id IS NOT NULL THEN
    SELECT * INTO v_req FROM public.vip_3d_requests WHERE id = p_request_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_request_not_found' USING ERRCODE = 'P0002'; END IF;
    v_venue := v_req.venue_id; v_org := v_req.organizer_user_id; v_event := v_req.event_id; v_saved := v_req.saved_plan_id;
  END IF;
  IF (v_venue IS NULL) = (v_org IS NULL) THEN RAISE EXCEPTION 'vip_scope_required' USING ERRCODE = '22023'; END IF;
  IF v_org IS NOT NULL AND (v_event IS NULL) = (v_saved IS NULL) THEN RAISE EXCEPTION 'vip_3d_target_required' USING ERRCODE = '22023'; END IF;
  IF v_org IS NOT NULL AND v_event IS NOT NULL AND NOT public._vip_3d_event_is_org(v_event, v_org) THEN
    RAISE EXCEPTION 'vip_3d_target_required' USING ERRCODE = '22023';
  END IF;
  IF v_org IS NOT NULL AND v_saved IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.vip_saved_plans sp WHERE sp.id = v_saved AND sp.organizer_user_id = v_org) THEN
    RAISE EXCEPTION 'vip_3d_target_required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.vip_3d_packages WHERE id = p_package_id FOR UPDATE;
  IF FOUND AND (v_existing.status <> 'checked' OR v_existing.venue_id IS DISTINCT FROM v_venue OR v_existing.organizer_user_id IS DISTINCT FROM v_org) THEN
    RAISE EXCEPTION 'vip_3d_package_exists' USING ERRCODE = '23505';
  END IF;

  v_prefix := CASE WHEN v_venue IS NOT NULL THEN 'v-' || v_venue ELSE 'o-' || v_org END || '/' || p_package_id || '/';
  v_plan := public._vip_3d_target_plan(CASE WHEN v_org IS NULL THEN v_venue END, v_event, v_saved);
  v_layout := v_plan->'layout';
  IF v_layout IS NULL THEN RAISE EXCEPTION 'vip_3d_plan_required' USING ERRCODE = '22023'; END IF;
  v_fp := public.vip_plan_geometry_fingerprint(v_layout);

  -- 1. Format v1.
  v_format_ok := p_manifest->'format' = '1'::jsonb
     AND jsonb_typeof(p_manifest->'views') = 'object' AND COALESCE(p_manifest->'views'->'top'->>'image', '') <> ''
     AND jsonb_typeof(p_manifest->'tables') = 'object';
  v_checks := v_checks || jsonb_build_object('code', 'format', 'level', CASE WHEN v_format_ok THEN 'ok' ELSE 'error' END);
  v_ok := v_ok AND v_format_ok;

  -- 2. Fichiers cités : noms simples, tous présents dans le dossier du paquet.
  SELECT COALESCE(jsonb_agg(DISTINCT f.name), '[]'::jsonb) INTO v_list
    FROM public._vip_3d_manifest_files(p_manifest) f
   WHERE f.name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$'
      OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'vip-3d' AND o.name = v_prefix || f.name);
  v_checks := v_checks || jsonb_build_object('code', 'files', 'level', CASE WHEN jsonb_array_length(v_list) = 0 THEN 'ok' ELSE 'error' END, 'missing', v_list);
  v_ok := v_ok AND jsonb_array_length(v_list) = 0;

  -- 3. Chaque table du plan est placée sur la vue de haut.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label) ORDER BY t.label, t.id), '[]'::jsonb) INTO v_list
    FROM public._vip_plan_geometry_tables(v_layout) t
   WHERE jsonb_typeof(p_manifest->'tables'->t.id->'at'->'top'->'c') IS DISTINCT FROM 'array';
  v_checks := v_checks || jsonb_build_object('code', 'tables_placed', 'level', CASE WHEN jsonb_array_length(v_list) = 0 THEN 'ok' ELSE 'error' END, 'tables', v_list);
  v_ok := v_ok AND jsonb_array_length(v_list) = 0;

  -- 4. Aucune table du paquet hors du plan.
  SELECT COALESCE(jsonb_agg(k ORDER BY k), '[]'::jsonb) INTO v_list
    FROM jsonb_object_keys(CASE WHEN jsonb_typeof(p_manifest->'tables') = 'object' THEN p_manifest->'tables' ELSE '{}'::jsonb END) k
   WHERE NOT EXISTS (SELECT 1 FROM public._vip_plan_geometry_tables(v_layout) t WHERE t.id = k);
  v_checks := v_checks || jsonb_build_object('code', 'tables_unknown', 'level', CASE WHEN jsonb_array_length(v_list) = 0 THEN 'ok' ELSE 'error' END, 'keys', v_list);
  v_ok := v_ok AND jsonb_array_length(v_list) = 0;

  -- 5. Empreinte du paquet = empreinte du plan visé aujourd'hui.
  IF p_manifest->>'plan_fingerprint' IS DISTINCT FROM v_fp THEN
    v_checks := v_checks || jsonb_build_object('code', 'fingerprint', 'level', 'error', 'expected', v_fp, 'got', p_manifest->>'plan_fingerprint',
      'changed_since_request', CASE WHEN v_req.id IS NOT NULL THEN public._vip_plan_geometry_diff(v_req.plan_snapshot, v_layout) END);
    v_ok := false;
  ELSE
    v_checks := v_checks || jsonb_build_object('code', 'fingerprint', 'level', 'ok');
  END IF;

  -- Avertissements : table sans vue assise (la carte s'ouvrira « Sur le plan »), poids au-dessus des repères.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label) ORDER BY t.label, t.id), '[]'::jsonb) INTO v_list
    FROM public._vip_plan_geometry_tables(v_layout) t
   WHERE COALESCE(p_manifest->'tables'->t.id->'seat'->>'image', '') = '';
  v_checks := v_checks || jsonb_build_object('code', 'seat_missing', 'level', CASE WHEN jsonb_array_length(v_list) = 0 THEN 'ok' ELSE 'warning' END, 'tables', v_list);

  SELECT COALESCE(sum(COALESCE((o.metadata->>'size')::bigint, 0)), 0) INTO v_bytes
    FROM storage.objects o WHERE o.bucket_id = 'vip-3d' AND left(o.name, char_length(v_prefix)) = v_prefix;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', f.name, 'kind', f.kind, 'bytes', (o.metadata->>'size')::bigint) ORDER BY f.name), '[]'::jsonb) INTO v_list
    FROM (SELECT DISTINCT kind, name FROM public._vip_3d_manifest_files(p_manifest)) f
    JOIN storage.objects o ON o.bucket_id = 'vip-3d' AND o.name = v_prefix || f.name
   WHERE COALESCE((o.metadata->>'size')::bigint, 0) > CASE f.kind WHEN 'view' THEN 300000 WHEN 'thumb' THEN 300000 ELSE 700000 END;
  v_checks := v_checks || jsonb_build_object('code', 'weight',
    'level', CASE WHEN jsonb_array_length(v_list) = 0 AND v_bytes <= 40000000 THEN 'ok' ELSE 'warning' END,
    'files', v_list, 'bytes_total', v_bytes);

  IF NOT v_ok THEN
    RETURN jsonb_build_object('ok', false, 'package_id', p_package_id, 'storage_prefix', v_prefix, 'checks', v_checks);
  END IF;

  INSERT INTO public.vip_3d_packages (id, venue_id, organizer_user_id, request_id, manifest, storage_prefix, plan_fingerprint,
                                      plan_snapshot, status, bytes_total, checks, created_by)
  VALUES (p_package_id, v_venue, v_org, v_req.id, p_manifest, v_prefix, v_fp, v_layout, 'checked', v_bytes, v_checks, auth.uid())
  ON CONFLICT (id) DO UPDATE
    SET manifest = EXCLUDED.manifest, plan_fingerprint = EXCLUDED.plan_fingerprint, plan_snapshot = EXCLUDED.plan_snapshot,
        request_id = EXCLUDED.request_id, bytes_total = EXCLUDED.bytes_total, checks = EXCLUDED.checks, updated_at = now();
  RETURN jsonb_build_object('ok', true, 'package_id', p_package_id, 'status', 'checked', 'storage_prefix', v_prefix,
                            'bytes_total', v_bytes, 'checks', v_checks);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_register_package(uuid, jsonb, uuid, text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_register_package(uuid, jsonb, uuid, text, uuid, uuid, uuid) TO authenticated, service_role;

-- Activer un paquet contrôlé (ou rallumer un paquet coupé par Yuno). Motif obligatoire, écrit au journal. Club : le
-- plan du club doit toujours être celui du paquet ; ses anciens paquets sont retirés. Organisateur : l'ancien paquet de
-- la même salle est retiré, et les coupures de ses soirées dont le plan est celui du paquet sont levées.
CREATE OR REPLACE FUNCTION public.admin_vip_3d_activate(p_package_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_layout jsonb;
BEGIN
  PERFORM public._vip_3d_admin_gate();
  IF v_reason IS NULL THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_pkg FROM public.vip_3d_packages WHERE id = p_package_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_package_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_pkg.status NOT IN ('checked', 'outdated') THEN RAISE EXCEPTION 'vip_3d_package_state' USING ERRCODE = '22023'; END IF;

  IF v_pkg.venue_id IS NOT NULL THEN
    SELECT fp.layout INTO v_layout FROM public.venue_floor_plans fp WHERE fp.venue_id = v_pkg.venue_id AND fp.event_id IS NULL;
    IF v_layout IS NULL OR public.vip_plan_geometry_fingerprint(v_layout) <> v_pkg.plan_fingerprint THEN
      RAISE EXCEPTION 'vip_3d_plan_differs' USING ERRCODE = '22023';
    END IF;
    UPDATE public.vip_3d_packages SET status = 'retired', updated_at = now()
     WHERE venue_id = v_pkg.venue_id AND id <> v_pkg.id AND status IN ('active', 'outdated');
  ELSE
    UPDATE public.vip_3d_packages SET status = 'retired', updated_at = now()
     WHERE organizer_user_id = v_pkg.organizer_user_id AND id <> v_pkg.id AND status IN ('active', 'outdated')
       AND plan_fingerprint = v_pkg.plan_fingerprint;
    DELETE FROM public.vip_3d_event_cuts c
     USING public.venue_floor_plans fp, public.vip_3d_packages old
     WHERE fp.event_id = c.event_id AND old.id = c.package_id AND old.organizer_user_id = v_pkg.organizer_user_id
       AND public.vip_plan_geometry_fingerprint(fp.layout) = v_pkg.plan_fingerprint;
  END IF;

  UPDATE public.vip_3d_packages
     SET status = 'active', activated_at = now(), activated_by = auth.uid(), disabled_at = NULL, disabled_reason = NULL,
         plan_diff = NULL, updated_at = now()
   WHERE id = v_pkg.id;
  IF v_pkg.request_id IS NOT NULL THEN
    UPDATE public.vip_3d_requests SET status = 'delivered', delivered_at = now(), updated_at = now()
     WHERE id = v_pkg.request_id AND status IN ('to_contact', 'in_progress');
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'vip_3d_activate', 'vip_3d_package', v_pkg.id::text,
          jsonb_build_object('reason', v_reason, 'scope', public._vip_3d_scope_label(v_pkg.venue_id, v_pkg.organizer_user_id)->>'key'));
  PERFORM public._vip_3d_notify_pro(v_pkg.venue_id, v_pkg.organizer_user_id, 'vip_3d_live',
    'Votre plan 3D est en ligne', 'Vos clients peuvent maintenant visiter la salle et choisir leur table en 3D.',
    'normal', v_pkg.id, NULL, jsonb_build_object('package_id', v_pkg.id), 'vip3d_live:' || v_pkg.id);
  RETURN jsonb_build_object('package_id', v_pkg.id, 'status', 'active');
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_activate(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_activate(uuid, text) TO authenticated, service_role;

-- Couper un paquet (Yuno). Motif obligatoire, écrit au journal. Seul Yuno le rallume (admin_vip_3d_activate).
CREATE OR REPLACE FUNCTION public.admin_vip_3d_disable(p_package_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_pkg public.vip_3d_packages%ROWTYPE;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  PERFORM public._vip_3d_admin_gate();
  IF v_reason IS NULL THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_pkg FROM public.vip_3d_packages WHERE id = p_package_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'vip_3d_package_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_pkg.status NOT IN ('active', 'outdated') THEN RAISE EXCEPTION 'vip_3d_package_state' USING ERRCODE = '22023'; END IF;
  UPDATE public.vip_3d_packages
     SET status = 'outdated', disabled_reason = 'yuno', disabled_at = now(), updated_at = now()
   WHERE id = v_pkg.id;
  INSERT INTO public.admin_audit_log (admin_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'vip_3d_disable', 'vip_3d_package', v_pkg.id::text,
          jsonb_build_object('reason', v_reason, 'scope', public._vip_3d_scope_label(v_pkg.venue_id, v_pkg.organizer_user_id)->>'key'));
  RETURN jsonb_build_object('package_id', v_pkg.id, 'status', 'outdated', 'disabled_reason', 'yuno');
END;
$$;
REVOKE ALL ON FUNCTION public.admin_vip_3d_disable(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_vip_3d_disable(uuid, text) TO authenticated, service_role;

-- ── 6. Seau des images et vidéos ────────────────────────────────────────────────────────────────────────────────────────
-- Public : chaque fichier se lit par son adresse (aucune policy de lecture pour les visiteurs : pas de liste publique).
-- Écriture, liste et suppression : super admin seulement. 50 Mo par fichier, images / vidéos / json.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('vip-3d', 'vip-3d', true, 52428800,
        ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/avif', 'video/mp4', 'video/webm', 'application/json'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Super admin reads vip 3d files" ON storage.objects;
CREATE POLICY "Super admin reads vip 3d files" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'vip-3d' AND public.is_super_admin());
DROP POLICY IF EXISTS "Super admin uploads vip 3d files" ON storage.objects;
CREATE POLICY "Super admin uploads vip 3d files" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'vip-3d' AND public.is_super_admin());
DROP POLICY IF EXISTS "Super admin updates vip 3d files" ON storage.objects;
CREATE POLICY "Super admin updates vip 3d files" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'vip-3d' AND public.is_super_admin())
  WITH CHECK (bucket_id = 'vip-3d' AND public.is_super_admin());
DROP POLICY IF EXISTS "Super admin deletes vip 3d files" ON storage.objects;
CREATE POLICY "Super admin deletes vip 3d files" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'vip-3d' AND public.is_super_admin());
