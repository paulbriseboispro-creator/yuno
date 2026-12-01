import type { GuestSpaceData, GuestTab } from '@/lib/guestSpace';
import type { NightSpaceModel, Phase, ToolKey } from './model';

/**
 * L'espace invité (`/invite/<id>`) relu comme une soirée partagée (espace v3,
 * lot 4) : la vue d'ensemble est la MÊME page que celle des Consoles, alimentée
 * par la lecture de l'espace (`get_event_guest_space`), sans aucune requête de
 * plus — un invité n'a pas de droits de table, seulement ce que l'espace lui rend.
 * L'invité ne tient aucun outil : tout est à l'organisateur, il voit tout.
 */
export function guestSpaceToModel(d: GuestSpaceData, passId: string): NightSpaceModel | null {
  const ev = d.event;
  const guest = d.guest;
  const t = d.totals;
  if (!ev || !guest || !t) return null;
  const now = Date.now();
  const end = ev.end_at ? new Date(ev.end_at).getTime() : new Date(ev.start_at).getTime() + 8 * 3600_000;
  const phase: Phase = d.phase === 'after' || d.phase === 'cancelled' || now >= end ? 'after'
    : d.phase === 'live' ? 'live' : t.tickets.on_sale > 0 ? 'selling' : 'prepare';
  const revenue = t.revenue;
  return {
    eventId: passId,
    title: ev.title,
    posterUrl: ev.poster_url,
    startAt: ev.start_at,
    endAt: ev.end_at ?? new Date(end).toISOString(),
    place: [ev.location_name, ev.location_city].filter(Boolean).join(', '),
    isPublic: true,
    me: { side: guest.kind === 'venue' ? 'venue' : 'organizer', name: guest.name, logoUrl: guest.photo_url ?? null, access: 'guest' },
    partner: { side: guest.kind === 'venue' ? 'organizer' : 'venue', name: ev.organizer_name, logoUrl: ev.organizer_avatar, access: 'console' },
    creator: 'partner',
    holders: { operations: 'partner', promotion: 'partner' },
    receiver: 'partner',
    phase,
    daysToNight: Math.max(0, Math.ceil((new Date(ev.start_at).getTime() - now) / 86_400_000)),
    sales: {
      tickets: { count: t.tickets.sold, revenue: revenue?.tickets ?? 0, today: t.tickets.today },
      tables: { count: t.tables.booked, revenue: revenue?.tables ?? 0, today: t.tables.today },
      guestlist: { count: t.guest_list.registered, today: 0 },
      expected: t.expected,
    },
    // Ce que l'espace sait de la préparation ; le reste n'est pas une tâche de l'invité.
    readiness: {
      ticketsOnSale: t.tickets.on_sale, ticketsTotal: Math.max(d.tickets?.length ?? 0, t.tickets.on_sale),
      // Sans tables sur la soirée, rien à préparer ; l'équipe de porte de l'organisateur ne se lit pas d'ici.
      tablePacks: ev.tables_enabled ? (d.tables?.length ?? 0) : 1, tableZonesOnPlan: true, doorStaff: null,
      pageComplete: true, lineupCount: 0, links: null, promoCodes: 0, receiverStripeReady: true, tablesOnSite: false,
    },
    advanced: { yunoContract: d.money?.mode === 'guest_contract' || d.money?.mode === 'contract', tiered: false, transfers: 0, otherOrgs: [] },
    unread: 0,
    hideMoney: !revenue,
  };
}

/** « Voir » dans l'espace invité : l'onglet qui montre l'outil (l'invité n'a pas de volets de base). */
export function guestTabForTool(tool: ToolKey): GuestTab {
  switch (tool) {
    case 'ticketing': case 'tables': return 'sales';
    case 'guestlist': case 'door': case 'vipservice': return 'door';
    case 'links': case 'partners': case 'promocodes': case 'promoters': return 'mkt';
    default: return 'info';
  }
}
