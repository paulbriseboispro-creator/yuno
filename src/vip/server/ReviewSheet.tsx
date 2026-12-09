/**
 * Relecture plein écran d'une commande (client par le QR, précommande) : modifier, accepter, refuser, avec l'effet sur
 * ce qui reste inclus. Une commande acceptée : « À livrer » (Livrée / Annuler).
 */
import { useEffect, useMemo, useState, useRef } from 'react';
import { Check, Info, MessageSquare, Minus, Pencil, Plus, Smartphone, X } from 'lucide-react';
import type { VipOrder } from '../lib/types';
import { afterOrder, linesTotal } from './money';
import { useServer } from './ServerContext';
import { useTodoActions } from './hooks';
import { CloseButton, Sheet, TableChip } from './ui';

interface EditLine { menu_item_id: string; name: string; quantity: number; unit_price: number }

export function ReviewSheet() {
  const s = useServer();
  const orderId = s.sheet?.kind === 'review' ? s.sheet.orderId : null;
  const order = orderId ? s.tonight?.orders.find((o) => o.id === orderId) ?? null : null;
  if (!orderId) return null;
  return (
    <Sheet open variant="full" onClose={() => s.setSheet(null)} label={s.t('vip.server.review.title')}>
      {order ? <ReviewBody order={order} /> : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
          <p className="text-[15px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.review.gone')}</p>
          <button type="button" className="vs-btn w" onClick={() => s.setSheet(null)}>OK</button>
        </div>
      )}
    </Sheet>
  );
}

