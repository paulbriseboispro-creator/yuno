/**
 * Espace de collaboration v3 — le modèle d'UNE soirée partagée, vu par UNE partie.
 * PROTOTYPE D'ÉCRAN (30/11, en attente de la validation de Paul) : aucune lecture
 * ni écriture en base ici, tout ce qui décide est pur et testé
 * (`src/lib/__tests__/collabSpace.test.ts`).
 *
 * Le modèle de Paul (30/11) : deux ensembles seulement, Opérations (billets,
 * tables, porte) et Promotion (page, affiche, line-up, liens) ; l'argent va au
 * créateur par défaut, ou à l'autre partie si on l'a choisi ; le partenaire voit
 * toutes les ventes et les revenus. Même logique dans les deux sens.
 */

export type Side = 'venue' | 'organizer';
export type SetKey = 'operations' | 'promotion';
/** Qui s'occupe d'un ensemble, vu de la partie qui regarde. */
export type Holder = 'me' | 'partner' | 'both';
export type Phase = 'prepare' | 'selling' | 'live' | 'after';

export interface Party {
  side: Side;
  name: string;
  logoUrl?: string | null;
  /** Compte complet (Console) ou espace invité sans Console. */
  access: 'console' | 'guest';
}

export interface PillarSales {
  count: number;
  /** CA club (fees.ts) : total − frais Yuno, remboursements déduits. */
  revenue: number;
  today: number;
}

/** Ce que chaque outil a déjà, pour dire « prêt » ou « à faire » sans ouvrir l'outil. */
export interface Readiness {
  ticketsOnSale: number;
  ticketsTotal: number;
  tablePacks: number;
  tableZonesOnPlan: boolean;
  /** null = inconnu de cette lecture (équipe du club partenaire). */
  doorStaff: number | null;
  pageComplete: boolean;
  lineupCount: number;
  /** null = la Promotion est à l'autre partie : ses liens ne se lisent pas d'ici. */
  links: number | null;
  promoCodes: number;
  /** Le compte bancaire (Stripe) de celui qui reçoit l'argent. */
  receiverStripeReady: boolean;
  /** Formules de table « réglées sur place » : vendables sans Stripe. */
  tablesOnSite: boolean;
}

export interface NightSpaceModel {
  eventId: string;
  title: string;
  posterUrl?: string | null;
  startAt: string;
  endAt: string;
  place: string;
  isPublic: boolean;
  /** La partie qui regarde. */
  me: Party;
  partner: Party;
  /** Qui a créé la soirée : il garde la main sur tout. */
  creator: 'me' | 'partner';
  holders: Record<SetKey, Holder>;
  /** Qui reçoit l'argent des billets et des tables (une vente = un encaisseur). */
  receiver: 'me' | 'partner';
  /** Qui reçoit l'argent des tables, s'il diffère des billets. */
  tablesReceiver?: 'me' | 'partner';
  phase: Phase;
  daysToNight: number;
  sales: { tickets: PillarSales; tables: PillarSales; guestlist: { count: number; today: number }; expected: number };
  readiness: Readiness;
  /** Ce qui sort du cas courant : rangé sous « Plus d'options ». */
  advanced: { yunoContract: boolean; tiered: boolean; transfers: number; otherOrgs: string[] };
  unread: number;
  /** Partenaires faits à la main (liens partenaires) visibles par la partie qui regarde. */
  partnersCount?: number;
  /** Collaboration mise en pause (demande acceptée). */
  paused?: boolean;
  /** Le club de la soirée (formules et plan de salle sont à lui). */
  clubId?: string | null;
  /** Espace invité dont l'organisateur ne partage pas les montants. */
  hideMoney?: boolean;
  /** Les chiffres d'appel des Analyses de la soirée (mêmes pour les deux parties). */
  insight?: { visits: number; visitsToday: number; conversion: number; topSource: string; newPct: number; returning: number; freeCame: string };
  /** Le soir J : la porte et les ventes en direct. */
  night?: NightLive;
  /** Après la soirée : le bilan et le compte. */
  recap?: NightRecap;
  /** Ce que montrent les volets de lecture (prototype : données d'exemple). */
  peek?: import('./peekModel').PeekData;
}

