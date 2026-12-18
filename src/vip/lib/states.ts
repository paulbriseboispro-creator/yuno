/**
 * Une seule règle des états de la refonte VIP, pour la Console, l'app du serveur et la page du client.
 * Réservation : à placer → réservée → arrivé → installée → terminée ; annulée / absent.
 * Table du plan (décision de Paul du 18/12) : la COULEUR dit toujours la catégorie, le REMPLISSAGE dit l'état.
 * Libre = contour à la couleur de la catégorie ; prise (réservée, arrivé, installée) = pleine à cette couleur, numéro
 * auto-contrasté ; arrivé = halo blanc qui pulse ; installée = petite coche verte ; bloquée = hachuré ; pastille rouge
 * cerclée de blanc = commande à relire, appel ou addition ouverts. La page du CLIENT garde le blanc éteint (D12).
 * Commande : précommande · à relire · à livrer · livrée · refusée · annulée.
 */
import type { VipOrder, VipOrderStatus, VipRequest, VipReservation } from './types';

export type ReservationStage = 'to_place' | 'placed' | 'arrived' | 'seated' | 'done' | 'cancelled' | 'no_show';
export type TableState = 'free' | 'reserved' | 'arrived' | 'seated' | 'blocked';
export type OrderStage = 'preorder' | 'review' | 'deliver' | 'delivered' | 'refused' | 'cancelled';

/** Couleurs d'état, les mêmes partout (le plan est toujours dessiné sur fond sombre). */
export const VIP_STATE_COLORS = {
  reserved: '#FFFFFF',
  arrived: '#3B82F6',
  seated: '#22C55E',
  blocked: '#52525B',
  alert: '#E8192C',
  freeFill: '#141416',
} as const;

/** Statuts de vente qui comptent (payée ou confirmée). Remboursée / annulée = « annulée ». */
const LIVE_SALE = new Set(['paid', 'confirmed']);

export function reservationStage(r: Pick<VipReservation, 'status' | 'vip_status' | 'assigned_table_id' | 'checked_in_at' | 'entry_scanned'>): ReservationStage {
  if (r.status === 'refunded' || r.status === 'cancelled' || r.vip_status === 'denied') return 'cancelled';
  if (r.vip_status === 'no_show') return 'no_show';
  if (r.vip_status === 'finished') return 'done';
  if (r.vip_status === 'active' || r.vip_status === 'placed') return 'seated';
  if (!LIVE_SALE.has(r.status)) return 'cancelled';
  if (r.checked_in_at || r.entry_scanned) return 'arrived';
  if (r.assigned_table_id) return 'placed';
  return 'to_place';
}

/** Réservation encore « dans la salle » ce soir (compte pour le plan et les listes). */
export function isLiveReservation(r: Parameters<typeof reservationStage>[0]): boolean {
  const s = reservationStage(r);
  return s !== 'cancelled' && s !== 'no_show' && s !== 'done';
}

export function orderStage(status: VipOrderStatus): OrderStage {
  switch (status) {
    case 'preorder': return 'preorder';
    case 'pending': return 'review';
    case 'confirmed':
    case 'preparing': return 'deliver';
    case 'served': return 'delivered';
    case 'refused': return 'refused';
    default: return 'cancelled';
  }
}

export interface TableStateContext {
  /** Réservations de la soirée (toutes : la règle ne garde que les vivantes). */
  reservations: (Pick<VipReservation, 'id' | 'status' | 'vip_status' | 'assigned_table_id' | 'extra_table_ids' | 'checked_in_at' | 'entry_scanned'>
    & Partial<Pick<VipReservation, 'requested_table_id' | 'placement_status'>>)[];
  /** Tables bloquées pour la soirée (vip_table_blocks) ; une table `blocked` du plan l'est aussi. */
  blockedIds: ReadonlySet<string>;
}

/** Cette table est-elle une VOISINE de la réservation (et pas sa table principale) ? */
export function isExtraTableOf(tableId: string, r: Pick<VipReservation, 'assigned_table_id' | 'extra_table_ids'>): boolean {
  return r.assigned_table_id !== tableId && (r.extra_table_ids ?? []).includes(tableId);
}

/**
 * Une table DEMANDÉE par un client (demande en attente ou acceptée, pas encore placée) : la base la tient
 * (_vip_table_holder, create_manual_table_reservation), donc l'écran aussi. Pur, testé.
 */
