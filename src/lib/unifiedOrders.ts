/**
 * Commandes : une seule liste pour les billets, les tables VIP et la guest list.
 *
 * Fonctions PURES (aucun appel réseau) : fusion des trois sources en lignes,
 * filtres, tri, chiffres d'en-tête, droit de rembourser et montants proposés.
 * Les chiffres d'en-tête reprennent MOT POUR MOT les formules des trois
 * anciens onglets (OwnerTicketOrders, OwnerVipOrders, OwnerGuestListOrders) :
 * - billets : vendus = statut `paid`, CA = `clubAmount(ticketRevenue())`
 *   (total − frais de service − assurance, remboursement partiel déduit) ;
 * - tables : vendues = `paid` ou `confirmed`, CA = `clubAmount(tableRevenue())`
 *   (remboursement partiel déduit) ;
 * - guest list : inscrits = non annulés, entrés = scannés, taux = entrés / inscrits.
 * Le remboursement suit la page Remboursements (OwnerRefunds + RefundReasonDialog) :
 * plafond et reste de `saleRefund.ts` (la règle du serveur), frais Stripe estimés
 * 1,5 % + 0,25 € sur le montant réellement débité, montant suggéré = reçu −
 * frais Stripe − déjà rendu, borné au reste.
 */
import { calcStripeFee, clubAmount, tableRevenue, ticketRevenue } from '@/utils/fees';
import {
  alreadyRefundedCents, fromCents, planRefund, refundCapCents, type SaleAmounts,
} from '@/lib/saleRefund';

export type OrderKind = 'ticket' | 'table' | 'guestlist';

/** Union des statuts des trois listes (les libellés restent ceux d'avant). */
export type OrderStatus =
  | 'paid' | 'confirmed' | 'cancelled' | 'refunded' | 'pending'
  | 'registered' | 'entered';

export type GuestEntryState = 'registered' | 'entered' | 'cancelled';

export interface TicketSource {
  id: string;
  eventId: string;
  userEmail: string;
  fullName: string | null;
  phone: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  serviceFee: number;
  insuranceFee: number | null;
  feeAbsorbed: boolean;
  refundAmount: number;
  status: string;
  ticketType: string;
  entryScanned: boolean;
  createdAt: string;
  paidAt: string | null;
  eventTitle: string;
  eventStartAt: string;
  eventTimezone: string | null;
  venueName: string | null;
  roundName: string;
  qrCode: string | null;
  stripePaymentIntentId: string | null;
  sourceChannel: string | null;
  sourceLabel: string | null;
}

export interface TableSource {
  id: string;
  userEmail: string;
  fullName: string | null;
  phone: string | null;
  guestCount: number | null;
  deposit: number | null;
  totalPrice: number;
  serviceFee: number;
  managementFee: number | null;
  feeAbsorbed: boolean;
  refundAmount: number;
  status: string;
  vipStatus: string | null;
  createdAt: string;
  paidAt: string | null;
  eventId: string;
  eventTitle: string;
  eventStartAt: string;
  eventTimezone: string | null;
  venueName: string | null;
  zoneName: string | null;
  /** `on_site` = formule réglée au club, hors Yuno : rien à rembourser ici. */
  paymentMode?: string | null;
  stripePaymentIntentId: string | null;
  sourceChannel: string | null;
  sourceLabel: string | null;
}

export interface GuestSource {
  id: string;
  eventId: string;
  eventTitle: string;
  eventStartAt: string;
  eventTimezone: string | null;
  venueName: string | null;
  partLabel: string;
  fullName: string;
  email: string;
  phone: string | null;
  gender: string | null;
  entryType: string;
  state: GuestEntryState;
  scannedAt: string | null;
  createdAt: string;
  reservationCode: string | null;
  sourceChannel: string | null;
  sourceLabel: string | null;
}

