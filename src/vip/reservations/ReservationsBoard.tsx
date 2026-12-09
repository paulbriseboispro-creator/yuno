/**
 * Réservations : « Qui vient, où je les mets ? » — liste classée à gauche, plan à droite, fiche à droite du plan (au
 * téléphone : liste OU plan, fiche en feuille). Choisir une réservation à placer allume les tables qui lui conviennent ;
 * cliquer une table ouvre la double validation. Temps réel par useVipTonight.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { VipFloorPlan, VipPlanLegend } from '../shared/VipFloorPlan';
import { VipEmptyState, VipLoadError, VipShellSkeleton } from '../shared/VipPageShell';
import { useVipInvalidate } from '../lib/hooks';
import { tableNumber } from '../lib/plan';
import { groupReservations, sortReservations, tablesThatFit, fitsWell, onSiteDue, type ReservationSort } from '../lib/rules';
import { reservationAtTable, reservationNeedsAttention, tableState } from '../lib/states';
import { vipHref } from '../lib/routes';
import type { PlanTable, VipReservation, VipScope } from '../lib/types';
import { parseCombineReason } from './actions';
import { NewReservationDialog } from './NewReservationDialog';
import { PlaceConfirm, type PlaceMode } from './PlaceConfirm';
import { ReservationCard } from './ReservationCard';
import { ReservationDetail } from './ReservationDetail';
import { filterCounts, visibleReservations, type ResaFilter } from './rules';
import { useReservationsData } from './useReservationsData';
import { Bar, BORDER, Btn, CARD, GREEN, ink, Pill, SectionTitle, Stat, useMoney } from './ui';

type Filter = ResaFilter | 'preorders';
const FILTERS: Filter[] = ['all', 'to_place', 'requests', 'online', 'on_site', 'preorders', 'arrived', 'cancelled'];
const SORTS: ReservationSort[] = ['category', 'status', 'time'];
const SORT_KEY = 'yuno:vip:resa-sort';

function useWide(query = '(min-width: 1280px)') {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return wide;
}

interface PickState { mode: PlaceMode; resaId: string; wide: boolean }
interface ConfirmState { mode: PlaceMode; resaId: string; tableId: string }

export function ReservationsBoard({ scope, eventId }: { scope: VipScope; eventId: string }) {
  const { t } = useLanguage();
  const money = useMoney();
  const wide = useWide();
  const tablet = useWide('(min-width: 900px)');
  const invalidate = useVipInvalidate();
  const [params, setParams] = useSearchParams();
  const { tonight, data, details, plan, blockedIds, prices } = useReservationsData(eventId);

  const filter = (FILTERS.includes(params.get('filter') as Filter) ? params.get('filter') : 'all') as Filter;
  const setFilter = (f: Filter) => setParams((p) => { const n = new URLSearchParams(p); if (f === 'all') n.delete('filter'); else n.set('filter', f); return n; }, { replace: true });
  const selectedId = params.get('r');
  const select = useCallback((id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('r', id); else n.delete('r'); return n; }, { replace: true }), [setParams]);
  const [sort, setSortState] = useState<ReservationSort>(() => (SORTS.includes(localStorage.getItem(SORT_KEY) as ReservationSort) ? localStorage.getItem(SORT_KEY) as ReservationSort : 'category'));
  const setSort = (s: ReservationSort) => { setSortState(s); localStorage.setItem(SORT_KEY, s); };
  const [query, setQuery] = useState('');
  const [names, setNames] = useState(false);
  const [mobileView, setMobileView] = useState<'list' | 'plan'>('list');
  const [pick, setPick] = useState<PickState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [presetTable, setPresetTable] = useState<PlanTable | null>(null);
  // « + Nouvelle réservation » depuis la Vue d'ensemble : ?new=1 ouvre le formulaire une fois.
  useEffect(() => {
    if (params.get('new') !== '1') return;
    setNewOpen(true);
    setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n; }, { replace: true });
  }, [params, setParams]);

  const reservations = useMemo(() => data?.reservations ?? [], [data?.reservations]);
  const orders = useMemo(() => data?.orders ?? [], [data?.orders]);
  const requests = useMemo(() => data?.requests ?? [], [data?.requests]);
  const tablesById = useMemo(() => new Map(plan.tables.map((tb) => [tb.id, tb])), [plan.tables]);
  const catById = useMemo(() => new Map(prices.map((c) => [c.zone_id, c])), [prices]);
  const ctx = useMemo(() => ({ reservations, blockedIds }), [reservations, blockedIds]);
  const labelOf = useCallback((r: VipReservation) => (r.assigned_table_id ? (tablesById.get(r.assigned_table_id) ? tableNumber(tablesById.get(r.assigned_table_id)!) : '?') : null), [tablesById]);

  // Tables voisines tenues par un groupe (combinaison, posée comme un blocage de la soirée).
  const combined = useMemo(() => {
    const byResa = new Map<string, PlanTable[]>();
    const combineIds = new Set<string>();
    for (const b of data?.blocks ?? []) {
      const c = parseCombineReason(b.reason);
      const tb = tablesById.get(b.table_id);
      if (!c || !tb) continue;
      combineIds.add(b.table_id);
      const owner = reservations.find((r) => (r.short_name || r.full_name) === c.guest && labelOf(r) === c.table);
      if (owner) byResa.set(owner.id, [...(byResa.get(owner.id) ?? []), tb]);
    }
    return { byResa, combineIds };
  }, [data?.blocks, tablesById, reservations, labelOf]);

  const preorderIds = useMemo(() => new Set(orders.filter((o) => o.status === 'preorder').map((o) => o.reservation_id)), [orders]);
  const counts = useMemo(() => ({ ...filterCounts(reservations), preorders: reservations.filter((r) => preorderIds.has(r.id)).length }), [reservations, preorderIds]);
  const visible = useMemo(() => {
    if (filter === 'preorders') return reservations.filter((r) => preorderIds.has(r.id) && visibleReservations([r], 'all', query, labelOf).length > 0);
    return visibleReservations(reservations, filter, query, labelOf);
  }, [reservations, filter, query, labelOf, preorderIds]);
  const categoryOrder = useMemo(() => (data?.categories ?? []).map((c) => c.zone_id), [data?.categories]);
  const groups = useMemo(
    () => (sort === 'category' ? groupReservations(visible, categoryOrder) : [{ key: 'all', items: sortReservations(visible, sort, categoryOrder) }]),
    [visible, sort, categoryOrder],
  );

  const selected = reservations.find((r) => r.id === selectedId) ?? null;
  const pickResa = pick ? reservations.find((r) => r.id === pick.resaId) ?? null : null;
  const fits = useMemo(() => (pickResa ? tablesThatFit(pickResa, plan.tables, ctx) : []), [pickResa, plan.tables, ctx]);
  const highlight = useMemo(() => {
    if (!pick) return [];
    if (pick.mode === 'combine' || pick.wide) return fits.map((f) => f.table.id);
    return fits.filter(fitsWell).map((f) => f.table.id);
  }, [pick, fits]);
  const freeTables = useMemo(() => plan.tables.filter((tb) => tableState(tb, ctx) === 'free'), [plan.tables, ctx]);

  // Choisir une réservation à placer = entrer directement dans le choix de la table.
  const onSelect = (r: VipReservation) => {
    select(r.id);
    setPick(r.assigned_table_id || !['paid', 'confirmed'].includes(r.status) || r.vip_status !== 'waiting' ? null : { mode: 'place', resaId: r.id, wide: false });
  };

  const onTableClick = (tb: PlanTable) => {
    if (pick) {
      const st = tableState(tb, ctx);
      if (st !== 'free' && !(st === 'blocked' && !combined.combineIds.has(tb.id) && pick.mode !== 'combine')) {
        toast.error(t('vip.err.table_taken'));
        return;
      }
      setConfirm({ mode: pick.mode, resaId: pick.resaId, tableId: tb.id });
      return;
    }
    const r = reservationAtTable(tb.id, reservations);
    if (r) { select(r.id); if (!tablet) setMobileView('list'); }
    else if (freeTables.some((f) => f.id === tb.id)) { setPresetTable(tb); setNewOpen(true); }
  };

  const confirmResa = confirm ? reservations.find((r) => r.id === confirm.resaId) ?? null : null;
  const confirmTable = confirm ? tablesById.get(confirm.tableId) ?? null : null;

  if (tonight.isLoading) return <VipShellSkeleton />;
  if (tonight.isError || !data) return <VipLoadError onRetry={() => tonight.refetch()} />;

  const f = data.figures;
  const tz = data.event.timezone;

  const stats = (
    <div className="flex flex-wrap items-stretch overflow-hidden rounded-[18px]" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
      <Stat label={t('vip.reservations.stat.taken')} value={f.tables_taken} sub={`/${f.tables_total}`} />
      <Stat label={t('vip.reservations.stat.expected')} value={f.expected} />
      {data.money_visible && f.paid_online !== null && <Stat label={t('vip.reservations.stat.paidOnline')} value={money(f.paid_online)} />}
      {data.money_visible && f.on_site_due !== null && <Stat label={t('vip.reservations.stat.dueOnSite')} value={money(f.on_site_due)} />}
      <div className="ml-auto flex flex-wrap items-center gap-2 px-4 py-3">
        {f.by_category.filter((c) => c.tables > 0).map((c) => (
          <div key={c.zone_id} className="min-w-[78px] rounded-[10px] px-2.5 py-1.5 text-[12px]" style={{ border: `1px solid ${BORDER}`, color: ink(0.7) }}>
            {c.name} <b style={{ color: ink(0.95) }}>{c.taken}/{c.tables}</b>
            <Bar ratio={c.taken / c.tables} color={GREEN} />
          </div>
        ))}
      </div>
    </div>
  );

  const list = (
    <div className="space-y-2.5">
      <Btn tone="primary" className="w-full" onClick={() => { setPresetTable(null); setNewOpen(true); }}>+ {t('vip.reservations.new.title')}</Btn>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: ink(0.4) }} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('vip.reservations.search')} aria-label={t('vip.reservations.search')}
          className="h-10 w-full rounded-[12px] pl-9 pr-3 text-[14px] outline-none" style={{ background: CARD, border: `1px solid ${BORDER}`, color: ink(0.95) }} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.filter((x) => x === 'all' || x === filter || counts[x] > 0).map((x) => (
          <Pill key={x} active={filter === x} onClick={() => setFilter(x)} count={x === 'all' ? undefined : counts[x]}>{t(`vip.reservations.filter.${x}`)}</Pill>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[12px]" style={{ color: ink(0.5) }}>{t('vip.reservations.sortBy')}</span>
        {SORTS.map((s) => <Pill key={s} active={sort === s} onClick={() => setSort(s)}>{t(`vip.reservations.sort.${s}`)}</Pill>)}
      </div>
      {visible.length === 0 ? (
        <p className="rounded-[14px] px-3 py-6 text-center text-[13px]" style={{ color: ink(0.5), border: `1px dashed ${BORDER}` }}>
          {reservations.length === 0 ? t('vip.reservations.emptyNight') : t('vip.reservations.emptyFilter')}
        </p>
      ) : groups.map((g) => {
        const cat = catById.get(g.key);
        const fig = f.by_category.find((c) => c.zone_id === g.key);
        return (
          <div key={g.key}>
            {sort === 'category' && (
              <SectionTitle right={g.key === 'to_place' ? g.items.length : fig ? t('vip.reservations.groupTables').replace('{taken}', String(fig.taken)).replace('{total}', String(fig.tables)) : g.items.length}>
                {cat && <span className="h-2 w-2 rounded-full" style={{ background: cat.color }} />}
                {g.key === 'to_place' ? t('vip.stage.to_place') : cat?.name ?? t('vip.reservations.noCategory')}
              </SectionTitle>
            )}
            {g.items.map((r) => (
              <ReservationCard key={r.id} r={r} tableLabel={labelOf(r)} category={catById.get(r.zone_id ?? '') ?? null}
                selected={r.id === selectedId} attention={reservationNeedsAttention(r.id, orders, requests)}
                combinedLabels={(combined.byResa.get(r.id) ?? []).map(tableNumber)} moneyVisible={data.money_visible}
                onClick={() => { onSelect(r); if (!tablet && !r.assigned_table_id) setMobileView('plan'); }} />
            ))}
          </div>
        );
      })}
    </div>
  );

  const pickBanner = pick && pickResa && (
    <div className="absolute left-1/2 top-3 z-10 flex max-w-[92%] -translate-x-1/2 flex-wrap items-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold"
      style={{ background: 'rgba(28,28,32,0.95)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.14)' }}>
      <span>{t(`vip.reservations.pick.${pick.mode}`).replace('{cat}', catById.get(pickResa.zone_id ?? '')?.name ?? '').replace('{name}', pickResa.short_name || pickResa.full_name || '').replace('{n}', String(pickResa.guest_count ?? 1))}</span>
      {pick.mode !== 'combine' && !pick.wide && <button type="button" onClick={() => setPick({ ...pick, wide: true })} className="font-medium underline" style={{ color: 'rgba(255,255,255,0.75)' }}>{t('vip.reservations.pick.otherCategory')}</button>}
      <button type="button" onClick={() => setPick(null)} style={{ color: 'rgba(255,255,255,0.55)' }}>{t('vip.reservations.pick.cancel')}</button>
    </div>
  );

  const planBox = (
    <div className="relative">
      {plan.tables.length === 0 ? (
        <VipEmptyState title={t('vip.plan.empty')} body={t('vip.reservations.noPlanBody')}
          action={<a href={vipHref(scope.prefix, 'plan', eventId)} className="inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold" style={{ background: ink(0.95), color: 'var(--sf-0a0a0c)' }}>{t('vip.plan.emptyCta')}</a>} />
      ) : (
        <VipFloorPlan layout={data.plan?.layout ?? null} categories={data.categories} reservations={reservations} orders={orders} requests={requests}
          blockedIds={blockedIds} showNames={names} mode={pick ? 'pick' : 'view'} highlightIds={highlight}
          selectedId={selected?.assigned_table_id ?? null} onTableClick={onTableClick}
          backgroundUrl={data.plan?.background_image_url ?? null}
          height={wide ? 'calc(100vh - 300px)' : tablet ? '62vh' : '68vh'} className="rounded-[18px]"
          overlay={<>
            {pickBanner}
            {!pick && <button type="button" onClick={() => setNames(!names)} className="absolute right-3 top-3 rounded-[10px] px-3 py-1.5 text-[12.5px] font-semibold"
              style={{ background: 'rgba(20,20,22,0.92)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.12)' }}>{t(names ? 'vip.plan.hideNames' : 'vip.plan.showNames')}</button>}
            <VipPlanLegend className="absolute bottom-3 left-3" />
          </>} />
      )}
    </div>
  );

  const detail = selected && (
    <ReservationDetail
      eventId={eventId} timezone={tz} r={selected} detail={details?.get(selected.id)}
      table={selected.assigned_table_id ? tablesById.get(selected.assigned_table_id) ?? null : null}
      requestedTable={selected.requested_table_id ? tablesById.get(selected.requested_table_id) ?? null : null}
      combined={combined.byResa.get(selected.id) ?? []}
      category={catById.get(selected.zone_id ?? '') ?? null}
      orders={orders.filter((o) => o.reservation_id === selected.id)}
      activity={data.activity.filter((a) => a.reservation_id === selected.id)}
      freeOfCategory={freeTables.filter((tb) => tb.zoneId === selected.zone_id)}
      moneyVisible={data.money_visible} version={tonight.dataUpdatedAt}
      onClose={() => { select(null); setPick(null); }}
      onPick={(mode) => { setPick({ mode, resaId: selected.id, wide: false }); if (!tablet) setMobileView('plan'); }}
      onChooseTable={(tb, mode) => setConfirm({ mode, resaId: selected.id, tableId: tb.id })}
      onChanged={() => { setPick(null); invalidate(); }}
    />
  );

  return (
    <div className="space-y-3">
      {stats}
      {!tablet && (
        <div className="flex gap-1.5">
          <Pill active={mobileView === 'list'} onClick={() => setMobileView('list')}>{t('vip.reservations.view.list')}</Pill>
          <Pill active={mobileView === 'plan'} onClick={() => setMobileView('plan')}>{t('vip.reservations.view.plan')}</Pill>
        </div>
      )}
      <div className={tablet ? `grid items-start gap-3 ${wide && selected ? 'grid-cols-[300px_minmax(0,1fr)_340px]' : 'grid-cols-[300px_minmax(0,1fr)]'}` : ''}>
        {(tablet || mobileView === 'list') && <div className={tablet ? 'max-h-[calc(100vh-230px)] overflow-y-auto pr-1' : ''}>{list}</div>}
        {(tablet || mobileView === 'plan') && planBox}
        {wide && selected && <aside className="max-h-[calc(100vh-230px)] overflow-y-auto rounded-[18px] p-4" style={{ background: CARD, border: `1px solid ${BORDER}` }}>{detail}</aside>}
      </div>
      <p className="text-[12px]" style={{ color: ink(0.45) }}>{t('vip.reservations.footer')}</p>

      {!wide && (
        <Drawer open={!!selected && !pick && !confirm} onOpenChange={(o) => { if (!o) select(null); }}>
          <DrawerContent className="max-h-[92vh]">
            <DrawerTitle className="sr-only">{selected?.full_name ?? ''}</DrawerTitle>
            <DrawerDescription className="sr-only">{t('vip.page.reservations')}</DrawerDescription>
            <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6 pt-2">{detail}</div>
          </DrawerContent>
        </Drawer>
      )}

      {confirm && confirmResa && confirmTable && (
        <PlaceConfirm open onOpenChange={(o) => { if (!o) setConfirm(null); }} mode={confirm.mode} eventId={eventId}
          reservation={confirmResa} table={confirmTable}
          currentTable={confirmResa.assigned_table_id ? tablesById.get(confirmResa.assigned_table_id) ?? null : null}
          categories={prices} blockedIds={blockedIds} moneyVisible={data.money_visible}
          onSiteDue={confirmResa.payment_mode === 'online' ? onSiteDue(confirmResa.total_price, confirmResa.deposit) : confirmResa.total_price}
          onFailed={() => invalidate()}
          onDone={(out) => {
            const name = confirmResa.short_name || confirmResa.full_name || '';
            toast.success(t(confirm.mode === 'combine' ? 'vip.reservations.toast.combined' : 'vip.reservations.toast.placed').replace('{name}', name).replace('{table}', tableNumber(confirmTable)));
            if (out.emailFailed) toast.warning(t('vip.reservations.toast.emailFailed'));
            if (out.noteFailed) toast.warning(t('vip.reservations.toast.noteFailed'));
            setPick(null);
            invalidate();
          }} />
      )}

      <NewReservationDialog open={newOpen} onOpenChange={setNewOpen} eventId={eventId} eventTitle={data.event.title}
        categories={prices.map((c) => ({ ...c, default_pack_id: data.categories.find((x) => x.zone_id === c.zone_id)?.default_pack_id ?? null }))}
        freeTables={freeTables} presetTable={presetTable}
        onCreated={(email) => {
          toast.success(t('vip.reservations.toast.created'));
          if (email === 'failed') toast.warning(t('vip.reservations.toast.emailFailed'));
          if (email === 'queued') toast.message(t('vip.reservations.toast.emailQueued'));
          invalidate();
        }} />
    </div>
  );
}
