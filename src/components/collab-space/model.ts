/**
 * Espace de collaboration v3 — le modèle d'UNE soirée partagée, vu par UNE partie.
 * Aucune lecture ni écriture en base ici, tout ce qui décide est pur et testé
 * (`src/lib/__tests__/collabSpace.test.ts`).
 *
 * Le modèle de Paul (30/11) : deux ensembles seulement, Opérations (billets,
 * tables, porte) et Promotion (page, affiche, line-up, liens) ; l'argent va au
 * créateur par défaut, ou à l'autre partie si on l'a choisi ; le partenaire voit
 * toutes les ventes et les revenus. Même logique dans les deux sens.
 */

import { wordsFor, type CsWords, type Tr } from './words';

const FR = wordsFor('fr');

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
  /** Le soir J : la porte et les ventes en direct. */
  night?: NightLive;
  /** Après la soirée : le bilan et le compte. */
  recap?: NightRecap;
}

export interface NightLive {
  /** Heure de la dernière lecture, « 01:12 ». */
  updatedAt: string;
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
  /** `unattributed` = les ventes sans lien suivi ni partenaire (Yuno, direct). */
  byParty: { name: string; me: boolean; unattributed?: boolean; clicks: number; tickets: number; tables: number; guestlist: number; revenue: number }[];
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
  /** Mots affichés, dans la langue passée à `buildTodo`. */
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
 * grise par chose qui attend l'autre. Les mots dans la langue de `w`.
 */
export function buildTodo(m: NightSpaceModel, w: CsWords = FR): TodoItem[] {
  const { t, pl } = w;
  const r = m.readiness;
  const P = m.partner.name;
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
    label: m.receiver === 'me'
      ? t('Relier ton compte bancaire', 'Connect your bank account', 'Conecta tu cuenta bancaria')
      : t(`${P} relie son compte bancaire`, `${P} connects their bank account`, `${P} conecta su cuenta bancaria`),
    detail: r.receiverStripeReady
      ? t('Les ventes en ligne sont ouvertes.', 'Online sales are open.', 'La venta en línea está abierta.')
      : r.tablesOnSite
        ? t('La vente en ligne ouvre ensuite. Les tables réglées sur place se vendent déjà.', 'Online sales open next. Tables paid at the venue are already on sale.', 'La venta en línea se abre después. Las mesas pagadas en el local ya se venden.')
        : t('La vente en ligne ouvre ensuite.', 'Online sales open next.', 'La venta en línea se abre después.'),
    cta: t('Relier Stripe', 'Connect Stripe', 'Conectar Stripe'), tool: 'stripe',
  });
  items.push({
    key: 'tickets', set: 'operations', owner: opsOwner, done: r.ticketsOnSale > 0,
    label: opsOwner === 'me'
      ? t('Mettre les billets en vente', 'Put tickets on sale', 'Poner las entradas a la venta')
      : t(`${P} met les billets en vente`, `${P} puts tickets on sale`, `${P} pone las entradas a la venta`),
    detail: r.ticketsOnSale > 0
      ? t(`${r.ticketsOnSale} ${pl(r.ticketsOnSale, 'billet', 'billets')} en vente`, `${r.ticketsOnSale} ${pl(r.ticketsOnSale, 'ticket', 'tickets')} on sale`, `${r.ticketsOnSale} ${pl(r.ticketsOnSale, 'entrada', 'entradas')} a la venta`)
      : t('Aucun billet en vente.', 'No tickets on sale.', 'Ninguna entrada a la venta.'),
    cta: t('Ouvrir la billetterie', 'Open ticketing', 'Abrir la venta de entradas'), tool: 'ticketing',
  });
  items.push({
    key: 'tables', set: 'operations', owner: opsOwner, done: r.tablePacks > 0 && r.tableZonesOnPlan,
    label: opsOwner === 'me'
      ? t('Préparer les tables VIP', 'Set up VIP tables', 'Preparar las mesas VIP')
      : t(`${P} prépare les tables VIP`, `${P} sets up VIP tables`, `${P} prepara las mesas VIP`),
    detail: r.tablePacks > 0
      ? t(`${r.tablePacks} ${pl(r.tablePacks, 'formule', 'formules')}${r.tableZonesOnPlan ? ', plan prêt' : ', plan à poser'}`,
        `${r.tablePacks} ${pl(r.tablePacks, 'package', 'packages')}${r.tableZonesOnPlan ? ', floor plan ready' : ', floor plan to set'}`,
        `${r.tablePacks} ${pl(r.tablePacks, 'fórmula', 'fórmulas')}${r.tableZonesOnPlan ? ', plano listo' : ', plano por colocar'}`)
      : t('Zones, formules et plan.', 'Zones, packages and floor plan.', 'Zonas, fórmulas y plano.'),
    cta: t('Préparer les tables', 'Set up tables', 'Preparar las mesas'), tool: 'tables',
  });
  items.push({
    key: 'page', set: 'promotion', owner: promoOwner, done: r.pageComplete,
    label: promoOwner === 'me'
      ? t('Compléter la page de la soirée', 'Complete the event page', 'Completar la página del evento')
      : t(`${P} complète la page`, `${P} completes the page`, `${P} completa la página`),
    detail: r.pageComplete
      ? t(`Affiche, description, line-up (${r.lineupCount})`, `Poster, description, line-up (${r.lineupCount})`, `Cartel, descripción, line-up (${r.lineupCount})`)
      : t('Affiche, description, line-up.', 'Poster, description, line-up.', 'Cartel, descripción, line-up.'),
    cta: t('Modifier la page', 'Edit the page', 'Editar la página'), tool: 'page',
  });
  if (r.links !== null) items.push({
    key: 'links', set: 'promotion', owner: promoOwner, done: r.links > 0,
    label: promoOwner === 'me'
      ? t('Partager la soirée', 'Share the event', 'Compartir el evento')
      : t(`${P} partage la soirée`, `${P} shares the event`, `${P} comparte el evento`),
    detail: (r.links ?? 0) > 0
      ? t(`${r.links} ${pl(r.links, 'lien de partage suivi', 'liens de partage suivis')}`, `${r.links} tracked ${pl(r.links, 'share link', 'share links')}`, `${r.links} ${pl(r.links, 'enlace de seguimiento', 'enlaces de seguimiento')}`)
      : t('Un lien suivi par réseau, pour savoir ce qui fait vendre.', 'One tracked link per network, to see what sells.', 'Un enlace de seguimiento por red, para saber qué vende.'),
    cta: t('Mes liens de partage', 'My share links', 'Mis enlaces'), tool: 'links',
  });
  if (r.doorStaff !== null) items.push({
    key: 'door', set: 'operations', owner: opsOwner, done: r.doorStaff > 0,
    label: opsOwner === 'me'
      ? t('Inviter l’équipe de la porte', 'Invite the door team', 'Invitar al equipo de la puerta')
      : t(`${P} invite l’équipe de la porte`, `${P} invites the door team`, `${P} invita al equipo de la puerta`),
    detail: (r.doorStaff ?? 0) > 0
      ? t(`${r.doorStaff} ${pl(r.doorStaff ?? 0, 'personne', 'personnes')} à la porte`, `${r.doorStaff} ${pl(r.doorStaff ?? 0, 'person', 'people')} at the door`, `${r.doorStaff} ${pl(r.doorStaff ?? 0, 'persona', 'personas')} en la puerta`)
      : t('Videurs et hôtes VIP, chacun avec son compte.', 'Bouncers and VIP hosts, each with their own account.', 'Porteros y anfitriones VIP, cada uno con su cuenta.'),
    cta: t('Inviter l’équipe', 'Invite the team', 'Invitar al equipo'), tool: 'door',
  });
  return items;
}

/** Ce que la partie qui regarde doit faire maintenant (pas fait, à elle). */
export function myOpenTodo(m: NightSpaceModel, w: CsWords = FR): TodoItem[] {
  return buildTodo(m, w).filter((i) => i.owner === 'me' && !i.done);
}

export function partnerOpenTodo(m: NightSpaceModel, w: CsWords = FR): TodoItem[] {
  return buildTodo(m, w).filter((i) => i.owner === 'partner' && !i.done);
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
export function phases(t: Tr): { key: Phase; label: string }[] {
  return [
    { key: 'prepare', label: t('Préparer', 'Prepare', 'Preparar') },
    { key: 'selling', label: t('Vendre', 'Sell', 'Vender') },
    { key: 'live', label: t('Le soir J', 'The night', 'La noche') },
    { key: 'after', label: t('Bilan', 'Wrap-up', 'Balance') },
  ];
}
