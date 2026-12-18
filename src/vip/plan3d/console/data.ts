/**
 * Lectures de l'onglet 3D de la Console : l'état (`vip_3d_state`, une requête par portée et par soirée, partagée par
 * l'onglet, sa pastille et la garde de l'éditeur) et l'exemple « Casanova » lu dans le seau `vip-3d` (jamais un
 * fichier du dépôt : le bundle OTA ne grossit pas).
 */
import { reservationsByZoneOf } from '@/lib/tableZoneCapacity';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { vipRpc, VipRpcError } from '../../lib/rpc';
import { fetchVip3dState, fetchVip3dStats, vip3dErrorCode, vip3dStateKey, vip3dStatsKey, type Vip3dScope } from '../api';
import { NO_SOLD_OUT } from '@/lib/soldOut';
import { readManifest } from '../manifest';
import type { Pack3dInput, PageTablesInput, Zone3dInput } from '../model';
import type { EventVip3d, Manifest3d, Vip3dPackage, Vip3dPlanTable, Vip3dState, Vip3dStats } from '../types';
import { packageFileUrl, VIP_3D_BUCKET } from '../urls';
import { splitAvailability, type AvailabilityRow } from '../tableStates';
import { vip3dErrorKey } from './model';

export const SUPABASE_URL: string = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';

/** Le dossier de l'exemple dans le seau. Déposé par Yuno (lot démo) ; absent, « Voir l'exemple » ne s'affiche pas. */
export const EXAMPLE_PREFIX = 'exemple/casanova/';
export const EXAMPLE_SCENE = 'scene.json';
export const EXAMPLE_SIDE = 'example.json';

export function useVip3dState(scope: Vip3dScope, eventId: string | null, enabled: boolean) {
  const on = enabled && (!!scope.venueId || !!scope.organizerUserId);
  return useQuery({
    queryKey: vip3dStateKey(scope, eventId),
    enabled: on,
    staleTime: 30_000,
    retry: false,
    queryFn: async (): Promise<Vip3dConsoleState> => {
      try {
        return await fetchVip3dState(scope, eventId);
      } catch (e) {
        // Organisateur : la soirée de l'en-tête peut être celle d'un club qui l'accueille (partenaire, co-hôte) : la
        // base refuse d'en lire le plan pour la 3D. On montre alors l'état de ses salles, sans cette soirée.
        if (!scope.venueId && eventId && vip3dErrorCode(e) === 'not_allowed') {
          return { ...(await fetchVip3dState(scope, null)), foreign_event: true };
        }
        throw e;
      }
    },
  });
}

/** L'état rendu par la base, plus `foreign_event` : la soirée choisie n'est pas celle de cet organisateur. */
export type Vip3dConsoleState = Vip3dState & { foreign_event?: boolean };

/**
 * Les chiffres de la 3D (`vip_3d_stats`, migration 20270114100000). Fonction absente (404) ou en erreur : `null`, la
 * ligne ne s'affiche pas, aucune erreur à l'écran.
 */
export function useVip3dStats(scope: Vip3dScope, enabled: boolean) {
  return useQuery({
    queryKey: vip3dStatsKey(scope),
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<Vip3dStats | null> => {
      try {
        return await fetchVip3dStats(scope);
      } catch {
        return null;
      }
    },
  });
}

export function useInvalidateVip3d() {
  const qc = useQueryClient();
  return useCallback(() => { qc.invalidateQueries({ queryKey: ['vip-3d'] }); qc.invalidateQueries({ queryKey: ['vip-3d-stats'] }); }, [qc]);
}

/**
 * L'exemple de la Console (« Voir l'exemple ») : la scène du seau `vip-3d` (`exemple/casanova/scene.json`) et, à côté,
 * `example.json` = ce que la page Billets d'un club fournirait ({ zones, packs, tables: { <id>: { zone_id, number } } }).
 * Jamais un fichier du dépôt, jamais un prix inventé : un des deux fichiers absent ou illisible = pas d'exemple, le
 * bouton ne s'affiche pas.
 */
export interface Vip3dExample { vip3d: EventVip3d; page: PageTablesInput }

