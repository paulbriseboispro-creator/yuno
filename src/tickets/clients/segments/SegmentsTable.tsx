/**
 * Vue « Mes segments » : pastilles Tous / Automatiques / À vous, tableau trié
 * (nom, clients, cliquent, ventes), une ligne par segment avec sa variation,
 * ses joignables, sa réponse aux messages, ses ventes et sa courbe.
 */
import { Link } from 'react-router-dom';
import { Hv } from '@/crm/ui/Hv';
import { Icon } from '@/crm/ui/Icon';
import { EASE } from '@/crm/ui/motion';
import { useTixT } from '@/tickets/analytics/i18n';
import type { SegPeriod } from '@/tickets/clients/data/segments';
import { useTixClientRoutes } from '@/tickets/clients/routes';
import { linePath, rate, ratePct } from './segFormat';
import { deltaText } from './vm';
import type { SegVM } from './vm';

export type SegSort = 'name' | 'n' | 'click' | 'sales';
export type SegGroup = 'all' | 'auto' | 'mine';

const COLS = 'minmax(260px,2.2fr) 150px 120px 130px 150px 104px 20px';

export function SegmentsTable({
  segs, period, sort, dir, onSort, group, setGroup, loading, onOpen, onNew,
}: {
  segs: SegVM[];
  period: SegPeriod;
  sort: SegSort;
  dir: number;
  onSort: (k: SegSort) => void;
  group: SegGroup;
  setGroup: (g: SegGroup) => void;
  loading: boolean;
  onOpen: (key: string) => void;
  /** Absent pour un lecteur : pas de bouton « Créer ». */
  onNew?: () => void;
}) {
  const TIX_ROUTES = useTixClientRoutes();
  const T = useTixT();
  const { t, tp, n, eur, pct } = T;
  const autoS = segs.filter((s) => s.kind === 'auto');
  const mineS = segs.filter((s) => s.kind === 'custom');
  const valOf = (s: SegVM): number | string => (sort === 'name' ? s.label.toLowerCase()
    : sort === 'click' ? (s.msg.received ? rate(s.msg.clicked, s.msg.received) : -1)
      : sort === 'sales' ? (s.msg.received ? s.msg.revenue : -1) : s.n);
  const srt = (a: SegVM[]) => a.slice().sort((x, y) => {
    const vx = valOf(x); const vy = valOf(y);
    if (sort === 'name') return (vx < vy ? -1 : vx > vy ? 1 : 0) * dir;
    return ((vy as number) - (vx as number)) * dir;
  });
  const hd = (k: SegSort, label: string) => {
    const on = sort === k;
    const ar = on ? (k === 'name' ? (dir === 1 ? '↑' : '↓') : (dir === 1 ? '↓' : '↑')) : '';
    return (
      <Hv as="button" type="button" onClick={() => onSort(k)} style={{ textAlign: 'left', border: 0, background: 'none', padding: 0, font: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit', color: on ? 'var(--ya-ink)' : 'var(--ya-sand-500)', cursor: 'pointer' }} hover={{ color: 'var(--ya-ink)' }}>
        {label} {ar}
      </Hv>
    );
  };
  const grps: { k: SegGroup; l: string; c: number }[] = [
    { k: 'all', l: t('ya.seg.grp.all'), c: segs.length },
    { k: 'auto', l: t('ya.seg.grp.auto'), c: autoS.length },
    { k: 'mine', l: t('ya.seg.grp.mine'), c: mineS.length },
  ];
  const on = t(`ya.seg.on.${period}`);
  let ri = 0;
  const row = (s: SegVM) => {
    const i = ri++;
    const has = s.msg.received > 0;
    const pts = s.spark.map((x) => x.n);
    const sp = pts.length >= 2 ? linePath(pts, 28) : 'M0 14 L100 14';
    const d = deltaText(s, t, n, period);
    const jp = s.n ? Math.round((s.reachable / s.n) * 100) : 0;
    return (
      <Hv
        key={s.key}
        role="row"
        tabIndex={0}
        onClick={() => onOpen(s.key)}
        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); onOpen(s.key); } }}
        style={{ display: 'grid', gridTemplateColumns: COLS, alignItems: 'center', gap: 16, padding: '0 var(--ya-pad-card)', height: 72, borderBottom: '1px solid var(--ya-sand-100)', cursor: 'pointer', animation: `ya-rise 480ms ${EASE} both`, animationDelay: `${Math.min(i, 10) * 40}ms`, transition: 'background 140ms', outline: 0 }}
        hover={{ background: 'var(--ya-paper)' }}
      >
        <span style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 14 }}>
          <i style={{ flex: 'none', width: 12, height: 12, borderRadius: 'var(--ya-r-chip)', background: s.color }} />
          <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 'var(--ya-fs-sub)', fontWeight: 600, lineHeight: '20px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.label}</span>
            <span style={{ fontSize: 'var(--ya-fs-small)', lineHeight: '17px', color: 'var(--ya-sand-500)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.rule}</span>
          </span>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ fontSize: 'var(--ya-fs-card)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{n(s.n)}</span>
          <span style={{ fontSize: 'var(--ya-fs-cap)', fontWeight: 600, color: d.fg, fontVariantNumeric: 'tabular-nums' }}>{d.txt}</span>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <span style={{ fontSize: 'var(--ya-fs-sub)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{s.n ? pct(jp) : '—'}</span>
          <span style={{ display: 'block', width: 64, height: 4, borderRadius: 99, background: 'var(--ya-sand-100)', overflow: 'hidden' }}><i style={{ display: 'block', width: `${jp}%`, height: '100%', background: 'var(--ya-ink)', borderRadius: 99 }} /></span>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ fontSize: 'var(--ya-fs-sub)', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: has ? 'var(--ya-ink)' : 'var(--ya-sand-400)' }}>{has ? ratePct(pct, s.msg.clicked, s.msg.received) : '—'}</span>
          <span style={{ fontSize: 'var(--ya-fs-cap)', color: 'var(--ya-sand-500)' }}>{has ? t('ya.seg.row.recv', { n: n(s.msg.received) }) : t('ya.seg.row.noSend')}</span>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ fontSize: 'var(--ya-fs-sub)', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: has ? 'var(--ya-ink)' : 'var(--ya-sand-400)' }}>{has ? eur(s.msg.revenue) : '—'}</span>
          <span style={{ fontSize: 'var(--ya-fs-cap)', color: 'var(--ya-sand-500)' }}>{has ? tp('ya.seg.row.buyers', s.msg.buyers, { n: n(s.msg.buyers) }) : t(`ya.seg.onCap.${period}`)}</span>
        </span>
        <span>
          <svg viewBox="0 0 100 28" width="96" height="28" preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
            <path d={sp} fill="none" stroke={pts.length >= 2 ? 'var(--ya-red-500)' : 'var(--ya-sand-300)'} strokeWidth={1.8} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={pts.length >= 2 ? undefined : '3 4'} />
          </svg>
        </span>
        <Icon name="chevronRight" size={16} stroke={2.4} color="var(--ya-sand-300)" />
      </Hv>
    );
  };
  const head = (title: string, sub: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '16px var(--ya-pad-card) 8px', background: 'var(--ya-sand-50)', borderBottom: '1px solid var(--ya-sand-100)' }}>
      <span style={{ fontFamily: 'var(--ya-font-mono)', fontSize: 'var(--ya-fs-label)', letterSpacing: '.07em', textTransform: 'uppercase', color: 'var(--ya-sand-600)', fontWeight: 600 }}>{title}</span>
      <span style={{ fontSize: 'var(--ya-fs-small)', color: 'var(--ya-sand-500)' }}>{sub}</span>
    </div>
  );
  const noRows = !loading && group === 'mine' && mineS.length === 0;

  return (
    <section style={{ position: 'relative', display: 'flex', flexDirection: 'column', borderRadius: 'var(--ya-r-card)', background: 'var(--ya-card-bg)', border: '1px solid var(--ya-border)', boxShadow: 'var(--ya-card-shadow)', animation: `ya-rise 520ms ${EASE} both` }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '14px 20px', padding: 'var(--ya-pad-card) var(--ya-pad-card) 16px' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--ya-font-display)', fontWeight: 600, fontSize: 'var(--ya-fs-card)', letterSpacing: '-.01em' }}>{t('ya.seg.list.title')}</h2>
          <div style={{ fontSize: 'var(--ya-fs-small)', color: 'var(--ya-sand-500)', marginTop: 2 }}>{t('ya.seg.list.sub')}</div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {grps.map((g) => {
            const act = group === g.k;
            return (
              <Hv key={g.k} as="button" type="button" onClick={() => setGroup(g.k)} aria-pressed={act} style={{ height: 38, padding: '0 14px', borderRadius: 'var(--ya-r-tile)', border: `1px solid ${act ? 'var(--ya-fill)' : 'var(--ya-sand-200)'}`, background: act ? 'var(--ya-fill)' : 'var(--ya-card)', color: act ? 'var(--ya-on-fill)' : 'var(--ya-ink)', fontSize: 'var(--ya-fs-body)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', transition: 'background 160ms,color 160ms,border-color 160ms' }} hover={{ borderColor: 'var(--ya-sand-400)' }}>
                {g.l}<span style={{ fontSize: 'var(--ya-fs-small)', fontWeight: 500, color: act ? 'var(--ya-on-fill)' : 'var(--ya-sand-500)', opacity: act ? .7 : 1, fontVariantNumeric: 'tabular-nums' }}>{n(g.c)}</span>
              </Hv>
            );
          })}
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <div style={{ minWidth: 980 }}>
          <div style={{ display: 'grid', gridTemplateColumns: COLS, alignItems: 'center', gap: 16, padding: '0 var(--ya-pad-card)', height: 44, borderTop: '1px solid var(--ya-sand-100)', borderBottom: '1px solid var(--ya-sand-100)', fontFamily: 'var(--ya-font-mono)', fontSize: 'var(--ya-fs-label)', letterSpacing: '.07em', textTransform: 'uppercase', color: 'var(--ya-sand-500)', fontWeight: 600 }}>
            {hd('name', t('ya.seg.col.segment'))}
            {hd('n', t('ya.seg.col.clients'))}
            <span>{t('ya.seg.col.reach')}</span>
            {hd('click', t('ya.seg.col.click'))}
            {hd('sales', t('ya.seg.col.sales'))}
            <span>{t('ya.seg.col.trend')}</span>
            <span />
          </div>
          {loading ? (
            <div aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: COLS, alignItems: 'center', gap: 16, padding: '0 var(--ya-pad-card)', height: 72, borderBottom: '1px solid var(--ya-sand-100)' }}>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <i className="ya-skel" style={{ display: 'block', width: 130 + ((i * 37) % 70), height: 13, borderRadius: 'var(--ya-r-chip)' }} />
                    <i style={{ display: 'block', width: 170 + ((i * 53) % 60), height: 10, borderRadius: 'var(--ya-r-chip)', background: 'var(--ya-sand-100)' }} />
                  </span>
                  {[70, 60, 50, 80, 90].map((w, k) => <i key={k} style={{ display: 'block', width: w, height: k === 4 ? 20 : 14, borderRadius: 'var(--ya-r-chip)', background: 'var(--ya-sand-100)' }} />)}
                  <span />
                </div>
              ))}
            </div>
          ) : noRows ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '56px 24px', textAlign: 'center' }}>
              <span style={{ fontFamily: 'var(--ya-font-num)', fontWeight: 650, fontSize: 'var(--ya-fs-num-sm)', letterSpacing: '-.025em' }}>{t('ya.seg.mine.none')}</span>
              <span style={{ fontSize: 'var(--ya-fs-body)', lineHeight: 1.5, color: 'var(--ya-sand-500)', maxWidth: 420, textWrap: 'pretty' }}>{t('ya.seg.mine.noneHint')}</span>
              {onNew && (<Hv as="button" type="button" onClick={onNew} style={{ marginTop: 8, height: 40, padding: '0 20px', borderRadius: 'var(--ya-r-tile)', border: '1px solid var(--ya-sand-200)', background: 'var(--ya-card)', fontSize: 'var(--ya-fs-body)', fontWeight: 600, cursor: 'pointer', color: 'var(--ya-ink)' }} hover={{ background: 'var(--ya-paper)' }}>
                {t('ya.seg.new')}
              </Hv>)}
            </div>
          ) : (
            <div>
              {group !== 'mine' && head(t('ya.seg.head.auto'), t('ya.seg.head.autoSub'))}
              {group !== 'mine' && srt(autoS).map(row)}
              {group !== 'auto' && mineS.length > 0 && head(t('ya.seg.head.mine'), t('ya.seg.head.mineSub'))}
              {group !== 'auto' && srt(mineS).map(row)}
            </div>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 16px', padding: '14px var(--ya-pad-card)', background: 'var(--ya-sand-50)', borderTop: '1px solid var(--ya-sand-100)', borderRadius: '0 0 var(--ya-r-card) var(--ya-r-card)' }}>
        <span style={{ fontSize: 'var(--ya-fs-small)', color: 'var(--ya-sand-600)', textWrap: 'pretty', maxWidth: 720 }}>{t('ya.seg.foot', { on })}</span>
        <Hv as={Link} to={TIX_ROUTES.clients} style={{ fontSize: 'var(--ya-fs-body)', fontWeight: 600, color: 'var(--ya-ink)', display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }} hover={{ color: 'var(--ya-red-600)', textDecoration: 'none' }}>
          {t('ya.seg.allClients')}<Icon name="arrowRight" size={14} stroke={2.4} />
        </Hv>
      </div>
    </section>
  );
}
