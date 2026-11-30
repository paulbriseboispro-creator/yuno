import type { HubInboxItem, HubNight } from './CollabHubSpace';
import type { NightSpaceModel } from './model';

/**
 * Banc local du prototype v3 : les données d'exemple vivent dans `./bench/`
 * (jamais commité). Sans ce dossier, rien ne s'affiche et les écrans réels
 * restent ceux d'aujourd'hui. Uniquement en développement.
 */
interface BenchModule {
  nights?: Record<string, NightSpaceModel>;
  hub?: Record<'venue' | 'organizer', { nights: HubNight[]; inbox: HubInboxItem[] }>;
}

const mods = import.meta.env.DEV ? import.meta.glob<BenchModule>('./bench/*.ts', { eager: true }) : {};
const bench: BenchModule = Object.values(mods)[0] ?? {};

export function benchNight(key: string | null): NightSpaceModel | null {
  if (!key) return null;
  return bench.nights?.[key] ?? null;
}

export function benchHub(side: 'venue' | 'organizer', on: boolean) {
  return on ? bench.hub?.[side] ?? null : null;
}
