/**
 * Numéros de tables (purs, testés) : « 12 », « U1 », « B3 ». Une série se numérote d'un coup, à la suite des numéros
 * déjà pris, sans jamais en réutiliser un.
 */

export interface SplitNumber { prefix: string; n: number | null }

/** « U12 » → {prefix: 'U', n: 12} ; « 7 » → {'' , 7} ; « Bar » → {'Bar', null}. */
export function splitNumber(value: string): SplitNumber {
  const v = (value ?? '').trim();
  const m = v.match(/^(.*?)(\d+)$/);
  if (!m) return { prefix: v, n: null };
  return { prefix: m[1], n: Number(m[2]) };
}

/** Clé de comparaison d'un numéro (casse et espaces ignorés) : « u1 » et « U1 » sont le même numéro. */
export function numberKey(value: string): string {
  return (value ?? '').trim().replace(/\s+/g, '').toUpperCase();
}

/**
 * `count` numéros libres et CONSÉCUTIFS, avec ce préfixe : le premier bloc libre à partir de 1 qui tient en entier.
 * Exemple : pris 1..10 et 12 → une série de 3 = 13, 14, 15 (11 seul ne suffit pas) ; une table seule = 11.
 */
export function nextNumbers(existing: Iterable<string>, count: number, prefix = ''): string[] {
  const taken = new Set([...existing].map(numberKey));
  const p = prefix.trim();
  const n = Math.max(1, Math.floor(count));
  for (let start = 1; start < 100_000; start++) {
    let ok = true;
    for (let k = 0; k < n; k++) {
      if (taken.has(numberKey(`${p}${start + k}`))) { ok = false; start += k; break; }
    }
    if (ok) return Array.from({ length: n }, (_, k) => `${p}${start + k}`);
  }
  return Array.from({ length: n }, (_, k) => `${p}${k + 1}`);
}

/** Numéros d'une suite : « à partir de 20 » → 20, 21, 22… ; « U » à partir de 1 → U1, U2… */
export function sequenceNumbers(count: number, start: number, prefix = ''): string[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, k) => `${prefix.trim()}${Math.max(0, Math.floor(start)) + k}`);
}

/** Numéros en double (clés) dans une liste. */
export function duplicateNumbers(values: string[]): Set<string> {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const v of values) {
    const k = numberKey(v);
    if (!k) continue;
    if (seen.has(k)) dup.add(k); else seen.add(k);
  }
  return dup;
}

/** Ordre naturel des numéros (2 avant 10, U1 avant U2, sans préfixe d'abord). */
export function compareNumbers(a: string, b: string): number {
  const x = splitNumber(a);
  const y = splitNumber(b);
  if (x.prefix !== y.prefix) return x.prefix.localeCompare(y.prefix);
  if (x.n !== null && y.n !== null) return x.n - y.n;
  return a.localeCompare(b);
}

/**
 * Lettre que portent déjà toutes les tables numérotées d'une catégorie (« M » pour M1…M4),
 * ou '' quand elles n'en ont pas ou n'ont pas toutes la même : une série posée dans la
 * catégorie continue alors en M5, M6… au lieu de repartir à 1.
 */
export function sharedPrefix(numbers: Iterable<string>): string {
  let found: string | null = null;
  for (const v of numbers) {
    const { prefix, n } = splitNumber(v);
    if (n == null) continue;
    const p = prefix.trim().toUpperCase();
    if (found === null) found = p;
    else if (found !== p) return '';
  }
  return found ?? '';
}
