/**
 * Appels typés des RPC de la réservation en 3D (migration 20270110100000). Un seul point d'entrée : aucun écran
 * n'appelle `supabase.rpc('vip_3d_…')` à la main. Les erreurs sont des `VipRpcError` ; `vip3dErrorCode` en tire le
 * code stable de la base (`vip_3d_request_open`, `vip_3d_plan_differs`…).
 */
import { useQuery } from '@tanstack/react-query';
import { VipRpcError, vipRpc } from '@/vip/lib/rpc';
import type {
  AdminVip3dList, AdminVip3dRegisterResult, AdminVip3dRequestDetail, EventVip3d, Manifest3d, Vip3dPlanImpact, Vip3dRequest, Vip3dState,
} from './types';

/** Portée d'un pro : un club OU un organisateur. */
export interface Vip3dScope {
  venueId?: string | null;
  organizerUserId?: string | null;
}

const scopeArgs = (s: Vip3dScope) => ({ p_venue_id: s.venueId ?? null, p_organizer_user_id: s.venueId ? null : s.organizerUserId ?? null });

/** Codes d'erreur des RPC 3D (le début du message de la base). */
export const VIP_3D_ERRORS = [
  'not_allowed', 'support_session_forbidden', 'reason_required', 'vip_scope_required',
  'vip_3d_contact_required', 'vip_3d_target_required', 'vip_3d_plan_required', 'vip_3d_request_open', 'vip_3d_request_not_found',
  'vip_3d_request_closed', 'vip_3d_package_not_found', 'vip_3d_package_state', 'vip_3d_package_exists', 'vip_3d_plan_differs',
  'vip_3d_superseded', 'vip_3d_visible_required', 'vip_3d_action_unknown', 'vip_3d_manifest_required', 'vip_3d_manifest_too_big',
] as const;
export type Vip3dErrorCode = (typeof VIP_3D_ERRORS)[number] | 'network' | 'generic';

/** Code stable d'une erreur d'une RPC 3D. Pur, testé. */
export function vip3dErrorCode(e: unknown): Vip3dErrorCode {
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (e instanceof VipRpcError && e.code === 'network') return 'network';
  const head = message.trim().split(':')[0].trim();
  return (VIP_3D_ERRORS as readonly string[]).includes(head) ? (head as Vip3dErrorCode) : 'generic';
}

// ── Client ────────────────────────────────────────────────────────────────────────────────────────
/** Paquet 3D d'une soirée, ou null (parcours 2D). Lève en cas de panne : `useEventVip3d` l'avale. */
export function fetchEventVip3d(eventId: string): Promise<EventVip3d | null> {
  return vipRpc<EventVip3d | null>('get_event_vip_3d', { p_event_id: eventId });
}

/**
 * La 3D d'une soirée pour la page Billets. `data` vaut null tant qu'on ne sait pas, quand il n'y a pas de paquet, et
 * quand la lecture échoue (fonction absente, réseau) : la page rend alors exactement le parcours 2D d'aujourd'hui.
 * La 3D n'est jamais une condition pour réserver.
 */
export function useEventVip3d(eventId: string | null | undefined, opts: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: ['vip-3d', 'event', eventId],
    enabled: !!eventId && opts.enabled !== false,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<EventVip3d | null> => {
      try {
        return (await fetchEventVip3d(eventId as string)) ?? null;
      } catch {
        return null;
      }
    },
  });
  return { vip3d: query.data ?? null, loading: query.isLoading, refetch: query.refetch };
}

// ── Pro (Console › Plan de salle › 3D) ────────────────────────────────────────────────────────────
export const vip3dStateKey = (scope: Vip3dScope, eventId?: string | null) =>
  ['vip-3d', 'state', scope.venueId ?? null, scope.venueId ? null : scope.organizerUserId ?? null, eventId ?? null] as const;

/** État de la 3D d'une portée. Organisateur : `eventId` = la soirée dont on regarde le plan. */
export function fetchVip3dState(scope: Vip3dScope, eventId?: string | null): Promise<Vip3dState> {
  return vipRpc<Vip3dState>('vip_3d_state', { ...scopeArgs(scope), p_event_id: scope.venueId ? null : eventId ?? null });
}

export interface Vip3dRequestInput {
  /** Organisateur : la soirée dont le plan est demandé… */
  eventId?: string | null;
  /** …ou un de ses plans enregistrés. */
  savedPlanId?: string | null;
  contactName: string;
  contactPhone?: string | null;
  contactEmail?: string | null;
  message?: string | null;
}

/** « Demander mon plan 3D » / « Demander la mise à jour ». */
export function requestVip3d(scope: Vip3dScope, input: Vip3dRequestInput): Promise<{ request_id: string; kind: 'new' | 'update'; status: 'to_contact' }> {
  return vipRpc('vip_3d_request', {
    ...scopeArgs(scope),
    p_event_id: scope.venueId ? null : input.eventId ?? null,
    p_saved_plan_id: scope.venueId ? null : input.savedPlanId ?? null,
    p_contact_name: input.contactName,
    p_contact_phone: input.contactPhone ?? null,
    p_contact_email: input.contactEmail ?? null,
    p_message: input.message ?? null,
  });
}

