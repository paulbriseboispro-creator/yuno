/**
 * Règles pures de la page Réservations (testées) : filtres et recherche, compteurs des filtres, ce que change un
 * placement (même catégorie, surclassement ou différence D3, table bloquée, places), gestes permis selon l'étape.
 * Le serveur reste seul juge (vip_set_table_placement, gestes du socle) : ces règles ne servent qu'à ne proposer que
 * ce qu'il acceptera et à le dire en mots.
 */
import { reservationStage, type ReservationStage } from '../lib/states';
import type { PlanTable, VipReservation } from '../lib/types';

export type ResaFilter = 'all' | 'to_place' | 'requests' | 'online' | 'on_site' | 'arrived' | 'cancelled';

type FilterableResa = Pick<VipReservation, 'id' | 'full_name' | 'short_name' | 'phone' | 'status' | 'vip_status'
  | 'assigned_table_id' | 'checked_in_at' | 'entry_scanned' | 'payment_mode' | 'placement_status'>;

/** Plie accents et casse (« Inès » trouve « ines »). */
export function fold(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Demande de table du client encore à traiter (D2). */
export function isPlacementRequest(r: Pick<VipReservation, 'placement_status' | 'requested_table_id' | 'assigned_table_id'>): boolean {
  return r.placement_status === 'requested' && !!r.requested_table_id && !r.assigned_table_id;
}

/** La réservation compte-t-elle pour la salle ce soir (ni annulée, ni absente, ni terminée) ? */
function isActive(stage: ReservationStage): boolean {
  return stage !== 'cancelled' && stage !== 'no_show' && stage !== 'done';
}

/** Réglée au club (aucun paiement en ligne) : formule « sur place » ou réservation à la main. */
export function paysOnSite(r: Pick<VipReservation, 'payment_mode'>): boolean {
  return r.payment_mode === 'on_site' || r.payment_mode === 'manual';
}

export function matchesFilter(r: FilterableResa & Pick<VipReservation, 'requested_table_id'>, filter: ResaFilter): boolean {
  const stage = reservationStage(r);
  switch (filter) {
    case 'to_place': return stage === 'to_place';
    case 'requests': return isPlacementRequest(r) && isActive(stage);
    case 'online': return isActive(stage) && !paysOnSite(r);
    case 'on_site': return isActive(stage) && paysOnSite(r);
    case 'arrived': return stage === 'arrived' || stage === 'seated';
    case 'cancelled': return stage === 'cancelled' || stage === 'no_show';
    default: return true;
  }
}

export function matchesQuery(r: Pick<VipReservation, 'full_name' | 'short_name' | 'phone'>, query: string, tableLabel?: string | null): boolean {
  const q = fold(query);
  if (!q) return true;
  if (fold(r.full_name).includes(q) || fold(r.short_name).includes(q)) return true;
  if (tableLabel && fold(tableLabel) === q) return true;
  const digits = q.replace(/\D/g, '');
  return digits.length >= 4 && (r.phone ?? '').replace(/\D/g, '').includes(digits);
}

/** Compteurs des pastilles de filtre. */
export function filterCounts<R extends FilterableResa & Pick<VipReservation, 'requested_table_id'>>(list: R[]): Record<ResaFilter, number> {
  const out: Record<ResaFilter, number> = { all: 0, to_place: 0, requests: 0, online: 0, on_site: 0, arrived: 0, cancelled: 0 };
  for (const r of list) {
    for (const f of Object.keys(out) as ResaFilter[]) if (matchesFilter(r, f)) out[f] += 1;
  }
  return out;
}

/** « Toutes » ne montre pas les annulées / absentes (elles ont leur filtre) : la liste du soir reste la liste du soir. */
export function visibleReservations<R extends FilterableResa & Pick<VipReservation, 'requested_table_id'>>(
  list: R[], filter: ResaFilter, query: string, tableLabel: (r: R) => string | null,
): R[] {
  return list.filter((r) => {
    if (filter === 'all') {
      const s = reservationStage(r);
      if ((s === 'cancelled' || s === 'no_show') && !query) return false;
    } else if (!matchesFilter(r, filter)) return false;
    return matchesQuery(r, query, tableLabel(r));
  });
}

// ── Placement ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CategoryPrice {
  zone_id: string;
  name: string;
  color: string;
  /** Prix de la catégorie pour CETTE soirée (tarif de la soirée sinon prix de base), null si inconnu. */
  price: number | null;
}

export type PlacementKind = 'place' | 'move' | 'request';