export function readExampleSide(raw: unknown): { page: PageTablesInput; tables: Record<string, { zone_id: string; number: string }> } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { zones?: unknown; packs?: unknown; tables?: unknown };
  if (!Array.isArray(r.zones) || !Array.isArray(r.packs) || !r.tables || typeof r.tables !== 'object') return null;
  const zones = (r.zones as Zone3dInput[]).filter((z) => z && typeof z.id === 'string' && typeof z.name === 'string' && typeof z.color === 'string');
  const packs = (r.packs as Pack3dInput[]).filter((x) => x && typeof x.id === 'string' && typeof x.zoneId === 'string' && Number.isFinite(x.basePrice));
  if (!zones.length || !packs.length) return null;
  const none = new Set<string>();
  return {
    page: { zones, packs, soldOut: NO_SOLD_OUT, reservationsByPack: {}, taken: none, blockedTonight: none, waitlist: false },
    tables: r.tables as Record<string, { zone_id: string; number: string }>,
  };
}

export function useVip3dExample(enabled: boolean) {
  return useQuery({
    queryKey: ['vip-3d', 'example'],
    enabled: enabled && !!SUPABASE_URL,
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<Vip3dExample | null> => {
      const base = `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/${VIP_3D_BUCKET}/${EXAMPLE_PREFIX}`;
      try {
        const [res, side] = await Promise.all([fetch(base + EXAMPLE_SCENE, { cache: 'force-cache' }), fetch(base + EXAMPLE_SIDE, { cache: 'force-cache' })]);
        if (!res.ok || !side.ok) return null;
        const manifest: Manifest3d | null = readManifest(await res.json()).manifest;
        const extra = readExampleSide(await side.json());
        if (!manifest || !extra) return null;
        return {
          page: extra.page,
          vip3d: {
            package_id: 'example',
            scope: 'venue',
            bucket: VIP_3D_BUCKET,
            storage_prefix: EXAMPLE_PREFIX,
            plan_fingerprint: manifest.plan_fingerprint,
            client_picks: true,
            manifest,
            plan_tables: Object.keys(manifest.tables).map((k) => ({ id: k, number: extra.tables[k]?.number ?? k, ...(extra.tables[k]?.zone_id ? { zone_id: extra.tables[k].zone_id } : {}) })),
          },
        };
      } catch {
        return null;
      }
    },
  });
}

export function packageAsEventVip3d(pkg: Vip3dPackage, scope: 'venue' | 'organizer', tables: Vip3dPlanTable[]): EventVip3d | null {
  if (!pkg.manifest) return null;
  return {
    package_id: pkg.id,
    scope,
    bucket: VIP_3D_BUCKET,
    storage_prefix: pkg.storage_prefix,
    plan_fingerprint: pkg.plan_fingerprint,
    client_picks: true,
    manifest: pkg.manifest,
    plan_tables: tables,
  };
}

/** Adresse publique d'un fichier d'un paquet (ou de l'exemple). */
export function fileUrl(prefix: string, file: string): string {
  return packageFileUrl(SUPABASE_URL, { storage_prefix: prefix }, file);
}

/** Une erreur d'une RPC 3D, avec la clé du message de l'onglet 3D (`VipConfirm` affiche `i18nKey`). */
export class Vip3dUiError extends VipRpcError {
  readonly key: string;
  constructor(key: string, raw: string) {
    super(raw, null);
    this.key = key;
  }
  get i18nKey(): string {
    return this.key;
  }
}

export function toVip3dUiError(e: unknown): Vip3dUiError {
  const raw = e instanceof Error ? e.message : String(e ?? '');
  return new Vip3dUiError(vip3dErrorKey(vip3dErrorCode(e), raw), raw);
}

/**
 * Tables prises et bloquées d'une soirée, pour l'aperçu en direct de la Console (même lecture et même séparation que
 * la page Billets : `get_event_table_availability` → `splitAvailability`). Sans soirée ou en erreur : aucune table
 * marquée (l'aperçu reste juste sur les catégories et les prix).
 */
export function useEventTableSplit(eventId: string | null) {
  return useQuery({
    queryKey: ['vip-3d', 'availability', eventId],
    enabled: !!eventId,
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      try {
        const rows = await vipRpc<AvailabilityRow[]>('get_event_table_availability', { p_event_id: eventId }) ?? [];
        // Places prises par catégorie : l'aperçu dit « Complet » exactement comme la page Billets et le paiement.
        return { ...splitAvailability(rows), byZone: reservationsByZoneOf(rows) };
      } catch {
        return null;
      }
    },
  });
}
