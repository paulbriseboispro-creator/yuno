/**
 * Appels aux RPC de la refonte VIP. Les fonctions ne sont pas encore dans les types générés
 * (src/integrations/supabase/types.ts) : un seul point d'entrée typé ici, jamais un `as never` dispersé.
 * Gestes : `vipGesture` ajoute un identifiant d'envoi (rejouable : même id = même réponse, rien fait deux fois).
 */
import { supabase } from '@/integrations/supabase/client';
import type { VipAddResult, VipBrief, VipCategory, VipCombineResult, VipEventHost, VipInstallResult, VipMoment, VipPaymentMethod, VipSaleResult, VipTableBalance } from './types';

type RpcResult = { data: unknown; error: { message: string; code?: string } | null; status?: number };
type RpcBuilder = PromiseLike<RpcResult> & { setHeader?: (name: string, value: string) => RpcBuilder };
type RpcFn = (fn: string, args?: Record<string, unknown>) => RpcBuilder;
const rpcRaw = supabase.rpc.bind(supabase) as unknown as RpcFn;

/**
 * Surface d'où part un geste : l'app du serveur (/vip-host) ou la Console (tout le reste). La base trace un geste
 * « staff » venu de la Console en « console » (20270106100000) : le patron n'apparaît pas comme un serveur en service.
 * Une trace, jamais un droit. Pur, testé.
 */
export function vipSurfaceFor(pathname: string | null | undefined): 'console' | 'host' {
  const p = pathname ?? '';
  return p === '/vip-host' || p.startsWith('/vip-host/') ? 'host' : 'console';
}

/** Erreur d'une RPC VIP, avec sa clé de traduction stable (`vip.err.<code>`). */
export class VipRpcError extends Error {
  readonly code: string;
  readonly detail: string | null;
  readonly sqlState: string | null;
  /** Statut HTTP de la réponse (null = aucune réponse : réseau coupé, requête abandonnée). */
  readonly status: number | null;
  constructor(message: string, sqlState: string | null, status: number | null = null) {
    super(message);
    const parsed = parseVipError(message);
    this.code = parsed.code;
    this.detail = parsed.detail;
    this.sqlState = sqlState;
    this.status = status;
  }
  /** Clé i18n du message à montrer. */
  get i18nKey(): string {
    return `vip.err.${this.code}`;
  }
}

const KNOWN = new Set([
  'not_allowed', 'reservation_not_found', 'reservation_not_active', 'table_required', 'table_taken', 'table_unknown',
  'formula_change_requires_adjustment', 'order_state', 'orders_open', 'vip_plan_changed', 'vip_table_held',
  'vip_category_has_tables', 'vip_category_invalid', 'request_id_reused', 'table_is_main', 'email_required', 'vip_moment_not_found', 'vip_sale_empty', 'network',
  'vip_rates_invalid', 'vip_category_not_found', 'vip_brief_invalid', 'order_not_found', 'request_not_found', 'request_id_required',
  'vip_saved_plan_not_found', 'vip_saved_plan_scope', 'vip_scope_required', 'vip_sections_invalid', 'vip_walkin_invalid',
  'vip_order_invalid', 'invalid_status', 'invalid_action', 'vip_minimum_invalid',
  'guest_count_out_of_range', 'guest_count_below_entered', 'guest_count_changed', 'already_seated', 'placement_changed',
  'vip_menu_item_unavailable', 'vip_table_blocked', 'vip_minimum_not_allowed', 'vip_zone_full', 'vip_pack_invalid', 'vip_invalid_adjustment', 'vip_zone_invalid',
]);

/**
 * Messages de la base qui ne commencent pas par un code (textes en clair des anciennes fonctions de réservation,
 * messages en anglais des commandes) → code stable. Relevés dans les RAISE EXCEPTION de la prod le 12/12.
 */
