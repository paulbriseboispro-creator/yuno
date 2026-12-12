/**
 * Accueil : une chose « Maintenant » (la plus urgente, avec son action), puis « Aussi à faire » (un mot de type au
 * dessus de chaque ligne, une phrase qui se comprend seule), la nuit en chiffres, à venir. Avant l'ouverture : ce qu'il
 * reste à préparer.
 */
import { guestKey } from './plural';
import { useMemo, type ReactNode } from 'react';
import { BellRing, CalendarClock, ChevronRight, Clock, DoorOpen, Receipt, Search, Star, Wine } from 'lucide-react';
import { reservationStage } from '../lib/states';
import { useServer } from './ServerContext';
import { buildTodo, isBeforeOpening, minutesSince, openOrders, prepSummary, type TodoItem } from './todo';
import { NetBanners } from './NetBanners';
import { useNow, useTodoActions } from './hooks';
import { TableChip } from './ui';

const TYPE_TONE: Record<TodoItem['type'], { bg: string; fg: string; now: '' | 'amber' | 'blue' }> = {
  arrival: { bg: 'rgba(59,130,246,.14)', fg: '#93C5FD', now: '' },
  call: { bg: 'rgba(239,68,68,.12)', fg: '#FCA5A5', now: '' },
  order: { bg: 'rgba(245,158,11,.12)', fg: '#FCD34D', now: 'amber' },
  bill: { bg: 'rgba(245,158,11,.12)', fg: '#FCD34D', now: 'amber' },
  moment: { bg: 'rgba(231,193,90,.12)', fg: '#E7C15A', now: 'amber' },
};

export function TypeIcon({ type, className = 'h-[18px] w-[18px]' }: { type: TodoItem['type']; className?: string }) {
  switch (type) {
    case 'arrival': return <DoorOpen className={className} />;
    case 'call': return <BellRing className={className} />;
    case 'order': return <Wine className={className} />;
    case 'bill': return <Receipt className={className} />;
    default: return <Star className={className} />;
  }
}

export function HomeHeader({ subtitle }: { subtitle: string }) {
  const s = useServer();
  const first = s.night.identity?.firstName || s.night.identity?.name?.split(' ')[0] || '';
  const avatar = s.night.identity?.avatarUrl;
  return (
    <div className="vs-hd">
      <div className="vs-glow" />
      <button type="button" className="vs-av" onClick={() => s.setSheet({ kind: 'avatar' })} aria-label={s.t('vip.server.avatar.open')}>
        {avatar ? <img src={avatar} alt="" /> : (first[0] || 'Y').toUpperCase()}
      </button>
      <div className="vs-tt">
        <div className="vs-h1">{s.tx('vip.server.hello', { name: first })}<span className={`vs-dot ${s.online && s.night.channelOk ? '' : 'off'}`} aria-label={s.t(s.online ? 'vip.server.net.online' : 'vip.server.net.offline')} /></div>
        <div className="vs-h2">{subtitle}</div>
      </div>
      <SearchButton />
    </div>
  );
}

export function SearchButton() {
  const s = useServer();
  return (
    <button type="button" className="vs-rb" onClick={() => s.setOverlay('search')} aria-label={s.t('vip.server.search.open')}>
      <Search className="h-[19px] w-[19px]" />
    </button>
  );
}

export function HomeTab() {
  const s = useServer();
  const now = useNow(30_000);
  const t0 = s.tonight;
  const todo = useMemo(() => (t0 ? buildTodo(t0, s.moments, now) : []), [t0, s.moments, now]);
  const before = isBeforeOpening(s.event?.startAt, now);
  const eventLine = s.event ? s.tx('vip.server.home.sub', { event: s.event.title }) : s.t('vip.server.role');

  if (!t0) return null;
  return (
    <>
      <HomeHeader subtitle={eventLine} />
      <NetBanners />
      {before ? <PrepHome now={now} /> : <LiveHome todo={todo} now={now} />}
    </>
  );
}

