/**
 * Gestes de la page Réservations. Rien n'est réécrit : le placement passe par la règle existante
 * (vip_set_table_placement, via src/lib/vipTableApi.ts : verrou de la table, état attendu, ajustement D3, e-mail
 * « ta table change » décidé par le serveur), l'annulation par owner-refund (D1 / D10, avoirs D15), arrivé / absent par
 * les gestes du socle (rejouables). Chaque fonction LÈVE une erreur lisible par <VipConfirm> (VipRpcError).
 */
import { cancelTable, sendTableChangedEmail, setTablePlacement, saveReservationNote, type VipApiError } from '@/lib/vipTableApi';
import { VipRpcError, vipGestures, vipRpc } from '../lib/rpc';

/** Erreur dont la clé de traduction est choisie ici (les anciennes clés `tblg.err.*` restent les bonnes pour leurs codes). */
export class ResaError extends VipRpcError {
  private readonly key: string;
  constructor(key: string, message = key) {
    super(message, null);
    this.key = key;
  }
  get i18nKey(): string {
    return this.key;
  }
}

/** Une erreur de l'ancienne API (clé tblg.*) → ResaError, avec les clés VIP quand elles disent mieux. */
function fromApi(err: VipApiError | null): ResaError {
  const msg = (err?.message ?? '').toLowerCase();
  if (err?.code === 'YU007' || msg.includes('table_taken')) return new ResaError('vip.err.table_taken');
  if (err?.code === 'YU004' || msg.includes('placement_changed')) return new ResaError('vip.reservations.err.placementChanged');
  return new ResaError(err?.key ?? 'vip.err.generic', err?.message);
}

export interface PlaceArgs {
  reservationId: string;
  tableId: string;
  /** État de placement vu à l'écran : le second qui place la même réservation reçoit un message clair. */
  expectedPlacementStatus: string | null;
  adjustment?: { kind: 'upgrade_free' | 'pay_on_site'; amount: number | null } | null;
  note?: string;
}

export interface GestureOutcome {
  /** L'e-mail au client n'a pas pu partir (le geste, lui, est fait). */
  emailFailed?: boolean;
  noteFailed?: boolean;
}

/** Placer ou déplacer (même règle serveur). */
export async function placeReservation(a: PlaceArgs): Promise<GestureOutcome> {
  const res = await setTablePlacement({
    reservationId: a.reservationId,
    action: 'assign',
    tableId: a.tableId,
    expectedPlacementStatus: a.expectedPlacementStatus ?? 'none',
    adjustment: a.adjustment
      ? { p_adjustment: a.adjustment.kind, p_adjustment_amount: a.adjustment.kind === 'pay_on_site' ? Math.max(0, a.adjustment.amount ?? 0) : null }
      : null,
  });
  if (!res.ok) throw fromApi(res.error);
  const out: GestureOutcome = {};
  if (a.note?.trim()) out.noteFailed = !(await saveReservationNote(a.reservationId, a.note.trim()));
  if (res.notify === 'table_changed') out.emailFailed = !!(await sendTableChangedEmail(a.reservationId));
  return out;
}

/** Retirer de la table / « placement à l'arrivée » (D2) : la réservation tient, la table se libère. */
export async function placeOnArrival(reservationId: string, expectedPlacementStatus: string | null, note?: string): Promise<GestureOutcome> {
  const res = await setTablePlacement({ reservationId, action: 'on_arrival', tableId: null, expectedPlacementStatus: expectedPlacementStatus ?? 'none' });
  if (!res.ok) throw fromApi(res.error);
  const out: GestureOutcome = {};
  if (note?.trim()) out.noteFailed = !(await saveReservationNote(reservationId, note.trim()));
  if (res.notify === 'table_changed') out.emailFailed = !!(await sendTableChangedEmail(reservationId));
  return out;
}

export function markArrived(reservationId: string, requestId: string) {
  return vipGestures.arrived(reservationId, requestId);
}

export function markNoShow(reservationId: string, requestId: string) {
  return vipGestures.noShow(reservationId, requestId);
}

/** Annuler (et rembourser si payée en ligne, frais compris, D10). owner-refund envoie l'e-mail au client et l'avoir. */
export async function cancelReservation(reservationId: string): Promise<number> {
  const res = await cancelTable(reservationId);
  if (!res.ok) throw fromApi(res.error);
  return res.amount;
}

/**
 * Combiner : la table voisine est TENUE pour la soirée au nom du groupe. En attendant un vrai lien en base (demandé au
 * socle), elle est bloquée pour la soirée (vip_set_table_block), avec un motif qui nomme le groupe et sa table : elle ne
 * se vend plus, le plan la montre hachurée, et la retirer la remet en vente. Un seul endroit à remplacer.
 */
export const COMBINE_PREFIX = '⧉ ';

export function combineReason(guestName: string, mainTableLabel: string): string {
  return `${COMBINE_PREFIX}${guestName} · ${mainTableLabel}`.slice(0, 120);
}

/** Le blocage est-il une combinaison posée par cette page ? (Rend le nom du groupe et sa table, sinon null.) */
export function parseCombineReason(reason: string | null | undefined): { guest: string; table: string } | null {
  if (!reason || !reason.startsWith(COMBINE_PREFIX)) return null;
  const [guest, table] = reason.slice(COMBINE_PREFIX.length).split(' · ');
  return guest && table ? { guest, table } : null;
}

export async function combineTable(eventId: string, tableId: string, guestName: string, mainTableLabel: string): Promise<void> {
  await vipRpc('vip_set_table_block', { p_event_id: eventId, p_table_id: tableId, p_blocked: true, p_reason: combineReason(guestName, mainTableLabel) });
}

export async function uncombineTable(eventId: string, tableId: string): Promise<void> {
  await vipRpc('vip_set_table_block', { p_event_id: eventId, p_table_id: tableId, p_blocked: false, p_reason: null });
}
