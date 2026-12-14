/**
 * Données de Pros › Plans 3D. Les RPC du socle passent par src/vip/plan3d/api.ts ; les deux du lot D
 * (migration 20270112100000 : interrupteur général, écart des plans) sont appelées ici, par le même `vipRpc`.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { vipRpc } from '@/vip/lib/rpc';
import { fetchAdminVip3dList, fetchAdminVip3dRequest } from '@/vip/plan3d/api';

export const P3D_QK = 'admin-plans3d';

export function usePlans3dList() {
  return useQuery({ queryKey: [P3D_QK, 'list'], staleTime: 20_000, queryFn: () => fetchAdminVip3dList(null) });
}

export type PlanDrift = Record<string, { changed: boolean; plan_updated_at: string | null }>;

/** Écart du plan des demandes ouvertes. Une panne (fonction pas encore en base) rend {} : la colonne reste vide. */
export function usePlanDrift() {
  return useQuery({
    queryKey: [P3D_QK, 'drift'],
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<PlanDrift> => {
      try { return (await vipRpc<PlanDrift>('admin_vip_3d_plan_drift', {})) ?? {}; } catch { return {}; }
    },
  });
}

export function usePlans3dRequest(id: string | null) {
  return useQuery({ queryKey: [P3D_QK, 'request', id], enabled: !!id, staleTime: 10_000, queryFn: () => fetchAdminVip3dRequest(id as string) });
}

/** Allume ou éteint `app_settings.vip_3d_enabled`. Motif obligatoire, écrit au journal d'audit. */
export function setVip3dEnabled(enabled: boolean, reason: string): Promise<{ enabled: boolean; was: boolean }> {
  return vipRpc('admin_vip_3d_set_enabled', { p_enabled: enabled, p_reason: reason });
}

export function usePlans3dRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: [P3D_QK] });
}
