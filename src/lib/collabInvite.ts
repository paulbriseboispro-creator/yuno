/**
 * « Avec qui fais-tu cette soirée ? » — la règle unique des invitations sur une
 * soirée (plan `docs/designs/COLLAB_OPEN_INVITE_PLAN.md`).
 *
 * Un seul verbe : INVITER. N'importe quel club ou organisation, sur Yuno ou
 * par email, sans partenariat préalable : l'acceptation vaut accord. Chaque
 * invité a UN rôle :
 *
 *  • `principal` — le LIEU (un club, quand une organisation mène) ou
 *    l'ORGANISATEUR (une organisation, quand un club mène). Un seul par
 *    soirée, soirée publique seulement. À l'acceptation il devient la partie
 *    principale (`partner_venue_id` / `partner_organizer_id`) avec le mode et
 *    l'accord d'argent choisis ici (`_collab_promote_principal`, SQL).
 *  • `editor` — « Co-gestion » : gère aussi la vente et l'habillage.
 *  • `viewer` — « Partenaire » (défaut) : suit la soirée, ses ventes, ses liens.
 *  • `guest` — invité PAR EMAIL (club ou organisation sans compte pro) : reçoit
 *    l'espace invité de la soirée (`event_guest_passes`, invitation /h/<jeton>
 *    rattachée à un compte Yuno simple, puis /invite/<id>) — ventes,
 *    sa part de guest list, ses liens, la porte, sa part de l'argent — jamais
 *    un espace pro ni un droit de gestion. Rôle « Invité », page « Espace invité » (`guestSpace.*`).
 *    Un club ne le prend que sur une soirée d'organisation sans club Yuno pour
 *    lieu (`hostOpen`).
 *
 * Pur et testé (`__tests__/collabInvite.test.ts`) : le composant ne fait que
 * dessiner ce que ces fonctions décident.
 */
import type { PrincipalTerms } from '@/lib/coorg';
import type { ExternalCollector } from '@/lib/splitRules';
import type { GuestPartnerBookEntry } from '@/lib/guestSpace';

export type PartyKindLite = 'org' | 'venue';
export type InviteRole = 'principal' | 'editor' | 'viewer' | 'guest';
export type CollabModeDb = PrincipalTerms['mode'];

export type PartnerDraft =
  | { source: 'yuno'; kind: PartyKindLite; id: string; name: string; avatar_url: string | null; city: string | null; role: InviteRole }
  | {
    source: 'email'; kind: PartyKindLite; email: string; name: string; role: InviteRole;
    /** Espace invité : langue, montants montrés (défaut oui), places de guest list données,
     *  et un contrat à signer (facultatif, indépendant des montants). */
    guestLang?: 'en' | 'fr' | 'es'; guestRevenue?: boolean; guestPlaces?: number;
    guestContract?: { tickets_pct: number; tables_pct: number; payment_terms_days: 7 | 15 | 30 } | null;
    /** Club invité : qui tient la porte (organisateur, club, les deux — défaut). */
    guestDoor?: 'organizer' | 'guest' | 'both';
    /** Photo préchargée (logo du club…), envoyée une fois l'accès créé. */
    guestPhoto?: File | null;
    /** Partenaire déjà invité : la photo d'un ancien accès, reprise telle quelle (carnet). */
    guestPhotoFrom?: { passId: string; url: string } | null;
    /** Vient du carnet des partenaires déjà invités (affiché « déjà invité »). */
    fromBook?: boolean;
  };

/** Un invité avant qu'on lui donne un rôle (l'Omit distribué sur l'union). */
export type PartnerDraftInput = PartnerDraft extends infer D ? (D extends PartnerDraft ? Omit<D, 'role'> : never) : never;

export const partnerDraftKey = (d: PartnerDraft | PartnerDraftInput) =>
  d.source === 'email' ? `email:${d.email.toLowerCase()}` : `${d.kind}:${d.id}`;

/** Le type de partie qui peut être « principal » quand `lead` mène la soirée. */
export const principalKindFor = (lead: 'organizer' | 'venue'): PartyKindLite =>
  lead === 'organizer' ? 'venue' : 'org';

export interface InviteContext {
  lead: 'organizer' | 'venue';
  /** Faux sur une soirée privée ou quand le lieu / l'organisateur est déjà là. */
  principalOpen: boolean;
  /**
   * Vrai quand une organisation mène et qu'aucun club Yuno n'est le lieu :
   * un club invité par email peut alors recevoir l'ESPACE INVITÉ de la soirée
   * (compte Yuno simple, sans espace pro), au lieu de devenir le lieu.
   */
  hostOpen?: boolean;
}

/**
 * Les rôles qu'un invité peut prendre. Un club invité par email n'a pas encore
 * de club sur Yuno : il ne peut arriver que comme LIEU (son club se crée à
 * l'acceptation) — jamais en simple partenaire, où il n'aurait rien pour accepter.
 */
