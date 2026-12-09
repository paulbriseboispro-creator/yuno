/**
 * Règles pures des deux gestes d'argent de la fiche Réservations (D-I2, décision du 10/12) : remboursement PARTIEL
 * (chemin existant owner-refund, plafond = reste remboursable de `_shared/sale-refund.ts`) et minimum d'une réservation
 * (vip_set_reservation_minimum : NULL = règle normale, 0 = levé, > 0 = ce minimum). Testées.
 */

/** Arrondi au centime, comme owner-refund (cumul en centimes). */
export function toCents(n: number): number {
  return Math.round(n * 100);
}

/**
 * Montant d'un remboursement PARTIEL : strictement positif, au centime, et strictement sous le reste remboursable
 * (tout rembourser = annuler la réservation, geste à part). Rend la clé de l'erreur, ou null.
 */
export function partialRefundError(amount: number | null, remaining: number): string | null {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return 'amount';
  if (toCents(amount) >= toCents(remaining)) return 'tooMuch';
  return null;
}

/** Montant proposé d'office : la moitié du reste, arrondie à l'euro (jamais le reste entier). */
export function suggestedPartialRefund(remaining: number): number {
  if (remaining <= 1) return 0;
  return Math.max(1, Math.floor(remaining / 2));
}

/** Saisie « 12,50 » / « 12.5 » → 12.5 ; vide ou illisible → null. */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/\s/g, '').replace(',', '.');
  if (!s || !/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Number(s);
}

export type MinimumState = 'normal' | 'changed' | 'lifted';

/** État du minimum d'une réservation vu par qui voit l'argent (vip_tonight.minimum_override). */
export function minimumState(override: number | null | undefined): MinimumState {
  if (override === null || override === undefined) return 'normal';
  return Number(override) === 0 ? 'lifted' : 'changed';
}

/** Le geste « minimum » vaut pour une réservation vivante (même règle que la RPC). */
export function canSetMinimum(status: string, vipStatus: string | null): boolean {
  return (status === 'paid' || status === 'confirmed') && !['finished', 'no_show', 'denied'].includes(vipStatus ?? 'waiting');
}
