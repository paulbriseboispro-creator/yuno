/**
 * Montants de l'app du serveur, purs et testés. Le serveur voit le crédit de la table et ce qui est entré au compte
 * (D-S6) ; l'acompte n'est rendu par la base qu'à qui voit l'argent de la soirée.
 */
import type { VipOrder, VipOrderItem, VipReservation } from '../lib/types';

const round2 = (n: number) => Math.round(n * 100) / 100;

type Money = Pick<VipReservation, 'minimum_spend' | 'total_price' | 'consumed'> & Pick<Partial<VipReservation>, 'balance' | 'commitment'>;

/**
 * Le compte ne voit pas l'argent de la soirée (`money_visible` faux, 20270106100000) : la base rend NULL à la place de
 * l'engagement et du consommé, et `balance` à la place (reste inclus, minimum atteint, à régler sur place). On ne
 * recalcule alors rien depuis ces NULL : on lit `balance`.
 */
export function moneyHidden(r: Money): boolean {
  return r.consumed == null && r.total_price == null && r.minimum_spend == null && !!r.balance;
}

/** Total d'une commande : celui de la base, sinon recalculé depuis ses lignes (prix de la carte, visibles de tous). */
export function orderTotal(o: Pick<VipOrder, 'total_amount' | 'items'>): number {
  return o.total_amount != null ? Number(o.total_amount) || 0 : linesTotal(o.items);
}

/**
 * Minimum de la table : l'engagement rendu par la base quand elle le rend (règle unique, minimum levé = 0 ou modifié
 * compris, 20270107100000), sinon `minimum_spend`, sinon le prix de la formule (règle du crédit D-S7).
 */
export function tableMinimum(r: Pick<VipReservation, 'minimum_spend' | 'total_price'> & Pick<Partial<VipReservation>, 'commitment'>): number {
  if (r.commitment !== null && r.commitment !== undefined) return Math.max(0, Number(r.commitment) || 0);
  const m = Number(r.minimum_spend) || 0;
  return m > 0 ? m : Number(r.total_price) || 0;
}

export function linesTotal(lines: Pick<VipOrderItem, 'quantity' | 'unit_price'>[]): number {
  return round2(lines.reduce((s, l) => s + (Number(l.unit_price) || 0) * (Number(l.quantity) || 0), 0));
}

/**
 * Jauge du compte : part du minimum déjà consommée (0 → 1), 1 dès le minimum atteint ; 0 sans minimum. Sans droit
 * d'argent : 1 si le minimum est atteint, sinon null (la part n'est pas connue : pas de jauge).
 */
export function gauge(r: Money): number | null {
  if (moneyHidden(r)) return r.balance?.minimum_reached ? 1 : null;
  const min = tableMinimum(r);
  if (min <= 0) return 0;
  return Math.max(0, Math.min(1, (Number(r.consumed) || 0) / min));
}

/** « Après cette commande : 552 € sur 600 € de minimum. » */
export interface AfterOrder {
  after: number | null;
  minimum: number | null;
  reached: boolean;
  hasMinimum: boolean;
  /** Sans droit d'argent : ce qui restera inclus après la commande (jamais négatif), null sans minimum. */
  leftAfter?: number | null;
  hidden?: true;
}

export function afterOrder(r: Money, orderTotal: number): AfterOrder {
  if (moneyHidden(r)) {
    const left = r.balance?.included_left ?? null;
    if (r.balance?.minimum_reached) return { after: null, minimum: null, reached: true, hasMinimum: true, leftAfter: 0, hidden: true };
    if (left === null) return { after: null, minimum: null, reached: false, hasMinimum: false, leftAfter: null, hidden: true };
    const leftAfter = round2(Math.max(0, left - (Number(orderTotal) || 0)));
    return { after: null, minimum: null, reached: leftAfter <= 0, hasMinimum: true, leftAfter, hidden: true };
  }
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
  /** null = montant caché à ce compte (sans droit d'argent). */
  consumed: number | null;
  formula: number | null;
  minimum: number | null;
  /** Sous le minimum : la formule reste due. */
  belowMinimum: boolean;
  /** Ce que la soirée coûte avant acompte : la formule, ou ce qui a été consommé au-delà. */
  gross: number | null;
  /** Sans droit d'argent : seuls « à régler sur place » et « minimum atteint » sont connus. */
  hidden: boolean;
  /** null = l'acompte n'est pas visible pour ce compte. */
  deposit: number | null;
  /** null = inconnu (acompte non visible). */
  due: number | null;
}

/**
 * L'addition d'une table, comme la maquette : consommé, formule réservée, acompte payé en ligne, à régler sur place.
 * À régler = max(consommé, formule) − acompte, jamais négatif.
 */
export function addition(r: Money & Pick<VipReservation, 'deposit' | 'payment_mode' | 'purchase_source'>): Addition {
  if (moneyHidden(r)) {
    const b = r.balance!;
    return {
      consumed: null, formula: null, minimum: null, gross: null, deposit: null, hidden: true,
      belowMinimum: b.minimum_reached === false,
      due: round2(Number(b.bill_due) || 0),
    };
  }
  const consumed = round2(Number(r.consumed) || 0);
  const formula = round2(Number(r.total_price) || 0);
  const minimum = tableMinimum(r);
  // Avec l'engagement de la base, ce qu'on doit est max(consommé, engagement) (minimum levé : le consommé seul).
  const gross = round2(Math.max(consumed, r.commitment !== null && r.commitment !== undefined ? minimum : formula));
  const deposit = knownDeposit(r);
  return {
    consumed, formula, minimum,
    belowMinimum: minimum > 0 && consumed < minimum,
    gross,
    hidden: false,
    deposit,
    // La base sait mieux (différence D3 à régler sur place comprise) : son « à régler » prime quand elle le rend.
    due: r.balance ? round2(Number(r.balance.bill_due) || 0) : deposit === null ? null : round2(Math.max(0, gross - deposit)),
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
