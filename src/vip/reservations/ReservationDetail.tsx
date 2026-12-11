/**
 * Fiche d'une réservation : état, consigne, demande de table (D2), précommande, convives et qui est entré, argent
 * (bloc existant), avoirs, historique, et les gestes — chaque geste important passe par une double validation.
 */
import { useMemo, useState } from 'react';
import { Mail, Phone, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTableCancelRight } from '@/hooks/useTableCancelRight';
import type { OwnerVipReservation } from '@/hooks/useOwnerVipData';
import { PlacementAdjustmentLine, TableMoneyBlock } from '@/components/owner/vip/TableMoneyBlock';
import { TableCreditNotes } from '@/components/owner/vip/TableCreditNotes';
import { GuestCountEditor } from '@/components/owner/vip/GuestCountEditor';
import { tableMoney } from '@/lib/vipTableRules';
import { VipConfirm } from '../shared/VipConfirm';
import { newRequestId } from '../lib/rpc';
import { tableNumber } from '../lib/plan';
import { orderStage, reservationStage } from '../lib/states';
import type { PlanTable, VipActivity, VipOrder, VipReservation } from '../lib/types';
import { cancelReservation, markArrived, markNoShow, placeOnArrival, uncombineTable } from './actions';
import { isPlacementRequest, resaActions, type CategoryPrice } from './rules';
import { useReservationGuests } from './useReservationsData';
import { MoneyGestures } from './MoneyGestures';
import { Btn, SectionTitle, TableBadge } from './ui';
import { AMBER, BLUE, BORDER, CARD, ink, useClock, useMoney, STAGE_DOT } from './tokens';

type Simple = 'arrived' | 'no_show' | 'unplace' | 'on_arrival' | 'cancel' | { uncombine: PlanTable };

interface Props {
  eventId: string;
  timezone: string | null;
  r: VipReservation;
  detail: OwnerVipReservation | undefined;
  table: PlanTable | null;
  requestedTable: PlanTable | null;
  combined: PlanTable[];
  category: CategoryPrice | null;
  orders: VipOrder[];
  activity: VipActivity[];
  freeOfCategory: PlanTable[];
  moneyVisible: boolean;
  version: number;
  onClose: () => void;
  onPick: (mode: 'place' | 'move' | 'combine' | 'request') => void;
  /** Placer tout de suite sur une table (chip « tables libres » ou table demandée). */
  onChooseTable: (table: PlanTable, mode: 'place' | 'request') => void;
  onChanged: () => void;
}

