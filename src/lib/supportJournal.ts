/**
 * Journal de l'accès assisté (Assistance Yuno, R9) : règles PURES.
 *
 * La base écrit UNE ligne par modification, toujours, en insertion seule
 * (migration 20270116100000 : `detail = { v, label, event {id,title},
 * changes [{c,from,to}] | values {…} }`), et `get_support_journal` la rend
 * avec l'auteur (yuno | you | agent). Ici, à la LECTURE seulement :
 *   • `buildJournal` regroupe les modifications successives d'une même ligne,
 *     dans une même session, sur une fenêtre FIXE de 2 minutes à partir de la
 *     première (jamais glissante). L'entrée garde l'heure de la première, dit
 *     pour chaque colonne la valeur de départ et la valeur finale, et porte
 *     ses étapes (`steps`) que l'écran déplie (« Modifié N fois »). Elle
 *     regroupe aussi une session avec sa fermeture ;
 *   • l'argent, les quantités, les statuts et la mise en vente ne sont JAMAIS
 *     résumés : chaque valeur prise s'affiche dans la ligne (« prix 12,00 € →
 *     15,00 € → 12,00 € »), et un aller-retour se dit (« prix changé puis remis
 *     à 12,00 € ») ;
 *   • `entryTitle` / `entryNote` / `stepNote` en font des phrases.
 * Les anciennes lignes sans détail gardent la phrase d'avant (« Modifié · Soirée »).
 *
 * Aucun texte en dur : tout passe par `tr(clé)` (clés `supj.*`, et les
 * `supportAccess.log.*` historiques pour l'ancienne phrase).
 */

export type JournalActor = 'yuno' | 'you' | 'agent';
export type JournalFilter = 'all' | 'changes' | 'sessions';

export interface JournalChange { c: string; from?: unknown; to?: unknown }
export interface JournalDetail {
  v?: number;
  label?: string;
  event?: { id?: string; title?: string };
  changes?: JournalChange[];
  values?: Record<string, unknown>;
  // Lignes reconstruites (agent, envoi de campagne)
  op?: string;
  fn?: string;
  what?: string;
  subject?: string;
  status?: number;
  more?: boolean;
  /** Les mots du titulaire qui ont autorisé un geste de l'agent. */
  confirm?: string;
}

export interface JournalRow {
  id: string;
  action: string;
  table_name: string | null;
  row_pk?: string | null;
  created_at: string;
  detail: JournalDetail | null;
  actor: JournalActor;
  session_id: string | null;
  session_via?: string | null;
}

export interface JournalSessionInfo {
  id: string;
  status: string;
  ended_at: string | null;
  expires_at: string;
}

export type EntryKind = 'change' | 'session' | 'access' | 'activity';

export interface JournalEntry {
  /** La ligne qui date l'entrée (la PREMIÈRE d'un regroupement). */
  row: JournalRow;
  kind: EntryKind;
  /** Modifications regroupées de la même ligne, de la plus ancienne à la plus récente (2 ou plus). */
  steps?: JournalRow[];
  /** Session : heure de fermeture connue (ligne `session_ended` ou la session elle-même). */
  endedAt?: string | null;
  /** Session encore ouverte. */
  live?: boolean;
}

export type Tr = (key: string) => string;

export interface JournalFormat {
  money: (n: number) => string;
  /** Date et heure courtes (« 16 déc. · 15:42 »). */
  dateTime: (iso: string) => string;
  /** Heure seule (« 15:58 »). */
  time: (iso: string) => string;
  num: (n: number) => string;
  /** Catégorie de pluriel de la langue (Intl.PluralRules). */
  plural: (n: number) => 'one' | 'other';
}

/** Fenêtre de regroupement, FIXE, à partir de la première modification. */
export const GROUP_WINDOW_MS = 2 * 60 * 1000;

const CHANGE_ACTIONS = new Set(['insert', 'update', 'delete', 'agent_write', 'campaign_send', 'agent_rpc', 'agent_edge']);
const ACCESS_ACTIONS = new Set(['grant_approved', 'grant_revoked', 'help_requested', 'help_accepted_at_signup']);
const TRIGGER_ACTIONS = new Set(['insert', 'update', 'delete']);