export interface UnifiedOrder {
  /** Clé unique dans la liste : `<kind>:<id>`. */
  key: string;
  kind: OrderKind;
  id: string;
  eventId: string;
  eventTitle: string;
  eventStartAt: string;
  name: string;
  email: string;
  phone: string | null;
  status: OrderStatus;
  /** Montant affiché dans la liste ; `null` = gratuit (guest list). */
  amount: number | null;
  /** Personnes de la commande : places d'un billet, convives d'une table, 1 inscrit. */
  people: number;
  createdAt: string;
  /** Déjà rendu au client (euros). */
  refunded: number;
  sourceChannel: string | null;
  sourceLabel: string | null;
  /** Nom de la liste (guest list seulement). */
  listLabel: string | null;
  ticket?: TicketSource;
  table?: TableSource;
  guest?: GuestSource;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const ORDER_STATUSES: OrderStatus[] = ['paid', 'confirmed', 'cancelled', 'refunded', 'pending', 'registered', 'entered'];
function toStatus(s: string): OrderStatus {
  return (ORDER_STATUSES as string[]).includes(s) ? (s as OrderStatus) : 'pending';
}

export function fromTicket(s: TicketSource): UnifiedOrder {
  return {
    key: `ticket:${s.id}`, kind: 'ticket', id: s.id,
    eventId: s.eventId, eventTitle: s.eventTitle, eventStartAt: s.eventStartAt,
    name: s.fullName || s.userEmail, email: s.userEmail, phone: s.phone,
    status: toStatus(s.status), amount: s.totalPrice, people: s.quantity,
    createdAt: s.createdAt, refunded: Math.max(0, num(s.refundAmount)),
    sourceChannel: s.sourceChannel, sourceLabel: s.sourceLabel, listLabel: null, ticket: s,
  };
}

export function fromTable(s: TableSource): UnifiedOrder {
  return {
    key: `table:${s.id}`, kind: 'table', id: s.id,
    eventId: s.eventId, eventTitle: s.eventTitle, eventStartAt: s.eventStartAt,
    name: s.fullName || s.userEmail, email: s.userEmail, phone: s.phone,
    status: toStatus(s.status), amount: s.totalPrice, people: s.guestCount ?? 0,
    createdAt: s.createdAt, refunded: Math.max(0, num(s.refundAmount)),
    sourceChannel: s.sourceChannel, sourceLabel: s.sourceLabel, listLabel: null, table: s,
  };
}

export function fromGuest(s: GuestSource): UnifiedOrder {
  return {
    key: `guestlist:${s.id}`, kind: 'guestlist', id: s.id,
    eventId: s.eventId, eventTitle: s.eventTitle, eventStartAt: s.eventStartAt,
    name: s.fullName, email: s.email, phone: s.phone,
    status: s.state, amount: null, people: 1,
    createdAt: s.createdAt, refunded: 0,
    sourceChannel: s.sourceChannel, sourceLabel: s.sourceLabel, listLabel: s.partLabel, guest: s,
  };
}

/** Les trois sources en une liste, la plus récente d'abord. */
export function mergeOrders(tickets: TicketSource[], tables: TableSource[], guests: GuestSource[]): UnifiedOrder[] {
  return sortOrders([...tickets.map(fromTicket), ...tables.map(fromTable), ...guests.map(fromGuest)], 'date', 'fr');
}

// ─── Filtres et tri ─────────────────────────────────────────────────────────

export type TypeFilter = 'all' | OrderKind;
export type SortKey = 'date' | 'amount' | 'name';

export interface OrderFilters {
  type: TypeFilter;
  eventId: string; // 'all' ou un id
  status: 'all' | OrderStatus;
  /** Type d'entrée guest list (normal, drink, table) ; ne vaut que pour la guest list. */
  entryType: string; // 'all' ou un type
  q: string;
  sort: SortKey;
}

export const DEFAULT_FILTERS: OrderFilters = { type: 'all', eventId: 'all', status: 'all', entryType: 'all', q: '', sort: 'date' };

/** Ancien onglet `?tab=` → filtre de type. Inconnu = `null`. */
export function typeFromTab(tab: string | null | undefined): TypeFilter | null {
  if (tab === 'tickets') return 'ticket';
  if (tab === 'vip') return 'table';
  if (tab === 'guestlist') return 'guestlist';
  return null;
}

/** Filtre de type → valeur `?tab=` (pour garder l'adresse lisible). */
export function tabFromType(type: TypeFilter): string | null {
  if (type === 'ticket') return 'tickets';
  if (type === 'table') return 'vip';
  if (type === 'guestlist') return 'guestlist';
  return null;
}

function haystack(o: UnifiedOrder): string {
  return [o.name, o.email, o.phone ?? '', o.eventTitle, o.listLabel ?? ''].join(' ').toLowerCase();
}

/** Ce que la recherche, les filtres et le tri laissent, dans l'ordre affiché. */
export function filterOrders(rows: UnifiedOrder[], f: OrderFilters, locale = 'fr'): UnifiedOrder[] {
  const q = f.q.trim().toLowerCase();
  const qDigits = q.replace(/[^\d]/g, '');
  const out = rows.filter((o) => {
    if (f.type !== 'all' && o.kind !== f.type) return false;
    if (f.eventId !== 'all' && o.eventId !== f.eventId) return false;
    if (f.status !== 'all' && o.status !== f.status) return false;
    if (f.type === 'guestlist' && f.entryType !== 'all' && o.guest?.entryType !== f.entryType) return false;
    if (!q) return true;
    if (haystack(o).includes(q)) return true;
    // Un numéro se cherche sans ses espaces, et sans le 0 national : « 06 12 »
    // trouve « +33 6 12 34 56 78 ».
    if (qDigits.length < 3) return false;
    const phone = (o.phone ?? '').replace(/[^\d]/g, '');
    return phone.includes(qDigits) || (qDigits.startsWith('0') && phone.includes(qDigits.slice(1)));
  });
  return sortOrders(out, f.sort, locale);
}

export function sortOrders(rows: UnifiedOrder[], sort: SortKey, locale = 'fr'): UnifiedOrder[] {
  const copy = [...rows];
  if (sort === 'amount') copy.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  else if (sort === 'name') copy.sort((a, b) => a.name.localeCompare(b.name, locale));
  else copy.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return copy;
}

/** Statuts présents, dans l'ordre du sélecteur. */
export function statusOptionsFor(type: TypeFilter): OrderStatus[] {
  if (type === 'ticket') return ['paid', 'cancelled', 'refunded'];
  if (type === 'table') return ['paid', 'confirmed', 'cancelled', 'refunded'];
  if (type === 'guestlist') return ['registered', 'entered', 'cancelled'];
  return ['paid', 'confirmed', 'registered', 'entered', 'refunded', 'cancelled'];
}

/** Soirées présentes dans le jeu chargé, la plus récente d'abord. */
export function eventOptions(rows: UnifiedOrder[]): { id: string; title: string; startAt: string }[] {
  const map = new Map<string, { id: string; title: string; startAt: string }>();
  for (const o of rows) if (!map.has(o.eventId)) map.set(o.eventId, { id: o.eventId, title: o.eventTitle, startAt: o.eventStartAt });
  return [...map.values()].sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());
}