export interface NightLive {
  updatedAgo: string;
  entered: { tickets: number; tables: number; guestlist: number };
  expected: { tickets: number; tables: number; guestlist: number };
  /** null = la base ne garde pas les refus de la porte. */
  refused: number | null;
  byHalfHour: { label: string; n: number }[];
  lastScans: { name: string; kind: string; at: string; by: string | null }[];
  vip: { arrived: number; total: number };
  salesTonight: number;
  /** Billets et tables vendus depuis le début de la soirée. */
  soldTonight?: number;
}

export interface NightRecap {
  entered: number;
  expected: number;
  peak: string;
  prev?: { title: string; entered: number; revenue: number };
  revenue: number;
  refunds: number;
  /** Estimation : 1,5 % + 0,25 € par paiement en ligne. */
  stripeFees: number;
  payoutDate?: string;
  byParty: { name: string; me: boolean; clicks: number; tickets: number; tables: number; guestlist: number; revenue: number }[];
  newClients: number;
  returning: number;
  /** null = porte non mesurée (moins de 10 entrées scannées). */
  guestlistNoShow: number | null;
}

export interface TodoItem {
  key: string;
  set: SetKey | 'money';
  owner: 'me' | 'partner';
  done: boolean;
  /** Mots affichés (français du prototype ; les 3 langues à l'implémentation). */
  label: string;
  detail?: string;
  cta?: string;
  tool?: ToolKey;
}

export type ToolKey =
  | 'ticketing' | 'guestlist' | 'tables' | 'vipservice' | 'door'
  | 'page' | 'links' | 'partners' | 'promocodes' | 'promoters' | 'stripe';

export const SET_TOOLS: Record<SetKey, ToolKey[]> = {
  operations: ['ticketing', 'guestlist', 'tables', 'vipservice', 'door'],
  promotion: ['page', 'links', 'partners', 'promocodes', 'promoters'],
};

/** Un ensemble est-il à la partie qui regarde ? Le créateur garde la main sur tout. */
export function iHandle(m: Pick<NightSpaceModel, 'holders' | 'creator'>, set: SetKey): boolean {
  return m.holders[set] !== 'partner' || m.creator === 'me';
}

/** L'ensemble est-il AUSSI à l'autre partie ? */
export function partnerHandles(m: Pick<NightSpaceModel, 'holders' | 'creator'>, set: SetKey): boolean {
  return m.holders[set] !== 'me' || m.creator === 'partner';
}

/**
 * Qui fait l'ensemble au quotidien (pour le titre de la carte) : la partie à qui
 * on l'a confié, même si le créateur garde la main.
 */
export function dailyHolder(m: Pick<NightSpaceModel, 'holders'>, set: SetKey): Holder {
  return m.holders[set];
}

/**
 * La liste « à faire » des DEUX parties, dans l'ordre où la soirée se prépare.
 * L'écran montre celles de la partie qui regarde en premier, puis une ligne
 * grise par chose qui attend l'autre.
 */
