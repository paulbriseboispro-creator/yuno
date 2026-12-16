/**
 * Filtres de la page Équipe (club et organisateur) : une seule liste, filtrée
 * par famille de rôle et par recherche. Règles pures, testées.
 */
import { fmtPlural } from '@/lib/adminFormat';
import type { Language } from '@/i18n/data';

export type TeamRoleId =
  | 'manager' | 'bouncer' | 'cloakroom' | 'vip_host' | 'barman'
  | 'admin' | 'editor' | 'scanner';

export type TeamFilter = 'all' | 'manager' | 'door' | 'cloakroom' | 'vip' | 'team' | 'staff';

const ORG_TEAM_ROLES: readonly TeamRoleId[] = ['admin', 'editor', 'scanner'];

/** Une personne entre dans le filtre si l'un de ses rôles y entre. */
export function roleInFilter(role: TeamRoleId, filter: TeamFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'manager': return role === 'manager';
    case 'door': return role === 'bouncer' || role === 'scanner';
    case 'cloakroom': return role === 'cloakroom';
    case 'vip': return role === 'vip_host';
    case 'team': return ORG_TEAM_ROLES.includes(role);
    case 'staff': return !ORG_TEAM_ROLES.includes(role);
  }
}

export function matchesFilter(roles: readonly TeamRoleId[], filter: TeamFilter): boolean {
  if (filter === 'all') return true;
  return roles.some((r) => roleInFilter(r, filter));
}

/** Recherche sur le nom et l'e-mail, sans tenir compte des accents ni de la casse. */
export function matchesSearch(row: { name: string; email: string }, q: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const needle = fold(q.trim());
  if (!needle) return true;
  return fold(row.name).includes(needle) || fold(row.email).includes(needle);
}

/**
 * Les filtres proposés selon la Console (et, côté organisateur, selon que l'on
 * est fondateur). Un compte Yuno CRM pur (`crmOnly`) n'a pas de porte : managers seulement.
 */
export function filtersFor(scope: 'venue' | 'organizer', isOwner = true, crmOnly = false): TeamFilter[] {
  if (scope === 'venue') return crmOnly ? ['all', 'manager'] : ['all', 'manager', 'door', 'cloakroom', 'vip'];
  return isOwner ? ['all', 'team', 'staff', 'door', 'cloakroom', 'vip'] : ['all', 'door', 'cloakroom', 'vip'];
}

/**
 * Le filtre posé par l'adresse. `?role=` d'abord ; côté organisateur, les
 * anciens `?tab=team|staff` (les deux onglets d'avant) posent le filtre.
 * Une valeur inconnue ou non proposée retombe sur « Tous ».
 */
export function filterFromParams(
  params: { role?: string | null; tab?: string | null },
  scope: 'venue' | 'organizer',
  isOwner = true,
  crmOnly = false,
): TeamFilter {
  const allowed = filtersFor(scope, isOwner, crmOnly);
  const pick = (v: string | null | undefined): TeamFilter | null =>
    v && (allowed as string[]).includes(v) ? (v as TeamFilter) : null;
  const fromRole = pick(params.role);
  if (fromRole) return fromRole;
  if (scope === 'organizer') return pick(params.tab) ?? 'all';
  return 'all';
}

/**
 * « Dernière action » : heure seule aujourd'hui, « hier HH:MM », jour de la
 * semaine + heure dans les 6 jours, sinon la date. `null` = jamais.
 */
export function formatLastAction(
  iso: string | null | undefined,
  locale: string,
  words: { yesterday: string; never: string },
  now: Date = new Date(),
): string {
  if (!iso) return words.never;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return words.never;
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff <= 0) return time;
  if (diff === 1) return `${words.yesterday} ${time}`;
  if (diff < 7) return `${d.toLocaleDateString(locale, { weekday: 'short' })} ${time}`;
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

/** « Invitation envoyée il y a N jour(s) » (ou aujourd'hui), accordé par `fmtPlural`. */
export function sentAgo(iso: string, t: (k: string) => string, lang: Language, now = Date.now()): string {
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  if (days === 0) return t('team.sentToday');
  return fmtPlural(days, lang, t('team.sentDay'), t('team.sentDays'));
}

/** « N droits sur 21 », accordé (« 1 droit sur 21 »). */
export function rightsCountText(n: number, total: number, t: (k: string) => string, lang: Language): string {
  return fmtPlural(n, lang, t('team.rights.countOne'), t('team.rights.count')).replace('{total}', String(total));
}

/** Rôles affichés : « Barman » n'a de pastille que si le pilier boissons est en ligne. */
export function shownRoles(roles: readonly TeamRoleId[], drinksLive: boolean): TeamRoleId[] {
  return roles.filter((r) => drinksLive || r !== 'barman');
}
