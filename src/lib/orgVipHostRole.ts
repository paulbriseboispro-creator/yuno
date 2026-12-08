import { supabase } from '@/integrations/supabase/client';

/**
 * Serveur VIP d'un ORGANISATEUR : un poste `org_staff` (role = 'vip_host', invitation acceptée), jamais le rôle
 * global `user_roles.vip_host` (S1 bis, 08/12/2026).
 *
 * Pourquoi : les portes d'un CLUB lisent `has_role('vip_host') AND profiles.venue_id = club`. Un rôle global posé par
 * un organisateur faisait de la personne le serveur VIP du club inscrit sur son profil (un ancien poste suffit).
 * Aucun droit sur un club ne doit naître d'un poste chez un organisateur : côté base, la porte de l'organisateur est
 * `_is_event_org_vip_staff` / `is_event_org_vip_host`.
 *
 * Côté app, on ajoute donc `vip_host` à la liste des rôles LUS quand la personne a ce poste, pour que la route
 * `/vip-host`, les cartes d'accès du profil et l'accueil Yuno Pro l'ouvrent. Ce n'est qu'un affichage : la base
 * refuse tout ce que la personne n'a pas le droit de faire.
 */
export async function hasOrgVipHostPost(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('org_staff')
    .select('id')
    .eq('user_id', userId)
    .eq('role', 'vip_host')
    .eq('invitation_status', 'accepted')
    .limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}

/** Ajoute `vip_host` à des rôles lus dans `user_roles` quand la personne est serveur VIP d'un organisateur. */
export async function withOrgVipHostRole<R extends string>(userId: string, roles: R[]): Promise<R[]> {
  if (roles.includes('vip_host' as R)) return roles;
  return (await hasOrgVipHostPost(userId)) ? [...roles, 'vip_host' as R] : roles;
}
