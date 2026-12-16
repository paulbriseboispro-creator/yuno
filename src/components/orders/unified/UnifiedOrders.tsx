/**
 * Commandes : une seule liste pour les billets, les tables VIP et la guest
 * list. Quatre chiffres recalculés sur la sélection, des filtres, un tableau,
 * et un tiroir par commande (détail puis remboursement).
 * Maquette validée : docs/audit/2026-12-15-v1-console/maquettes/ventes.html.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';
import { History, Search } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDashboardMode } from '@/contexts/DashboardModeContext';
import { useCanRefund } from '@/hooks/useCanRefund';
import { useNumberFormat, pctFmt } from '@/components/analytics/kitFormat';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { SaleSourceChip } from '@/components/orders/SaleSource';
import {
  DEFAULT_FILTERS, eventOptions, filterOrders, mergeOrders, ordersHeadline, statusOptionsFor, tabFromType, typeFromTab,
  type OrderFilters, type SortKey, type TypeFilter, type UnifiedOrder,
} from '@/lib/unifiedOrders';
import { ORDERS_SOURCE_CAP, useUnifiedOrders } from './useUnifiedOrders';
import { OrderDrawer } from './OrderDrawer';
import { ExportMenu } from './ExportMenu';
import { KIND_KEY, TYPE_FILTER_KEY, entryTypeLabelKey, statusLabelKey } from './labels';
import { AMBER, BORDER, Btn, Card, F_BORDER, INNER_BG, PillButton, SelectField, StatusTag, T1, T2, T3 } from './ui';

const PAGE = 100;
const TYPES: TypeFilter[] = ['all', 'ticket', 'table', 'guestlist'];

export function UnifiedOrders({ venueId, eventIds, showTitle }: {
  /** Portée club / manager. */
  venueId?: string | null;
  /** Portée organisateur (défini, même vide). */
  eventIds?: string[];
  /** La Console Organisateur n'a pas d'OwnerHeader : la page porte son titre. */
  showTitle: boolean;
}) {
  const { t, language } = useLanguage();
  const { eur, n, locale } = useNumberFormat();
  const { basePath } = useDashboardMode();
  const canRefund = useCanRefund();
  const dateLocale = language === 'fr' ? fr : language === 'es' ? es : enUS;
  const [searchParams, setSearchParams] = useSearchParams();

  const scope = useMemo(() => (eventIds !== undefined ? { eventIds } : { venueId: venueId ?? null }), [venueId, eventIds]);
  const data = useUnifiedOrders(scope, eventIds !== undefined || !!venueId);
  const all = useMemo(() => mergeOrders(data.tickets, data.tables, data.guests), [data.tickets, data.tables, data.guests]);

  // ── Filtres : le type suit l'ancienne adresse `?tab=` ───────────────────
  const tabType = typeFromTab(searchParams.get('tab'));
  const [filters, setFilters] = useState<OrderFilters>({ ...DEFAULT_FILTERS, type: tabType ?? 'all' });
  useEffect(() => {
    if (tabType) setFilters((f) => (f.type === tabType ? f : { ...f, type: tabType, status: 'all', entryType: 'all' }));
  }, [tabType]);

  const setType = (type: TypeFilter) => {
    setFilters((f) => ({
      ...f, type, entryType: 'all',
      status: f.status !== 'all' && !statusOptionsFor(type).includes(f.status) ? 'all' : f.status,
    }));
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      const tab = tabFromType(type);
      if (tab) next.set('tab', tab); else next.delete('tab');
      return next;
    }, { replace: true });
  };

  const rows = useMemo(() => filterOrders(all, filters, language), [all, filters, language]);
  const head = useMemo(() => ordersHeadline(rows), [rows]);
  const events = useMemo(() => eventOptions(all), [all]);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => { setLimit(PAGE); }, [filters]);

  // ── Tiroir : `?focus=<id>` (liens des notifications) l'ouvre ───────────
  const [openKey, setOpenKey] = useState<string | null>(null);
  const focusId = searchParams.get('focus');
  const lastFocus = useRef<string | null>(null);
  const focusFetched = useRef<string | null>(null);
  const { loading: dataLoading, fetchOne } = data;
  useEffect(() => {
    if (!focusId || lastFocus.current === focusId) return;
    const match = all.find((o) => o.id === focusId);
    if (match) { setOpenKey(match.key); lastFocus.current = focusId; return; }
    // Pas dans les pages déjà chargées (commande plus ancienne) : on la lit par
    // son id, dans la même portée ; une fois ajoutée, cet effet l'ouvre.
    if (dataLoading || focusFetched.current === focusId) return;
    focusFetched.current = focusId;
    void fetchOne(focusId);
  }, [focusId, all, dataLoading, fetchOne]);
  const openOrder = openKey ? all.find((o) => o.key === openKey) ?? null : null;

  const closeDrawer = useCallback(() => {
    setOpenKey(null);
    if (searchParams.get('focus')) {
      setSearchParams((prev) => { const next = new URLSearchParams(prev); next.delete('focus'); return next; }, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  if (data.loading) return <OwnerPageSkeleton variant="list" />;

  // Aucune des trois lectures n'a abouti : on le dit, avec « Réessayer », au
  // lieu d'un « Aucune commande » qui mentirait.
  if (data.failedAll) {
    return (
      <div className="w-full">
        {showTitle && <h1 className="mb-[18px]" style={{ color: T1, fontSize: 18, fontWeight: 650, letterSpacing: '-0.01em' }}>{t('owner.ordersManagement')}</h1>}
        <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p style={{ color: T2, fontSize: 13 }}>{t('ord.loadFailed')}</p>
          <Btn onClick={() => { void data.reload(); }}>{t('common.retry')}</Btn>
        </Card>
      </div>
    );
  }

  const glMode = filters.type === 'guestlist';
  const kpis: { label: string; value: string; small: string }[] = glMode
    ? [
      { label: t('owner.gl.signups'), value: n(head.glSignups), small: t('ord.k.onSelection') },
      { label: t('owner.gl.checkedIn'), value: n(head.glEntered), small: t('ord.k.enteredSmall') },
      { label: t('owner.gl.showRate'), value: pctFmt(head.glShowRate, locale), small: t('ord.k.showRateSmall') },
      { label: t('ord.k.cancelled'), value: n(head.glCancelled), small: t('ord.k.onSelection') },
    ]
    : [
      { label: t('ord.k.orders'), value: n(head.orders), small: t('ord.k.onSelection') },
      { label: t('ord.k.people'), value: n(head.people), small: t('ord.k.peopleSmall') },
      { label: t('ord.k.sales'), value: eur(head.revenue), small: t('ord.k.salesSmall') },
      { label: t('ord.k.refunded'), value: eur(head.refunded), small: t(head.refundCount === 1 ? 'ord.k.refundOne' : 'ord.k.refundMany').replace('{n}', n(head.refundCount)) },
    ];
  // Tant que les commandes plus anciennes arrivent, les chiffres ne portent que
  // sur ce qui est chargé : ils le disent au lieu de se présenter comme des totaux.
  const partialNote = data.progress.complete ? null : t('ord.k.partial').replace('{n}', n(data.progress.loaded));
  const shownKpis = partialNote ? kpis.map((k) => ({ ...k, small: partialNote })) : kpis;

  const typeLine = (o: UnifiedOrder) => {
    if (o.ticket) return `${o.ticket.quantity} × ${o.ticket.roundName}${o.ticket.ticketType === 'vip' ? ' · VIP' : ''}`;
    if (o.table) return [o.table.zoneName, o.table.guestCount ? `${o.table.guestCount} ${t('owner.guests')}` : null].filter(Boolean).join(' · ') || t('owner.vipTable');
    if (o.guest) return `${o.guest.partLabel} · ${t(entryTypeLabelKey(o.guest.entryType))}`;
    return '';
  };
  const when = (iso: string) => format(new Date(iso), 'd MMM HH:mm', { locale: dateLocale });
  const eventWhen = (iso: string) => format(new Date(iso), 'd MMM', { locale: dateLocale });

  return (
    <div className="w-full">
      {/* En-tête : phrase, historique des remboursements, exports */}
      <div className="mb-[18px] flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {showTitle && <h1 style={{ color: T1, fontSize: 18, fontWeight: 650, letterSpacing: '-0.01em' }}>{t('owner.ordersManagement')}</h1>}
          <p style={{ color: T2, fontSize: 14, marginTop: showTitle ? 3 : 0 }}>{t('ord.sub')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRefund && (
            <Link to={`${basePath}/refunds`} className="inline-flex items-center gap-1.5 rounded-[12px] px-[15px] py-[9px] text-[13.5px] font-semibold whitespace-nowrap"
              style={{ border: '1px solid rgb(var(--ink)/0.12)', color: T1 }}>
              <History className="h-4 w-4" />{t('ord.refundHistory')}
            </Link>
          )}
          <ExportMenu
            tickets={data.tickets}
            tables={data.tables}
            guests={data.guests}
            venueId={eventIds !== undefined ? null : venueId ?? null}
            preferredEventId={filters.eventId !== 'all' ? filters.eventId : null}
          />
        </div>
      </div>

      {/* Quatre chiffres, recalculés sur la sélection */}
      <div className="mb-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {shownKpis.map((k) => (
          <Card key={k.label} className="px-[18px] py-4">
            <span style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{k.label}</span>
            <span className="mt-1.5 block tabular-nums leading-none" style={{ color: T1, fontSize: 28, fontWeight: 640, letterSpacing: '-0.02em' }}>{k.value}</span>
            <small className="mt-1.5 block" style={{ color: T2, fontSize: 12.5 }}>{k.small}</small>
          </Card>
        ))}
      </div>

      {data.failed && <p className="mb-3 text-[12.5px]" style={{ color: AMBER }}>{t('ord.loadPartial')}</p>}
      {!data.progress.complete && (
        data.moreFailed ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px]" style={{ color: AMBER }}>
            <span>{t('ord.loadingOlderFailed').replace('{n}', n(data.progress.loaded))}</span>
            <button type="button" onClick={data.resumeMore} className="font-semibold underline underline-offset-2" style={{ color: T1 }}>{t('common.retry')}</button>
          </div>
        ) : (
          <p className="mb-3 text-[12.5px]" style={{ color: T3 }} role="status" aria-live="polite">
            {t('ord.loadingOlder').replace('{n}', n(data.progress.loaded))}
          </p>
        )
      )}
      {data.capped && <p className="mb-3 text-[12.5px]" style={{ color: T2 }}>{t('ord.capped').replace('{n}', n(ORDERS_SOURCE_CAP))}</p>}

      <Card>
        {/* Filtres */}
        <div className="flex flex-wrap items-center gap-2 px-4 py-3.5" style={{ borderBottom: `1px solid ${F_BORDER}` }}>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('ord.filter.type')}>
            {TYPES.map((ty) => (
              <PillButton key={ty} on={filters.type === ty} onClick={() => setType(ty)}>{t(TYPE_FILTER_KEY[ty])}</PillButton>
            ))}
          </div>
          <span className="hidden flex-1 lg:block" />
          <SelectField aria-label={t('ord.filter.event')} value={filters.eventId} onChange={(e) => setFilters((f) => ({ ...f, eventId: e.target.value }))} className="min-w-[160px] max-w-full sm:max-w-[260px]">
            <option value="all">{t('ord.filter.allEvents')}</option>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title} · {eventWhen(ev.startAt)}</option>)}
          </SelectField>
          <SelectField aria-label={t('ord.filter.status')} value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as OrderFilters['status'] }))}>
            <option value="all">{t('owner.allStatuses')}</option>
            {statusOptionsFor(filters.type).map((s) => (
              <option key={s} value={s}>{t(statusLabelKey(s, filters.type === 'guestlist' ? 'guestlist' : undefined))}</option>
            ))}
          </SelectField>
          {glMode && (
            <SelectField aria-label={t('ord.filter.entryType')} value={filters.entryType} onChange={(e) => setFilters((f) => ({ ...f, entryType: e.target.value }))}>
              <option value="all">{t('owner.gl.allTypes')}</option>
              <option value="normal">{t('owner.gl.type.normal')}</option>
              <option value="drink">{t('owner.gl.type.drink')}</option>
              <option value="table">{t('owner.gl.type.table')}</option>
            </SelectField>
          )}
          <SelectField aria-label={t('ord.filter.sort')} value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as SortKey }))}>
            <option value="date">{t('owner.sortByDate')}</option>
            <option value="amount">{t('owner.sortByPrice')}</option>
            <option value="name">{t('owner.gl.sortByName')}</option>
          </SelectField>
          <div className="relative w-full sm:w-[260px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: T3 }} />
            <input
              type="search"
              value={filters.q}
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
              placeholder={t('ord.searchPlaceholder')}
              aria-label={t('ord.searchPlaceholder')}
              className="w-full rounded-[12px] py-2 pl-9 pr-3 text-[13px]"
              style={{ background: INNER_BG, border: '1px solid rgb(var(--ink)/0.1)', color: T1, outline: 'none' }}
            />
          </div>
        </div>

        {/* Le tableau */}
        {rows.length === 0 ? (
          <p className="px-4 py-16 text-center text-[13px]" style={{ color: T3 }}>{t(all.length === 0 ? 'ord.empty' : 'ord.emptyFiltered')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr>
                  {[
                    [t('owner.th.client'), ''],
                    [t('ord.th.type'), 'hidden sm:table-cell'],
                    [t('owner.th.event'), 'hidden md:table-cell'],
                    [t('ord.th.source'), 'hidden lg:table-cell'],
                    [t('owner.th.status'), ''],
                    [t('ord.th.amount'), 'text-right'],
                    [t('ord.th.date'), 'hidden md:table-cell text-right'],
                  ].map(([h, cls], i) => (
                    <th key={i} className={`whitespace-nowrap px-4 py-3 text-left ${cls}`} style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((o) => {
                  const partial = o.refunded > 0 && o.status !== 'refunded' ? t('ord.partialRefund').replace('{amount}', eur(o.refunded)) : undefined;
                  return (
                    <tr
                      key={o.key}
                      // Clic n'importe où sur la ligne (souris) ; au clavier et pour un
                      // lecteur d'écran, c'est le bouton du nom qui ouvre la commande.
                      onClick={() => setOpenKey(o.key)}
                      className="cursor-pointer transition-colors hover:bg-[rgb(var(--ink)/0.03)] focus-within:bg-[rgb(var(--ink)/0.05)]"
                    >
                      <td className="max-w-[260px] px-4 py-[15px] align-middle" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setOpenKey(o.key); }}
                          aria-label={`${o.name} · ${t(KIND_KEY[o.kind])}`}
                          className="block max-w-full truncate rounded text-left font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--ink)/0.3)]"
                          style={{ color: T1 }}
                        >
                          {o.name}
                        </button>
                        <span className="block truncate text-[12.5px]" style={{ color: T2 }}>{o.email}</span>
                        {/* Téléphone : les colonnes secondaires se replient sous le nom. */}
                        <span className="mt-1 block truncate text-[12.5px] sm:hidden" style={{ color: T2 }}>{t(KIND_KEY[o.kind])} · {typeLine(o)}</span>
                        <span className="block truncate text-[12px] md:hidden" style={{ color: T3 }}>{o.eventTitle} · {when(o.createdAt)}</span>
                        <span className="mt-1 inline-block lg:hidden"><SaleSourceChip channel={o.sourceChannel} label={o.sourceLabel} /></span>
                      </td>
                      <td className="hidden max-w-[240px] px-4 py-[15px] align-middle sm:table-cell" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                        <span className="block font-semibold" style={{ color: T1 }}>{t(KIND_KEY[o.kind])}</span>
                        <small className="block truncate text-[12.5px]" style={{ color: T2 }}>{typeLine(o)}</small>
                      </td>
                      <td className="hidden max-w-[220px] px-4 py-[15px] align-middle md:table-cell" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                        <span className="block truncate" style={{ color: T1 }}>{o.eventTitle}</span>
                        <span className="block text-[12.5px]" style={{ color: T2 }}>{eventWhen(o.eventStartAt)}</span>
                      </td>
                      <td className="hidden px-4 py-[15px] align-middle lg:table-cell" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                        {o.sourceChannel && o.sourceChannel !== 'direct'
                          ? <SaleSourceChip channel={o.sourceChannel} label={o.sourceLabel} />
                          : <span className="text-[12.5px]" style={{ color: T3 }}>{t('ord.sourceUnknown')}</span>}
                      </td>
                      <td className="px-4 py-[15px] align-middle" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                        <StatusTag status={o.status} label={t(statusLabelKey(o.status, o.kind))} partial={partial} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-[15px] text-right align-middle tabular-nums" style={{ borderTop: `1px solid ${F_BORDER}`, color: T1, fontWeight: 640 }}>
                        {o.amount === null ? <span style={{ color: T3, fontWeight: 400 }}>{t('ord.free')}</span> : eur(o.amount)}
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-[15px] text-right align-middle md:table-cell" style={{ borderTop: `1px solid ${F_BORDER}`, color: T2 }}>
                        {when(o.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > limit && (
          <div className="flex justify-center px-4 py-3.5" style={{ borderTop: `1px solid ${BORDER}` }}>
            <Btn tone="ghost" onClick={() => setLimit((l) => l + PAGE)}>
              {t('ord.showMore').replace('{n}', n(rows.length - limit))}
            </Btn>
          </div>
        )}
      </Card>

      <OrderDrawer
        order={openOrder}
        onClose={closeDrawer}
        // Relire CETTE vente (pas toute la liste) : le défilement, les filtres et
        // le tiroir restent en place.
        onRefunded={() => { if (openOrder) void data.fetchOne(openOrder.id, openOrder.kind); }}
        onEmailFixed={(o, email) => { if (o.ticket) data.patchTicketEmail(o.ticket.id, email); }}
      />
    </div>
  );
}
