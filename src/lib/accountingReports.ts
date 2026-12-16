/**
 * Rapport financier par soirée : la lecture et le calcul de la page
 * Comptabilité (`OwnerAccounting`), sortis tels quels pour que la page
 * Paiements lise les MÊMES chiffres avec les MÊMES formules.
 *
 * Une seule lecture serveur (`get_accounting_invoices`), puis, par facture :
 * frais Yuno réellement prélevés (`resolveYunoFee`), part de la co-production
 * (`getEffectiveSplit`), frais Stripe estimés (`calcStripeFee`) et
 * remboursement lu sur la vente. Rien ici n'invente une formule : toute
 * évolution vaut pour les deux pages à la fois.
 */
import { supabase } from '@/integrations/supabase/client';
import { calcStripeFee } from '@/utils/fees';
import { resolveYunoFee, getEffectiveSplit, storedYunoFee, type InvoiceType } from '@/utils/coEventSplit';

export const r2 = (n: number) => Math.round(n * 100) / 100;

/** Une ligne du jsonb `invoices.items`. */
export interface InvoiceItem {
  description?: string | null;
  quantity?: number | string | null;
  total?: number | string | null;
}

/** Une facture rendue par `get_accounting_invoices` (clés nulles retirées). */
export interface AcctInvoiceJson {
  id: string;
  type: string;
  amount: number | string | null;
  event_id?: string | null;
  event_name?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  invoice_number: string;
  created_at: string;
  items?: unknown;
  ticket_id?: string | null;
  table_reservation_id?: string | null;
  order_id?: string | null;
  /** La vente facturée (billet, table ou commande), absente si la RLS la cache. */
  sale?: {
    refund_amount?: number | null;
    service_fee?: number | null;
    insurance_fee?: number | null;
    management_fee?: number | null;
    fee_absorbed?: boolean | null;
    /** Nom du tarif (billet) ou de la formule (table). */
    label?: string | null;
    qty?: number | null;
  } | null;
}

export interface EventRow {
  id: string;
  title: string | null;
  start_at: string | null;
  event_mode: string | null;
  revenue_split_rules: unknown;
  venue_id: string | null;
  partner_venue_id: string | null;
  organizer_user_id: string | null;
  partner_organizer_id: string | null;
  is_bde: boolean | null;
}

export interface InvoiceRow {
  id: string;
  type: InvoiceType;
  amount: number;
  event_id: string | null;
  event_name: string | null;
  customer_name: string | null;
  customer_email: string;
  invoice_number: string;
  created_at: string;
  items: unknown;
  ticket_id: string | null;
  table_reservation_id: string | null;
  order_id: string | null;
  /** Resolved rate / package / drink label for CSV + tooltip (set during fetch). */
  detail?: string;
  /** Commission actually charged, resolved once during fetch (stored fee wins over
   *  the rate-card recompute). Shared by the on-screen report and the CSV export so
   *  the two can never disagree. */
  yunoFee?: number;
}

export interface ReportLine { label: string; qty: number; htShare: number; ttcShare: number; }
export interface EventReport {
  event: EventRow;
  lines: ReportLine[];
  invoices: InvoiceRow[];
  creatorPct: number;
  ttc: number;
  ht: number;
  vat: number;
  yuno: number;
  stripe: number;
  refund: number;
  /** Ventes de la soirée qui portent un remboursement (total ou partiel). */
  refundCount: number;
}

export type AccountingSide = 'venue' | 'organizer';
type T = (k: string) => string;

/** Mirrors EventInvoicesModule's co-event detection. */
export function isCoEvent(ev: EventRow): boolean {
  return (
    ev.event_mode === 'co_event' || ev.event_mode === 'venue_rental' || ev.event_mode === 'org_hosted'
    || (!!ev.venue_id && !!ev.partner_organizer_id)
    || (!!ev.organizer_user_id && !!ev.partner_venue_id)
  );
}

export function txnId(inv: InvoiceRow): string | null {
  return inv.ticket_id || inv.table_reservation_id || inv.order_id;
}

export function labelForType(type: InvoiceType, t: T): string {
  return type === 'ticket' ? t('acct.typeTicket') : type === 'table' ? t('acct.typeTable') : t('acct.typeDrink');
}

/**
 * Construit les rapports par soirée depuis la réponse de `get_accounting_invoices`.
 * Pure : même entrée, même sortie. Trie de la soirée la plus récente à la plus ancienne.
 */
