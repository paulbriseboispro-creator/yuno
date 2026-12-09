/**
 * Carte des bouteilles : bouteilles, prix, photos, visibles ou non (maquette console-vip-v2, page « menu »).
 * Club et manager : la carte du club. Organisateur sans club : la carte PROPRE à la soirée choisie (D8), qu'on peut
 * recopier depuis une soirée précédente. Rien n'est payé en ligne : précommande et commande à table se règlent au club.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/integrations/supabase/client';
import { Skeleton } from '@/components/ui/skeleton';
import { VipPageShell, VipLoadError } from '../shared/VipPageShell';
import { VipEventPicker } from '../shared/VipEventPicker';
import { VipConfirm } from '../shared/VipConfirm';
import { useVipEvents, useVipInvalidate, useVipMenuAdmin, useVipSelectedEvent } from '../lib/hooks';
import { vipRpc } from '../lib/rpc';
import type { VipMenuAdmin, VipScope } from '../lib/types';
import { VButton, VCard, VHeading } from '../rates/ui';
import { MenuSettings } from './MenuSettings';
import { BottleList } from './BottleList';
import { ClientPreview } from './ClientPreview';
import { insertBottle } from './menuWrites';
import { useEventHasClub } from '../rates/useEventHost';

export default function MenuPage() {
  return <VipPageShell page="menu">{({ scope }) => <MenuBody scope={scope} />}</VipPageShell>;
}

function useDisplayMode(venueId: string | null) {
  return useQuery({
    queryKey: ['vip', 'menu', 'display', venueId],
    enabled: !!venueId,
    staleTime: 30_000,
    queryFn: async (): Promise<'text' | 'visual'> => {
      const { data } = await supabase.from('venues').select('vip_menu_display_mode').eq('id', venueId as string).maybeSingle();
      return data?.vip_menu_display_mode === 'visual' ? 'visual' : 'text';
    },
  });
}

function MenuBody({ scope }: { scope: VipScope }) {
  const { t } = useLanguage();
  const orga = !scope.venueId;
  const eventsQuery = useVipEvents(scope, { includeClosed: true });
  const events = eventsQuery.data ?? [];
  const [eventId, setEventId] = useVipSelectedEvent(eventsQuery.data);
  const hasClub = useEventHasClub(eventId, orga);
  const menu = useVipMenuAdmin(scope, orga && !hasClub.data ? eventId : null);
  const display = useDisplayMode(scope.venueId);
  const [copyOpen, setCopyOpen] = useState(false);
  const version = useMemo(() => JSON.stringify((menu.data?.items ?? []).map((i) => [i.id, i.name, i.price, i.image_url, i.is_active, i.hidden_from_clients, i.category, i.position])) + JSON.stringify(menu.data?.settings), [menu.data]);

  if (orga && eventId && hasClub.data) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">{<VipEventPicker events={events} value={eventId} onChange={setEventId} />}</div>
        <VCard className="px-6 py-12 text-center">
          <h2 className="text-[16px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t('vip.menu.club.title')}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.menu.club.body')}</p>
        </VCard>
      </div>
    );
  }
  if (eventsQuery.isError || menu.isError) return <VipLoadError onRetry={() => { eventsQuery.refetch(); menu.refetch(); }} />;
  if (eventsQuery.isLoading || (menu.isLoading && (!orga || !!eventId)) || (orga && !!eventId && hasClub.isLoading)) return <div className="space-y-3"><Skeleton className="h-52 rounded-[18px]" /><Skeleton className="h-72 rounded-[18px]" /></div>;
  if (orga && (events.length === 0 || !eventId)) {
    return <VCard className="px-6 py-14 text-center"><h2 className="text-[16px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t('vip.rates.noEvent.title')}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.menu.noEvent.body')}</p></VCard>;
  }
  const data = menu.data as VipMenuAdmin;
  const picker = <VipEventPicker events={events} value={eventId} onChange={setEventId} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="space-y-5">
        {orga && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-lg text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.menu.orgaLead')}</p>{picker}
          </div>
        )}
        <MenuSettings scope={scope} eventId={eventId} settings={data.settings} displayMode={display.data ?? 'text'} />
        <VHeading title={t('vip.menu.bottles.title')} lead={t('vip.menu.bottles.lead')}
          right={orga && data.items.length === 0 && events.length > 1 ? <VButton small onClick={() => setCopyOpen(true)}>{t('vip.menu.copy.button')}</VButton> : undefined} />
        <BottleList scope={scope} eventId={eventId} items={data.items} />
      </div>
      <ClientPreview eventId={eventId} version={version} shown={data.settings.show_menu} displayMode={orga ? 'text' : (display.data ?? 'text')}
        right={orga ? undefined : picker} />
      {copyOpen && eventId && <CopyMenu scope={scope} targetEvent={eventId} events={events.filter((e) => e.id !== eventId)} onClose={() => setCopyOpen(false)} />}
    </div>
  );
}

/** Organisateur : repartir de la carte d'une soirée précédente (bouteilles, prix et photos recopiés). */
function CopyMenu({ scope, targetEvent, events, onClose }: { scope: VipScope; targetEvent: string; events: { id: string; title: string; startAt: string }[]; onClose: () => void }) {
  const { t, language } = useLanguage();
  const invalidate = useVipInvalidate();
  const [source, setSource] = useState(events[0]?.id ?? '');
  const from = useQuery({
    queryKey: ['vip', 'menu', 'copy', source], enabled: !!source,
    queryFn: () => vipRpc<VipMenuAdmin>('vip_menu_admin', { p_venue_id: null, p_event_id: source }),
  });
  const fmt = (iso: string) => new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso));
  const items = from.data?.items ?? [];
  const copy = async () => {
    let i = 0;
    for (const b of items) {
      await insertBottle(scope, targetEvent, {
        name: b.name, category: b.category, brand: b.brand, volume_cl: b.volume_cl, price: b.price, description: b.description,
        image_url: b.image_url, needs_mixer: b.needs_mixer, max_mixers: b.max_mixers, is_active: b.is_active, hidden_from_clients: b.hidden_from_clients,
      }, i++);
    }
    await invalidate();
    toast.success(t('vip.menu.copy.done'));
  };
  return (
    <VipConfirm open onOpenChange={(o) => !o && onClose()} title={t('vip.menu.copy.title')} description={t('vip.menu.copy.lead')}
      summary={[{ label: t('vip.menu.copy.count'), value: String(items.length), tone: 'strong' }]} changes={[t('vip.menu.copy.changes')]}
      confirmLabel={t('vip.menu.copy.confirm')} confirmDisabled={!items.length} onConfirm={copy}>
      <select value={source} onChange={(e) => setSource(e.target.value)} className="h-10 w-full rounded-[10px] px-3 text-[14px]" aria-label={t('vip.rates.copy.from')}
        style={{ background: 'rgb(var(--ink)/0.05)', color: 'rgb(var(--ink)/0.95)', border: '1px solid rgb(var(--ink)/0.1)' }}>
        {events.map((e) => <option key={e.id} value={e.id}>{e.title} · {fmt(e.startAt)}</option>)}
      </select>
    </VipConfirm>
  );
}
