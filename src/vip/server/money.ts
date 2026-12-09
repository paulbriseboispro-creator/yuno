/**
 * Montants de l'app du serveur, purs et testés. Le serveur voit le crédit de la table et ce qui est entré au compte
 * (D-S6) ; l'acompte n'est rendu par la base qu'à qui voit l'argent de la soirée.
 */
import type { VipOrderItem, VipReservation } from '../lib/types';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Minimum de la table : `minimum_spend`, sinon le prix de la formule (règle du crédit D-S7). */
export function tableMinimum(r: Pick<VipReservation, 'minimum_spend' | 'total_price'>): number {
  const m = Number(r.minimum_spend) || 0;
  return m > 0 ? m : Number(r.total_price) || 0;
}

export function linesTotal(lines: Pick<VipOrderItem, 'quantity' | 'unit_price'>[]): number {
  return round2(lines.reduce((s, l) => s + (Number(l.unit_price) || 0) * (Number(l.quantity) || 0), 0));
}

/** Jauge du compte : part du minimum déjà consommée (0 → 1), 1 dès le minimum atteint ; 0 sans minimum. */
export function gauge(r: Pick<VipReservation, 'minimum_spend' | 'total_price' | 'consumed'>): number {
  const min = tableMinimum(r);
  if (min <= 0) return 0;
  return Math.max(0, Math.min(1, (Number(r.consumed) || 0) / min));
}

/** « Après cette commande : 552 € sur 600 € de minimum. » */
export function afterOrder(r: Pick<VipReservation, 'minimum_spend' | 'total_price' | 'consumed'>, orderTotal: number) {
  const minimum = tableMinimum(r);
  const after = round2((Number(r.consumed) || 0) + (Number(orderTotal) || 0));
  return { after, minimum, reached: minimum > 0 && after >= minimum, hasMinimum: minimum > 0 };
}

/** Acompte connu : rendu par la base, ou nul par construction (règlement sur place, client sans réservation). */
export function knownDeposit(r: Pick<VipReservation, 'deposit' | 'payment_mode' | 'purchase_source'>): number | null {
  if (r.deposit !== null && r.deposit !== undefined) return Number(r.deposit) || 0;
  if (r.payment_mode === 'on_site' || r.payment_mode === 'manual' || r.purchase_source === 'manual' || r.purchase_source === 'walkin') return 0;
  return null;
}

export interface Addition {
  consumed: number;
  formula: number;
  minimum: number;
  /** Sous le minimum : la formule reste due. */
  belowMinimum: boolean;
  /** Ce que la soirée coûte avant acompte : la formule, ou ce qui a été consommé au-delà. */
  gross: number;
  /** null = l'acompte n'est pas visible pour ce compte. */
  deposit: number | null;
  /** null = inconnu (acompte non visible). */
  due: number | null;
}

/**
 * L'addition d'une table, comme la maquette : consommé, formule réservée, acompte payé en ligne, à régler sur place.
 * À régler = max(consommé, formule) − acompte, jamais négatif.
 */
export function addition(r: Pick<VipReservation, 'minimum_spend' | 'total_price' | 'consumed' | 'deposit' | 'payment_mode' | 'purchase_source'>): Addition {
  const consumed = round2(Number(r.consumed) || 0);
  const formula = round2(Number(r.total_price) || 0);
  const minimum = tableMinimum(r);
  const gross = round2(Math.max(consumed, formula));
  const deposit = knownDeposit(r);
  return {
    consumed, formula, minimum,
    belowMinimum: minimum > 0 && consumed < minimum,
    gross,
    deposit,
    due: deposit === null ? null : round2(Math.max(0, gross - deposit)),
  };
}

/**
 * Déplacement vers une catégorie plus chère (D3) : la différence de minimum. ≤ 0 = pas de changement d'argent.
 */
export function upgradeDifference(fromMinimum: number | null | undefined, toMinimum: number | null | undefined): number {
  return round2((Number(toMinimum) || 0) - (Number(fromMinimum) || 0));
}

/**
 * Choix D3 exigé par la base (`vip_set_table_placement`, migration 20270104100000) : la table est liée (plan) à une
 * AUTRE formule que celle du client, ou, sans formule liée, elle est d'une AUTRE catégorie. Surclassement offert ou
 * différence à régler sur place. Miroir de la règle SQL.
 */
export function placementNeedsChoice(r: { pack_id: string | null; zone_id: string | null }, table: { packId?: string | null; zoneId?: string | null }): boolean {
  if (table.packId) return !!r.pack_id && table.packId !== r.pack_id;
  return !!table.zoneId && !!r.zone_id && table.zoneId !== r.zone_id;
}

/** « 1 380 € », sans centimes quand ils sont nuls. */
export function euro(n: number | null | undefined, locale = 'fr-FR'): string {
  const v = Number(n) || 0;
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: v % 1 === 0 ? 0 : 2, minimumFractionDigits: v % 1 === 0 ? 0 : 2 }).format(v);
}
