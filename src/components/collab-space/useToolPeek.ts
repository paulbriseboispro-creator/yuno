import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { getEventPresenters } from '@/lib/coorg';
import type { NightSpaceModel, ToolKey } from './model';
import type { PeekData, PeekTicket, TicketState } from './peekModel';

/**
 * Ce que montre le volet de lecture d'UN outil, lu dans la base (lot 2, 30/11).
 * Seulement des lectures que la RLS ouvre déjà aux deux parties d'une soirée
 * (billets, réservations, inscriptions, tarifs, formules, codes utilisés).
 * Ce que la RLS cache à l'autre partie (équipe de la porte, liens et
 * partenaires de chaque partie) passe par `get_collab_night_peek` (lot 5) ;
 * tant que cette fonction n'est pas en base, l'ancienne lecture prend le relais.
 */
const PARIS = 'Europe/Paris';
const dayKey = (iso: string) => new Intl.DateTimeFormat('fr-CA', { timeZone: PARIS }).format(new Date(iso));
const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : undefined);
const shortDate = (iso: string) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: PARIS }).format(new Date(iso));

type Round = {
  id: string; name: string; price: number | null; max_tickets: number | null; tickets_sold: number | null;
  is_active: boolean | null; hidden: boolean | null; manually_sold_out: boolean | null; opens_after_round_id: string | null;
  visible_from: string | null; sale_starts_at: string | null; sale_ends_at: string | null; entry_deadline: string | null;
  includes_drink: boolean | null; drink_cutoff_time: string | null; group_label: string | null; position: number | null;
};

function ticketState(r: Round, now: number): TicketState {
  if (r.manually_sold_out || (r.max_tickets && (r.tickets_sold ?? 0) >= r.max_tickets)) return 'sold_out';
  if (r.hidden || (r.visible_from && new Date(r.visible_from).getTime() > now)) return 'hidden';
  if (r.sale_ends_at && new Date(r.sale_ends_at).getTime() < now) return 'closed';
  if (r.is_active && (!r.sale_starts_at || new Date(r.sale_starts_at).getTime() <= now)) return 'on_sale';
  return 'soon';
}

async function loadTicketing(eventId: string): Promise<PeekData['ticketing']> {
  const [{ data: rounds }, { data: sold }] = await Promise.all([
    supabase.from('ticket_rounds')
      .select('id, name, price, max_tickets, tickets_sold, is_active, hidden, manually_sold_out, opens_after_round_id, visible_from, sale_starts_at, sale_ends_at, entry_deadline, includes_drink, drink_cutoff_time, group_label, position')
      .eq('event_id', eventId).order('position'),
    supabase.from('tickets').select('ticket_round_id, quantity, created_at').eq('event_id', eventId).in('status', ['paid', 'used']),
  ]);
  const now = Date.now();
  const today = dayKey(new Date().toISOString());
  const rs = (rounds ?? []) as Round[];
  const byId = new Map(rs.map((r) => [r.id, r]));
  const todayBy = new Map<string, number>();
  for (const t of sold ?? []) {
    if (t.ticket_round_id && t.created_at && dayKey(t.created_at) === today) todayBy.set(t.ticket_round_id, (todayBy.get(t.ticket_round_id) ?? 0) + (t.quantity || 1));
  }
  const tickets: PeekTicket[] = rs.map((r) => {
    const state = ticketState(r, now);
    const after = r.opens_after_round_id ? byId.get(r.opens_after_round_id)?.name : undefined;
    const when = state === 'soon' && after ? `S’ouvre quand « ${after} » est complet`
      : state === 'soon' && r.sale_starts_at ? `En vente le ${shortDate(r.sale_starts_at)}`
        : state === 'hidden' && r.visible_from ? `Visible le ${shortDate(r.visible_from)}`
          : state === 'on_sale' && r.sale_ends_at ? `En vente jusqu’au ${shortDate(r.sale_ends_at)}` : undefined;
    return {
      name: r.name, pack: r.group_label ?? undefined, price: Number(r.price ?? 0), sold: r.tickets_sold ?? 0,
      stock: r.max_tickets ?? null, state, when, today: todayBy.get(r.id) ?? 0,
      drink: r.includes_drink ? `Boisson offerte${r.drink_cutoff_time ? ` jusqu’à ${hhmm(r.drink_cutoff_time)}` : ''}` : undefined,
      entryBefore: r.entry_deadline ? hhmm(r.entry_deadline.includes('T') ? r.entry_deadline.slice(11) : r.entry_deadline) : undefined,
    };
  });
  return { mode: 'Billets de la soirée', maxPerPerson: 0, tickets };
}

