import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { getEventPresenters } from '@/lib/coorg';
import { fetchEventPillarPaymentsReady } from '@/lib/paymentsReady';
import { defaultExternalCollectors, externalCollectors, isExternalAgreement, isTieredRules, isTransferSettlement } from '@/lib/splitRules';
import { holderOf } from '@/utils/collabResponsibilities';
import { ticketRevenue, tableRevenue } from '@/utils/fees';
import type { Holder, NightSpaceModel, Phase, Side } from './model';
import { trFor, useCsLang, type CsLang, type Tr } from './i18n';

/**
 * Le modèle d'UNE soirée partagée vu par une partie. Lot 5 : UNE lecture,
 * `get_collab_night_space` (ventes, préparation des deux parties, porte en
 * direct, bilan), plus « Qui fait vendre ? » pour le bilan. Tant que cette
 * fonction n'est pas en base, la lecture du lot 1 (onze requêtes sous la RLS de
 * la partie qui regarde) prend le relais : `loadLegacy`.
 *
 * `classic` = la soirée relève d'un contrat Yuno (pourcentages, barème, virement) :
 * l'ancienne page garde la main, elle sait afficher le contrat et le décompte.
 */
export interface NightSpaceResult {
  model: NightSpaceModel | null;
  classic: boolean;
  notFound: boolean;
  partnerIds: { venueId: string | null; orgId: string | null };
}

const PARIS = 'Europe/Paris';
const dayKey = (iso: string) => new Intl.DateTimeFormat('fr-CA', { timeZone: PARIS }).format(new Date(iso));

function phaseOf(startAt: string, endAt: string, selling: boolean): Phase {
  const now = Date.now();
  if (now >= new Date(endAt).getTime()) return 'after';
  if (now >= new Date(startAt).getTime()) return 'live';
  return selling ? 'selling' : 'prepare';
}

export function useCollabNightSpace(eventId: string | undefined, side: Side, scopeId: string | null | undefined, force = false) {
  const lang = useCsLang();
  return useQuery<NightSpaceResult>({
    queryKey: ['collab-night-space', eventId, side, force, lang],
    enabled: !!eventId && !!scopeId,
    staleTime: 30_000,
    queryFn: () => loadNightSpace(eventId as string, side, force, lang),
  });
}

/** Lit une soirée partagée pour une partie (page, hub). */
export async function loadNightSpace(eventId: string, side: Side, force = false, lang: CsLang = 'fr'): Promise<NightSpaceResult> {
  const tr = trFor(lang);
  const { data, error } = await supabase.rpc('get_collab_night_space' as never, { p_event_id: eventId } as never);
  if (error) return loadLegacy(eventId, side, force, tr);
  const d = data as SpacePayload | null;
  if (!d?.ok) return { model: null, classic: false, notFound: true, partnerIds: { venueId: null, orgId: null } };
  return fromPayload(d, side, force, tr);
}

type Money = number | string | null;
interface SpacePayload {
  ok: boolean;
  updated_at: string;
  me: { party_key: string; level: number; sees_money: boolean };
  event: {
    id: string; title: string; poster_url: string | null; start_at: string; end_at: string; timezone: string;
    visibility: string | null; location_name: string | null; location_city: string | null;
    venue_id: string | null; partner_venue_id: string | null; organizer_user_id: string | null; partner_organizer_id: string | null;
    event_mode: string | null; collab_responsibilities: unknown; revenue_split_rules: unknown; collab_paused_at: string | null;
  };
  parties: { party_key: string; kind: 'venue' | 'org'; role: 'lead' | 'partner' | 'cohost'; name: string; avatar_url: string | null }[];
  sales: {
    tickets: { count: number; today: number; revenue: Money };
    tables: { count: number; guests: number; today: number; revenue: Money };
    guestlist: { count: number; today: number };
  };
  readiness: {
    rounds_total: number; rounds_on_sale: number; table_packs: number; tables_on_site: boolean; floor_plan: boolean;
    description: boolean; lineup: number; links: Record<string, number>; partners: number; promo_codes: number;
    door_staff: Record<string, number>; payments_ready: boolean;
  };
  night: null | {
    entered: { tickets: number; tables: number; guestlist: number };
    expected: { tickets: number; tables: number; guestlist: number };
    by_half_hour: { at: string; n: number }[];
    last_scans: { name: string; kind: 'tickets' | 'tables' | 'guestlist'; at: string; by: string | null }[];
    vip: { arrived: number; total: number };
    sales_tonight: Money; sold_tonight: number;
  };
  recap: null | {
    entered: number; expected: number; peak: string | null; revenue: Money; refunds: Money; stripe_fees: Money;
    guestlist_no_show: number | null; clients: number; returning: number;
    prev: null | { title: string; start_at: string; entered: number; revenue: Money };
  };
}

