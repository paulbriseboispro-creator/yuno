/**
 * Fiche d'une table : compte et jauge, code de table à dire au client (et le renouveler), appel / addition reçus du
 * QR, commandes, consos, invités entrés (un QR par personne), client, moment ; addition et « Réglé, libérer » ; table
 * libre ; table bloquée ; client attendu ou à l'entrée.
 */
import { guestKey } from './plural';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight, BellRing, Check, CircleSlash, Clock, Info, Lock, Phone, Receipt, RefreshCw, RotateCcw, Smartphone, Star, UserPlus, Users, Wine,
} from 'lucide-react';
import { reservationStage } from '../lib/states';
import type { PlanTable, VipReservation } from '../lib/types';
import { addition, gauge } from './money';
import { newRequestId } from '../lib/rpc';
import { useServer } from './ServerContext';
import { useTableConsumptions, useTableGuests } from './useServerNight';
import { minutesSince } from './todo';
import { useNow, useTodoActions } from './hooks';
import { CloseButton, GaugeBar, Sheet, TableChip } from './ui';
import { completeMoment } from './moments';

type Seg = 'orders' | 'consos' | 'guests' | 'client';

export function TableSheet() {
  const s = useServer();
  const sheet = s.sheet?.kind === 'table' ? s.sheet : null;
  const r = sheet?.reservationId ? s.resById.get(sheet.reservationId) ?? null : sheet?.tableId ? s.reservationAt(sheet.tableId) ?? null : null;
  const table = sheet?.tableId ? s.tableById.get(sheet.tableId) ?? null : r?.assigned_table_id ? s.tableById.get(r.assigned_table_id) ?? null : null;
  const close = () => s.setSheet(null);
  if (!sheet) return null;
  return (
    <Sheet open onClose={close} label={s.t('vip.server.table.aria')}>
      {r ? <ReservationView r={r} seg={sheet.seg} /> : table ? <FreeTableView table={table} /> : <div className="px-5 pb-8 text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.table.gone')}</div>}
    </Sheet>
  );
}

function FreeTableView({ table }: { table: PlanTable }) {
  const s = useServer();
  const a = useTodoActions();
  const cat = s.categoryById.get(table.zoneId ?? '');
  const st = s.tableStateOf(table);
  const blockedReason = (s.tonight?.blocks ?? []).find((b) => b.table_id === table.id)?.reason ?? table.blockedReason ?? null;
  const seats = (table.capacity ?? 0) + (table.maxExtraPersons ?? 0);
  return (
    <>
      <div className="vs-th">
        <TableChip big label={s.tableLabel(table.id)} state={st} catColor={cat?.color} />
        <div className="t">
          <h3>{s.t(st === 'blocked' ? 'vip.server.table.blocked' : 'vip.server.table.free')}</h3>
          <p>{[cat?.name, seats ? s.tx('vip.server.table.seats', { n: seats }) : null, cat?.minimum ? s.tx('vip.server.table.minimum', { amount: a.eur(cat.minimum) }) : null].filter(Boolean).join(' · ')}</p>
        </div>
        <CloseButton onClick={() => s.setSheet(null)} label={s.t('vip.server.close')} />
      </div>
      <div className="vs-sb">
        {st === 'blocked' ? (
          <div className="vs-box">
            <div className="a"><Lock className="h-4 w-4" />{s.t('vip.server.table.blockedTitle')}</div>
            <div className="b">{blockedReason ? `« ${blockedReason} » · ` : ''}{s.t('vip.server.table.blockedBody')}</div>
          </div>
        ) : (
          <div className="vs-box">
            <div className="a"><Info className="h-4 w-4" />{s.t('vip.server.table.nobody')}</div>
            <div className="b">{s.t('vip.server.table.nobodyBody')}</div>
          </div>
        )}
      </div>
      <div className="vs-foot">
        <button type="button" className="vs-btn red" onClick={() => { s.setSheet(null); s.setFlow({ kind: 'walkin', tableId: table.id }); }}>
          <UserPlus className="h-[18px] w-[18px]" />{s.t(st === 'blocked' ? 'vip.server.act.walkinAnyway' : 'vip.server.act.walkinHere')}
        </button>
        <div className="vs-duo">
          <button type="button" className="vs-btn gh" onClick={() => { s.setSheet(null); s.setFlow({ kind: 'move', toTableId: table.id }); }}><ArrowLeftRight className="h-4 w-4" />{s.t('vip.server.act.bringTable')}</button>
          <button type="button" className="vs-btn gh" onClick={() => { s.setSheet(null); s.setFlow({ kind: 'cash' }); }}><Receipt className="h-4 w-4" />{s.t('vip.server.act.cash')}</button>
        </div>
      </div>
    </>
  );
}

function ReservationView({ r, seg: initialSeg }: { r: VipReservation; seg?: Seg }) {
  const s = useServer();
  const a = useTodoActions();
  const now = useNow(30_000);
  const [seg, setSeg] = useState<Seg>(initialSeg ?? 'orders');
  useEffect(() => { if (initialSeg) setSeg(initialSeg); }, [initialSeg]);
  const stage = reservationStage(r);
  const table = s.tableLabel(r.assigned_table_id);
  const cat = s.catOfRes(r);
  const orders = s.ordersOf(r.id);
  const reqs = s.requestsOf(r.id);
  const code = s.codeOf(r.id);
  const moments = s.momentsOf(r.id);
  const chipState = stage === 'seated' ? 'seated' : stage === 'arrived' ? 'arrived' : stage === 'placed' ? 'reserved' : stage === 'to_place' ? 'none' : 'done';
  const since = r.checked_in_at ? a.clock(r.checked_in_at) : null;

  let sub = '';
  if (stage === 'seated') sub = [s.entered(r, true), since ? s.tx('vip.server.since', { time: since }) : null, cat?.name].filter(Boolean).join(' · ');
  else if (stage === 'arrived') sub = [s.tx('vip.server.atDoorSince', { d: s.dur(minutesSince(new Date(r.checked_in_at ?? r.entry_scanned_at ?? now).getTime(), now)) }), s.tx('vip.server.pers', { n: r.guest_count ?? 1 })].join(' · ');
  else if (stage === 'placed' || stage === 'to_place') sub = [r.arrival_deadline ? s.tx('vip.server.expectedAt', { time: r.arrival_deadline }) : s.t('vip.server.expected'), s.tx('vip.server.pers', { n: r.guest_count ?? 1 }), cat?.name].filter(Boolean).join(' · ');
  else sub = s.t(`vip.stage.${stage}`);

  return (
    <>
      <div className="vs-th">
        <TableChip big label={table} state={chipState} />
        <div className="t"><h3>{s.name(r)}</h3><p>{sub}</p></div>
        <CloseButton onClick={() => s.setSheet(null)} label={s.t('vip.server.close')} />
      </div>
      <div className="vs-sb">
        {stage === 'seated' && <Account r={r} />}
        <ExtraTables r={r} />
        {stage === 'seated' && code && (
          <div className="vs-box">
            <div className="h">
              <span className="vs-code">{code.code}</span>
              <div className="flex-1 text-[12.5px]" style={{ color: 'var(--vs-t2)', lineHeight: 1.4 }}>{s.t(code.locked ? 'vip.server.table.codeLocked' : 'vip.server.table.codeHint')}</div>
            </div>
            <button type="button" className="vs-pill gh mt-2" onClick={() => a.newCode(r)}><RefreshCw className="h-3.5 w-3.5" />{s.t('vip.server.act.newCode')}</button>
          </div>
        )}

        {(stage === 'arrived' || stage === 'placed' || stage === 'to_place') && (
          <div className={`vs-box ${stage === 'arrived' ? 'red' : ''}`}>
            <div className="a"><Clock className="h-4 w-4" />{s.t(stage === 'arrived' ? 'vip.server.table.waitingTitle' : stage === 'to_place' ? 'vip.server.table.toPlaceTitle' : 'vip.server.table.expectedTitle')}</div>
            <div className="b">{[r.assigned_table_id ? s.tx('vip.server.table.reservedAt', { table }) : s.t('vip.server.now.noTable'), cat?.name,
              // Le minimum de CETTE réservation (modifié ou levé depuis la Console) passe avant celui de la catégorie.
              r.minimum_override !== null && r.minimum_override !== undefined
                ? (Number(r.minimum_override) > 0 ? s.tx('vip.server.table.minimum', { amount: a.eur(Number(r.minimum_override)) }) : s.t('vip.server.table.minimumLiftedShort'))
                : cat?.minimum ? s.tx('vip.server.table.minimum', { amount: a.eur(cat.minimum) }) : null].filter(Boolean).join(' · ')}</div>
          </div>
        )}

        {reqs.map((q) => (
          <div key={q.id} className={`vs-box ${q.kind === 'bill' ? 'amber' : 'red'}`}>
            <div className="h">
              <div className="flex-1">
                <div className="a">{q.kind === 'bill' ? <Receipt className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}{s.t(q.kind === 'bill' ? 'vip.server.table.billAsked' : q.status === 'ack' ? 'vip.server.table.callAck' : 'vip.server.table.callOpen')}</div>
                <div className="b">{[q.client_first_name, s.t('vip.server.viaQr'), a.clock(q.created_at)].filter(Boolean).join(' · ')}</div>
              </div>
              {q.kind === 'bill'
                ? <button type="button" className="vs-pill w" onClick={() => a.bill(q, r)}>{s.t('vip.server.act.prepareBill')}</button>
                : <button type="button" className="vs-pill w" onClick={() => a.request(q, r)}>{s.t(q.status === 'ack' ? 'vip.server.act.done' : 'vip.server.act.going')}</button>}
            </div>
          </div>
        ))}

        {orders.filter((o) => o.status === 'pending').map((o) => (
          <div key={o.id} className="vs-box amber">
            <div className="h">
              <div className="flex-1 min-w-0">
                <div className="a"><Wine className="h-4 w-4" />{s.tx('vip.server.table.orderToReview', { time: a.clock(o.created_at) })}</div>
                <div className="b truncate">{a.itemsLine(o)} · {a.orderEur(o)}</div>
              </div>
              <button type="button" className="vs-pill w" onClick={() => s.setSheet({ kind: 'review', orderId: o.id })}>{s.t('vip.server.act.review')}</button>
            </div>
          </div>
        ))}
        {orders.filter((o) => o.status === 'confirmed' || o.status === 'preparing').map((o) => (
          <div key={o.id} className="vs-box">
            <div className="h">
              <div className="flex-1 min-w-0">
                <div className="a"><Wine className="h-4 w-4" />{s.tx('vip.server.table.toDeliverSince', { d: s.dur(minutesSince(new Date(o.confirmed_at ?? o.created_at).getTime(), now)) })}</div>
                <div className="b truncate">{a.itemsLine(o)}</div>
              </div>
              <button type="button" className="vs-pill w" onClick={() => a.deliver(o)}>{s.t('vip.server.act.delivered')}</button>
            </div>
          </div>
        ))}
        {stage !== 'seated' && orders.filter((o) => o.status === 'preorder').map((o) => (
          <div key={o.id} className="vs-box">
            <div className="a"><Wine className="h-4 w-4" />{s.t('vip.server.table.preorder')}</div>
            <div className="b">{a.itemsLine(o)} · {a.orderEur(o)} · {s.t('vip.server.table.preorderHint')}</div>
          </div>
        ))}

        {moments.map((m) => (
          <div key={m.id} className="vs-box gold">
            <div className="h">
              <div className="flex-1">
                <div className="a" style={{ color: 'var(--vs-gold)' }}><Star className="h-4 w-4" />{s.tx('vip.server.table.momentAt', { time: a.clock(m.scheduledAt) })}</div>
                <div className="b">{m.label || s.t(`vip.server.moment.kind.${m.kind}`)}</div>
              </div>
              {stage === 'seated' && <button type="button" className="vs-pill gh" onClick={() => void completeMoment(s, m.id)}>{s.t('vip.server.act.momentDone')}</button>}
            </div>
          </div>
        ))}

        <div className="vs-seg" role="tablist">
          {(['orders', 'consos', 'guests', 'client'] as Seg[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={seg === k} className={seg === k ? 'on' : ''} onClick={() => setSeg(k)}>{s.t(`vip.server.seg.${k}`)}</button>
          ))}
        </div>
        <div className="pt-1">
          {seg === 'orders' && <OrdersList r={r} />}
          {seg === 'consos' && <ConsosList r={r} />}
          {seg === 'guests' && <GuestsList r={r} />}
          {seg === 'client' && <ClientInfo r={r} />}
        </div>
      </div>
      <Footer r={r} />
    </>
  );
}

function Account({ r }: { r: VipReservation }) {
  const s = useServer();
  const a = useTodoActions();
  const add = addition(r);
  const cat = s.catOfRes(r);
  return (
    <div className="vs-gauge">
      {add.hidden ? (
        <>
          <div className="top"><span className="v">{a.accountLine(r)}</span></div>
          {gauge(r) !== null && <GaugeBar ratio={gauge(r) ?? 0} />}
          <div className="vs-gk"><span>{cat?.name ?? ''}</span><span>{s.t('vip.server.bill.due')} <b className="vs-n">{a.eur(add.due)}</b></span></div>
        </>
      ) : (<>
      <div className="top"><span className="v vs-n">{a.eur(r.consumed)}</span><span className="of">{s.tx('vip.server.table.consumedOf', { credit: a.eur(r.total_price) })}</span></div>
      <GaugeBar ratio={gauge(r) ?? 0} />
      <div className="vs-gk"><span>{cat?.name ?? ''}</span><span>{s.t('vip.server.table.minimumLabel')} <b className="vs-n">{a.eur(add.minimum)}</b></span></div>
      {(add.minimum ?? 0) > 0 && (
        <div className={`vs-info ${add.belowMinimum ? '' : 'n'}`}><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {add.belowMinimum ? s.tx('vip.server.table.below', { consumed: a.eur(add.consumed), min: a.eur(add.minimum) }) : s.t('vip.server.table.reached')}
        </div>
      )}
      </>)}
    </div>
  );
}

function OrdersList({ r }: { r: VipReservation }) {
  const s = useServer();
  const a = useTodoActions();
  const orders = s.ordersOf(r.id);
  if (!orders.length) return <p className="py-4 text-[13px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.table.noOrders')}</p>;
  return (
    <div>
      {orders.map((o) => (
        <div key={o.id} className="vs-li">
          <div className="mid"><div className="a">{a.itemsLine(o)}</div><div className="b">{a.clock(o.created_at)} · {s.t(`vip.order.${({ preorder: 'preorder', pending: 'review', confirmed: 'deliver', preparing: 'deliver', served: 'delivered', refused: 'refused', cancelled: 'cancelled' } as const)[o.status]}`)} · {s.t(`vip.source.${o.source}`)}</div></div>
          <span className="tm vs-n" style={{ color: o.status === 'refused' || o.status === 'cancelled' ? 'var(--vs-t3)' : undefined, textDecoration: o.status === 'refused' || o.status === 'cancelled' ? 'line-through' : undefined }}>{a.orderEur(o)}</span>
          {(o.status === 'confirmed' || o.status === 'preparing') && <button type="button" className="vs-pill gh" onClick={() => a.cancel(o)} aria-label={s.t('vip.server.act.cancelOrder')}><CircleSlash className="h-4 w-4" /></button>}
        </div>
      ))}
    </div>
  );
}

function ConsosList({ r }: { r: VipReservation }) {
  const s = useServer();
  const a = useTodoActions();
  const q = useTableConsumptions(r.id);
  if (q.isLoading) return <p className="py-4 text-[13px]" style={{ color: 'var(--vs-t3)' }}>…</p>;
  const rows = q.data ?? [];
  if (!rows.length) return <p className="py-4 text-[13px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.table.noConsos')}</p>;
  return (
    <div>
      {rows.map((c) => (
        <div key={c.id} className="vs-li">
          <div className="mid"><div className="a">{c.quantity > 1 ? `${c.quantity}× ` : ''}{c.itemName}</div><div className="b">{a.clock(c.servedAt)}</div></div>
          <span className="tm vs-n">{a.eur(c.totalPrice)}</span>
        </div>
      ))}
    </div>
  );
}

function GuestsList({ r }: { r: VipReservation }) {
  const s = useServer();
  const a = useTodoActions();
  const q = useTableGuests(r.id);
  const rows = q.data ?? [];
  const total = rows.length || r.guests_total || r.guest_count || 0;
  const inside = rows.length ? rows.filter((g) => g.entryScanned).length : r.guests_in;
  // Sans billet par personne (table sans réservation, réservation ancienne) : rien à compter, jamais « 0/4 entrés ».
  if (!q.isLoading && rows.length === 0 && !r.guests_total) {
    return <p className="py-4 text-[13px]" style={{ color: 'var(--vs-t3)' }}>{s.tx('vip.server.pers', { n: r.guest_count ?? 1 })} · {s.t('vip.server.table.noGuestQr')}</p>;
  }
  return (
    <div>
      <div className="flex items-center gap-1.5 py-3">
        {Array.from({ length: Math.min(total, 20) }).map((_, i) => (
          <span key={i} className="h-3.5 w-3.5 rounded-full" style={{ background: i < inside ? 'var(--vs-green)' : 'transparent', border: i < inside ? 0 : '1.5px solid rgba(255,255,255,.3)' }} />
        ))}
        <span className="ml-auto text-[14px] font-semibold vs-n">{s.tx('vip.server.guestsInShort', { n: `${inside}/${total}` })}</span>
      </div>
      {!rows.length && <p className="text-[12.5px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.table.noGuestQr')}</p>}
      {rows.map((g) => (
        <div key={g.id} className="vs-li">
          <div className="mid">
            <div className="a">{g.guestNumber === 0 ? (r.full_name || s.name(r)) : g.fullName || s.tx('vip.server.table.guestN', { n: g.guestNumber })}</div>
            <div className="b">{g.entryScanned ? s.tx('vip.server.table.entered', { time: a.clock(g.entryScannedAt) }) : s.t('vip.server.table.notEntered')}</div>
          </div>
          {g.entryScanned && <Check className="h-4 w-4" style={{ color: 'var(--vs-green)' }} />}
        </div>
      ))}
    </div>
  );
}

function ClientInfo({ r }: { r: VipReservation }) {
  const s = useServer();
  const a = useTodoActions();
  const rows: [string, string | null][] = [
    [s.t('vip.server.client.name'), r.full_name],
    [s.t('vip.server.client.guests'), s.tx('vip.server.pers', { n: r.guest_count ?? 1 })],
    [s.t('vip.server.client.arrival'), r.arrival_deadline],
    [s.t('vip.server.client.source'), r.attribution_label || null],
    [s.t('vip.server.client.formula'), r.total_price == null ? null : a.eur(r.total_price)],
    [s.t('vip.server.client.remarks'), r.remarks],
  ];
  return (
    <div>
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="vs-li"><div className="mid"><div className="b">{k}</div><div className="a">{v}</div></div></div>
      ))}
      {r.phone && <a href={`tel:${r.phone.replace(/\s+/g, '')}`} className="vs-btn gh mt-3"><Phone className="h-4 w-4" />{s.tx('vip.server.client.call', { phone: r.phone })}</a>}
    </div>
  );
}

