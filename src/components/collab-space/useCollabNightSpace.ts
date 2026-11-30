import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { getEventPresenters } from '@/lib/coorg';
import { fetchEventPillarPaymentsReady } from '@/lib/paymentsReady';
import { defaultExternalCollectors, externalCollectors, isExternalAgreement, isTieredRules, isTransferSettlement } from '@/lib/splitRules';
import { holderOf } from '@/utils/collabResponsibilities';
import { ticketRevenue, tableRevenue } from '@/utils/fees';
import type { Holder, NightSpaceModel, Phase, Side } from './model';

/**
 * Le modèle d'UNE soirée partagée vu par une partie, lu dans la base (lot 1 de
 * l'espace v3, 30/11). Écrans seulement : il ne lit que ce que la page actuelle
 * lit déjà (soirée, présentateurs, ventes sous la RLS des deux parties, billets
 * en vente, formules, line-up, liens). Le lot serveur le remplacera par une
 * seule lecture (`get_collab_night_space`).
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
  return useQuery<NightSpaceResult>({
    queryKey: ['collab-night-space', eventId, side, force],
    enabled: !!eventId && !!scopeId,
    staleTime: 30_000,
    queryFn: () => loadNightSpace(eventId as string, side, force),
  });
}

/** Lit une soirée partagée pour une partie (page, hub). */
export async function loadNightSpace(eventId: string, side: Side, force = false): Promise<NightSpaceResult> {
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
        partner: { side: side === 'venue' ? 'organizer' : 'venue', name: partnerP?.name ?? (side === 'venue' ? 'l’organisateur' : 'le club'), logoUrl: partnerP?.avatar_url ?? null, access: 'console' },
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