export function buildAccountingReports(
  acct: { events?: EventRow[]; invoices?: AcctInvoiceJson[] } | null | undefined,
  opts: { side: AccountingSide; vatRate: number; t: T },
): EventReport[] {
  const { side, vatRate, t } = opts;
  const events = acct?.events ?? [];
  const eventMap = new Map(events.map(e => [e.id, e]));
  if (events.length === 0) return [];

  const rawInvoices = acct?.invoices ?? [];
  const invoices: InvoiceRow[] = rawInvoices.map(i => ({
    id: i.id, type: i.type as InvoiceType, amount: Number(i.amount) || 0,
    event_id: i.event_id ?? null, event_name: i.event_name ?? null,
    customer_name: i.customer_name ?? null, customer_email: i.customer_email || '',
    invoice_number: i.invoice_number, created_at: i.created_at, items: i.items ?? null,
    ticket_id: i.ticket_id ?? null, table_reservation_id: i.table_reservation_id ?? null, order_id: i.order_id ?? null,
  }));

  // Refund amounts live on the raw sales tables, not on invoices; the RPC
  // joins them in. It also carries each ticket/table's real rate / package
  // name — the invoice `items` jsonb only stores a generic "Billet" /
  // "Table VIP", so without it every ticket sale collapses into one line.
  const refundMap = new Map<string, number>();
  // Commission ACTUALLY charged, per sale. Accounting must report what was
  // billed, not re-price history against the current rate card — a
  // reservation billed before the 25€ cap shipped must still show its real fee.
  // Frais Yuno lus sur chaque vente (service, assurance, frais de gestion
  // absorbés) : un revenu affiché n'inclut jamais l'argent de Yuno.
  const feeMap = new Map<string, number>();
  // txn id → { label, qty } for tickets and tables.
  const txnMeta = new Map<string, { label: string; qty: number }>();
  rawInvoices.forEach((i) => {
    const tid = i.ticket_id || i.table_reservation_id || i.order_id;
    const sale = i.sale;
    if (!tid || !sale) return;
    if (Number(sale.refund_amount)) refundMap.set(tid, Number(sale.refund_amount));
    const saleType: InvoiceType = i.ticket_id ? 'ticket' : i.table_reservation_id ? 'table' : 'order';
    const fee = storedYunoFee(saleType, {
      service_fee: sale.service_fee ?? null,
      insurance_fee: sale.insurance_fee ?? null,
      management_fee: sale.management_fee ?? null,
      fee_absorbed: sale.fee_absorbed ?? null,
    });
    if (fee !== null) feeMap.set(tid, fee);
    if (saleType === 'ticket') {
      txnMeta.set(tid, { label: sale.label || t('acct.typeTicket'), qty: Number(sale.qty) || 1 });
    } else if (saleType === 'table') {
      txnMeta.set(tid, { label: sale.label || t('acct.typeTable'), qty: 1 });
    }
  });

  // Stamp a human "detail" on each invoice for the CSV export + line grouping.
  invoices.forEach(inv => {
    if (inv.type === 'order') {
      const its = Array.isArray(inv.items) ? inv.items as InvoiceItem[] : [];
      inv.detail = its.map(i => i.description).filter(Boolean).join(', ') || t('acct.typeDrink');
    } else {
      const tid = txnId(inv);
      inv.detail = (tid && txnMeta.get(tid)?.label) || labelForType(inv.type, t);
    }
  });

  // Group invoices per event and compute the viewer's share.
  const byEvent = new Map<string, InvoiceRow[]>();
  invoices.forEach(inv => {
    if (!inv.event_id) return;
    if (!byEvent.has(inv.event_id)) byEvent.set(inv.event_id, []);
    byEvent.get(inv.event_id)!.push(inv);
  });

  const built: EventReport[] = [];
  for (const [eid, invs] of byEvent) {
    const ev = eventMap.get(eid);
    if (!ev) continue;
    const co = isCoEvent(ev);
    const lineGroups = new Map<string, ReportLine>();
    let ttcTotal = 0, grossClubTotal = 0, yunoTotal = 0, stripeTotal = 0, refundTotal = 0;
    let refundCount = 0;

    for (const inv of invs) {
      const split = getEffectiveSplit(ev.revenue_split_rules, inv.type, ev.event_mode);
      const pct = co ? (side === 'venue' ? split.venue_pct : split.organizer_pct) : 100;
      const invTxnId = txnId(inv);
      const yuno = resolveYunoFee(inv.type, inv.amount, invTxnId ? feeMap.get(invTxnId) : undefined, ev.is_bde ?? false);
      inv.yunoFee = yuno;
      const grossClub = inv.amount - yuno;
      const ttc = r2(grossClub * pct / 100);
      const factor = pct / 100;
      const refunded = invTxnId ? refundMap.get(invTxnId) || 0 : 0;
      if (refunded > 0) refundCount += 1;
      ttcTotal += ttc;
      grossClubTotal += grossClub;
      yunoTotal += r2(yuno * factor);
      stripeTotal += r2(calcStripeFee(inv.amount) * factor);
      refundTotal += r2(refunded * factor);

      // Distribute this invoice's share across its line items. Drinks keep
      // their per-drink breakdown from the order; tickets/tables roll up under
      // the rate / package name resolved above (their jsonb is generic).
      let items: InvoiceItem[];
      if (inv.type === 'order') {
        items = Array.isArray(inv.items) && inv.items.length
          ? inv.items as InvoiceItem[]
          : [{ description: inv.event_name || labelForType(inv.type, t), quantity: 1, total: inv.amount }];
      } else {
        const meta = invTxnId ? txnMeta.get(invTxnId) : undefined;
        items = [{ description: meta?.label || labelForType(inv.type, t), quantity: meta?.qty || 1, total: inv.amount }];
      }
      const sumItems = items.reduce((s, it) => s + (Number(it.total) || 0), 0);
      items.forEach(it => {
        const weight = sumItems > 0 ? (Number(it.total) || 0) / sumItems : 1 / items.length;
        const lineTtc = r2(ttc * weight);
        const key = (it.description || labelForType(inv.type, t)).toString();
        const g = lineGroups.get(key) || { label: key, qty: 0, htShare: 0, ttcShare: 0 };
        g.qty += Number(it.quantity) || 0;
        g.ttcShare += lineTtc;
        lineGroups.set(key, g);
      });
    }

    const ttc = r2(ttcTotal);
    const ht = r2(ttc / (1 + vatRate / 100));
    const lines = [...lineGroups.values()].map(l => ({
      ...l, ttcShare: r2(l.ttcShare), htShare: r2(l.ttcShare / (1 + vatRate / 100)),
    })).sort((a, b) => b.ttcShare - a.ttcShare);

    built.push({
      event: ev, invoices: invs, lines,
      creatorPct: grossClubTotal > 0 ? r2((ttcTotal / grossClubTotal) * 100) : 100,
      ttc, ht, vat: r2(ttc - ht),
      yuno: r2(yunoTotal), stripe: r2(stripeTotal), refund: r2(refundTotal),
      refundCount,
    });
  }

  built.sort((a, b) => new Date(b.event.start_at || 0).getTime() - new Date(a.event.start_at || 0).getTime());
  return built;
}

