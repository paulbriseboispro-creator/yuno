/**
 * Feuilles courtes : l'addition (« Réglé, libérer »), prévoir un moment, le menu « + » (sur place), les couleurs du plan,
 * et derrière l'avatar : la soirée, l'équipe, mes tables, sons et vibrations, fin de service.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight, Check, ChevronRight, Info, LogOut, Receipt, ScanLine, Search, Users, Wine,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { StaffNightPanel } from '@/components/staff/StaffNightPanel';
import { newRequestId, vipRpc, VipRpcError } from '../lib/rpc';
import { reservationStage } from '../lib/states';
import { addition } from './money';
import { scheduleMoment } from './moments';
import { useServer } from './ServerContext';
import { useTodoActions } from './hooks';
import { CloseButton, Sheet, TableChip } from './ui';

// ── Addition ──────────────────────────────────────────────────────────────────────────────────────────
export function AdditionSheet() {
  const s = useServer();
  const a = useTodoActions();
  const id = s.sheet?.kind === 'addition' ? s.sheet.reservationId : null;
  const r = id ? s.resById.get(id) : undefined;
  if (!id) return null;
  if (!r) return null;
  const add = addition(r);
  const table = s.tableLabel(r.assigned_table_id);
  const cat = s.catOfRes(r);
  const seated = reservationStage(r) === 'seated';
  return (
    <Sheet open onClose={() => s.setSheet(null)} label={s.t('vip.server.bill.title')}
      footer={seated ? (
        <button type="button" className="vs-btn w" onClick={() => a.finish(r)}><Check className="h-[18px] w-[18px]" />{s.tx('vip.server.act.finish', { table })}</button>
      ) : undefined}>
      <div className="vs-th">
        <TableChip big label={table} state={seated ? 'seated' : 'done'} />
        <div className="t"><h3>{s.tx('vip.server.bill.head', { name: s.name(r) })}</h3><p>{s.t('vip.server.bill.sub')}</p></div>
        <CloseButton onClick={() => s.setSheet(null)} label={s.t('vip.server.close')} />
      </div>
      <div className="vs-sb">
        <div className="vs-card">
          {add.consumed !== null && <div className="vs-row" style={{ minHeight: 50 }}><div className="mid"><div className="a" style={{ fontWeight: 500 }}>{s.t('vip.server.bill.consumed')}</div></div><span className="vs-n font-semibold">{a.eur(add.consumed)}</span></div>}
          {add.formula !== null ? (
            <div className="vs-row" style={{ minHeight: 50 }}><div className="mid"><div className="a" style={{ fontWeight: 500 }}>{s.t('vip.server.bill.formula')}</div><div className="b">{[cat?.name, s.tx('vip.server.bill.credit', { amount: a.eur(add.formula) })].filter(Boolean).join(' · ')}</div></div><span className="vs-n font-semibold">{a.eur(add.formula)}</span></div>
          ) : (
            <div className="vs-row" style={{ minHeight: 50 }}><div className="mid"><div className="a" style={{ fontWeight: 500 }}>{cat?.name ?? s.t('vip.server.bill.formula')}</div><div className="b">{a.accountLine(r)}</div></div></div>
          )}
          {add.deposit !== null && add.deposit > 0 && <div className="vs-row" style={{ minHeight: 50 }}><div className="mid"><div className="a" style={{ fontWeight: 500 }}>{s.t('vip.server.bill.deposit')}</div></div><span className="vs-n font-semibold">− {a.eur(add.deposit)}</span></div>}
          <div className="vs-row" style={{ minHeight: 60 }}>
            <div className="mid"><div className="a">{s.t(add.due !== null ? 'vip.server.bill.due' : 'vip.server.bill.gross')}</div></div>
            <span className="vs-n text-[26px] font-semibold">{a.eur(add.due ?? add.gross)}</span>
          </div>
        </div>
        {add.due === null && <div className="vs-info n"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{s.t('vip.server.bill.depositHidden')}</div>}
        {add.belowMinimum && (add.hidden
          ? <div className="vs-info"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{s.t('vip.server.bill.belowHidden')}</div>
          : <div className="vs-info"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{s.tx('vip.server.bill.below', { consumed: a.eur(add.consumed), min: a.eur(add.minimum) })}</div>)}
      </div>
    </Sheet>
  );
}

// ── Moment ────────────────────────────────────────────────────────────────────────────────────────────
const MOMENT_KINDS = ['cake', 'sparklers', 'show', 'dj'] as const;

export function MomentSheet() {
  const s = useServer();
  const a = useTodoActions();
  const id = s.sheet?.kind === 'moment' ? s.sheet.reservationId : null;
  const r = id ? s.resById.get(id) : undefined;
  const [kinds, setKinds] = useState<string[]>(['cake']);
  const [when, setWhen] = useState<number>(0);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Un identifiant NEUF à chaque ouverture de la feuille (la feuille reste montée) : stable tant qu'elle est ouverte,
  // donc un rejeu du même geste ne crée pas de second moment, mais le moment suivant de la soirée s'écrit bien.
  const [reqId, setReqId] = useState(() => newRequestId());
  const openSheet = s.sheet?.kind === 'moment' ? s.sheet : null;
  useEffect(() => {
    if (!openSheet) return;
    setReqId(newRequestId());
    setKinds(['cake']); setWhen(0); setLabel(''); setErr(null);
  }, [openSheet]);
  const slots = useMemo(() => {
    const now = Date.now();
    const next = new Date(now); next.setMinutes(next.getMinutes() < 30 ? 30 : 60, 0, 0);
    const out = [{ label: s.t('vip.server.moment.now'), at: now }, { label: s.t('vip.server.moment.in15'), at: now + 15 * 60_000 }];
    for (let i = 0; i < 3; i++) { const at = next.getTime() + i * 30 * 60_000; out.push({ label: a.clock(new Date(at).toISOString()), at }); }
    return out;
  }, [s, a]);
  if (!id || !r) return null;
  const at = slots[when]?.at ?? Date.now();
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await scheduleMoment(s, { id: reqId, reservationId: r.id, kind: kinds[0] ?? 'custom', label: [kinds.map((k) => s.t(`vip.server.moment.kind.${k}`)).join(' + '), label.trim()].filter(Boolean).join(' · ') || null, scheduledAt: new Date(at).toISOString() });
      s.done(s.tx('vip.server.done.moment', { time: slots[when].label }));
      s.setSheet({ kind: 'table', reservationId: r.id });
    } catch (e) {
      setErr(s.t(e instanceof VipRpcError ? e.i18nKey : 'vip.err.generic'));
    } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={() => s.setSheet({ kind: 'table', reservationId: r.id })} label={s.t('vip.server.moment.title')}
      footer={<button type="button" className="vs-btn red" disabled={busy || kinds.length === 0} onClick={save}>{s.tx('vip.server.moment.cta', { time: slots[when]?.label ?? '' })}</button>}>
      <div className="vs-th">
        <TableChip big label={s.tableLabel(r.assigned_table_id)} state="seated" />
        <div className="t"><h3>{s.tx('vip.server.moment.head', { name: s.name(r) })}</h3><p>{s.t('vip.server.moment.sub')}</p></div>
        <CloseButton onClick={() => s.setSheet({ kind: 'table', reservationId: r.id })} label={s.t('vip.server.close')} />
      </div>
      <div className="vs-sb">
        <div className="vs-fl">{s.t('vip.server.moment.what')}</div>
        <div className="vs-opts">
          {MOMENT_KINDS.map((k) => (
            <button key={k} type="button" className={`vs-opt ${kinds.includes(k) ? 'on' : ''}`} aria-pressed={kinds.includes(k)}
              onClick={() => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]))}>{s.t(`vip.server.moment.kind.${k}`)}</button>
          ))}
        </div>
        <div className="vs-fl">{s.t('vip.server.moment.when')}</div>
        <div className="vs-opts">
          {slots.map((sl, i) => <button key={i} type="button" className={`vs-opt ${when === i ? 'on' : ''}`} aria-pressed={when === i} onClick={() => setWhen(i)}>{sl.label}</button>)}
        </div>
        <div className="vs-fl">{s.t('vip.server.moment.for')}</div>
        <input className="vs-input" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder={s.tx('vip.server.moment.forPh', { name: s.name(r) })} />
        {err && <p className="mt-3 text-[13px]" style={{ color: '#FCA5A5' }}>{err}</p>}
      </div>
    </Sheet>
  );
}

// ── « + » ─────────────────────────────────────────────────────────────────────────────────────────────
export function PlusSheet() {
  const s = useServer();
  if (s.sheet?.kind !== 'plus') return null;
  const go = (f: Parameters<typeof s.setFlow>[0]) => { s.setSheet(null); s.setFlow(f); };
  const tiles = [
    { k: 'walkin', icon: <Users className="h-5 w-5" />, bg: 'rgba(239,68,68,.14)', fg: '#FCA5A5', run: () => go({ kind: 'walkin' }) },
    { k: 'order', icon: <Wine className="h-5 w-5" />, bg: 'rgba(231,193,90,.14)', fg: 'var(--vs-gold)', run: () => go({ kind: 'order' }) },
    { k: 'move', icon: <ArrowLeftRight className="h-5 w-5" />, bg: 'rgba(96,165,250,.14)', fg: '#93C5FD', run: () => go({ kind: 'move' }) },
    { k: 'cash', icon: <Receipt className="h-5 w-5" />, bg: 'rgba(34,197,94,.14)', fg: '#86EFAC', run: () => go({ kind: 'cash' }) },
  ];
  return (
    <Sheet open variant="abv" onClose={() => s.setSheet(null)} label={s.t('vip.server.plus.title')}>
      <div className="vs-sb">
        <h3 className="text-[19px] font-semibold">{s.t('vip.server.plus.title')}</h3>
        <p className="mb-3 text-[13px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.plus.sub')}</p>
        <div className="grid grid-cols-2 gap-2.5">
          {tiles.map((x) => (
            <button key={x.k} type="button" onClick={x.run} className="flex min-h-[124px] flex-col items-start justify-end gap-1 rounded-[18px] p-3.5 text-left" style={{ background: 'var(--vs-card)', border: '1px solid var(--vs-bd2)' }}>
              <span className="vs-ico mb-auto" style={{ background: x.bg, color: x.fg }}>{x.icon}</span>
              <span className="text-[15px] font-semibold leading-tight">{s.t(`vip.server.plus.${x.k}`)}</span>
              <span className="text-[12px] leading-snug" style={{ color: 'var(--vs-t2)' }}>{s.t(`vip.server.plus.${x.k}Sub`)}</span>
            </button>
          ))}
        </div>
        <div className="vs-card mt-2.5">
          <button type="button" className="vs-row" onClick={() => { s.setSheet(null); s.setOverlay('scan'); }}>
            <ScanLine className="h-5 w-5" style={{ color: 'var(--vs-t2)' }} />
            <div className="mid"><div className="a">{s.t('vip.server.plus.scan')}</div><div className="b">{s.t('vip.server.plus.scanSub')}</div></div>
            <ChevronRight className="h-4 w-4" style={{ color: 'var(--vs-t3)' }} />
          </button>
          <button type="button" className="vs-row" onClick={() => { s.setSheet(null); s.setOverlay('search'); }}>
            <Search className="h-5 w-5" style={{ color: 'var(--vs-t2)' }} />
            <div className="mid"><div className="a">{s.t('vip.server.plus.search')}</div><div className="b">{s.t('vip.server.plus.searchSub')}</div></div>
            <ChevronRight className="h-4 w-4" style={{ color: 'var(--vs-t3)' }} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}

// ── Couleurs du plan ──────────────────────────────────────────────────────────────────────────────────
export function LegendSheet() {
  const s = useServer();
  if (s.sheet?.kind !== 'legend') return null;
  const rows: { st: 'free' | 'reserved' | 'arrived' | 'seated' | 'blocked'; n: string }[] = [
    { st: 'free', n: '1' }, { st: 'reserved', n: '5' }, { st: 'arrived', n: '9' }, { st: 'seated', n: '20' }, { st: 'blocked', n: '8' },
  ];
  return (
    <Sheet open onClose={() => s.setSheet(null)} label={s.t('vip.server.legend.title')}>
      <div className="vs-th">
        <div className="t"><h3>{s.t('vip.server.legend.title')}</h3><p>{s.t('vip.server.legend.sub')}</p></div>
        <CloseButton onClick={() => s.setSheet(null)} label={s.t('vip.server.close')} />
      </div>
      <div className="vs-sb pb-8">
        {rows.map((x) => (
          <div key={x.st} className="vs-li" style={{ borderBottom: 0 }}>
            <TableChip label={x.n} state={x.st} />
            <div className="mid"><div className="a">{s.t(`vip.state.${x.st}`)}</div><div className="b">{s.t(`vip.server.legend.${x.st}`)}</div></div>
          </div>
        ))}
        <div className="vs-li" style={{ borderBottom: 0 }}>
          <span className="vs-chip" style={{ background: 'var(--vs-red)', color: '#fff', minWidth: 30, borderRadius: 15 }}>1</span>
          <div className="mid"><div className="a">{s.t('vip.state.alert')}</div><div className="b">{s.t('vip.server.legend.alert')}</div></div>
        </div>
      </div>
    </Sheet>
  );
}

// ── Avatar : soirée, équipe, mes tables, sons, fin de service ─────────────────────────────────────────
export function AvatarSheet() {
  const s = useServer();
  const a = useTodoActions();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  if (s.sheet?.kind !== 'avatar') return null;
  const mine = s.mySections;
  const toggleSection = async (zoneId: string) => {
    if (!s.event || !s.night.identity) return;
    const cur = new Set(mine ?? []);
    if (cur.has(zoneId)) cur.delete(zoneId); else cur.add(zoneId);
    setSaving(true);
    try {
      await vipRpc('vip_set_host_sections', { p_event_id: s.event.id, p_user_id: s.night.identity.userId, p_zone_ids: [...cur] });
      await s.night.refresh();
    } catch (e) {
      s.info(s.t(e instanceof VipRpcError ? e.i18nKey : 'vip.err.generic'));
    } finally { setSaving(false); }
  };
  const t0 = s.tonight;
  return (
    <Sheet open onClose={() => s.setSheet(null)} label={s.t('vip.server.avatar.title')}>
      <div className="vs-th">
        <div className="t"><h3>{s.night.identity?.name ?? ''}</h3><p>{s.t('vip.server.role')}</p></div>
        <CloseButton onClick={() => s.setSheet(null)} label={s.t('vip.server.close')} />
      </div>
      <div className="vs-sb pb-6">
        <div className="vs-fl" style={{ marginTop: 0 }}>{s.t('vip.server.avatar.night')}</div>
        <div className="vs-card">
          {s.events.map((e) => (
            <button key={e.id} type="button" className="vs-row" onClick={() => { s.night.selectEvent(e.id); s.setSheet(null); }}>
              <div className="mid"><div className="a">{e.title}</div><div className="b">{[e.hostName, new Intl.DateTimeFormat(a.locale, { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(e.startAt))].filter(Boolean).join(' · ')}</div></div>
              {e.id === s.event?.id && <Check className="h-4 w-4" style={{ color: 'var(--vs-green)' }} />}
            </button>
          ))}
        </div>

        {t0 && (
          <div className="vs-stats three mt-3">
            <div><div className="v vs-n">{t0.figures.tables_taken}<small>/{t0.figures.tables_total}</small></div><div className="l">{s.t('vip.server.avatar.reserved')}</div></div>
            <div><div className="v vs-n">{t0.figures.seated}</div><div className="l">{s.t('vip.server.stat.seated')}</div></div>
            <div><div className="v vs-n">{t0.figures.entered}</div><div className="l">{s.t('vip.server.avatar.entered')}</div></div>
          </div>
        )}

        <div className="mt-3"><StaffNightPanel role="vip_host" /></div>

        <div className="vs-fl">{s.t('vip.server.avatar.myTables')}</div>
        <p className="mb-2 text-[12.5px]" style={{ color: 'var(--vs-t3)' }}>{s.t('vip.server.avatar.myTablesHint')}</p>
        <div className="vs-opts">
          {s.categories.map((c) => (
            <button key={c.zoneId} type="button" disabled={saving} className={`vs-opt ${mine?.has(c.zoneId) ? 'on' : ''}`} aria-pressed={!!mine?.has(c.zoneId)} onClick={() => void toggleSection(c.zoneId)}>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: c.color }} />{c.name}
            </button>
          ))}
        </div>

        <div className="vs-fl">{s.t('vip.server.avatar.settings')}</div>
        <div className="vs-card">
          <label className="vs-row"><div className="mid"><div className="a">{s.t('vip.server.avatar.sound')}</div><div className="b">{s.t('vip.server.avatar.soundSub')}</div></div><Switch checked={s.sound} onCheckedChange={s.setSound} /></label>
          <label className="vs-row"><div className="mid"><div className="a">{s.t('vip.server.avatar.vibrate')}</div><div className="b">{s.t('vip.server.avatar.vibrateSub')}</div></div><Switch checked={s.vibrate} onCheckedChange={s.setVibrate} /></label>
        </div>

        <button type="button" className="vs-btn gh mt-4" onClick={() => navigate('/staff/me')}><LogOut className="h-4 w-4" />{s.t('vip.server.avatar.endShift')}</button>
      </div>
    </Sheet>
  );
}