const MESSAGE_CODES: [RegExp, string][] = [
  [/déjà prise|vient d.être réservée/i, 'table_taken'],
  [/n.est pas disponible/i, 'vip_table_blocked'],
  [/^la zone .* est complète/i, 'vip_zone_full'],
  [/^(forbidden|not authenticated|not_authenticated)\b/i, 'not_allowed'],
  [/^(pack_not_in_zone|pack_not_in_event)\b/i, 'vip_pack_invalid'],
  [/^(invalid_adjustment|invalid_adjustment_amount)\b/i, 'vip_invalid_adjustment'],
  [/menu item unavailable/i, 'vip_menu_item_unavailable'],
  [/^reservation closed\b/i, 'reservation_not_active'],
  [/^reservation not found\b/i, 'reservation_not_found'],
  [/^order not found\b/i, 'order_not_found'],
  [/^empty order\b/i, 'vip_order_invalid'],
  [/^(zone not found|zone not in event|event not in venue)\b/i, 'vip_zone_invalid'],
  [/^table_not_found\b/i, 'table_unknown'],
];

/** « orders_open:2 » → {code: orders_open, detail: 2} ; message inconnu → generic. Pur, testé. */
export function parseVipError(message: string | null | undefined): { code: string; detail: string | null } {
  const m = (message ?? '').trim();
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return { code: 'network', detail: null };
  const [head, ...rest] = m.split(':');
  const code = head.trim();
  if (KNOWN.has(code)) return { code, detail: rest.length ? rest.join(':').trim() : null };
  for (const [re, c] of MESSAGE_CODES) if (re.test(m)) return { code: c, detail: c === 'vip_zone_full' ? m : null };
  if (/^vip_category_invalid/.test(code)) return { code: 'vip_category_invalid', detail: rest.join(':') || null };
  if (code === 'vip_add_invalid') return { code: 'vip_add_invalid', detail: rest.join(':') || null };
  if (code === 'vip_moment_invalid' || code === 'vip_moment_state') return { code: 'vip_moment_invalid', detail: rest.join(':') || null };
  if (code === 'vip_sale_invalid') return { code: 'vip_sale_invalid', detail: rest.join(':') || null };
  // « vip_plan_invalid:duplicate_number:12 » → code dédié, détail = le numéro en double.
  if (code === 'vip_plan_invalid' && rest[0] === 'duplicate_number') return { code: 'vip_plan_duplicate_number', detail: rest.slice(1).join(':') || null };
  if (code === 'vip_plan_invalid') return { code: 'vip_plan_invalid', detail: rest.join(':') || null };
  if (/insufficient_privilege|permission denied/i.test(m)) return { code: 'not_allowed', detail: null };
  return { code: 'generic', detail: m || null };
}

/**
 * Un échec à RÉESSAYER (vraie panne : pas de réponse, délai, 408 / 425 / 429, 5xx) ou un REFUS définitif (la base a
 * répondu avec une règle métier : le renvoyer ne changerait rien). Pur, testé.
 */
export function vipFailureIsRetryable(f: { code?: string | null; status?: number | null; message?: string | null }): boolean {
  const code = f.code && f.code !== 'generic' ? f.code : parseVipError(f.message).code;
  if (code === 'network') return true;
  const st = f.status ?? null;
  if (st !== null && st > 0) return st === 408 || st === 425 || st === 429 || st >= 500;
  // Sans statut : seule une panne de transport se réessaie.
  return code === 'generic' && /timeout|timed out|aborted|abort|504|503|502|gateway/i.test(f.message ?? '');
}

/** Appelle une RPC VIP ; lève VipRpcError. */
export async function vipRpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let res: Awaited<ReturnType<RpcFn>>;
  try {
    const call = rpcRaw(fn, args);
    const surface = typeof window === 'undefined' ? 'host' : vipSurfaceFor(window.location.pathname);
    res = await (surface === 'console' && call.setHeader ? call.setHeader('x-yuno-vip-surface', 'console') : call);
  } catch (e) {
    throw new VipRpcError(e instanceof Error ? e.message : 'network', null);
  }
  if (res.error) throw new VipRpcError(res.error.message, res.error.code ?? null, typeof res.status === 'number' ? res.status : null);
  return res.data as T;
}

/** Identifiant d'envoi d'un geste (à garder pour le rejouer tel quel après une coupure). */
export function newRequestId(): string {
  return crypto.randomUUID();
}

