/**
 * Le nom court d'une table dans l'app du serveur. Le numéro du plan (« 12 », « U1 ») quand il est unique dans la
 * salle ; s'il revient dans plusieurs catégories (le plan démo a une « Table 1 » par catégorie), l'initiale de la
 * catégorie le précède (« G1 », « S1 ») : « la 1 » ne désigne alors aucune table. Pur, testé.
 */
import { tableNumber } from '../lib/plan';
import type { PlanTable } from '../lib/types';

export function serverTableLabels(tables: Pick<PlanTable, 'id' | 'number' | 'name' | 'zoneId'>[], categoryName: (zoneId: string | null | undefined) => string | null | undefined): Map<string, string> {
  const nums = tables.map((t) => tableNumber(t));
  const count = new Map<string, number>();
  for (const n of nums) count.set(n.toLowerCase(), (count.get(n.toLowerCase()) ?? 0) + 1);
  const out = new Map<string, string>();
  tables.forEach((t, i) => {
    const n = nums[i];
    if ((count.get(n.toLowerCase()) ?? 0) < 2) { out.set(t.id, n); return; }
    const initial = (categoryName(t.zoneId) ?? '').trim().charAt(0).toUpperCase();
    out.set(t.id, initial && !n.toUpperCase().startsWith(initial) ? `${initial}${n}` : n);
  });
  return out;
}