const num = (x: Money) => Number(x ?? 0);

type Breakdown = { parties?: { name: string; mine: boolean; clicks: number; tickets: number; tables: number; guests: number; revenue: Money }[]; totals?: { tickets: number; tables: number; guests: number; revenue: Money } };

async function fromPayload(d: SpacePayload, side: Side, force: boolean, tr: Tr): Promise<NightSpaceResult> {
  const ev = d.event;
  const clubId = ev.venue_id ?? ev.partner_venue_id;
  const orgId = ev.organizer_user_id ?? ev.partner_organizer_id;
  const partnerIds = { venueId: clubId, orgId };
  const shared = !!(ev.partner_venue_id || ev.partner_organizer_id);
  const classic = !shared || !isExternalAgreement(ev.revenue_split_rules)
    && (isTieredRules(ev.revenue_split_rules) || isTransferSettlement(ev.revenue_split_rules) || !!ev.revenue_split_rules);
  if (classic && !force) return { model: null, classic: true, notFound: false, partnerIds };

  const rel = (h: 'venue' | 'organizer' | 'both'): Holder => (h === 'both' ? 'both' : h === side ? 'me' : 'partner');
  const ops = holderOf(ev.collab_responsibilities, ev.event_mode, 'operations');
  const design = holderOf(ev.collab_responsibilities, ev.event_mode, 'design');
  const collectors = externalCollectors(ev.revenue_split_rules) ?? defaultExternalCollectors(ev.event_mode);
  const toSide = (c: 'venue' | 'organizer'): 'me' | 'partner' => (c === side ? 'me' : 'partner');
  const creatorSide: Side = ev.organizer_user_id && !ev.venue_id ? 'organizer' : 'venue';

  const principal = d.parties.filter((p) => p.role !== 'cohost');
  const club = principal.find((p) => p.kind === 'venue');
  const org = principal.find((p) => p.kind === 'org');
  const keyOf = (s: Side) => (s === 'venue' ? club : org)?.party_key ?? '';
  const meP = side === 'venue' ? club : org;
  const partnerP = side === 'venue' ? org : club;
  const r = d.readiness;
  // « Les deux » : les liens comptés sont ceux de qui fait la promotion d'habitude (même règle que `buildTodo`).
  const promoSide: Side = design === 'both' ? 'organizer' : design;
  // Toute l'équipe de la porte, des deux parties : c'est ce que montre le volet « Voir ».
  const doorStaff = Object.values(r.door_staff).reduce((a, n) => a + n, 0);

  const money = d.me.sees_money;
  const s = d.sales;
  const phase = phaseOf(ev.start_at, ev.end_at, r.rounds_on_sale > 0);
  const updated = new Date(d.updated_at);
  const hh = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: ev.timezone || PARIS }).format(new Date(iso));

  let byParty: NonNullable<NightSpaceModel['recap']>['byParty'] = [];
  if (phase === 'after' && d.recap) {
    const { data: b } = await supabase.rpc('get_collab_party_breakdown' as never, { p_event_id: ev.id } as never);
    const br = b as Breakdown | null;
    const rows = br?.parties ?? [];
    byParty = rows.map((p) => ({ name: p.name, me: p.mine, clicks: p.clicks ?? 0, tickets: p.tickets ?? 0, tables: p.tables ?? 0, guestlist: p.guests ?? 0, revenue: num(p.revenue) }));
    const tot = br?.totals;
    if (tot) {
      const rest = {
        tickets: (tot.tickets ?? 0) - rows.reduce((a, x) => a + (x.tickets ?? 0), 0),
        tables: (tot.tables ?? 0) - rows.reduce((a, x) => a + (x.tables ?? 0), 0),
        guestlist: (tot.guests ?? 0) - rows.reduce((a, x) => a + (x.guests ?? 0), 0),
        revenue: num(tot.revenue) - rows.reduce((a, x) => a + num(x.revenue), 0),
      };
      if (rest.tickets + rest.tables + rest.guestlist > 0) byParty.push({ name: 'unattributed', unattributed: true, me: false, clicks: 0, ...rest });
    }
  }

  const model: NightSpaceModel = {
    eventId: ev.id,
    title: ev.title,
    posterUrl: ev.poster_url,
    startAt: ev.start_at,
    endAt: ev.end_at,
    place: [ev.location_name, ev.location_city].filter(Boolean).join(', '),
    isPublic: ev.visibility === 'public',
    me: { side, name: meP?.name ?? '', logoUrl: meP?.avatar_url ?? null, access: 'console' },
    partner: { side: side === 'venue' ? 'organizer' : 'venue', name: partnerP?.name ?? (side === 'venue' ? tr('l’organisateur', 'the organizer', 'el organizador') : tr('le club', 'the club', 'el club')), logoUrl: partnerP?.avatar_url ?? null, access: 'console' },
    creator: creatorSide === side ? 'me' : 'partner',
    holders: { operations: rel(ops), promotion: rel(design) },
    receiver: toSide(collectors.tickets),
    tablesReceiver: toSide(collectors.tables),
    phase,
    daysToNight: Math.max(0, Math.ceil((new Date(ev.start_at).getTime() - Date.now()) / 86_400_000)),
    sales: {
      tickets: { count: s.tickets.count, revenue: num(s.tickets.revenue), today: s.tickets.today },
      tables: { count: s.tables.count, revenue: num(s.tables.revenue), today: s.tables.today },
      guestlist: { count: s.guestlist.count, today: s.guestlist.today },
      expected: s.tickets.count + s.tables.guests + s.guestlist.count,
    },
    readiness: {
      ticketsOnSale: r.rounds_on_sale,
      ticketsTotal: r.rounds_total,
      tablePacks: r.table_packs,
      tableZonesOnPlan: r.floor_plan,
      doorStaff,
      pageComplete: !!ev.poster_url && r.description && r.lineup > 0,
      lineupCount: r.lineup,
      links: r.links[keyOf(promoSide)] ?? 0,
      promoCodes: r.promo_codes,
      receiverStripeReady: r.payments_ready,
      tablesOnSite: r.tables_on_site,
    },
    advanced: { yunoContract: false, tiered: false, transfers: 0, otherOrgs: d.parties.filter((p) => p.role === 'cohost').map((p) => p.name) },
    unread: 0,
    partnersCount: r.partners,
    paused: !!ev.collab_paused_at,
    clubId,
    hideMoney: !money,
    night: d.night ? {
      updatedAt: hh(updated.toISOString()),
      entered: d.night.entered,
      expected: d.night.expected,
      refused: null,
      byHalfHour: d.night.by_half_hour.map((x) => ({ label: x.at, n: x.n })),
      lastScans: d.night.last_scans.map((x) => ({ name: x.name, kind: x.kind, at: x.at, by: x.by })),
      vip: d.night.vip,
      salesTonight: num(d.night.sales_tonight),
      soldTonight: d.night.sold_tonight,
    } : undefined,
    recap: d.recap ? {
      entered: d.recap.entered,
      expected: d.recap.expected,
      peak: d.recap.peak ?? '—',
      prev: d.recap.prev ? { title: d.recap.prev.title, entered: d.recap.prev.entered, revenue: num(d.recap.prev.revenue) } : undefined,
      revenue: num(d.recap.revenue),
      refunds: num(d.recap.refunds),
      stripeFees: num(d.recap.stripe_fees),
      byParty,
      newClients: d.recap.clients - d.recap.returning,
      returning: d.recap.returning,
      guestlistNoShow: d.recap.guestlist_no_show,
    } : undefined,
  };
  return { model, classic: false, notFound: false, partnerIds };
}