function NowCard({ item, now }: { item: TodoItem; now: number }) {
  const s = useServer();
  const a = useTodoActions();
  const tone = TYPE_TONE[item.type];
  const r = item.reservation;
  const table = s.tableLabel(r.assigned_table_id);
  const cat = s.catOfRes(r);
  const mins = minutesSince(item.since, now);
  let title = '';
  let sub = '';
  let actions: ReactNode = null;
  switch (item.type) {
    case 'arrival':
      title = s.tx('vip.server.now.arrival', { name: s.name(r) });
      sub = [r.assigned_table_id ? s.tx('vip.server.now.yourTable', { table }) : s.t('vip.server.now.noTable'), cat?.name, s.tx('vip.server.pers', { n: r.guest_count ?? 1 }), s.tx('vip.server.atDoorSince', { d: s.dur(mins) })].filter(Boolean).join(' · ');
      actions = r.assigned_table_id
        ? <><button type="button" className="vs-btn red" style={{ flex: 1.6 }} onClick={() => a.install(r)}>{s.tx(guestKey('vip.server.act.installAt', r.guest_count), { table })}</button>
          <button type="button" className="vs-btn gh" style={{ flex: 1 }} onClick={() => a.otherTable(r)}>{s.t('vip.server.act.otherTable')}</button></>
        : <button type="button" className="vs-btn red" onClick={() => a.otherTable(r)}>{s.t('vip.server.act.chooseTable')}</button>;
      break;
    case 'call':
      title = s.tx(item.request?.status === 'ack' ? 'vip.server.now.callAck' : 'vip.server.now.call', { table });
      sub = [item.request?.client_first_name || s.name(r), s.t('vip.server.viaQr'), s.ago(mins)].join(' · ');
      actions = <button type="button" className="vs-btn red" onClick={() => a.request(item.request!, r)}>{s.t(item.request?.status === 'ack' ? 'vip.server.act.done' : 'vip.server.act.going')}</button>;
      break;
    case 'order':
      title = s.tx('vip.server.now.order', { table });
      sub = [s.name(r), a.itemsLine(item.order!)].join(' · ');
      actions = <button type="button" className="vs-btn w" onClick={() => s.setSheet({ kind: 'review', orderId: item.order!.id })}>{s.t('vip.server.act.review')}</button>;
      break;
    case 'bill':
      title = s.tx('vip.server.now.bill', { table });
      sub = [item.request?.client_first_name || s.name(r), s.t('vip.server.viaQr')].join(' · ');
      actions = <button type="button" className="vs-btn w" onClick={() => a.bill(item.request!, r)}>{s.t('vip.server.act.prepareBill')}</button>;
      break;
    case 'moment':
      title = s.tx('vip.server.now.moment', { name: s.name(r), table });
      sub = [item.moment?.label || s.t(`vip.server.moment.kind.${item.moment?.kind}`), a.clock(item.moment!.scheduledAt)].filter(Boolean).join(' · ');
      actions = <button type="button" className="vs-btn w" onClick={() => s.openTable({ reservationId: r.id })}>{s.t('vip.server.act.see')}</button>;
      break;
  }
  return (
    <div className={`vs-now ${tone.now}`}>
      <div className="k"><Clock className="h-3.5 w-3.5" />{s.t('vip.server.now.label')} · {s.t(`vip.server.type.${item.type}`)}</div>
      <div className="t">{title}</div>
      <div className="s">{sub}</div>
      <div className="bt">{actions}</div>
    </div>
  );
}

function TodoRow({ item, now }: { item: TodoItem; now: number }) {
  const s = useServer();
  const a = useTodoActions();
  const tone = TYPE_TONE[item.type];
  const r = item.reservation;
  const table = s.tableLabel(r.assigned_table_id);
  const mins = minutesSince(item.since, now);
  let title = '';
  let sub = '';
  let action: { label: string; run: () => void } | null = null;
  switch (item.type) {
    case 'arrival':
      title = s.tx('vip.server.row.arrival', { name: s.name(r) });
      sub = [r.assigned_table_id ? s.tx('vip.server.now.yourTable', { table }) : s.t('vip.server.now.noTable'), s.tx('vip.server.pers', { n: r.guest_count ?? 1 }), s.ago(mins)].join(' · ');
      action = r.assigned_table_id ? { label: s.tx('vip.server.act.installShort', { table }), run: () => a.install(r) } : { label: s.t('vip.server.act.chooseTable'), run: () => a.otherTable(r) };
      break;
    case 'call':
      title = s.tx(item.request?.status === 'ack' ? 'vip.server.now.callAck' : 'vip.server.now.call', { table });
      sub = [item.request?.client_first_name || s.name(r), s.t('vip.server.viaQr')].join(' · ');
      action = { label: s.t(item.request?.status === 'ack' ? 'vip.server.act.done' : 'vip.server.act.going'), run: () => a.request(item.request!, r) };
      break;
    case 'order':
      title = s.tx('vip.server.now.order', { table });
      sub = [s.name(r), a.itemsLine(item.order!)].join(' · ');
      action = { label: s.t('vip.server.act.review'), run: () => s.setSheet({ kind: 'review', orderId: item.order!.id }) };
      break;
    case 'bill':
      title = s.tx('vip.server.now.bill', { table });
      sub = [item.request?.client_first_name || s.name(r), s.t('vip.server.viaQr')].join(' · ');
      action = { label: s.t('vip.server.act.prepareBill'), run: () => a.bill(item.request!, r) };
      break;
    case 'moment':
      title = s.tx('vip.server.now.moment', { name: s.name(r), table });
      sub = [item.moment?.label || s.t(`vip.server.moment.kind.${item.moment?.kind}`), a.clock(item.moment!.scheduledAt)].filter(Boolean).join(' · ');
      action = { label: s.t('vip.server.act.see'), run: () => s.openTable({ reservationId: r.id }) };
      break;
  }
  return (
    <div className="vs-row">
      <span className="vs-ico" style={{ background: tone.bg, color: tone.fg }}><TypeIcon type={item.type} /></span>
      <button type="button" className="mid text-left" onClick={() => s.openTable({ reservationId: r.id })}>
        <div className="vs-kk">{s.t(`vip.server.type.${item.type}`)}</div>
        <div className="a">{title}</div>
        <div className="b">{sub}</div>
      </button>
      {action && <button type="button" className="vs-pill w" onClick={action.run}>{action.label}</button>}
    </div>
  );
}

