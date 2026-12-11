/**
 * Règles pures de « Tables et tarifs » et de « Carte des bouteilles » (session vip-tarifs-carte). Aucune lecture, aucun
 * écran : ce que le client verra et paiera, la validation d'une catégorie, le prix d'une soirée.
 * Les montants du client reprennent `calculatePricing` de `src/pages/TableCheckout.tsx` (frais de gestion 4 % de
 * l'acompte, 0,99 € au moins, 25 € au plus) ; le serveur (`create-table-checkout`) reste le juge.
 */
import type { VipCategory } from './types';

export type VipPayment = 'deposit' | 'full' | 'on_site';

export const MANAGEMENT_FEE_RATE = 0.04;
export const MANAGEMENT_FEE_MIN = 0.99;
export const MANAGEMENT_FEE_MAX = 25;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Mode de règlement d'une catégorie, lu comme le pro le voit. */
export function paymentOf(c: Pick<VipCategory, 'payment_mode' | 'deposit' | 'deposit_type' | 'price'>): VipPayment {
  if (c.payment_mode === 'on_site') return 'on_site';
  const dep = depositAmount(c);
  return dep > 0 && dep < (c.price ?? 0) ? 'deposit' : 'full';
}

/** Acompte en euros d'une catégorie (une formule en pourcentage est convertie ; 0 = tout en ligne). */
export function depositAmount(c: Pick<VipCategory, 'deposit' | 'deposit_type' | 'price'>): number {
  const dep = Number(c.deposit ?? 0);
  if (!(dep > 0)) return 0;
  return c.deposit_type === 'percentage' ? r2((Number(c.price ?? 0) * dep) / 100) : dep;
}

export interface ClientPays {
  /** Payé en ligne à la réservation, frais de service compris. */
  toPayNow: number;
  deposit: number;
  fee: number;
  /** Reste à régler au club. */
  restAtClub: number;
  total: number;
  online: boolean;
}

/** Ce que le client paie en réservant, pour un prix et un mode de règlement. */
export function clientPays(price: number, payment: VipPayment, deposit: number): ClientPays {
  const total = r2(Math.max(0, price));
  if (payment === 'on_site') return { toPayNow: 0, deposit: 0, fee: 0, restAtClub: total, total, online: false };
  const dep = payment === 'full' || !(deposit > 0) ? total : Math.min(r2(deposit), total);
  const base = dep > 0 ? dep * MANAGEMENT_FEE_RATE : (total / 2) * MANAGEMENT_FEE_RATE;
  const fee = r2(Math.min(MANAGEMENT_FEE_MAX, Math.max(MANAGEMENT_FEE_MIN, base)));
  return { toPayNow: r2(dep + fee), deposit: dep, fee, restAtClub: r2(total - dep), total, online: true };
}

export interface CategoryDraft {
  name: string;
  color: string;
  capacity: number | null;
  price: number | null;
  payment: VipPayment;
  deposit: number | null;
}

export type CategoryField = 'name' | 'color' | 'capacity' | 'price' | 'deposit';