/** Tables dont le journal sait nommer l'objet (clés `supj.t.<table>.*` et `supj.n.<table>`). */
export const JOURNAL_TABLES = [
  'events', 'ticket_rounds', 'ticket_groups', 'guest_lists', 'guest_list_entries', 'guest_list_invites',
  'guest_list_templates', 'table_packs', 'table_zones', 'venue_floor_plans', 'organizer_profiles', 'venues',
  'tracked_links', 'promo_codes', 'email_list_imports', 'sms_list_imports', 'contact_list_imports',
  'event_guest_artists', 'event_djs', 'email_campaign_templates', 'email_campaigns', 'sms_campaigns',
  'manager_permissions', 'staff_invitations', 'org_members', 'crm_segments', 'tix_segments', 'contact_segments',
] as const;
const KNOWN_TABLES = new Set<string>(JOURNAL_TABLES);

const MONEY_COLS = new Set(['price', 'base_price', 'extra_person_price', 'deposit', 'minimum_spend']);
const DATE_COLS = new Set([
  'start_at', 'end_at', 'presale_start_at', 'public_sale_start_at', 'visible_from', 'sale_starts_at',
  'sale_ends_at', 'starts_at', 'ends_at', 'scheduled_at', 'cancelled_at', 'published_at', 'revoked_at',
  'archived_at', 'superseded_at',
]);
const TIME_COLS = new Set(['drink_cutoff_time', 'entry_deadline', 'free_before_time']);
/** Colonnes dont on ne montre jamais la valeur, seulement le nom (texte long, image, document, identifiant). */
const NAME_ONLY_COLS = new Set([
  'description', 'bio', 'short_description', 'layout', 'background_image_url', 'poster_url', 'image_url',
  'video_url', 'avatar_url', 'cover_url', 'logo_url', 'photo_url', 'home_banner', 'gallery_images',
  'music_genres', 'applies_to', 'opens_after_round_id', 'group_id', 'manager_permissions', 'included_items',
  'instagram_url', 'website_url', 'facebook_url', 'tiktok_url', 'twitter_url',
]);
/**
 * Argent, quantités, statuts, mise en vente, droits d'argent : leurs valeurs
 * s'affichent TOUJOURS, chaque étape comprise. Jamais résumées en « départ →
 * fin », jamais réduites au nom de la colonne.
 */
export const NEVER_SUMMARIZED = new Set([
  'price', 'base_price', 'extra_person_price', 'deposit', 'deposit_type', 'minimum_spend', 'discount_value', 'discount_type',
  'max_tickets', 'max_tickets_per_person', 'base_capacity', 'max_extra_persons', 'tables_count', 'max_uses',
  'quota', 'quota_female', 'quota_male', 'quota_normal', 'quota_drink', 'quota_table', 'group_size',
  'status', 'invitation_status', 'is_active', 'hidden', 'ticketing_enabled', 'tables_enabled', 'payment_mode',
  'manually_sold_out', 'tickets_sold_out', 'tables_sold_out', 'guest_list_sold_out', 'waitlist_enabled',
  'sale_starts_at', 'sale_ends_at', 'presale_start_at', 'public_sale_start_at', 'visible_from', 'scheduled_at',
  'can_view_finance', 'can_manage_refunds', 'can_manage_invoices', 'can_refund', 'can_export', 'role',
]);
/** Ce qu'une création montre en premier, dans cet ordre. */
const FACT_COLS = ['price', 'base_price', 'quota', 'max_tickets', 'tables_count', 'discount_value', 'role'];

/** La famille d'une ligne pour les filtres Tout / Modifications / Accès et sessions. */
export function entryKind(action: string): EntryKind {
  if (CHANGE_ACTIONS.has(action)) return 'change';
  if (ACCESS_ACTIONS.has(action)) return 'access';
  if (action === 'session_opened' || action === 'session_ended') return 'session';
  return 'activity';
}

/** Une ligne écrite par l'ancien trigger, sans détail utilisable. */
function isLegacy(row: JournalRow): boolean {
  return TRIGGER_ACTIONS.has(row.action) && (!row.detail || row.detail.v === undefined);
}

/** Clé de regroupement d'une modification ; null = la ligne ne se regroupe pas. */
function editKey(row: JournalRow): string | null {
  const isEdit = row.action === 'update' || (row.action === 'agent_write' && row.detail?.op === 'update');
  if (!isEdit || !row.row_pk || !row.table_name || !row.session_id) return null;
  if (!row.detail?.changes?.length) return null;
  return `${row.session_id}|${row.table_name}|${row.row_pk}`;
}

const ts = (iso: string) => Date.parse(iso);

/**
 * Lignes (plus récente d'abord) → entrées du journal (plus récente d'abord).
 * Regroupe les modifications d'une même ligne (fenêtre fixe de 2 minutes à
 * partir de la première) et une session avec sa fermeture.
 */
