/** Fiche d'une table (clic sur le plan, une attente, une ligne du fil) : qui, depuis quand, entrés, commandes, compte, code. */
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import { tableNumber } from '../lib/plan';
import { isExtraTableOf, orderStage, reservationAtTable, reservationStage, tableState, VIP_STATE_COLORS } from '../lib/states';
import { tableMinimum } from '../server/money';
import { VipRpcError, vipGestures } from '../lib/rpc';
import { useVipInvalidate } from '../lib/hooks';
import type { PlanTable, VipOrder, VipTonight } from '../lib/types';
import { fill, fmtClock, fmtDuration, orderSummary } from './format';
import { minutesSince } from './rules';
import type { TonightAction } from './useTonightActions';
import { AMBER_TEXT, INK, RED_TEXT } from './tokens';
import { Card, Dot, PrimaryButton, SectionTitle, TableBadge } from './ui';

const STATE_COLOR = { free: INK(0.4), reserved: VIP_STATE_COLORS.reserved, arrived: VIP_STATE_COLORS.arrived, seated: VIP_STATE_COLORS.seated, blocked: VIP_STATE_COLORS.blocked } as const;

export function TableSheet({ table, data, now, canAct, onAct, onClose }: {
  table: PlanTable;
  data: VipTonight;
  now: number;
  /** Les gestes de service (installer, accepter…) sont proposés. */
  canAct: boolean;
  onAct: (a: TonightAction) => void;
  onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const { eur } = useNumberFormat();
  const invalidate = useVipInvalidate();
  const tz = data.event.timezone;
  const money = data.money_visible;
  const blockedIds = new Set(data.blocks.map((b) => b.table_id));
  const res = reservationAtTable(table.id, data.reservations);
  const state = tableState(table, { reservations: data.reservations, blockedIds });
  const cat = data.categories.find((c) => c.zone_id === (table.zoneId ?? res?.zone_id));
  const label = tableNumber(table);
  const orders = res ? data.orders.filter((o) => o.reservation_id === res.id) : [];
  const requests = res ? data.requests.filter((q) => q.reservation_id === res.id) : [];
  const session = res ? data.sessions.find((s) => s.reservation_id === res.id) : undefined;
  const block = data.blocks.find((b) => b.table_id === table.id);
  const stage = res ? reservationStage(res) : null;
  const k = (s: string) => t(`vip.tonight.sheet.${s}`);

  const guestsIn = res ? (res.guests_total > 0 ? res.guests_in : (stage === 'seated' || stage === 'done' ? res.guest_count ?? 0 : 0)) : 0;
  const guestsAll = res ? (res.guests_total > 0 ? res.guests_total : res.guest_count ?? 0) : 0;
  const consumed = res ? Number(res.consumed) || 0 : 0;
  // Montants lus dans la base (règle unique, comme l'app du serveur) : engagement (minimum levé, modifié, écart D3
  // compris) et reste inclus. Jamais recalculés ici.
  const minimum = res ? tableMinimum(res) : 0;
  const left = res?.balance ? (res.balance.included_left != null && res.balance.included_left > 0 ? res.balance.included_left : null) : null;
  const feed = data.activity.filter((a) => a.table_id === table.id).slice(0, 5);

  const req = async (id: string, status: 'ack' | 'done') => {
    try { await vipGestures.updateRequest(id, status); invalidate(); }
    catch (e) { toast.error(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic')); }
  };

  const orderBadge = (o: VipOrder) => {
    const s = orderStage(o.status);
    const color = s === 'review' ? RED_TEXT : s === 'deliver' ? AMBER_TEXT : INK(0.55);
    return <span className="text-[12px] font-semibold" style={{ color }}>{t(`vip.order.${s}`)}</span>;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <TableBadge label={label} color={cat?.color} />
        <div className="min-w-0 flex-1">
          <div className="text-[17px] font-semibold leading-tight" style={{ color: INK(0.95) }}>
            {res ? (res.short_name || res.full_name) : fill(k('title'), { n: label })}
          </div>
          <div className="mt-0.5 text-[13px]" style={{ color: INK(0.55) }}>
            {res && <>{fill(k('persons'), { n: res.guest_count ?? 1 })} · </>}
            {cat && <b style={{ color: cat.color, fontWeight: 600 }}>{cat.name}</b>}
            {table.capacity ? <> · {fill(k('seats'), { n: table.capacity })}</> : null}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label={t('vip.confirm.back')} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: INK(0.06), color: INK(0.7) }}><X className="h-4 w-4" /></button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: INK(0.85) }}>
        <Dot color={STATE_COLOR[state]} pulse={state === 'arrived'} />
        <span>{t(`vip.state.${state}`)}</span>
        {stage === 'seated' && session && <span style={{ color: INK(0.5) }}>· {fill(k('since'), { time: fmtClock(session.opened_at, language, tz), dur: fmtDuration(minutesSince(session.opened_at, now)) })}</span>}
        {stage === 'arrived' && (res?.checked_in_at ?? res?.entry_scanned_at) && <span style={{ color: INK(0.5) }}>· {fill(k('arrivedAt'), { time: fmtClock(res.checked_in_at ?? res.entry_scanned_at, language, tz), dur: fmtDuration(minutesSince(res.checked_in_at ?? res.entry_scanned_at, now)) })}</span>}
      </div>

      {state === 'blocked' && <Card className="px-3.5 py-3 text-[13px]" style={{ color: INK(0.75) }}>{block?.reason ? fill(k('blockedWhy'), { why: block.reason }) : k('blocked')}</Card>}
      {state === 'free' && <p className="text-[13px]" style={{ color: INK(0.55) }}>{k('freeHint')}</p>}

      {res && (
        <Card className="space-y-2 px-3.5 py-3 text-[13px]">
          <Row l={k('entered')} v={fill(k('enteredOf'), { a: guestsIn, b: guestsAll })} />
          {res.remarks && <Row l={k('note')} v={res.remarks} />}
          {res.attribution_label && <Row l={k('source')} v={res.attribution_label} />}
        </Card>
      )}

      {session && canAct && (
        <Card className="flex items-center gap-3 px-3.5 py-3">
          <b className="text-[24px] tracking-[0.14em]" style={{ color: INK(0.95) }}>{session.code}</b>
          <span className="text-[12.5px]" style={{ color: INK(0.55) }}>{session.locked ? k('codeLocked') : k('codeHint')}</span>
        </Card>
      )}

      {res && money && (
        <Card className="space-y-2 px-3.5 py-3 text-[13px]">
          <SectionTitle>{k('account')}</SectionTitle>
          <div className="h-1.5 overflow-hidden rounded-full" style={{ background: INK(0.08) }}>
            <div className="h-full rounded-full" style={{ width: `${minimum > 0 ? Math.min(100, (consumed / minimum) * 100) : 0}%`, background: VIP_STATE_COLORS.seated }} />
          </div>
          <Row l={k('consumed')} v={eur(consumed)} strong />
          <Row l={k('minimum')} v={eur(minimum)} />
          <Row l={left !== null ? k('included') : k('minimumReached')} v={left !== null ? eur(left) : '✓'} />
        </Card>
      )}

      {requests.length > 0 && (
        <div className="space-y-2">
          <SectionTitle tone="alert">{k('requests')}</SectionTitle>
          {requests.map((q) => (
            <Card key={q.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="text-[13px]" style={{ color: INK(0.9) }}>
                <b style={{ color: q.status === 'open' ? RED_TEXT : INK(0.9) }}>{t(`vip.tonight.req.${q.kind}`)}</b>
                <span style={{ color: INK(0.5) }}> · {fmtDuration(minutesSince(q.created_at, now))}{q.client_first_name ? ` · ${q.client_first_name}` : ''}</span>
                {q.status === 'ack' && <span style={{ color: INK(0.5) }}> · {k('taken')}</span>}
              </div>
              {canAct && (
                <button type="button" onClick={() => req(q.id, q.status === 'open' ? 'ack' : 'done')} className="shrink-0 rounded-[10px] px-3 py-1.5 text-[12.5px] font-semibold" style={{ background: INK(0.07), color: INK(0.9), border: `1px solid ${INK(0.1)}` }}>
                  {q.status === 'open' ? k('ack') : k('done')}
                </button>
              )}
            </Card>
          ))}
        </div>
      )}

      {res && orders.length > 0 && (
        <div className="space-y-2">
          <SectionTitle>{k('orders')}</SectionTitle>
          {orders.map((o) => {
            const s = orderStage(o.status);
            return (
              <Card key={o.id} className="space-y-2 px-3.5 py-3">
                <div className="flex items-start justify-between gap-3 text-[13px]">
                  <div style={{ color: INK(0.9) }}>
                    <div className="font-semibold">{orderSummary(o)}</div>
                    <div className="mt-0.5 text-[12px]" style={{ color: INK(0.5) }}>{t(`vip.source.${o.source}`)} · {fmtClock(o.created_at, language, tz)}{money && o.total_amount != null ? ` · ${eur(Number(o.total_amount))}` : ''}</div>
                    {o.notes && <div className="mt-0.5 text-[12px]" style={{ color: INK(0.6) }}>« {o.notes} »</div>}
                  </div>
                  {orderBadge(o)}
                </div>
                {canAct && s === 'review' && (
                  <div className="grid grid-cols-2 gap-2">
                    <PrimaryButton onClick={() => onAct({ kind: 'accept', res, order: o, tableLabel: label })}>{k('accept')}</PrimaryButton>
                    <PrimaryButton tone="danger" onClick={() => onAct({ kind: 'refuse', res, order: o, tableLabel: label })}>{k('refuse')}</PrimaryButton>
                  </div>
                )}
                {canAct && s === 'deliver' && <PrimaryButton onClick={() => onAct({ kind: 'deliver', res, order: o, tableLabel: label })}>{k('deliver')}</PrimaryButton>}
                {s === 'preorder' && <p className="text-[12px]" style={{ color: INK(0.5) }}>{k('preorderHint')}</p>}
              </Card>
            );
          })}
        </div>
      )}

      {canAct && res && (
        <div className="space-y-2">
          {(stage === 'arrived' || stage === 'placed') && res.assigned_table_id === table.id && (
            <PrimaryButton tone="go" onClick={() => onAct({ kind: 'install', res, tableId: table.id, tableLabel: label, categoryName: cat?.name ?? null })}>{fill(k('install'), { n: label })}</PrimaryButton>
          )}
          {isExtraTableOf(table.id, res) && <PrimaryButton tone="ghost" onClick={() => onAct({ kind: 'uncombine', res, tableId: table.id, tableLabel: label })}>{k('uncombine')}</PrimaryButton>}
          {stage === 'placed' && <PrimaryButton tone="ghost" onClick={() => onAct({ kind: 'arrived', res, tableLabel: label })}>{k('markArrived')}</PrimaryButton>}
          {stage === 'seated' && <PrimaryButton tone="ghost" onClick={() => onAct({ kind: 'finish', res, tableLabel: label, openOrders: orders.filter((o) => ['review', 'deliver'].includes(orderStage(o.status))).length })}>{k('finish')}</PrimaryButton>}
        </div>
      )}

      {feed.length > 0 && (
        <div>
          <SectionTitle>{k('history')}</SectionTitle>
          <div className="space-y-1.5">
            {feed.map((a) => (
              <div key={a.id} className="text-[12.5px]" style={{ color: INK(0.65) }}>
                <b style={{ color: INK(0.85), fontWeight: 600 }}>{fmtClock(a.created_at, language, tz)}</b> · {t(`vip.tonight.fk.${a.kind}`) !== `vip.tonight.fk.${a.kind}` ? t(`vip.tonight.fk.${a.kind}`) : a.kind}
                {a.actor_name ? ` · ${a.actor_name}` : ''}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ l, v, strong }: { l: string; v: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span style={{ color: INK(0.5) }}>{l}</span>
      <span className="min-w-0 text-right" style={{ color: INK(0.95), fontWeight: strong ? 700 : 600 }}>{v}</span>
    </div>
  );
}