async function loadGuestLists(eventId: string, names: Map<string, string>): Promise<PeekData['guestlists']> {
  const { data: lists } = await supabase.from('guest_lists')
    .select('id, holder_label, holder_type, quota, manually_sold_out, free_before_time, includes_drink, venue_id, organizer_user_id')
    .eq('event_id', eventId);
  const ls = lists ?? [];
  if (!ls.length) return [];
  const { data: entries } = await supabase.from('guest_list_entries').select('guest_list_id, entry_scanned').in('guest_list_id', ls.map((l) => l.id)).neq('status', 'cancelled');
  return ls.map((l) => {
    const es = (entries ?? []).filter((e) => e.guest_list_id === l.id);
    const holder = l.holder_label || (l.venue_id ? names.get(`venue:${l.venue_id}`) : l.organizer_user_id ? names.get(`org:${l.organizer_user_id}`) : undefined) || 'Liste de la soirée';
    return {
      name: l.holder_label || (l.venue_id ? 'Liste maison' : `Liste de ${holder}`), holder, quota: l.quota ?? null, signed: es.length, entered: es.filter((e) => e.entry_scanned).length,
      until: hhmm(l.free_before_time), drink: l.includes_drink ? 'Boisson offerte' : undefined, closed: !!l.manually_sold_out || (!!l.quota && es.length >= l.quota),
    };
  });
}

async function loadFormulas(eventId: string, clubId: string | null): Promise<PeekData['tables']> {
  const packsQ = supabase.from('table_packs').select('id, name, base_price, base_capacity, tables_count, payment_mode, deposit, zone_id, is_active').eq('is_active', true);
  const [{ data: packs }, { data: zones }, { data: resas }] = await Promise.all([
    clubId ? packsQ.or(`event_id.eq.${eventId},venue_id.eq.${clubId}`) : packsQ.eq('event_id', eventId),
    clubId ? supabase.from('table_zones').select('id, name').or(`event_id.eq.${eventId},venue_id.eq.${clubId}`) : supabase.from('table_zones').select('id, name').eq('event_id', eventId),
    supabase.from('table_reservations').select('pack_id').eq('event_id', eventId).in('status', ['paid', 'confirmed']),
  ]);
  const zoneName = new Map((zones ?? []).map((z) => [z.id, z.name]));
  return {
    mode: '',
    plan: [],
    formulas: (packs ?? []).map((p) => ({
      name: p.name, zone: (p.zone_id && zoneName.get(p.zone_id)) || 'Tables', price: Number(p.base_price ?? 0), guests: p.base_capacity ?? 0,
      reserved: (resas ?? []).filter((r) => r.pack_id === p.id).length, stock: p.tables_count ?? 0,
      payment: p.payment_mode === 'on_site' ? 'on_site' as const : Number(p.deposit ?? 0) > 0 ? 'deposit' as const : 'full' as const,
      deposit: Number(p.deposit ?? 0) || undefined,
    })),
  };
}

async function loadVip(eventId: string): Promise<PeekData['vip']> {
  const { data } = await supabase.from('table_reservations')
    .select('guest_first_name, guest_last_name, full_name, guest_count, assigned_table_id, placement_status, checked_in_at, entry_scanned, payment_mode, pack_id, remarks, table_packs(name)')
    .eq('event_id', eventId).in('status', ['paid', 'confirmed']).order('created_at');
  return {
    bookings: (data ?? []).map((r) => {
      const first = r.guest_first_name || (r.full_name ?? '').split(' ')[0] || 'Client';
      const last = r.guest_last_name || (r.full_name ?? '').split(' ').slice(1).join(' ');
      const arrived = !!(r.checked_in_at || r.entry_scanned);
      return {
        // Prénom + initiale : le partenaire n'a pas besoin du nom complet pour suivre le service.
        name: `${first}${last ? ` ${last[0]}.` : ''}`,
        formula: (r.table_packs as { name?: string } | null)?.name ?? 'Table',
        guests: r.guest_count ?? 0,
        table: r.assigned_table_id ? '✓' : undefined,
        status: arrived ? 'arrived' as const : r.payment_mode === 'on_site' ? 'on_site' as const : r.assigned_table_id ? 'placed' as const : 'paid' as const,
      };
    }),
  };
}

