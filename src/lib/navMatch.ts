/**
 * Règles pures d'allumage des barres latérales pro (rendu : src/components/nav-group.tsx). Testées.
 */

/** Ce qu'une règle d'allumage lit d'une entrée de menu. */
export type NavMatchItem = { path?: string; exact?: boolean; isDefault?: boolean };

/**
 * Est-ce que la route courante tombe DANS cette entrée ?
 *
 * Une entrée couvre sa page et tout ce qui vit dessous (`/owner/campaigns` couvre `/owner/campaigns/new`), sauf si
 * elle est marquée `exact` — le dashboard organisateur vit à `/organizer-app`, qui préfixe toute l'app.
 *
 * Une entrée qui vise un onglet (`/owner/tables?tab=packs`) exige en plus que l'URL porte ce `tab` : sans ça les
 * sous-entrées d'une même page s'allumeraient toutes en même temps.
 */
export function matchesNavPath(location: { pathname: string; search: string }, item: NavMatchItem): boolean {
	if (!item.path) return false;
	const [itemPath, itemQuery] = item.path.split("?");
	const samePath =
		location.pathname === itemPath || (!item.exact && location.pathname.startsWith(`${itemPath}/`));
	if (!samePath) return false;
	if (!itemQuery) return true;
	const current = new URLSearchParams(location.search);
	return [...new URLSearchParams(itemQuery)].every(([k, v]) => current.get(k) === v);
}

/**
 * La sous-entrée à allumer. Plusieurs peuvent matcher (`/owner/campaigns/automations` tombe DANS « Campagnes »
 * autant que dans « Automatisations ») : la plus SPÉCIFIQUE gagne. Sur la page du parent sans onglet, aucune ne
 * matche alors qu'on regarde bien sa vue par défaut : c'est elle (`isDefault`) qui s'allume.
 */
export function activeNavSubItem<T extends NavMatchItem>(
	location: { pathname: string; search: string },
	item: NavMatchItem & { subItems?: T[] },
): T | undefined {
	const subItems = item.subItems ?? [];
	return (
		subItems
			.filter((sub) => matchesNavPath(location, sub))
			.sort((a, b) => (b.path ?? "").length - (a.path ?? "").length)[0] ??
		(matchesNavPath(location, item) ? subItems.find((sub) => sub.isDefault) : undefined)
	);
}