/**
 * Lit les factures de la portée sur une fenêtre (bornes ISO, `null` = sans
 * borne) et rend les rapports par soirée. La RLS de l'appelant s'applique
 * (fonction SECURITY INVOKER côté base). Lève sur une erreur de lecture.
 */
export async function fetchAccountingReports(opts: {
  venueId: string | null;
  organizerUserId: string | null;
  side: AccountingSide;
  from: string | null;
  to: string | null;
  vatRate: number;
  t: T;
}): Promise<EventReport[]> {
  const { data, error } = await supabase.rpc('get_accounting_invoices', {
    p_venue_id: opts.side === 'organizer' ? null : opts.venueId,
    p_organizer_user_id: opts.side === 'organizer' ? opts.organizerUserId : null,
    p_from: opts.from,
    p_to: opts.to,
  });
  if (error) throw error;
  return buildAccountingReports(
    (data ?? {}) as { events?: EventRow[]; invoices?: AcctInvoiceJson[] },
    { side: opts.side, vatRate: opts.vatRate, t: opts.t },
  );
}

/** Totaux d'argent de plusieurs soirées : la bande de la Comptabilité. */
export function summarizeReports(reports: Pick<EventReport, 'ttc' | 'yuno' | 'stripe' | 'refund' | 'refundCount'>[]) {
  const ttc = r2(reports.reduce((s, r) => s + r.ttc, 0));
  const yuno = r2(reports.reduce((s, r) => s + r.yuno, 0));
  const stripe = r2(reports.reduce((s, r) => s + r.stripe, 0));
  const refund = r2(reports.reduce((s, r) => s + r.refund, 0));
  const refundCount = reports.reduce((s, r) => s + (r.refundCount || 0), 0);
  return { ttc, yuno, stripe, refund, net: r2(ttc - stripe - refund), refundCount };
}
