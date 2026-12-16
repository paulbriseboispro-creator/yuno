/**
 * Le pouls de la nuit — état partagé des écrans staff et du hub équipe owner.
 *
 * Une seule RPC (get_staff_night_pulse) rend tout : l'événement du soir, les
 * attendus, le direct et l'équipe en poste. Le staff ne peut PAS lire ces
 * tables en direct (RLS par domaine), c'est la RPC SECURITY DEFINER qui
 * agrège — donc pas de Realtime table par table ici : un poll de 25 s.
 * (La RPC rend encore `brief`, la consigne du soir retirée le 16/12 : plus
 * aucun écran ne la lit.)
 */

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface PulseTeamMember {
  user_id: string;
  name: string;
  title: string | null;
  avatar_url: string | null;
  role: string | null;
  started_at: string;
  ended_at: string | null;
}

export interface NightPulse {
  venue_id: string;
  night_date: string;
  night_start: string;
  event: { id: string; title: string; start_at: string; end_at: string } | null;
  expected: {
    tickets_sold: number;
    guest_list: number;
    vip_tables: number;
    capacity: number | null;
  };
  live: {
    entries: number;
    entries_last10: number;
    gl_scanned: number;
    vip_arrived: number;
    bar_backlog: number;
    bar_oldest_min: number | null;
    bar_ready: number;
    bar_served_tonight: number;
    out_of_stock: string[];
    cloak_active: number;
    cloak_retrieved: number;
    incidents: number;
  };
  team: PulseTeamMember[];
}

const pulseKey = (venueId: string | null) => ['staff-night-pulse', venueId ?? 'none'] as const;

export function useStaffNightPulse(venueId: string | null) {
  const { data, isLoading, refetch } = useQuery({
    queryKey: pulseKey(venueId),
    queryFn: async (): Promise<NightPulse | null> => {
      const { data: pulse, error } = await supabase.rpc('get_staff_night_pulse', {
        p_venue_id: venueId,
      });
      if (error) throw error;
      return pulse as unknown as NightPulse;
    },
    enabled: !!venueId,
    // Les tuiles vivent au rythme du service : 25 s suffit (le centre de
    // commandement owner poll à 10-30 s), et c'est UNE requête, pas huit.
    refetchInterval: 25_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    retry: 1,
  });

  return { pulse: data ?? null, loading: isLoading, refetch };
}
