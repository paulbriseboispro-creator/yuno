/**
 * Libellés de la page Commandes : les statuts et les types d'entrée gardent
 * les clés des trois anciens onglets ; seules les nouveautés sont en `ord.*`.
 */
import type { OrderKind, OrderStatus, RefundReasonKey, TypeFilter } from '@/lib/unifiedOrders';

export function statusLabelKey(status: OrderStatus, kind?: OrderKind): string {
  switch (status) {
    case 'paid': return 'owner.paid';
    case 'confirmed': return 'owner.confirmed';
    case 'refunded': return 'owner.refunded';
    case 'registered': return 'owner.gl.st.registered';
    case 'entered': return 'owner.gl.st.entered';
    case 'cancelled': return kind === 'guestlist' ? 'owner.gl.st.cancelled' : 'owner.cancelled';
    default: return 'orders.status.pending';
  }
}

const ENTRY_TYPE_KEY: Record<string, string> = {
  normal: 'owner.gl.type.normal',
  drink: 'owner.gl.type.drink',
  table: 'owner.gl.type.table',
};

export function entryTypeLabelKey(type: string): string {
  return ENTRY_TYPE_KEY[type] ?? 'owner.gl.type.normal';
}

/** Filtre de type (pluriel, comme la barre latérale). */
export const TYPE_FILTER_KEY: Record<TypeFilter, string> = {
  all: 'ord.filter.all',
  ticket: 'sidebar.tickets',
  table: 'owner.tablesVIP',
  guestlist: 'owner.gl.tab',
};

/** Type d'une ligne (singulier). */
export const KIND_KEY: Record<OrderKind, string> = {
  ticket: 'ord.kind.ticket',
  table: 'ord.kind.table',
  guestlist: 'ord.kind.guestlist',
};

export const REASON_KEY: Record<RefundReasonKey, string> = {
  cancelledNight: 'ord.reason.cancelledNight',
  orderError: 'ord.reason.orderError',
  customerRequest: 'ord.reason.customerRequest',
  customerUnable: 'ord.reason.customerUnable',
  goodwill: 'ord.reason.goodwill',
};
