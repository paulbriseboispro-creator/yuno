/** Lectures propres à Ce soir : l'horloge, la connexion, l'équipe de la soirée, la consigne du soir. */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { VipScope } from '../lib/types';
import { buildHosts, type HostRow } from './rules';

/** `Date.now()` rafraîchi à intervalle fixe (les « depuis N min » avancent sans relire la base). */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/**
 * Connexion perdue → (retour) « rattrapé » pendant quelques secondes. `lost` vient de la page (hors ligne, lecture en
 * échec ou trop vieille) ; le hook ne fait que garder la trace du retour.
 */
export function useConnectionNotice(lost: boolean, recoveredMs = 5_000): 'lost' | 'recovered' | null {
  const was = useRef(false);
  const [recovered, setRecovered] = useState(false);
  useEffect(() => {
    if (lost) { was.current = true; setRecovered(false); return; }
    if (!was.current) return;
    was.current = false;
    setRecovered(true);
    const id = setTimeout(() => setRecovered(false), recoveredMs);
    return () => clearTimeout(id);
  }, [lost, recoveredMs]);
  return lost ? 'lost' : recovered ? 'recovered' : null;
}

/**
 * Serveurs de la soirée : secteurs réglés (`vip_host_sections`) + qui a fait un geste (`vip_activity`, rôle staff, 3 h),
 * relu quand la soirée est relue (`tick` = dataUpdatedAt de vip_tonight : même rythme, pas de sondage en plus). Les
 * noms viennent de `profiles` quand la RLS les laisse lire, sinon du nom écrit dans le fil.
 */
export function useVipTeam(eventId: string | null, tick: number, now: number) {
  return useQuery({
    queryKey: ['vip', 'team', eventId, tick],
    enabled: !!eventId,
    staleTime: Infinity,
    queryFn: async (): Promise<HostRow[]> => {
      const since = new Date(Date.now() - 3 * 3600_000).toISOString();
      const [sec, act] = await Promise.all([
        supabase.from('vip_host_sections' as never).select('user_id, zone_ids').eq('event_id', eventId as string),
        supabase.from('vip_activity' as never).select('actor_user_id, actor_name, created_at').eq('event_id', eventId as string).eq('actor_role', 'staff').gte('created_at', since).order('created_at', { ascending: false }).limit(300),
      ]);
      if (sec.error) throw sec.error;
      if (act.error) throw act.error;
      const sections = (sec.data ?? []) as unknown as { user_id: string; zone_ids: string[] }[];
      const gestures = (act.data ?? []) as unknown as { actor_user_id: string | null; actor_name: string | null; created_at: string }[];
      const ids = [...new Set([...sections.map((s) => s.user_id), ...gestures.map((g) => g.actor_user_id).filter((x): x is string => !!x)])];
      const names = new Map<string, string | null>();
      if (ids.length) {
        const { data } = await supabase.from('profiles').select('id, first_name, last_name, staff_display_name').in('id', ids);
        for (const p of data ?? []) {
          const last = p.last_name ? ` ${p.last_name.charAt(0)}.` : '';
          names.set(p.id, p.staff_display_name || (p.first_name ? `${p.first_name}${last}` : null));
        }
      }
      return buildHosts(sections, gestures, names, now);
    },
  });
}

export interface NightBrief { id: string; body: string; updated_at: string }

/** Consigne du soir (`staff_briefs`, club seulement : une par club et par nuit de Paris). null = aucune. */
export function useNightBrief(scope: VipScope, clubId: string | null | undefined) {
  return useQuery({
    queryKey: ['vip', 'brief', clubId],
    enabled: !!clubId && !scope.loading,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<NightBrief | null> => {
      const { data: night, error: e1 } = await supabase.rpc('paris_night_date');
      if (e1) throw e1;
      const { data, error } = await supabase.from('staff_briefs').select('id, body, updated_at').eq('venue_id', clubId as string).eq('night_date', night as unknown as string).maybeSingle();
      if (error) throw error;
      return (data as NightBrief | null) ?? null;
    },
  });
}

export async function saveBrief(venueId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('upsert_staff_brief', { p_venue_id: venueId, p_body: body });
  if (error) throw error;
}
