import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { isDemoBuyerEmail } from '@/lib/paymentsReady';
import { orgOwnEventsOr, venueOwnEventsOr } from '@/lib/coorg';
import { featuredEvent, liveEvents, saleSummary, upcomingEvents, type GoLiveEventRow, type SaleKind } from './goLive';

/**
 * Lectures de la frise « Mise en ligne » (étapes 2, 3 et 4). Aucune RPC neuve :
 * les soirées de la portée (menées ou partenaire, hors miroirs externes, même
 * filtre que l'onboarding), puis ce qui est ouvert sur les soirées à venir
 * (billets non cachés, parts de guest list actives, formules de table actives),
 * puis l'état des paiements.
 *
 * Chaque lecture qui échoue rend `null` pour SES étapes (« impossible à
 * vérifier »), jamais `false` : la frise ne doit pas dire « à faire » à tort.
 * La porte `useVenuePaymentsReady` du reste de l'app laisse passer sur erreur
 * (fail-open, c'est de l'UX d'achat) : la frise lit donc `venue_payments_ready`
 * elle-même, pour savoir quand elle n'a PAS la réponse.
 */
export function useGoLiveSignals(scope: { venueId?: string | null; organizerUserId?: string | null }) {
  const { user } = useAuth();
  const demo = isDemoBuyerEmail(user?.email);
  const key = scope.venueId ? `v:${scope.venueId}` : scope.organizerUserId ? `o:${scope.organizerUserId}` : null;

  const events = useQuery({
    queryKey: ['go-live-signals', key],
    enabled: !!key,
    staleTime: 60_000,
    retry: 1,
    queryFn: async () => {
      const or = scope.venueId ? venueOwnEventsOr(scope.venueId) : orgOwnEventsOr(scope.organizerUserId as string);
      const { data, error } = await supabase
        .from('events')
        .select('id, title, start_at, end_at, ticketing_enabled, tables_enabled, venue_id, cancelled_at, status')
        .or(or)
        .order('start_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      const rows = (data ?? []) as GoLiveEventRow[];
      const now = Date.now();
      const upcoming = upcomingEvents(rows, now);
      const ids = upcoming.map((e) => e.id);
      const ticketIds = upcoming.filter((e) => e.ticketing_enabled === true).map((e) => e.id);
      const tableIds = upcoming.filter((e) => e.tables_enabled === true).map((e) => e.id);
      const venueIds = [...new Set(upcoming.filter((e) => e.tables_enabled === true && e.venue_id).map((e) => e.venue_id as string))];
      // Trois lectures existantes, chacune peut échouer seule : l'étape « Vente »
      // devient alors « impossible à vérifier » (null), sauf si une autre lecture
      // a déjà trouvé quelque chose d'ouvert.
      const [rounds, lists, eventPacks, venuePacks] = await Promise.all([
        ticketIds.length
          ? supabase.from('ticket_rounds').select('event_id').in('event_id', ticketIds).eq('hidden', false).limit(500)
          : Promise.resolve({ data: [], error: null }),
        ids.length
          ? supabase.from('guest_lists').select('event_id').in('event_id', ids).eq('is_active', true).limit(500)
          : Promise.resolve({ data: [], error: null }),
        tableIds.length
          ? supabase.from('table_packs').select('event_id').in('event_id', tableIds).eq('is_active', true).limit(500)
          : Promise.resolve({ data: [], error: null }),
        venueIds.length
          ? supabase.from('table_packs').select('venue_id').in('venue_id', venueIds).is('event_id', null).eq('is_active', true).limit(500)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const col = (r: { data: unknown[] | null }, k: string) => ((r.data ?? []) as Record<string, string | null>[]).map((x) => x[k]).filter((v): v is string => !!v);
      const summary = saleSummary(rows, {
        ticketEventIds: col(rounds, 'event_id'),
        guestListEventIds: col(lists, 'event_id'),
        packEventIds: col(eventPacks, 'event_id'),
        packVenueIds: col(venuePacks, 'venue_id'),
      }, now);
      const partialFailure = !!(rounds.error || lists.error || eventPacks.error || venuePacks.error);
      const saleOpen: boolean | null = summary.open.length > 0 ? true : partialFailure ? null : false;
      const featured = featuredEvent(rows, now);
      return {
        hasEvent: liveEvents(rows).length > 0,
        featuredTitle: featured?.title ?? null,
        saleOpen,
        saleKinds: summary.open,
        saleEventId: summary.eventId,
      };
    },
  });

  // Paiements. Club : `venue_payments_ready` (démo : toujours prêt, comme ses
  // checkouts simulés). Organisateur : la colonne miroir du profil ; le
  // contrôleur garde `useOrganizerStripe` pour la valeur, ceci ne sert qu'à
  // savoir si la lecture a abouti.
  const payments = useQuery({
    queryKey: ['go-live-payments', key, demo],
    enabled: !!key,
    staleTime: 60_000,
    retry: 1,
    queryFn: async (): Promise<boolean> => {
      if (scope.venueId) {
        if (demo) return true;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await supabase.rpc('venue_payments_ready' as any, { p_venue_id: scope.venueId });
        if (error) throw error;
        return data === true;
      }
      const { data, error } = await supabase.from('profiles')
        .select('stripe_connect_charges_enabled').eq('id', scope.organizerUserId as string).maybeSingle();
      if (error) throw error;
      return !!data?.stripe_connect_charges_enabled;
    },
  });

  const eventsFailed = events.isError;
  return {
    loading: events.isLoading || payments.isLoading,
    hasEvent: eventsFailed ? null : events.data?.hasEvent ?? false,
    featuredTitle: events.data?.featuredTitle ?? null,
    saleOpen: eventsFailed ? null : events.data?.saleOpen ?? false,
    saleKinds: (events.data?.saleKinds ?? []) as SaleKind[],
    /** Soirée que le bouton de l'étape ouvre (null = aucune soirée à venir). */
    saleEventId: events.data?.saleEventId ?? null,
    payments: payments.isError ? null : payments.data ?? false,
    retrying: events.isFetching || payments.isFetching,
    retry: () => { void events.refetch(); void payments.refetch(); },
  };
}