export function buildTodo(m: NightSpaceModel): TodoItem[] {
  const r = m.readiness;
  // « Les deux » : la tâche revient à qui la fait d'habitude (le club les opérations, l'organisateur la promotion).
  const ownerOf = (set: SetKey): 'me' | 'partner' => {
    const h = m.holders[set];
    if (h !== 'both') return h;
    const natural = set === 'operations' ? 'venue' : 'organizer';
    return m.me.side === natural ? 'me' : 'partner';
  };
  const opsOwner = ownerOf('operations');
  const promoOwner = ownerOf('promotion');
  const items: TodoItem[] = [];
  if (m.phase === 'after') return items;

  // L'argent d'abord : sans compte bancaire relié, rien ne se vend en ligne.
  items.push({
    key: 'stripe', set: 'money', owner: m.receiver, done: r.receiverStripeReady,
    label: m.receiver === 'me' ? 'Relier ton compte bancaire' : `${m.partner.name} relie son compte bancaire`,
    detail: r.receiverStripeReady
      ? 'Les ventes en ligne sont ouvertes.'
      : r.tablesOnSite
        ? 'La vente en ligne ouvre ensuite. Les tables réglées sur place se vendent déjà.'
        : 'La vente en ligne ouvre ensuite.',
    cta: 'Relier Stripe', tool: 'stripe',
  });
  items.push({
    key: 'tickets', set: 'operations', owner: opsOwner, done: r.ticketsOnSale > 0,
    label: opsOwner === 'me' ? 'Mettre les billets en vente' : `${m.partner.name} met les billets en vente`,
    detail: r.ticketsOnSale > 0 ? `${r.ticketsOnSale} billet${r.ticketsOnSale > 1 ? 's' : ''} en vente` : 'Aucun billet en vente.',
    cta: 'Ouvrir la billetterie', tool: 'ticketing',
  });
  items.push({
    key: 'tables', set: 'operations', owner: opsOwner, done: r.tablePacks > 0 && r.tableZonesOnPlan,
    label: opsOwner === 'me' ? 'Préparer les tables VIP' : `${m.partner.name} prépare les tables VIP`,
    detail: r.tablePacks > 0 ? `${r.tablePacks} formule${r.tablePacks > 1 ? 's' : ''}${r.tableZonesOnPlan ? ', plan prêt' : ', plan à poser'}` : 'Zones, formules et plan.',
    cta: 'Préparer les tables', tool: 'tables',
  });
  items.push({
    key: 'page', set: 'promotion', owner: promoOwner, done: r.pageComplete,
    label: promoOwner === 'me' ? 'Compléter la page de la soirée' : `${m.partner.name} complète la page`,
    detail: r.pageComplete ? `Affiche, description, line-up (${r.lineupCount})` : 'Affiche, description, line-up.',
    cta: 'Modifier la page', tool: 'page',
  });
  if (r.links !== null) items.push({
    key: 'links', set: 'promotion', owner: promoOwner, done: r.links > 0,
    label: promoOwner === 'me' ? 'Partager la soirée' : `${m.partner.name} partage la soirée`,
    detail: (r.links ?? 0) > 0 ? `${r.links} lien${(r.links ?? 0) > 1 ? 's' : ''} de partage suivis` : 'Un lien suivi par réseau, pour savoir ce qui fait vendre.',
    cta: 'Mes liens de partage', tool: 'links',
  });
  if (r.doorStaff !== null) items.push({
    key: 'door', set: 'operations', owner: opsOwner, done: r.doorStaff > 0,
    label: opsOwner === 'me' ? 'Inviter l’équipe de la porte' : `${m.partner.name} invite l’équipe de la porte`,
    detail: (r.doorStaff ?? 0) > 0 ? `${r.doorStaff} personne${(r.doorStaff ?? 0) > 1 ? 's' : ''} à la porte` : 'Videurs et hôtes VIP, chacun avec son compte.',
    cta: 'Inviter l’équipe', tool: 'door',
  });
  return items;
}

/** Ce que la partie qui regarde doit faire maintenant (pas fait, à elle). */
export function myOpenTodo(m: NightSpaceModel): TodoItem[] {
  return buildTodo(m).filter((i) => i.owner === 'me' && !i.done);
}

export function partnerOpenTodo(m: NightSpaceModel): TodoItem[] {
  return buildTodo(m).filter((i) => i.owner === 'partner' && !i.done);
}

/** La pastille du hub : à qui c'est le tour. */
export type NightTurn = 'me' | 'partner' | 'ready' | 'live' | 'done';

export function nightTurn(m: NightSpaceModel): NightTurn {
  if (m.phase === 'after') return 'done';
  if (m.phase === 'live') return 'live';
  // Une chose bloquante (vente impossible) passe avant tout le reste.
  if (myOpenTodo(m).length > 0) return 'me';
  if (partnerOpenTodo(m).length > 0) return 'partner';
  return 'ready';
}

/** Les quatre temps de la soirée, à la place de la frise à six étapes du contrat. */
export const PHASES: { key: Phase; label: string }[] = [
  { key: 'prepare', label: 'Préparer' },
  { key: 'selling', label: 'Vendre' },
  { key: 'live', label: 'Le soir J' },
  { key: 'after', label: 'Bilan' },
];