// ─── Chiffres d'en-tête ─────────────────────────────────────────────────────

export interface OrdersHeadline {
  /** Billets payés + tables payées ou confirmées + inscrits non annulés. */
  orders: number;
  /** Places des billets payés + convives des tables vendues + inscrits non annulés. */
  people: number;
  /** CA club des billets et des tables vendus (frais Yuno exclus). */
  revenue: number;
  /** Rendu aux clients sur la sélection (billets et tables, cumul). */
  refunded: number;
  refundCount: number;
  /** Guest list (formules de l'ancien onglet). */
  glSignups: number;
  glEntered: number;
  glShowRate: number;
  glCancelled: number;
}

/**
 * Billet : statut `paid`, CA club = total − service − assurance, remboursement
 * partiel déduit (même règle que les tables : « un revenu affiché = remboursement
 * déduit »).
 */
export function ticketHeadline(rows: TicketSource[]) {
  const sold = rows.filter((t) => t.status === 'paid');
  return {
    orders: sold.length,
    qty: sold.reduce((s, t) => s + t.quantity, 0),
    revenue: sold.reduce(
      (s, t) => s + clubAmount(ticketRevenue({ total_price: t.totalPrice, service_fee: t.serviceFee, insurance_fee: t.insuranceFee, refund_amount: t.refundAmount })),
      0,
    ),
  };
}

/** Table : formule de l'ancien en-tête (`paid` ou `confirmed`, `clubAmount(tableRevenue())`). */
export function tableHeadline(rows: TableSource[]) {
  const sold = rows.filter((r) => r.status === 'paid' || r.status === 'confirmed');
  return {
    orders: sold.length,
    guests: sold.reduce((s, r) => s + (r.guestCount ?? 0), 0),
    revenue: sold.reduce(
      (s, r) => s + clubAmount(tableRevenue({ total_price: r.totalPrice, service_fee: r.serviceFee, management_fee: r.managementFee, fee_absorbed: r.feeAbsorbed, refund_amount: r.refundAmount })),
      0,
    ),
  };
}

/** Guest list : formule de l'ancien en-tête (annulations exclues du taux). */
export function guestHeadline(rows: GuestSource[]) {
  const expected = rows.filter((e) => e.state !== 'cancelled').length;
  const entered = rows.filter((e) => e.state === 'entered').length;
  return {
    signups: expected,
    entered,
    showRate: expected > 0 ? Math.round((entered / expected) * 100) : 0,
    cancelled: rows.filter((e) => e.state === 'cancelled').length,
  };
}

