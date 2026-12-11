/**
 * Données de la page Réservations : vip_tonight (la vérité du soir, temps réel), plus ce que vip_tonight ne rend pas et
 * dont la fiche a besoin, lu tel qu'en base avec les droits du pro : e-mail, champs d'argent de l'ancien service VIP
 * (mêmes colonnes, même mise en forme : TableMoneyBlock / annulation / avoirs restent ceux d'avant), note au client,
 * prix des catégories pour la soirée (D3).
 */
import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { mapVipReservation, VIP_RESERVATION_COLUMNS, type OwnerVipReservation, type VipReservationRow } from '@/hooks/useOwnerVipData';
import { useVipTonight } from '../lib/hooks';
import { toPlanV2 } from '../lib/plan';
import { categoryPrices, type CategoryPrice } from './rules';

export function useReservationsData(eventId: string | null) {
  const tonight = useVipTonight(eventId, { activityLimit: 200 });
  const data = tonight.data;

  // Détail des réservations (colonnes de l'ancien service VIP), relu à chaque relecture de vip_tonight.
  const details = useQuery({
    queryKey: ['vip', 'resa-details', eventId],
    enabled: !!eventId,
    staleTime: 5_000,
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from('table_reservations')
        .select(`${VIP_RESERVATION_COLUMNS}, table_zones(name, color), events(title)`)
        .eq('event_id', eventId as string);
      if (error) throw error;
      const map = new Map<string, OwnerVipReservation>();
      for (const row of (rows ?? []) as unknown as VipReservationRow[]) map.set(row.id, mapVipReservation(row));
      return map;
    },
  });
  const refetchDetails = details.refetch;
  useEffect(() => {
    if (tonight.dataUpdatedAt) void refetchDetails();
  }, [tonight.dataUpdatedAt, refetchDetails]);

  const zoneIds = useMemo(() => (data?.categories ?? []).map((c) => c.zone_id).sort().join(','), [data?.categories]);
  const pricing = useQuery({
    queryKey: ['vip', 'resa-pricing', eventId, zoneIds],
    enabled: !!eventId && zoneIds.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const ids = zoneIds.split(',');
      const [packs, settings] = await Promise.all([
        supabase.from('table_packs').select('id, zone_id, base_price, is_active, position').in('zone_id', ids).eq('is_active', true).order('position'),
        supabase.from('event_table_settings').select('custom_prices').eq('event_id', eventId as string).maybeSingle(),
      ]);
      if (packs.error) throw packs.error;
      return {
        packs: (packs.data ?? []).map((p) => ({ id: p.id, zone_id: p.zone_id, base_price: p.base_price != null ? Number(p.base_price) : null })),
        custom: (Array.isArray(settings.data?.custom_prices) ? settings.data?.custom_prices : []) as { packId?: string; customPrice?: number | string | null }[],
      };
    },
  });

  const plan = useMemo(() => toPlanV2(data?.plan?.layout ?? null), [data?.plan?.layout]);
  const blockedIds = useMemo(() => {
    const s = new Set<string>((data?.blocks ?? []).map((b) => b.table_id));
    for (const t of plan.tables) if (t.blocked) s.add(t.id);
    return s;
  }, [data?.blocks, plan.tables]);

  const prices: CategoryPrice[] = useMemo(
    () => categoryPrices(data?.categories ?? [], pricing.data?.packs ?? [], pricing.data?.custom),
    [data?.categories, pricing.data],
  );

  return { tonight, data, details: details.data, plan, blockedIds, prices };
}

/** Invités d'une réservation (tickets d'invités), pour « qui est entré ». Vide si la table n'a pas de tickets d'invités. */
export function useReservationGuests(reservationId: string | null, version: number) {
  return useQuery({
    queryKey: ['vip', 'resa-guests', reservationId, version],
    enabled: !!reservationId,
    staleTime: 5_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('table_reservation_guests')
        .select('id, guest_number, full_name, entry_scanned, entry_scanned_at')
        .eq('reservation_id', reservationId as string)
        .order('guest_number');
      if (error) throw error;
      return data ?? [];
    },
  });
}
