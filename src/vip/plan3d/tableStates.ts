/**
 * État d'une table pour la réservation en 3D. UNE règle : `clientTableAction` (celle du plan 2D et du paiement),
 * étendue de ce que la 3D doit distinguer à l'écran. Pur, testé.
 *
 *   libre             lumière pleine, se choisit, se visite
 *   prise             ÉTEINTE : ni choix ni visite (D12, pas de « Voir quand même »)
 *   bloquée           éteinte (le club l'a fermée, ce soir ou toujours)
 *   catégorie complète toutes les tables de la catégorie sont éteintes
 *   trop petite       presque éteinte : le groupe n'y tient pas
 *
 * Club qui place lui-même (`client_picks = false`, D10) : aucune table ne se choisit, le client choisit une ZONE
 * (`zoneStates`), la carte dit que le club place dans cette zone.
 */
import { clientTableAction } from '@/vip/lib/plan';
import type { Vip3dPlanTable } from './types';

export type Table3dState = 'free' | 'taken' | 'blocked' | 'category_full' | 'too_small';

export interface Table3dInfo {
  id: string;
  state: Table3dState;
  /** La lumière de la table est allumée sur le plan. */
  lit: boolean;
  /** Le client peut choisir CETTE table (jamais quand le club place). */
  selectable: boolean;
  /** La vue assise de cette table peut s'ouvrir. */
  visitable: boolean;
  /** Places : capacité + personnes en supplément permises. `null` : inconnue (aucune limite). */
  seats: number | null;
}

export interface Table3dContext {
  /** Tables tenues par une réservation (en cours d'achat comprise). */
  taken: ReadonlySet<string>;
  /** Tables fermées pour CETTE soirée (`vip_table_blocks`). Le blocage permanent est sur la table (`blocked`). */
  blockedTonight?: ReadonlySet<string>;
  /** Catégories (zones) complètes ou fermées à la vente : « Complet » posé à la main, plus de table libre vendable. */
  fullZoneIds?: ReadonlySet<string>;
  /** Taille du groupe (demandée en premier, D11). Absente : aucune table n'est « trop petite ». */
  guestCount?: number;
  /** false : le club place lui-même ses clients (D10). */
  clientPicks: boolean;
}

/** Une ligne de `get_event_table_availability`. */
export interface AvailabilityRow {
  requested_table_id: string | null;
  assigned_table_id: string | null;
  placement_status: string | null;
  status: string | null;
  zone_id?: string | null;
}

/**
 * Sépare ce que la lecture publique rend : tables PRISES (demandées, approuvées, attribuées) et tables BLOQUÉES pour
 * la soirée (lignes `status = 'blocked'`). Même règle que `useTableAvailability`, qui les confond dans un seul ensemble.
 */
export function splitAvailability(rows: readonly AvailabilityRow[]): { taken: Set<string>; blocked: Set<string> } {
  const taken = new Set<string>();
  const blocked = new Set<string>();
  for (const r of rows) {
    if (r.status === 'blocked') {
      if (r.assigned_table_id) blocked.add(r.assigned_table_id.toLowerCase());
      continue;
    }
    if (r.requested_table_id && (r.placement_status === 'requested' || r.placement_status === 'approved')) taken.add(r.requested_table_id.toLowerCase());
    if (r.assigned_table_id) taken.add(r.assigned_table_id.toLowerCase());
  }
  return { taken, blocked };
}

const seatsOf = (t: Vip3dPlanTable): number | null => (t.capacity ? t.capacity + (t.max_extra ?? 0) : null);

/** État d'une table. Priorité : bloquée, prise, catégorie complète, trop petite, libre. */
export function table3dState(table: Vip3dPlanTable, ctx: Table3dContext): Table3dInfo {
  const blockedTonight = ctx.blockedTonight?.has(table.id) ?? false;
  const unavailable = new Set<string>();
  if (ctx.taken.has(table.id) || blockedTonight) unavailable.add(table.id);
  const action = clientTableAction(
    { id: table.id, zoneId: table.zone_id, packId: table.pack_id, capacity: table.capacity, maxExtraPersons: table.max_extra, blocked: table.blocked === true },
    { unavailable, guestCount: ctx.guestCount },
  );
  let state: Table3dState;
  if (action === 'none') state = table.blocked === true || blockedTonight ? 'blocked' : 'taken';
  else if (table.zone_id && ctx.fullZoneIds?.has(table.zone_id)) state = 'category_full';
  else if (action === 'too_small') state = 'too_small';
  else state = 'free';
  const free = state === 'free';
  return { id: table.id, state, lit: free, selectable: free && ctx.clientPicks, visitable: free, seats: seatsOf(table) };
}

/** États de toutes les tables du plan, par id. */
export function table3dStates(tables: readonly Vip3dPlanTable[], ctx: Table3dContext): Map<string, Table3dInfo> {
  const out = new Map<string, Table3dInfo>();
  for (const t of tables) out.set(t.id, table3dState(t, ctx));
  return out;
}

export type Zone3dState = 'free' | 'full' | 'too_small';

export interface Zone3dInfo {
  zoneId: string;
  state: Zone3dState;
  /** Tables de la zone, dans l'ordre du plan. */
  tableIds: string[];
  /** Tables libres et assez grandes pour le groupe. */
  freeTableIds: string[];
  /**
   * Table dont la vue assise représente la zone : la table libre du milieu (D10 : une vue par zone quand le club
   * place). `null` : rien à visiter.
   */
  viewTableId: string | null;
  /** Le client réserve la ZONE (le club place) ; sinon il choisit une table. */
  bookable: boolean;
}

/**
 * États par catégorie (zone). `full` : aucune table libre (prises, bloquées, ou « Complet ») ; `too_small` : il reste
 * des tables, mais aucune assez grande pour le groupe ; `free` : au moins une table libre qui convient.
 */
export function zoneStates(tables: readonly Vip3dPlanTable[], ctx: Table3dContext): Zone3dInfo[] {
  const byZone = new Map<string, Vip3dPlanTable[]>();
  for (const t of tables) {
    if (!t.zone_id) continue;
    byZone.set(t.zone_id, [...(byZone.get(t.zone_id) ?? []), t]);
  }
  const out: Zone3dInfo[] = [];
  for (const [zoneId, list] of byZone) {
    const infos = list.map((t) => table3dState(t, ctx));
    const free = infos.filter((i) => i.state === 'free').map((i) => i.id);
    const tooSmall = infos.some((i) => i.state === 'too_small');
    const state: Zone3dState = free.length ? 'free' : tooSmall ? 'too_small' : 'full';
    out.push({
      zoneId,
      state,
      tableIds: list.map((t) => t.id),
      freeTableIds: free,
      viewTableId: free.length ? free[Math.floor((free.length - 1) / 2)] : null,
      bookable: state === 'free' && !ctx.clientPicks,
    });
  }
  return out;
}

/**
 * Tables entre lesquelles les flèches de la vue assise font passer : libres, assez grandes, du MÊME prix que la table
 * courante (même catégorie et même formule), dans l'ordre du plan, la table courante comprise. Une seule : pas de flèche.
 */
export function siblingTables(tableId: string, tables: readonly Vip3dPlanTable[], ctx: Table3dContext): string[] {
  const cur = tables.find((t) => t.id === tableId);
  if (!cur || !ctx.clientPicks) return [];
  return tables
    .filter((t) => (t.zone_id ?? null) === (cur.zone_id ?? null) && (t.pack_id ?? null) === (cur.pack_id ?? null))
    .filter((t) => t.id === tableId || table3dState(t, ctx).state === 'free')
    .map((t) => t.id);
}
