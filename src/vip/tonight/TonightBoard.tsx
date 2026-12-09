/**
 * Ce soir : le centre de contrôle du patron pendant la soirée. Plan vivant, chiffres de l'instant, ce qui attend,
 * fil d'activité en direct, serveurs en service. Tout vient de vip_tonight (temps réel + relecture 60 s, `useVipTonight`).
 * Ordinateur : trois colonnes (liste · plan · fil ou fiche de la table). Téléphone : trois onglets, fiche en feuille.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { VipFloorPlan } from '../shared/VipFloorPlan';
import { VipPlanLegend } from '../shared/VipFloorPlan';
import { VipLoadError, VipShellSkeleton } from '../shared/VipPageShell';
import { useVipPagesAllowed, useVipTonight, type VipEventOption } from '../lib/hooks';
import { toPlanV2 } from '../lib/plan';
import { vipHref } from '../lib/routes';
import { isLiveReservation, reservationStage, tableState } from '../lib/states';
import type { PlanTable, VipReservation, VipScope, VipTonight } from '../lib/types';
import { fill, fmtClock } from './format';
import { saveBrief, useConnectionNotice, useNow, useOnline, useVipTeam } from './hooks';
import { isStale, tonightPhase, waitingItems } from './rules';
import { staffHref } from './links';
import { TableSheet } from './TableSheet';
import { TonightFeed } from './TonightFeed';
import { TonightStats, type TableCounts } from './TonightStats';
import { AfterSummary, BeforeBanner, ConnectionBanner, NoTonight } from './TonightStates';
import { TonightTodo } from './TonightTodo';
import { TonightActionHost, type TonightAction } from './useTonightActions';
import { INK } from './tokens';
import { Card, Dot } from './ui';
import { orderStage } from '../lib/states';

type Tab = 'plan' | 'todo' | 'feed';

function useIsWide(): boolean {
  const query = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => (typeof window === 'undefined' ? true : window.matchMedia(query).matches));
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

export function TonightBoard({ scope, events, eventId }: { scope: VipScope; events: VipEventOption[]; eventId: string | null }) {
  const q = useVipTonight(eventId);
  if (!eventId) return null;
  if (q.isLoading) return <VipShellSkeleton />;
  if (!q.data) return <VipLoadError onRetry={() => q.refetch()} />;
  return <TonightLoaded key={eventId} scope={scope} events={events} data={q.data} dataUpdatedAt={q.dataUpdatedAt} failing={q.isError} />;
}

function TonightLoaded({ scope, events, data, dataUpdatedAt, failing }: { scope: VipScope; events: VipEventOption[]; data: VipTonight; dataUpdatedAt: number; failing: boolean }) {
  const { t, language } = useLanguage();
  const qc = useQueryClient();
  const wide = useIsWide();
  const now = useNow();
  const online = useOnline();
  const [tableId, setTableId] = useState<string | null>(null);
  const [unplaced, setUnplaced] = useState<VipReservation | null>(null);
  const [action, setAction] = useState<TonightAction | null>(null);
  const [tab, setTab] = useState<Tab>('plan');
  const [names, setNames] = useState(false);
  const k = (s: string) => t(`vip.tonight.${s}`);
  const tz = data.event.timezone;

  const lost = !online || failing || isStale(dataUpdatedAt, now);
  const conn = useConnectionNotice(lost);
  const phase = tonightPhase(data.event, now);

  const plan = useMemo(() => toPlanV2(data.plan?.layout), [data.plan?.layout]);
  const tableById = useMemo(() => new Map(plan.tables.map((x) => [x.id, x])), [plan.tables]);
  const blockedIds = useMemo(() => new Set(data.blocks.map((b) => b.table_id)), [data.blocks]);
  const categories = data.categories;
  const colorOf = useMemo(() => new Map(categories.map((c) => [c.zone_id, c.color])), [categories]);
  const categoryNames = useMemo(() => new Map(categories.map((c) => [c.zone_id, c.name])), [categories]);

  const counts = useMemo<TableCounts>(() => {
    const c = { seated: 0, expected: 0, free: 0, total: plan.tables.length };
    for (const x of plan.tables) {
      const s = tableState(x, { reservations: data.reservations, blockedIds });
      if (s === 'seated') c.seated++; else if (s === 'reserved' || s === 'arrived') c.expected++; else if (s === 'free') c.free++;
    }
    return c;
  }, [plan.tables, data.reservations, blockedIds]);

  const consumed = useMemo(() => data.reservations.filter((r) => reservationStage(r) !== 'cancelled').reduce((s, r) => s + (Number(r.consumed) || 0), 0) + (Number(data.figures.counter_sales) || 0), [data.reservations, data.figures.counter_sales]);
  // Soirée terminée : plus rien « n'attend depuis trop longtemps » (on lisait « 1 274 h » sur une soirée d'octobre).
  const waits = useMemo(() => (phase === 'after' ? [] : waitingItems(data, now)), [data, now, phase]);
  const lateCount = waits.filter((w) => w.late).length;

  const team = useVipTeam(data.event.id, dataUpdatedAt, now);
  const hosts = team.data ?? [];
  // Consigne du soir : celle de la soirée (club ET organisateur sans club, `vip_event_briefs`), sinon celle du club.
  const canEditBrief = true;
  const brief = { data: data.brief ?? null };

  const openTable = (id: string) => { setUnplaced(null); setTableId(id); if (!wide) setTab('plan'); };
  const openReservation = (r: VipReservation) => { if (r.assigned_table_id && tableById.has(r.assigned_table_id)) openTable(r.assigned_table_id); else { setTableId(null); setUnplaced(r); } };
  const closeSheet = () => { setTableId(null); setUnplaced(null); };
  const selectedTable: PlanTable | null = tableId ? tableById.get(tableId) ?? null : null;

  const sheet = selectedTable
    ? <TableSheet table={selectedTable} data={data} now={now} canAct onAct={setAction} onClose={closeSheet} />
    : unplaced
      ? <UnplacedSheet res={unplaced} scope={scope} eventId={data.event.id} categoryName={unplaced.zone_id ? categoryNames.get(unplaced.zone_id) ?? null : null} onClose={closeSheet} />
      : null;

  const feed = (
    <TonightFeed data={data} hosts={hosts} hostsLoading={team.isLoading} brief={brief.data} canEditBrief={canEditBrief}
      onSaveBrief={async (body) => { await saveBrief(data.event.id, body); await qc.invalidateQueries({ queryKey: ['vip', 'tonight', data.event.id] }); }}
      staffHref={staffHref(scope.prefix)} onOpenTable={openTable} categoryNames={categoryNames} now={now} />
  );
  const todo = (
    <TonightTodo waits={waits} reservations={data.reservations} tableById={tableById} colorOf={colorOf}
      onOpenTable={openTable} onOpenReservation={openReservation} selectedTableId={tableId} />
  );
  const planView = (
    <VipFloorPlan layout={data.plan?.layout} categories={categories} reservations={data.reservations} orders={data.orders} requests={data.requests}
      blockedIds={blockedIds} showNames={names} selectedId={tableId} backgroundUrl={data.plan?.background_image_url ?? null}
      onTableClick={(x) => openTable(x.id)} height="100%"
      overlay={
        <>
          <div className="absolute left-3 top-3 z-10 flex gap-2" onPointerDown={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setNames((v) => !v)} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold"
              style={{ background: 'rgba(20,20,22,0.92)', border: '1px solid rgba(255,255,255,0.14)', color: '#FFFFFF' }}>
              {names ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{t(names ? 'vip.plan.hideNames' : 'vip.plan.showNames')}
            </button>
          </div>
          <div className="absolute bottom-3 left-3 z-10 max-w-[calc(100%-70px)]" onPointerDown={(e) => e.stopPropagation()}><VipPlanLegend /></div>
        </>
      } />
  );

  const noPlan = !data.plan;
  const livePill = phase === 'live'
    ? <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: INK(0.85) }}><Dot color="#22C55E" pulse />{t('vip.picker.live')}</span>
    : <span className="text-[12.5px]" style={{ color: INK(0.5) }}>{k(phase === 'after' ? 'phase.after' : 'phase.before')}</span>;

  if (phase === 'far') {
    return <NoTonight scope={scope} next={events.find((e) => e.id === data.event.id) ?? null} />;
  }

  const deliveredOrders = data.orders.filter((o) => orderStage(o.status) === 'delivered').length;
  const tablesServed = data.reservations.filter((r) => r.vip_status === 'active' || r.vip_status === 'finished').length;

  return (
    <div className="space-y-3">
      {conn && <ConnectionBanner state={conn} since={fmtClock(new Date(dataUpdatedAt).toISOString(), language, tz)} />}
      {phase === 'before' && <BeforeBanner data={data} ready={{ toPlace: data.figures.to_place, preorders: data.figures.preorders, hosts: hosts.length }} />}
      {phase === 'after' && <AfterSummary data={data} scope={scope} tablesServed={tablesServed} ordersDelivered={deliveredOrders} consumed={consumed} />}

      <div className="flex items-center justify-between gap-3 px-1">
        {livePill}
        {lateCount > 0 && <span className="text-[12.5px] font-semibold" style={{ color: 'var(--acc-ff5c63)' }}>{fill(k(lateCount === 1 ? 'lateOne' : 'lateMany'), { n: lateCount })}</span>}
      </div>

      <TonightStats data={data} counts={counts} consumed={consumed} />

      {!wide && (
        <div role="tablist" className="grid grid-cols-3 gap-1 rounded-[14px] p-1" style={{ background: INK(0.05) }}>
          {([['plan', k('tab.plan'), 0], ['todo', k('tab.todo'), waits.length], ['feed', k('tab.feed'), 0]] as [Tab, string, number][]).map(([id, label, n]) => (
            <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)} className="h-10 rounded-[10px] text-[13.5px] font-semibold"
              style={tab === id ? { background: INK(0.95), color: 'var(--sf-0a0a0c)' } : { color: INK(0.7) }}>
              {label}{n > 0 && <span className="ml-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-[11px]" style={{ background: '#E8192C', color: '#fff' }}>{n}</span>}
            </button>
          ))}
        </div>
      )}

      {wide ? (
        <div className="grid h-[calc(100vh-300px)] min-h-[560px] gap-3" style={{ gridTemplateColumns: 'minmax(290px,340px) minmax(0,1fr) minmax(320px,380px)' }}>
          <div className="overflow-y-auto pr-1">{todo}</div>
          <div className="min-h-0">{noPlan ? <NoPlan scope={scope} eventId={data.event.id} /> : planView}</div>
          <div className="overflow-y-auto pr-1">{sheet ?? feed}</div>
        </div>
      ) : (
        <>
          {tab === 'plan' && <div className="h-[460px]">{noPlan ? <NoPlan scope={scope} eventId={data.event.id} /> : planView}</div>}
          {tab === 'todo' && todo}
          {tab === 'feed' && feed}
        </>
      )}

      {!wide && (
        <Drawer open={!!sheet} onOpenChange={(o) => { if (!o) closeSheet(); }}>
          <DrawerContent className="max-h-[88vh]">
            <DrawerTitle className="sr-only">{k('sheetTitle')}</DrawerTitle>
            <DrawerDescription className="sr-only">{k('sheetTitle')}</DrawerDescription>
            <div className="mx-auto w-full max-w-md overflow-y-auto px-4 pb-8 pt-3">{sheet}</div>
          </DrawerContent>
        </Drawer>
      )}

      <TonightActionHost action={action} money={data.money_visible} onClose={() => setAction(null)} />
    </div>
  );
}

function NoPlan({ scope, eventId }: { scope: VipScope; eventId: string }) {
  const { t } = useLanguage();
  const canPlan = useVipPagesAllowed().has('plan');
  return (
    <Card className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-[13.5px]" style={{ color: INK(0.6) }}>{t('vip.plan.empty')}</p>
      {canPlan && <Link to={vipHref(scope.prefix, 'plan', eventId)} className="inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold" style={{ background: INK(0.95), color: 'var(--sf-0a0a0c)' }}>{t('vip.plan.emptyCta')}</Link>}
    </Card>
  );
}

/** Une réservation qui n'a pas encore de table : elle se place depuis Réservations (le plan et les règles D2 / D3 y vivent). */
function UnplacedSheet({ res, scope, eventId, categoryName, onClose }: { res: VipReservation; scope: VipScope; eventId: string; categoryName: string | null; onClose: () => void }) {
  const { t } = useLanguage();
  const k = (s: string) => t(`vip.tonight.sheet.${s}`);
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[17px] font-semibold" style={{ color: INK(0.95) }}>{res.short_name || res.full_name}</div>
          <div className="mt-0.5 text-[13px]" style={{ color: INK(0.55) }}>{fill(k('persons'), { n: res.guest_count ?? 1 })}{categoryName ? ` · ${categoryName}` : ''}</div>
        </div>
        <button type="button" onClick={onClose} className="h-8 rounded-full px-3 text-[12.5px] font-semibold" style={{ background: INK(0.06), color: INK(0.8) }}>{t('vip.confirm.back')}</button>
      </div>
      <Card className="px-3.5 py-3 text-[13px]" style={{ color: INK(0.75) }}>{isLiveReservation(res) ? k('unplaced') : k('over')}</Card>
      <Link to={vipHref(scope.prefix, 'reservations', eventId)} className="inline-flex h-10 w-full items-center justify-center rounded-[12px] text-[14px] font-semibold" style={{ background: INK(0.95), color: 'var(--sf-0a0a0c)' }}>{k('goPlace')}</Link>
    </div>
  );
}