export interface PlacementPreview {
  /** La table est de la même catégorie que la réservation : placement libre (D3). */
  sameCategory: boolean;
  /** Autre catégorie : le pro choisit « surclassement offert » ou « différence à régler sur place ». */
  needsAdjustment: boolean;
  /** Écart de prix proposé pour la différence (≥ 0), à partir des prix de la soirée. */
  difference: number;
  /** La catégorie visée coûte moins cher (aucune différence à demander). */
  cheaper: boolean;
  /** Table bloquée (plan ou soirée) : on peut quand même y placer quelqu'un, l'écran le dit. */
  blocked: boolean;
  /** Places de la table insuffisantes pour le groupe (on peut quand même, l'écran le dit). */
  tooSmall: boolean;
  seats: number | null;
  targetCategory: CategoryPrice | null;
  fromCategory: CategoryPrice | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function placementPreview(
  resa: Pick<VipReservation, 'zone_id' | 'guest_count' | 'total_price'>,
  table: Pick<PlanTable, 'id' | 'zoneId' | 'capacity' | 'maxExtraPersons' | 'blocked'>,
  categories: CategoryPrice[],
  blockedIds: ReadonlySet<string>,
): PlacementPreview {
  const from = categories.find((c) => c.zone_id === resa.zone_id) ?? null;
  const target = categories.find((c) => c.zone_id === table.zoneId) ?? null;
  const sameCategory = !table.zoneId || !resa.zone_id || table.zoneId === resa.zone_id;
  const paid = Number(resa.total_price) || 0;
  const targetPrice = target?.price ?? null;
  const diff = !sameCategory && targetPrice !== null ? round2(targetPrice - (paid || from?.price || 0)) : 0;
  const seatsRaw = (table.capacity ?? 0) + (table.maxExtraPersons ?? 0);
  const seats = seatsRaw > 0 ? seatsRaw : null;
  return {
    sameCategory,
    needsAdjustment: !sameCategory,
    difference: Math.max(0, diff),
    cheaper: !sameCategory && diff < 0,
    blocked: !!table.blocked || blockedIds.has(table.id),
    tooSmall: seats !== null && seats < Math.max(1, resa.guest_count ?? 1),
    seats,
    targetCategory: target,
    fromCategory: from,
  };
}

/** Prix de chaque catégorie pour une soirée : tarif de la soirée (`custom_prices` par formule) sinon prix de base. */
export function categoryPrices(
  categories: { zone_id: string; name: string; color: string; default_pack_id: string | null }[],
  packs: { id: string; zone_id: string | null; base_price: number | null }[],
  customPrices: { packId?: string; customPrice?: number | string | null }[] | null | undefined,
): CategoryPrice[] {
  const custom = new Map<string, number>();
  for (const c of customPrices ?? []) {
    const v = Number(c?.customPrice);
    if (c?.packId && Number.isFinite(v) && v >= 0) custom.set(c.packId, v);
  }
  return categories.map((c) => {
    const pack = packs.find((p) => p.id === c.default_pack_id) ?? packs.find((p) => p.zone_id === c.zone_id) ?? null;
    const price = pack ? (custom.get(pack.id) ?? (pack.base_price != null ? Number(pack.base_price) : null)) : null;
    return { zone_id: c.zone_id, name: c.name, color: c.color, price };
  });
}

// ── Gestes permis selon l'étape ──────────────────────────────────────────────────────────────────────────────────────

export interface ResaActions {
  place: boolean;
  move: boolean;
  unplace: boolean;
  arrived: boolean;
  noShow: boolean;
  cancel: boolean;
  answerRequest: boolean;
}

/** Miroir des refus serveur : placer / déplacer tant que la réservation vit et n'est pas installée ; arrivé et absent
 *  seulement pour un client attendu (vip_mark_arrived / vip_mark_no_show) ; retirer de la table seulement avant
 *  l'installation ; annuler tant que la vente tient. */
export function resaActions(r: Pick<VipReservation, 'status' | 'vip_status' | 'assigned_table_id' | 'checked_in_at'
  | 'entry_scanned' | 'placement_status' | 'requested_table_id'>): ResaActions {
  const stage = reservationStage(r);
  const live = stage === 'to_place' || stage === 'placed' || stage === 'arrived';
  const waiting = r.vip_status === 'waiting';
  return {
    place: live && !r.assigned_table_id,
    move: (live || stage === 'seated') && !!r.assigned_table_id,
    unplace: live && waiting && !!r.assigned_table_id,
    arrived: waiting && (stage === 'to_place' || stage === 'placed'),
    noShow: waiting && (stage === 'to_place' || stage === 'placed'),
    cancel: stage !== 'cancelled' && stage !== 'done' && stage !== 'no_show',
    answerRequest: live && isPlacementRequest(r),
  };
}
