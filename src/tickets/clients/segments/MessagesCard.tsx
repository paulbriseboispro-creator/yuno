/**
 * « Ce que rapportent vos messages » : ventes attribuées sur la période (achat
 * dans les 7 jours après un clic), comparées à la période précédente, la
 * courbe jour par jour avec les envois, les quatre étapes (reçus → cliqué →
 * billetterie → acheté) et le constat qui compare les segments.
 */
import { useState } from 'react';
import type { MouseEvent } from 'react';
import { Hv } from '@/crm/ui/Hv';
import { Icon } from '@/crm/ui/Icon';
import { Segmented } from '@/tickets/analytics/kit';
import { clamp01, reveal, wipe } from '@/crm/ui/motion';
import { useTixT } from '@/tickets/analytics/i18n';
import type { SegPeriod, SegmentsOverview } from '@/tickets/clients/data/segments';
import { PERIODS, rate, ratePct } from './segFormat';

export function MessagesCard({
  data, period, setPeriod, intro, cc, busy, insight, onCompare,
}: {
  data: SegmentsOverview;
  period: SegPeriod;
  setPeriod: (p: SegPeriod) => void;
  intro: boolean;
  cc: number;
  busy: boolean;
  insight: string | null;
  onCompare: () => void;
}) {
  const T = useTixT();
  const { t, tp, n, eur, pct, locale } = T;
  const [sh, setSh] = useState<number | null>(null);
  const tot = data.totals;
  const ser = data.series;
  const np = ser.length;
  const mx = Math.max(1, ...ser.map((x) => x.v));
  const sx = (i: number) => (np <= 1 ? 50 : (i / (np - 1)) * 100);
  const sy = (v: number) => 36 - (v / mx) * 32;
  const spPath = np ? 'M' + ser.map((x, i) => `${sx(i).toFixed(1)} ${sy(x.v).toFixed(1)}`).join(' L') : '';
  const showMarks = period === '30d';
  const on = t(`ya.seg.on.${period}`);

  const dl = tot.prev_revenue > 0 ? tot.revenue / tot.prev_revenue - 1 : null;
  const hDelta = !tot.has_prev || dl === null
    ? t('ya.seg.msg.noPrev')
    : t(dl >= 0 ? 'ya.seg.msg.up' : 'ya.seg.msg.down', { pct: pct(Math.abs(dl) * 100), vs: t(`ya.seg.vs.${period}`) });
  const hDeltaFg = !tot.has_prev || dl === null ? 'var(--ya-sand-500)' : dl >= 0 ? 'var(--ya-green-700)' : 'var(--ya-sand-600)';

  const label = (i: number) => {
    const d = new Date(ser[i].t);
    if (data.step_days === 1) return d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
    if (data.step_days === 7) return t('ya.seg.msg.tipWeek', { date: d.toLocaleDateString(locale, { day: 'numeric', month: 'short' }) });
    return new Date(d.getTime() + 15 * 86_400_000).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  };
  const tip = sh !== null && ser[sh] ? {
    left: `${sx(sh).toFixed(1)}%`, top: `${((sy(ser[sh].v) / 40) * 100).toFixed(1)}%`,
    tx: sh < np * 0.6 ? 'translateX(-12px)' : 'translateX(calc(-100% + 12px))',
    date: label(sh), v: eur(ser[sh].v),
    send: ser[sh].sends.length ? t('ya.seg.msg.tipSend', { name: ser[sh].sends[0] + (ser[sh].sends.length > 1 ? ` +${ser[sh].sends.length - 1}` : '') }) : '',
  } : null;
  const move = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.max(0, Math.min(np - 1, Math.round(((e.clientX - r.left) / r.width) * (np - 1))));
    if (sh !== i) setSh(i);
  };

  const fun = [
    { l: t('ya.seg.f.received'), v: tot.received, w: tot.received ? 1 : 0, pc: tp('ya.seg.f.sends', tot.sends, { n: n(tot.sends), on }), d: t('ya.seg.f.receivedDef') },
    { l: t('ya.seg.f.clicked'), v: tot.clicked, w: rate(tot.clicked, tot.received), pc: t('ya.seg.f.clickedPct', { pct: ratePct(pct, tot.clicked, tot.received) }), d: t('ya.seg.f.clickedDef') },
    { l: t('ya.seg.f.ticketing'), v: tot.ticketing, w: rate(tot.ticketing, tot.received), pc: t('ya.seg.f.ticketingPct', { pct: ratePct(pct, tot.ticketing, tot.clicked) }), d: t('ya.seg.f.ticketingDef') },
    { l: t('ya.seg.f.bought'), v: tot.bought, w: rate(tot.bought, tot.received), pc: t('ya.seg.f.boughtPct', { pct: ratePct(pct, tot.bought, tot.ticketing) }), d: t('ya.seg.f.boughtDef') },
  ];

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ya-gap-card)', padding: 'var(--ya-pad-card)', borderRadius: 'var(--ya-r-card)', background: 'var(--ya-card-bg)', border: '1px solid var(--ya-border)', boxShadow: 'var(--ya-card-shadow)', ...reveal(intro, 380) }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px 24px' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--ya-font-display)', fontWeight: 600, fontSize: 'var(--ya-fs-card)', letterSpacing: '-.01em' }}>{t('ya.seg.msg.title')}</h2>
          <div style={{ fontSize: 'var(--ya-fs-small)', color: 'var(--ya-sand-500)', marginTop: 2, maxWidth: 560, textWrap: 'pretty' }}>{t('ya.seg.msg.sub')}</div>
        </div>
        <Segmented value={period} onChange={setPeriod} options={PERIODS.map((p) => ({ value: p, label: t(`ya.seg.per.${p}`) }))} ariaLabel={t('ya.seg.period')} />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 32px', opacity: busy ? 0.55 : 1, transition: 'opacity 160ms' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '4px 20px' }}>
          <span style={{ fontFamily: 'var(--ya-font-num)', fontWeight: 650, fontSize: 'var(--ya-fs-num-xl)', lineHeight: 0.92, letterSpacing: '-.025em', fontVariantNumeric: 'tabular-nums' }}>{eur(tot.revenue * clamp01(cc))}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, paddingBottom: 6 }}>
            <span style={{ fontSize: 'var(--ya-fs-card)', fontWeight: 600, color: hDeltaFg }}>{hDelta}</span>
            <span style={{ fontSize: 'var(--ya-fs-body)', color: 'var(--ya-sand-500)' }}>{tp('ya.seg.msg.buyers', tot.buyers, { n: n(tot.buyers), on })}</span>
          </div>
        </div>
        <div style={{ flex: '1 1 340px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div onMouseMove={move} onMouseLeave={() => setSh(null)} style={{ position: 'relative', height: 96, cursor: 'crosshair' }}>
            <svg viewBox="0 0 100 40" width="100%" height="96" preserveAspectRatio="none" aria-label={t('ya.seg.msg.chartAria')} role="img" style={{ display: 'block', clipPath: wipe(clamp01(cc * 1.15)) }}>
              <path d={`${spPath} L100 40 L0 40 Z`} fill="var(--ya-red-50)" />
              <path d={spPath} fill="none" stroke="var(--ya-red-500)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
            {showMarks && ser.map((x, i) => (x.sends.length ? (
              <i key={i} style={{ position: 'absolute', left: `${sx(i).toFixed(1)}%`, top: `${((sy(x.v) / 40) * 100).toFixed(1)}%`, width: 7, height: 7, margin: '-3.5px 0 0 -3.5px', borderRadius: 99, background: 'var(--ya-ink)', boxShadow: '0 0 0 2px var(--ya-card)', pointerEvents: 'none', opacity: clamp01((cc - (i / np) * 0.8) * 4) }} />
            ) : null))}
            {tip && (
              <>
                <i style={{ position: 'absolute', left: tip.left, top: tip.top, width: 10, height: 10, margin: '-5px 0 0 -5px', borderRadius: 99, background: 'var(--ya-red-500)', boxShadow: '0 0 0 4px var(--ya-red-halo)', pointerEvents: 'none' }} />
                <div style={{ position: 'absolute', bottom: 104, left: tip.left, transform: tip.tx, pointerEvents: 'none', background: 'var(--ya-fill)', color: 'var(--ya-on-fill)', borderRadius: 'var(--ya-r-tile)', padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 1, whiteSpace: 'nowrap', boxShadow: 'var(--ya-shadow-md)', zIndex: 3 }}>
                  <span style={{ fontSize: 'var(--ya-fs-cap)', color: 'var(--ya-text-on-night-2)' }}>{tip.date}</span>
                  <span style={{ fontFamily: 'var(--ya-font-num)', fontWeight: 650, fontSize: 'var(--ya-fs-num-sm)', letterSpacing: '-.025em' }}>{tip.v}</span>
                  {tip.send && <span style={{ fontSize: 'var(--ya-fs-cap)', color: 'var(--ya-text-on-night-2)' }}>{tip.send}</span>}
                </div>
              </>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 'var(--ya-fs-cap)', color: 'var(--ya-sand-500)' }}>
            <span>{t(`ya.seg.from.${period}`)}</span>
            {showMarks && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 7, height: 7, borderRadius: 99, background: 'var(--ya-ink)', display: 'inline-block' }} />{t('ya.seg.msg.sendDot')}</span>}
            <span>{t('ya.seg.today')}</span>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,210px),1fr))', gap: 12, opacity: busy ? 0.55 : 1, transition: 'opacity 160ms' }}>
        {fun.map((f, i) => (
          <div key={f.l} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 'var(--ya-pad-inner)', borderRadius: 'var(--ya-r-inner)', background: 'var(--ya-inner-bg)', border: '1px solid var(--ya-border)' }}>
            <span style={{ fontSize: 'var(--ya-fs-body)', fontWeight: 500, color: 'var(--ya-sand-600)' }}>{f.l}</span>
            <span style={{ fontFamily: 'var(--ya-font-num)', fontWeight: 650, fontSize: 'var(--ya-fs-num-lg)', lineHeight: 1.05, letterSpacing: '-.025em', fontVariantNumeric: 'tabular-nums' }}>{n(f.v * clamp01(cc * 1.1))}</span>
            <div style={{ height: 8, borderRadius: 99, background: 'var(--ya-sand-100)', overflow: 'hidden' }}>
              <div style={{ width: `${(f.w * 100 * clamp01(cc * 1.2 - i * 0.08)).toFixed(1)}%`, height: '100%', borderRadius: 99, background: 'var(--ya-fill)' }} />
            </div>
            <span style={{ fontSize: 'var(--ya-fs-small)', fontWeight: 600, color: 'var(--ya-ink)' }}>{f.pc}</span>
            <span style={{ fontSize: 'var(--ya-fs-cap)', lineHeight: '17px', color: 'var(--ya-sand-500)', textWrap: 'pretty' }}>{f.d}</span>
          </div>
        ))}
      </div>

      {insight && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 14px', padding: '14px 18px', borderRadius: 'var(--ya-r-inner)', background: 'var(--ya-red-50)' }}>
          <span style={{ flex: 'none', width: 8, height: 8, borderRadius: 99, background: 'var(--ya-red-500)' }} />
          <span style={{ flex: '1 1 280px', fontSize: 'var(--ya-fs-sub)', lineHeight: 1.45, fontWeight: 500, textWrap: 'pretty' }}>{insight}</span>
          <Hv as="button" type="button" onClick={onCompare} style={{ flex: 'none', border: 0, background: 'none', padding: 0, fontSize: 'var(--ya-fs-body)', fontWeight: 600, color: 'var(--ya-red-700)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }} hover={{ color: 'var(--ya-red-600)' }}>
            {t('ya.seg.ins.cta')}<Icon name="arrowRight" size={15} stroke={2.4} />
          </Hv>
        </div>
      )}
    </section>
  );
}