export function buildJournal(rows: JournalRow[], sessions: JournalSessionInfo[] = [], now = new Date()): JournalEntry[] {
  // 1. Regroupement des modifications, de la plus ancienne à la plus récente.
  const chrono = [...rows].sort((a, b) => ts(a.created_at) - ts(b.created_at));
  const open = new Map<string, JournalRow[]>();
  const groupOf = new Map<string, JournalRow[]>(); // id de la 1re ligne → groupe
  const absorbed = new Set<string>();
  for (const r of chrono) {
    const k = editKey(r);
    if (!k) continue;
    const g = open.get(k);
    if (g && ts(r.created_at) - ts(g[0].created_at) <= GROUP_WINDOW_MS) {
      g.push(r);
      absorbed.add(r.id);
    } else {
      const ng = [r];
      open.set(k, ng);
      groupOf.set(r.id, ng);
    }
  }

  // 2. Sessions.
  const opened = new Set(rows.filter((r) => r.action === 'session_opened' && r.session_id).map((r) => r.session_id as string));
  const endedAt = new Map<string, string>();
  for (const r of rows) {
    if (r.action === 'session_ended' && r.session_id && !endedAt.has(r.session_id)) endedAt.set(r.session_id, r.created_at);
  }
  const bySession = new Map(sessions.map((s) => [s.id, s]));

  const out: JournalEntry[] = [];
  for (const row of rows) {
    if (absorbed.has(row.id)) continue;
    if (row.action === 'session_ended' && row.session_id && opened.has(row.session_id)) continue;
    const kind = entryKind(row.action);
    if (row.action === 'session_opened') {
      const s = row.session_id ? bySession.get(row.session_id) : undefined;
      const end = (row.session_id && endedAt.get(row.session_id)) || s?.ended_at || null;
      const live = !end && !!s && s.status === 'active' && new Date(s.expires_at) > now;
      const expired = !end && !live && s ? s.expires_at : null;
      out.push({ row, kind, endedAt: end ?? expired, live });
      continue;
    }
    const g = groupOf.get(row.id);
    out.push(g && g.length > 1 ? { row, kind, steps: g } : { row, kind });
  }
  // L'heure d'une entrée regroupée est celle de sa PREMIÈRE modification.
  return out.sort((a, b) => ts(b.row.created_at) - ts(a.row.created_at));
}

export function filterJournal(entries: JournalEntry[], filter: JournalFilter): JournalEntry[] {
  if (filter === 'all') return entries;
  if (filter === 'changes') return entries.filter((e) => e.kind === 'change');
  return entries.filter((e) => e.kind !== 'change');
}

const fill = (s: string, vars: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));

/** Une clé au singulier (`<clé>.one`) quand la langue le veut, sinon la clé. */
export function pluralKey(tr: Tr, key: string, n: number, fmt: Pick<JournalFormat, 'plural'>): string {
  if (fmt.plural(n) === 'one') {
    const one = tr(`${key}.one`);
    if (one !== `${key}.one`) return one;
  }
  return tr(key);
}

const opOf = (row: JournalRow): 'insert' | 'update' | 'delete' => {
  const a = row.action === 'agent_write' ? (row.detail?.op ?? 'update') : row.action;
  return a === 'insert' || a === 'delete' ? a : 'update';
};

/** Le nom lisible de l'objet visé, entre guillemets de la langue, ou ''. */
function quoted(tr: Tr, name: string | undefined | null): string {
  const n = (name ?? '').trim();
  return n ? fill(tr('supj.q'), { name: n }) : '';
}

/** La phrase principale d'une entrée. */
export function entryTitle(entry: JournalEntry, tr: Tr): string {
  const { row } = entry;
  // Un regroupement prend le nom le plus récent de l'objet.
  const last = entry.steps ? entry.steps[entry.steps.length - 1] : row;
  const d = last.detail ?? row.detail;
  switch (row.action) {
    case 'grant_approved': return tr('supj.a.granted');
    case 'grant_revoked': return tr(row.actor === 'you' ? 'supj.a.revokedYou' : 'supj.a.revokedYuno');
    case 'help_requested': return tr('supj.a.helpRequested');
    case 'help_accepted_at_signup': return tr('supj.a.helpAtSignup');
    case 'session_opened': return tr(row.actor === 'agent' ? 'supj.a.sessionAgent' : 'supj.a.session');
    case 'session_ended': return tr('supj.a.sessionEnded');
    case 'campaign_send': return fill(tr('supj.a.campaignSend'), { q: quoted(tr, d?.subject) });
    case 'agent_read': return fill(tr('supj.a.read'), { obj: tableNoun(tr, row.table_name) });
    case 'agent_rpc': return tr('supj.a.rpc');
    case 'agent_edge': return tr(/sms/.test(d?.fn ?? row.table_name ?? '') ? 'supj.a.edgeSms' : 'supj.a.edgeEmail');
    case 'agent_refused': return tr('supj.a.refused');
    default: break;
  }
  const table = row.table_name ?? '';
  const op = opOf(row);
  // Ancienne ligne, sans détail, ou table inconnue : la phrase d'avant.
  if (isLegacy(row) || !KNOWN_TABLES.has(table)) {
    const verb = op === 'insert' ? tr('supportAccess.log.created')
      : op === 'delete' ? tr('supportAccess.log.deleted')
      : tr('supportAccess.log.updated');
    return `${verb} · ${tableNoun(tr, table)}`;
  }
  return fill(tr(`supj.t.${table}.${op}`), { q: quoted(tr, d?.label) });
}