/** La lecture du lot 1 : en attendant que `get_collab_night_space` soit en base. */
async function loadLegacy(eventId: string, side: Side, force: boolean, tt: Tr): Promise<NightSpaceResult> {
      const { data: ev } = await supabase.from('events')
        .select('id, title, description, poster_url, start_at, end_at, visibility, location_name, location_city, venue_id, partner_venue_id, organizer_user_id, partner_organizer_id, event_mode, collab_responsibilities, revenue_split_rules, collab_paused_at')
        .eq('id', eventId)
        .maybeSingle();
      const none: NightSpaceResult = { model: null, classic: false, notFound: true, partnerIds: { venueId: null, orgId: null } };
      if (!ev) return none;

      const clubId = ev.venue_id ?? ev.partner_venue_id;
      const orgId = ev.organizer_user_id ?? ev.partner_organizer_id;
      const partnerIds = { venueId: clubId, orgId };
      const shared = !!(ev.partner_venue_id || ev.partner_organizer_id);
      const classic = !shared || !isExternalAgreement(ev.revenue_split_rules)
        && (isTieredRules(ev.revenue_split_rules) || isTransferSettlement(ev.revenue_split_rules) || !!ev.revenue_split_rules);
      // Une soirée solo, ou à contrat Yuno : l'ancienne page (contrat, décompte, virements) garde la main.
      if (classic && !force) return { model: null, classic: true, notFound: false, partnerIds };

      const glIds = async () => ((await supabase.from('guest_lists').select('id').eq('event_id', ev.id)).data ?? []).map((l) => l.id);
      const [presenters, ticketsRes, tablesRes, lists, roundsRes, packsRes, planRes, djsRes, guestArtistsRes, linksRes, ticketsReady] = await Promise.all([
        getEventPresenters(ev.id).catch(() => []),
        supabase.from('tickets').select('total_price, service_fee, insurance_fee, quantity, status, created_at').eq('event_id', ev.id).in('status', ['paid', 'used']),
        supabase.from('table_reservations').select('total_price, service_fee, management_fee, fee_absorbed, guest_count, created_at').eq('event_id', ev.id).in('status', ['paid', 'confirmed']),
        glIds(),
        supabase.from('ticket_rounds').select('id, is_active, hidden').eq('event_id', ev.id),
        clubId
          ? supabase.from('table_packs').select('id', { count: 'exact', head: true }).or(`event_id.eq.${ev.id},venue_id.eq.${clubId}`).eq('is_active', true)
          : supabase.from('table_packs').select('id', { count: 'exact', head: true }).eq('event_id', ev.id).eq('is_active', true),
        clubId
          ? supabase.from('venue_floor_plans').select('id', { count: 'exact', head: true }).or(`event_id.eq.${ev.id},venue_id.eq.${clubId}`)
          : supabase.from('venue_floor_plans').select('id', { count: 'exact', head: true }).eq('event_id', ev.id),
        supabase.from('event_djs').select('id', { count: 'exact', head: true }).eq('event_id', ev.id),
        supabase.from('event_guest_artists').select('id', { count: 'exact', head: true }).eq('event_id', ev.id),
        supabase.from('tracked_links').select('id, partner_name').eq('event_id', ev.id).is('archived_at', null),
        fetchEventPillarPaymentsReady(ev.id, 'tickets').catch(() => false),
      ]);
      const glRes = lists.length
        ? await supabase.from('guest_list_entries').select('created_at').in('guest_list_id', lists).neq('status', 'cancelled')
        : { data: [] as { created_at: string }[] };

      const today = dayKey(new Date().toISOString());
      const tk = ticketsRes.data ?? [];
      const tr = tablesRes.data ?? [];
      const gl = glRes.data ?? [];
      const ticketCount = tk.reduce((s, x) => s + (x.quantity || 1), 0);
      const sales = {
        tickets: {
          count: ticketCount,
          revenue: tk.reduce((s, x) => s + ticketRevenue(x).gross, 0),
          today: tk.filter((x) => x.created_at && dayKey(x.created_at) === today).reduce((s, x) => s + (x.quantity || 1), 0),
        },
        tables: {
          count: tr.length,
          revenue: tr.reduce((s, x) => s + tableRevenue(x).gross, 0),
          today: tr.filter((x) => x.created_at && dayKey(x.created_at) === today).length,
        },
        guestlist: { count: gl.length, today: gl.filter((x) => dayKey(x.created_at) === today).length },
        expected: ticketCount + tr.reduce((s, x) => s + (x.guest_count || 0), 0) + gl.length,
      };

      const rel = (h: 'venue' | 'organizer' | 'both'): Holder => (h === 'both' ? 'both' : h === side ? 'me' : 'partner');
      const ops = holderOf(ev.collab_responsibilities, ev.event_mode, 'operations');
      const design = holderOf(ev.collab_responsibilities, ev.event_mode, 'design');
      const collectors = externalCollectors(ev.revenue_split_rules) ?? defaultExternalCollectors(ev.event_mode);
      const toSide = (c: 'venue' | 'organizer'): 'me' | 'partner' => (c === side ? 'me' : 'partner');
      const creatorSide: Side = ev.organizer_user_id && !ev.venue_id ? 'organizer' : 'venue';

      const club = presenters.find((p) => p.kind === 'venue');
      const org = presenters.find((p) => p.kind === 'org');
      const meP = side === 'venue' ? club : org;
      const partnerP = side === 'venue' ? org : club;
      const rounds = roundsRes.data ?? [];
      const links = linksRes.data ?? [];
      const lineup = (djsRes.count ?? 0) + (guestArtistsRes.count ?? 0);
      const onSale = rounds.filter((r) => r.is_active && !r.hidden).length;

      const model: NightSpaceModel = {
        eventId: ev.id,
        title: ev.title,
        posterUrl: ev.poster_url,
        startAt: ev.start_at,
        endAt: ev.end_at,
        place: [ev.location_name, ev.location_city].filter(Boolean).join(', '),
        isPublic: ev.visibility === 'public',
        me: { side, name: meP?.name ?? '', logoUrl: meP?.avatar_url ?? null, access: 'console' },
        partner: { side: side === 'venue' ? 'organizer' : 'venue', name: partnerP?.name ?? (side === 'venue' ? tt('l’organisateur', 'the organizer', 'el organizador') : tt('le club', 'the club', 'el club')), logoUrl: partnerP?.avatar_url ?? null, access: 'console' },
        creator: creatorSide === side ? 'me' : 'partner',
        holders: { operations: rel(ops), promotion: rel(design) },
        receiver: toSide(collectors.tickets),
        tablesReceiver: toSide(collectors.tables),
        phase: phaseOf(ev.start_at, ev.end_at, onSale > 0),
        daysToNight: Math.max(0, Math.ceil((new Date(ev.start_at).getTime() - Date.now()) / 86_400_000)),
        sales,
        readiness: {
          ticketsOnSale: onSale,
          ticketsTotal: rounds.length,
          tablePacks: packsRes.count ?? 0,
          tableZonesOnPlan: (planRes.count ?? 0) > 0,
          doorStaff: null,
          pageComplete: !!ev.poster_url && !!ev.description && lineup > 0,
          lineupCount: lineup,
          // Les liens de la RLS sont ceux de l'équipe qui regarde : ils ne disent rien de ceux de l'autre partie.
          links: rel(design) === 'partner' ? null : links.filter((l) => !l.partner_name).length,
          promoCodes: 0,
          receiverStripeReady: ticketsReady,
          tablesOnSite: false,
        },
        advanced: { yunoContract: false, tiered: false, transfers: 0, otherOrgs: presenters.filter((p) => p.role === 'cohost').map((p) => p.name) },
        unread: 0,
        partnersCount: links.filter((l) => !!l.partner_name).length,
        paused: !!ev.collab_paused_at,
        clubId,
      };
      return { model, classic: false, notFound: false, partnerIds };
}
