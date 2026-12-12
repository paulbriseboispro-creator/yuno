/**
 * Commandes : à relire (relecture plein écran), à livrer (la plus ancienne en haut), précommandes ; les livrées repliées
 * en petites lignes.
 */
import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { VipOrder } from '../lib/types';
import { NetBanners } from './NetBanners';
import { SearchButton } from './HomeTab';
import { useServer } from './ServerContext';
import { minutesSince, openOrders } from './todo';
import { waitParts } from './wait';
import { useNow, useTodoActions } from './hooks';
import { TableChip } from './ui';

export function OrdersTab() {
  const s = useServer();
  const now = useNow(30_000);
  const [showDelivered, setShowDelivered] = useState(false);
  if (!s.tonight) return null;
  const o = openOrders(s.tonight.orders);
  return (
    <div className="vs-inner">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h1 className="vs-ptitle">{s.t('vip.server.tab.orders')}</h1>
          <p className="vs-psub">{s.t('vip.server.orders.sub')}</p>
        </div>
        <div className="pt-3"><SearchButton /></div>
      </div>
      <NetBanners />

      <div className="vs-lab">{s.t('vip.order.review')} <span className="c vs-n">{o.review.length}</span><span className="r">{s.t('vip.server.orders.reviewHint')}</span></div>
      {o.review.length === 0 && <Empty text={s.t('vip.server.orders.noneReview')} />}
      {o.review.map((x) => <OrderCard key={x.id} order={x} now={now} mode="review" />)}

      <div className="vs-lab">{s.t('vip.order.deliver')} <span className="c vs-n">{o.deliver.length}</span><span className="r">{s.t('vip.server.orders.oldestFirst')}</span></div>
      {o.deliver.length === 0 && <Empty text={s.t('vip.server.orders.noneDeliver')} />}
      {o.deliver.map((x) => <OrderCard key={x.id} order={x} now={now} mode="deliver" />)}

      {o.preorders.length > 0 && (
        <>
          <div className="vs-lab">{s.t('vip.server.orders.preorders')} <span className="c vs-n">{o.preorders.length}</span><span className="r">{s.t('vip.server.salle.atInstall')}</span></div>
          {o.preorders.map((x) => <OrderCard key={x.id} order={x} now={now} mode="preorder" />)}
        </>
      )}

      {o.delivered.length > 0 && (
        <>
          <button type="button" className="vs-lab w-full" onClick={() => setShowDelivered((v) => !v)} aria-expanded={showDelivered}>
            {s.t('vip.server.orders.delivered')} <span className="c vs-n">{o.delivered.length}</span>
            <span className="r">{showDelivered ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</span>
          </button>
          {showDelivered && <DeliveredList orders={o.delivered} />}
        </>
      )}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-1 pb-1 text-[13px]" style={{ color: 'var(--vs-t3)' }}>{text}</p>;
}

function OrderCard({ order, now, mode }: { order: VipOrder; now: number; mode: 'review' | 'deliver' | 'preorder' }) {
  const s = useServer();
  const a = useTodoActions();
  const r = s.resById.get(order.reservation_id);
  const cat = r ? s.catOfRes(r) : null;
  const since = new Date(mode === 'deliver' ? order.confirmed_at ?? order.created_at : order.created_at).getTime();
  const source = s.t(`vip.source.${order.source}`);
  const meta = mode === 'deliver' && order.confirmed_at ? `${source} · ${s.tx('vip.server.orders.acceptedAt', { time: a.clock(order.confirmed_at) })}` : source;
  const table = s.tableLabel(r?.assigned_table_id);
  const mins = minutesSince(since, now);
  // Au-delà d'une nuit, plus de compteur : la date (une commande oubliée, pas une attente).
  const wait = waitParts(mins).kind === 'long'
    ? new Date(since).toLocaleDateString(a.locale, { day: '2-digit', month: '2-digit' })
    : s.dur(mins);
  return (
    <div className={`vs-ord vs-ord2 ${mode === 'review' ? 'rv' : ''}`}>
      <div className="hd">
        <span className="tn vs-n">{table}</span>
        <div className="who">
          <b>{s.name(r)}</b>
          {cat && <span><i style={{ background: cat.color }} />{cat.name}</span>}
        </div>
        <div className="ag"><b className="vs-n">{wait}</b><span className="vs-n">{a.clock(new Date(since).toISOString())}</span></div>
      </div>
      <div className="meta">{meta}</div>
      <div className="items">
        {order.items.filter((i) => !i.parent_order_item_id).map((i, k) => <div key={k}><b className="vs-n">{i.quantity}×</b> {i.name}</div>)}
        {order.notes && <div style={{ color: 'var(--vs-t2)', fontSize: 13 }}>« {order.notes} »</div>}
      </div>
      {mode === 'review' && <button type="button" className="vs-btn red" onClick={() => s.setSheet({ kind: 'review', orderId: order.id })}>{s.t('vip.server.act.reviewOrder')}</button>}
      {mode === 'deliver' && <button type="button" className="vs-btn w" onClick={() => a.deliver(order)}>✓ {s.tx('vip.server.act.deliveredAt', { table })}</button>}
      {mode === 'preorder' && r?.vip_status === 'active' && <button type="button" className="vs-btn gh" onClick={() => s.setSheet({ kind: 'review', orderId: order.id })}>{s.t('vip.server.act.reviewOrder')}</button>}
    </div>
  );
}

function DeliveredList({ orders }: { orders: VipOrder[] }) {
  const s = useServer();
  const a = useTodoActions();
  return (
    <div className="vs-card">
      {orders.map((x) => {
        const r = s.resById.get(x.reservation_id);
        return (
          <button key={x.id} type="button" className="vs-row" style={{ minHeight: 52 }} onClick={() => r && s.openTable({ reservationId: r.id, seg: 'orders' })}>
            <TableChip label={s.tableLabel(r?.assigned_table_id)} state="done" />
            <div className="mid"><div className="a" style={{ fontSize: 13.5 }}>{a.itemsLine(x)}</div><div className="b">{s.name(r)} · {a.clock(x.served_at)}</div></div>
            <span className="tm vs-n">{a.orderEur(x)}</span>
          </button>
        );
      })}
    </div>
  );
}
