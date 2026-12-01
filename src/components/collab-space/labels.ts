import type { NightSpaceModel, SetKey, ToolKey } from './model';
import type { CsWords, Tr } from './words';

/** Les noms des outils, des deux ensembles et des temps de la soirée, dans la langue affichée. */

export function toolLabel(t: Tr, tool: ToolKey): string {
  switch (tool) {
    case 'ticketing': return t('Billetterie', 'Ticketing', 'Venta de entradas');
    case 'guestlist': return t('Guest list', 'Guest list', 'Guest list');
    case 'tables': return t('Tables VIP', 'VIP tables', 'Mesas VIP');
    case 'vipservice': return t('Service VIP', 'VIP service', 'Servicio VIP');
    case 'door': return t('Porte', 'Door', 'Puerta');
    case 'page': return t('Page de la soirée', 'Event page', 'Página del evento');
    case 'links': return t('Liens de partage', 'Share links', 'Enlaces para compartir');
    case 'partners': return t('Partenaires', 'Partners', 'Socios');
    case 'promocodes': return t('Codes promo', 'Promo codes', 'Códigos promocionales');
    case 'promoters': return t('Promoteurs', 'Promoters', 'Promotores');
    case 'stripe': return t('Compte bancaire', 'Bank account', 'Cuenta bancaria');
  }
}

export function setMeta(t: Tr, set: SetKey): { name: string; covers: string } {
  return set === 'operations'
    ? { name: t('Opérations', 'Operations', 'Operaciones'), covers: t('Billets, guest list, tables VIP, porte', 'Tickets, guest list, VIP tables, door', 'Entradas, guest list, mesas VIP, puerta') }
    : { name: t('Promotion', 'Promotion', 'Promoción'), covers: t('Page, affiche, line-up, liens, partenaires', 'Page, poster, line-up, links, partners', 'Página, cartel, line-up, enlaces, socios') };
}

export function phaseLabel(m: Pick<NightSpaceModel, 'phase' | 'daysToNight'>, w: Pick<CsWords, 't' | 'pl'>): string {
  const { t, pl } = w;
  if (m.phase === 'live') return t('En cours', 'Live', 'En curso');
  if (m.phase === 'after') return t('Passée', 'Past', 'Pasado');
  const d = m.daysToNight;
  return d > 0 ? t(`Dans ${d} ${pl(d, 'jour', 'jours')}`, `In ${d} ${pl(d, 'day', 'days')}`, `En ${d} ${pl(d, 'día', 'días')}`) : t('Ce soir', 'Tonight', 'Esta noche');
}
