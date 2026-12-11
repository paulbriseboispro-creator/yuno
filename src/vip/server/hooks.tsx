/**
 * Les gestes de l'app du serveur, écrits une fois : chaque geste IMPORTANT ouvre la double validation (VipConfirm) avec
 * son résumé (qui, quelle table, quoi, quel montant, ce que ça change) ; les gestes sans conséquence (« J'y vais »,
 * « C'est fait », ouvrir une fiche) partent directement. Toujours par une RPC du socle et un identifiant d'envoi tiré
 * UNE fois à l'ouverture de la confirmation (rejouable, file hors réseau).
 */
import { guestKey } from './plural';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { newRequestId, VipRpcError } from '../lib/rpc';
import { reservationStage } from '../lib/states';
import type { PlanTable, VipOrder, VipRequest, VipReservation } from '../lib/types';
import { addition, afterOrder, euro, linesTotal, moneyHidden, orderTotal, placementNeedsChoice, upgradeDifference, type AfterOrder } from './money';
import { useServer } from './ServerContext';

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export type Adjustment = { kind: 'upgrade_free' | 'pay_on_site'; amount: number | null };

export function useTodoActions() {
  const s = useServer();
  const { t, tx } = s;
  const locale = s.language === 'en' ? 'en-GB' : s.language === 'es' ? 'es-ES' : 'fr-FR';
  const eur = useCallback((n: number | null | undefined) => euro(n, locale), [locale]);

  const clock = useCallback((iso: string | null | undefined) => {
    if (!iso) return '';
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: s.tonight?.event.timezone || undefined }).format(new Date(iso));
  }, [locale, s.tonight?.event.timezone]);

  /** « Après ça : … » d'une commande, chiffré si le compte voit l'argent, sinon par le reste inclus (20270106100000). */
  const afterLine = useCallback((eff: AfterOrder): string => {
    if (!eff.hasMinimum) return t('vip.server.change.noMinimum');
    if (eff.hidden) return eff.reached ? t('vip.server.change.afterReachedHidden') : tx('vip.server.change.afterLeft', { left: eur(eff.leftAfter) });
    return tx(eff.reached ? 'vip.server.change.afterReached' : 'vip.server.change.after', { after: eur(eff.after), min: eur(eff.minimum) });
  }, [t, tx, eur]);

  /** Total d'une commande, recalculé depuis ses lignes quand la base le cache. */
  const orderEur = useCallback((o: Pick<VipOrder, 'total_amount' | 'items'>) => eur(orderTotal(o)), [eur]);

  /** Une ligne pour l'état du compte d'une table (fiche, relecture). */
  const accountLine = useCallback((r: VipReservation): string => {
    if (!moneyHidden(r)) return tx('vip.server.review.consumed', { consumed: eur(r.consumed), credit: eur(r.total_price) });
    if (r.balance?.minimum_reached) return t('vip.server.table.reached');
    if (r.balance?.included_left != null) return tx('vip.server.table.leftIncluded', { left: eur(r.balance.included_left) });
    if (r.balance?.minimum_lifted) return t('vip.server.table.minimumLifted');
    return t('vip.server.change.noMinimum');
  }, [t, tx, eur]);

  /** Le chiffre court d'une table dans les listes : consommé, ou (sans droit d'argent) le reste inclus / « ✓ ». */
  const accountShort = useCallback((r: VipReservation): string => {
    if (!moneyHidden(r)) return eur(r.consumed);
    if (r.balance?.minimum_reached) return t('vip.server.table.reachedShort');
    if (r.balance?.included_left != null) return tx('vip.server.table.leftShort', { left: eur(r.balance.included_left) });
    return '';
  }, [t, tx, eur]);

  const itemsLine = useCallback((o: Pick<VipOrder, 'items'>) => o.items
    .filter((i) => !i.parent_order_item_id).map((i) => `${i.quantity} ${i.name ?? '—'}`).join(' · ') || '—', []);

  const tableTitle = useCallback((r: Pick<VipReservation, 'assigned_table_id' | 'zone_id'>) => {
    const cat = s.catOfRes(r);
    return [s.tableLabel(r.assigned_table_id), cat?.name].filter((x) => x && x !== '—').join(' · ');
  }, [s]);

  /** Installer un client (sur sa table, ou une autre avec le choix D3). */
  const install = useCallback((r: VipReservation, table?: PlanTable | null, adjustment?: Adjustment | null) => {
    const tableId = table?.id ?? r.assigned_table_id;
    if (!tableId) { s.setFlow({ kind: 'install', reservationId: r.id }); return; }
    const label = s.tableLabel(tableId);
    const cat = s.categoryById.get(table?.zoneId ?? s.tableById.get(tableId)?.zoneId ?? '') ?? s.catOfRes(r);
    const requestId = newRequestId();
    const preorders = s.ordersOf(r.id).filter((o) => o.status === 'preorder');
    s.ask({
      title: tx('vip.server.confirm.install.title', { name: s.name(r), table: label }),
      summary: [
        { label: t('vip.server.sum.client'), value: `${s.name(r)} · ${tx('vip.server.pers', { n: r.guest_count ?? 1 })}` },
        { label: t('vip.server.sum.table'), value: [label, cat?.name].filter(Boolean).join(' · '), tone: 'strong' },
        ...(adjustment ? [{ label: t('vip.server.sum.adjustment'), value: adjustment.kind === 'upgrade_free' ? t('vip.server.move.free') : tx('vip.server.move.payOnSiteAmount', { amount: eur(adjustment.amount) }), tone: 'warn' as const }] : []),
      ],
      changes: [
        t('vip.server.change.codeCreated'),
        ...(preorders.length ? [tx(preorders.length === 1 ? 'vip.server.change.preordersOne' : 'vip.server.change.preorders', { n: preorders.length })] : []),
        ...(r.assigned_table_id && r.assigned_table_id !== tableId ? [tx('vip.server.change.freed', { table: s.tableLabel(r.assigned_table_id) })] : []),
      ],
      confirmLabel: tx(guestKey('vip.server.act.installAt', r.guest_count), { table: label }),
      onConfirm: async () => {
        const res = await s.act<{ code?: string }>({
          fn: 'vip_install_table', requestId,
          args: { p_reservation_id: r.id, p_table_id: tableId, p_adjustment: adjustment?.kind ?? null, p_adjustment_amount: adjustment?.amount ?? null },
          label: tx('vip.server.done.installed', { name: s.name(r), table: label }),
          optimistic: [{ kind: 'reservation', reservationId: r.id, patch: { vip_status: 'active', assigned_table_id: tableId, checked_in_at: r.checked_in_at ?? new Date().toISOString() } }],
        });
        s.setFlow(null);
        if (res.status === 'done') s.done(tx('vip.server.done.installed', { name: s.name(r), table: label }), res.result?.code ? tx('vip.server.done.code', { code: res.result.code }) : undefined);
        if (res.status !== 'conflict') s.openTable({ reservationId: r.id });
      },
    });
  }, [s, t, tx, eur]);

  /** Placer avant l'ouverture (table promise, client pas encore là) : vip_set_table_placement, comme la Console. */
  const place = useCallback((r: VipReservation, table: PlanTable, adjustment?: Adjustment | null) => {
    const label = s.tableLabel(table.id);
    s.ask({
      title: tx('vip.server.confirm.place.title', { name: s.name(r), table: label }),
      summary: [
        { label: t('vip.server.sum.client'), value: `${s.name(r)} · ${tx('vip.server.pers', { n: r.guest_count ?? 1 })}` },
        { label: t('vip.server.sum.table'), value: [label, s.categoryById.get(table.zoneId ?? '')?.name].filter(Boolean).join(' · '), tone: 'strong' },
      ],
      changes: [t('vip.server.change.placed')],
      confirmLabel: tx('vip.server.act.placeAt', { table: label }),
      onConfirm: async () => {
        if (!s.online) throw new VipRpcError('network', null);
        const { error } = await (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ error: { message: string; code?: string } | null }> })
          .rpc('vip_set_table_placement', {
            p_reservation_id: r.id, p_action: 'assign', p_table_id: table.id, p_adjustment: adjustment?.kind ?? null,
            p_adjustment_amount: adjustment?.amount ?? null, p_expected_placement_status: r.placement_status ?? null,
          });
        if (error) throw new VipRpcError(error.message, error.code ?? null);
        s.setFlow(null);
        s.done(tx('vip.server.done.placed', { name: s.name(r), table: label }));
        void s.night.refresh();
      },
    });
  }, [s, t, tx]);

  /** Déplacer un client installé (le code change ; surclassement offert ou différence à régler, D3). */
  const move = useCallback((r: VipReservation, table: PlanTable, adjustment: Adjustment | null) => {
    const from = s.tableLabel(r.assigned_table_id);
    const to = s.tableLabel(table.id);
    const requestId = newRequestId();
    s.ask({
      title: tx('vip.server.confirm.move.title', { name: s.name(r), from, to }),
      summary: [
        { label: t('vip.server.sum.client'), value: `${s.name(r)} · ${tx('vip.server.pers', { n: r.guest_count ?? 1 })}` },
        { label: t('vip.server.sum.from'), value: from },
        { label: t('vip.server.sum.to'), value: [to, s.categoryById.get(table.zoneId ?? '')?.name].filter(Boolean).join(' · '), tone: 'strong' },
        ...(adjustment ? [{ label: t('vip.server.sum.adjustment'), value: adjustment.kind === 'upgrade_free' ? t('vip.server.move.free') : tx('vip.server.move.payOnSiteAmount', { amount: eur(adjustment.amount) }), tone: 'warn' as const }] : []),
      ],
      changes: [t('vip.server.change.ordersFollow'), tx('vip.server.change.deliverFollow', { table: to }), tx('vip.server.change.freed', { table: from }), t('vip.server.change.newCode')],
      confirmLabel: tx('vip.server.act.moveTo', { table: to }),
      onConfirm: async () => {
        const res = await s.act<{ code?: string }>({
          fn: 'vip_install_table', requestId,
          args: { p_reservation_id: r.id, p_table_id: table.id, p_adjustment: adjustment?.kind ?? null, p_adjustment_amount: adjustment?.amount ?? null },
          label: tx('vip.server.done.moved', { name: s.name(r), table: to }),
          optimistic: [{ kind: 'reservation', reservationId: r.id, patch: { assigned_table_id: table.id, vip_status: 'active' } }],
        });
        s.setFlow(null);
        if (res.status === 'done') s.done(tx('vip.server.done.moved', { name: s.name(r), table: to }), res.result?.code ? tx('vip.server.done.code', { code: res.result.code }) : undefined);
      },
    });
  }, [s, t, tx, eur]);

  const otherTable = useCallback((r: VipReservation) => s.setFlow({ kind: 'install', reservationId: r.id }), [s]);

  /** « J'y vais » puis « C'est fait » : directs (aucune conséquence). */
  const request = useCallback(async (q: VipRequest, r: VipReservation) => {
    const status = q.status === 'open' ? 'ack' : 'done';
    try {
      const res = await s.act({
        fn: 'vip_update_request', args: { p_request: q.id, p_status: status },
        label: tx(status === 'ack' ? 'vip.server.done.going' : 'vip.server.done.callDone', { table: s.tableLabel(r.assigned_table_id) }),
        optimistic: [{ kind: 'request', requestRowId: q.id, status }],
      });
      if (res.status === 'done' && status === 'ack') s.info(tx('vip.server.done.going', { table: s.tableLabel(r.assigned_table_id) }));
    } catch (e) {
      s.info(t(e instanceof VipRpcError ? e.i18nKey : 'vip.err.generic'));
    }
  }, [s, t, tx]);

  /** L'addition demandée par le QR : « Préparer » la prend en charge et ouvre l'addition. */
  const bill = useCallback((q: VipRequest | null, r: VipReservation) => {
    if (q && q.status === 'open') void s.act({ fn: 'vip_update_request', args: { p_request: q.id, p_status: 'ack' }, label: tx('vip.server.done.billAck', { table: s.tableLabel(r.assigned_table_id) }), optimistic: [{ kind: 'request', requestRowId: q.id, status: 'ack' }] }).catch(() => undefined);
    s.setSheet({ kind: 'addition', reservationId: r.id });
  }, [s, tx]);

  const arrived = useCallback(async (r: VipReservation) => {
    try {
      await s.act({ fn: 'vip_mark_arrived', args: { p_reservation_id: r.id }, label: tx('vip.server.done.arrived', { name: s.name(r) }), optimistic: [{ kind: 'reservation', reservationId: r.id, patch: { checked_in_at: new Date().toISOString() } }] });
    } catch (e) { s.info(t(e instanceof VipRpcError ? e.i18nKey : 'vip.err.generic')); }
  }, [s, t, tx]);

  const noShow = useCallback((r: VipReservation) => {
    const requestId = newRequestId();
    s.ask({
      title: tx('vip.server.confirm.noShow.title', { name: s.name(r) }),
      tone: 'danger',
      summary: [
        { label: t('vip.server.sum.client'), value: `${s.name(r)} · ${tx('vip.server.pers', { n: r.guest_count ?? 1 })}` },
        { label: t('vip.server.sum.table'), value: tableTitle(r) || '—' },
      ],
      changes: [t('vip.server.change.noShow'), ...(r.assigned_table_id ? [tx('vip.server.change.freed', { table: s.tableLabel(r.assigned_table_id) })] : [])],
      confirmLabel: t('vip.server.act.markNoShow'),
      onConfirm: async () => {
        await s.act({ fn: 'vip_mark_no_show', requestId, args: { p_reservation_id: r.id }, label: tx('vip.server.done.noShow', { name: s.name(r) }), optimistic: [{ kind: 'reservation', reservationId: r.id, patch: { vip_status: 'no_show' } }] });
        s.setSheet(null);
      },
    });
  }, [s, t, tx, tableTitle]);

  const orderSummary = useCallback((o: VipOrder, items?: { name: string; quantity: number; unit_price: number }[]) => {
    const r = s.resById.get(o.reservation_id);
    const lines = items ?? o.items.map((i) => ({ name: i.name ?? '—', quantity: i.quantity, unit_price: Number(i.unit_price) || 0 }));
    const total = linesTotal(lines);
    return { r, lines, total };
  }, [s]);

  const accept = useCallback((o: VipOrder, edited?: { menu_item_id: string; name: string; quantity: number; unit_price: number }[]) => {
    const { r, lines, total } = orderSummary(o, edited);
    if (!r) return;
    const eff = afterOrder(r, total);
    const table = s.tableLabel(r.assigned_table_id);
    const requestId = newRequestId();
    s.ask({
      title: tx(edited ? 'vip.server.confirm.acceptEdited.title' : 'vip.server.confirm.accept.title', { table }),
      summary: [
        { label: t('vip.server.sum.table'), value: `${table} · ${s.name(r)}` },
        { label: t('vip.server.sum.what'), value: lines.map((l) => `${l.quantity}× ${l.name}`).join(', ') },
        { label: t('vip.server.sum.total'), value: eur(total), tone: 'strong' },
      ],
      changes: [
        t('vip.server.change.toDeliver'),
        afterLine(eff),
      ],
      confirmLabel: edited ? tx('vip.server.act.acceptEdited', { total: eur(total) }) : t('vip.server.act.accept'),
      onConfirm: async () => {
        const res = await s.act({
          fn: 'vip_accept_order', requestId,
          args: { p_order_id: o.id, p_items: edited ? edited.map((l) => ({ menu_item_id: l.menu_item_id, quantity: l.quantity })) : null },
          label: tx('vip.server.done.accepted', { table }),
          optimistic: [{ kind: 'order', orderId: o.id, status: 'confirmed' }],
        });
        s.setSheet(null);
        // « Acceptée » seulement si la base l'a fait : un collègue passé avant (conflict) ou un envoi gardé (queued) a
        // déjà son propre message.
        if (res.status === 'done') s.done(tx('vip.server.done.accepted', { table }));
      },
    });
  }, [s, t, tx, eur, orderSummary]);

  const refuse = useCallback((o: VipOrder) => {
    const { r, lines, total } = orderSummary(o);
    if (!r) return;
    const table = s.tableLabel(r.assigned_table_id);
    const requestId = newRequestId();
    s.ask({
      title: tx('vip.server.confirm.refuse.title', { table }),
      tone: 'danger',
      summary: [
        { label: t('vip.server.sum.table'), value: `${table} · ${s.name(r)}` },
        { label: t('vip.server.sum.what'), value: lines.map((l) => `${l.quantity}× ${l.name}`).join(', ') },
        { label: t('vip.server.sum.total'), value: eur(total) },
      ],
      changes: [t('vip.server.change.refused')],
      confirmLabel: t('vip.server.act.refuse'),
      onConfirm: async () => {
        await s.act({ fn: 'vip_refuse_order', requestId, args: { p_order_id: o.id, p_reason: null }, label: tx('vip.server.done.refused', { table }), optimistic: [{ kind: 'order', orderId: o.id, status: 'refused' }] });
        s.setSheet(null);
      },
    });
  }, [s, t, tx, eur, orderSummary]);

  const cancel = useCallback((o: VipOrder) => {
    const { r, lines, total } = orderSummary(o);
    if (!r) return;
    const table = s.tableLabel(r.assigned_table_id);
    const requestId = newRequestId();
    s.ask({
      title: tx('vip.server.confirm.cancel.title', { table }),
      tone: 'danger',
      summary: [
        { label: t('vip.server.sum.table'), value: `${table} · ${s.name(r)}` },
        { label: t('vip.server.sum.what'), value: lines.map((l) => `${l.quantity}× ${l.name}`).join(', ') },
        { label: t('vip.server.sum.total'), value: eur(total) },
      ],
      changes: [t('vip.server.change.cancelled')],
      confirmLabel: t('vip.server.act.cancelOrder'),
      onConfirm: async () => {
        await s.act({ fn: 'vip_cancel_order', requestId, args: { p_order_id: o.id, p_reason: null }, label: tx('vip.server.done.cancelled', { table }), optimistic: [{ kind: 'order', orderId: o.id, status: 'cancelled' }] });
        s.setSheet(null);
      },
    });
  }, [s, t, tx, eur, orderSummary]);

  /** Livrer : entre au compte de la table (double validation). */
  const deliver = useCallback((o: VipOrder) => {
    const { r, lines, total } = orderSummary(o);
    if (!r) return;
    const table = s.tableLabel(r.assigned_table_id);
    const eff = afterOrder(r, total);
    const requestId = newRequestId();
    const label = tx('vip.server.done.delivered', { what: lines.map((l) => `${l.quantity} ${l.name}`).join(', '), table });
    s.ask({
      title: tx('vip.server.confirm.deliver.title', { table }),
      summary: [
        { label: t('vip.server.sum.table'), value: `${table} · ${s.name(r)}` },
        { label: t('vip.server.sum.what'), value: lines.map((l) => `${l.quantity}× ${l.name}`).join(', ') },
        { label: t('vip.server.sum.total'), value: eur(total), tone: 'strong' },
      ],
      changes: [t('vip.server.change.intoAccount'), afterLine(eff)],
      confirmLabel: tx('vip.server.act.deliveredAt', { table }),
      onConfirm: async () => {
        const res = await s.act({ fn: 'vip_deliver_order', requestId, args: { p_order_id: o.id }, label, optimistic: [{ kind: 'order', orderId: o.id, status: 'served' }] });
        s.setSheet((cur) => (cur?.kind === 'review' ? null : cur));
        if (res.status === 'done') s.done(label);
      },
    });
  }, [s, t, tx, eur, orderSummary]);

  /** « Réglé, libérer » : clôt la table (le code meurt, les appels se ferment). */
  const finish = useCallback((r: VipReservation) => {
    const table = s.tableLabel(r.assigned_table_id);
    const a = addition(r);
    const open = s.ordersOf(r.id).filter((o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'preparing');
    const requestId = newRequestId();
    s.ask({
      title: tx('vip.server.confirm.finish.title', { table }),
      summary: [
        { label: t('vip.server.sum.client'), value: `${s.name(r)} · ${table}` },
        ...(a.consumed !== null ? [{ label: t('vip.server.bill.consumed'), value: eur(a.consumed) }] : []),
        ...(a.due !== null ? [{ label: t('vip.server.bill.due'), value: eur(a.due), tone: 'strong' as const }] : [{ label: t('vip.server.bill.gross'), value: eur(a.gross), tone: 'strong' as const }]),
        ...(open.length ? [{ label: t('vip.server.sum.openOrders'), value: tx(open.length === 1 ? 'vip.server.sum.openOrdersNOne' : 'vip.server.sum.openOrdersN', { n: open.length }), tone: 'warn' as const }] : []),
      ],
      changes: [tx('vip.server.change.finished', { table }), t('vip.server.change.codeDies'), ...(open.length ? [t('vip.server.change.openStay')] : [])],
      confirmLabel: tx(open.length ? 'vip.server.act.finishForce' : 'vip.server.act.finish', { table }),
      onConfirm: async () => {
        const res = await s.act({ fn: 'vip_finish_table', requestId, args: { p_reservation_id: r.id, p_force: open.length > 0 }, label: tx('vip.server.done.finished', { table }), optimistic: [{ kind: 'reservation', reservationId: r.id, patch: { vip_status: 'finished' } }] });
        s.setSheet(null);
        if (res.status === 'done') s.done(tx('vip.server.done.finished', { table }));
      },
    });
  }, [s, t, tx, eur]);

  const reopen = useCallback((r: VipReservation) => {
    const table = s.tableLabel(r.assigned_table_id);
    const requestId = newRequestId();
    s.ask({
      title: tx('vip.server.confirm.reopen.title', { table }),
      summary: [{ label: t('vip.server.sum.client'), value: `${s.name(r)} · ${table}` }],
      changes: [t('vip.server.change.reopen'), t('vip.server.change.newCode')],
      confirmLabel: t('vip.server.act.reopen'),
      onConfirm: async () => {
        await s.act({ fn: 'vip_reopen_table', requestId, args: { p_reservation_id: r.id }, label: tx('vip.server.done.reopened', { table }), optimistic: [{ kind: 'reservation', reservationId: r.id, patch: { vip_status: 'active' } }] });
      },
    });
  }, [s, t, tx]);

  /** Nouveau code : il sort tous les téléphones de la table, donc double validation avec résumé (règle de Paul). */
  const newCode = useCallback((r: VipReservation) => {
    const table = s.tableLabel(r.assigned_table_id);
    const current = s.tonight?.sessions.find((x) => x.reservation_id === r.id)?.code ?? null;
    const requestId = newRequestId();
    s.ask({
      title: tx('vip.server.confirm.newCode.title', { table }),
      summary: [
        { label: t('vip.server.sum.client'), value: `${s.name(r)} · ${table}` },
        ...(current ? [{ label: t('vip.server.sum.currentCode'), value: current }] : []),
      ],
      changes: [t('vip.server.change.oldCodeDead'), t('vip.server.change.phonesOut')],
      confirmLabel: t('vip.server.act.newCode'),
      onConfirm: async () => {
        const res = await s.act<{ code?: string }>({ fn: 'vip_regenerate_table_code', requestId, args: { p_reservation_id: r.id }, label: tx('vip.server.done.newCode', { table }) });
        if (res.status === 'done') s.done(tx('vip.server.done.newCode', { table }), res.result?.code ? tx('vip.server.done.code', { code: res.result.code }) : undefined);
      },
    });
  }, [s, t, tx]);

  /** Choix D3 obligatoire quand la table est liée à une autre formule. */
  const needsChoice = useCallback((r: VipReservation, table: PlanTable) => placementNeedsChoice(r, table), []);
  const difference = useCallback((r: VipReservation, table: PlanTable) => upgradeDifference(s.catOfRes(r)?.minimum ?? r.minimum_spend ?? r.total_price, s.categoryById.get(table.zoneId ?? '')?.minimum), [s]);

  const isLive = useCallback((r: VipReservation) => !['cancelled', 'no_show', 'done'].includes(reservationStage(r)), []);

  return { eur, clock, itemsLine, afterLine, orderEur, accountLine, accountShort, tableTitle, install, place, move, otherTable, request, bill, arrived, noShow, accept, refuse, cancel, deliver, finish, reopen, newCode, needsChoice, difference, isLive, locale };
}