async function loadPage(eventId: string): Promise<PeekData['page']> {
  const [{ data: ev }, { data: djs }, { data: guests }] = await Promise.all([
    supabase.from('events').select('description, music_genres, visibility').eq('id', eventId).maybeSingle(),
    supabase.from('event_djs').select('djs(stage_name)').eq('event_id', eventId),
    supabase.from('event_guest_artists').select('name, position').eq('event_id', eventId).order('position'),
  ]);
  const e = (ev ?? {}) as { description?: string | null; music_genres?: string[] | null; visibility?: string | null };
  return {
    description: e.description || 'Pas encore de description.',
    genres: e.music_genres ?? [],
    lineup: [
      ...(djs ?? []).map((d) => (d.djs as { stage_name?: string } | null)?.stage_name).filter((x): x is string => !!x),
      ...(guests ?? []).map((g) => g.name),
    ],
    visibility: e.visibility === 'public' ? 'Publique' : 'Privée (lien direct)',
    ageMin: 0,
  };
}

/** Lecture serveur d'un volet ; `null` = fonction absente de la base (lot 5 pas encore appliqué) ou refus. */
async function peekRpc<T>(eventId: string, tool: 'door' | 'links' | 'partners'): Promise<T | null> {
  const { data, error } = await supabase.rpc('get_collab_night_peek' as never, { p_event_id: eventId, p_tool: tool } as never);
  if (error) return null;
  const d = data as ({ ok?: boolean } & T) | null;
  return d?.ok ? d : null;
}

const NETWORK: Record<string, string> = { instagram: 'Instagram', tiktok: 'TikTok', whatsapp: 'WhatsApp', newsletter: 'Newsletter', facebook: 'Facebook', snapchat: 'Snapchat', x: 'X', email: 'E-mail', sms: 'SMS' };
const nice = (s: string) => NETWORK[s.toLowerCase()] ?? s;
const DOOR_ROLE: Record<string, string> = { bouncer: 'Videur', vip_host: 'Hôte VIP', scanner: 'Scanneur', door: 'Porte de la soirée' };
const PARTNER_ROLE: Record<string, string> = { promoter: 'Promoteur', dj: 'DJ', artist: 'Artiste', ambassador: 'Ambassadeur', other: 'Partenaire', venue: 'Lieu' };

type PeekRow = { owner: string; mine: boolean; label: string; network: string; role: string | null; clicks: number; sales: number; revenue: number | null };

async function loadDoor(eventId: string): Promise<PeekData['door']> {
  const d = await peekRpc<{ team: { name: string; role: string; from: string; status: 'accepted' | 'invited' }[] }>(eventId, 'door');
  return { team: (d?.team ?? []).map((x) => ({ ...x, role: DOOR_ROLE[x.role] ?? x.role })) };
}

async function loadLinks(eventId: string): Promise<PeekData['links']> {
  const d = await peekRpc<{ rows: PeekRow[] }>(eventId, 'links');
  if (!d) return loadPartiesLinks(eventId);
  return d.rows.map((x) => ({
    owner: x.owner, label: x.label && x.label.toLowerCase() !== x.network.toLowerCase() ? x.label : nice(x.network || x.label),
    network: nice(x.network), clicks: x.clicks, sales: x.sales, revenue: x.revenue == null ? null : Number(x.revenue),
  }));
}

async function loadPartiesLinks(eventId: string): Promise<PeekData['links']> {
  const { data } = await supabase.rpc('get_collab_party_breakdown' as never, { p_event_id: eventId } as never);
  const b = data as { parties?: { name: string; clicks: number; tickets: number; tables: number; revenue: number | null }[] } | null;
  return (b?.parties ?? []).map((p) => ({
    owner: p.name, label: `Liens de ${p.name}`, network: 'Tous ses liens suivis', clicks: p.clicks ?? 0, sales: (p.tickets ?? 0) + (p.tables ?? 0), revenue: p.revenue == null ? null : Number(p.revenue),
  }));
}

