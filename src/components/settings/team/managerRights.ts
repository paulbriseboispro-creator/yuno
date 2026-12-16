/**
 * Droits d'un manager de club : EXACTEMENT les colonnes de `manager_permissions`.
 * Aucune colonne n'est ajoutée, renommée ni retirée ; on les range en quatre
 * groupes et on propose trois préréglages qui ne font que cocher des cases.
 *
 * Certains droits ne s'affichent pas dans l'éditeur ; ils gardent la valeur lue
 * en base (un préréglage ne les touche jamais, l'enregistrement les renvoie tels quels) :
 * - pilier boissons en pause : carte, upsells (src/lib/drinksPillar.ts) ;
 * - marketing en pause (src/lib/ticketsMarketing.ts) : e-mails et campagnes,
 *   fidélité, promoteurs, DJ (leurs pages renvoient à l'accueil) ;
 * - retirés : prévision Hype (page supprimée le 24/10), organisateurs (les
 *   pages Organisations de la Console Manager n'existent plus, aucune fonction
 *   serveur ne lit ce droit).
 */
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { TICKETS_MARKETING_LIVE } from '@/lib/ticketsMarketing';

export const MANAGER_RIGHT_KEYS = [
  'can_manage_events', 'can_manage_menu', 'can_manage_staff',
  'can_manage_promoters', 'can_manage_djs', 'can_manage_tables',
  'can_manage_tickets', 'can_view_analytics', 'can_view_orders',
  'can_view_finance', 'can_manage_loyalty', 'can_manage_upsell',
  'can_manage_guest_list', 'can_view_customers', 'can_manage_invoices',
  'can_manage_venue', 'can_manage_refunds', 'can_manage_crm',
  'can_view_hype', 'can_manage_scarcity', 'can_manage_organizations',
  'can_view_live', 'can_manage_vip_service',
] as const;

export type ManagerRightKey = (typeof MANAGER_RIGHT_KEYS)[number];
export type ManagerRights = Record<ManagerRightKey, boolean>;

/** Ce qui est en ligne : décide des droits proposés. */
export interface RightsLive { drinks: boolean; marketing: boolean }
export const CURRENT_RIGHTS_LIVE: RightsLive = { drinks: DRINKS_PILLAR_LIVE, marketing: TICKETS_MARKETING_LIVE };

export const DRINKS_RIGHT_KEYS: readonly ManagerRightKey[] = ['can_manage_menu', 'can_manage_upsell'];
export const MARKETING_RIGHT_KEYS: readonly ManagerRightKey[] = ['can_manage_crm', 'can_manage_loyalty', 'can_manage_promoters', 'can_manage_djs'];
export const RETIRED_RIGHT_KEYS: readonly ManagerRightKey[] = ['can_view_hype', 'can_manage_organizations'];

export type RightGroupId = 'nights' | 'sales' | 'clients' | 'teamVenue';

/** Les quatre groupes de la maquette, dans l'ordre d'affichage (toutes les colonnes, visibles ou non). */
export const RIGHT_GROUPS: { id: RightGroupId; keys: ManagerRightKey[] }[] = [
  { id: 'nights', keys: ['can_manage_events', 'can_manage_tickets', 'can_manage_guest_list', 'can_manage_tables', 'can_manage_vip_service', 'can_view_live', 'can_manage_scarcity'] },
  { id: 'sales', keys: ['can_view_orders', 'can_manage_refunds', 'can_manage_invoices', 'can_view_finance', 'can_manage_menu', 'can_manage_upsell'] },
  { id: 'clients', keys: ['can_view_customers', 'can_manage_crm', 'can_view_analytics', 'can_view_hype', 'can_manage_loyalty'] },
  { id: 'teamVenue', keys: ['can_manage_staff', 'can_manage_promoters', 'can_manage_djs', 'can_manage_organizations', 'can_manage_venue'] },
];

/** Les droits d'argent : ce que « Tout sauf l'argent » laisse décoché. */
export const MONEY_RIGHT_KEYS: readonly ManagerRightKey[] = ['can_view_finance', 'can_manage_refunds', 'can_manage_invoices'];

