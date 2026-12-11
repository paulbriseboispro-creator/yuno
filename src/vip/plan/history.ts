/**
 * Annuler / rétablir (pur, testé). Un geste = une entrée : un glisser se prévisualise sans rien empiler (`preview`) puis
 * s'enregistre une fois (`commit`) ; des frappes successives dans un même champ (numéro, texte) ou des flèches
 * enchaînées fusionnent en une seule entrée tant qu'elles portent la même clé à moins de `MERGE_MS` d'écart.
 */

export const HISTORY_LIMIT = 100;
export const MERGE_MS = 800;

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** Clé et heure de la dernière modification (fusion). */
  lastKey: string | null;
  lastAt: number;
  /** État d'avant un geste en cours (glisser), null hors geste. */
  pending: T | null;
}

export function initHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], lastKey: null, lastAt: 0, pending: null };
}

/** Nouvelle valeur ; `mergeKey` identique à la précédente (et récente) = même entrée. */
export function push<T>(h: History<T>, next: T, mergeKey: string | null = null, now = Date.now()): History<T> {
  if (Object.is(next, h.present)) return h;
  const merge = !!mergeKey && mergeKey === h.lastKey && now - h.lastAt < MERGE_MS && h.past.length > 0;
  const past = merge ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], lastKey: mergeKey, lastAt: now, pending: null };
}

/** Pendant un geste : on montre `next` sans rien empiler. */
export function preview<T>(h: History<T>, next: T): History<T> {
  return { ...h, pending: h.pending ?? h.present, present: next };
}

/** Fin du geste : une seule entrée, sauf si rien n'a bougé. */
export function commit<T>(h: History<T>, same: (a: T, b: T) => boolean = Object.is): History<T> {
  if (!h.pending) return h;
  if (same(h.pending, h.present)) return { ...h, pending: null };
  return { past: [...h.past, h.pending].slice(-HISTORY_LIMIT), present: h.present, future: [], lastKey: null, lastAt: 0, pending: null };
}

/** Geste abandonné (Échap) : retour à l'état d'avant. */
export function cancel<T>(h: History<T>): History<T> {
  return h.pending ? { ...h, present: h.pending, pending: null } : h;
}

export function undo<T>(h: History<T>): History<T> {
  const base = h.pending ? cancel(h) : h;
  if (!base.past.length) return base;
  const prev = base.past[base.past.length - 1];
  return { past: base.past.slice(0, -1), present: prev, future: [base.present, ...base.future], lastKey: null, lastAt: 0, pending: null };
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  const [next, ...rest] = h.future;
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: rest, lastKey: null, lastAt: 0, pending: null };
}

/** Remplace tout (chargement, autre plan appliqué) : l'historique repart de zéro. */
export function reset<T>(present: T): History<T> {
  return initHistory(present);
}
