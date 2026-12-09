import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { EventPriceRow } from '../lib/rates';

export interface EventRateRow {
  id: string;
  tablesEnabled: boolean;
  tablesSoldOut: boolean;
  soldOutPackIds: string[];
  customPrices: EventPriceRow[];
}

/** Réglages de vente des tables de plusieurs soirées : ouvert, « Complet », prix de la soirée (event_table_settings). */
export function useEventRateRows(eventIds: string[]) {
  const key = [...eventIds].sort().join(',');
  return useQuery({
    queryKey: ['vip', 'rates', 'events', key],
    enabled: eventIds.length > 0,
    staleTime: 15_000,
    queryFn: async (): Promise<Record<string, EventRateRow>> => {
      const [ev, st] = await Promise.all([
        supabase.from('events').select('id, tables_enabled, tables_sold_out, sold_out_pack_ids').in('id', eventIds),
        supabase.from('event_table_settings').select('event_id, custom_prices').in('event_id', eventIds),
      ]);
      if (ev.error) throw ev.error;
      if (st.error) throw st.error;
      const prices = new Map<string, EventPriceRow[]>();
      for (const s of st.data ?? []) prices.set(s.event_id, Array.isArray(s.custom_prices) ? (s.custom_prices as unknown as EventPriceRow[]) : []);
      const out: Record<string, EventRateRow> = {};
      for (const e of ev.data ?? []) {
        out[e.id] = {
          id: e.id, tablesEnabled: !!e.tables_enabled, tablesSoldOut: !!e.tables_sold_out,
          soldOutPackIds: Array.isArray(e.sold_out_pack_ids) ? (e.sold_out_pack_ids as string[]) : [],
          customPrices: prices.get(e.id) ?? [],
        };
      }
      return out;
    },
  });
}

/** Réservations payées ou confirmées d'une catégorie sur des soirées à venir (pour dire ce qu'un changement touche). */
export function useUpcomingBookings(packIds: string[]) {
  const key = [...packIds].sort().join(',');
  return useQuery({
    queryKey: ['vip', 'rates', 'bookings', key],
    enabled: packIds.length > 0,
    staleTime: 15_000,
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase.from('table_reservations')
        .select('id, events!inner(start_at)', { count: 'exact', head: true })
        .in('pack_id', packIds).in('status', ['paid', 'confirmed'])
        .gte('events.start_at', new Date(Date.now() - 6 * 3600_000).toISOString());
      if (error) throw error;
      return count ?? 0;
    },
  });
}
