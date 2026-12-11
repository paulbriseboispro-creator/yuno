/**
 * Règles pures de la refonte VIP (testées) : classement des réservations, tables libres qui conviennent à une
 * réservation, crédit restant d'une table.
 */
import { reservationStage, tableState, type ReservationStage, type TableStateContext } from './states';
import { tableCenter } from './plan';
import type { PlanTable, VipReservation } from './types';

export type ReservationSort = 'category' | 'status' | 'time';

/** Ordre « qui a besoin de moi » : à placer d'abord, puis arrivés, puis attendus, puis installés. */
const STAGE_ORDER: Record<ReservationStage, number> = {
  to_place: 0, arrived: 1, placed: 2, seated: 3, done: 4, no_show: 5, cancelled: 6,
};

type SortableReservation = Pick<VipReservation, 'id' | 'status' | 'vip_status' | 'assigned_table_id' | 'checked_in_at'
  | 'entry_scanned' | 'zone_id' | 'arrival_deadline' | 'created_at' | 'full_name'>;

/** Heure d'arrivée annoncée « HH:MM », ramenée à une nuit (01:00 passe après 23:30). */
function nightMinutes(hhmm: string | null): number {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return Number.MAX_SAFE_INTEGER;
  const [h, m] = hhmm.split(':').map(Number);
  return (h < 12 ? h + 24 : h) * 60 + m;
}

/**
 * Classe les réservations. `category` : groupes dans l'ordre des catégories (`categoryOrder` = zone_id dans l'ordre),
 * « à placer » toujours en tête ; `status` : par étape ; `time` : par heure d'arrivée annoncée. Ex æquo : étape,
 * heure, date de réservation, nom.
 */