export type RightsPreset = 'nights' | 'allButMoney' | 'all';
export const RIGHTS_PRESETS: RightsPreset[] = ['nights', 'allButMoney', 'all'];

export function visibleRightKeys(live: RightsLive): ManagerRightKey[] {
  return MANAGER_RIGHT_KEYS.filter((k) =>
    !RETIRED_RIGHT_KEYS.includes(k)
    && (live.drinks || !DRINKS_RIGHT_KEYS.includes(k))
    && (live.marketing || !MARKETING_RIGHT_KEYS.includes(k)));
}

export function emptyRights(): ManagerRights {
  return Object.fromEntries(MANAGER_RIGHT_KEYS.map((k) => [k, false])) as ManagerRights;
}

/** Une ligne de `manager_permissions` (ou rien) → des booléens francs. */
export function rightsFromRow(row: Partial<Record<string, unknown>> | null | undefined): ManagerRights {
  const out = emptyRights();
  if (!row) return out;
  for (const k of MANAGER_RIGHT_KEYS) out[k] = row[k] === true;
  return out;
}

/** Droits qu'un MANAGER peut donner : ceux qu'il a lui-même. `null` = sans limite (propriétaire). */
export function grantableFrom(own: ManagerRights | null): Set<ManagerRightKey> | null {
  if (!own) return null;
  return new Set(MANAGER_RIGHT_KEYS.filter((k) => own[k]));
}

/** Les droits qu'un préréglage coche parmi les droits visibles (et, pour un manager, ceux qu'il peut donner). */
export function presetKeys(preset: RightsPreset, live: RightsLive, grantable: Set<ManagerRightKey> | null = null): ManagerRightKey[] {
  const visible = visibleRightKeys(live).filter((k) => !grantable || grantable.has(k));
  if (preset === 'all') return visible;
  if (preset === 'allButMoney') return visible.filter((k) => !MONEY_RIGHT_KEYS.includes(k));
  const nights = RIGHT_GROUPS.find((g) => g.id === 'nights')!.keys;
  return visible.filter((k) => nights.includes(k));
}

/**
 * Applique un préréglage. Seuls bougent les droits visibles ET donnables :
 * les droits masqués gardent leur valeur, un droit qu'un manager n'a pas reste tel quel.
 */
export function applyPreset(
  current: ManagerRights, preset: RightsPreset, live: RightsLive, grantable: Set<ManagerRightKey> | null = null,
): ManagerRights {
  const on = new Set(presetKeys(preset, live, grantable));
  const next = { ...current };
  for (const k of visibleRightKeys(live)) {
    if (grantable && !grantable.has(k)) continue;
    next[k] = on.has(k);
  }
  return next;
}

/** Le préréglage qui correspond EXACTEMENT aux droits modifiables, sinon null (réglage sur mesure). */
export function matchingPreset(rights: ManagerRights, live: RightsLive, grantable: Set<ManagerRightKey> | null = null): RightsPreset | null {
  const editable = visibleRightKeys(live).filter((k) => !grantable || grantable.has(k));
  // « Tout » d'abord : pour un manager sans droit d'argent, « Tout » et « Tout sauf l'argent » cochent la même chose.
  for (const p of [...RIGHTS_PRESETS].reverse()) {
    const on = new Set(presetKeys(p, live, grantable));
    if (editable.every((k) => rights[k] === on.has(k))) return p;
  }
  return null;
}

/** Nombre de droits visibles accordés. */
export function countGranted(rights: ManagerRights, live: RightsLive): number {
  return visibleRightKeys(live).filter((k) => rights[k]).length;
}

/** Les droits visibles accordés, dans l'ordre des groupes. */
export function grantedKeys(rights: ManagerRights, live: RightsLive): ManagerRightKey[] {
  const visible = new Set(visibleRightKeys(live));
  return RIGHT_GROUPS.flatMap((g) => g.keys).filter((k) => visible.has(k) && rights[k]);
}

/** Clé i18n du libellé d'un droit (`team.right.<colonne sans préfixe>`). */
export function rightLabelKey(k: ManagerRightKey): string {
  return `team.right.${k.replace(/^can_(manage|view)_/, '')}`;
}
