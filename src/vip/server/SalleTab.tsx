/**
 * Salle : le plan en grand qu'on fait glisser (VipFloorPlan, les couleurs de la Console), raccourcis « Mes tables »
 * et par catégorie, « Toute la salle », les couleurs expliquées, la commande la plus urgente sous le plan (avant
 * l'ouverture : les précommandes à préparer).
 */
import { useMemo, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { VipFloorPlan } from '../shared/VipFloorPlan';
import { reservationStage } from '../lib/states';
import { SearchButton } from './HomeTab';
import { NetBanners } from './NetBanners';
import { useServer } from './ServerContext';
import { isBeforeOpening, openOrders } from './todo';
import { useNow, useTodoActions } from './hooks';
import { TableChip } from './ui';

export function SalleTab() {
  const s = useServer();
  const a = useTodoActions();
  const now = useNow(60_000);
  const t0 = s.tonight;
  const mine = s.mySections;
  const [zone, setZone] = useState<string | 'mine' | 'all'>(mine ? 'mine' : 'all');
  const before = isBeforeOpening(s.event?.startAt, now);

  const counts = useMemo(() => {
    const st = (t0?.reservations ?? []).map((r) => reservationStage(r));
    const free = s.plan.tables.filter((tb) => s.tableStateOf(tb) === 'free').length;
    return { seated: st.filter((x) => x === 'seated').length, placed: st.filter((x) => x === 'placed').length, arrived: st.filter((x) => x === 'arrived').length, toPlace: st.filter((x) => x === 'to_place').length, free };
  }, [t0?.reservations, s]);

  if (!t0) return null;
  const mineIds = mine ? [...mine] : [];
  // « Mes tables » sur UNE catégorie : le plan s'y recadre ; sur plusieurs, il montre toute la salle (le plan partagé
  // ne sait recadrer que sur une catégorie : demande faite au socle).
  const focus = zone === 'all' ? null : zone === 'mine' ? (mineIds.length === 1 ? mineIds[0] : null) : zone;
  const o = openOrders(t0.orders);
  const urgent = [...o.review, ...o.deliver].slice(0, 2);
  const sub = before
    ? s.tx('vip.server.salle.subPrep', { reserved: counts.placed + counts.seated, toPlace: counts.toPlace })
    : s.tx('vip.server.salle.sub', { seated: counts.seated, placed: counts.placed, arrived: counts.arrived, free: counts.free });

  return (
    <div className="vs-salle">
      <div className="vs-stop">
        <div className="r1">
          <div className="ti"><b>{s.t('vip.server.tab.salle')}</b><span>{sub}</span></div>
          <SearchButton />
        </div>
        <div className="vs-zones" role="tablist" aria-label={s.t('vip.server.salle.zones')}>
          {mine && <button type="button" role="tab" aria-selected={zone === 'mine'} className={zone === 'mine' ? 'on' : ''} onClick={() => setZone('mine')}>{s.t('vip.server.salle.mine')}</button>}
          {s.categories.map((c) => (
            <button key={c.zoneId} type="button" role="tab" aria-selected={zone === c.zoneId} className={zone === c.zoneId ? 'on' : ''} onClick={() => setZone(c.zoneId)}>
              <i style={{ background: c.color }} />{c.name}
            </button>
          ))}
          <button type="button" role="tab" aria-selected={zone === 'all'} className={zone === 'all' ? 'on' : ''} onClick={() => setZone('all')}>{s.t('vip.server.salle.all')}</button>
        </div>
        <div className="mt-3"><NetBanners /></div>
      </div>

      <div className="vs-planwrap">
        <VipFloorPlan
          layout={t0.plan?.layout ?? null}
          categories={s.categories.map((c) => ({ zone_id: c.zoneId, color: c.color, name: c.name }))}
          reservations={t0.reservations}
          orders={t0.orders}
          requests={t0.requests}
          blockedIds={s.blockedIds}
          showNames
          focusZoneId={focus}
          backgroundUrl={t0.plan?.background_image_url ?? null}
          className="!rounded-none !border-x-0"
          onTableClick={(tb) => s.openTable({ tableId: tb.id })}
          overlay={(
            <button type="button" className="vs-fbtn" style={{ left: 12, bottom: 12 }} onClick={() => s.setSheet({ kind: 'legend' })}>
              <CircleHelp className="h-3.5 w-3.5" />{s.t('vip.server.salle.colors')}
            </button>
          )}
        />
      </div>

      <div className="vs-under">
        {before ? (
          <>
            <div className="vs-lab" style={{ marginTop: 10 }}>{s.t('vip.server.salle.preorders')} <span className="c vs-n">{o.preorders.length}</span></div>
            {o.preorders.length === 0 && <p className="text-[13px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.salle.noPreorders')}</p>}
            {o.preorders.slice(0, 3).map((x) => {
              const r = s.resById.get(x.reservation_id);
              return (
                <button key={x.id} type="button" className="vs-dl" onClick={() => r && s.openTable({ reservationId: r.id })}>
                  <TableChip label={s.tableLabel(r?.assigned_table_id)} state={r?.assigned_table_id ? 'reserved' : 'none'} />
                  <div className="mid"><div className="a">{a.itemsLine(x)}</div><div className="b">{s.name(r)} · {s.t('vip.server.salle.atInstall')}</div></div>
                </button>
              );
            })}
          </>
        ) : (
          <>
            <div className="vs-lab" style={{ marginTop: 10 }}>{s.t('vip.server.salle.inProgress')} <span className="c vs-n">{o.review.length + o.deliver.length}</span>
              <button type="button" className="r" style={{ color: 'var(--vs-t2)' }} onClick={() => s.setTab('orders')}>{s.t('vip.server.seeAll')}</button></div>
            {urgent.length === 0 && <p className="text-[13px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.orders.none')}</p>}
            {urgent.map((x) => {
              const r = s.resById.get(x.reservation_id);
              const review = x.status === 'pending';
              return (
                <div key={x.id} className="vs-dl">
                  <TableChip label={s.tableLabel(r?.assigned_table_id)} state="seated" />
                  <div className="mid"><div className="a">{a.itemsLine(x)}</div><div className="b">{s.name(r)} · <span style={{ color: review ? '#FCD34D' : 'var(--vs-t2)' }}>{s.t(review ? 'vip.order.review' : 'vip.order.deliver')}</span></div></div>
                  {review
                    ? <button type="button" className="vs-pill w" onClick={() => s.setSheet({ kind: 'review', orderId: x.id })}>{s.t('vip.server.act.review')}</button>
                    : <button type="button" className="vs-pill w" onClick={() => a.deliver(x)}>{s.t('vip.server.act.delivered')}</button>}
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
