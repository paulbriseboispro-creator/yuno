/**
 * Lectures de l'onglet 3D de la Console : l'état (`vip_3d_state`, une requête par portée et par soirée, partagée par
 * l'onglet, sa pastille et la garde de l'éditeur) et l'exemple « Casanova » lu dans le seau `vip-3d` (jamais un
 * fichier du dépôt : le bundle OTA ne grossit pas).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { VipRpcError } from '../../lib/rpc';
import { fetchVip3dState, vip3dErrorCode, vip3dStateKey, type Vip3dScope } from '../api';
import { readManifest } from '../manifest';
import type { EventVip3d, Manifest3d, Vip3dPackage, Vip3dPlanTable, Vip3dState } from '../types';
import { packageFileUrl, VIP_3D_BUCKET } from '../urls';
import { vip3dErrorKey } from './model';

export const SUPABASE_URL: string = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';

/** Le dossier de l'exemple dans le seau. Déposé par Yuno (lot démo) ; absent, « Voir l'exemple » ne s'affiche pas. */
export const EXAMPLE_PREFIX = 'exemple/casanova/';
export const EXAMPLE_SCENE = 'scene.json';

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

export function useInvalidateVip3d() {
  const qc = useQueryClient();
  return useCallback(() => { qc.invalidateQueries({ queryKey: ['vip-3d'] }); }, [qc]);
}

/** Paquet de l'exemple : le fichier de scène lu dans le seau. `null` tant qu'il n'est pas déposé. */
export function useVip3dExample(enabled: boolean) {
  return useQuery({
    queryKey: ['vip-3d', 'example'],
    enabled: enabled && !!SUPABASE_URL,
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<EventVip3d | null> => {
      const url = `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/${VIP_3D_BUCKET}/${EXAMPLE_PREFIX}${EXAMPLE_SCENE}`;
      try {
        const res = await fetch(url, { cache: 'force-cache' });
        if (!res.ok) return null;
        const raw: unknown = await res.json();
        const manifest: Manifest3d | null = readManifest(raw).manifest;
        if (!manifest) return null;
        return {
          package_id: 'example',
          scope: 'venue',
          bucket: VIP_3D_BUCKET,
          storage_prefix: EXAMPLE_PREFIX,
          plan_fingerprint: manifest.plan_fingerprint,
          client_picks: true,
          manifest,
          plan_tables: Object.keys(manifest.tables).map((k) => ({ id: k, number: k })),
        };
      } catch {
        return null;
      }
    },
  });
}

/** Le paquet d'un pro mis à la forme de la page client, pour « Voir comme un client » (rien n'est réservable). */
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
