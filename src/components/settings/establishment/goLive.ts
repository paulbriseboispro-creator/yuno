// Frise « Mise en ligne » (V1 Console, R2) : quatre étapes avant de pouvoir
// vendre, chacune LUE en base, jamais cochée à la main.
//
//   1. Profil public  : logo, bannière, ville et description enregistrés
//                       (isPublicProfileComplete, fields.ts).
//   2. Première soirée: au moins une soirée de la portée (menée ou partenaire),
//                       hors soirée miroir d'une billetterie externe, non annulée.
//   3. Vente          : une soirée À VENIR (fin après maintenant) a quelque
//                       chose d'ouvert à la vente ou à l'inscription : billets
//                       (billetterie allumée + un billet non caché), OU guest
//                       list (une part active), OU tables VIP (tables allumées
//                       + une formule active, de la soirée ou du club). Les
//                       drapeaux « Complet » (src/lib/soldOut.ts) ne ferment
//                       PAS l'étape : une vente complète a bien été ouverte.
//                       (Décision de Paul du 16/12 : l'étape s'appelait
//                       « Billetterie » et ne voyait ni guest list ni tables.)
//   4. Paiements      : club = venue_payments_ready ; organisateur = compte
//                       Stripe qui encaisse (charges_enabled).
//
// La frise se montre tant que la page n'est pas en ligne OU qu'une étape
// manque ; elle disparaît quand la page est en ligne ET les quatre faites.
// Publier reste possible avant la fin (même règle qu'avant la V1).
//
// Une lecture qui ÉCHOUE ne coche ni ne décoche rien : l'étape passe à
// « impossible à vérifier » (valeur `null`), avec « Réessayer ». Jamais un
// « à faire » faux (un club qui a des soirées ne doit pas lire « Créez votre
// première soirée » parce que le réseau a coupé), ni un « fait » faux.

export type GoLiveStepKey = 'profile' | 'event' | 'sale' | 'payments';

export const GO_LIVE_STEPS: readonly GoLiveStepKey[] = ['profile', 'event', 'sale', 'payments'];

export interface GoLiveInput {
  /** Page visible du public (club : `is_hidden = false` ; orga : `is_public = true`). */
  live: boolean;
  /** Club décommissionné : rien à publier. */
  decommissioned?: boolean;
  /** Une lecture est encore en cours : ne rien afficher plutôt qu'un état faux. */
  loading: boolean;
  profileComplete: boolean;
  /** `null` = la lecture a échoué : impossible à vérifier. */
  hasEvent: boolean | null;
  /** Une soirée à venir a quelque chose d'ouvert (billets, guest list ou tables). */
  saleOpen: boolean | null;
  paymentsReady: boolean | null;
}

export type GoLiveStepStatus = 'done' | 'todo' | 'unknown';

export interface GoLiveStep { key: GoLiveStepKey; status: GoLiveStepStatus; done: boolean }

export interface GoLiveState {
  visible: boolean;
  live: boolean;
  steps: GoLiveStep[];
  /** Nombre d'étapes qui restent (à faire, lues avec certitude). */
  remaining: number;
  /** Nombre d'étapes impossibles à vérifier (lecture en échec). */
  unknown: number;
  /** Les deux étapes qui ouvrent la vente (vente + paiements) sont faites. */
  canSell: boolean;
  /** Première étape à faire (null si aucune n'est sûre de manquer). */
  next: GoLiveStepKey | null;
}

export function goLiveState(i: GoLiveInput): GoLiveState {
  const value: Record<GoLiveStepKey, boolean | null> = {
    profile: i.profileComplete,
    event: i.hasEvent,
    sale: i.saleOpen,
    payments: i.paymentsReady,
  };
  const steps = GO_LIVE_STEPS.map((key): GoLiveStep => {
    const v = value[key];
    const status: GoLiveStepStatus = v === null ? 'unknown' : v ? 'done' : 'todo';
    return { key, status, done: status === 'done' };
  });
  const remaining = steps.filter((s) => s.status === 'todo').length;
  const unknown = steps.filter((s) => s.status === 'unknown').length;
  const next = steps.find((s) => s.status === 'todo')?.key ?? null;
  // Une étape non vérifiable garde la frise affichée : on ne sait pas que tout est fait.
  const visible = !i.loading && !i.decommissioned && !(i.live && remaining === 0 && unknown === 0);
  return {
    visible, live: i.live, steps, remaining, unknown,
    canSell: value.sale === true && value.payments === true, next,
  };
}