export function sortReservations<R extends SortableReservation>(list: R[], by: ReservationSort, categoryOrder: string[] = []): R[] {
  const catRank = (z: string | null) => { const i = z ? categoryOrder.indexOf(z) : -1; return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  const stage = (r: R) => STAGE_ORDER[reservationStage(r)];
  return [...list].sort((a, b) => {
    const keys: number[] = [];
    if (by === 'category') keys.push((stage(a) === 0 ? 0 : 1) - (stage(b) === 0 ? 0 : 1), catRank(a.zone_id) - catRank(b.zone_id));
    if (by === 'time') keys.push(nightMinutes(a.arrival_deadline) - nightMinutes(b.arrival_deadline));
    keys.push(stage(a) - stage(b), nightMinutes(a.arrival_deadline) - nightMinutes(b.arrival_deadline));
    for (const k of keys) if (k !== 0) return k;
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
    return (a.full_name || '').localeCompare(b.full_name || '');
  });
}

/** Regroupe par catégorie, dans l'ordre donné, « à placer » à part (clé `to_place`). */
export function groupReservations<R extends SortableReservation>(list: R[], categoryOrder: string[]): { key: string; items: R[] }[] {
  const groups = new Map<string, R[]>();
  for (const r of sortReservations(list, 'category', categoryOrder)) {
    const key = reservationStage(r) === 'to_place' ? 'to_place' : (r.zone_id ?? 'none');
    const g = groups.get(key) ?? [];
    g.push(r);
    groups.set(key, g);
  }
  const order = ['to_place', ...categoryOrder, 'none'];
  return [...groups.entries()]
    .sort(([a], [b]) => (order.indexOf(a) < 0 ? 999 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 999 : order.indexOf(b)))
    .map(([key, items]) => ({ key, items }));
}

export interface FitOptions {
  /** Pas de changement de catégorie (sinon : surclassement ou différence, règle D3). */
  sameCategoryOnly?: boolean;
}

export interface TableFit {
  table: PlanTable;
  /** Même catégorie que la réservation (déplacement libre, D3). */
  sameCategory: boolean;
  /** Places de la table (capacité + extras permis) suffisantes. */
  enoughSeats: boolean;
}

/**
 * Tables LIBRES qui conviennent à une réservation : libres ce soir (ni tenue, ni bloquée), assez de places, même
 * catégorie d'abord. Rend toutes les libres annotées ; le plan entoure celles qui `conviennent` (même catégorie ET assez
 * de places), la liste montre les autres en second.
 */
export function tablesThatFit(
  reservation: Pick<VipReservation, 'id' | 'zone_id' | 'guest_count'>,
  tables: PlanTable[],
  ctx: TableStateContext,
  opts: FitOptions = {},
): TableFit[] {
  const guests = Math.max(1, reservation.guest_count ?? 1);
  const out: TableFit[] = [];
  for (const t of tables) {
    if (tableState(t, ctx) !== 'free') continue;
    const sameCategory = !!reservation.zone_id && t.zoneId === reservation.zone_id;
    if (opts.sameCategoryOnly && !sameCategory) continue;
    const seats = (t.capacity ?? 0) + (t.maxExtraPersons ?? 0);
    out.push({ table: t, sameCategory, enoughSeats: seats === 0 || seats >= guests });
  }
  return out.sort((a, b) =>
    Number(b.sameCategory && b.enoughSeats) - Number(a.sameCategory && a.enoughSeats)
    || Number(b.sameCategory) - Number(a.sameCategory)
    || ((a.table.capacity ?? 0) - (b.table.capacity ?? 0))
    || a.table.name.localeCompare(b.table.name, undefined, { numeric: true }));
}

export function fitsWell(f: TableFit): boolean {
  return f.sameCategory && f.enoughSeats;
}

export interface NeighborTable {
  table: PlanTable;
  /** Distance entre les centres, en unités du plan. */
  distance: number;
  /** Assez proche pour qu'on la propose en premier (« + Table voisine ») : bords à moins d'une table d'écart. */
  adjacent: boolean;
  sameCategory: boolean;
}

/**
 * Tables LIBRES à proposer comme voisines d'une réservation déjà placée (vip_set_extra_table) : les plus proches de sa
 * table principale d'abord, celles qui la touchent presque marquées `adjacent`. Une table de la réservation (principale
 * ou déjà voisine) n'est jamais proposée. La base reste juge (table_taken) : c'est un ordre de proposition, pas une garde.
 */
export function neighborTables(
  reservation: Pick<VipReservation, 'id' | 'zone_id' | 'assigned_table_id' | 'extra_table_ids'>,
  tables: PlanTable[],
  ctx: TableStateContext,
  opts: { limit?: number } = {},
): NeighborTable[] {
  const main = tables.find((t) => t.id === reservation.assigned_table_id);
  if (!main) return [];
  const own = new Set([main.id, ...(reservation.extra_table_ids ?? [])]);
  const mc = tableCenter(main);
  const out: NeighborTable[] = [];
  for (const t of tables) {
    if (own.has(t.id) || tableState(t, ctx) !== 'free') continue;
    const c = tableCenter(t);
    const distance = Math.hypot(c.x - mc.x, c.y - mc.y);
    // Écart entre les bords (boîtes alignées) comparé à la taille de la table principale.
    const gapX = Math.max(0, Math.abs(c.x - mc.x) - (t.width + main.width) / 2);
    const gapY = Math.max(0, Math.abs(c.y - mc.y) - (t.height + main.height) / 2);
    const adjacent = Math.max(gapX, gapY) <= Math.max(main.width, main.height);
    out.push({ table: t, distance, adjacent, sameCategory: !!reservation.zone_id && t.zoneId === reservation.zone_id });
  }
  out.sort((a, b) => Number(b.adjacent) - Number(a.adjacent) || a.distance - b.distance);
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/**
 * Crédit restant d'une table (« Il vous reste X € inclus ») : prix de la formule moins ce qui est entré au compte.
 * `null` dès qu'il ne reste rien : jamais un cumul au-delà (décision de Paul). Même règle que vip_qr_status.
 */
export function includedLeft(totalPrice: number | null | undefined, consumed: number | null | undefined): number | null {
  const left = (Number(totalPrice) || 0) - (Number(consumed) || 0);
  return left > 0 ? Math.round(left * 100) / 100 : null;
}

/** Reste à régler au club d'une réservation (prix − acompte), jamais négatif. NULL si l'acompte n'est pas visible. */
export function onSiteDue(totalPrice: number | null, deposit: number | null): number | null {
  if (deposit === null) return null;
  return Math.max(0, (Number(totalPrice) || 0) - (Number(deposit) || 0));
}
