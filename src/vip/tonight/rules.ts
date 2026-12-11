/**
 * Règles PURES de la page Ce soir (testées) : ce qui « attend depuis trop longtemps », tri et filtres du fil, serveurs
 * actifs, phase de la soirée. Aucune lecture, aucun texte : la page traduit.
 */
import { orderStage, reservationStage } from '../lib/states';
import type { VipActivity, VipOrder, VipRequest, VipReservation } from '../lib/types';

/** Minutes au-delà desquelles une attente passe en « trop longtemps » (rouge, en tête de liste). */
export const WAIT_LATE_MIN = { arrived: 5, order: 3, deliver: 8, call: 2, bill: 3 } as const;

/** Un serveur est « actif » s'il a fait un geste dans les dernières minutes (aucune présence n'existe en base). */
export const HOST_ACTIVE_MIN = 20;

export type WaitKind = keyof typeof WAIT_LATE_MIN;

export interface WaitItem {
  key: string;
  kind: WaitKind;
  reservationId: string;
  tableId: string | null;
  since: string;
  minutes: number;
  late: boolean;
  orderId?: string;
  requestId?: string;
}

export function minutesSince(iso: string | null | undefined, now: number): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((now - t) / 60_000));
}

type ResLite = Pick<VipReservation, 'id' | 'status' | 'vip_status' | 'assigned_table_id' | 'checked_in_at' | 'entry_scanned' | 'entry_scanned_at' | 'created_at'>;

/**
 * Ce qui attend un serveur : client arrivé non installé, commande à relire, commande à livrer, appel, addition.
 * Trié : « trop longtemps » d'abord, puis le plus ancien. Une demande déjà prise en charge (`ack`) n'attend plus.
 */