export function allowedRoles(d: Pick<PartnerDraft, 'source' | 'kind'>, ctx: InviteContext, others: PartnerDraft[] = []): InviteRole[] {
  const principalTaken = others.some((o) => o.role === 'principal');
  const canBePrincipal = ctx.principalOpen && !principalTaken && d.kind === principalKindFor(ctx.lead);
  if (d.source === 'email' && d.kind === 'venue') {
    const guest = ctx.lead === 'organizer' && !!ctx.hostOpen ? (['guest'] as InviteRole[]) : [];
    return canBePrincipal ? ['principal', ...guest] : guest;
  }
  // Une organisation par email : son espace invité (compte simple, sans espace pro) d'abord.
  if (d.source === 'email') return canBePrincipal ? ['guest', 'principal', 'editor', 'viewer'] : ['guest', 'editor', 'viewer'];
  return canBePrincipal ? ['principal', 'editor', 'viewer'] : ['editor', 'viewer'];
}

/**
 * Le rôle proposé à l'ajout : toujours « Partenaire » (lecture) quand il est permis.
 * Donner la main sur la soirée (lieu / organisateur, co-gestion) se choisit, ne se subit pas.
 */
export function defaultRole(d: Pick<PartnerDraft, 'source' | 'kind'>, ctx: InviteContext, others: PartnerDraft[]): InviteRole | null {
  const roles = allowedRoles(d, ctx, others);
  if (roles.length === 0) return null;
  // Par email : l'espace invité d'abord (aucun compte à créer) ; devenir le
  // lieu, l'organisateur ou co-gérer se choisit.
  if (roles.includes('guest')) return 'guest';
  if (roles.includes('viewer')) return 'viewer';
  return roles[0];
}

/**
 * Un partenaire du carnet (déjà invité par email sur une soirée d'avant) devenu
 * invité de CETTE soirée : mêmes nom, type, adresse, langue, porte et photo
 * qu'avant, rôle « Invité » (espace invité neuf, adresse neuve, accès neuf).
 * Rend null quand cette soirée ne peut pas accueillir un invité de ce type
 * (un club hors Yuno ne prend l'espace invité que sur une soirée d'organisation
 * sans club pour lieu) : il n'est alors pas proposé.
 */
export function draftFromBook(
  b: Pick<GuestPartnerBookEntry, 'guest_kind' | 'guest_name' | 'email' | 'language' | 'door_mode' | 'photo_url' | 'photo_pass_id'>,
  ctx: InviteContext,
  others: PartnerDraft[] = [],
): PartnerDraft | null {
  const base = { source: 'email' as const, kind: b.guest_kind, email: b.email, name: b.guest_name };
  if (!allowedRoles(base, ctx, others).includes('guest')) return null;
  return {
    ...base, role: 'guest', fromBook: true,
    guestLang: b.language, guestRevenue: true, guestPlaces: 0,
    guestDoor: b.guest_kind === 'venue' ? (b.door_mode ?? 'both') : undefined,
    guestPhotoFrom: b.photo_url && b.photo_pass_id ? { passId: b.photo_pass_id, url: b.photo_url } : null,
  };
}

/**
 * Les partenaires du carnet à proposer : pas ceux déjà choisis ou déjà sur la
 * soirée, seulement ceux que cette soirée peut accueillir, filtrés par ce que
 * le pro tape (nom ou adresse). Sans saisie : les plus récents d'abord (le
 * serveur les rend dans cet ordre).
 */
export function visibleBook(
  book: GuestPartnerBookEntry[], query: string, takenKeys: Set<string>, ctx: InviteContext, drafts: PartnerDraft[], limit = 6,
): GuestPartnerBookEntry[] {
  const q = query.trim().toLowerCase();
  return book
    .filter((b) => !takenKeys.has(`email:${b.email.toLowerCase()}`))
    .filter((b) => !q || b.guest_name.toLowerCase().includes(q) || b.email.toLowerCase().includes(q))
    .filter((b) => draftFromBook(b, ctx, drafts) !== null)
    .slice(0, limit);
}

export interface YunoSplit {
  /** Part de l'ORGANISATION sur les billets et les tables, en %. Le bar reste au club. */
  ticketsOrgPct: number;
  tablesOrgPct: number;
}

export const DEFAULT_YUNO_SPLIT: YunoSplit = { ticketsOrgPct: 50, tablesOrgPct: 0 };

const clampPct = (n: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n : 0)));

/**
 * Règles d'un contrat Yuno proposé à l'invitation. Toujours réglé par
 * VIREMENT (Stripe n'autorise que les charges directes) : c'est le lead qui
 * encaisse, puis reverse sa part au partenaire après la soirée.
 */
export function yunoContractRules(split: YunoSplit, lead: 'organizer' | 'venue') {
  const t = clampPct(split.ticketsOrgPct);
  const tb = clampPct(split.tablesOrgPct);
  return {
    tickets: { organizer_pct: t, venue_pct: 100 - t },
    tables: { organizer_pct: tb, venue_pct: 100 - tb },
    drinks: { organizer_pct: 0, venue_pct: 100 },
    settlement: { mode: 'transfer', collector: lead, payment_terms_days: 15 },
  };
}