export function ordersHeadline(rows: UnifiedOrder[]): OrdersHeadline {
  const tk = ticketHeadline(rows.flatMap((o) => (o.ticket ? [o.ticket] : [])));
  const tb = tableHeadline(rows.flatMap((o) => (o.table ? [o.table] : [])));
  const gl = guestHeadline(rows.flatMap((o) => (o.guest ? [o.guest] : [])));
  const refundedRows = rows.filter((o) => o.refunded > 0);
  return {
    orders: tk.orders + tb.orders + gl.signups,
    people: tk.qty + tb.guests + gl.signups,
    revenue: tk.revenue + tb.revenue,
    refunded: fromCents(refundedRows.reduce((s, o) => s + Math.round(o.refunded * 100), 0)),
    refundCount: refundedRows.length,
    glSignups: gl.signups,
    glEntered: gl.entered,
    glShowRate: gl.showRate,
    glCancelled: gl.cancelled,
  };
}

// ─── Remboursement ──────────────────────────────────────────────────────────

export type RefundSaleKind = 'ticket' | 'table_reservation';

/** Type d'`owner-refund` pour une ligne (guest list : rien à rembourser). */
export function refundKindOf(o: UnifiedOrder): RefundSaleKind | null {
  if (o.kind === 'ticket') return 'ticket';
  if (o.kind === 'table') return 'table_reservation';
  return null;
}

/** Colonnes de la vente au nom de la base, pour `saleRefund.ts`. */
export function saleAmountsOf(o: UnifiedOrder): SaleAmounts | null {
  if (o.ticket) {
    const t = o.ticket;
    return { total_price: t.totalPrice, service_fee: t.serviceFee, insurance_fee: t.insuranceFee, fee_absorbed: t.feeAbsorbed, refund_amount: t.refundAmount };
  }
  if (o.table) {
    const r = o.table;
    return { total_price: r.totalPrice, service_fee: r.serviceFee, management_fee: r.managementFee, deposit: r.deposit, fee_absorbed: r.feeAbsorbed, refund_amount: r.refundAmount };
  }
  return null;
}

export type RefundBlock = 'free' | 'status' | 'entered' | 'onSite' | 'nothingLeft';

/**
 * Règle de la page Remboursements : un billet payé et pas encore scanné, une
 * table au statut `paid`, et un reste à rendre. (Une table `confirmed` ne s'y
 * proposait pas : elle ne se propose pas ici non plus.)
 */
export function refundBlock(o: UnifiedOrder): RefundBlock | null {
  if (o.kind === 'guestlist') return 'free';
  if (o.ticket) {
    if (o.ticket.status !== 'paid') return 'status';
    if (o.ticket.entryScanned) return 'entered';
  }
  if (o.table && o.table.status !== 'paid') return 'status';
  // Formule réglée sur place : le client n'a rien payé par Yuno (acompte 0),
  // le serveur refuserait (« No Stripe payment found »).
  if (o.table && o.table.paymentMode === 'on_site') return 'onSite';
  const a = refundAmounts(o);
  if (!a || a.remaining <= 0) return 'nothingLeft';
  return null;
}

/** Frais Stripe estimés d'un paiement : la règle unique de `fees.ts` (0 sur un montant nul). */
export function estimatedStripeFee(total: number): number {
  return calcStripeFee(total);
}

export interface RefundAmounts {
  /** Plafond côté club (frais Yuno jamais rendus ; acompte pour une table). */
  cap: number;
  already: number;
  /** Ce qu'il reste à rendre : le maximum que le serveur acceptera. */
  remaining: number;
  /** Montant réellement débité, base des frais Stripe. */
  charged: number;
  stripeFee: number;
  /** « Le prix moins les frais Stripe » : reçu − frais Stripe − déjà rendu, borné au reste. */
  suggested: number;
  /** Frais Yuno payés par le client (service + assurance, ou frais de gestion d'une table). */
  yunoFees: number;
}

export function refundAmounts(o: UnifiedOrder): RefundAmounts | null {
  const kind = refundKindOf(o);
  const s = saleAmountsOf(o);
  if (!kind || !s) return null;
  const cap = fromCents(refundCapCents(kind, s));
  const already = fromCents(alreadyRefundedCents(s));
  const remaining = Math.max(0, Math.round((cap - already) * 100) / 100);
  let charged = num(s.total_price);
  let yunoFees = num(s.service_fee) + num(s.insurance_fee);
  if (o.table) {
    const deposit = num(s.deposit);
    const mgmt = s.fee_absorbed ? 0 : num(s.management_fee);
    if (deposit > 0) charged = deposit + num(s.service_fee) + mgmt;
    yunoFees = num(s.service_fee) + mgmt;
  }
  const stripeFee = estimatedStripeFee(charged);
  const suggested = Math.max(0, Math.min(remaining, Math.round((cap - stripeFee - already) * 100) / 100));
  return { cap, already, remaining, charged, stripeFee, suggested, yunoFees: Math.round(yunoFees * 100) / 100 };
}

