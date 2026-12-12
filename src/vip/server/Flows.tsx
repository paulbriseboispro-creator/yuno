/**
 * Les flux pas à pas du « + » et de la fiche d'une table (plein écran, une main) :
 *   - Ouvrir une table sans réservation : personnes → table sur le plan (tables libres qui conviennent entourées) →
 *     prénom ET nom, personnes, e-mail facultatif, minimum de la catégorie ou sans → résumé → confirmation.
 *   - Prendre une commande : table → toute la carte (bouteilles cachées aux clients comprises), « Encore la même
 *     chose » → relecture avec le client → enregistrer (« Déjà livrée » = double validation, entre au compte).
 *   - Déplacer des clients / installer sur une autre table : client → table → résumé (surclassement offert ou
 *     différence à régler sur place quand la catégorie change, D3).
 *   - Encaisser : une bouteille servie et réglée à une table (entre au compte), double validation.
 */
import { guestKey } from './plural';
import { searchMenu } from './menuSearch';
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, Info, Minus, Pencil, Plus, RotateCcw, Search, X } from 'lucide-react';
import { VipFloorPlan } from '../shared/VipFloorPlan';
import { newRequestId, VipRpcError } from '../lib/rpc';
import { reservationStage } from '../lib/states';
import type { PlanTable, VipReservation } from '../lib/types';
import { afterOrder, linesTotal } from './money';
import { useServer } from './ServerContext';
import { useTodoActions, type Adjustment } from './hooks';
import { isBeforeOpening } from './todo';
import { Sheet, TableChip } from './ui';

