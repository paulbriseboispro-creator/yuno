/**
 * Hooks de lecture de la refonte VIP, UNE implémentation pour les trois Consoles (club, manager, organisateur) et
 * l'app du serveur. La portée vient de useVenueContext (le seul endroit qui sait si l'on est club, manager ou orga, et
 * pour quelle organisation travaille un membre d'équipe).
 */
import { useCallback, useContext, useEffect, useId, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useVenueContext } from '@/hooks/useVenueContext';
import { orgEventsOr, venueEventsOr } from '@/lib/coorg';
import { ManagerVenueContext } from '@/contexts/ManagerVenueContext';
import { vipRpc } from './rpc';
import { vipPagesAllowed, type VipPage } from './routes';
import type { VipCategory, VipMenuAdmin, VipOverviewEvent, VipScope, VipTonight } from './types';

const PREFIX: Record<VipScope['mode'], VipScope['prefix']> = { owner: '/owner', manager: '/manager', organizer: '/organizer-app' };

/** Portée de la Console : club (owner, manager) ou organisation (orga, membre d'équipe). */
/** Pages VIP ouvertes à ce compte (manager « Service VIP » seul : ni Plan ni Tables et tarifs, D-I6). */
export function useVipPagesAllowed(): Set<VipPage> {
  const ctx = useVenueContext();
  const manager = useContext(ManagerVenueContext);
  const canTables = manager?.permissions.canManageTables ?? true;
  return useMemo(() => vipPagesAllowed(ctx.mode, manager ? { canManageTables: canTables } : null), [ctx.mode, manager, canTables]);
}

/**
 * Ce compte voit-il les chiffres de vente (valeur « si tout est vendu », totaux par catégorie) ? Un manager sans finance
 * ni analytique : non (même règle que _vip_sees_money côté base). Club et organisateur : oui. Les PRIX (tarifs, carte)
 * restent visibles : il faut les voir pour les écrire.
 */
export function useVipSeesSales(): boolean {
  const manager = useContext(ManagerVenueContext);
  if (!manager) return true;
  return manager.permissions.canViewFinance || manager.permissions.canViewAnalytics;
}

export function useVipScope(): VipScope {
  const ctx = useVenueContext();
  return useMemo(() => ({
    mode: ctx.mode,
    prefix: PREFIX[ctx.mode],
    venueId: ctx.scope === 'venue' ? ctx.venueId : null,
    organizerUserId: ctx.scope === 'organizer' ? ctx.organizerUserId : null,
    loading: ctx.loading,
  }), [ctx.mode, ctx.scope, ctx.venueId, ctx.organizerUserId, ctx.loading]);
}

export interface VipEventOption {
  id: string;
  title: string;
  startAt: string;
  endAt: string | null;
  tablesEnabled: boolean;
}

/** Fin d'une soirée : end_at, sinon début + 8 h (règle des autres écrans). */
export function eventEnd(e: Pick<VipEventOption, 'startAt' | 'endAt'>): number {
  return e.endAt ? new Date(e.endAt).getTime() : new Date(e.startAt).getTime() + 8 * 3600_000;
}

/** Soirée choisie par défaut : celle en cours, sinon la prochaine, sinon la dernière passée. Pur. */
export function defaultVipEvent(events: VipEventOption[], now = Date.now()): string | null {
  const live = events.filter((e) => new Date(e.startAt).getTime() - 6 * 3600_000 <= now && eventEnd(e) >= now);
  if (live.length) return live.sort((a, b) => a.startAt.localeCompare(b.startAt))[0].id;
  const next = events.filter((e) => new Date(e.startAt).getTime() > now).sort((a, b) => a.startAt.localeCompare(b.startAt));
  if (next.length) return next[0].id;
  const past = [...events].sort((a, b) => b.startAt.localeCompare(a.startAt));
  return past[0]?.id ?? null;
}

/** Soirées de la portée qui ont leurs tables ouvertes (sélecteur des pages Réservations, Ce soir, Plan…). */
export function useVipEvents(scope: VipScope, opts: { includeClosed?: boolean } = {}) {
  const key = scope.venueId ?? scope.organizerUserId;
  return useQuery({
    queryKey: ['vip', 'events', scope.mode, key, !!opts.includeClosed],
    enabled: !scope.loading && !!key,
    staleTime: 60_000,
    queryFn: async (): Promise<VipEventOption[]> => {
      let q = supabase.from('events').select('id, title, start_at, end_at, tables_enabled')
        .or(scope.venueId ? venueEventsOr(scope.venueId) : orgEventsOr(scope.organizerUserId as string))
        .eq('is_active', true)
        .is('external_source', null)
        .order('start_at', { ascending: false })
        .limit(120);
      if (!opts.includeClosed) q = q.eq('tables_enabled', true);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []).map((e) => ({ id: e.id, title: e.title, startAt: e.start_at, endAt: e.end_at, tablesEnabled: !!e.tables_enabled }));
    },
  });
}

/** La soirée choisie vit dans l'adresse (`?event=`) : un lien ouvre la bonne soirée, le retour arrière aussi. */
export function useVipSelectedEvent(events: VipEventOption[] | undefined): [string | null, (id: string) => void] {
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get('event');
  const valid = fromUrl && events?.some((e) => e.id === fromUrl) ? fromUrl : null;
  const fallback = useMemo(() => (events ? defaultVipEvent(events) : null), [events]);
  const select = useCallback((id: string) => {
    setParams((p) => { const n = new URLSearchParams(p); n.set('event', id); return n; }, { replace: true });
  }, [setParams]);
  return [valid ?? fallback, select];
}