async function loadPartners(eventId: string): Promise<PeekData['partners']> {
  const d = await peekRpc<{ rows: PeekRow[] }>(eventId, 'partners');
  if (d) {
    return d.rows.map((x) => ({
      name: x.label, role: PARTNER_ROLE[x.role ?? 'other'] ?? 'Partenaire', owner: x.owner,
      clicks: x.clicks, sales: x.sales, revenue: x.revenue == null ? null : Number(x.revenue),
    }));
  }
  const { data } = await supabase.from('tracked_links').select('id, partner_name, partner_role').eq('event_id', eventId).not('partner_name', 'is', null).is('archived_at', null);
  const rows = data ?? [];
  if (!rows.length) return [];
  const [{ data: tk }, { data: tr }] = await Promise.all([
    supabase.from('tickets').select('tracked_link_id, quantity').eq('event_id', eventId).in('status', ['paid', 'used']).in('tracked_link_id', rows.map((r) => r.id)),
    supabase.from('table_reservations').select('tracked_link_id').eq('event_id', eventId).in('status', ['paid', 'confirmed']).in('tracked_link_id', rows.map((r) => r.id)),
  ]);
  return rows.map((r) => ({
    name: r.partner_name as string, role: PARTNER_ROLE[r.partner_role ?? 'other'] ?? 'Partenaire', owner: '',
    clicks: 0,
    sales: (tk ?? []).filter((t) => t.tracked_link_id === r.id).reduce((s, t) => s + (t.quantity || 1), 0) + (tr ?? []).filter((t) => t.tracked_link_id === r.id).length,
    revenue: null,
  }));
}

async function loadPromos(eventId: string): Promise<PeekData['promos']> {
  const [{ data: tk }, { data: tr }] = await Promise.all([
    supabase.from('tickets').select('promo_code_id').eq('event_id', eventId).in('status', ['paid', 'used']).not('promo_code_id', 'is', null),
    supabase.from('table_reservations').select('promo_code_id').eq('event_id', eventId).in('status', ['paid', 'confirmed']).not('promo_code_id', 'is', null),
  ]);
  const used = new Map<string, number>();
  for (const x of [...(tk ?? []), ...(tr ?? [])]) if (x.promo_code_id) used.set(x.promo_code_id, (used.get(x.promo_code_id) ?? 0) + 1);
  const { data: codes } = await supabase.from('promo_codes').select('id, code, discount_type, discount_value, applies_to, max_uses, is_active, event_id').or(`event_id.eq.${eventId},event_id.is.null`);
  const ids = new Set([...(codes ?? []).map((c) => c.id)]);
  const rows = (codes ?? []).map((c) => ({
    code: c.code, owner: '', discount: c.discount_type === 'percent' ? `−${Number(c.discount_value)} %` : `−${Number(c.discount_value)} €`,
    applies: (c.applies_to ?? []).map((a) => (a === 'tables' ? 'Tables VIP' : 'Billets')).join(', ') || 'Billets',
    used: used.get(c.id) ?? 0, limit: c.max_uses ?? null, active: !!c.is_active,
  }));
  // Codes de l'autre partie utilisés sur la soirée : la base ne montre pas le code, seulement qu'il a servi.
  const foreign = [...used.entries()].filter(([id]) => !ids.has(id)).reduce((s, [, n]) => s + n, 0);
  if (foreign > 0) rows.push({ code: 'Codes de l’autre partie', owner: '', discount: 'Non visibles d’ici', applies: 'Billets et tables', used: foreign, limit: null, active: true });
  return rows;
}

export function useToolPeek(m: NightSpaceModel | null, tool: ToolKey | null, clubId: string | null) {
  return useQuery<Partial<PeekData>>({
    queryKey: ['collab-tool-peek', m?.eventId, tool],
    enabled: !!m && !!tool && !m.peek,
    staleTime: 20_000,
    queryFn: async () => {
      const id = m!.eventId;
      const updatedAt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: PARIS }).format(new Date());
      switch (tool) {
        case 'ticketing': return { updatedAt, ticketing: await loadTicketing(id) };
        case 'guestlist': {
          const pres = await getEventPresenters(id).catch(() => []);
          const names = new Map<string, string>(pres.map((p) => [p.kind === 'venue' ? `venue:${p.venue_id}` : `org:${p.organizer_user_id}`, p.name] as [string, string]));
          return { updatedAt, guestlists: await loadGuestLists(id, names) };
        }
        case 'tables': return { updatedAt, tables: await loadFormulas(id, clubId) };
        case 'vipservice': return { updatedAt, vip: await loadVip(id) };
        case 'door': return { updatedAt, door: await loadDoor(id) };
        case 'page': return { updatedAt, page: await loadPage(id) };
        case 'links': return { updatedAt, links: await loadLinks(id) };
        case 'partners': return { updatedAt, partners: await loadPartners(id) };
        case 'promocodes': return { updatedAt, promos: await loadPromos(id) };
        default: return { updatedAt };
      }
    },
  });
}