export type RefundMode = 'full' | 'net' | 'custom';

/** Lit un montant saisi (« 12,50 », « 12.5 ») ; `null` si illisible. */
export function parseAmount(text: string): number | null {
  const v = Number(String(text).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

/** Montant demandé selon le choix de l'étape 2. */
export function requestedAmount(mode: RefundMode, a: RefundAmounts, custom: string): number {
  if (mode === 'full') return a.remaining;
  if (mode === 'net') return a.suggested;
  return parseAmount(custom) ?? 0;
}

/** Un montant est envoyable : strictement positif et pas au-delà du reste. */
export function amountValid(amount: number, a: RefundAmounts): boolean {
  return amount > 0 && Math.round(amount * 100) <= Math.round(a.remaining * 100);
}

/** Ce remboursement solde-t-il la vente ? (même règle que le serveur, `planRefund`). */
export function refundIsFull(a: RefundAmounts, amount: number): boolean {
  const plan = planRefund(Math.round(a.cap * 100), Math.round(a.already * 100), Math.round(amount * 100));
  return !!plan && plan.isFull;
}

/** Les cinq motifs proposés en un clic (le texte reste libre et obligatoire). */
export const REFUND_REASON_KEYS = ['cancelledNight', 'orderError', 'customerRequest', 'customerUnable', 'goodwill'] as const;
export type RefundReasonKey = typeof REFUND_REASON_KEYS[number];

/**
 * Message d'échec d'`owner-refund` → texte pour le pro. Les codes viennent de la
 * fonction (en anglais, pour les journaux) ; un message inconnu reste lisible
 * sous `detail` derrière une phrase traduite.
 */
export type RefundErrorCode =
  | 'collectedBy' | 'unauthorized' | 'notFound' | 'nothingLeft' | 'invalidAmount'
  | 'noStripe' | 'concurrent' | 'stripe' | 'support' | 'generic';

export function refundErrorCode(message: string | null | undefined): { code: RefundErrorCode; name?: string; detail?: string } {
  const m = (message ?? '').trim();
  const collected = /^Collected by (.+): only they can refund it$/.exec(m);
  if (collected) return { code: 'collectedBy', name: collected[1] };
  if (m === 'Unauthorized') return { code: 'unauthorized' };
  if (m === 'Not found') return { code: 'notFound' };
  if (m === 'Already refunded' || m === 'Nothing left to refund') return { code: 'nothingLeft' };
  if (m === 'Invalid refund amount') return { code: 'invalidAmount' };
  if (m === 'No Stripe payment found for this item') return { code: 'noStripe' };
  if (m.startsWith('This sale was just refunded from another screen')) return { code: 'concurrent' };
  if (m === 'support_session_forbidden') return { code: 'support' };
  if (m.startsWith('Stripe: ')) return { code: 'stripe', detail: m.slice('Stripe: '.length) };
  return { code: 'generic', detail: m || undefined };
}

// ─── Chargement progressif ──────────────────────────────────────────────────

/**
 * Ajoute une page de lignes à celles déjà chargées. Une ligne déjà présente
 * (même id : une vente arrivée entre deux pages décale l'offset, ou une
 * commande relue après un remboursement) est REMPLACÉE à sa place, jamais
 * doublée ; les nouvelles s'ajoutent à la fin, dans l'ordre de la page.
 */
export function mergeById<T extends { id: string }>(existing: T[], batch: T[]): T[] {
  if (batch.length === 0) return existing;
  const incoming = new Map(batch.map((r) => [r.id, r]));
  const out = existing.map((r) => {
    const next = incoming.get(r.id);
    if (!next) return r;
    incoming.delete(r.id);
    return next;
  });
  for (const r of batch) if (incoming.has(r.id)) { out.push(r); incoming.delete(r.id); }
  return out;
}

export interface SourceProgress {
  /** Lignes déjà chargées pour cette source. */
  rows: number;
  /** Toutes ses pages sont arrivées (ou le plafond est atteint). */
  done: boolean;
}

/**
 * Où en est la lecture des trois sources. Tant qu'une source n'est pas finie,
 * les chiffres ne portent que sur les commandes chargées (les plus récentes) :
 * l'écran le dit avec `loaded`, jamais comme des totaux.
 */
export function ordersProgress(sources: SourceProgress[]): { complete: boolean; loaded: number } {
  return {
    complete: sources.every((s) => s.done),
    loaded: sources.reduce((n, s) => n + s.rows, 0),
  };
}