function LiveHome({ todo, now }: { todo: TodoItem[]; now: number }) {
  const s = useServer();
  const t0 = s.tonight!;
  const [first, ...rest] = todo;
  const reservations = t0.reservations;
  const stages = reservations.map((r) => reservationStage(r));
  const seated = stages.filter((x) => x === 'seated').length;
  const expected = stages.filter((x) => x === 'placed' || x === 'to_place').length;
  // Personnes entrées / attendues : la définition unique de la base (_vip_event_figures, celle de la Console : billet
  // par personne scanné, sinon le groupe entier dès l'arrivée ou l'installation). Jamais « 0/0 » pour un ajout manuel.
  const guestsIn = Number(t0.figures?.entered) || 0;
  const guestsTotal = Number(t0.figures?.expected) || 0;
  const o = openOrders(t0.orders);
  const upcoming = reservations.filter((r) => reservationStage(r) === 'placed' || reservationStage(r) === 'to_place')
    .sort((a, b) => (a.arrival_deadline ?? '99').localeCompare(b.arrival_deadline ?? '99')).slice(0, 6);

  return (
    <div className="vs-inner">
      {first ? <NowCard item={first} now={now} /> : (
        <div className="vs-now calm">
          <div className="k"><Clock className="h-3.5 w-3.5" />{s.t('vip.server.now.label')}</div>
          <div className="t">{s.t('vip.server.now.nothing')}</div>
          <div className="s">{s.t('vip.server.now.nothingSub')}</div>
        </div>
      )}

      {rest.length > 0 && (
        <>
          <div className="vs-lab">{s.t('vip.server.home.alsoTodo')} <span className="c vs-n">{rest.length}</span></div>
          <div className="vs-card">{rest.map((i) => <TodoRow key={i.key} item={i} now={now} />)}</div>
        </>
      )}

      <div className="vs-lab">{s.t('vip.server.home.night')}</div>
      <div className="vs-stats">
        <div><div className="v vs-n">{seated}<small>/{t0.figures.tables_total || seated}</small></div><div className="l">{s.t('vip.server.stat.seated')}</div></div>
        <div><div className="v vs-n">{expected}</div><div className="l">{s.t('vip.server.stat.expected')}</div></div>
        <div><div className="v vs-n">{guestsIn}<small>/{guestsTotal}</small></div><div className="l">{s.t('vip.server.stat.guestsIn')}</div></div>
        <div><div className="v vs-n">{o.review.length + o.deliver.length}</div><div className="l">{s.t('vip.server.stat.orders')}</div></div>
      </div>

      {upcoming.length > 0 && (
        <>
          <div className="vs-lab">{s.t('vip.server.home.upcoming')} <span className="c vs-n">{upcoming.length}</span></div>
          <div className="vs-card">
            {upcoming.map((r) => (
              <button key={r.id} type="button" className="vs-row" onClick={() => s.openTable({ reservationId: r.id })}>
                <TableChip label={s.tableLabel(r.assigned_table_id)} state={r.assigned_table_id ? 'reserved' : 'none'} />
                <div className="mid">
                  <div className="a">{s.name(r)}</div>
                  <div className="b">{[r.arrival_deadline ? s.tx('vip.server.expectedAt', { time: r.arrival_deadline }) : s.t('vip.server.expected'), s.tx('vip.server.pers', { n: r.guest_count ?? 1 }), s.catOfRes(r)?.name].filter(Boolean).join(' · ')}</div>
                </div>
                <ChevronRight className="h-4 w-4" style={{ color: 'var(--vs-t3)' }} />
              </button>
            ))}
          </div>
        </>
      )}
      <OrdersBar />
    </div>
  );
}

