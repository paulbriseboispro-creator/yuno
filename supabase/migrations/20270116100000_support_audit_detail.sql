-- ═══════════════════════════════════════════════════════════════════════════
-- Journal de l'accès assisté : ce qui a VRAIMENT changé (R9, V1 Console).
--
-- Décision de Paul (16/12, maquette Réglages › Assistance Yuno) : le journal
-- que lit le pro doit dire QUOI a changé (« Billet « First Release » modifié ·
-- House Of Masquerade · prix 12 € → 15 € »), pas « Modifié · Soirée ». Et il
-- doit couvrir la billetterie, le profil du club, l'équipe et les campagnes,
-- qu'il ignorait.
--
-- Ce fichier :
--   1. `_support_audit_watch(table)` : la LISTE BLANCHE des colonnes utiles par
--      table. Rien d'autre n'entre jamais dans le journal : ni e-mail, ni
--      téléphone, ni IBAN, ni jeton, ni QR, ni identifiant Stripe, ni donnée
--      d'un client (un invité ajouté se lit « invité ajouté à la liste X »).
--   2. `log_support_session_write()` réécrite (même signature, mêmes triggers) :
--      écrit `detail` = { label, event {id,title}, changes [{c,from,to}] |
--      values {…} }. Un UPDATE qui ne touche aucune colonne de la liste
--      blanche n'écrit RIEN (fin du bruit d'un autosave). Le journal reste en
--      INSERTION SEULE : une ligne par modification, toujours, avec ses valeurs
--      avant → après. Jamais une ligne réécrite après coup (revue B1) : un prix
--      passé à 15 € puis remis à 12 € garde ses deux lignes. Le regroupement
--      des modifications rapprochées se fait À LA LECTURE
--      (src/lib/supportJournal.ts, fenêtre fixe de 2 minutes, chaque étape
--      dépliable, argent jamais masqué).
--   3. Nouveaux triggers : ticket_rounds, ticket_groups, venues, table_zones,
--      event_guest_artists, event_djs, email_campaign_templates,
--      email_campaigns, sms_campaigns, manager_permissions, staff_invitations,
--      org_members.
--   4. `get_support_journal(...)` : la lecture du pro (lignes dont il est le
--      titulaire ciblé, comme la policy support_audit_select), avec l'auteur
--      (yuno | you | agent), sans rien dire de l'admin au-delà de « Yuno ».
--
-- Règles tenues (CLAUDE.md, « Accès assisté Yuno ») :
--   • AUCUN trigger de blocage sur admin_support_audit ni admin_support_sessions,
--     et aucune écriture autre qu'un INSERT sur admin_support_audit.
--   • Coût hors assistance : un test sur le claim `session_id` (GUC, sans
--     requête) puis `is_support_session()` (sonde indexée). Toute la suite,
--     y compris le bloc EXCEPTION (sous-transaction), n'existe qu'en session
--     d'assistance.
--   • Une erreur du journal ne fait JAMAIS échouer l'écriture métier
--     (EXCEPTION WHEN OTHERS THEN RETURN NULL).
--
-- NON appliquée. Répétition : voir scripts/demo/smoke-support-journal.sql.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Liste blanche des colonnes ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public._support_audit_watch(p_table text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE p_table
    WHEN 'events' THEN ARRAY[
      'title','description','start_at','end_at','timezone','is_active','status','cancelled_at',
      'visibility','published_at','event_type','music_genres','poster_url','image_url','video_url',
      'location_name','location_address','location_city','location_is_secret','reveal_address_in_email',
      'ticketing_enabled','ticket_selling_mode','max_tickets','max_tickets_per_person',
      'presale_start_at','public_sale_start_at','rounds_visibility','free_chain_visibility',
      'requires_access_code','sale_password_enabled','waitlist_enabled',
      'tables_enabled','tables_mode','tickets_sold_out','tables_sold_out','guest_list_sold_out',
      'entry_target']
    WHEN 'ticket_rounds' THEN ARRAY[
      'name','description','price','max_tickets','is_active','hidden','visible_from',
      'sale_starts_at','sale_ends_at','includes_drink','drink_cutoff_time','entry_deadline',
      'manually_sold_out','ticket_type','is_group','group_size','opens_after_round_id','group_id']
    WHEN 'ticket_groups' THEN ARRAY['name','description','hidden']
    WHEN 'guest_lists' THEN ARRAY[
      'holder_label','quota','quota_female','quota_male','quota_normal','quota_drink','quota_table',
      'free_before_time','entry_deadline','includes_drink','is_active','visible_on_club_page',
      'manually_sold_out','show_remaining','entry_kind']
    -- Un invité : jamais son nom, son e-mail, son téléphone, son QR.
    WHEN 'guest_list_entries' THEN ARRAY['status','entry_type','entry_scanned']
    -- Un lien d'invitation : jamais le jeton, ni le nom / e-mail de l'invité.
    WHEN 'guest_list_invites' THEN ARRAY['label','entry_type','max_uses','revoked_at']
    WHEN 'guest_list_templates' THEN ARRAY[
      'name','quota','quota_female','quota_male','free_before_time','entry_deadline',
      'includes_drink','is_default','visible_on_club_page']
    WHEN 'table_packs' THEN ARRAY[
      'name','description','base_price','base_capacity','extra_person_price','max_extra_persons',
      'deposit','deposit_type','minimum_spend','included_items','tables_count','payment_mode',
      'arrival_deadline','is_active']
    WHEN 'table_zones' THEN ARRAY['name','price','color','tables_count']
    -- `layout` est un gros document : seul le fait qu'il change est noté.
    WHEN 'venue_floor_plans' THEN ARRAY['layout','background_image_url']
    -- Profil public seulement (le légal et le financier sont déjà bloqués).
    WHEN 'organizer_profiles' THEN ARRAY[
      'display_name','bio','city','avatar_url','cover_url','instagram_url','website_url',
      'is_public','home_banner','gallery_images']
    -- Profil du club seulement : ni Stripe, ni légal, ni WhatsApp (un numéro).
    WHEN 'venues' THEN ARRAY[
      'name','city','address','description','short_description','logo_url','cover_url',
      'instagram_url','facebook_url','tiktok_url','twitter_url','music_genre','min_age',
      'gallery_images','home_banner','timezone','is_hidden']
    -- Ni le code, ni le contact ni le jeton d'un partenaire.
    WHEN 'tracked_links' THEN ARRAY[
      'label','utm_source','utm_medium','is_active','archived_at','partner_name','partner_role',
      'partner_shows_revenue']
    WHEN 'promo_codes' THEN ARRAY[
      'code','label','discount_type','discount_value','applies_to','max_uses','starts_at','ends_at','is_active']
    WHEN 'email_list_imports' THEN ARRAY['list_name','superseded_at']
    WHEN 'sms_list_imports' THEN ARRAY['list_name','superseded_at']
    WHEN 'contact_list_imports' THEN ARRAY['list_name','superseded_at']
    WHEN 'event_guest_artists' THEN ARRAY['name','photo_url','instagram_handle']
    WHEN 'event_djs' THEN ARRAY[]::text[]
    WHEN 'email_campaign_templates' THEN ARRAY['name','subject']
    -- Pas de blocs, pas d'audience : l'Email Studio enregistre à chaque frappe.
    WHEN 'email_campaigns' THEN ARRAY['name','subject','status','scheduled_at']
    WHEN 'sms_campaigns' THEN ARRAY['name','status','scheduled_at']
    WHEN 'manager_permissions' THEN ARRAY[
      'can_manage_events','can_manage_tickets','can_manage_guest_list','can_manage_tables',
      'can_manage_vip_service','can_manage_staff','can_manage_promoters','can_manage_djs',
      'can_manage_organizations','can_manage_venue','can_manage_menu','can_manage_upsell',
      'can_manage_loyalty','can_manage_scarcity','can_manage_crm','can_view_customers',
      'can_view_orders','can_view_analytics','can_view_live','can_view_hype',
      'can_view_finance','can_manage_invoices','can_manage_refunds']
    -- Ni l'e-mail invité, ni le jeton.
    WHEN 'staff_invitations' THEN ARRAY['role','status','display_name','manager_permissions']
    -- Ni l'e-mail du membre, ni le jeton, ni l'empreinte de son code.
    WHEN 'org_members' THEN ARRAY[
      'role','invitation_status','can_view_finance','can_refund','can_export','can_manage_team']
    ELSE ARRAY[]::text[]
  END;
$$;

-- Une valeur pour le journal : 200 caractères au plus ; un document ou une
-- liste trop longs deviennent « … » (le journal dit alors qu'ils ont changé).
CREATE OR REPLACE FUNCTION public._support_audit_val(v jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN v IS NULL OR jsonb_typeof(v) = 'null' THEN 'null'::jsonb
    WHEN jsonb_typeof(v) = 'string' AND length(v #>> '{}') > 200
      THEN to_jsonb(left(v #>> '{}', 200) || '…')
    WHEN jsonb_typeof(v) IN ('object', 'array') AND length(v::text) > 200
      THEN to_jsonb('…'::text)
    ELSE v
  END;
$$;

REVOKE ALL ON FUNCTION public._support_audit_watch(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._support_audit_val(jsonb) FROM PUBLIC, anon, authenticated;

-- ── 2. Le trigger de journal ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.log_support_session_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s          record;
  v_new      jsonb;
  v_old      jsonb;
  v_row      jsonb;
  v_watch    text[];
  v_col      text;
  v_changes  jsonb := '[]'::jsonb;
  v_values   jsonb := '{}'::jsonb;
  v_pk       text;
  v_label    text;
  v_event_id uuid;
  v_event_t  text;
  v_detail   jsonb;
BEGIN
  -- Hors assistance : pas de claim de session (service role, cron, edge) ou
  -- session ordinaire. Le test du claim ne lit aucune table.
  IF NULLIF(auth.jwt() ->> 'session_id', '') IS NULL THEN RETURN NULL; END IF;
  IF NOT public.is_support_session() THEN RETURN NULL; END IF;

  BEGIN
    SELECT ss.id, ss.grant_id, ss.target_user_id, ss.admin_id INTO s
      FROM public.admin_support_sessions ss
     WHERE ss.auth_session_id = NULLIF(auth.jwt() ->> 'session_id', '')::uuid
       AND ss.status = 'active'
       AND ss.expires_at > now()
     LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;

    IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW); END IF;
    IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD); END IF;
    v_row := COALESCE(v_new, v_old);
    v_pk := COALESCE(v_row ->> 'id', v_row ->> 'user_id');
    v_watch := COALESCE(public._support_audit_watch(TG_TABLE_NAME), ARRAY[]::text[]);

    IF TG_OP = 'UPDATE' THEN
      FOREACH v_col IN ARRAY v_watch LOOP
        IF (v_new -> v_col) IS DISTINCT FROM (v_old -> v_col) THEN
          v_changes := v_changes || jsonb_build_array(jsonb_build_object(
            'c', v_col,
            'from', public._support_audit_val(v_old -> v_col),
            'to', public._support_audit_val(v_new -> v_col)));
        END IF;
      END LOOP;
      -- Rien d'utile n'a changé (compteur, horodatage, autosave) : pas de ligne.
      IF jsonb_array_length(v_changes) = 0 THEN RETURN NULL; END IF;
    ELSE
      -- Création / suppression : quelques faits courts (prix, quota, statut…).
      FOREACH v_col IN ARRAY v_watch LOOP
        IF jsonb_typeof(v_row -> v_col) IN ('number', 'boolean')
           OR (jsonb_typeof(v_row -> v_col) = 'string' AND length(v_row ->> v_col) <= 120) THEN
          v_values := v_values || jsonb_build_object(v_col, v_row -> v_col);
        END IF;
      END LOOP;
    END IF;

    -- Le nom lisible de l'objet, au moment du geste.
    v_label := CASE TG_TABLE_NAME
      WHEN 'events' THEN v_row ->> 'title'
      WHEN 'guest_lists' THEN v_row ->> 'holder_label'
      WHEN 'guest_list_invites' THEN v_row ->> 'label'
      WHEN 'organizer_profiles' THEN v_row ->> 'display_name'
      WHEN 'tracked_links' THEN COALESCE(v_row ->> 'label', v_row ->> 'partner_name')
      WHEN 'promo_codes' THEN v_row ->> 'code'
      WHEN 'email_list_imports' THEN COALESCE(v_row ->> 'list_name', v_row ->> 'filename')
      WHEN 'sms_list_imports' THEN COALESCE(v_row ->> 'list_name', v_row ->> 'filename')
      WHEN 'contact_list_imports' THEN COALESCE(v_row ->> 'list_name', v_row ->> 'filename')
      WHEN 'staff_invitations' THEN v_row ->> 'display_name'
      WHEN 'guest_list_entries' THEN NULL
      ELSE v_row ->> 'name'
    END;

    IF TG_TABLE_NAME = 'event_djs' THEN
      SELECT d.stage_name INTO v_label FROM public.djs d WHERE d.id = (v_row ->> 'dj_id')::uuid;
    ELSIF TG_TABLE_NAME = 'manager_permissions' THEN
      SELECT p.first_name INTO v_label FROM public.profiles p WHERE p.id = (v_row ->> 'user_id')::uuid;
    ELSIF TG_TABLE_NAME = 'org_members' AND v_row ->> 'member_user_id' IS NOT NULL THEN
      SELECT p.first_name INTO v_label FROM public.profiles p WHERE p.id = (v_row ->> 'member_user_id')::uuid;
    END IF;

    -- La soirée dont l'objet dépend.
    IF TG_TABLE_NAME = 'events' THEN
      v_event_id := (v_row ->> 'id')::uuid;
      v_event_t := v_row ->> 'title';
    ELSIF TG_TABLE_NAME IN ('guest_list_entries', 'guest_list_invites') THEN
      SELECT gl.event_id, gl.holder_label INTO v_event_id, v_label
        FROM public.guest_lists gl WHERE gl.id = (v_row ->> 'guest_list_id')::uuid;
    ELSIF v_row ? 'event_id' AND v_row ->> 'event_id' IS NOT NULL THEN
      v_event_id := (v_row ->> 'event_id')::uuid;
    END IF;
    IF v_event_id IS NOT NULL AND v_event_t IS NULL THEN
      SELECT e.title INTO v_event_t FROM public.events e WHERE e.id = v_event_id;
    END IF;

    v_detail := jsonb_strip_nulls(jsonb_build_object(
      'v', 2,
      'label', left(v_label, 120),
      'event', CASE WHEN v_event_id IS NOT NULL
                    THEN jsonb_build_object('id', v_event_id, 'title', left(v_event_t, 120)) END,
      'changes', CASE WHEN TG_OP = 'UPDATE' THEN v_changes END,
      'values', CASE WHEN TG_OP <> 'UPDATE' AND v_values <> '{}'::jsonb THEN v_values END));

    INSERT INTO public.admin_support_audit
      (grant_id, session_id, target_user_id, actor_id, action, table_name, row_pk, detail)
    VALUES (s.grant_id, s.id, s.target_user_id, s.admin_id,
            lower(TG_OP), TG_TABLE_NAME, v_pk, v_detail);
  EXCEPTION WHEN OTHERS THEN
    -- Le journal ne fait jamais échouer l'écriture métier.
    RETURN NULL;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.log_support_session_write() FROM PUBLIC, anon, authenticated;

-- ── 3. Tables ajoutées au journal ────────────────────────────────────────────

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ticket_rounds','ticket_groups','venues','table_zones','event_guest_artists','event_djs',
    'email_campaign_templates','email_campaigns','sms_campaigns',
    'manager_permissions','staff_invitations','org_members'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_support_log_' || t, t);
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.log_support_session_write()',
      'trg_support_log_' || t, t);
  END LOOP;
END $$;

-- ── 4. Ce que le pro lit ─────────────────────────────────────────────────────

-- Détail montrable d'une ligne. Les lignes du trigger sont déjà propres (liste
-- blanche). Celles de l'agent et de send-campaign sont RECONSTRUITES : ni la
-- raison interne (`why`), ni la référence de conversation, ni les arguments ou
-- résultats bruts. Seuls les mots de confirmation du titulaire (`confirm`)
-- passent, en clair : ils prouvent que le geste a été fait à sa demande.
CREATE OR REPLACE FUNCTION public._support_journal_detail(p_action text, p_table text, p_detail jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_action IN ('insert', 'update', 'delete') THEN p_detail
    WHEN p_action = 'campaign_send' THEN jsonb_strip_nulls(jsonb_build_object('subject', left(p_detail ->> 'subject', 200)))
    WHEN p_action = 'agent_read' THEN jsonb_build_object('op', 'read')
    WHEN p_action IN ('agent_rpc', 'agent_edge') THEN jsonb_strip_nulls(jsonb_build_object(
      'fn', regexp_replace(COALESCE(p_table, ''), '^(rpc|edge)/', ''),
      'status', p_detail -> 'status',
      -- Les mots du titulaire qui ont autorisé le geste : une preuve pour lui.
      'confirm', left(p_detail ->> 'confirm', 300)))
    WHEN p_action = 'agent_refused' THEN jsonb_strip_nulls(jsonb_build_object('what', left(p_detail ->> 'what', 120)))
    WHEN p_action = 'agent_write' THEN jsonb_strip_nulls(jsonb_build_object(
      'op', p_detail ->> 'op',
      'status', p_detail -> 'status',
      'confirm', left(p_detail ->> 'confirm', 300),
      'label', left(COALESCE(p_detail #>> '{after,name}', p_detail #>> '{before,name}'), 120),
      'changes', CASE WHEN p_detail ->> 'op' = 'update' THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'c', k,
                 'from', public._support_audit_val(p_detail -> 'before' -> k),
                 'to', public._support_audit_val(p_detail -> 'after' -> k))), '[]'::jsonb)
          FROM unnest(public._support_audit_watch(p_table)) AS k
         WHERE (p_detail -> 'after') ? k
           AND (p_detail -> 'before' -> k) IS DISTINCT FROM (p_detail -> 'after' -> k)) END,
      -- L'agent a changé autre chose que la liste blanche (design d'un e-mail…).
      'more', CASE WHEN p_detail ->> 'op' = 'update' AND EXISTS (
        SELECT 1 FROM jsonb_object_keys(COALESCE(p_detail -> 'after', '{}'::jsonb)) k
         WHERE k <> 'id' AND NOT (k = ANY (public._support_audit_watch(p_table)))
           AND (p_detail -> 'before' -> k) IS DISTINCT FROM (p_detail -> 'after' -> k)) THEN true END))
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION public._support_journal_detail(text, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_support_journal(
  p_venue_id text DEFAULT NULL,
  p_organizer_user_id uuid DEFAULT NULL,
  p_limit int DEFAULT 100
)
RETURNS TABLE (
  id uuid,
  action text,
  table_name text,
  row_pk text,
  created_at timestamptz,
  detail jsonb,
  actor text,
  session_id uuid,
  session_via text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_lim int := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 300);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- Mêmes droits que la policy support_audit_select : le titulaire ciblé lit
  -- SON journal. Les portées passées doivent être les siennes ; elles ne
  -- servent aujourd'hui qu'à refuser une demande mal adressée.
  IF p_venue_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = p_venue_id AND v.owner_id = v_uid) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF p_organizer_user_id IS NOT NULL AND p_organizer_user_id <> v_uid THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH a AS MATERIALIZED (
    SELECT x.id, x.action, x.table_name, x.row_pk, x.created_at, x.detail, x.actor_id, x.session_id
      FROM public.admin_support_audit x
     WHERE x.target_user_id = v_uid
     ORDER BY x.created_at DESC
     LIMIT v_lim * 2 + 20
  )
  SELECT a.id, a.action, a.table_name, a.row_pk, a.created_at,
         CASE
           WHEN a.action IN ('insert', 'update', 'delete') THEN
             -- Geste de l'agent noté par le trigger : on y reporte les mots du
             -- titulaire (`confirm`) de la ligne agent_write masquée plus bas.
             NULLIF(COALESCE(a.detail, '{}'::jsonb) || COALESCE((
               SELECT jsonb_build_object('confirm', left(b.detail ->> 'confirm', 300))
                 FROM a b
                WHERE b.action = 'agent_write'
                  AND b.table_name = a.table_name
                  AND b.row_pk = a.row_pk
                  AND b.detail ->> 'confirm' IS NOT NULL
                  AND abs(extract(epoch FROM b.created_at - a.created_at)) < 5
                LIMIT 1), '{}'::jsonb), '{}'::jsonb)
           ELSE public._support_journal_detail(a.action, a.table_name, a.detail)
         END,
         CASE
           WHEN a.action IN ('grant_approved', 'help_requested', 'help_accepted_at_signup') THEN 'you'
           WHEN a.action = 'grant_revoked' AND a.actor_id = v_uid THEN 'you'
           WHEN a.detail ->> 'via' = 'agent' OR ss.opened_via = 'agent' THEN 'agent'
           ELSE 'yuno'
         END,
         a.session_id,
         COALESCE(ss.opened_via, CASE WHEN a.detail ->> 'via' = 'agent' THEN 'agent' END)
    FROM a
    LEFT JOIN public.admin_support_sessions ss ON ss.id = a.session_id
   WHERE
     -- Une écriture de l'agent que le trigger a déjà notée (même table, même
     -- ligne, moins de 5 s) : on garde la ligne du trigger, qui a le nom.
     NOT (a.action = 'agent_write' AND EXISTS (
       SELECT 1 FROM a b
        WHERE b.action IN ('insert', 'update', 'delete')
          AND b.table_name = a.table_name
          AND b.row_pk = a.row_pk
          AND abs(extract(epoch FROM b.created_at - a.created_at)) < 5))
     -- Le passage d'une campagne en « envoi » est déjà dit par campaign_send.
     AND NOT (a.action = 'update' AND a.table_name = 'email_campaigns'
       AND jsonb_array_length(COALESCE(a.detail -> 'changes', '[]'::jsonb)) = 1
       AND a.detail #>> '{changes,0,c}' = 'status'
       AND a.detail #>> '{changes,0,to}' = 'sending'
       AND EXISTS (SELECT 1 FROM a b
                    WHERE b.action = 'campaign_send' AND b.row_pk = a.row_pk
                      AND abs(extract(epoch FROM b.created_at - a.created_at)) < 600))
   ORDER BY a.created_at DESC
   LIMIT v_lim;
END;
$$;

REVOKE ALL ON FUNCTION public.get_support_journal(text, uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_support_journal(text, uuid, int) TO authenticated;

COMMENT ON FUNCTION public.get_support_journal(text, uuid, int) IS
  'Journal de l''accès assisté du titulaire (R9) : détail lisible, auteur yuno | you | agent. Aucune identité de l''admin.';
