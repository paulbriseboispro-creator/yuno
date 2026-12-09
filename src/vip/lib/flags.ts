/**
 * L'interrupteur UNIQUE de la refonte VIP. Tant qu'il est à false :
 *   - le groupe « VIP » des barres latérales n'apparaît qu'au super admin et aux comptes démo ;
 *   - les anciennes pages (« Tables VIP », « Service VIP ») restent dans le menu et joignables ;
 *   - les anciennes adresses NE redirigent PAS (vipLegacyTarget n'est pas appliquée).
 * À true (quand la parité est prouvée, session vip-integration) : groupe VIP pour tous, anciennes entrées retirées du
 * menu, anciennes adresses redirigées. Les six adresses `…/vip/*` répondent dans les deux cas.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isDemoEmail } from '@/lib/demoPlan';

export const VIP_REFONTE_LIVE = false;

let superAdminCache: boolean | null = null;

/** Le groupe « VIP » est-il montré à ce compte ? (tous quand l'interrupteur est ouvert ; sinon super admin et démo). */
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
