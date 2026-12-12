/**
 * Recherche dans la carte de l'étape « Qu'est-ce qu'ils prennent ? » : toute la carte (toutes familles), sur le nom et la
 * marque, accents et casse ignorés ; chaque mot tapé doit se retrouver (« moet rose » trouve « Moët & Chandon Brut Rosé »).
 * L'ordre de la carte est gardé. Pur, testé.
 */
export function foldText(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'&]/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function searchMenu<T extends { name: string; brand?: string | null }>(items: T[], query: string): T[] {
  const words = foldText(query).split(' ').filter(Boolean);
  if (!words.length) return items;
  return items.filter((m) => {
    const hay = `${foldText(m.name)} ${foldText(m.brand)}`;
    return words.every((w) => hay.includes(w));
  });
}
