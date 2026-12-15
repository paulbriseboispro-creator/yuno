/**
 * L'interrupteur UNIQUE de la refonte VIP. Tant qu'il est à false :
 *   - l'entrée « VIP » des barres latérales (groupe Événements) n'apparaît qu'au super admin et aux comptes démo ;
 *   - les anciennes pages (« Tables VIP », « Service VIP ») restent dans le menu et joignables ;
 *   - les anciennes adresses NE redirigent PAS (vipLegacyTarget n'est pas appliquée).
 * À true (quand la parité est prouvée, session vip-integration) : entrée VIP pour tous, anciennes entrées retirées du
 * menu, anciennes adresses redirigées. Les six adresses `…/vip/*` répondent dans les deux cas.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isDemoEmail } from '@/lib/demoPlan';

export const VIP_REFONTE_LIVE = true;

let superAdminCache: boolean | null = null;

/** L'entrée « VIP » est-elle montrée à ce compte ? (tous quand l'interrupteur est ouvert ; sinon super admin et démo). */
export function useVipRefonteVisible(live: boolean = VIP_REFONTE_LIVE): boolean {
  const { user } = useAuth();
  const [superAdmin, setSuperAdmin] = useState<boolean>(superAdminCache === true);
  useEffect(() => {
    if (live || !user || superAdminCache !== null) return;
    let cancelled = false;
    supabase.rpc('is_super_admin').then(({ data }) => {
      superAdminCache = data === true;
      if (!cancelled) setSuperAdmin(superAdminCache);
    });
    return () => { cancelled = true; };
  }, [user, live]);
  if (live) return true;
  if (!user) return false;
  return superAdmin || isDemoEmail(user.email);
}

/**
 * L'interrupteur FRONT de la réservation de table en 3D (docs/audit/2026-12-11-reservation-3d/PLAN-CONSTRUCTION.md § 2.6).
 * Tant qu'il est à false, l'onglet « 3D » de Plan de salle n'apparaît qu'au super admin et aux comptes démo. Il a un
 * jumeau SERVEUR, `app_settings.vip_3d_enabled` : éteint, `get_event_vip_3d` ne rend un paquet qu'aux soirées du
 * périmètre démo, donc la page Billets de tout autre club reste celle d'aujourd'hui. Les deux s'allument ENSEMBLE.
 * L'admin (Pros › Plans 3D) est toujours visible du super admin.
 */
export const VIP_3D_LIVE = true;

/** L'onglet 3D de la Console est-il montré à ce compte ? (tous à l'ouverture ; avant : super admin et comptes démo). */
export function useVip3dVisible(live: boolean = VIP_3D_LIVE): boolean {
  return useVipRefonteVisible(live);
}