// ── Coquille d'un flux ────────────────────────────────────────────────────────────────────────────────
function FlowShell({ kicker, step, steps, title, onBack, onClose, children, footer }: {
  kicker: string; step: number; steps: number; title: string; onBack?: () => void; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  const s = useServer();
  return (
    <Sheet open variant="full" onClose={onClose} label={title} footer={footer}>
      <div className="vs-flow-hd">
        <button type="button" className="vs-x" onClick={onBack ?? onClose} aria-label={s.t(onBack ? 'vip.server.back' : 'vip.server.close')}>
          {onBack ? <ArrowLeft className="h-[18px] w-[18px]" /> : <X className="h-[18px] w-[18px]" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="k">{kicker} · {step}/{steps}</div>
          <h2>{title}</h2>
        </div>
      </div>
      <div className="vs-prog" aria-hidden>{Array.from({ length: steps }).map((_, i) => <i key={i} className={i < step ? 'on' : ''} />)}</div>
      <div className="vs-sb vs-flow-body">{children}</div>
    </Sheet>
  );
}

function seatsOf(tb: PlanTable): number {
  return (tb.capacity ?? 0) + (tb.maxExtraPersons ?? 0);
}

/** Plan en mode « choisir » : tables libres qui conviennent entourées, le reste effacé. */
function PickPlan({ highlight, selected, onPick }: { highlight: string[]; selected: string | null; onPick: (tb: PlanTable) => void }) {
  const s = useServer();
  const t0 = s.tonight!;
  return (
    <>
      <VipFloorPlan
        layout={t0.plan?.layout ?? null}
        categories={s.categories.map((c) => ({ zone_id: c.zoneId, color: c.color, name: c.name }))}
        reservations={t0.reservations}
        blockedIds={s.blockedIds}
        mode="pick"
        highlightIds={highlight}
        selectedId={selected}
        onTableClick={(tb) => onPick(tb)}
        height={420}
      />
      <p className="mt-2 text-center text-[12px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.flow.pickHint')}</p>
    </>
  );
}

/** Grille des tables installées (choisir à quelle table on sert). */
function SeatedGrid({ onPick, exclude }: { onPick: (r: VipReservation) => void; exclude?: string }) {
  const s = useServer();
  const a = useTodoActions();
  const seated = (s.tonight?.reservations ?? []).filter((r) => reservationStage(r) === 'seated' && r.id !== exclude)
    .sort((x, y) => s.tableLabel(x.assigned_table_id).localeCompare(s.tableLabel(y.assigned_table_id), undefined, { numeric: true }));
  if (!seated.length) return <p className="text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.flow.noSeated')}</p>;
  return (
    <>
      <div className="vs-tgrid">
        {seated.map((r) => (
          <button key={r.id} type="button" className="vs-tcell c-seated" onClick={() => onPick(r)}>
            <b className="vs-n">{s.tableLabel(r.assigned_table_id)}</b><span>{(r.short_name || r.full_name || '').split(' ')[0]}</span><small className="vs-n">{a.accountShort(r)}</small>
          </button>
        ))}
      </div>
      <p className="mt-4 text-center text-[12px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.flow.seatedHint')}</p>
    </>
  );
}

// ── Ouvrir une table sans réservation ─────────────────────────────────────────────────────────────────
export function WalkinFlow({ initialTable }: { initialTable?: string }) {
  const s = useServer();
  const a = useTodoActions();
  const [step, setStep] = useState(initialTable ? 3 : 1);
  const [guests, setGuests] = useState(4);
  const [tableId, setTableId] = useState<string | null>(initialTable ?? null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [minMode, setMinMode] = useState<'category' | 'none' | 'other'>('category');
  const [other, setOther] = useState('');
  const close = () => s.setFlow(null);
  const kicker = s.t('vip.server.walkin.kicker');

  const free = useMemo(() => s.plan.tables.filter((tb) => s.tableStateOf(tb) === 'free'), [s]);
  const fit = useMemo(() => free.filter((tb) => { const n = seatsOf(tb); return n === 0 || n >= guests; }).map((tb) => tb.id), [free, guests]);
  const table = tableId ? s.tableById.get(tableId) ?? null : null;
  const cat = table ? s.categoryById.get(table.zoneId ?? '') ?? null : null;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const nameOk = parts.length >= 2;
  const emailOk = !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  // Sans l'accès à l'argent : le minimum de la catégorie seulement (la base refuse le reste, 20270109100000).
  const seesMoney = s.tonight?.money_visible !== false;
  const mode = seesMoney ? minMode : 'category';
  const minimum = mode === 'category' ? cat?.minimum ?? 0 : mode === 'none' ? 0 : Math.max(0, Number(other.replace(',', '.')) || 0);

  const submit = () => {
    if (!table || !nameOk) return;
    const label = s.tableLabel(table.id);
    const requestId = newRequestId();
    const blocked = s.tableStateOf(table) === 'blocked';
    const fullName = parts.join(' ');
    s.ask({
      title: s.tx('vip.server.confirm.walkin.title', { name: fullName, table: label }),
      summary: [
        { label: s.t('vip.server.sum.client'), value: `${fullName} · ${s.tx('vip.server.pers', { n: guests })}` },
        { label: s.t('vip.server.sum.table'), value: [label, cat?.name].filter(Boolean).join(' · '), tone: 'strong' },
        { label: s.t('vip.server.sum.minimum'), value: minimum > 0 ? a.eur(minimum) : s.t('vip.server.walkin.noMinimum') },
        ...(email.trim() ? [{ label: s.t('vip.server.sum.email'), value: email.trim() }] : []),
        ...(blocked ? [{ label: s.t('vip.state.blocked'), value: s.t('vip.server.walkin.blockedWarn'), tone: 'warn' as const }] : []),
      ],
      changes: [s.t('vip.server.change.walkin'), s.t('vip.server.change.codeCreated'), minimum > 0 ? s.tx('vip.server.change.minimumDue', { amount: a.eur(minimum) }) : s.t('vip.server.change.consosOnly')],
      confirmLabel: s.tx(guestKey('vip.server.act.installAt', guests), { table: label }),
      onConfirm: async () => {
        const res = await s.act<{ reservation_id?: string; code?: string }>({
          fn: 'vip_open_walkin', requestId,
          args: {
            p_event_id: s.event?.id, p_table_id: table.id, p_first_name: parts[0], p_last_name: parts.slice(1).join(' '), p_guest_count: guests,
            p_email: email.trim() || null, p_phone: null, p_zone_id: table.zoneId ?? null, p_pack_id: cat?.defaultPackId ?? null,
            p_total_price: minimum, p_minimum_spend: minimum,
          },
          label: s.tx('vip.server.done.walkin', { name: fullName, table: label }),
        });
        s.setFlow(null);
        if (res.status === 'done') {
          s.done(s.tx('vip.server.done.walkin', { name: fullName, table: label }), res.result?.code ? s.tx('vip.server.done.code', { code: res.result.code }) : undefined);
          if (res.result?.reservation_id) setTimeout(() => s.openTable({ reservationId: res.result!.reservation_id }), 700);
        }
      },
    });
  };

  if (step === 1) return (
    <FlowShell kicker={kicker} step={1} steps={3} title={s.t('vip.server.walkin.howMany')} onClose={close}
      footer={<button type="button" className="vs-btn red" onClick={() => setStep(2)}>{s.t('vip.server.walkin.chooseTable')} <ArrowRight className="h-4 w-4" /></button>}>
      <div className="mt-8 flex items-center justify-center gap-8">
        <button type="button" className="vs-x" style={{ width: 64, height: 64 }} onClick={() => setGuests((g) => Math.max(1, g - 1))} aria-label={s.t('vip.server.less')}><Minus className="h-6 w-6" /></button>
        <div className="text-center"><div className="vs-big vs-n">{guests}</div><div className="text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.persons')}</div></div>
        <button type="button" className="vs-x" style={{ width: 64, height: 64 }} onClick={() => setGuests((g) => Math.min(50, g + 1))} aria-label={s.t('vip.server.more')}><Plus className="h-6 w-6" /></button>
      </div>
      <div className="vs-opts mt-8 justify-center">{[2, 4, 6, 8, 10].map((n) => <button key={n} type="button" className={`vs-opt vs-n ${guests === n ? 'on' : ''}`} onClick={() => setGuests(n)}>{n}</button>)}</div>
    </FlowShell>
  );

  if (step === 2) return (
    <FlowShell kicker={kicker} step={2} steps={3} title={s.t('vip.server.walkin.whichTable')} onBack={() => setStep(1)} onClose={close}
      footer={<>
        {table && <p className="text-center text-[13px]" style={{ color: 'var(--vs-t2)' }}><b style={{ color: '#fff' }}>{s.tableLabel(table.id)}</b>{[cat?.name, seatsOf(table) ? s.tx('vip.server.table.seats', { n: seatsOf(table) }) : null, cat?.minimum ? s.tx('vip.server.table.minimum', { amount: a.eur(cat.minimum) }) : null].filter(Boolean).map((x) => ` · ${x}`).join('')}</p>}
        <button type="button" className="vs-btn red" disabled={!table} onClick={() => setStep(3)}>{s.t('vip.server.continue')} <ArrowRight className="h-4 w-4" /></button>
      </>}>
      <PickPlan highlight={fit} selected={tableId} onPick={(tb) => { const st = s.tableStateOf(tb); if (st === 'free' || st === 'blocked') setTableId(tb.id); }} />
      {fit.length === 0 && <div className="vs-box amber"><div className="a"><Info className="h-4 w-4" />{s.t('vip.server.walkin.noneFit')}</div></div>}
    </FlowShell>
  );

  return (
    <FlowShell kicker={kicker} step={3} steps={3} title={s.t('vip.server.walkin.who')} onBack={() => setStep(2)} onClose={close}
      footer={<>
        <button type="button" className="vs-btn red" disabled={!nameOk || !table || !emailOk} onClick={submit}><Check className="h-[18px] w-[18px]" />{s.tx(guestKey('vip.server.act.installAt', guests), { table: s.tableLabel(tableId) })}</button>
        <p className="text-center text-[12px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.walkin.nameWhy')}</p>
      </>}>
      <div className="vs-fl" style={{ marginTop: 0 }}>{s.t('vip.server.walkin.name')}</div>
      <input className="vs-input" value={name} autoComplete="off" autoCapitalize="words" maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={s.t('vip.server.walkin.namePh')} aria-invalid={!!name && !nameOk} />
      {!!name && !nameOk && <p className="mt-1.5 text-[12px]" style={{ color: '#FCD34D' }}>{s.t('vip.server.walkin.nameFull')}</p>}
      <div className="vs-fl">{s.t('vip.server.walkin.persons')}</div>
      <div className="vs-opts">{[2, 4, 6, 8, 10].map((n) => <button key={n} type="button" className={`vs-opt vs-n ${guests === n ? 'on' : ''}`} onClick={() => setGuests(n)}>{n}</button>)}</div>
      <div className="vs-fl">{s.t('vip.server.walkin.email')}</div>
      <input className="vs-input" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={s.t('vip.server.walkin.emailPh')} aria-invalid={!emailOk} />
      <div className="vs-fl">{s.t('vip.server.walkin.minimum')}</div>
      <div className="vs-opts">
        <button type="button" className={`vs-opt ${mode === 'category' ? 'on' : ''}`} disabled={!cat?.minimum} onClick={() => setMinMode('category')}>{cat?.minimum ? s.tx('vip.server.walkin.minCategory', { amount: a.eur(cat.minimum) }) : s.t('vip.server.walkin.minCategoryNone')}</button>
        {seesMoney && <button type="button" className={`vs-opt ${minMode === 'none' ? 'on' : ''}`} onClick={() => setMinMode('none')}>{s.t('vip.server.walkin.noMinimum')}</button>}
        {seesMoney && <button type="button" className={`vs-opt ${minMode === 'other' ? 'on' : ''}`} onClick={() => setMinMode('other')}>{s.t('vip.server.walkin.other')}</button>}
      </div>
      {!seesMoney && <p className="mt-2 text-[12px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.walkin.minOnlyCategory')}</p>}
      {seesMoney && minMode === 'other' && <input className="vs-input mt-2" inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} placeholder="500" aria-label={s.t('vip.server.walkin.other')} />}
      <div className="vs-fl">{s.t('vip.server.walkin.recap')}</div>
      <div className="vs-card">
        <div className="vs-row" style={{ minHeight: 48 }}><div className="mid b">{s.t('vip.server.sum.table')}</div><b>{[s.tableLabel(tableId), cat?.name].filter(Boolean).join(' · ')}</b></div>
        <div className="vs-row" style={{ minHeight: 48 }}><div className="mid b">{s.t('vip.server.walkin.persons')}</div><b className="vs-n">{guests}</b></div>
      </div>
    </FlowShell>
  );
}

// ── Prendre une commande / Encaisser ──────────────────────────────────────────────────────────────────
interface Line { id: string; name: string; price: number; qty: number }

export function OrderFlow({ initialReservation, mode }: { initialReservation?: string; mode: 'order' | 'cash' }) {
  const s = useServer();
  const a = useTodoActions();
  const [resId, setResId] = useState<string | null>(initialReservation ?? null);
  const [step, setStep] = useState(initialReservation ? 2 : 1);
  const [cart, setCart] = useState<Line[]>([]);
  const [catKey, setCatKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [requestId] = useState(() => newRequestId());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const r = resId ? s.resById.get(resId) ?? null : null;
  const close = () => s.setFlow(null);
  const kicker = s.t(mode === 'cash' ? 'vip.server.cash.kicker' : 'vip.server.order.kicker');
  const categories = useMemo(() => [...new Set(s.menu.map((m) => m.category))], [s.menu]);
  const activeCat = catKey ?? categories[0] ?? null;
  // Pendant qu'on tape, toute la carte (toutes familles) : les familles s'effacent au profit des résultats.
  const searching = query.trim().length > 0;
  const shownMenu = useMemo(() => (searching ? searchMenu(s.menu, query) : s.menu.filter((m) => !activeCat || m.category === activeCat)), [searching, query, s.menu, activeCat]);
  const total = linesTotal(cart.map((l) => ({ quantity: l.qty, unit_price: l.price })));
  const count = cart.reduce((n, l) => n + l.qty, 0);
  const last = r ? s.ordersOf(r.id).filter((o) => o.status !== 'refused' && o.status !== 'cancelled').sort((x, y) => y.created_at.localeCompare(x.created_at))[0] : undefined;
  const setQty = (m: { id: string; name: string; price: number }, d: number) => setCart((c) => {
    const cur = c.find((l) => l.id === m.id);
    if (!cur) return d > 0 ? [...c, { id: m.id, name: m.name, price: m.price, qty: 1 }] : c;
    return c.map((l) => (l.id === m.id ? { ...l, qty: Math.max(0, Math.min(20, l.qty + d)) } : l)).filter((l) => l.qty > 0);
  });
  /** « Encore la même chose » : un appui AJOUTE la dernière commande de la table au panier (jamais ne le remplace). */
  const addAgain = () => {
    if (!last) return;
    setCart((c) => {
      let next = [...c];
      for (const it of last.items) {
        const m = s.menu.find((x) => x.id === it.menu_item_id);
        if (!m) continue;
        const cur = next.find((l) => l.id === m.id);
        next = cur ? next.map((l) => (l.id === m.id ? { ...l, qty: Math.min(20, l.qty + it.quantity) } : l)) : [...next, { id: m.id, name: m.name, price: m.price, qty: it.quantity }];
      }
      return next;
    });
  };
  const items = cart.map((l) => ({ menu_item_id: l.id, quantity: l.qty }));
  const table = s.tableLabel(r?.assigned_table_id);

  /** « Enregistrer » : après la relecture avec le client, un résumé à double validation (règle de Paul). */
  const save = () => {
    if (!r || busy) return;
    setErr(null);
    const eff = afterOrder(r, total);
    s.ask({
      title: s.tx('vip.server.confirm.take.title', { table }),
      summary: [
        { label: s.t('vip.server.sum.table'), value: `${table} · ${s.name(r)}` },
        { label: s.t('vip.server.sum.what'), value: cart.map((l) => `${l.qty}× ${l.name}`).join(', ') },
        { label: s.t('vip.server.sum.total'), value: a.eur(total), tone: 'strong' },
      ],
      changes: [s.t('vip.server.change.toDeliver'), ...(eff.hasMinimum ? [a.afterLine(eff)] : [])],
      confirmLabel: s.t('vip.server.act.saveOrder'),
      onConfirm: async () => {
        setBusy(true);
        try {
          const res = await s.act({ fn: 'vip_take_order', requestId, args: { p_reservation_id: r.id, p_items: items, p_note: null }, label: s.tx('vip.server.done.taken', { table }) });
          s.setFlow(null);
          if (res.status === 'done') s.done(s.tx('vip.server.done.taken', { table }), s.t('vip.server.done.takenSub'));
        } finally { setBusy(false); }
      },
    });
  };

  /** Servie tout de suite (« Déjà livrée », Encaisser) : entre au compte → double validation. */
  const serveNow = () => {
    if (!r) return;
    const eff = afterOrder(r, total);
    s.ask({
      title: s.tx(mode === 'cash' ? 'vip.server.confirm.cash.title' : 'vip.server.confirm.served.title', { table }),
      summary: [
        { label: s.t('vip.server.sum.table'), value: `${table} · ${s.name(r)}` },
        { label: s.t('vip.server.sum.what'), value: cart.map((l) => `${l.qty}× ${l.name}`).join(', ') },
        { label: s.t('vip.server.sum.total'), value: a.eur(total), tone: 'strong' },
      ],
      changes: [s.t('vip.server.change.intoAccount'), a.afterLine(eff)],
      confirmLabel: s.t(mode === 'cash' ? 'vip.server.act.cashConfirm' : 'vip.server.act.alreadyDelivered'),
      onConfirm: async () => {
        const res = await s.act({ fn: 'vip_serve_items', requestId, args: { p_reservation_id: r.id, p_items: items, p_note: null }, label: s.tx('vip.server.done.served', { table, total: a.eur(total) }) });
        s.setFlow(null);
        if (res.status === 'done') s.done(s.tx('vip.server.done.served', { table, total: a.eur(total) }));
      },
    });
  };

  if (step === 1) return (
    <FlowShell kicker={kicker} step={1} steps={3} title={s.t(mode === 'cash' ? 'vip.server.cash.forWho' : 'vip.server.order.forTable')} onClose={close}>
      <SeatedGrid onPick={(x) => { setResId(x.id); setStep(2); }} />
      {mode === 'cash' && <div className="vs-box mt-4"><div className="a"><Info className="h-4 w-4" />{s.t('vip.server.cash.noTableTitle')}</div><div className="b">{s.t('vip.server.cash.noTableBody')}</div></div>}
    </FlowShell>
  );

  if (step === 2 && r) return (
    <FlowShell kicker={kicker} step={2} steps={3} title={s.t('vip.server.order.what')} onBack={initialReservation ? undefined : () => setStep(1)} onClose={close}
      footer={<button type="button" className="vs-btn red" disabled={!count} onClick={() => setStep(3)}>{s.t(mode === 'cash' ? 'vip.server.cash.review' : 'vip.server.order.review')} <span className="sub vs-n">· {s.tx(count <= 1 ? 'vip.server.order.itemsOne' : 'vip.server.order.items', { n: count })} · {a.eur(total)}</span></button>}>
      <div className="flex items-center gap-2.5">
        <TableChip label={table} state="seated" />
        <b className="text-[15px]">{s.name(r)}</b><span className="vs-n text-[13px]" style={{ color: 'var(--vs-t3)' }}>{a.accountShort(r)}</span>
        {!initialReservation && <button type="button" className="ml-auto min-h-[44px] text-[13px]" style={{ color: 'var(--vs-t2)' }} onClick={() => setStep(1)}>{s.t('vip.server.change')}</button>}
      </div>
      <div className="vs-menu-search">
        <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--vs-t3)' }} />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={s.t('vip.server.order.searchPh')} aria-label={s.t('vip.server.order.searchPh')}
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label={s.t('vip.server.search.clear')}><X className="h-4 w-4" /></button>}
      </div>
      {mode === 'order' && last && last.items.length > 0 && !searching && (
        <button type="button" className="vs-again1" onClick={addAgain}>
          <RotateCcw className="h-4 w-4 shrink-0" style={{ color: 'var(--vs-gold)' }} />
          <span className="truncate"><b style={{ color: 'var(--vs-gold)' }}>{s.t('vip.server.order.again')}</b><span style={{ color: 'var(--vs-t2)' }}> · {a.itemsLine(last)}</span></span>
          <Plus className="ml-auto h-4 w-4 shrink-0" style={{ color: 'var(--vs-gold)' }} />
        </button>
      )}
      {categories.length > 1 && !searching && (
        <div className="vs-cats" role="tablist">{categories.map((c) => <button key={c} type="button" role="tab" aria-selected={c === activeCat} className={c === activeCat ? 'on' : ''} onClick={() => setCatKey(c)}>{s.t(`vip.server.menu.cat.${c}`) === `vip.server.menu.cat.${c}` ? c : s.t(`vip.server.menu.cat.${c}`)}</button>)}</div>
      )}
      {s.menu.length === 0 && <p className="mt-4 text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.order.noMenu')}</p>}
      {searching && shownMenu.length === 0 && <p className="mt-4 text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.order.searchNone')}</p>}
      {shownMenu.map((m) => {
        const q = cart.find((l) => l.id === m.id)?.qty ?? 0;
        return (
          <div key={m.id} className="vs-li">
            <div className="mid"><div className="a">{m.name}</div><div className="b">{a.eur(m.price)}{m.hiddenFromClients ? ` · ${s.t('vip.server.menu.hidden')}` : ''}</div></div>
            {q > 0 && <><button type="button" className="vs-step" onClick={() => setQty(m, -1)} aria-label={s.t('vip.server.less')}><Minus className="h-4 w-4" /></button><b className="vs-n w-6 text-center">{q}</b></>}
            <button type="button" className="vs-step w" onClick={() => setQty(m, 1)} aria-label={s.tx('vip.server.order.add', { name: m.name })}><Plus className="h-4 w-4" /></button>
          </div>
        );
      })}
    </FlowShell>
  );

  if (!r) return null;
  const eff = afterOrder(r, total);
  return (
    <FlowShell kicker={kicker} step={3} steps={3} title={s.t(mode === 'cash' ? 'vip.server.cash.check' : 'vip.server.order.withClient')} onBack={() => setStep(2)} onClose={close}
      footer={mode === 'cash' ? (
        <button type="button" className="vs-btn green" onClick={serveNow}><Check className="h-[18px] w-[18px]" />{s.tx('vip.server.act.cashTotal', { total: a.eur(total) })}</button>
      ) : (
        <>
          <button type="button" className="vs-btn red" disabled={busy} onClick={save}><Check className="h-[18px] w-[18px]" />{s.t('vip.server.act.saveOrder')} <span className="sub vs-n">{a.eur(total)}</span></button>
          <div className="vs-duo">
            <button type="button" className="vs-btn gh" onClick={() => setStep(2)}><Pencil className="h-4 w-4" />{s.t('vip.server.act.edit')}</button>
            <button type="button" className="vs-btn gh" onClick={serveNow}>{s.t('vip.server.act.alreadyDelivered')}</button>
          </div>
        </>
      )}>
      <div className="vs-gauge flex items-center gap-4">
        <TableChip big label={table} state="seated" className="!h-[72px] !w-[72px] !rounded-[18px] !text-[26px]" />
        <div className="min-w-0"><div className="text-[22px] font-semibold">{s.name(r)}</div>
          <div className="text-[13px]" style={{ color: 'var(--vs-t2)' }}>{a.accountLine(r)}</div></div>
      </div>
      <p className="py-3 text-center text-[13px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.order.showClient')}</p>
      {cart.map((l) => (
        <div key={l.id} className="vs-line">
          <span className="vs-qty vs-n"><small>×</small>{l.qty}</span>
          <div className="min-w-0 flex-1"><div className="truncate text-[17px] font-semibold">{l.name}</div><div className="text-[12.5px]" style={{ color: 'var(--vs-t3)' }}>{s.tx('vip.server.review.unit', { price: a.eur(l.price) })}</div></div>
          <span className="vs-n font-semibold" style={{ color: 'var(--vs-t2)' }}>{a.eur(l.price * l.qty)}</span>
        </div>
      ))}
      <div className="flex items-baseline justify-between pt-4"><span className="text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.sum.total')}</span><span className="vs-n text-[28px] font-semibold">{a.eur(total)}</span></div>
      {eff.hasMinimum && <div className="vs-info n"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{a.afterLine(eff)}</div>}
      {err && <p className="mt-3 text-[13px]" style={{ color: '#FCA5A5' }}>{err}</p>}
    </FlowShell>
  );
}

// ── Déplacer / installer sur une autre table ──────────────────────────────────────────────────────────
export function MoveFlow({ reservationId, toTableId, install }: { reservationId?: string; toTableId?: string; install: boolean }) {
  const s = useServer();
  const a = useTodoActions();
  const [resId, setResId] = useState<string | null>(reservationId ?? null);
  const [tableId, setTableId] = useState<string | null>(toTableId ?? null);
  const [step, setStep] = useState(resId ? (toTableId ? 3 : 2) : 1);
  const [adj, setAdj] = useState<Adjustment['kind'] | null>(null);
  const [amount, setAmount] = useState<string>('');
  const r = resId ? s.resById.get(resId) ?? null : null;
  const close = () => s.setFlow(null);
  const kicker = s.t(install ? 'vip.server.install.kicker' : 'vip.server.move.kicker');
  const table = tableId ? s.tableById.get(tableId) ?? null : null;
  const fit = useMemo(() => {
    if (!r) return [];
    const n = Math.max(1, r.guest_count ?? 1);
    return s.plan.tables.filter((tb) => s.tableStateOf(tb) === 'free' && (seatsOf(tb) === 0 || seatsOf(tb) >= n)).map((tb) => tb.id);
  }, [r, s]);
  const before = isBeforeOpening(s.event?.startAt, Date.now());
  const stage = r ? reservationStage(r) : null;
  // Avant l'ouverture, un client attendu (pas encore là) est PLACÉ (table promise) ; sinon il est installé.
  const placeOnly = install && before && stage !== 'arrived';

  if (step === 1) return (
    <FlowShell kicker={kicker} step={1} steps={3} title={s.t('vip.server.move.who')} onClose={close}>
      <SeatedGrid onPick={(x) => { setResId(x.id); setStep(tableId ? 3 : 2); }} />
    </FlowShell>
  );
  if (!r) return null;
  const fromCat = s.catOfRes(r);
  const toCat = table ? s.categoryById.get(table.zoneId ?? '') ?? null : null;
  const choice = table ? a.needsChoice(r, table) : false;
  const diff = table ? a.difference(r, table) : 0;
  const adjustment: Adjustment | null = choice && adj ? { kind: adj, amount: adj === 'pay_on_site' ? Math.max(0, Number(amount.replace(',', '.')) || Math.max(0, diff)) : null } : null;

  if (step === 2) return (
    <FlowShell kicker={kicker} step={2} steps={3} title={s.t('vip.server.move.toWhich')} onBack={reservationId ? undefined : () => setStep(1)} onClose={close}
      footer={<button type="button" className="vs-btn red" disabled={!table} onClick={() => { setAdj(null); setAmount(diff > 0 ? String(diff) : ''); setStep(3); }}>{table ? s.tx('vip.server.move.toTable', { table: s.tableLabel(table.id) }) : s.t('vip.server.continue')} <ArrowRight className="h-4 w-4" /></button>}>
      <div className="mb-3 flex items-center gap-2.5">
        <TableChip label={s.tableLabel(r.assigned_table_id)} state={r.assigned_table_id ? (stage === 'seated' ? 'seated' : stage === 'arrived' ? 'arrived' : 'reserved') : 'none'} />
        <b className="text-[15px]">{s.name(r)}</b><span className="text-[13px]" style={{ color: 'var(--vs-t3)' }}>{s.tx('vip.server.pers', { n: r.guest_count ?? 1 })}</span>
      </div>
      <PickPlan highlight={fit} selected={tableId} onPick={(tb) => { const st = s.tableStateOf(tb); if (st === 'free' || st === 'blocked') setTableId(tb.id); }} />
    </FlowShell>
  );

  const doIt = () => {
    if (!table) return;
    if (placeOnly) a.place(r, table, adjustment);
    else if (install || stage !== 'seated') a.install(r, table, adjustment);
    else a.move(r, table, adjustment);
  };
  return (
    <FlowShell kicker={kicker} step={3} steps={3} title={s.t('vip.server.move.go')} onBack={() => setStep(2)} onClose={close}
      footer={<button type="button" className="vs-btn red" disabled={!table || (choice && !adj)} onClick={doIt}>
        <ArrowLeftRight className="h-[18px] w-[18px]" />{s.tx(guestKey(placeOnly ? 'vip.server.act.placeAt' : install || stage !== 'seated' ? 'vip.server.act.installAt' : 'vip.server.act.moveTo', r.guest_count), { table: s.tableLabel(tableId) })}
      </button>}>
      <p className="text-center text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.name(r)} · {s.tx('vip.server.pers', { n: r.guest_count ?? 1 })}</p>
      <div className="vs-arrow">
        {r.assigned_table_id && <><TableChip big label={s.tableLabel(r.assigned_table_id)} state={stage === 'seated' ? 'seated' : stage === 'arrived' ? 'arrived' : 'reserved'} /><ArrowRight className="h-6 w-6" style={{ color: 'var(--vs-t3)' }} /></>}
        <TableChip big label={s.tableLabel(tableId)} state="reserved" />
      </div>
      <div className="vs-card">
        {(stage === 'seated' ? ['vip.server.change.ordersFollow', 'vip.server.change.deliverFollow', 'vip.server.change.freed'] : ['vip.server.change.codeCreated']).map((k) => (
          <div key={k} className="vs-row" style={{ minHeight: 46 }}><Check className="h-4 w-4" style={{ color: 'var(--vs-t3)' }} /><div className="mid text-[13.5px]">{s.tx(k, { table: k.endsWith('freed') ? s.tableLabel(r.assigned_table_id) : s.tableLabel(tableId) })}</div></div>
        ))}
      </div>
      {choice && (
        <>
          <div className="vs-fl">{diff > 0
            ? s.tx('vip.server.move.pricier', { cat: toCat?.name ?? '', to: a.eur(toCat?.minimum), from: a.eur(fromCat?.minimum ?? r.minimum_spend) })
            : s.tx('vip.server.move.otherCat', { cat: toCat?.name ?? '' })}</div>
          <div className="vs-opts">
            <button type="button" className={`vs-opt ${adj === 'upgrade_free' ? 'on' : ''}`} aria-pressed={adj === 'upgrade_free'} onClick={() => setAdj('upgrade_free')}>{s.t(diff > 0 ? 'vip.server.move.free' : 'vip.server.move.noExtra')}</button>
            <button type="button" className={`vs-opt ${adj === 'pay_on_site' ? 'on' : ''}`} aria-pressed={adj === 'pay_on_site'} onClick={() => setAdj('pay_on_site')}>{s.t('vip.server.move.payOnSite')}</button>
          </div>
          {adj === 'pay_on_site' && <input className="vs-input mt-2" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={s.t('vip.server.move.amountPh')} aria-label={s.t('vip.server.move.amountPh')} />}
        </>
      )}
    </FlowShell>
  );
}

export function Flows() {
  const s = useServer();
  const f = s.flow;
  if (!f || !s.tonight) return null;
  if (f.kind === 'walkin') return <WalkinFlow initialTable={f.tableId} />;
  if (f.kind === 'order') return <OrderFlow initialReservation={f.reservationId} mode="order" />;
  if (f.kind === 'cash') return <OrderFlow initialReservation={f.reservationId} mode="cash" />;
  if (f.kind === 'move') return <MoveFlow reservationId={f.reservationId} toTableId={f.toTableId} install={false} />;
  return <MoveFlow reservationId={f.reservationId} install />;
}
