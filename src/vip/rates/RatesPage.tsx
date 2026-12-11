/**
 * Tables et tarifs : le pro règle UNE fois ses catégories, puis ouvre ses soirées (maquette console-vip-v2, page « rates »).
 * Club et manager : catégories du club, toutes ses soirées à venir. Organisateur sans club : catégories de la soirée
 * choisie (event-scopées), avec la possibilité de repartir de celles d'une soirée précédente.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { VipPageShell } from '../shared/VipPageShell';
import { VipEventPicker } from '../shared/VipEventPicker';
import { VipLoadError } from '../shared/VipPageShell';
import { useVipCategories, useVipEvents, useVipInvalidate, useVipSelectedEvent } from '../lib/hooks';
import { vipRpc } from '../lib/rpc';
import { vipHref } from '../lib/routes';
import type { VipCategory, VipScope } from '../lib/types';
import { VipConfirm } from '../shared/VipConfirm';
import { Skeleton } from '@/components/ui/skeleton';
import { CATEGORY_COLORS, CategoryCard } from './CategoryCard';
import { EventsRates } from './EventsRates';
import { CategoryOrder } from './CategoryOrder';
import { ClientPickSetting } from './ClientPickSetting';
import { useEventHasClub } from './useEventHost';
import { VButton, VCard, VHeading } from './ui';

export default function RatesPage() {
  return <VipPageShell page="rates">{({ scope }) => <RatesBody scope={scope} />}</VipPageShell>;
}

function RatesBody({ scope }: { scope: VipScope }) {
  const { t } = useLanguage();
  const orga = !scope.venueId;
  const eventsQuery = useVipEvents(scope, { includeClosed: true });
  const events = eventsQuery.data ?? [];
  const [eventId, setEventId] = useVipSelectedEvent(eventsQuery.data);
  const hasClub = useEventHasClub(eventId, orga);
  const cats = useVipCategories(scope, orga && !hasClub.data ? eventId : null);
  // Soirée d'organisateur dans un club : les catégories du CLUB, en lecture (`read_only`, passe 4 du socle).
  const clubCats = useVipCategories(scope, orga && hasClub.data ? eventId : null);
  const [adding, setAdding] = useState(false);
  const [copyFrom, setCopyFrom] = useState(false);
  const list = useMemo(() => (cats.data ?? []).filter((c) => c.is_active), [cats.data]);

  if (orga && eventId && hasClub.data) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end"><VipEventPicker events={events} value={eventId} onChange={setEventId} /></div>
        <VCard className="px-6 py-12 text-center">
          <h2 className="text-[16px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t('vip.rates.club.title')}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.rates.club.body')}</p>
          {(clubCats.data ?? []).filter((c) => c.is_active).length > 0 && (
            <div className="mx-auto mt-5 flex max-w-lg flex-wrap justify-center gap-2">
              {(clubCats.data ?? []).filter((c) => c.is_active).map((c) => (
                <span key={c.zone_id} className="inline-flex items-center gap-2 rounded-[10px] px-3 py-1.5 text-[13px]" style={{ background: 'rgb(var(--ink)/0.05)', border: '1px solid rgb(var(--ink)/0.08)', color: 'rgb(var(--ink)/0.85)' }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: c.color ?? 'rgb(var(--ink)/0.4)' }} />
                  <b className="font-semibold">{c.name}</b>
                  <span style={{ color: 'rgb(var(--ink)/0.55)' }}>{c.price != null ? `${c.price} €` : ''} · {c.capacity}</span>
                </span>
              ))}
            </div>
          )}
        </VCard>
      </div>
    );
  }
  if (eventsQuery.isError || cats.isError) return <VipLoadError onRetry={() => { eventsQuery.refetch(); cats.refetch(); }} />;
  if (eventsQuery.isLoading || (cats.isLoading && (!orga || !!eventId)) || (orga && !!eventId && hasClub.isLoading)) return <div className="space-y-3"><Skeleton className="h-64 rounded-[18px]" /><Skeleton className="h-40 rounded-[18px]" /></div>;
  if (orga && events.length === 0) {
    return (
      <VCard className="px-6 py-14 text-center">
        <h2 className="text-[16px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t('vip.rates.noEvent.title')}</h2>
        <p className="mx-auto mt-1.5 max-w-md text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.rates.noEvent.body')}</p>
        <Link to={`${scope.prefix}/events`} className="mt-5 inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold" style={{ background: 'rgb(var(--ink)/0.95)', color: 'var(--sf-0a0a0c)' }}>{t('vip.rates.noEvent.cta')}</Link>
      </VCard>
    );
  }

  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <VHeading title={t('vip.rates.cats.title')} lead={t(orga ? 'vip.rates.cats.leadOrga' : 'vip.rates.cats.lead')}
          right={orga ? <VipEventPicker events={events} value={eventId} onChange={setEventId} /> : undefined} />
        {list.length === 0 && !adding && (
          <VCard className="px-6 py-10 text-center">
            <h3 className="text-[15px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t('vip.rates.cats.empty.title')}</h3>
            <p className="mx-auto mt-1 max-w-md text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.rates.cats.empty.body')}</p>
          </VCard>
        )}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => <CategoryCard key={`${c.zone_id}:${c.price}:${c.name}:${c.capacity}:${c.payment_mode}:${c.deposit}`} scope={scope} eventId={eventId} category={c} />)}
          {adding && (
            <CategoryCard scope={scope} eventId={eventId} category={null} nextColor={CATEGORY_COLORS[list.length % CATEGORY_COLORS.length]} onDone={() => setAdding(false)} />
          )}
        </div>
        <CategoryOrder scope={scope} eventId={eventId} categories={list} />
        <div className="flex flex-wrap gap-2">
          {!adding && <VButton small onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" />{t('vip.rates.cats.new')}</VButton>}
          {orga && eventId && list.length === 0 && events.length > 1 && <VButton small onClick={() => setCopyFrom(true)}>{t('vip.rates.copy.button')}</VButton>}
          {list.length > 0 && (
            <Link to={vipHref(scope.prefix, 'plan', eventId)} className="inline-flex h-9 items-center px-2 text-[13px] underline-offset-2 hover:underline" style={{ color: 'rgb(var(--ink)/0.6)' }}>{t('vip.rates.cats.toPlan')}</Link>
          )}
        </div>
      </section>

      <ClientPickSetting scope={scope} eventId={orga ? eventId : null} />

      <section className="space-y-3">
        <VHeading title={t('vip.rates.events.title')} lead={t('vip.rates.events.lead')} />
        <EventsRates scope={scope} events={events} categories={list} onlyEventId={orga ? eventId : null} />
      </section>

      {copyFrom && eventId && <CopyCategories scope={scope} targetEvent={eventId} events={events.filter((e) => e.id !== eventId)} onClose={() => setCopyFrom(false)} />}
    </div>
  );
}

/** Organisateur : repartir des catégories d'une soirée précédente (une catégorie recopiée par vip_save_category). */
function CopyCategories({ scope, targetEvent, events, onClose }: { scope: VipScope; targetEvent: string; events: { id: string; title: string; startAt: string }[]; onClose: () => void }) {
  const { t, language } = useLanguage();
  const invalidate = useVipInvalidate();
  const [source, setSource] = useState<string>(events[0]?.id ?? '');
  const [preview, setPreview] = useState<VipCategory[] | null>(null);
  const fmt = (iso: string) => new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso));
  const load = async (id: string) => {
    setSource(id);
    try { setPreview((await vipRpc<VipCategory[]>('vip_categories', { p_venue_id: null, p_event_id: id })).filter((c) => c.is_active)); }
    catch { setPreview([]); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (source) void load(source); }, []);
  const copy = async () => {
    for (const c of preview ?? []) {
      const pay = c.payment_mode === 'on_site' ? 'on_site' : (c.deposit ?? 0) > 0 ? 'deposit' : 'full';
      await vipRpc('vip_save_category', {
        p_venue_id: null, p_event_id: targetEvent, p_zone_id: null, p_name: c.name, p_color: c.color, p_capacity: c.capacity,
        p_price: c.price, p_payment: pay, p_deposit: pay === 'deposit' ? c.deposit : null, p_position: c.position,
      });
    }
    await invalidate();
    toast.success(t('vip.rates.copy.done'));
  };
  void scope;
  return (
    <VipConfirm open onOpenChange={(o) => !o && onClose()} title={t('vip.rates.copy.title')} description={t('vip.rates.copy.lead')}
      summary={(preview ?? []).map((c) => ({ label: c.name, value: `${c.price ?? 0} € · ${c.capacity}` }))}
      changes={[t('vip.rates.copy.changes')]} confirmLabel={t('vip.rates.copy.confirm')} confirmDisabled={!preview?.length} onConfirm={copy}>
      <select value={source} onChange={(e) => load(e.target.value)} className="h-10 w-full rounded-[10px] px-3 text-[14px]"
        style={{ background: 'rgb(var(--ink)/0.05)', color: 'rgb(var(--ink)/0.95)', border: '1px solid rgb(var(--ink)/0.1)' }} aria-label={t('vip.rates.copy.from')}>
        {events.map((e) => <option key={e.id} value={e.id}>{e.title} · {fmt(e.startAt)}</option>)}
      </select>
    </VipConfirm>
  );
}