export function useVipOverview(scope: VipScope) {
  const key = scope.venueId ?? scope.organizerUserId;
  return useQuery({
    queryKey: ['vip', 'overview', scope.mode, key],
    enabled: !scope.loading && !!key,
    staleTime: 30_000,
    queryFn: () => vipRpc<VipOverviewEvent[]>('vip_overview', { p_venue_id: scope.venueId, p_organizer_user_id: scope.venueId ? null : scope.organizerUserId }),
  });
}

/** Catégories : club → celles du club ; organisateur → celles de la soirée (zones event-scopées). */
export function useVipCategories(scope: VipScope, eventId: string | null) {
  const venueId = scope.venueId;
  const enabled = !scope.loading && (!!venueId || !!eventId);
  return useQuery({
    queryKey: ['vip', 'categories', venueId ?? `event:${eventId}`],
    enabled,
    staleTime: 30_000,
    queryFn: () => vipRpc<VipCategory[]>('vip_categories', venueId ? { p_venue_id: venueId, p_event_id: null } : { p_venue_id: null, p_event_id: eventId }),
  });
}

export function useVipMenuAdmin(scope: VipScope, eventId: string | null) {
  const venueId = scope.venueId;
  return useQuery({
    queryKey: ['vip', 'menu', venueId ?? `event:${eventId}`],
    enabled: !scope.loading && (!!venueId || !!eventId),
    staleTime: 30_000,
    queryFn: () => vipRpc<VipMenuAdmin>('vip_menu_admin', venueId ? { p_venue_id: venueId, p_event_id: null } : { p_venue_id: null, p_event_id: eventId }),
  });
}

/** Tables suivies en direct pour une soirée (filtre `event_id=eq.`). */
const LIVE_TABLES = ['table_reservations', 'vip_table_orders', 'vip_table_requests', 'vip_activity'] as const;

/**
 * Une soirée en service (Réservations, Ce soir, app du serveur) : vip_tonight, relu au moindre changement en temps réel
 * (débouncé), toutes les 60 s, et au retour sur l'onglet. Un canal PAR INSTANCE (deux montages = deux canaux).
 */
export function useVipTonight(eventId: string | null, opts: { live?: boolean; activityLimit?: number } = {}) {
  const live = opts.live !== false;
  const qc = useQueryClient();
  const instance = useId();
  const queryKey = useMemo(() => ['vip', 'tonight', eventId, opts.activityLimit ?? 50], [eventId, opts.activityLimit]);
  const query = useQuery({
    queryKey,
    enabled: !!eventId,
    refetchInterval: live ? 60_000 : false,
    refetchOnWindowFocus: live,
    queryFn: () => vipRpc<VipTonight>('vip_tonight', { p_event_id: eventId, p_activity_limit: opts.activityLimit ?? 50 }),
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!eventId || !live) return;
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => { qc.invalidateQueries({ queryKey }); }, 400);
    };
    let channel = supabase.channel(`vip-tonight-${eventId}-${instance}`);
    for (const table of LIVE_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `event_id=eq.${eventId}` }, refresh);
    }
    channel.subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(channel);
    };
  }, [eventId, live, instance, qc, queryKey]);
  return query;
}

/** Invalide toutes les lectures VIP (après un geste qui change plusieurs pages). */
export function useVipInvalidate() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: ['vip'] }), [qc]);
}

/**
 * Plan VIVANT d'une portée, lu tel qu'en base (venue_floor_plans) : soirée → son plan, sinon celui de son club ;
 * club sans soirée → le plan du club. Sert l'aperçu en lecture tant que vip_tonight n'est pas là (et l'éditeur).
 */
export function useVipLivePlan(scope: VipScope, eventId: string | null) {
  return useQuery({
    queryKey: ['vip', 'live-plan', scope.venueId, eventId],
    enabled: !scope.loading && (!!scope.venueId || !!eventId),
    staleTime: 30_000,
    queryFn: async () => {
      type Row = { id: string; layout: unknown; background_image_url: string | null; updated_at: string; event_id: string | null };
      if (eventId) {
        const { data, error } = await supabase.from('venue_floor_plans').select('id, layout, background_image_url, updated_at, event_id').eq('event_id', eventId).maybeSingle();
        if (error) throw error;
        if (data) return data as Row;
      }
      let club = scope.venueId;
      if (!club && eventId) {
        const { data: ev } = await supabase.from('events').select('venue_id, partner_venue_id').eq('id', eventId).maybeSingle();
        club = ev?.venue_id ?? ev?.partner_venue_id ?? null;
      }
      if (!club) return null;
      const { data, error } = await supabase.from('venue_floor_plans').select('id, layout, background_image_url, updated_at, event_id').eq('venue_id', club).is('event_id', null).maybeSingle();
      if (error) throw error;
      return (data as Row | null) ?? null;
    },
  });
}

/** Zones (catégories) d'une portée, lues telles qu'en base — couleurs du plan en lecture. */
export function useVipZones(scope: VipScope, eventId: string | null) {
  return useQuery({
    queryKey: ['vip', 'zones', scope.venueId, eventId],
    enabled: !scope.loading && (!!scope.venueId || !!eventId),
    staleTime: 60_000,
    queryFn: async () => {
      const filters = [eventId ? `event_id.eq.${eventId}` : null, scope.venueId ? `and(venue_id.eq.${scope.venueId},event_id.is.null)` : null].filter(Boolean).join(',');
      const { data, error } = await supabase.from('table_zones').select('id, name, color, position').or(filters).order('position');
      if (error) throw error;
      return (data ?? []).map((z) => ({ zone_id: z.id, name: z.name, color: z.color }));
    },
  });
}
