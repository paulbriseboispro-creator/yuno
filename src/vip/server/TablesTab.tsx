/**
 * Tables : la même salle que le plan, en liste. Mes tables installées (jauge + ce qu'elles attendent), attendues ce
 * soir, chez les collègues, libres.
 */
import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { reservationStage } from '../lib/states';
import type { VipReservation } from '../lib/types';
import { NetBanners } from './NetBanners';
import { SearchButton } from './HomeTab';
import { useServer } from './ServerContext';
import { gauge } from './money';
import { useTodoActions } from './hooks';
import { TableChip } from './ui';

export function TablesTab() {
  const s = useServer();
  const a = useTodoActions();
  const t0 = s.tonight;
  const groups = useMemo(() => {
    const res = t0?.reservations ?? [];
    const mine = (r: VipReservation) => !s.mySections || s.mySections.has(s.catOfRes(r)?.zoneId ?? r.zone_id ?? '');
    const seated = res.filter((r) => reservationStage(r) === 'seated');
    const waiting = res.filter((r) => ['arrived', 'placed', 'to_place'].includes(reservationStage(r)))
      .sort((x, y) => (reservationStage(x) === 'arrived' ? -1 : 0) - (reservationStage(y) === 'arrived' ? -1 : 0) || (x.arrival_deadline ?? '99').localeCompare(y.arrival_deadline ?? '99'));
    const free = s.plan.tables.filter((tb) => s.tableStateOf(tb) === 'free' || s.tableStateOf(tb) === 'blocked');
    const done = res.filter((r) => ['done', 'no_show'].includes(reservationStage(r)));
    return {
      mySeated: seated.filter(mine), otherSeated: seated.filter((r) => !mine(r)),
      waiting, free, done,
    };
  }, [t0?.reservations, s]);
  if (!t0) return null;

  const attention = (r: VipReservation): { text: string; color: string } | null => {
    const orders = s.ordersOf(r.id);
    const reqs = s.requestsOf(r.id);
    if (orders.some((o) => o.status === 'pending')) return { text: s.t('vip.server.tables.toReview'), color: '#FCD34D' };
    if (reqs.some((q) => q.kind === 'bill')) return { text: s.t('vip.server.tables.bill'), color: '#FCD34D' };
    if (reqs.some((q) => q.kind === 'call')) return { text: s.t('vip.server.tables.calls'), color: '#FCA5A5' };
    if (orders.some((o) => o.status === 'confirmed' || o.status === 'preparing')) return { text: s.t('vip.server.tables.toDeliver'), color: 'var(--vs-t2)' };
    return null;
  };

  const seatedRow = (r: VipReservation) => {
    const att = attention(r);
    const g = gauge(r);
    return (
      <button key={r.id} type="button" className="vs-row" onClick={() => s.openTable({ reservationId: r.id })}>
        <TableChip label={s.tableLabel(r.assigned_table_id)} state="seated" />
        <div className="mid">
          <div className="a">{s.name(r)}</div>
          <div className="b">{s.tx('vip.server.guestsIn', { in: r.guests_in, total: r.guests_total || r.guest_count || 0 })}{att && <> · <span style={{ color: att.color }}>{att.text}</span></>}</div>
          <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,.07)', marginTop: 7 }}>
            <div style={{ width: `${Math.round(g * 100)}%`, height: 3, borderRadius: 2, background: g >= 1 ? 'var(--vs-green)' : 'var(--vs-amber)' }} />
          </div>
        </div>
        <span className="tm vs-n">{a.eur(r.consumed)}</span>
      </button>
    );
  };

  return (
    <div className="vs-inner">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h1 className="vs-ptitle">{s.t('vip.server.tab.tables')}</h1>
          <p className="vs-psub">{s.t('vip.server.tables.sub')}</p>
        </div>
        <div className="pt-3"><SearchButton /></div>
      </div>
      <NetBanners />

      <div className="vs-lab">{s.t(s.mySections ? 'vip.server.tables.mineSeated' : 'vip.server.tables.seated')} <span className="c vs-n">{groups.mySeated.length}</span></div>
      {groups.mySeated.length ? <div className="vs-card">{groups.mySeated.map(seatedRow)}</div> : <p className="px-1 text-[13px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.tables.noneSeated')}</p>}

      {groups.waiting.length > 0 && (
        <>
          <div className="vs-lab">{s.t('vip.server.tables.expected')} <span className="c vs-n">{groups.waiting.length}</span></div>
          <div className="vs-card">
            {groups.waiting.map((r) => {
              const st = reservationStage(r);
              return (
                <button key={r.id} type="button" className="vs-row" onClick={() => s.openTable({ reservationId: r.id })}>
                  <TableChip label={s.tableLabel(r.assigned_table_id)} state={st === 'arrived' ? 'arrived' : r.assigned_table_id ? 'reserved' : 'none'} />
                  <div className="mid">
                    <div className="a">{s.name(r)}</div>
                    <div className="b">{[st === 'arrived' ? s.t('vip.server.tables.atDoor') : st === 'to_place' ? s.t('vip.stage.to_place') : r.arrival_deadline ? s.tx('vip.server.expectedAt', { time: r.arrival_deadline }) : s.t('vip.server.expected'), s.tx('vip.server.pers', { n: r.guest_count ?? 1 }), s.catOfRes(r)?.name].filter(Boolean).join(' · ')}</div>
                  </div>
                  <ChevronRight className="h-4 w-4" style={{ color: 'var(--vs-t3)' }} />
                </button>
              );
            })}
          </div>
        </>
      )}

      {groups.otherSeated.length > 0 && (
        <>
          <div className="vs-lab">{s.t('vip.server.tables.colleagues')} <span className="c vs-n">{groups.otherSeated.length}</span></div>
          <div className="vs-card">{groups.otherSeated.map(seatedRow)}</div>
        </>
      )}

      {groups.free.length > 0 && (
        <>
          <div className="vs-lab">{s.t('vip.server.tables.free')} <span className="c vs-n">{groups.free.length}</span></div>
          <div className="flex flex-wrap gap-2">
            {groups.free.map((tb) => {
              const st = s.tableStateOf(tb);
              const cat = s.categoryById.get(tb.zoneId ?? '');
              return (
                <button key={tb.id} type="button" onClick={() => s.openTable({ tableId: tb.id })} aria-label={`${s.tableLabel(tb.id)} · ${s.t(`vip.state.${st}`)}`}
                  style={{ minWidth: 48, minHeight: 44 }}>
                  <TableChip label={s.tableLabel(tb.id)} state={st} catColor={cat?.color} className="!h-11 !min-w-[48px]" />
                </button>
              );
            })}
          </div>
        </>
      )}

      {groups.done.length > 0 && (
        <>
          <div className="vs-lab">{s.t('vip.server.tables.done')} <span className="c vs-n">{groups.done.length}</span></div>
          <div className="vs-card">
            {groups.done.map((r) => (
              <button key={r.id} type="button" className="vs-row" style={{ minHeight: 52 }} onClick={() => s.openTable({ reservationId: r.id })}>
                <TableChip label={s.tableLabel(r.assigned_table_id)} state="done" />
                <div className="mid"><div className="a" style={{ color: 'var(--vs-t2)' }}>{s.name(r)}</div><div className="b">{s.t(`vip.stage.${reservationStage(r)}`)}</div></div>
                <span className="tm vs-n">{a.eur(r.consumed)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