function Footer({ r }: { r: VipReservation }) {
  const s = useServer();
  const a = useTodoActions();
  const stage = reservationStage(r);
  const table = s.tableLabel(r.assigned_table_id);
  const actions = useMemo(() => {
    if (stage === 'seated') return (
      <>
        <button type="button" className="vs-btn red" onClick={() => s.setFlow({ kind: 'order', reservationId: r.id })}><Wine className="h-[18px] w-[18px]" />{s.t('vip.server.act.takeOrder')}</button>
        <div className="vs-acts">
          <button type="button" className="vs-ac" onClick={() => s.setFlow({ kind: 'move', reservationId: r.id })}><ArrowLeftRight className="h-[18px] w-[18px]" />{s.t('vip.server.act.move')}</button>
          <button type="button" className="vs-ac" onClick={() => s.setSheet({ kind: 'moment', reservationId: r.id })}><Star className="h-[18px] w-[18px]" />{s.t('vip.server.act.moment')}</button>
          <button type="button" className="vs-ac" onClick={() => a.bill(null, r)}><Receipt className="h-[18px] w-[18px]" />{s.t('vip.server.act.addition')}</button>
        </div>
      </>
    );
    if (stage === 'arrived' || stage === 'placed' || stage === 'to_place') return (
      <>
        {r.assigned_table_id
          ? <button type="button" className="vs-btn red" onClick={() => a.install(r)}><Check className="h-[18px] w-[18px]" />{s.tx(guestKey('vip.server.act.installAt', r.guest_count), { table })}</button>
          : <button type="button" className="vs-btn red" onClick={() => a.otherTable(r)}>{s.t('vip.server.act.chooseTable')}</button>}
        <div className="vs-acts">
          <button type="button" className="vs-ac" onClick={() => a.otherTable(r)}><ArrowLeftRight className="h-[18px] w-[18px]" />{s.t('vip.server.act.otherTable')}</button>
          {stage === 'arrived' || !r.phone
            ? (r.phone
              ? <a className="vs-ac" href={`tel:${r.phone.replace(/\s+/g, '')}`}><Phone className="h-[18px] w-[18px]" />{s.t('vip.server.act.call')}</a>
              : <button type="button" className="vs-ac" disabled><Smartphone className="h-[18px] w-[18px]" />{s.t('vip.server.act.call')}</button>)
            : <button type="button" className="vs-ac" onClick={() => void a.arrived(r)}><Users className="h-[18px] w-[18px]" />{s.t('vip.server.act.arrived')}</button>}
          <button type="button" className="vs-ac" disabled={stage === 'arrived'} onClick={() => a.noShow(r)}><CircleSlash className="h-[18px] w-[18px]" />{s.t('vip.server.act.noShow')}</button>
        </div>
      </>
    );
    if (stage === 'done') return <button type="button" className="vs-btn gh" onClick={() => a.reopen(r)}><RotateCcw className="h-4 w-4" />{s.t('vip.server.act.reopen')}</button>;
    return null;
  }, [stage, r, s, a, table]);
  if (!actions) return null;
  return <div className="vs-foot">{actions}</div>;
}