export function waitingItems(
  data: { reservations: ResLite[]; orders: Pick<VipOrder, 'id' | 'reservation_id' | 'status' | 'created_at' | 'confirmed_at'>[]; requests: Pick<VipRequest, 'id' | 'reservation_id' | 'table_id' | 'kind' | 'status' | 'created_at'>[] },
  now: number,
): WaitItem[] {
  const byId = new Map(data.reservations.map((r) => [r.id, r]));
  const alive = (id: string) => { const r = byId.get(id); if (!r) return false; const s = reservationStage(r); return s !== 'cancelled' && s !== 'no_show' && s !== 'done'; };
  const out: WaitItem[] = [];
  const push = (kind: WaitKind, reservationId: string, tableId: string | null, since: string, extra: Partial<WaitItem> = {}) => {
    const minutes = minutesSince(since, now);
    out.push({ key: `${kind}:${extra.orderId ?? extra.requestId ?? reservationId}`, kind, reservationId, tableId, since, minutes, late: minutes >= WAIT_LATE_MIN[kind], ...extra });
  };
  for (const r of data.reservations) {
    if (reservationStage(r) === 'arrived') push('arrived', r.id, r.assigned_table_id, r.checked_in_at ?? r.entry_scanned_at ?? r.created_at);
  }
  for (const o of data.orders) {
    if (!alive(o.reservation_id)) continue;
    const stage = orderStage(o.status);
    const tableId = byId.get(o.reservation_id)?.assigned_table_id ?? null;
    if (stage === 'review') push('order', o.reservation_id, tableId, o.created_at, { orderId: o.id });
    else if (stage === 'deliver') push('deliver', o.reservation_id, tableId, o.confirmed_at ?? o.created_at, { orderId: o.id });
  }
  for (const q of data.requests) {
    if (q.status !== 'open' || !alive(q.reservation_id)) continue;
    push(q.kind === 'call' ? 'call' : 'bill', q.reservation_id, q.table_id ?? byId.get(q.reservation_id)?.assigned_table_id ?? null, q.created_at, { requestId: q.id });
  }
  return out.sort((a, b) => Number(b.late) - Number(a.late) || a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
}

// ── Fil d'activité ────────────────────────────────────────────────────────────────────────────────

/** Le plus récent d'abord (égalité : identifiant, pour un ordre stable d'une relecture à l'autre). */
export function sortFeed<A extends Pick<VipActivity, 'id' | 'created_at'>>(list: A[]): A[] {
  return [...list].sort((a, b) => (a.created_at === b.created_at ? (a.id < b.id ? 1 : -1) : a.created_at < b.created_at ? 1 : -1));
}

/** Qui a fait le geste : le nom de la personne, sinon son rôle (porte, client, Console, système). */
export function feedActorKey(a: Pick<VipActivity, 'actor_role' | 'actor_name'>): string {
  return a.actor_name && a.actor_role !== 'client' ? `${a.actor_role}:${a.actor_name}` : `${a.actor_role}:`;
}

export interface FeedFilter { actor: string | null; table: string | null }

export function filterFeed<A extends Pick<VipActivity, 'actor_role' | 'actor_name' | 'table_id'>>(list: A[], f: FeedFilter): A[] {
  return list.filter((a) => (!f.actor || feedActorKey(a) === f.actor) && (!f.table || a.table_id === f.table));
}

export function feedActors(list: Pick<VipActivity, 'actor_role' | 'actor_name'>[]): { key: string; name: string | null; role: VipActivity['actor_role']; count: number }[] {
  const m = new Map<string, { key: string; name: string | null; role: VipActivity['actor_role']; count: number }>();
  for (const a of list) {
    const key = feedActorKey(a);
    const cur = m.get(key);
    if (cur) cur.count++; else m.set(key, { key, name: a.actor_role === 'client' ? null : a.actor_name, role: a.actor_role, count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function feedTables(list: Pick<VipActivity, 'table_id' | 'table_label'>[]): { id: string; label: string }[] {
  const m = new Map<string, string>();
  for (const a of list) if (a.table_id && !m.has(a.table_id)) m.set(a.table_id, a.table_label ?? a.table_id);
  return [...m.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

// ── Serveurs ──────────────────────────────────────────────────────────────────────────────────────

export interface HostActivityRow { actor_user_id: string | null; actor_name: string | null; created_at: string }
export interface HostRow { userId: string; name: string | null; lastAt: string | null; active: boolean; zoneIds: string[] }

/**
 * Serveurs de la soirée = ceux qui ont un secteur réglé (`vip_host_sections`) ∪ ceux qui ont fait un geste. « Actif » =
 * geste dans les `HOST_ACTIVE_MIN` dernières minutes. Actifs d'abord, puis par nom.
 */
export function buildHosts(
  sections: { user_id: string; zone_ids: string[] }[],
  gestures: HostActivityRow[],
  names: ReadonlyMap<string, string | null>,
  now: number,
): HostRow[] {
  const rows = new Map<string, HostRow>();
  const get = (id: string, fallbackName: string | null): HostRow => {
    let r = rows.get(id);
    if (!r) { r = { userId: id, name: names.get(id) ?? fallbackName, lastAt: null, active: false, zoneIds: [] }; rows.set(id, r); }
    return r;
  };
  for (const s of sections) get(s.user_id, null).zoneIds = s.zone_ids ?? [];
  for (const g of gestures) {
    if (!g.actor_user_id) continue;
    const r = get(g.actor_user_id, g.actor_name);
    if (!r.name) r.name = g.actor_name;
    if (!r.lastAt || g.created_at > r.lastAt) r.lastAt = g.created_at;
  }
  for (const r of rows.values()) r.active = !!r.lastAt && minutesSince(r.lastAt, now) < HOST_ACTIVE_MIN;
  return [...rows.values()].sort((a, b) => Number(b.active) - Number(a.active) || (a.name ?? '~').localeCompare(b.name ?? '~'));
}

// ── Phase de la soirée ────────────────────────────────────────────────────────────────────────────

export type TonightPhase = 'far' | 'before' | 'live' | 'after';

/**
 * `far` : plus de 12 h avant le début (« aucune soirée ce soir »), `before` : pas encore ouverte, `live` : du début à la
 * fin (fin = end_at, sinon début + 8 h), `after` : terminée.
 */
export function tonightPhase(ev: { start_at: string; end_at: string | null }, now: number): TonightPhase {
  const start = new Date(ev.start_at).getTime();
  const end = ev.end_at ? new Date(ev.end_at).getTime() : start + 8 * 3600_000;
  if (now >= end) return 'after';
  if (now >= start) return 'live';
  return start - now > 12 * 3600_000 ? 'far' : 'before';
}

/** La connexion est-elle perdue ? Vrai si l'appareil est hors ligne, ou si la dernière lecture réussie est trop vieille. */
export function isStale(dataUpdatedAt: number, now: number, maxAgeMs = 150_000): boolean {
  return dataUpdatedAt > 0 && now - dataUpdatedAt > maxAgeMs;
}
