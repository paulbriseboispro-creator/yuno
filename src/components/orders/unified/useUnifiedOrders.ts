/**
 * Lecture des trois listes de Commandes (billets, tables VIP, guest list).
 * Les MÊMES requêtes et les MÊMES portées que les trois anciens onglets
 * (OwnerTicketOrders, OwnerVipOrders, OwnerGuestListOrders) : club = soirées
 * dont il est `venue_id` OU `partner_venue_id` ; organisateur = la liste de
 * soirées calculée par OwnerOrders. Rien d'élargi, rien de restreint.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { ticketDisplayName } from '@/lib/ticketGroups';
import { fetchAllRows, PAGE_SIZE } from '@/lib/fetchAllRows';
import { mergeById, ordersProgress, type GuestEntryState, type GuestSource, type TableSource, type TicketSource } from '@/lib/unifiedOrders';

/**
 * Plafond d'affichage par source. Les lectures vont page par page (PostgREST
 * rend 1 000 lignes au plus par réponse) jusqu'au bout ; au-delà de ce nombre
 * on s'arrête, et l'écran dit qu'il montre les plus récentes.
 */
export const ORDERS_SOURCE_CAP = 20_000;

type PageResult = PromiseLike<{ data: unknown; error: { message: string } | null }>;
type PageFn = (from: number, to: number) => PageResult;

