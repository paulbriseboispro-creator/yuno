/** États honnêtes de la page : connexion, avant l'ouverture, aucune soirée ce soir, après la soirée. */
import { Link } from 'react-router-dom';
import { CalendarClock, CheckCircle2, WifiOff } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import { vipHref } from '../lib/routes';
import type { VipEventOption } from '../lib/hooks';
import type { VipScope, VipTonight } from '../lib/types';
import { VipEmptyState } from '../shared/VipPageShell';
import { analysesHref } from './links';
import { fill, fmtClock, fmtDay } from './format';
import { INK } from './tokens';
import { Card } from './ui';

export function ConnectionBanner({ state, since }: { state: 'lost' | 'recovered'; since?: string }) {
  const { t } = useLanguage();
  const lost = state === 'lost';
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2.5 rounded-[14px] px-4 py-2.5 text-[13px]"
      style={lost ? { background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.35)', color: 'var(--acc-fbbf24)' }
        : { background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.3)', color: INK(0.85) }}>
      {lost ? <WifiOff className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
      <span>{lost ? fill(t('vip.tonight.conn.lost'), { time: since ?? '—' }) : t('vip.tonight.conn.recovered')}</span>
    </div>
  );
}

export function BeforeBanner({ data, ready }: { data: VipTonight; ready: { toPlace: number; preorders: number; hosts: number } }) {
  const { t, language } = useLanguage();
  const k = (s: string) => t(`vip.tonight.before.${s}`);
  const time = fmtClock(data.event.start_at, language, data.event.timezone);
  return (
    <Card className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3.5">
      <div className="flex items-center gap-3">
        <CalendarClock className="h-5 w-5 shrink-0" style={{ color: INK(0.55) }} />
        <div className="text-[14px]" style={{ color: INK(0.9) }}><b>{fill(k('starts'), { title: data.event.title, time })}</b></div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]" style={{ color: INK(0.6) }}>
        <span>{fill(k(data.figures.reservations === 1 ? 'resaOne' : 'resaMany'), { n: data.figures.reservations })}</span>
        <span>{ready.toPlace ? fill(k('toPlace'), { n: ready.toPlace }) : k('allPlaced')}</span>
        {ready.preorders > 0 && <span>{fill(k('preorders'), { n: ready.preorders })}</span>}
        <span>{ready.hosts ? fill(k(ready.hosts === 1 ? 'hostsOne' : 'hostsMany'), { n: ready.hosts }) : k('hostsNone')}</span>
      </div>
    </Card>
  );
}

/** Aucune soirée ce soir : la prochaine, et le lien pour la préparer. */
export function NoTonight({ scope, next, prevLive }: { scope: VipScope; next: VipEventOption | null; prevLive?: boolean }) {
  const { t, language } = useLanguage();
  const k = (s: string) => t(`vip.tonight.none.${s}`);
  return (
    <VipEmptyState
      icon={<CalendarClock className="h-6 w-6" />}
      title={k('title')}
      body={next ? fill(k('next'), { title: next.title, day: fmtDay(next.startAt, language), time: fmtClock(next.startAt, language) }) : k('noNext')}
      action={next ? <Link to={vipHref(scope.prefix, 'reservations', next.id)} className="inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold" style={{ background: INK(0.95), color: 'var(--sf-0a0a0c)' }}>{k('cta')}</Link> : undefined}
    />
  );
}

/** Après la soirée : bilan court + lien vers les Analyses. */
export function AfterSummary({ data, scope, tablesServed, ordersDelivered, consumed }: { data: VipTonight; scope: VipScope; tablesServed: number; ordersDelivered: number; consumed: number }) {
  const { t } = useLanguage();
  const { eur, n } = useNumberFormat();
  const k = (s: string) => t(`vip.tonight.after.${s}`);
  const items = [
    { l: k('tables'), v: n(tablesServed) },
    { l: k('entered'), v: `${n(data.figures.entered)}/${n(data.figures.expected)}` },
    { l: k('orders'), v: n(ordersDelivered) },
    ...(data.money_visible ? [{ l: k('consumed'), v: eur(consumed) }] : []),
  ];
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div>
        <div className="text-[15px] font-semibold" style={{ color: INK(0.95) }}>{fill(k('title'), { title: data.event.title })}</div>
        <div className="mt-2 flex flex-wrap gap-x-7 gap-y-1">
          {items.map((i) => (
            <div key={i.l}><div className="text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: INK(0.45) }}>{i.l}</div><div className="text-[20px] font-bold" style={{ color: INK(0.95) }}>{i.v}</div></div>
          ))}
        </div>
      </div>
      <Link to={analysesHref(scope.prefix, data.event.id)} className="inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold" style={{ background: INK(0.95), color: 'var(--sf-0a0a0c)' }}>{k('cta')} →</Link>
    </Card>
  );
}
