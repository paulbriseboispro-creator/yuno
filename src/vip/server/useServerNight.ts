/**
 * Les données de l'app du serveur VIP, pour UNE soirée (portée S1 : la base dit quelles soirées la personne sert,
 * `get_my_vip_events`). Une lecture agrégée, `vip_tonight` (la même que la Console « Ce soir »), plus la carte complète
 * (bouteilles cachées aux clients comprises : c'est le personnel), les moments, et à la demande les consos et les
 * invités d'une table.
 *
 * TEMPS RÉEL SOBRE (constat C12) : un événement ne relit PAS toute la soirée. Un changement de statut (réservation,
 * commande, appel, conso) est appliqué tel quel dans le cache ; seule une ligne NOUVELLE dont la base doit calculer
 * le contenu (nouvelle commande avec ses articles, nouveau client) déclenche une relecture, groupée (2 s) et jamais
 * deux à la fois. Plus une relecture de sûreté toutes les 90 s et au retour du réseau / de l'app.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useStaffIdentity } from '@/hooks/useStaffIdentity';
import { vipRpc } from '../lib/rpc';
import type { VipRequest, VipTonight } from '../lib/types';
import type { ServerMoment } from './todo';

const untyped = supabase as unknown as SupabaseClient;

export interface ServerEvent {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  venueId: string | null;
  organizerUserId: string | null;
  hostName: string | null;
}

export interface ServerMenuItem {
  id: string;
  name: string;
  /** Marque (facultative), cherchée avec le nom. */
  brand: string | null;
  category: string;
  price: number;
  hiddenFromClients: boolean;
  position: number;
}

export interface ServerConsumption {
  id: string;
  itemName: string;
  quantity: number;
  totalPrice: number;
  servedAt: string;
}

export interface ServerGuest {
  id: string;
  guestNumber: number;
  fullName: string | null;
  qrCode: string;
  entryScanned: boolean;
  entryScannedAt: string | null;
}

const EVENT_KEY = 'yuno:vip-server:event';
const EIGHT_HOURS = 8 * 3600_000;

/** La soirée par défaut : celle en cours, sinon la prochaine. Pur. */
export function pickDefaultEvent(events: ServerEvent[], wanted: string | null, now = Date.now()): string | null {
  if (wanted && events.some((e) => e.id === wanted)) return wanted;
  const live = events.find((e) => new Date(e.startAt).getTime() - 6 * 3600_000 <= now && new Date(e.endAt).getTime() >= now);
  return live?.id ?? events[0]?.id ?? null;
}