/** Champs refusés (mêmes bornes que `vip_save_category`). Vide = enregistrable. Pur, testé. */
export function categoryErrors(d: CategoryDraft): CategoryField[] {
  const out: CategoryField[] = [];
  const name = d.name.trim();
  if (name.length < 1 || name.length > 40) out.push('name');
  if (!/^#[0-9A-Fa-f]{6}$/.test(d.color)) out.push('color');
  if (d.capacity == null || !Number.isInteger(d.capacity) || d.capacity < 1 || d.capacity > 100) out.push('capacity');
  if (d.price == null || !(d.price >= 0) || d.price > 1_000_000) out.push('price');
  if (d.payment === 'deposit' && (d.deposit == null || !(d.deposit > 0) || (d.price != null && d.deposit > d.price))) out.push('deposit');
  return out;
}

export function draftOf(c: VipCategory): CategoryDraft {
  const payment = paymentOf(c);
  return {
    name: c.name, color: c.color, capacity: c.capacity, price: c.price, payment,
    deposit: payment === 'deposit' ? depositAmount(c) : null,
  };
}

/** Ce que l'enregistrement change pour les réservations existantes — pour la double validation. */
export function categoryChangeKind(before: CategoryDraft | null, after: CategoryDraft): 'create' | 'price_down' | 'terms' | 'cosmetic' {
  if (!before) return 'create';
  const priceDown = before.price != null && after.price != null && after.price < before.price;
  if (priceDown) return 'price_down';
  const terms = before.price !== after.price || before.capacity !== after.capacity
    || before.payment !== after.payment || (before.deposit ?? 0) !== (after.deposit ?? 0);
  return terms ? 'terms' : 'cosmetic';
}

export interface EventPriceRow { packId: string; customPrice: number; percent?: number | null }

/** Tarif d'une soirée, tel que le pro le voit : habituel, un pourcentage commun, ou des prix par catégorie. */
export type EventRatesView =
  | { kind: 'standard' }
  | { kind: 'percent'; percent: number }
  | { kind: 'custom'; count: number };

export function eventRatesView(custom: EventPriceRow[] | null | undefined, cats: Pick<VipCategory, 'default_pack_id' | 'price'>[]): EventRatesView {
  const rows = (custom ?? []).filter((r) => r && r.packId && Number.isFinite(Number(r.customPrice)));
  if (!rows.length) return { kind: 'standard' };
  const withPct = rows.filter((r) => typeof r.percent === 'number');
  if (withPct.length === rows.length && new Set(withPct.map((r) => r.percent)).size === 1) {
    return { kind: 'percent', percent: withPct[0].percent as number };
  }
  // Un prix identique au prix habituel n'est pas un tarif de soirée.
  const differing = rows.filter((r) => {
    const cat = cats.find((c) => c.default_pack_id === r.packId);
    return !cat || Number(cat.price) !== Number(r.customPrice);
  });
  return differing.length ? { kind: 'custom', count: differing.length } : { kind: 'standard' };
}

/** Prix d'une catégorie pour une soirée : prix propre à la soirée, sinon le prix habituel. */
export function priceForEvent(cat: Pick<VipCategory, 'default_pack_id' | 'price'>, custom: EventPriceRow[] | null | undefined): number {
  const row = (custom ?? []).find((r) => r.packId === cat.default_pack_id);
  return row && Number.isFinite(Number(row.customPrice)) ? Number(row.customPrice) : Number(cat.price ?? 0);
}

/** Prix après un pourcentage (même arrondi que `vip_set_event_rates`). */
export function priceWithPercent(price: number, percent: number): number {
  return r2(price * (1 + percent / 100));
}

/** Pourcentage accepté par `vip_set_event_rates` (-90 à +500). */
export function percentValid(p: number | null): p is number {
  return p != null && Number.isFinite(p) && p >= -90 && p <= 500;
}

// ── Carte des bouteilles ──────────────────────────────────────────────────────────────────────────────────────────────

export interface MenuLike { id: string; category: string; position: number | null; name: string }

/** Familles dans l'ordre de la carte client (VipMenuPreview) ; les familles inconnues derrière, par nom. */
export const MENU_FAMILY_ORDER = ['champagne', 'cognac', 'whisky', 'vodka', 'gin', 'rum', 'tequila', 'wine', 'soft', 'mixer', 'extra', 'other'];

export function familyRank(cat: string): number {
  const i = MENU_FAMILY_ORDER.indexOf(cat);
  return i === -1 ? MENU_FAMILY_ORDER.length : i;
}

export function groupByFamily<T extends MenuLike>(items: T[]): { family: string; items: T[] }[] {
  const map = new Map<string, T[]>();
  for (const it of items) map.set(it.category, [...(map.get(it.category) ?? []), it]);
  return [...map.entries()]
    .sort((a, b) => familyRank(a[0]) - familyRank(b[0]) || a[0].localeCompare(b[0]))
    .map(([family, list]) => ({
      family,
      items: [...list].sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.name.localeCompare(b.name)),
    }));
}

/** Échange la position de deux bouteilles voisines d'une famille : renvoie les lignes à réécrire (id → position). */
export function moveInFamily<T extends MenuLike>(familyItems: T[], id: string, dir: -1 | 1): { id: string; position: number }[] {
  const sorted = [...familyItems].sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.name.localeCompare(b.name));
  const i = sorted.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sorted.length) return [];
  const next = [...sorted];
  [next[i], next[j]] = [next[j], next[i]];
  return next.map((x, k) => ({ id: x.id, position: k }));
}

export interface BottleDraft { name: string; category: string; price: number | null; volume_cl: number | null }

export type BottleField = 'name' | 'price';

/** Une bouteille : un nom, un prix > 0 (un diluant peut être gratuit). */
export function bottleErrors(d: BottleDraft): BottleField[] {
  const out: BottleField[] = [];
  if (d.name.trim().length < 1 || d.name.trim().length > 80) out.push('name');
  const free = d.category === 'mixer';
  if (d.price == null || !(d.price >= 0) || d.price > 100000 || (!free && d.price <= 0)) out.push('price');
  return out;
}