/** Geste du serveur : même `requestId` = même réponse (`replayed: true`), jamais fait deux fois. */
export function vipGesture<T = Record<string, unknown>>(fn: VipGestureName, args: Record<string, unknown>, requestId: string = newRequestId()): Promise<T> {
  return vipRpc<T>(fn, { ...args, p_request_id: requestId });
}

export type VipGestureName =
  | 'vip_install_table' | 'vip_mark_arrived' | 'vip_mark_no_show' | 'vip_finish_table' | 'vip_reopen_table'
  | 'vip_regenerate_table_code' | 'vip_open_walkin' | 'vip_take_order' | 'vip_accept_order' | 'vip_refuse_order'
  | 'vip_cancel_order' | 'vip_deliver_order' | 'vip_update_request' | 'vip_set_extra_table' | 'vip_add_reservation' | 'vip_save_moment' | 'vip_set_moment_status' | 'vip_record_sale' | 'vip_set_reservation_minimum';

/** Raccourcis typés des gestes les plus courants (arguments = ceux des RPC, préfixe p_). */
export const vipGestures = {
  install: (reservationId: string, tableId?: string | null, requestId?: string, adjustment?: { kind: 'upgrade_free' | 'pay_on_site'; amount?: number }) =>
    vipGesture<VipInstallResult>('vip_install_table', {
      p_reservation_id: reservationId, p_table_id: tableId ?? null,
      p_adjustment: adjustment?.kind ?? null, p_adjustment_amount: adjustment?.amount ?? null,
    }, requestId),
  arrived: (reservationId: string, requestId?: string) => vipGesture('vip_mark_arrived', { p_reservation_id: reservationId }, requestId),
  noShow: (reservationId: string, requestId?: string) => vipGesture('vip_mark_no_show', { p_reservation_id: reservationId }, requestId),
  /** Minimum d'une réservation : NULL = règle normale, 0 = levé, > 0 = ce minimum (qui voit l'argent, 20270107100000). */
  setMinimum: (reservationId: string, minimum: number | null, requestId?: string) =>
    vipGesture<{ commitment: number; minimum_override: number | null; balance: VipTableBalance }>('vip_set_reservation_minimum', { p_reservation_id: reservationId, p_minimum: minimum }, requestId),
  finish: (reservationId: string, force = false, requestId?: string) => vipGesture('vip_finish_table', { p_reservation_id: reservationId, p_force: force }, requestId),
  reopen: (reservationId: string, requestId?: string) => vipGesture<{ code: string }>('vip_reopen_table', { p_reservation_id: reservationId }, requestId),
  newCode: (reservationId: string, requestId?: string) => vipGesture<{ code: string }>('vip_regenerate_table_code', { p_reservation_id: reservationId }, requestId),
  acceptOrder: (orderId: string, items?: { menu_item_id: string; quantity: number }[], requestId?: string) =>
    vipGesture('vip_accept_order', { p_order_id: orderId, p_items: items ?? null }, requestId),
  refuseOrder: (orderId: string, reason?: string, requestId?: string) => vipGesture('vip_refuse_order', { p_order_id: orderId, p_reason: reason ?? null }, requestId),
  cancelOrder: (orderId: string, reason?: string, requestId?: string) => vipGesture('vip_cancel_order', { p_order_id: orderId, p_reason: reason ?? null }, requestId),
  deliverOrder: (orderId: string, requestId?: string) => vipGesture('vip_deliver_order', { p_order_id: orderId }, requestId),
  /**
   * Ajout à l'avance (Console › Réservations) : la réservation naît EN ATTENTE, placée si `tableId` est donné, à placer
   * sinon ; catégorie = `zoneId`, sinon celle de la table. Installer ensuite par `install`. L'ancienne
   * create_manual_table_reservation (née « installée ») reste celle de l'ancienne Console ; un client sans réservation
   * ouvert sur place reste vip_open_walkin. Envoyer l'e-mail de confirmation reste au front (send-vip-confirmation).
   */
  addReservation: (input: {
    eventId: string; fullName: string; guestCount: number; zoneId?: string | null; tableId?: string | null;
    phone?: string | null; email?: string | null; packId?: string | null; totalPrice?: number; minimumSpend?: number;
    remarks?: string | null; sendConfirmation?: boolean;
  }, requestId?: string) =>
    vipGesture<VipAddResult>('vip_add_reservation', {
      p_event_id: input.eventId, p_full_name: input.fullName, p_guest_count: input.guestCount,
      p_zone_id: input.zoneId ?? null, p_table_id: input.tableId ?? null, p_phone: input.phone ?? null,
      p_email: input.email ?? null, p_pack_id: input.packId ?? null, p_total_price: input.totalPrice ?? 0,
      p_minimum_spend: input.minimumSpend ?? 0, p_remarks: input.remarks ?? null,
      p_send_confirmation: input.sendConfirmation ?? false,
    }, requestId),
  /** Prévoir (momentId absent) ou modifier un moment d'une réservation vivante. */
  saveMoment: (reservationId: string, kind: string, scheduledAt: string, label?: string | null, momentId?: string | null, requestId?: string) =>
    vipGesture<VipMoment>('vip_save_moment', {
      p_reservation_id: reservationId, p_kind: kind, p_scheduled_at: scheduledAt, p_label: label ?? null, p_moment_id: momentId ?? null,
    }, requestId),
  /** « Vu » = done ; cancelled ; scheduled le rouvre. */
  setMomentStatus: (momentId: string, status: 'scheduled' | 'done' | 'cancelled', requestId?: string) =>
    vipGesture<VipMoment>('vip_set_moment_status', { p_moment_id: momentId, p_status: status }, requestId),
  /**
   * Encaisser : à une table (`reservationId`) ou au comptoir (sans table). Articles de la carte et / ou un montant libre,
   * moyen de paiement au club. Un seul grand livre (vip_consumptions). Rien n'est payé en ligne.
   */
  recordSale: (input: {
    eventId: string; reservationId?: string | null; items?: { menu_item_id: string; quantity: number }[];
    freeAmount?: number | null; freeLabel?: string | null; paymentMethod?: VipPaymentMethod | null; note?: string | null;
  }, requestId?: string) =>
    vipGesture<VipSaleResult>('vip_record_sale', {
      p_event_id: input.eventId, p_reservation_id: input.reservationId ?? null, p_items: input.items ?? [],
      p_free_amount: input.freeAmount ?? null, p_free_label: input.freeLabel ?? null,
      p_payment_method: input.paymentMethod ?? null, p_note: input.note ?? null,
    }, requestId),
  /** « + Table voisine » : `on = true` combine, `false` sépare. Erreurs : table_taken, table_is_main, table_required, table_unknown, reservation_not_active. */
  setExtraTable: (reservationId: string, tableId: string, on: boolean, requestId?: string) =>
    vipGesture<VipCombineResult>('vip_set_extra_table', { p_reservation_id: reservationId, p_table_id: tableId, p_on: on }, requestId),
  updateRequest: (requestRowId: string, status: 'ack' | 'done' | 'cancelled', requestId?: string) =>
    vipGesture('vip_update_request', { p_request: requestRowId, p_status: status }, requestId),
};

/** Lectures et réglages de la quatrième passe (20270106100000). */
export const vipConsole = {
  /** Toutes les catégories de la portée, dans l'ordre voulu (position 0, 1…). Rend vip_categories. */
  reorderCategories: (scope: { venueId: string | null; eventId: string | null }, zoneIds: string[]) =>
    vipRpc<VipCategory[]>('vip_reorder_categories', { p_venue_id: scope.venueId, p_event_id: scope.eventId, p_zone_ids: zoneIds }),
  /** Serveurs VIP de la soirée (invités qui n'ont encore rien fait compris). Lisible par qui gère la soirée. */
  eventHosts: (eventId: string) => vipRpc<VipEventHost[]>('vip_event_hosts', { p_event_id: eventId }),
  /** Consigne du soir d'une soirée (organisateur sans club compris). Texte vide = retirer ; rend la consigne lue. */
  setEventBrief: (eventId: string, body: string) => vipRpc<VipBrief | null>('vip_set_event_brief', { p_event_id: eventId, p_body: body }),
};