/** Nom de l'objet d'une table (« Soirée », « Billets »…) ; « Réglage » en dernier recours. */
export function tableNoun(tr: Tr, table: string | null): string {
  const t = (table ?? '').replace(/^(rpc|edge)\//, '');
  if (!t) return tr('supj.n._other');
  const k = `supj.n.${t}`;
  const v = tr(k);
  return v === k ? tr('supj.n._other') : v;
}

/** Le nom d'une colonne (« prix », « heure de fin »). */
export function columnLabel(tr: Tr, col: string): string {
  const k = `supj.col.${col}`;
  const v = tr(k);
  return v === k ? tr('supj.col._other') : v;
}

/** Une valeur, au format de la langue ; null si elle ne se montre pas. */
export function formatValue(col: string, v: unknown, tr: Tr, fmt: JournalFormat): string | null {
  if (NAME_ONLY_COLS.has(col)) return null;
  if (v === null || v === undefined || v === '') return tr('supj.v.empty');
  if (v === '…') return null;
  if (typeof v === 'boolean') return tr(v ? 'supj.v.on' : 'supj.v.off');
  if (MONEY_COLS.has(col)) {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? fmt.money(n) : null;
  }
  if (DATE_COLS.has(col) && typeof v === 'string') {
    return Number.isFinite(Date.parse(v)) ? fmt.dateTime(v) : null;
  }
  if (TIME_COLS.has(col) && typeof v === 'string') {
    const m = /^(\d{2}):(\d{2})/.exec(v);
    return m ? `${m[1]}:${m[2]}` : null;
  }
  if (typeof v === 'number') return fmt.num(v);
  if (typeof v === 'string') {
    if (col === 'status' || col === 'invitation_status' || col === 'role' || col === 'visibility') {
      const k = `supj.st.${v}`;
      const tv = tr(k);
      return tv === k ? v : tv;
    }
    return v.length > 40 ? null : v;
  }
  return null;
}

/** « prix 12,00 € → 15,00 € », ou « prix » quand les valeurs ne se montrent pas. */
export function formatChange(ch: JournalChange, tr: Tr, fmt: JournalFormat, withValues = true): string {
  return formatChain(ch.c, [ch.from, ch.to], tr, fmt, withValues || NEVER_SUMMARIZED.has(ch.c));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Une colonne et la suite des valeurs qu'elle a prises (départ, puis chaque
 * étape). Deux valeurs : « prix 12 € → 15 € ». Plus de deux : l'argent et la
 * mise en vente montrent CHAQUE valeur ; le reste dit départ → fin. Un retour
 * à la valeur de départ se dit toujours.
 */
export function formatChain(col: string, chain: unknown[], tr: Tr, fmt: JournalFormat, withValues: boolean): string {
  const name = columnLabel(tr, col);
  const strict = NEVER_SUMMARIZED.has(col);
  const shown = chain.map((v) => formatValue(col, v, tr, fmt));
  const canShow = (withValues || strict) && shown.every((s) => s !== null);
  const first = chain[0];
  const last = chain[chain.length - 1];
  if (chain.length > 2 && same(first, last)) {
    if (canShow) {
      return `${fill(tr('supj.s.revertedTo'), { col: name, v: shown[shown.length - 1] as string })} (${shown.join(' → ')})`;
    }
    return fill(tr('supj.s.revertedName'), { col: name });
  }
  if (!canShow) return name;
  if (chain.length > 2 && !strict) return `${name} ${shown[0]} → ${shown[shown.length - 1]}`;
  return `${name} ${shown.join(' → ')}`;
}

/** Colonnes d'un regroupement et la suite de leurs valeurs, dans l'ordre d'apparition. */
export function combineSteps(steps: JournalRow[]): Array<{ c: string; chain: unknown[] }> {
  const order: string[] = [];
  const chains = new Map<string, unknown[]>();
  for (const s of steps) {
    for (const ch of s.detail?.changes ?? []) {
      const cur = chains.get(ch.c);
      if (!cur) { order.push(ch.c); chains.set(ch.c, [ch.from, ch.to]); } else cur.push(ch.to);
    }
  }
  return order.map((c) => ({ c, chain: chains.get(c) as unknown[] }));
}

function confirmNote(tr: Tr, rows: JournalRow[]): string[] {
  const words = [...new Set(rows.map((r) => r.detail?.confirm?.trim()).filter((w): w is string => !!w))];
  return words.map((w) => fill(tr('supj.s.confirm'), { words: w }));
}

/** La ligne grise sous la phrase : soirée, ce qui a changé, ou la durée d'une session. */
export function entryNote(entry: JournalEntry, tr: Tr, fmt: JournalFormat): string {
  const { row } = entry;
  const d = row.detail;
  if (row.action === 'session_opened') {
    if (entry.live) return tr('supj.s.live');
    if (!entry.endedAt) return '';
    const mins = Math.max(1, Math.round((ts(entry.endedAt) - ts(row.created_at)) / 60000));
    return fill(pluralKey(tr, 'supj.s.closed', mins, fmt), { time: fmt.time(entry.endedAt), min: fmt.num(mins) });
  }
  if (row.action === 'agent_refused') return d?.what ?? '';
  const rows = entry.steps ?? [row];
  const confirm = confirmNote(tr, rows);
  if (row.action === 'agent_rpc' || row.action === 'agent_edge' || isLegacy(row) || !d) return confirm.join(' · ');

  const parts: string[] = [];
  const ev = d.event?.title?.trim();
  if (ev && row.table_name !== 'events') parts.push(ev);

  const cols = entry.steps ? combineSteps(entry.steps) : (d.changes ?? []).map((c) => ({ c: c.c, chain: [c.from, c.to] }));
  if (cols.length) {
    // Deux colonnes au plus avec leurs valeurs ; au-delà, les noms seulement,
    // sauf l'argent et la mise en vente, toujours avec leurs valeurs.
    const withValues = cols.length <= 2;
    parts.push(capitalize(cols.map(({ c, chain }) => formatChain(c, chain, tr, fmt, withValues)).join(', ')));
  } else if (d.values) {
    const fact = FACT_COLS.find((c) => d.values && d.values[c] !== undefined && d.values[c] !== null);
    if (fact) {
      const v = Number(d.values[fact]);
      if (fact === 'quota' || fact === 'max_tickets') parts.push(fill(pluralKey(tr, 'supj.s.places', v, fmt), { n: fmt.num(v) }));
      else if (fact === 'tables_count') parts.push(fill(pluralKey(tr, 'supj.s.tables', v, fmt), { n: fmt.num(v) }));
      else {
        const fv = formatValue(fact, d.values[fact], tr, fmt);
        if (fv) parts.push(`${columnLabel(tr, fact)} ${fv}`);
      }
    }
  }
  if (rows.some((r) => r.detail?.more)) parts.push(tr('supj.s.more'));
  parts.push(...confirm);
  return parts.join(' · ');
}

/** Une étape dépliée d'un regroupement : chaque colonne avec ses valeurs. */
export function stepNote(step: JournalRow, tr: Tr, fmt: JournalFormat): string {
  const list = (step.detail?.changes ?? []).map((c) => formatChange(c, tr, fmt, true));
  return capitalize(list.join(', '));
}

/** « Modifié 3 fois ». */
export function stepsLabel(entry: JournalEntry, tr: Tr): string {
  return fill(tr('supj.times'), { n: String(entry.steps?.length ?? 1) });
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/**
 * Repli quand `get_support_journal` n'existe pas encore : les lignes lues en
 * direct (policy support_audit_select), auteur déduit comme le fait la base.
 * Le détail n'est PAS repris (celui de l'agent porte la raison interne).
 */
export function rowsFromDirectRead(
  raw: Array<{ id: string; action: string; table_name: string | null; created_at: string; session_id?: string | null; actor_id?: string | null }>,
  userId: string,
): JournalRow[] {
  return raw.map((r) => ({
    id: r.id,
    action: r.action,
    table_name: r.table_name,
    created_at: r.created_at,
    detail: null,
    session_id: r.session_id ?? null,
    actor: ['grant_approved', 'help_requested', 'help_accepted_at_signup'].includes(r.action)
      || (r.action === 'grant_revoked' && r.actor_id === userId)
      ? 'you'
      : r.action.startsWith('agent_') ? 'agent' : 'yuno',
  }));
}
