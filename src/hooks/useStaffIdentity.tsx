/**
 * Identité du membre du staff connecté : qui je suis, où je bosse, quel poste.
 *
 * Remplace l'usage direct de `useStaffVenue` dans les dashboards staff : ce hook
 * ramène le club ET la personne en une passe, là où l'ancien code récupérait le
 * nom du club puis le jetait (aucun consommateur ne lisait `venueName`).
 *
 * Une requête par montage, mise en cache par react-query : les quatre dashboards
 * et l'écran « Mon compte » partagent la même entrée.
 */

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  primaryStaffRole,
  resolveStaffName,
  type StaffRole,
} from '@/lib/staffIdentity';

export interface StaffIdentity {
  userId: string;
  /** Nom affiché, déjà résolu (surnom → prénom → nom → login e-mail). */
  name: string;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  /** Intitulé de poste fixé par le club, sinon null (le header retombe sur le rôle). */
  title: string | null;
  /** Photo à afficher : la pro si elle existe, sinon l'avatar client. */
  avatarUrl: string | null;
  /** Photo PRO uniquement — null si la personne n'a que son avatar client. */
  staffAvatarUrl: string | null;
  since: string | null;
  /** Null tant que la personne n'a pas terminé l'onboarding staff (/staff/welcome). */
  staffOnboardedAt: string | null;
  venueId: string | null;
  venueName: string | null;
  /**
   * Organisateur dont la personne est le staff (`org_staff`, invitation
   * acceptée). C'est le périmètre de porte d'une soirée org-led — un videur
   * invité depuis /organizer-app/team n'a pas de club dans l'équation.
   *
   * Renseigné INDÉPENDAMMENT de `venueId` : une même personne peut tenir la
   * porte d'un club ET celle d'un organisateur. NULL si elle n'est le staff
   * d'aucun organisateur.
   */
  organizerUserId: string | null;
  /**
   * Organisations dont la personne est SERVEUR VIP (`org_staff.role = 'vip_host'`, invitation acceptée, depuis le
   * 08/12). L'app du serveur VIP sert une soirée, pas un club : cette portée lui ouvre les soirées de ces
   * organisations (porte SQL `is_event_vip_host`, liste `get_my_vip_events`).
   */
  vipOrganizerUserIds: string[];
  /**
   * Club du profil SEULEMENT si la personne y a vraiment un poste d'app VIP en base (`user_roles` vip_host ou owner,
   * jamais le rôle affiché pour un poste d'organisateur). Un ancien club resté dans `profiles.venue_id` ne doit rien
   * ouvrir dans l'app du serveur VIP : notifications, plan de repli, fiche client (recontrôle S1 bis, R1).
   */
  vipClubVenueId: string | null;
  /** Soirées dont la personne tient la porte NOMMÉMENT (`event_door_staff`), encore ouvertes. */
  doorEventIds: string[];
  /** Les mêmes soirées, nommées : Yuno Pro dit à la personne QUELLE porte elle tient. */
  doorEvents: { id: string; title: string; startAt: string }[];
  roles: StaffRole[];
  /** Rôle principal quand la personne cumule plusieurs postes. */
  role: StaffRole | null;
  isOwner: boolean;
}

/**
 * La clé est scopée à l'utilisateur : sur une tablette de service partagée, un
 * changement de compte doit repartir d'une identité vierge. Une clé constante
 * aurait resservi le club de la personne précédente pendant tout le staleTime.
 */
const NO_EVENTS: string[] = [];
const staffIdentityKey = (userId: string | undefined) => ['staff-identity', userId ?? 'anon'] as const;

