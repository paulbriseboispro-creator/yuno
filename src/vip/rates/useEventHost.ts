import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Une soirée d'organisateur qui se déroule dans un club suit les catégories et la carte de CE club (event-scopées : seulement sans club). */
export function useEventHasClub(eventId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['vip', 'event-club', eventId],
    enabled: enabled && !!eventId,
    staleTime: 60_000,
    queryFn: async (): Promise<boolean> => {
      const { data } = await supabase.from('events').select('venue_id, partner_venue_id').eq('id', eventId as string).maybeSingle();
      return !!(data?.venue_id || data?.partner_venue_id);
    },
  });
}