export function cancelVip3dRequest(requestId: string): Promise<{ request_id: string; status: 'cancelled' }> {
  return vipRpc('vip_3d_cancel_request', { p_request_id: requestId });
}

/** « Montrer la 3D à mes clients ». Refusé en accès assisté. */
export function setVip3dVisible(scope: Vip3dScope, visible: boolean, packageId?: string | null): Promise<{ visible: boolean; packages: number }> {
  return vipRpc('vip_3d_set_visible', { ...scopeArgs(scope), p_visible: visible, p_package_id: packageId ?? null });
}

/** « Réactiver la 3D » : la base vérifie que le plan est redevenu celui du paquet. Refusé en accès assisté. */
export function reactivateVip3d(scope: Vip3dScope, eventId?: string | null): Promise<{ package_id: string; status: 'active'; event_id?: string }> {
  return vipRpc('vip_3d_reactivate', { ...scopeArgs(scope), p_event_id: scope.venueId ? null : eventId ?? null });
}

/**
 * À BLANC, avant d'enregistrer un plan : cet enregistrement coupe-t-il la 3D ? Même portée que `vip_save_floor_plan` :
 * le plan du club (`venueId`) OU celui d'une soirée (`eventId`).
 */
export function fetchVip3dPlanImpact(target: { venueId?: string | null; eventId?: string | null }, layout: unknown): Promise<Vip3dPlanImpact> {
  return vipRpc<Vip3dPlanImpact>('vip_3d_plan_impact', {
    p_venue_id: target.eventId ? null : target.venueId ?? null,
    p_event_id: target.eventId ?? null,
    p_layout: layout,
  });
}

// ── Super admin (Pros › Plans 3D) ─────────────────────────────────────────────────────────────────
export function fetchAdminVip3dList(status?: Vip3dRequest['status'] | null): Promise<AdminVip3dList> {
  return vipRpc<AdminVip3dList>('admin_vip_3d_requests', { p_status: status ?? null });
}

export function fetchAdminVip3dRequest(id: string): Promise<AdminVip3dRequestDetail> {
  return vipRpc<AdminVip3dRequestDetail>('admin_vip_3d_request', { p_id: id });
}

/** Accepter (`start` : passe en fabrication), refuser (`refuse`, motif obligatoire) ou noter (`note`) une demande. */
export function setAdminVip3dRequest(
  id: string, action: 'start' | 'refuse' | 'note', input: { note?: string | null; reason?: string | null } = {},
): Promise<Vip3dRequest & { admin_note: string | null }> {
  return vipRpc('admin_vip_3d_request_set', { p_id: id, p_action: action, p_note: input.note ?? null, p_reason: input.reason ?? null });
}

export interface AdminVip3dRegisterInput {
  /** Identifiant du paquet, tiré par le navigateur AVANT le téléversement (c'est aussi le nom de son dossier). */
  packageId: string;
  /** Fichier de scène dont les clés de tables sont déjà des ids (`manifestToTableIds`). */
  manifest: Manifest3d;
  requestId?: string | null;
  /** Sans demande : la portée et le plan visés. */
  venueId?: string | null;
  organizerUserId?: string | null;
  eventId?: string | null;
  savedPlanId?: string | null;
}

/** Contrôle puis enregistre un paquet déjà téléversé. `ok: false` : rien n'est écrit, le rapport dit pourquoi. */
export function registerAdminVip3dPackage(input: AdminVip3dRegisterInput): Promise<AdminVip3dRegisterResult> {
  return vipRpc<AdminVip3dRegisterResult>('admin_vip_3d_register_package', {
    p_package_id: input.packageId,
    p_manifest: input.manifest,
    p_request_id: input.requestId ?? null,
    p_venue_id: input.venueId ?? null,
    p_organizer_user_id: input.organizerUserId ?? null,
    p_event_id: input.eventId ?? null,
    p_saved_plan_id: input.savedPlanId ?? null,
  });
}

/** Met un paquet en ligne. Motif obligatoire (journal d'audit). */
export function activateAdminVip3dPackage(packageId: string, reason: string): Promise<{ package_id: string; status: 'active' }> {
  return vipRpc('admin_vip_3d_activate', { p_package_id: packageId, p_reason: reason });
}

/** Coupe un paquet (Yuno). Motif obligatoire (journal d'audit). */
export function disableAdminVip3dPackage(packageId: string, reason: string): Promise<{ package_id: string; status: 'outdated'; disabled_reason: 'yuno' }> {
  return vipRpc('admin_vip_3d_disable', { p_package_id: packageId, p_reason: reason });
}
