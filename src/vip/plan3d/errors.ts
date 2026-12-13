/**
 * Codes d'erreur des RPC de la réservation en 3D (le début du message levé par la base). Pur, testé : aucun import de
 * client, pour que les écrans et les tests le lisent sans réseau.
 */
export const VIP_3D_ERRORS = [
  'not_allowed', 'support_session_forbidden', 'reason_required', 'vip_scope_required',
  'vip_3d_contact_required', 'vip_3d_target_required', 'vip_3d_plan_required', 'vip_3d_request_open', 'vip_3d_request_not_found',
  'vip_3d_request_closed', 'vip_3d_package_not_found', 'vip_3d_package_state', 'vip_3d_package_exists', 'vip_3d_plan_differs',
  'vip_3d_superseded', 'vip_3d_visible_required', 'vip_3d_action_unknown', 'vip_3d_manifest_required', 'vip_3d_manifest_too_big',
] as const;
export type Vip3dErrorCode = (typeof VIP_3D_ERRORS)[number] | 'network' | 'generic';

/** Code stable d'une erreur d'une RPC 3D : un des codes ci-dessus, `network` (pas de réponse), sinon `generic`. */
export function vip3dErrorCode(e: unknown): Vip3dErrorCode {
  const message = (e instanceof Error ? e.message : typeof e === 'string' ? e : '').trim();
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) return 'network';
  const head = message.split(':')[0].trim();
  return (VIP_3D_ERRORS as readonly string[]).includes(head) ? (head as Vip3dErrorCode) : 'generic';
}
