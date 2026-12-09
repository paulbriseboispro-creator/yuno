/** Lectures propres à Ce soir : l'horloge, la connexion, l'équipe de la soirée, la consigne du soir. */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { vipConsole } from '../lib/rpc';
import type { VipBrief } from '../lib/types';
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
 * Serveurs de la soirée : `vip_event_hosts` (passe 4 du socle) — invités de l'organisateur, staff `vip_host` du club,
 * secteurs et dernier geste de service (les gestes faits depuis la Console sont tracés « console » et n'y entrent
 * pas). Relu quand la soirée est relue (`tick` = dataUpdatedAt de vip_tonight : même rythme, pas de sondage en plus).
 */
export function useVipTeam(eventId: string | null, tick: number, now: number) {
  return useQuery({
    queryKey: ['vip', 'team', eventId, tick],
    enabled: !!eventId,
    staleTime: Infinity,
    queryFn: async (): Promise<HostRow[]> => {
      const hosts = await vipConsole.eventHosts(eventId as string);
      const sections = hosts.map((h) => ({ user_id: h.user_id, zone_ids: h.sections ?? [] }));
      const gestures = hosts.filter((h) => h.last_action_at).map((h) => ({ actor_user_id: h.user_id, actor_name: h.name, created_at: h.last_action_at as string }));
      const names = new Map(hosts.map((h) => [h.user_id, h.name] as const));
      return buildHosts(sections, gestures, names, now);
    },
  });
}

/** Consigne du soir : lue dans `vip_tonight.brief` (celle de la soirée, sinon celle du club), écrite ici. */
export type NightBrief = VipBrief;

export async function saveBrief(eventId: string, body: string): Promise<void> {
  await vipConsole.setEventBrief(eventId, body);
}
