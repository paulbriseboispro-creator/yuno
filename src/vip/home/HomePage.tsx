/**
 * Vue d'ensemble VIP : « Où en est mon VIP, que dois-je faire ? » — la soirée du jour ou la prochaine (tables prises,
 * personnes attendues, argent pour qui le voit), le plan, « À traiter » (chaque ligne mène à la bonne page déjà
 * filtrée), les soirées suivantes, et un pas à pas honnête pour un compte qui démarre. Aucun chiffre calculé ici :
 * vip_overview et vip_tonight.
 * Maquette : docs/audit/2026-12-09-tables-vip-refonte/maquette/console-vip-v2.html (page « Vue d'ensemble »).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/integrations/supabase/client';
import { VipPageShell, VipLoadError, VipShellSkeleton } from '../shared/VipPageShell';
import { VipConfirm } from '../shared/VipConfirm';
import { VipFloorPlan } from '../shared/VipFloorPlan';
import { useVipCategories, useVipInvalidate, useVipLivePlan, useVipMenuAdmin, useVipOverview, useVipPagesAllowed, useVipTonight } from '../lib/hooks';
import { vipHref, type VipPage } from '../lib/routes';
import { toPlanV2 } from '../lib/plan';
import type { VipOverviewEvent, VipScope } from '../lib/types';
import { isPlacementRequest } from '../reservations/rules';
import { Bar, Btn, SectionTitle } from '../reservations/ui';
import { AMBER, BORDER, CARD, GREEN, ink, RED, useClock, useMoney } from '../reservations/tokens';
import { buildTodo, featuredEvent, setupComplete, setupSteps, takenRatio, type TodoItem } from './rules';

function href(prefix: VipScope['prefix'], page: VipPage, eventId: string | null, params?: Record<string, string>) {
  const base = vipHref(prefix, page, eventId);
  if (!params) return base;
  const qs = new URLSearchParams(params).toString();
  return base + (base.includes('?') ? '&' : '?') + qs;
}

function Home({ scope }: { scope: VipScope }) {
  const { t } = useLanguage();
  const money = useMoney();
  const clock = useClock();
  const overview = useVipOverview(scope);
  const events = overview.data ?? [];
  const ev = featuredEvent(events);
  const eventId = ev?.event_id ?? null;
  const tonight = useVipTonight(eventId, { activityLimit: 1 });
  const categories = useVipCategories(scope, eventId);
  const menu = useVipMenuAdmin(scope, eventId);
  const clubPlan = useVipLivePlan(scope, eventId);
  const allowed = useVipPagesAllowed();

  if (overview.isLoading || scope.loading) return <VipShellSkeleton />;
  if (overview.isError) return <VipLoadError onRetry={() => overview.refetch()} />;

  const layout = tonight.data?.plan?.layout ?? clubPlan.data?.layout ?? null;
  const planKnown = eventId ? tonight.isSuccess || clubPlan.isSuccess : clubPlan.isSuccess;
  const hasPlan = planKnown ? toPlanV2(layout).tables.length > 0 : null;
  const nCategories = categories.isSuccess ? (categories.data ?? []).filter((c) => c.is_active).length : null;
  const requests = tonight.data ? tonight.data.reservations.filter((r) => isPlacementRequest(r) && ['paid', 'confirmed'].includes(r.status)).length : null;
  // Manager « Service VIP » seul (D-I6) : aucun lien vers Plan ou Tables et tarifs.
  const todo = buildTodo({
    figures: ev?.figures ?? null, placementRequests: requests, tablesEnabled: ev ? ev.tables_enabled : null, hasEvent: !!ev,
    hasPlan, categories: nCategories, menuItems: menu.isSuccess ? (menu.data?.items ?? []).filter((i) => i.is_active).length : null,
  }).filter((it) => allowed.has(it.page));
  const steps = setupSteps({ hasPlan, categories: nCategories, anyEventOpen: overview.isSuccess ? events.some((e) => e.tables_enabled) : null })
    .filter((st) => allowed.has(st.page));
  const others = events.filter((e) => e.event_id !== eventId);

  return (
    <div className="space-y-4">
      {ev?.live && (
        <div className="flex flex-wrap items-center gap-3 rounded-[18px] px-4 py-3" style={{ background: 'rgba(34,197,94,0.07)', border: '1px solid rgba(34,197,94,0.32)' }}>
          <span className="h-2 w-2 rounded-full" style={{ background: GREEN }} />
          <p className="flex-1 text-[14px]" style={{ color: ink(0.92) }}>
            <b>{t('vip.home.liveBanner').replace('{title}', ev.title).replace('{time}', clock.time(ev.start_at))}</b>{' '}
            <span style={{ color: ink(0.6) }}>{t(ev.hosts === 1 ? 'vip.home.hostsOne' : 'vip.home.hosts').replace('{n}', String(ev.hosts))}</span>
          </p>
          <Link to={vipHref(scope.prefix, 'tonight', ev.event_id)} className="inline-flex h-9 items-center rounded-[12px] px-4 text-[13.5px] font-semibold" style={{ background: GREEN, color: '#04130A' }}>{t('vip.home.openTonight')}</Link>
        </div>
      )}

      {ev ? <Hero scope={scope} ev={ev} layout={layout} tonight={tonight.data ?? null} money={money} clock={clock} /> : (
        <div className="rounded-[18px] p-5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
          <h2 className="text-[17px] font-semibold" style={{ color: ink(0.95) }}>{t('vip.home.noEvent.title')}</h2>
          <p className="mt-1 text-[13px]" style={{ color: ink(0.6) }}>{t('vip.home.noEvent.body')}</p>
        </div>
      )}

      {steps.length > 0 && !setupComplete(steps) && (
        <section className="rounded-[18px] p-4" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
          <h3 className="text-[15px] font-semibold" style={{ color: ink(0.95) }}>{t('vip.home.setup.title')}</h3>
          <p className="mb-3 text-[13px]" style={{ color: ink(0.6) }}>{t('vip.home.setup.body')}</p>
          <ol className="grid gap-2 md:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.key}>
                <Link to={href(scope.prefix, s.page, eventId)} className="flex h-full items-start gap-3 rounded-[14px] p-3" style={{ border: `1px solid ${s.done ? 'rgba(34,197,94,0.35)' : BORDER}` }}>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold"
                    style={s.done ? { background: GREEN, color: '#04130A' } : { border: `1px solid ${ink(0.3)}`, color: ink(0.7) }}>
                    {s.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span>
                    <span className="block text-[13.5px] font-semibold" style={{ color: ink(0.92) }}>{t(`vip.home.setup.${s.key}.title`)}</span>
                    <span className="block text-[12.5px]" style={{ color: ink(0.55) }}>{t(s.done ? `vip.home.setup.${s.key}.done` : `vip.home.setup.${s.key}.body`)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section>
          <h3 className="text-[15px] font-semibold" style={{ color: ink(0.95) }}>{t('vip.home.todo.title')}</h3>
          <p className="mb-3 text-[13px]" style={{ color: ink(0.6) }}>{t('vip.home.todo.body')}</p>
          {todo.length === 0 ? (
            <p className="rounded-[14px] px-4 py-5 text-[13.5px]" style={{ color: ink(0.6), border: `1px dashed ${BORDER}` }}>{t('vip.home.todo.empty')}</p>
          ) : (
            <div className="space-y-2">{todo.map((item) => <TodoRow key={item.key} item={item} to={href(scope.prefix, item.page, eventId, item.params)} />)}</div>
          )}
        </section>
        <section>
          <h3 className="text-[15px] font-semibold" style={{ color: ink(0.95) }}>{t('vip.home.next.title')}</h3>
          <p className="mb-3 text-[13px]" style={{ color: ink(0.6) }}>{t('vip.home.next.body')}</p>
          {others.length === 0 ? (
            <p className="rounded-[14px] px-4 py-5 text-[13.5px]" style={{ color: ink(0.6), border: `1px dashed ${BORDER}` }}>{t('vip.home.next.empty')}</p>
          ) : (
            <div className="space-y-2">{others.map((e) => <NextEvent key={e.event_id} scope={scope} ev={e} />)}</div>
          )}
        </section>
      </div>
    </div>
  );
}

function Hero({ scope, ev, layout, tonight, money, clock }: {
  scope: VipScope; ev: VipOverviewEvent; layout: unknown; tonight: ReturnType<typeof useVipTonight>['data'] | null;
  money: (n: number | null | undefined) => string; clock: ReturnType<typeof useClock>;
}) {
  const { t } = useLanguage();
  const f = ev.figures;
  const day = clock.day(ev.start_at);
  const tile = (label: string, value: React.ReactNode, extra?: React.ReactNode) => (
    <div className="rounded-[14px] px-3.5 py-3" style={{ background: 'var(--sf-111113)', border: `1px solid ${BORDER}` }}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: ink(0.45) }}>{label}</div>
      <div className="mt-1 text-[24px] font-semibold tabular-nums" style={{ color: ink(0.96) }}>{value}</div>
      {extra}
    </div>
  );
  return (
    <section className="grid gap-4 rounded-[18px] p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: ink(0.45) }}>{t(ev.live ? 'vip.home.tonight' : 'vip.home.nextEvent')}</div>
        <h2 className="mt-1 text-[22px] font-semibold leading-tight" style={{ color: ink(0.96) }}>{ev.title}</h2>
        <p className="mt-0.5 text-[13px]" style={{ color: ink(0.65) }}>
          {day.charAt(0).toUpperCase() + day.slice(1)} · {clock.time(ev.start_at)} · {t(ev.tables_sold_out ? 'vip.home.salesSoldOut' : ev.tables_enabled ? 'vip.home.salesOpen' : 'vip.home.salesClosed')}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {tile(t('vip.home.stat.taken'), <>{f.tables_taken}<small className="text-[14px]" style={{ color: ink(0.45) }}>/{f.tables_total}</small></>, <Bar ratio={takenRatio(f.tables_taken, f.tables_total)} />)}
          {tile(t('vip.home.stat.expected'), f.expected)}
          {ev.money_visible && f.paid_online !== null && tile(t('vip.home.stat.paidOnline'), money(f.paid_online))}
          {ev.money_visible && f.on_site_due !== null && tile(t('vip.home.stat.dueOnSite'), money(f.on_site_due))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to={vipHref(scope.prefix, 'reservations', ev.event_id)} className="inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold" style={{ background: RED, color: '#FFFFFF' }}>{t('vip.home.seeReservations')}</Link>
          <Link to={href(scope.prefix, 'reservations', ev.event_id, { new: '1' })} className="inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold" style={{ border: `1px solid ${BORDER}`, color: ink(0.92) }}>+ {t('vip.home.newReservation')}</Link>
        </div>
      </div>
      <Link to={vipHref(scope.prefix, 'reservations', ev.event_id)} className="relative block min-h-[260px] overflow-hidden rounded-[16px]" aria-label={t('vip.home.openPlan')}>
        <VipFloorPlan layout={layout} categories={tonight?.categories ?? []} reservations={tonight?.reservations ?? []}
          orders={tonight?.orders ?? []} requests={tonight?.requests ?? []}
          blockedIds={(tonight?.blocks ?? []).map((b) => b.table_id)} interactive={false} height={300}
          overlay={<span data-theme-island="dark" className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-medium text-snow" style={{ background: 'var(--sf-0a0a0a)', boxShadow: '0 0 0 1px rgb(var(--ink) / 0.14)' }}>{t('vip.home.openPlan')} <ArrowRight className="h-3.5 w-3.5" /></span>} />
      </Link>
    </section>
  );
}

function TodoRow({ item, to }: { item: TodoItem; to: string }) {
  const { t } = useLanguage();
  const color = item.tone === 'urgent' ? RED : item.tone === 'todo' ? AMBER : ink(0.55);
  const text = item.count !== null ? t(item.count === 1 ? `vip.home.todo.${item.key}.one` : `vip.home.todo.${item.key}`).replace('{n}', String(item.count)) : t(`vip.home.todo.${item.key}`);
  return (
    <Link to={to} className="flex items-center gap-3 rounded-[14px] px-3.5 py-3 transition-colors" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
      <span className="flex h-7 min-w-[28px] items-center justify-center rounded-[8px] px-1.5 text-[13px] font-bold" style={{ background: 'rgba(242,178,60,0.12)', color }}>
        {item.count ?? '!'}
      </span>
      <span className="flex-1 text-[14px]" style={{ color: ink(0.92) }}>{text}</span>
      <span className="hidden items-center gap-1 text-[12.5px] sm:inline-flex" style={{ color: ink(0.5) }}>{t(`vip.page.${item.page}`)} <ArrowRight className="h-3.5 w-3.5" /></span>
    </Link>
  );
}

/** Une soirée suivante : tables prises, et l'interrupteur de vente des tables (même écriture que l'ancienne page Tables). */
function NextEvent({ scope, ev }: { scope: VipScope; ev: VipOverviewEvent }) {
  const { t } = useLanguage();
  const clock = useClock();
  const invalidate = useVipInvalidate();
  const [ask, setAsk] = useState(false);
  const f = ev.figures;
  const toggle = async () => {
    const { data, error } = await supabase.from('events').update({ tables_enabled: !ev.tables_enabled }).eq('id', ev.event_id).select('id');
    if (error || !data?.length) throw new Error('not_allowed');
    toast.success(t(ev.tables_enabled ? 'vip.home.next.closed' : 'vip.home.next.opened').replace('{title}', ev.title));
    invalidate();
  };
  return (
    <div className="flex items-center gap-3 rounded-[14px] px-3.5 py-3" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
      <Link to={vipHref(scope.prefix, 'reservations', ev.event_id)} className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-semibold" style={{ color: ink(0.95) }}>{ev.title}</div>
        <div className="text-[12.5px]" style={{ color: ink(0.6) }}>
          {clock.shortDay(ev.start_at)} · {ev.tables_enabled ? t('vip.home.next.taken').replace('{taken}', String(f.tables_taken)).replace('{total}', String(f.tables_total)) : t('vip.picker.tablesClosed')}
        </div>
        {ev.tables_enabled && <Bar ratio={takenRatio(f.tables_taken, f.tables_total)} />}
      </Link>
      <button type="button" role="switch" aria-checked={ev.tables_enabled} aria-label={t('vip.home.next.toggle')} onClick={() => setAsk(true)}
        className="relative h-6 w-11 shrink-0 rounded-full transition-colors" style={{ background: ev.tables_enabled ? RED : ink(0.18) }}>
        <span className="absolute top-0.5 h-5 w-5 rounded-full transition-all" style={{ left: ev.tables_enabled ? 22 : 2, background: '#FFFFFF' }} />
      </button>
      <VipConfirm open={ask} onOpenChange={setAsk} tone={ev.tables_enabled ? 'danger' : 'default'}
        title={t(ev.tables_enabled ? 'vip.home.next.closeTitle' : 'vip.home.next.openTitle').replace('{title}', ev.title)}
        summary={[
          { label: t('vip.picker.label'), value: `${ev.title} · ${clock.shortDay(ev.start_at)}` },
          { label: t('vip.home.stat.taken'), value: `${f.tables_taken}/${f.tables_total}` },
        ]}
        changes={[t(ev.tables_enabled ? 'vip.home.next.closeChange' : 'vip.home.next.openChange')]}
        confirmLabel={t(ev.tables_enabled ? 'vip.home.next.closeCta' : 'vip.home.next.openCta')} onConfirm={toggle} />
    </div>
  );
}

export default function HomePage() {
  return (
    <VipPageShell page="home">
      {({ scope }) => <Home scope={scope} />}
    </VipPageShell>
  );
}
