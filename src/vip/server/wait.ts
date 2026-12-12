/**
 * Une attente lisible de loin : « 7 min », « 2 h 10 » au-delà d'une heure, et au-delà d'une nuit (12 h) plus de compteur :
 * une commande « à livrer depuis 3942 min » est une donnée oubliée, pas une attente à mesurer. Pur, testé.
 */
export const WAIT_LONG_MIN = 12 * 60;

export type WaitParts = { kind: 'min'; n: number } | { kind: 'h'; h: number; m: number } | { kind: 'long' };

export function waitParts(minutes: number): WaitParts {
  const n = Math.max(0, Math.floor(Number(minutes) || 0));
  if (n >= WAIT_LONG_MIN) return { kind: 'long' };
  if (n >= 60) return { kind: 'h', h: Math.floor(n / 60), m: n % 60 };
  return { kind: 'min', n };
}