/** Lignes d'événements lues pour la frise (portée déjà filtrée par la requête). */
export interface GoLiveEventRow {
  id: string;
  title: string | null;
  start_at: string;
  end_at: string | null;
  ticketing_enabled: boolean | null;
  tables_enabled?: boolean | null;
  venue_id?: string | null;
  cancelled_at: string | null;
  status: string | null;
}

/** Soirées qui comptent : non annulées. */
export function liveEvents(rows: GoLiveEventRow[]): GoLiveEventRow[] {
  return rows.filter((e) => !e.cancelled_at && e.status !== 'cancelled');
}

/** Soirées à venir (fin après `now`, repli début + 8 h), non annulées. */
export function upcomingEvents(rows: GoLiveEventRow[], now: number): GoLiveEventRow[] {
  return liveEvents(rows).filter((e) => {
    const end = e.end_at ? Date.parse(e.end_at) : Date.parse(e.start_at) + 8 * 3600_000;
    return Number.isFinite(end) && end > now;
  });
}

/** Soirées à venir avec la billetterie allumée. */
export function upcomingTicketedEventIds(rows: GoLiveEventRow[], now: number): string[] {
  return upcomingEvents(rows, now).filter((e) => e.ticketing_enabled === true).map((e) => e.id);
}

export type SaleKind = 'tickets' | 'guestList' | 'tables';
export const SALE_KINDS: readonly SaleKind[] = ['tickets', 'guestList', 'tables'];

/** Ce que les lectures ont trouvé d'ouvert (ids des soirées, ids des clubs pour les formules). */
export interface SaleFacts {
  /** Soirées avec au moins un billet non caché (lu sur les soirées à billetterie allumée). */
  ticketEventIds: readonly string[];
  /** Soirées avec au moins une part de guest list active. */
  guestListEventIds: readonly string[];
  /** Soirées avec une formule de table active propre à la soirée. */
  packEventIds: readonly string[];
  /** Clubs avec une formule de table active (elle sert toutes leurs dates). */
  packVenueIds: readonly string[];
}

export interface SaleSummary {
  /** Ce qui est ouvert, toutes soirées à venir confondues, dans l'ordre billets → guest list → tables. */
  open: SaleKind[];
  /** Soirée à ouvrir dans le bouton : celle qui a quelque chose d'ouvert, sinon la prochaine. */
  eventId: string | null;
}

/** Ce qui est ouvert sur UNE soirée à venir. « Complet » ne ferme rien ici. */
export function openOnEvent(e: GoLiveEventRow, f: SaleFacts): SaleKind[] {
  const out: SaleKind[] = [];
  if (e.ticketing_enabled === true && f.ticketEventIds.includes(e.id)) out.push('tickets');
  if (f.guestListEventIds.includes(e.id)) out.push('guestList');
  if (e.tables_enabled === true && (f.packEventIds.includes(e.id) || (!!e.venue_id && f.packVenueIds.includes(e.venue_id)))) out.push('tables');
  return out;
}

export function saleSummary(rows: GoLiveEventRow[], f: SaleFacts, now: number): SaleSummary {
  const upcoming = upcomingEvents(rows, now).sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  const seen = new Set<SaleKind>();
  let openEvent: string | null = null;
  for (const e of upcoming) {
    const kinds = openOnEvent(e, f);
    if (kinds.length > 0 && !openEvent) openEvent = e.id;
    kinds.forEach((k) => seen.add(k));
  }
  return {
    open: SALE_KINDS.filter((k) => seen.has(k)),
    eventId: openEvent ?? upcoming[0]?.id ?? null,
  };
}

/** Soirée à nommer dans la frise : la prochaine à venir, sinon la plus récente. */
export function featuredEvent(rows: GoLiveEventRow[], now: number): GoLiveEventRow | null {
  const list = liveEvents(rows);
  const upcoming = list
    .filter((e) => Date.parse(e.start_at) >= now)
    .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  if (upcoming[0]) return upcoming[0];
  return [...list].sort((a, b) => Date.parse(b.start_at) - Date.parse(a.start_at))[0] ?? null;
}