export function useServerNight() {
  const identity = useStaffIdentity();
  const qc = useQueryClient();
  const instance = useId();
  const scopeKey = `${identity.identity?.vipClubVenueId ?? ''}|${(identity.identity?.vipOrganizerUserIds ?? []).join(',')}`;
  const hasScope = !!identity.identity?.vipClubVenueId || (identity.identity?.vipOrganizerUserIds?.length ?? 0) > 0;

  // ── Soirées que la personne sert ──
  const eventsQ = useQuery({
    queryKey: ['vip', 'server', 'events', scopeKey],
    enabled: !identity.loading && hasScope,
    staleTime: 60_000,
    queryFn: async (): Promise<ServerEvent[]> => {
      const { data, error } = await untyped.rpc('get_my_vip_events');
      if (error) throw error;
      type Row = { event_id: string; title: string | null; start_at: string; end_at: string | null; venue_id: string | null; organizer_user_id: string | null; host_name: string | null };
      return ((data ?? []) as Row[]).map((e) => ({
        id: e.event_id, title: e.title ?? '', startAt: e.start_at,
        endAt: e.end_at ?? new Date(new Date(e.start_at).getTime() + EIGHT_HOURS).toISOString(),
        venueId: e.venue_id, organizerUserId: e.organizer_user_id, hostName: e.host_name,
      }));
    },
  });
  const events = useMemo(() => eventsQ.data ?? [], [eventsQ.data]);
  const [wanted, setWanted] = useState<string | null>(() => {
    try { return localStorage.getItem(EVENT_KEY); } catch { return null; }
  });
  const eventId = useMemo(() => pickDefaultEvent(events, wanted), [events, wanted]);
  const event = events.find((e) => e.id === eventId) ?? null;
  const selectEvent = useCallback((id: string) => {
    setWanted(id);
    try { localStorage.setItem(EVENT_KEY, id); } catch { /* navigation privée */ }
  }, []);

  // ── La soirée ──
  const tonightKey = useMemo(() => ['vip', 'server', 'tonight', eventId] as const, [eventId]);
  const tonightQ = useQuery({
    queryKey: tonightKey,
    enabled: !!eventId,
    refetchInterval: 90_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: () => vipRpc<VipTonight>('vip_tonight', { p_event_id: eventId, p_activity_limit: 30 }),
  });

  // ── Carte complète de la soirée (club de la soirée, sinon la soirée : règle de `_table_menu_scope`) ──
  const menuQ = useQuery({
    queryKey: ['vip', 'server', 'menu', eventId, event?.venueId ?? null],
    enabled: !!eventId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ServerMenuItem[]> => {
      let q = untyped.from('vip_menu_items').select('id, name, brand, category, price, position, hidden_from_clients').eq('is_active', true);
      q = event?.venueId ? q.eq('venue_id', event.venueId) : q.eq('event_id', eventId);
      const { data, error } = await q.order('position', { ascending: true });
      if (error) throw error;
      type Row = { id: string; name: string; brand: string | null; category: string | null; price: number | null; position: number | null; hidden_from_clients: boolean | null };
      return ((data ?? []) as Row[]).map((m) => ({
        id: m.id, name: m.name, brand: m.brand ?? null, category: m.category || 'other', price: Number(m.price) || 0,
        hiddenFromClients: !!m.hidden_from_clients, position: m.position ?? 0,
      }));
    },
  });

  // ── Moments prévus ──
  const momentsKey = useMemo(() => ['vip', 'server', 'moments', eventId] as const, [eventId]);
  const momentsQ = useQuery({
    queryKey: momentsKey,
    enabled: !!eventId,
    refetchInterval: 120_000,
    queryFn: async (): Promise<ServerMoment[]> => {
      const { data, error } = await untyped.from('vip_service_moments')
        .select('id, table_reservation_id, kind, label, scheduled_at, status')
        .eq('event_id', eventId).neq('status', 'cancelled').order('scheduled_at', { ascending: true });
      if (error) throw error;
      type Row = { id: string; table_reservation_id: string; kind: string; label: string | null; scheduled_at: string; status: ServerMoment['status'] };
      return ((data ?? []) as Row[]).map((m) => ({ id: m.id, reservationId: m.table_reservation_id, kind: m.kind, label: m.label, scheduledAt: m.scheduled_at, status: m.status }));
    },
  });

  // ── Temps réel sobre ──
  const [channelOk, setChannelOk] = useState(true);
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRefetch = useCallback(() => {
    if (refetchTimer.current) return; // une relecture est déjà prévue : on la laisse partir seule
    refetchTimer.current = setTimeout(() => {
      refetchTimer.current = null;
      void qc.invalidateQueries({ queryKey: tonightKey });
    }, 2000);
  }, [qc, tonightKey]);

  useEffect(() => {
    if (!eventId) return;
    const patch = (fn: (t: VipTonight) => VipTonight | null) => {
      const cur = qc.getQueryData<VipTonight>(tonightKey);
      if (!cur) return;
      const next = fn(cur);
      if (next) qc.setQueryData(tonightKey, next); else scheduleRefetch();
    };
    type Row = Record<string, unknown>;
    let closed = false;
    const ch = supabase.channel(`vip-server-${eventId}-${instance}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_reservations', filter: `event_id=eq.${eventId}` }, (p) => {
        const n = p.new as Row;
        if (p.eventType !== 'UPDATE') { scheduleRefetch(); return; }
        patch((t) => {
          if (!t.reservations.some((r) => r.id === n.id)) return null;
          const keys = ['vip_status', 'assigned_table_id', 'checked_in_at', 'entry_scanned', 'entry_scanned_at', 'finished_at', 'status', 'placement_status', 'guest_count'] as const;
          return { ...t, reservations: t.reservations.map((r) => {
            if (r.id !== n.id) return r;
            const u = { ...r } as Record<string, unknown>;
            for (const k of keys) if (k in n) u[k] = n[k];
            return u as unknown as typeof r;
          }) };
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vip_table_orders', filter: `event_id=eq.${eventId}` }, (p) => {
        const n = (p.new ?? p.old) as Row;
        if (p.eventType !== 'UPDATE') { scheduleRefetch(); return; }
        patch((t) => {
          if (!t.orders.some((o) => o.id === n.id)) return t.reservations.some((r) => r.id === n.table_reservation_id) ? null : t;
          return { ...t, orders: t.orders.map((o) => (o.id === n.id ? {
            ...o, status: n.status as typeof o.status, total_amount: (n.total_amount as number | null) ?? o.total_amount,
            confirmed_at: (n.confirmed_at as string | null) ?? o.confirmed_at, served_at: (n.served_at as string | null) ?? o.served_at,
          } : o)) };
        });
        // Modifiée à la relecture : ses lignes ont pu changer.
        if (n.total_amount !== undefined) {
          const cur = qc.getQueryData<VipTonight>(tonightKey)?.orders.find((o) => o.id === n.id);
          if (cur && cur.total_amount != null && Number(cur.total_amount) !== Number(n.total_amount)) scheduleRefetch();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vip_table_requests', filter: `event_id=eq.${eventId}` }, (p) => {
        const n = p.new as Row & Partial<VipRequest>;
        patch((t) => {
          if (p.eventType === 'DELETE') return null;
          const live = n.status === 'open' || n.status === 'ack';
          const others = t.requests.filter((q) => q.id !== n.id);
          if (!live) return { ...t, requests: others };
          const row: VipRequest = {
            id: String(n.id), reservation_id: String(n.reservation_id), table_id: (n.table_id as string | null) ?? null,
            kind: n.kind === 'bill' ? 'bill' : 'call', status: n.status as VipRequest['status'], source: (n.source as VipRequest['source']) ?? 'client_qr',
            client_first_name: (n.client_first_name as string | null) ?? null, created_at: String(n.created_at), ack_at: (n.ack_at as string | null) ?? null,
          };
          return { ...t, requests: [...others, row] };
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vip_consumptions', filter: `event_id=eq.${eventId}` }, (p) => {
        const n = p.new as Row;
        // Sans droit d'argent, `consumed` vaut NULL et le solde (`balance`) se relit : ne jamais rajouter un montant ici.
        const hidden = qc.getQueryData<VipTonight>(tonightKey)?.money_visible === false;
        if (p.eventType !== 'INSERT' || hidden) { scheduleRefetch(); return; }
        patch((t) => (t.reservations.some((r) => r.id === n.table_reservation_id)
          ? { ...t, reservations: t.reservations.map((r) => (r.id === n.table_reservation_id ? { ...r, consumed: (Number(r.consumed) || 0) + (Number(n.total_price) || 0) } : r)) }
          : t));
        void qc.invalidateQueries({ queryKey: ['vip', 'server', 'consos', n.table_reservation_id] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vip_service_moments', filter: `event_id=eq.${eventId}` }, () => {
        void qc.invalidateQueries({ queryKey: momentsKey });
      })
      .subscribe((status) => {
        if (closed) return;
        if (status === 'SUBSCRIBED') setChannelOk(true);
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setChannelOk(false);
      });
    return () => {
      closed = true;
      if (refetchTimer.current) { clearTimeout(refetchTimer.current); refetchTimer.current = null; }
      void supabase.removeChannel(ch);
    };
  }, [eventId, instance, qc, tonightKey, momentsKey, scheduleRefetch]);

  const refresh = useCallback(() => Promise.all([
    qc.invalidateQueries({ queryKey: tonightKey }),
    qc.invalidateQueries({ queryKey: momentsKey }),
  ]), [qc, tonightKey, momentsKey]);

  return {
    identity: identity.identity,
    identityLoading: identity.loading,
    noScope: !identity.loading && !hasScope,
    events,
    eventsLoading: eventsQ.isLoading,
    eventsError: eventsQ.isError,
    event,
    eventId,
    selectEvent,
    tonight: tonightQ.data ?? null,
    tonightLoading: tonightQ.isLoading && !!eventId,
    tonightError: tonightQ.isError,
    menu: menuQ.data ?? [],
    moments: momentsQ.data ?? [],
    channelOk,
    refresh,
  };
}

/** Consos d'une table (grand livre), lues quand la fiche est ouverte. */
export function useTableConsumptions(reservationId: string | null) {
  return useQuery({
    queryKey: ['vip', 'server', 'consos', reservationId],
    enabled: !!reservationId,
    staleTime: 15_000,
    queryFn: async (): Promise<ServerConsumption[]> => {
      const { data, error } = await supabase.from('vip_consumptions').select('id, item_name, quantity, total_price, served_at')
        .eq('table_reservation_id', reservationId as string).order('served_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map((c) => ({ id: c.id, itemName: c.item_name, quantity: c.quantity, totalPrice: Number(c.total_price) || 0, servedAt: c.served_at }));
    },
  });
}

/** Invités d'une table (un QR par personne, n° 0 = le titulaire), lus quand la fiche est ouverte. */
export function useTableGuests(reservationId: string | null) {
  return useQuery({
    queryKey: ['vip', 'server', 'guests', reservationId],
    enabled: !!reservationId,
    staleTime: 15_000,
    refetchInterval: 30_000,
    queryFn: async (): Promise<ServerGuest[]> => {
      const { data, error } = await untyped.from('table_reservation_guests')
        .select('id, guest_number, full_name, qr_code, entry_scanned, entry_scanned_at')
        .eq('reservation_id', reservationId).order('guest_number', { ascending: true });
      if (error) throw error;
      type Row = { id: string; guest_number: number; full_name: string | null; qr_code: string; entry_scanned: boolean; entry_scanned_at: string | null };
      return ((data ?? []) as Row[]).map((g) => ({ id: g.id, guestNumber: g.guest_number, fullName: g.full_name, qrCode: g.qr_code, entryScanned: g.entry_scanned, entryScannedAt: g.entry_scanned_at }));
    },
  });
}
