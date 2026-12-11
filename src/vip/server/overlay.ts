/**
 * Surcouche des gestes en attente (hors réseau) : l'écran montre déjà le résultat d'un geste gardé sur le téléphone.
 * Pur et testé. La base reste la vérité : dès qu'elle a répondu, le geste sort de la file et la surcouche disparaît.
 */
import type { VipTonight } from '../lib/types';
import type { Optimistic, PendingGesture } from './queue';

export function applyOptimistic(t: VipTonight, ops: Optimistic[]): VipTonight {
  if (ops.length === 0) return t;
  let reservations = t.reservations;
  let orders = t.orders;
  let requests = t.requests;
  for (const op of ops) {
    if (op.kind === 'order') {
      orders = orders.map((o) => (o.id === op.orderId ? { ...o, status: op.status } : o));
    } else if (op.kind === 'reservation') {
      reservations = reservations.map((r) => (r.id === op.reservationId ? { ...r, ...op.patch } : r));
    } else if (op.kind === 'request') {
      requests = op.status === 'ack'
        ? requests.map((q) => (q.id === op.requestRowId ? { ...q, status: 'ack' as const } : q))
        : requests.filter((q) => q.id !== op.requestRowId);
    }
  }
  return { ...t, reservations, orders, requests };
}

/** Applique, dans l'ordre, les gestes en attente de CETTE soirée. */
export function applyPending(t: VipTonight | null | undefined, pending: PendingGesture[]): VipTonight | null {
  if (!t) return null;
  const mine = pending.filter((p) => p.eventId === t.event.id).flatMap((p) => p.optimistic ?? []);
  return applyOptimistic(t, mine);
}