/** « 4 commandes en cours · 1 à relire · 3 à livrer : 25, U1, U2 · Voir ». */
export function OrdersBar() {
  const s = useServer();
  const o = openOrders(s.tonight?.orders ?? []);
  const n = o.review.length + o.deliver.length;
  if (n === 0 || s.sheet || s.flow) return null;
  const tables = [...new Set(o.deliver.map((x) => s.tableLabel(s.resById.get(x.reservation_id)?.assigned_table_id)))].join(', ');
  return (
    <div className="vs-live">
      <span className="pulse" />
      <div className="mid"><b>{s.tx(n > 1 ? 'vip.server.bar.titleN' : 'vip.server.bar.title1', { n })}</b>
        <span>{[o.review.length ? s.tx('vip.server.bar.review', { n: o.review.length }) : null, o.deliver.length ? s.tx('vip.server.bar.deliver', { n: o.deliver.length, tables }) : null].filter(Boolean).join(' · ')}</span>
      </div>
      <button type="button" className="vs-pill w" onClick={() => s.setTab('orders')}>{s.t('vip.server.act.see')}</button>
    </div>
  );
}

function PrepHome({ now }: { now: number }) {
  const s = useServer();
  const a = useTodoActions();
  const t0 = s.tonight!;
  const p = prepSummary(t0, s.moments);
  const start = s.event ? new Date(s.event.startAt).getTime() : now;
  const mins = Math.max(0, Math.round((start - now) / 60_000));
  const inText = mins >= 60 ? s.tx('vip.server.prep.inH', { h: Math.floor(mins / 60), m: String(mins % 60).padStart(2, '0') }) : s.tx('vip.server.prep.inMin', { n: mins });
  const total = t0.figures.tables_total;
  return (
    <div className="vs-inner">
      <div className="vs-now blue">
        <div className="k"><CalendarClock className="h-3.5 w-3.5" />{s.t('vip.server.prep.label')}</div>
        <div className="t">{s.tx('vip.server.prep.opening', { time: a.clock(s.event?.startAt ?? null), in: inText })}</div>
        <div className="s">{[s.tx('vip.server.prep.reserved', { n: p.tablesReserved, total }), p.toPlace.length ? s.tx(p.toPlace.length > 1 ? 'vip.server.prep.toPlaceN' : 'vip.server.prep.toPlace1', { n: p.toPlace.length }) : null].filter(Boolean).join(' ')}</div>
        {p.toPlace.length > 0 && <div className="bt"><button type="button" className="vs-btn w" onClick={() => a.otherTable(p.toPlace[0])}>{s.t('vip.server.prep.placeCta')}</button></div>}
      </div>

      <div className="vs-lab">{s.t('vip.server.prep.todo')}</div>
      <div className="vs-card">
        <PrepRow n={p.toPlace.length} title={s.t('vip.server.prep.rowToPlace')} sub={p.toPlace.slice(0, 3).map((r) => s.name(r)).join(', ') || s.t('vip.server.prep.none')} onClick={() => { s.setTab('tables'); }} />
        <PrepRow n={p.preorders.length} title={s.t('vip.server.prep.rowPreorders')} sub={p.preorders.slice(0, 3).map((o) => s.tableLabel(s.resById.get(o.reservation_id)?.assigned_table_id)).join(', ') || s.t('vip.server.prep.noPreorders')} onClick={() => s.setTab('orders')} />
        <PrepRow n={p.moments.length} title={s.t('vip.server.prep.rowMoments')} sub={p.moments.slice(0, 2).map((m) => `${s.name(s.resById.get(m.reservationId))} · ${a.clock(m.scheduledAt)}`).join(', ') || s.t('vip.server.prep.noMoments')} onClick={() => { const m = p.moments[0]; if (m) s.openTable({ reservationId: m.reservationId }); }} />
      </div>
    </div>
  );
}

function PrepRow({ n, title, sub, onClick }: { n: number; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" className="vs-row" onClick={onClick}>
      <span className="vs-chip c-free vs-n">{n}</span>
      <div className="mid"><div className="a">{title}</div><div className="b">{sub}</div></div>
      <ChevronRight className="h-4 w-4" style={{ color: 'var(--vs-t3)' }} />
    </button>
  );
}
