/**
 * « Qui a besoin de moi » : l'Accueil de l'app du serveur (une chose « Maintenant », puis « Aussi à faire »), la
 * pastille de l'onglet, la barre des commandes en cours, la version « avant l'ouverture ». Pur et testé.
 */
import { reservationStage } from '../lib/states';
import type { VipOrder, VipRequest, VipReservation, VipTonight } from '../lib/types';

export interface ServerMoment {
  id: string;
  reservationId: string;
  kind: string;
  label: string | null;
  scheduledAt: string;
  status: 'scheduled' | 'done' | 'cancelled';
}

export type TodoType = 'arrival' | 'call' | 'order' | 'bill' | 'moment';

export interface TodoItem {
  key: string;
  type: TodoType;
  reservation: VipReservation;
  /** Depuis quand (ms) : entrée, appel, commande, ou heure du moment. */
  since: number;
  order?: VipOrder;
  request?: VipRequest;
  moment?: ServerMoment;
}

/** Ordre des types : un client debout à l'entrée passe avant tout. */
const RANK: Record<TodoType, number> = { arrival: 0, call: 1, order: 2, bill: 3, moment: 4 };

/** Un moment apparaît 15 min avant son heure et reste tant qu'il n'est pas fait (une heure au plus après). */
export const MOMENT_LEAD_MS = 15 * 60_000;
export const MOMENT_TAIL_MS = 60 * 60_000;

const ts = (iso: string | null | undefined, fallback: number) => (iso ? new Date(iso).getTime() : fallback);

export function buildTodo(t: Pick<VipTonight, 'reservations' | 'orders' | 'requests'>, moments: ServerMoment[], now: number): TodoItem[] {
  const byId = new Map(t.reservations.map((r) => [r.id, r]));
  const items: TodoItem[] = [];
  for (const r of t.reservations) {
    if (reservationStage(r) === 'arrived') {
      items.push({ key: `arrival:${r.id}`, type: 'arrival', reservation: r, since: ts(r.checked_in_at ?? r.entry_scanned_at, now) });
    }
  }
  for (const q of t.requests) {
    const r = byId.get(q.reservation_id);
    // « J'y vais » déjà dit : l'appel reste (avec « C'est fait ») jusqu'à ce qu'il soit fait.
    if (!r) continue;
    items.push({ key: `${q.kind}:${q.id}`, type: q.kind === 'bill' ? 'bill' : 'call', reservation: r, since: ts(q.created_at, now), request: q });
  }
  for (const o of t.orders) {
    const r = byId.get(o.reservation_id);
    if (!r || o.status !== 'pending') continue;
    items.push({ key: `order:${o.id}`, type: 'order', reservation: r, since: ts(o.created_at, now), order: o });
  }
  for (const m of moments) {
    const r = byId.get(m.reservationId);
    if (!r || m.status !== 'scheduled') continue;
    const at = ts(m.scheduledAt, now);
    if (at - now > MOMENT_LEAD_MS || now - at > MOMENT_TAIL_MS) continue;
    if (reservationStage(r) !== 'seated') continue;
    items.push({ key: `moment:${m.id}`, type: 'moment', reservation: r, since: at, moment: m });
  }
  return items.sort((a, b) => RANK[a.type] - RANK[b.type] || a.since - b.since);
}

/** Commandes encore en route ce soir : à relire puis à livrer (la plus ancienne en haut). */
export function openOrders(orders: VipOrder[]) {
  const review = orders.filter((o) => o.status === 'pending').sort((a, b) => a.created_at.localeCompare(b.created_at));
  const deliver = orders.filter((o) => o.status === 'confirmed' || o.status === 'preparing')
    .sort((a, b) => (a.confirmed_at ?? a.created_at).localeCompare(b.confirmed_at ?? b.created_at));
  const preorders = orders.filter((o) => o.status === 'preorder').sort((a, b) => a.created_at.localeCompare(b.created_at));
  const delivered = orders.filter((o) => o.status === 'served').sort((a, b) => (b.served_at ?? b.created_at).localeCompare(a.served_at ?? a.created_at));
  return { review, deliver, preorders, delivered };
}

export interface PrepSummary {
  tablesReserved: number;
  toPlace: VipReservation[];
  preorders: VipOrder[];
  moments: ServerMoment[];
}

/** Avant l'ouverture : ce qu'il reste à préparer. */
export function prepSummary(t: Pick<VipTonight, 'reservations' | 'orders'>, moments: ServerMoment[]): PrepSummary {
  const live = t.reservations.filter((r) => !['cancelled', 'no_show', 'done'].includes(reservationStage(r)));
  return {
    tablesReserved: new Set(live.map((r) => r.assigned_table_id).filter(Boolean)).size,
    // Sans table = pas encore placée, OU déjà arrivée à la porte sans table (le premier de la
    // table est entré) : un groupe arrivé sans table est le plus urgent, il passe en tête (Paul, 16/12).
    toPlace: live
      .filter((r) => !r.assigned_table_id && (reservationStage(r) === 'to_place' || reservationStage(r) === 'arrived'))
      .sort((a, b) => Number(reservationStage(b) === 'arrived') - Number(reservationStage(a) === 'arrived')),
    preorders: t.orders.filter((o) => o.status === 'preorder'),
    moments: moments.filter((m) => m.status === 'scheduled'),
  };
}

/** Avant l'ouverture = la soirée n'a pas commencé. */
export function isBeforeOpening(startAt: string | null | undefined, now: number): boolean {
  return !!startAt && new Date(startAt).getTime() > now;
}

/** Minutes écoulées, jamais négatives. */
export function minutesSince(since: number, now: number): number {
  return Math.max(0, Math.floor((now - since) / 60_000));
}