async function fetchStaffIdentity(): Promise<StaffIdentity | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const [profileRes, rolesRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('venue_id, first_name, last_name, email, avatar_url, staff_display_name, staff_title, staff_avatar_url, staff_since, staff_onboarded_at')
      .eq('id', user.id)
      .maybeSingle(),
    supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id),
  ]);

  const profile = profileRes.data;
  const allRoles = (rolesRes.data ?? []).map(r => r.role as string);

  // Périmètre organisateur : lu TOUJOURS, même quand la personne a un club.
  //
  // Ce `if (!profile?.venue_id)` a coûté une soirée. `profiles.venue_id` est un
  // scalaire qui survit à tout (un ancien poste en club, un compte de démo) ;
  // un videur recruté par un organisateur et qui portait encore un venue_id se
  // voyait donner le périmètre de l'ANCIEN club, et la porte refusait chaque QR
  // de la soirée en « mauvais club ». Côté base, `is_event_door_staff()` ne
  // regarde jamais `profiles.venue_id` : les droits étaient là, seul le front
  // les ignorait. On rend les deux faces du périmètre et `isInDoorScope` accepte
  // l'une OU l'autre — cumuler deux portes, c'est tenir les deux.
  const { data: orgStaff } = await supabase
    .from('org_staff')
    .select('organizer_user_id')
    .eq('user_id', user.id)
    .eq('invitation_status', 'accepted')
    .limit(1)
    .maybeSingle();
  let organizerUserId = orgStaff?.organizer_user_id ?? null;
  // Sans poste de staff : l'équipe d'une organisation (admin, éditeur,
  // scanner), puis le fondateur lui-même, tiennent la porte de LEURS soirées
  // avec le même écran que le videur. La base les y autorise déjà (policies
  // organisateur, `is_event_door_staff` pour l'équipe).
  if (!organizerUserId) {
    const { data: team } = await supabase
      .from('org_members')
      .select('organizer_user_id')
      .eq('member_user_id', user.id)
      .eq('invitation_status', 'accepted')
      .limit(1)
      .maybeSingle();
    organizerUserId = team?.organizer_user_id ?? null;
  }
  if (!organizerUserId) {
    const { data: ownOrg } = await supabase
      .from('organizer_profiles')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle();
    organizerUserId = ownOrg?.user_id ?? null;
  }
  // Serveur VIP d'une ou plusieurs organisations (un poste par organisation).
  const { data: vipOrgRows } = await supabase
    .from('org_staff')
    .select('organizer_user_id')
    .eq('user_id', user.id)
    .eq('role', 'vip_host')
    .eq('invitation_status', 'accepted');
  const vipOrganizerUserIds = [...new Set((vipOrgRows ?? []).map((r) => r.organizer_user_id))];
  // Porte d'UNE soirée (staff du club invité sur la soirée d'un organisateur) :
  // la base ne rend que les soirées encore ouvertes (jusqu'à 6 h après la fin).
  const { data: doorRows } = await supabase.rpc('get_my_event_door_events' as never) as unknown as {
    data: { event_id: string; title: string | null; start_at: string }[] | null;
  };
  const doorEvents = (doorRows ?? []).map((e) => ({ id: e.event_id, title: e.title ?? '', startAt: e.start_at }));
  const doorEventIds = doorEvents.map((e) => e.id);
  // Club du profil pour l'app VIP : seulement avec un vrai rôle en base, lu AVANT l'ajout du rôle affiché ci-dessous.
  const vipClubVenueId =
    profile?.venue_id && (allRoles.includes('vip_host') || allRoles.includes('owner')) ? profile.venue_id : null;
  // Serveur VIP d'un organisateur : un poste org_staff, sans rôle global (voir orgVipHostRole.ts).
  if (vipOrganizerUserIds.length > 0 && !allRoles.includes('vip_host')) allRoles.push('vip_host');
  const staffRoles = allRoles.filter((r): r is StaffRole =>
    ['barman', 'bouncer', 'cloakroom', 'vip_host', 'manager'].includes(r)
  );

  // Le nom du club est une deuxième requête : `venues` n'est pas joignable
  // depuis `profiles` via PostgREST (venue_id est un text sans FK exposée).
  let venueName: string | null = null;
  if (profile?.venue_id) {
    const { data: venue } = await supabase
      .from('venues')
      .select('name')
      .eq('id', profile.venue_id)
      .maybeSingle();
    venueName = venue?.name ?? null;
  }

  return {
    userId: user.id,
    name: resolveStaffName({
      staff_display_name: profile?.staff_display_name,
      first_name: profile?.first_name,
      last_name: profile?.last_name,
      email: profile?.email ?? user.email,
    }),
    displayName: profile?.staff_display_name ?? null,
    firstName: profile?.first_name ?? null,
    lastName: profile?.last_name ?? null,
    email: profile?.email ?? user.email ?? null,
    title: profile?.staff_title ?? null,
    avatarUrl: profile?.staff_avatar_url || profile?.avatar_url || null,
    staffAvatarUrl: profile?.staff_avatar_url ?? null,
    since: profile?.staff_since ?? null,
    staffOnboardedAt: profile?.staff_onboarded_at ?? null,
    venueId: profile?.venue_id ?? null,
    venueName,
    organizerUserId,
    vipOrganizerUserIds,
    vipClubVenueId,
    doorEventIds,
    doorEvents,
    roles: staffRoles,
    role: primaryStaffRole(staffRoles),
    isOwner: allRoles.includes('owner'),
  };
}

export function useStaffIdentity() {
  const queryClient = useQueryClient();
  const { user, loading: authLoading } = useAuth();

  const { data, isLoading, error } = useQuery({
    queryKey: staffIdentityKey(user?.id),
    queryFn: fetchStaffIdentity,
    // Pas de requête tant que l'utilisateur n'est pas résolu : sinon la première
    // passe met en cache un `null` sous la clé « anon ».
    enabled: !!user,
    // L'identité ne bouge qu'après une modification explicite dans « Mon compte ».
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: staffIdentityKey(user?.id) });
  }, [queryClient, user?.id]);

  return {
    identity: data ?? null,
    // Les écrans staff gatent leur rendu là-dessus : rester en chargement tant
    // que l'auth n'a pas tranché évite un flash « pas de club ».
    loading: authLoading || (!!user && isLoading),
    error: error as Error | null,
    refresh,
    // Compat avec l'ancien `useStaffVenue` : les dashboards lisent souvent
    // `venueId` seul, autant éviter un `identity?.venueId` partout.
    venueId: data?.venueId ?? null,
    venueName: data?.venueName ?? null,
    organizerUserId: data?.organizerUserId ?? null,
    doorEventIds: data?.doorEventIds ?? NO_EVENTS,
    vipOrganizerUserIds: data?.vipOrganizerUserIds ?? NO_EVENTS,
    vipClubVenueId: data?.vipClubVenueId ?? null,
  };
}