async function readPage<T>(page: PageFn, from: number): Promise<T[]> {
  const { data, error } = await page(from, from + PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return (data as T[] | null) ?? [];
}

interface Scope {
  venueId?: string | null;
  /** Défini (même vide) = portée organisateur. */
  eventIds?: string[];
}

function ticketsQuery({ venueId, eventIds }: Scope) {
  let query = supabase
    .from('tickets')
    .select(`*, events!inner(title, start_at, venue_id, timezone, venues!events_venue_id_fkey(name), partner_venue:venues!events_partner_venue_id_fkey(name)), ticket_rounds!inner(name, group_label)`)
    .in('status', ['paid', 'cancelled', 'refunded'])
    // Ordre stable (date puis id) : les pages ne se chevauchent pas.
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (eventIds !== undefined) query = query.in('event_id', eventIds);
  // Co-soirée menée par l'organisateur : le club vit dans partner_venue_id.
  else if (venueId) query = query.or(`venue_id.eq.${venueId},partner_venue_id.eq.${venueId}`, { referencedTable: 'events' });
  return query;
}
type TicketRow = NonNullable<Awaited<ReturnType<typeof ticketsQuery>>['data']>[number];

function mapTicket(t: TicketRow): TicketSource {
  return {
    id: t.id,
    eventId: t.event_id,
    userEmail: t.user_email,
    fullName: t.full_name,
    phone: t.phone,
    quantity: t.quantity,
    unitPrice: t.unit_price,
    totalPrice: t.total_price,
    serviceFee: t.service_fee,
    insuranceFee: t.insurance_fee,
    feeAbsorbed: !!t.fee_absorbed,
    refundAmount: Number(t.refund_amount) || 0,
    status: t.status,
    ticketType: t.ticket_type,
    entryScanned: !!t.entry_scanned,
    createdAt: t.created_at,
    paidAt: t.paid_at,
    eventTitle: t.events.title,
    eventStartAt: t.events.start_at,
    eventTimezone: t.events.timezone ?? null,
    venueName: t.events.venues?.name ?? t.events.partner_venue?.name ?? null,
    roundName: ticketDisplayName(t.ticket_rounds.name, t.ticket_rounds.group_label),
    qrCode: t.qr_code,
    stripePaymentIntentId: t.stripe_payment_intent_id ?? null,
    sourceChannel: t.attribution_channel ?? null,
    sourceLabel: t.attribution_label ?? null,
  };
}

function tablesQuery({ venueId, eventIds }: Scope) {
  let query = supabase
    .from('table_reservations')
    .select(`*, events!inner(title, start_at, venue_id, timezone, venues!events_venue_id_fkey(name), partner_venue:venues!events_partner_venue_id_fkey(name)), table_zones(name)`)
    .in('status', ['paid', 'confirmed', 'cancelled', 'refunded'])
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (eventIds !== undefined) query = query.in('event_id', eventIds);
  else if (venueId) query = query.or(`venue_id.eq.${venueId},partner_venue_id.eq.${venueId}`, { referencedTable: 'events' });
  return query;
}
type TableRow = NonNullable<Awaited<ReturnType<typeof tablesQuery>>['data']>[number];

function mapTable(r: TableRow): TableSource {
  return {
    id: r.id,
    userEmail: r.user_email,
    fullName: r.full_name,
    phone: r.phone,
    guestCount: r.guest_count,
    deposit: r.deposit,
    totalPrice: r.total_price,
    serviceFee: r.service_fee,
    managementFee: r.management_fee,
    feeAbsorbed: !!r.fee_absorbed,
    refundAmount: Number(r.refund_amount) || 0,
    status: r.status,
    vipStatus: r.vip_status,
    createdAt: r.created_at,
    paidAt: r.paid_at,
    eventId: r.event_id,
    eventTitle: r.events.title,
    eventStartAt: r.events.start_at,
    eventTimezone: r.events.timezone ?? null,
    venueName: r.events.venues?.name ?? r.events.partner_venue?.name ?? null,
    zoneName: r.table_zones?.name || null,
    paymentMode: r.payment_mode ?? null,
    stripePaymentIntentId: r.stripe_payment_intent_id ?? null,
    sourceChannel: r.attribution_channel ?? null,
    sourceLabel: r.attribution_label ?? null,
  };
}

function guestEventsQuery({ venueId, eventIds }: Scope) {
  const q = supabase.from('events').select('id, title, start_at, timezone, venues!events_venue_id_fkey(name)').order('id');
  return eventIds !== undefined ? q.in('id', eventIds) : q.or(`venue_id.eq.${venueId},partner_venue_id.eq.${venueId}`);
}
type GuestEventRow = NonNullable<Awaited<ReturnType<typeof guestEventsQuery>>['data']>[number];

function guestPartsQuery(eventIdList: string[]) {
  return supabase
    .from('guest_lists')
    .select('id, event_id, holder_type, holder_label, dj_id, promoter_id')
    .in('event_id', eventIdList)
    .order('id');
}
type GuestPartRow = NonNullable<Awaited<ReturnType<typeof guestPartsQuery>>['data']>[number];

function guestEntriesQuery(partIds: string[]) {
  return supabase
    .from('guest_list_entries')
    .select('id, guest_list_id, full_name, email, phone, gender, entry_type, status, entry_scanned, entry_scanned_at, reservation_code, created_at, attribution_channel, attribution_label')
    .in('guest_list_id', partIds)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
}
type GuestEntryRow = NonNullable<Awaited<ReturnType<typeof guestEntriesQuery>>['data']>[number];

/** Soirées et parts de la portée : de quoi nommer une inscription. */
interface GuestContext {
  eventMap: Map<string, GuestEventRow>;
  partInfo: Map<string, { eventId: string; label: string }>;
}

async function guestContext(scope: Scope, t: (k: string) => string): Promise<GuestContext | null> {
  const empty = null;
  if (scope.eventIds !== undefined && scope.eventIds.length === 0) return empty;

  // 1. Les soirées du périmètre (club : co-soirées où il est partner_venue_id comprises).
  const events = await fetchAllRows<GuestEventRow>((from, to) => guestEventsQuery(scope).range(from, to));
  const eventMap = new Map(events.map((e) => [e.id, e]));
  if (eventMap.size === 0) return empty;

  // 2. Les parts de guest list de ces soirées.
  const eventIdList = [...eventMap.keys()];
  const parts = await fetchAllRows<GuestPartRow>((from, to) => guestPartsQuery(eventIdList).range(from, to));
  if (!parts.length) return empty;

  // 3. Nom affichable de la part.
  const djIds = [...new Set(parts.filter((p) => p.holder_type === 'dj' && p.dj_id).map((p) => p.dj_id!))];
  const promoterIds = [...new Set(parts.filter((p) => p.holder_type === 'promoter' && p.promoter_id).map((p) => p.promoter_id!))];
  const djNames = new Map<string, string>();
  if (djIds.length) {
    const { data: djRows } = await supabase.from('djs').select('id, stage_name, first_name, last_name').in('id', djIds);
    (djRows ?? []).forEach((d) => {
      djNames.set(d.id, d.stage_name || `${d.first_name ?? ''} ${d.last_name ?? ''}`.trim() || 'DJ');
    });
  }
  const promoterNames = new Map<string, string>();
  if (promoterIds.length) {
    const { data: promoRows } = await supabase.from('promoters').select('id, user_id').in('id', promoterIds);
    const userIds = (promoRows ?? []).map((p) => p.user_id).filter(Boolean);
    const profileNames = new Map<string, string>();
    if (userIds.length) {
      const { data: profiles } = await supabase.from('profiles').select('id, first_name, last_name').in('id', userIds);
      (profiles ?? []).forEach((p) => profileNames.set(p.id, `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()));
    }
    (promoRows ?? []).forEach((p) => { promoterNames.set(p.id, profileNames.get(p.user_id) || ''); });
  }
  const partInfo = new Map(parts.map((p) => {
    const resolved =
      p.holder_type === 'dj' ? (p.dj_id ? djNames.get(p.dj_id) : '')
      : p.holder_type === 'promoter' ? (p.promoter_id ? promoterNames.get(p.promoter_id) : '')
      : '';
    // La part maison n'est pas « Club » : une soirée d'organisateur en a une aussi.
    const label = p.holder_label || resolved || t(p.holder_type === 'club' ? 'guestList.holderType.house' : `guestList.holderType.${p.holder_type}`);
    return [p.id, { eventId: p.event_id, label }] as const;
  }));

  return { eventMap, partInfo };
}

function mapGuests(rows: GuestEntryRow[], { eventMap, partInfo }: GuestContext): GuestSource[] {
  return rows.flatMap((r) => {
    const part = partInfo.get(r.guest_list_id);
    const ev = part ? eventMap.get(part.eventId) : undefined;
    if (!part || !ev) return [];
    return [{
      id: r.id,
      eventId: part.eventId,
      eventTitle: ev.title,
      eventStartAt: ev.start_at,
      eventTimezone: ev.timezone ?? null,
      venueName: ev.venues?.name ?? null,
      partLabel: part.label,
      fullName: r.full_name,
      email: r.email,
      phone: r.phone ?? null,
      gender: r.gender ?? null,
      entryType: r.entry_type ?? 'normal',
      state: (r.status === 'cancelled' ? 'cancelled' : r.entry_scanned ? 'entered' : 'registered') as GuestEntryState,
      scannedAt: r.entry_scanned_at ?? null,
      createdAt: r.created_at,
      reservationCode: r.reservation_code ?? null,
      sourceChannel: r.attribution_channel ?? null,
      sourceLabel: r.attribution_label ?? null,
    }];
  });
}


// ─── Le hook : chargement progressif ────────────────────────────────────────

type SourceKey = 'tickets' | 'tables' | 'guests';
const SOURCES: SourceKey[] = ['tickets', 'tables', 'guests'];

interface SourceStatus {
  /** La première page (les plus récentes) est arrivée, ou a échoué. */
  first: boolean;
  /** La première page a échoué : rien de cette source n'est affiché. */
  firstFailed: boolean;
  /** Toutes les pages sont là (ou le plafond est atteint). */
  done: boolean;
  /** `ORDERS_SOURCE_CAP` atteint : seules les plus récentes sont gardées. */
  capped: boolean;
  /** Une page suivante a échoué : ce qui est chargé reste, « Réessayer » reprend. */
  moreFailed: boolean;
}

const FRESH: SourceStatus = { first: false, firstFailed: false, done: false, capped: false, moreFailed: false };
const freshStatus = (): Record<SourceKey, SourceStatus> => ({ tickets: { ...FRESH }, tables: { ...FRESH }, guests: { ...FRESH } });

/** Pages d'une même source lues en même temps, au plus (la base de prod est petite). */
const PARALLEL_PAGES = 2;

export interface UnifiedOrdersData {
  tickets: TicketSource[];
  tables: TableSource[];
  guests: GuestSource[];
  /** La première page des trois sources n'est pas encore là : squelette. */
  loading: boolean;
  /** La première page d'une source a échoué (les deux autres restent affichées). */
  failed: boolean;
  /** Les trois premières pages ont échoué : rien à montrer, seulement « Réessayer ». */
  failedAll: boolean;
  /** Une source a atteint `ORDERS_SOURCE_CAP` : seules les plus récentes sont affichées. */
  capped: boolean;
  /** Toutes les pages sont-elles arrivées ? `loaded` = commandes chargées. */
  progress: { complete: boolean; loaded: number };
  /** Une page plus ancienne a échoué en route. */
  moreFailed: boolean;
  /** Tout relire depuis le début (squelette). */
  reload: () => void;
  /** Reprendre les pages plus anciennes là où elles se sont arrêtées. */
  resumeMore: () => void;
  /**
   * Lire UNE commande par son id, dans la même portée, et la mettre à jour dans
   * la liste (ou l'y ajouter). Sert à `?focus=` et après un remboursement.
   * Rend `true` si la commande a été trouvée.
   */
  fetchOne: (id: string, kind?: 'ticket' | 'table' | 'guestlist') => Promise<boolean>;
  /** L'e-mail d'un billet corrigé depuis le panneau « E-mail non livré ». */
  patchTicketEmail: (ticketId: string, email: string) => void;
}

interface SourceDef<T> {
  key: SourceKey;
  /** Lit une page : lignes prêtes à afficher, et nombre de lignes brutes reçues. */
  fetch: (from: number) => Promise<{ items: T[]; raw: number }>;
  set: Dispatch<SetStateAction<T[]>>;
}

export function useUnifiedOrders(scope: Scope, enabled: boolean): UnifiedOrdersData {
  const { t } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const [tickets, setTickets] = useState<TicketSource[]>([]);
  const [tables, setTables] = useState<TableSource[]>([]);
  const [guests, setGuests] = useState<GuestSource[]>([]);
  const [status, setStatus] = useState<Record<SourceKey, SourceStatus>>(freshStatus);
  const statusRef = useRef(status);
  statusRef.current = status;

  // Un identifiant par lecture : une réponse d'une lecture plus ancienne (autre
  // portée, page quittée) ne touche jamais l'état.
  const run = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; run.current += 1; }; }, []);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  /** Portée de la lecture en cours (celle que `fetchOne` doit garder). */
  const runScope = useRef<Scope>(scope);
  const nextFrom = useRef<Record<SourceKey, number>>({ tickets: 0, tables: 0, guests: 0 });
  const defs = useRef<Partial<Record<SourceKey, SourceDef<unknown>>>>({});
  const guestCtx = useRef<GuestContext | null>(null);
  const key = `${scope.venueId ?? ''}|${scope.eventIds === undefined ? '-' : scope.eventIds.join(',')}`;

  const alive = useCallback((mine: number) => mounted.current && run.current === mine, []);
  const patch = useCallback((mine: number, k: SourceKey, p: Partial<SourceStatus>) => {
    if (!alive(mine)) return;
    setStatus((s) => ({ ...s, [k]: { ...s[k], ...p } }));
  }, [alive]);

  /** Lit les pages suivantes d'une source, deux à la fois, jusqu'au bout ou au plafond. */
  const continueSource = useCallback(async <T extends { id: string }>(def: SourceDef<T>, mine: number) => {
    try {
      for (;;) {
        const from = nextFrom.current[def.key];
        if (from >= ORDERS_SOURCE_CAP) { patch(mine, def.key, { done: true, capped: true }); return; }
        const starts: number[] = [];
        for (let i = 0; i < PARALLEL_PAGES && from + i * PAGE_SIZE < ORDERS_SOURCE_CAP; i++) starts.push(from + i * PAGE_SIZE);
        const pages = await Promise.all(starts.map((f) => def.fetch(f)));
        if (!alive(mine)) return;
        // Ajoutées dans l'ordre des pages, jamais doublées.
        const items = pages.flatMap((p) => p.items);
        def.set((list) => mergeById(list, items));
        nextFrom.current[def.key] = from + starts.length * PAGE_SIZE;
        if (pages.some((p) => p.raw < PAGE_SIZE)) { patch(mine, def.key, { done: true }); return; }
      }
    } catch (err) {
      console.error(`Error fetching older ${def.key}:`, err);
      patch(mine, def.key, { moreFailed: true });
    }
  }, [alive, patch]);

  /** Lit la première page d'une source, puis la suite en arrière-plan. */
  const startSource = useCallback(async <T extends { id: string }>(def: SourceDef<T>, mine: number) => {
    defs.current[def.key] = def as unknown as SourceDef<unknown>;
    try {
      const first = await def.fetch(0);
      if (!alive(mine)) return;
      def.set(first.items);
      nextFrom.current[def.key] = PAGE_SIZE;
      const done = first.raw < PAGE_SIZE;
      patch(mine, def.key, { first: true, done });
      if (!done) void continueSource(def, mine);
    } catch (err) {
      console.error(`Error fetching ${def.key}:`, err);
      patch(mine, def.key, { first: true, firstFailed: true, done: true });
    }
  }, [alive, patch, continueSource]);

  const start = useCallback(() => {
    if (!enabled) return;
    const mine = ++run.current;
    const sc = scopeRef.current;
    const s: Scope = sc.eventIds !== undefined ? { eventIds: sc.eventIds } : { venueId: sc.venueId };
    runScope.current = s;
    nextFrom.current = { tickets: 0, tables: 0, guests: 0 };
    defs.current = {};
    guestCtx.current = null;
    setTickets([]); setTables([]); setGuests([]);
    setStatus(freshStatus());

    const orgEmpty = s.eventIds !== undefined && s.eventIds.length === 0;
    const none = { items: [], raw: 0 };

    void startSource<TicketSource>({
      key: 'tickets',
      set: setTickets,
      fetch: async (from) => {
        if (orgEmpty) return none;
        const rows = await readPage<TicketRow>((f, to) => ticketsQuery(s).range(f, to), from);
        return { items: rows.map(mapTicket), raw: rows.length };
      },
    }, mine);

    void startSource<TableSource>({
      key: 'tables',
      set: setTables,
      fetch: async (from) => {
        if (orgEmpty) return none;
        const rows = await readPage<TableRow>((f, to) => tablesQuery(s).range(f, to), from);
        return { items: rows.map(mapTable), raw: rows.length };
      },
    }, mine);

    // Guest list : soirées et parts une fois (petites), puis les inscrits par pages.
    let ctxPromise: Promise<GuestContext | null> | null = null;
    void startSource<GuestSource>({
      key: 'guests',
      set: setGuests,
      fetch: async (from) => {
        ctxPromise ??= guestContext(s, tRef.current);
        const ctx = await ctxPromise;
        if (run.current === mine) guestCtx.current = ctx;
        if (!ctx) return none;
        const partIds = [...ctx.partInfo.keys()];
        const rows = await readPage<GuestEntryRow>((f, to) => guestEntriesQuery(partIds).range(f, to), from);
        return { items: mapGuests(rows, ctx), raw: rows.length };
      },
    }, mine);
  }, [enabled, startSource]);

  // Relire quand la portée change (autre club, autre liste de soirées).
  useEffect(() => { start(); }, [start, key]);

  const resumeMore = useCallback(() => {
    const mine = run.current;
    for (const k of SOURCES) {
      const def = defs.current[k];
      const st = statusRef.current[k];
      if (!def || !st.moreFailed || st.done) continue;
      patch(mine, k, { moreFailed: false });
      void continueSource(def as SourceDef<{ id: string }>, mine);
    }
  }, [continueSource, patch]);

  const fetchOne = useCallback(async (id: string, kind?: 'ticket' | 'table' | 'guestlist') => {
    const mine = run.current;
    const s = runScope.current;
    if (s.eventIds !== undefined && s.eventIds.length === 0) return false;
    try {
      if (!kind || kind === 'ticket') {
        const { data, error } = await ticketsQuery(s).eq('id', id).limit(1);
        if (error) throw error;
        if (data?.length) { if (alive(mine)) setTickets((l) => mergeById(l, data.map(mapTicket))); return true; }
      }
      if (!kind || kind === 'table') {
        const { data, error } = await tablesQuery(s).eq('id', id).limit(1);
        if (error) throw error;
        if (data?.length) { if (alive(mine)) setTables((l) => mergeById(l, data.map(mapTable))); return true; }
      }
      if (!kind || kind === 'guestlist') {
        const ctx = guestCtx.current ?? await guestContext(s, tRef.current);
        if (ctx) {
          const { data, error } = await guestEntriesQuery([...ctx.partInfo.keys()]).eq('id', id).limit(1);
          if (error) throw error;
          const items = mapGuests(data ?? [], ctx);
          if (items.length) { if (alive(mine)) setGuests((l) => mergeById(l, items)); return true; }
        }
      }
    } catch (err) {
      console.error('Error fetching one order:', err);
    }
    return false;
  }, [alive]);

  const patchTicketEmail = useCallback((ticketId: string, email: string) => {
    setTickets((list) => list.map((tk) => (tk.id === ticketId ? { ...tk, userEmail: email } : tk)));
  }, []);

  const all = SOURCES.map((k) => status[k]);
  const progress = ordersProgress([
    { rows: tickets.length, done: status.tickets.done },
    { rows: tables.length, done: status.tables.done },
    { rows: guests.length, done: status.guests.done },
  ]);

  return {
    tickets, tables, guests,
    // Sans portée (aucun club), rien ne se lit : pas de chargement sans fin.
    loading: enabled && !all.every((st) => st.first),
    failed: all.some((st) => st.firstFailed),
    failedAll: all.every((st) => st.firstFailed),
    capped: all.some((st) => st.capped),
    progress,
    moreFailed: all.some((st) => st.moreFailed),
    reload: start,
    resumeMore,
    fetchOne,
    patchTicketEmail,
  };
}