export function ReservationDetail(p: Props) {
  const { t } = useLanguage();
  const money = useMoney();
  const clock = useClock();
  const { r, detail } = p;
  const stage = reservationStage(r);
  const can = resaActions(r);
  const canCancel = useTableCancelRight(detail ?? null, !!detail && can.cancel);
  const guests = useReservationGuests(r.id, p.version);
  const [confirm, setConfirm] = useState<Simple | null>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  const open = (c: Simple) => { setRequestId(newRequestId()); setConfirm(c); };
  const name = r.short_name || r.full_name || t('vip.reservations.noName');
  const people = t('vip.reservations.people').replace('{n}', String(r.guest_count ?? 1));
  const preorders = p.orders.filter((o) => o.status === 'preorder');
  const otherOrders = p.orders.filter((o) => o.status !== 'preorder' && o.status !== 'cancelled');
  const toRefund = useMemo(() => {
    if (!detail) return 0;
    const m = tableMoney({ totalPrice: detail.totalPrice, deposit: detail.deposit, managementFee: detail.managementFee, feeAbsorbed: detail.feeAbsorbed, chargedTotal: detail.chargedTotal, hasOnlinePayment: detail.hasOnlinePayment });
    return detail.hasOnlinePayment ? Math.max(0, m.paidOnline - (detail.refundedAmount || 0)) : 0;
  }, [detail]);
  const label = p.table ? [tableNumber(p.table), ...p.combined.map(tableNumber)].join('+') : null;

  const afterGesture = (msg: string, out?: { emailFailed?: boolean; noteFailed?: boolean }) => {
    toast.success(msg);
    if (out?.emailFailed) toast.warning(t('vip.reservations.toast.emailFailed'));
    if (out?.noteFailed) toast.warning(t('vip.reservations.toast.noteFailed'));
    p.onChanged();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2.5">
        <TableBadge label={label} toPlaceLabel={t('vip.stage.to_place')} />
        <div className="min-w-0 flex-1">
          <div className="text-[17px] font-semibold leading-tight" style={{ color: ink(0.96) }}>{r.full_name || name}</div>
          <div className="mt-0.5 text-[12.5px]" style={{ color: ink(0.6) }}>
            {people}{p.category && <> · <span className="font-semibold" style={{ color: p.category.color }}>{p.category.name}</span></>}
            {r.arrival_deadline && <> · {t('vip.reservations.arrivalAt').replace('{time}', r.arrival_deadline.slice(0, 5))}</>}
          </div>
        </div>
        <button type="button" onClick={p.onClose} aria-label={t('vip.reservations.close')} className="rounded-full p-1" style={{ color: ink(0.5) }}><X className="h-4 w-4" /></button>
      </div>

      <div className="flex items-center gap-2 text-[13.5px]">
        <span className="h-2 w-2 rounded-full" style={{ background: STAGE_DOT[stage] }} />
        <span style={{ color: ink(0.9) }}>{t(`vip.stage.${stage}`)}</span>
        <span className="flex-1" />
        {r.attribution_label && <span className="truncate rounded-[6px] px-1.5 py-0.5 text-[11px]" style={{ color: ink(0.6), border: `1px solid ${BORDER}` }}>{r.attribution_label}</span>}
      </div>

      {(r.phone || detail?.userEmail) && (
        <div className="flex flex-wrap gap-2">
          {r.phone && <a href={`tel:${r.phone.replace(/\s/g, '')}`} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px]" style={{ border: `1px solid ${BORDER}`, color: ink(0.85) }}><Phone className="h-3.5 w-3.5" />{r.phone}</a>}
          {detail?.userEmail && <a href={`mailto:${detail.userEmail}`} className="inline-flex h-8 max-w-full items-center gap-1.5 truncate rounded-full px-3 text-[12.5px]" style={{ border: `1px solid ${BORDER}`, color: ink(0.85) }}><Mail className="h-3.5 w-3.5" /><span className="truncate">{detail.userEmail}</span></a>}
        </div>
      )}

      {(r.remarks || detail?.placementNote) && (
        <div className="rounded-[14px] px-3 py-2.5 text-[13.5px]" style={{ background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.4)', color: ink(0.92) }}>
          {r.remarks && <p>{r.remarks}</p>}
          {detail?.placementNote && <p className={r.remarks ? 'mt-1' : ''} style={{ color: ink(0.7) }}>{t('vip.reservations.noteToClient')} : {detail.placementNote}</p>}
        </div>
      )}

      {isPlacementRequest(r) && can.answerRequest && (
        <div className="rounded-[14px] p-3" style={{ background: CARD, border: `1px solid ${AMBER}` }}>
          <p className="text-[13.5px] font-semibold" style={{ color: ink(0.95) }}>
            {t('vip.reservations.request.title').replace('{table}', p.requestedTable ? tableNumber(p.requestedTable) : '?')}
          </p>
          <p className="mt-0.5 text-[12.5px]" style={{ color: ink(0.6) }}>{t('vip.reservations.request.body')}</p>
          <div className="mt-2.5 grid gap-2">
            {p.requestedTable && <Btn tone="primary" onClick={() => p.onChooseTable(p.requestedTable!, 'request')}>{t('vip.reservations.request.give').replace('{table}', tableNumber(p.requestedTable))}</Btn>}
            <div className="grid grid-cols-2 gap-2">
              <Btn onClick={() => p.onPick('request')}>{t('vip.reservations.request.other')}</Btn>
              <Btn onClick={() => open('on_arrival')}>{t('vip.reservations.request.onArrival')}</Btn>
            </div>
          </div>
        </div>
      )}

      {preorders.length > 0 && (
        <div className="rounded-[14px] px-3 py-2.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
          <p className="text-[12px]" style={{ color: ink(0.5) }}>{t('vip.reservations.preorder')}</p>
          {preorders.map((o) => <p key={o.id} className="text-[13.5px]" style={{ color: ink(0.92) }}>{itemsText(o)}</p>)}
        </div>
      )}

      {moneyVisible(p, detail) && detail && (
        <div className="space-y-1.5 rounded-[14px] px-3 py-2.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
          <TableMoneyBlock reservation={detail} />
          {detail.placementAdjustment && (
            <p className="text-[12.5px]" style={{ color: AMBER }}>
              <PlacementAdjustmentLine adjustment={detail.placementAdjustment} amount={detail.placementAdjustmentAmount} />
            </p>
          )}
          {r.consumed > 0 && <p className="text-[12.5px]" style={{ color: ink(0.6) }}>{t('vip.reservations.consumed').replace('{amount}', money(r.consumed))}</p>}
          <TableCreditNotes reservationId={r.id} />
          <MoneyGestures r={r} detail={detail} moneyVisible={p.moneyVisible} name={name} people={people} label={label}
            onDone={(msg) => afterGesture(msg)} />
        </div>
      )}

      <div className="rounded-[14px] px-3 py-2.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
        {r.guests_total > 0 && (
          <div className="text-right text-[12.5px] font-semibold" style={{ color: ink(0.9) }}>{t('vip.reservations.guestsIn').replace('{in}', String(r.guests_in)).replace('{total}', String(r.guests_total))}</div>
        )}
        <div>
          <GuestCountEditor reservationId={r.id} guestCount={r.guest_count ?? 1} editable={stage !== 'cancelled' && stage !== 'done' && stage !== 'no_show'} onChanged={p.onChanged} />
        </div>
        {(guests.data ?? []).length > 0 && (
          <ul className="mt-2 space-y-1">
            {(guests.data ?? []).map((g) => (
              <li key={g.id} className="flex items-center justify-between text-[12.5px]">
                <span style={{ color: ink(0.8) }}>{g.full_name || t('vip.reservations.guestN').replace('{n}', String(g.guest_number + 1))}</span>
                <span style={{ color: g.entry_scanned ? BLUE : ink(0.4) }}>
                  {g.entry_scanned ? t('vip.reservations.guestIn').replace('{time}', g.entry_scanned_at ? clock.time(g.entry_scanned_at, p.timezone) : '') : t('vip.reservations.guestOut')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {otherOrders.length > 0 && (
        <div>
          <SectionTitle>{t('vip.reservations.orders')}</SectionTitle>
          {otherOrders.map((o) => (
            <div key={o.id} className="flex justify-between gap-2 text-[12.5px]">
              <span style={{ color: ink(0.85) }}>{itemsText(o)}</span>
              <span className="shrink-0" style={{ color: ink(0.5) }}>{t(`vip.order.${orderStage(o.status)}`)}</span>
            </div>
          ))}
        </div>
      )}

      {stage === 'to_place' && p.freeOfCategory.length > 0 && (
        <div>
          <SectionTitle right={p.freeOfCategory.length}>{t('vip.reservations.freeTables').replace('{cat}', p.category?.name ?? '')}</SectionTitle>
          <div className="flex flex-wrap gap-1.5">
            {p.freeOfCategory.slice(0, 18).map((tb) => (
              <button key={tb.id} type="button" onClick={() => p.onChooseTable(tb, 'place')}
                className="h-9 min-w-[36px] rounded-full px-2 text-[13px] font-semibold"
                style={{ border: `1.5px solid ${p.category?.color ?? ink(0.4)}`, color: ink(0.92) }}>{tableNumber(tb)}</button>
            ))}
          </div>
          <p className="mt-1.5 text-[12px]" style={{ color: ink(0.5) }}>{t('vip.reservations.freeHint')}</p>
        </div>
      )}

      <div className="grid gap-2">
        {can.place && <Btn tone="primary" onClick={() => p.onPick('place')}>{t('vip.reservations.action.place')}</Btn>}
        {(can.move || (p.table && can.unplace)) && (
          <div className="grid grid-cols-2 gap-2">
            {can.move && <Btn onClick={() => p.onPick('move')}>{t('vip.reservations.action.move')}</Btn>}
            {p.table && stage !== 'done' && <Btn onClick={() => p.onPick('combine')}>{t('vip.reservations.action.combine')}</Btn>}
          </div>
        )}
        {p.combined.map((tb) => (
          <Btn key={tb.id} tone="ghost" size="sm" onClick={() => open({ uncombine: tb })}>{t('vip.reservations.action.uncombine').replace('{table}', tableNumber(tb))}</Btn>
        ))}
        {(can.arrived || can.noShow || can.unplace) && (
          <div className="grid grid-cols-2 gap-2">
            {can.arrived && <Btn onClick={() => open('arrived')}>{t('vip.reservations.action.arrived')}</Btn>}
            {can.noShow && <Btn onClick={() => open('no_show')}>{t('vip.reservations.action.noShow')}</Btn>}
            {can.unplace && <Btn tone="ghost" onClick={() => open('unplace')}>{t('vip.reservations.action.unplace')}</Btn>}
          </div>
        )}
        {can.cancel && canCancel && (
          <Btn tone="danger" onClick={() => open('cancel')}>
            {toRefund > 0 ? t('vip.reservations.action.cancelRefund').replace('{amount}', money(toRefund)) : t('vip.reservations.action.cancel')}
          </Btn>
        )}
      </div>

      <div>
        <SectionTitle>{t('vip.reservations.history')}</SectionTitle>
        <ul className="space-y-1.5 border-l pl-3" style={{ borderColor: BORDER }}>
          {p.activity.map((a) => (
            <li key={a.id} className="text-[12.5px]" style={{ color: ink(0.75) }}>
              <span className="tabular-nums" style={{ color: ink(0.45) }}>{clock.time(a.created_at, p.timezone)}</span>{' '}
              {a.actor_name ? `${a.actor_name} · ` : a.actor_role === 'door' ? `${t('vip.reservations.actor.door')} · ` : ''}
              {activityText(t, a)}
            </li>
          ))}
          <li className="text-[12.5px]" style={{ color: ink(0.75) }}>
            <span className="tabular-nums" style={{ color: ink(0.45) }}>{clock.time(r.created_at, p.timezone)}</span>{' '}
            {t('vip.reservations.act.created')}
          </li>
        </ul>
      </div>

      <SimpleConfirms
        which={confirm} onClose={() => setConfirm(null)} r={r} name={name} people={people} label={label} toRefund={toRefund}
        onSiteOnly={!detail?.hasOnlinePayment}
        run={async (c) => {
          if (c === 'arrived') { await markArrived(r.id, requestId); afterGesture(t('vip.reservations.toast.arrived').replace('{name}', name)); }
          else if (c === 'no_show') { await markNoShow(r.id, requestId); afterGesture(t('vip.reservations.toast.noShow').replace('{name}', name)); }
          else if (c === 'unplace' || c === 'on_arrival') { const out = await placeOnArrival(r.id, r.placement_status); afterGesture(t('vip.reservations.toast.unplaced').replace('{name}', name), out); }
          else if (c === 'cancel') { const amount = await cancelReservation(r.id); afterGesture(amount > 0 ? t('vip.reservations.toast.refunded').replace('{amount}', money(amount)) : t('vip.reservations.toast.cancelled')); }
          else { await uncombineTable(r.id, c.uncombine.id, requestId); afterGesture(t('vip.reservations.toast.uncombined').replace('{table}', tableNumber(c.uncombine))); }
        }}
      />
    </div>
  );
}

/** Le bloc argent (prix, acompte, frais, à régler) : seulement pour qui voit l'argent de la soirée, quel que soit le paiement. */
function moneyVisible(p: Props, detail: OwnerVipReservation | undefined): boolean {
  return p.moneyVisible && !!detail;
}

function itemsText(o: VipOrder): string {
  return o.items.filter((i) => !i.parent_order_item_id).map((i) => `${i.quantity} ${i.name ?? '?'}`).join(', ');
}

function activityText(t: (k: string) => string, a: VipActivity): string {
  const key = `vip.reservations.act.${a.kind}`;
  const s = t(key);
  return (s === key ? t('vip.reservations.act.other') : s).replace('{table}', a.table_label ?? '');
}

function SimpleConfirms({ which, onClose, r, name, people, label, toRefund, onSiteOnly, run }: {
  which: Simple | null; onClose: () => void; r: VipReservation; name: string; people: string; label: string | null;
  toRefund: number; onSiteOnly: boolean; run: (c: Simple) => Promise<void>;
}) {
  const { t } = useLanguage();
  const money = useMoney();
  if (!which) return null;
  const key = typeof which === 'string' ? which : 'uncombine';
  const summary = [{ label: t('vip.reservations.confirm.client'), value: `${name} · ${people}` }];
  if (label) summary.push({ label: t('vip.reservations.confirm.table'), value: label });
  const changes: string[] = [];
  let tone: 'default' | 'danger' = 'default';
  let title = t(`vip.reservations.simple.${key}.title`).replace('{name}', name);
  if (key === 'cancel') {
    tone = 'danger';
    if (toRefund > 0) {
      title = t('vip.reservations.simple.cancel.titleRefund').replace('{name}', name);
      summary.push({ label: t('vip.reservations.simple.cancel.refunded'), value: money(toRefund) });
      changes.push(t('vip.reservations.simple.cancel.refundChange'));
    } else changes.push(t(onSiteOnly ? 'vip.reservations.simple.cancel.noMoney' : 'vip.reservations.simple.cancel.nothingLeft'));
    changes.push(t('vip.reservations.simple.cancel.email'));
  } else if (key === 'no_show') { tone = 'danger'; changes.push(t('vip.reservations.simple.no_show.change')); }
  else if (key === 'arrived') changes.push(t('vip.reservations.simple.arrived.change'));
  else if (key === 'unplace' || key === 'on_arrival') {
    changes.push(t('vip.reservations.simple.unplace.change'));
    if (r.assigned_table_id || r.requested_table_id) changes.push(t('vip.reservations.confirm.emailChange'));
  } else if (typeof which !== 'string') {
    summary.push({ label: t('vip.reservations.confirm.addedTable'), value: tableNumber(which.uncombine) });
    changes.push(t('vip.reservations.simple.uncombine.change'));
  }
  return (
    <VipConfirm open onOpenChange={(o) => !o && onClose()} title={title} summary={summary} changes={changes} tone={tone}
      confirmLabel={t(`vip.reservations.simple.${key}.cta`)} onConfirm={() => run(which)} />
  );
}