/** Les termes qui partent avec une invitation principale. */
export function principalTerms(p: {
  mode: CollabModeDb;
  agreement: 'external' | 'yuno';
  collectors: { tickets: ExternalCollector; tables: ExternalCollector };
  split: YunoSplit;
  lead: 'organizer' | 'venue';
}): PrincipalTerms {
  return p.agreement === 'external'
    ? { mode: p.mode, agreement: 'external', tickets: p.collectors.tickets, tables: p.collectors.tables }
    : { mode: p.mode, agreement: 'yuno', rules: yunoContractRules(p.split, p.lead) };
}

/**
 * Les conditions d'une invitation par EMAIL d'un club comme lieu
 * (`invite-club-collab`) : le même accord, sous la forme `default_split_rules`
 * que lit l'acceptation (`event_mode` voyage avec, puis est retiré).
 */
export function clubEmailInviteRules(terms: PrincipalTerms): Record<string, unknown> {
  if (terms.agreement === 'external') {
    const resp = terms.responsibilities ? { responsibilities: terms.responsibilities } : {};
    const tk = terms.tickets ?? 'organizer';
    const tb = terms.tables ?? (terms.mode === 'org_hosted' ? 'organizer' : 'venue');
    return {
      agreement: 'external',
      event_mode: terms.mode,
      tickets: { organizer_pct: tk === 'organizer' ? 100 : 0, venue_pct: tk === 'organizer' ? 0 : 100 },
      tables: { organizer_pct: tb === 'organizer' ? 100 : 0, venue_pct: tb === 'organizer' ? 0 : 100 },
      drinks: { organizer_pct: 0, venue_pct: 100 },
      ...resp,
    };
  }
  return { ...(terms.rules ?? {}), event_mode: terms.mode };
}

// ─── Parcours v3 : trois questions, aucun contrat ────────────────────────────
// Avec qui (sur Yuno, ou par email : compte complet / espace invité), ce que le
// partenaire gère (deux ensembles), qui reçoit l'argent (le créateur par défaut).
// Décisions de Paul du 30/11 : docs/audit/2026-11-29-collab-club-orga/invitation-v3-AVANCEMENT.md.

/** Ce que le partenaire gère : les deux domaines de `collab_responsibilities`. */
export interface CollabHandles { operations: boolean; design: boolean }

/** Qui reçoit l'argent des billets ET des tables. */
export type MoneyTo = 'creator' | 'partner';

const partnerSideOf = (lead: 'organizer' | 'venue'): 'organizer' | 'venue' => (lead === 'organizer' ? 'venue' : 'organizer');

/** Par défaut : le club a les Opérations, l'organisateur l'autre ensemble. */
export const defaultHandles = (lead: 'organizer' | 'venue'): CollabHandles =>
  lead === 'organizer' ? { operations: true, design: false } : { operations: false, design: true };

/**
 * Les domaines écrits en base. Coché = `both` (le créateur garde la main sur
 * tout : un club créateur est lui aussi limité par le domaine côté serveur,
 * `can_manage_event_tables`) ; décoché = le côté du créateur seul.
 */
export function simpleResponsibilities(lead: 'organizer' | 'venue', h: CollabHandles) {
  const own = lead;
  return {
    design: h.design ? 'both' as const : own,
    operations: h.operations ? 'both' as const : own,
  };
}

/**
 * Les termes d'une invitation v3 : accord « réglé entre vous », billets ET
 * tables encaissés par la même partie (le créateur, ou le partenaire), mode
 * Co-soirée, et la répartition choisie. Aucun pourcentage, aucun contrat.
 */
export function simplePrincipalTerms(p: { lead: 'organizer' | 'venue'; moneyTo: MoneyTo; handles: CollabHandles }): PrincipalTerms {
  const collector = p.moneyTo === 'creator' ? p.lead : partnerSideOf(p.lead);
  return {
    mode: 'co_event', agreement: 'external', tickets: collector, tables: collector,
    responsibilities: simpleResponsibilities(p.lead, p.handles),
  };
}

/**
 * Par email, ce que la soirée peut offrir : compte complet (le partenaire
 * devient le lieu / l'organisateur) et / ou espace invité. Vide sur une soirée
 * privée sans espace invité possible.
 */
export function emailInviteKinds(lead: 'organizer' | 'venue', ctx: InviteContext): { full: boolean; guest: boolean } {
  const roles = allowedRoles({ source: 'email', kind: principalKindFor(lead) }, ctx, []);
  return { full: roles.includes('principal'), guest: roles.includes('guest') };
}

/**
 * Un espace invité n'a pas de compte bancaire sur Yuno : il n'encaisse jamais,
 * et ne gère ni billets ni tables. Les deux questions disparaissent.
 */
export const partnerAsksMoney = (d: Pick<PartnerDraft, 'role'> | null) => !!d && d.role === 'principal';