export function holdsByRequest(tableId: string, r: Partial<Pick<VipReservation, 'requested_table_id' | 'placement_status' | 'assigned_table_id'>>): boolean {
  return !r.assigned_table_id && r.requested_table_id === tableId && (r.placement_status === 'requested' || r.placement_status === 'approved');
}

/**
 * La réservation vivante assise / promise à une table, principale OU voisine (une seule par la garde de la base :
 * trg_vip_extra_tables), ou qui la tient par une demande. Une voisine prend l'état de sa réservation.
 */
export function reservationAtTable<R extends TableStateContext['reservations'][number]>(tableId: string, reservations: R[]): R | undefined {
  let best: R | undefined;
  let bestRank = -1;
  const rank: Record<ReservationStage, number> = { seated: 4, arrived: 3, placed: 2, to_place: 1, done: 0, cancelled: 0, no_show: 0 };
  for (const r of reservations) {
    if ((r.assigned_table_id !== tableId && !(r.extra_table_ids ?? []).includes(tableId) && !holdsByRequest(tableId, r)) || !isLiveReservation(r)) continue;
    const k = rank[reservationStage(r)];
    if (k > bestRank) { best = r; bestRank = k; }
  }
  return best;
}

export function tableState(table: { id: string; blocked?: boolean }, ctx: TableStateContext): TableState {
  const r = reservationAtTable(table.id, ctx.reservations);
  if (r) {
    const s = reservationStage(r);
    if (s === 'seated') return 'seated';
    if (s === 'arrived') return 'arrived';
    return 'reserved';
  }
  if (table.blocked || ctx.blockedIds.has(table.id)) return 'blocked';
  return 'free';
}

/** Pastille rouge : quelque chose attend un serveur à cette réservation (commande à relire, appel, addition). */
export function reservationNeedsAttention(reservationId: string, orders: Pick<VipOrder, 'reservation_id' | 'status'>[], requests: Pick<VipRequest, 'reservation_id' | 'status'>[]): boolean {
  return orders.some((o) => o.reservation_id === reservationId && o.status === 'pending')
    || requests.some((q) => q.reservation_id === reservationId && (q.status === 'open' || q.status === 'ack'));
}

/** Couleur hex (#abc ou #aabbcc) → [r, g, b] 0-255, ou null. */
function hexRgb(color: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Numéro lisible sur un fond plein : noir ou blanc, celui qui contraste le plus (rapport WCAG). Le plan est toujours
 * dessiné sur fond sombre (îlot sombre dans les deux thèmes de la Console), seul le fond de la table compte. Pur, testé.
 */
export function readableInkOn(fill: string): '#0A0A0A' | '#FFFFFF' {
  const rgb = hexRgb(fill);
  if (!rgb) return '#FFFFFF';
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  // Contraste avec le noir #0A0A0A (L ≈ 0,003) contre le blanc (L = 1).
  return (L + 0.05) / (0.0033 + 0.05) >= 1.05 / (L + 0.05) ? '#0A0A0A' : '#FFFFFF';
}

export interface TableLook {
  fill: string;
  stroke: string;
  text: string;
  /** Arrivé : halo blanc qui pulse autour de la table. */
  pulse: boolean;
  hatched: boolean;
  /** Installée : petite coche verte posée sur la table. */
  seatedMark: boolean;
}

/** Couleur du contour / du remplissage d'une table selon son état (règle en tête du fichier). */
export function tableColors(state: TableState, categoryColor: string): TableLook {
  if (state === 'blocked') return { fill: VIP_STATE_COLORS.freeFill, stroke: VIP_STATE_COLORS.blocked, text: '#A1A1AA', pulse: false, hatched: true, seatedMark: false };
  if (state === 'free') return { fill: VIP_STATE_COLORS.freeFill, stroke: categoryColor, text: '#FFFFFF', pulse: false, hatched: false, seatedMark: false };
  return { fill: categoryColor, stroke: categoryColor, text: readableInkOn(categoryColor), pulse: state === 'arrived', hatched: false, seatedMark: state === 'seated' };
}

/**
 * Table prise vue d'un CLIENT (page publique, D12) : blanc éteint comme avant, jamais la couleur de sa catégorie —
 * le client ne lit pas l'état d'une salle, seulement qu'une table n'est pas pour lui.
 */
export const CLIENT_TAKEN_LOOK: TableLook = { fill: VIP_STATE_COLORS.reserved, stroke: VIP_STATE_COLORS.reserved, text: '#0A0A0A', pulse: false, hatched: false, seatedMark: false };