/** Tables voisines tenues en plus de la principale : « Séparer » rend la table (double validation, vip_set_extra_table). */
function ExtraTables({ r }: { r: VipReservation }) {
  const s = useServer();
  const extras = r.extra_table_ids ?? [];
  if (!extras.length) return null;
  const main = s.tableLabel(r.assigned_table_id);
  const separate = (tableId: string) => {
    const label = s.tableLabel(tableId);
    const requestId = newRequestId();
    s.ask({
      title: s.tx('vip.server.confirm.separate.title', { table: label, main }),
      summary: [{ label: s.t('vip.server.sum.client'), value: s.name(r) }, { label: s.t('vip.server.sum.table'), value: `${main} + ${label}`, tone: 'strong' }],
      changes: [s.tx('vip.server.change.freed', { table: label }), s.tx('vip.server.change.stayAt', { table: main })],
      confirmLabel: s.tx('vip.server.act.separateTable', { table: label }),
      onConfirm: async () => {
        const res = await s.act({ fn: 'vip_set_extra_table', requestId, args: { p_reservation_id: r.id, p_table_id: tableId, p_on: false }, label: s.tx('vip.server.done.separated', { table: label }) });
        if (res.status === 'done') s.done(s.tx('vip.server.done.separated', { table: label }));
      },
    });
  };
  return (
    <div className="vs-box">
      <div className="a">{s.t('vip.server.table.extras')}</div>
      {extras.map((id) => (
        <div key={id} className="flex items-center gap-3 pt-2">
          <b className="vs-n flex-1">{s.tx('vip.server.table.extraOf', { table: s.tableLabel(id), main })}</b>
          <button type="button" className="vs-pill gh" onClick={() => separate(id)}>{s.t('vip.server.act.separate')}</button>
        </div>
      ))}
    </div>
  );
}
