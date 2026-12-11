import type { VipScope } from '../lib/types';

/** Analyses de la soirée (page d'analyse de Yuno Tickets, `?e=`). */
export function analysesHref(prefix: VipScope['prefix'], eventId: string): string {
  return `${prefix}/analyses/sales?e=${encodeURIComponent(eventId)}`;
}

/** Équipe : où inviter un serveur VIP (club et manager : Équipe ; organisateur : Équipe de la Console). */
export function staffHref(prefix: VipScope['prefix']): string {
  if (prefix === '/organizer-app') return '/organizer-app/team';
  return `${prefix}/staff?tab=team`;
}