function ReviewBody({ order }: { order: VipOrder }) {
  const s = useServer();
  const a = useTodoActions();
  const r = s.resById.get(order.reservation_id);
  const review = order.status === 'pending' || order.status === 'preorder';
  const deliver = order.status === 'confirmed' || order.status === 'preparing';
  const original = useMemo<EditLine[]>(() => order.items.map((i) => ({ menu_item_id: i.menu_item_id, name: i.name ?? '—', quantity: i.quantity, unit_price: Number(i.unit_price) || 0 })), [order.items]);
  const [edit, setEdit] = useState(false);
  const [lines, setLines] = useState<EditLine[]>(original);
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (!edit) setLines(original); }, [original, edit]);
  // Traitée ailleurs pendant la relecture (un collègue) : l'écran le dit au lieu de laisser agir.
  const handledElsewhere = !review && !deliver;
  // Ouverte « à relire » puis passée « à livrer » sans que cet écran l'ait acceptée : un collègue l'a fait. (Notre propre
  // acceptation ferme la feuille.)
  const openedToReview = useRef(review);
  const acceptedElsewhere = openedToReview.current && deliver;

  const shown = edit ? lines : original;
  const total = linesTotal(shown);
  const eff = r ? afterOrder(r, total) : null;
  const kept = lines.filter((l) => l.quantity > 0);
  const changed = edit && JSON.stringify(kept.map((l) => [l.menu_item_id, l.quantity])) !== JSON.stringify(original.map((l) => [l.menu_item_id, l.quantity]));
  const table = s.tableLabel(r?.assigned_table_id);
  const cat = r ? s.catOfRes(r) : null;

  const setQty = (id: string, d: number) => setLines((ls) => ls.map((l) => (l.menu_item_id === id ? { ...l, quantity: Math.max(0, Math.min(20, l.quantity + d)) } : l)));
  const add = (m: { id: string; name: string; price: number }) => {
    setLines((ls) => (ls.some((l) => l.menu_item_id === m.id)
      ? ls.map((l) => (l.menu_item_id === m.id ? { ...l, quantity: Math.min(20, l.quantity + 1) } : l))
      : [...ls, { menu_item_id: m.id, name: m.name, quantity: 1, unit_price: m.price }]));
    setAdding(false);
  };

  return (
    <>
      <div className="vs-flow-hd">
        <CloseButton onClick={() => s.setSheet(null)} label={s.t('vip.server.close')} />
        <div className="flex-1 text-center text-[14px] font-semibold" style={{ color: 'var(--vs-t2)' }}>{s.t(deliver ? 'vip.order.deliver' : 'vip.server.review.title')}</div>
        <div style={{ width: 44 }} />
      </div>
      <div className="vs-sb pt-4">
        <div className="vs-gauge flex items-center gap-4">
          <TableChip big label={table} state="seated" className="!h-[72px] !w-[72px] !rounded-[18px] !text-[26px]" />
          <div className="min-w-0">
            <div className="text-[22px] font-semibold">{s.name(r)}</div>
            <div className="mt-0.5 text-[13px]" style={{ color: 'var(--vs-t2)' }}>
              {cat && <><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: cat.color }} />{cat.name} · </>}
              {r ? s.entered(r, true) : ''}
            </div>
            {r && <div className="text-[13px]" style={{ color: 'var(--vs-t2)' }}>{s.tx('vip.server.review.consumed', { consumed: a.eur(r.consumed), credit: a.eur(r.total_price) })}</div>}
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 pb-3 text-[12.5px]" style={{ color: 'var(--vs-t2)', borderBottom: '1px solid var(--vs-bd)' }}>
          <Smartphone className="h-3.5 w-3.5" />{s.tx('vip.server.review.sentBy', { source: s.t(`vip.source.${order.source}`), time: a.clock(order.created_at) })}
        </div>

        {acceptedElsewhere && <div className="vs-box amber"><div className="a"><Info className="h-4 w-4" />{s.t('vip.server.review.acceptedElsewhere')}</div></div>}
        {handledElsewhere && <div className="vs-box amber"><div className="a"><Info className="h-4 w-4" />{s.t('vip.server.review.handled')}</div></div>}

        {shown.map((l) => (
          <div key={l.menu_item_id} className="vs-line" style={{ opacity: l.quantity === 0 ? 0.4 : 1 }}>
            <span className="vs-qty vs-n"><small>×</small>{l.quantity}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[17px] font-semibold">{l.name}</div>
              <div className="text-[12.5px]" style={{ color: 'var(--vs-t3)' }}>{s.tx('vip.server.review.unit', { price: a.eur(l.unit_price) })}</div>
            </div>
            {edit ? (
              <div className="flex gap-2">
                <button type="button" className="vs-step" onClick={() => setQty(l.menu_item_id, -1)} aria-label={s.t('vip.server.less')}><Minus className="h-4 w-4" /></button>
                <button type="button" className="vs-step" onClick={() => setQty(l.menu_item_id, 1)} aria-label={s.t('vip.server.more')}><Plus className="h-4 w-4" /></button>
              </div>
            ) : <span className="vs-n text-[15px] font-semibold" style={{ color: 'var(--vs-t2)' }}>{a.eur(l.unit_price * l.quantity)}</span>}
          </div>
        ))}
        {edit && !adding && (
          <button type="button" className="vs-li w-full" onClick={() => setAdding(true)} style={{ color: 'var(--vs-t2)' }}>
            <Plus className="h-4 w-4" />{s.t('vip.server.review.addItem')}
          </button>
        )}
        {edit && adding && (
          <div className="py-2">
            {s.menu.map((m) => (
              <button key={m.id} type="button" className="vs-li w-full text-left" onClick={() => add(m)}>
                <div className="mid"><div className="a">{m.name}</div><div className="b">{a.eur(m.price)}{m.hiddenFromClients ? ` · ${s.t('vip.server.menu.hidden')}` : ''}</div></div>
                <Plus className="h-4 w-4" />
              </button>
            ))}
          </div>
        )}

        <div className="flex items-baseline justify-between pt-4">
          <span className="text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.sum.total')}</span>
          <span className="vs-n text-[28px] font-semibold">{a.eur(total)}</span>
        </div>
        {order.notes && <div className="vs-note"><MessageSquare className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--vs-blue)' }} />« {order.notes} »</div>}
        {eff?.hasMinimum && (
          <div className="vs-info n"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {s.tx(eff.reached ? 'vip.server.change.afterReached' : 'vip.server.change.after', { after: a.eur(eff.after), min: a.eur(eff.minimum) })}
          </div>
        )}
        {review && <p className="mt-4 text-center text-[12px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.review.canClose')}</p>}
      </div>

      {!handledElsewhere && (
        <div className="vs-foot">
          {review && !edit && (
            <>
              <button type="button" className="vs-btn red" onClick={() => a.accept(order)}><Check className="h-[18px] w-[18px]" />{s.t('vip.server.act.acceptOrder')}</button>
              <div className="vs-duo">
                <button type="button" className="vs-btn gh" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" />{s.t('vip.server.act.edit')}</button>
                <button type="button" className="vs-btn gh" onClick={() => a.refuse(order)}><X className="h-4 w-4" />{s.t('vip.server.act.refuse')}</button>
              </div>
            </>
          )}
          {review && edit && (
            <>
              <button type="button" className="vs-btn red" disabled={kept.length === 0} onClick={() => a.accept(order, changed ? kept : undefined)}>
                <Check className="h-[18px] w-[18px]" />{changed ? s.tx('vip.server.act.acceptEdited', { total: a.eur(total) }) : s.t('vip.server.act.acceptOrder')}
              </button>
              <button type="button" className="vs-btn gh" onClick={() => { setEdit(false); setAdding(false); }}>{s.t('vip.server.act.endEdit')}</button>
            </>
          )}
          {deliver && (
            <>
              <button type="button" className="vs-btn w" onClick={() => a.deliver(order)}><Check className="h-[18px] w-[18px]" />{s.tx('vip.server.act.deliveredAt', { table })}</button>
              <button type="button" className="vs-btn gh" onClick={() => a.cancel(order)}>{s.t('vip.server.act.cancelOrder')}</button>
            </>
          )}
        </div>
      )}
    </>
  );
}
