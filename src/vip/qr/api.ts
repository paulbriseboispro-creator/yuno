/**
 * Appels de la page publique du QR de table : les cinq RPC ANONYMES du socle (`vip_qr_*`). Aucune session Supabase n'est
 * nécessaire ; le seul secret du client est le jeton rendu par la vérification du code.
 */
import { vipRpc, VipRpcError } from '../lib/rpc';
import {
  cartPayload, parseQrMenu, parseStatus, readVerify, type Cart, type QrMenu, type QrMenuItem, type QrStatus, type VerifyOutcome,
} from './rules';

export interface QrOpen {
  ok: boolean;
  reason?: string;
  hostName: string | null;
  event: { id: string; title: string; startAt: string } | null;
  table: { label: string | null; category: string | null; color: string | null } | null;
  menu: QrMenu;
  qrOrdering: boolean;
  tableOpen: boolean;
  canOrder: boolean;
}

/** Une erreur de réseau (hors ligne, délai) se distingue d'un refus du serveur : seule la première se rejoue sans risque. */
export function isNetworkError(e: unknown): boolean {
  return e instanceof VipRpcError ? e.code === 'network' : e instanceof TypeError;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

export function parseOpen(raw: unknown): QrOpen {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ev = o.event && typeof o.event === 'object' ? (o.event as Record<string, unknown>) : null;
  const tb = o.table && typeof o.table === 'object' ? (o.table as Record<string, unknown>) : null;
  return {
    ok: o.ok === true,
    reason: str(o.reason) ?? undefined,
    hostName: str(o.host_name),
    event: ev && typeof ev.id === 'string' ? { id: ev.id, title: str(ev.title) ?? '', startAt: str(ev.start_at) ?? '' } : null,
    table: tb ? { label: str(tb.label), category: str(tb.category), color: /^#[0-9a-f]{3,8}$/i.test(String(tb.color ?? '')) ? String(tb.color) : null } : null,
    menu: parseQrMenu(o.menu),
    qrOrdering: o.qr_ordering === true,
    tableOpen: o.table_open === true,
    canOrder: o.can_order === true,
  };
}

export async function qrOpen(token: string): Promise<QrOpen> {
  return parseOpen(await vipRpc<unknown>('vip_qr_open', { p_token: token }));
}

export async function qrVerify(token: string, code: string, device: string, firstName: string | null): Promise<VerifyOutcome> {
  return readVerify(await vipRpc<unknown>('vip_qr_verify_code', { p_token: token, p_code: code, p_device: device, p_first_name: firstName }));
}

export async function qrStatus(clientToken: string): Promise<{ ok: true; status: QrStatus } | { ok: false; reason: string }> {
  return parseStatus(await vipRpc<unknown>('vip_qr_status', { p_client_token: clientToken }));
}

export type OrderResult = { ok: true; orderId: string } | { ok: false; reason: string };

/** Une seule tentative : le rejeu (relire le statut avant de renvoyer) est géré par le hook, qui connaît les commandes déjà vues. */
export async function qrOrder(clientToken: string, cart: Cart, menu: QrMenuItem[], firstName: string | null, note: string): Promise<OrderResult> {
  const res = (await vipRpc<unknown>('vip_qr_order', {
    p_client_token: clientToken, p_items: cartPayload(cart, menu), p_first_name: firstName, p_note: note || null,
  })) as Record<string, unknown> | null;
  if (res && res.ok === true && typeof res.order_id === 'string') return { ok: true, orderId: res.order_id };
  return { ok: false, reason: typeof res?.reason === 'string' ? res.reason : 'generic' };
}

export type RequestResult = { ok: true; already: boolean } | { ok: false; reason: string };

export async function qrRequest(clientToken: string, kind: 'call' | 'bill'): Promise<RequestResult> {
  const res = (await vipRpc<unknown>('vip_qr_request', { p_client_token: clientToken, p_kind: kind })) as Record<string, unknown> | null;
  if (res && res.ok === true) return { ok: true, already: res.already === true };
  return { ok: false, reason: typeof res?.reason === 'string' ? res.reason : 'generic' };
}
