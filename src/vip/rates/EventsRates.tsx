/**
 * « Par soirée » : ouvrir ou fermer les tables d'une soirée, son prix (pourcentage ou prix par catégorie), « Complet »,
 * et l'aperçu de ce que le client verra et paiera. Chaque geste passe par la double validation.
 */
import { Fragment, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { useLanguage } from '@/contexts/LanguageContext';
import { useOrganizerStripe } from '@/hooks/useOrganizerStripe';
import { vipRpc, VipRpcError } from '../lib/rpc';
import { eventEnd, useVipInvalidate, type VipEventOption } from '../lib/hooks';
import type { VipCategory, VipScope } from '../lib/types';
import {
  clientPays, eventRatesView, paymentOf, depositAmount, percentValid, priceForEvent, priceWithPercent,
} from '../lib/rates';
import { VipConfirm } from '../shared/VipConfirm';
import { VCard, VChips, VInput, VLabel, VTag, VToggle, eur } from './ui';
import { useEventRateRows, type EventRateRow } from './useRatesData';

export function EventsRates({ scope, events, categories, onlyEventId }: {
  scope: VipScope; events: VipEventOption[]; categories: VipCategory[]; onlyEventId?: string | null;
}) {
  const { t, language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  const now = Date.now();
  const list = events.filter((e) => eventEnd(e) >= now && (!onlyEventId || e.id === onlyEventId)).sort((a, b) => a.startAt.localeCompare(b.startAt));
  const rows = useEventRateRows(list.map((e) => e.id));
  const [open, setOpen] = useState<string | null>(null);
  const active = categories.filter((c) => c.is_active);
  const fmtDate = (iso: string) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  if (!list.length) {
    return <VCard className="px-5 py-8 text-center text-[13.5px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.rates.events.none')}</VCard>;
  }
  return (
    <VCard className="overflow-hidden">
      <div className="hidden grid-cols-[1.6fr_auto_1.4fr_auto] items-center gap-4 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.07em] md:grid" style={{ color: 'rgb(var(--ink)/0.4)' }}>
        <span>{t('vip.rates.events.col.event')}</span><span>{t('vip.rates.events.col.open')}</span><span>{t('vip.rates.events.col.rates')}</span><span>{t('vip.rates.events.col.soldOut')}</span>
      </div>
      {list.map((e) => {
        const row = rows.data?.[e.id];
        return (
          <Fragment key={e.id}>
            <EventLine scope={scope} event={e} row={row} categories={active} dateLabel={fmtDate(e.startAt)} expanded={open === e.id}
              onExpand={() => setOpen(open === e.id ? null : e.id)} />
            {open === e.id && row && <EventDetail event={e} row={row} categories={active} />}
          </Fragment>
        );
      })}
    </VCard>
  );
}

function EventLine({ scope, event, row, categories, dateLabel, expanded, onExpand }: {
  scope: VipScope; event: VipEventOption; row?: EventRateRow; categories: VipCategory[]; dateLabel: string; expanded: boolean; onExpand: () => void;
}) {
  const { t } = useLanguage();
  const invalidate = useVipInvalidate();
  const stripe = useOrganizerStripe(scope.venueId ? null : scope.organizerUserId);
  const [confirm, setConfirm] = useState<'open' | 'close' | 'soldout' | 'reopen' | null>(null);
  const [ratesOpen, setRatesOpen] = useState(false);
  const view = eventRatesView(row?.customPrices, categories);
  const needsOnline = categories.some((c) => paymentOf(c) !== 'on_site');
  const orgBlocked = !scope.venueId && !stripe.loading && !stripe.canSell && needsOnline;

  const toggleOpen = async (on: boolean) => {
    if (on && categories.length === 0) { toast.error(t('vip.rates.events.needCategory')); return; }
    if (on && orgBlocked) { toast.error(t('vip.rates.events.needPayments')); return; }
    setConfirm(on ? 'open' : 'close');
  };
  const writeEvent = async (patch: TablesUpdate<'events'>) => {
    const { data, error } = await supabase.from('events').update(patch).eq('id', event.id).select('id');
    if (error || !data?.length) throw new VipRpcError('not_allowed', null);
    await invalidate();
  };
  const sold = !!row?.tablesSoldOut;

  return (
    <div className="grid grid-cols-1 items-center gap-3 px-4 py-3.5 md:grid-cols-[1.6fr_auto_1.4fr_auto] md:gap-4" style={{ borderTop: '1px solid rgb(var(--ink)/0.07)' }}>
      <div className="flex min-w-0 items-center gap-2">
        <button type="button" onClick={onExpand} aria-expanded={expanded} aria-label={t('vip.rates.events.details')} className="shrink-0 rounded-full p-1" style={{ color: 'rgb(var(--ink)/0.5)' }}>
          <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
        <div className="min-w-0">
          <div className="truncate text-[14.5px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{event.title}</div>
          <div className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{dateLabel}</div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 md:justify-start">
        <span className="text-[12.5px] md:hidden" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.rates.events.col.open')}</span>
        <VToggle on={!!row?.tablesEnabled} disabled={!row} onChange={toggleOpen} label={t('vip.rates.events.col.open')} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {view.kind === 'percent' ? <VTag tone="amber">{t('vip.rates.events.percent').replace('{p}', `${view.percent > 0 ? '+' : ''}${view.percent}`)}</VTag>
          : view.kind === 'custom' ? <VTag tone="amber">{t('vip.rates.events.custom')}</VTag>
            : <span className="text-[13px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.rates.events.standard')}</span>}
        <button type="button" disabled={!row || !categories.length} onClick={() => setRatesOpen(true)} className="text-[13px] font-medium underline-offset-2 hover:underline disabled:opacity-40" style={{ color: 'rgb(var(--ink)/0.65)' }}>
          {t('vip.rates.events.change')}
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 md:justify-start">
        <span className="text-[12.5px] md:hidden" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.rates.events.col.soldOut')}</span>
        <VToggle on={sold} disabled={!row || !row.tablesEnabled} onChange={(on) => setConfirm(on ? 'soldout' : 'reopen')} label={t('vip.rates.events.col.soldOut')} />
      </div>

      <VipConfirm open={confirm === 'open' || confirm === 'close'} onOpenChange={(o) => !o && setConfirm(null)} tone={confirm === 'close' ? 'danger' : 'default'}
        title={t(confirm === 'close' ? 'vip.rates.confirm.close.title' : 'vip.rates.confirm.open.title').replace('{event}', event.title)}
        summary={[
          { label: t('vip.rates.events.col.event'), value: event.title },
          { label: t('vip.rates.cats'), value: categories.map((c) => c.name).join(', ') || '—' },
        ]}
        changes={confirm === 'close'
          ? [t('vip.rates.confirm.close.stops'), t('vip.rates.confirm.close.kept')]
          : [t('vip.rates.confirm.open.starts'), t('vip.rates.confirm.open.rates')]}
        confirmLabel={t(confirm === 'close' ? 'vip.rates.events.close' : 'vip.rates.events.open')}
        onConfirm={() => writeEvent(confirm === 'close' ? { tables_enabled: false }
          : scope.venueId ? { tables_enabled: true } : { tables_enabled: true, tables_mode: 'basic', tables_owner_user_id: scope.organizerUserId })} />

      <VipConfirm open={confirm === 'soldout' || confirm === 'reopen'} onOpenChange={(o) => !o && setConfirm(null)} tone={confirm === 'soldout' ? 'danger' : 'default'}
        title={t(confirm === 'soldout' ? 'vip.rates.confirm.soldOut.title' : 'vip.rates.confirm.reopen.title').replace('{event}', event.title)}
        summary={[{ label: t('vip.rates.events.col.event'), value: event.title }]}
        changes={confirm === 'soldout'
          ? [t('vip.rates.confirm.soldOut.shows'), t('vip.rates.confirm.soldOut.staff')]
          : [t('vip.rates.confirm.reopen.sells')]}
        confirmLabel={t(confirm === 'soldout' ? 'vip.rates.events.markSoldOut' : 'vip.rates.events.reopen')}
        onConfirm={() => writeEvent(confirm === 'soldout' ? { tables_sold_out: true, sold_out_pack_ids: [] } : { tables_sold_out: false })} />

      {ratesOpen && row && <EventRatesConfirm event={event} row={row} categories={categories} onClose={() => setRatesOpen(false)} />}
    </div>
  );
}

/** Détail replié d'une soirée : « Complet » par catégorie et aperçu client. */
function EventDetail({ event, row, categories }: { event: VipEventOption; row: EventRateRow; categories: VipCategory[] }) {
  const { t, language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  const invalidate = useVipInvalidate();
  const money = (n: number) => eur(n, locale);
  const toggle = async (packId: string, on: boolean) => {
    const next = on ? [...new Set([...row.soldOutPackIds, packId])] : row.soldOutPackIds.filter((id) => id !== packId);
    const { data, error } = await supabase.from('events').update({ sold_out_pack_ids: next }).eq('id', event.id).select('id');
    if (error || !data?.length) { toast.error(t('vip.err.not_allowed')); return; }
    await invalidate();
  };
  return (
    <div className="space-y-3 px-4 pb-4 pt-1" style={{ background: 'rgb(var(--ink)/0.025)' }}>
      <p className="text-[12px] font-semibold uppercase tracking-[0.07em]" style={{ color: 'rgb(var(--ink)/0.4)' }}>{t('vip.rates.preview.title')}</p>
      <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {categories.map((c) => {
          const price = priceForEvent(c, row.customPrices);
          const pay = paymentOf(c);
          const p = clientPays(price, pay, depositAmount(c));
          const full = row.tablesSoldOut || (!!c.default_pack_id && row.soldOutPackIds.includes(c.default_pack_id));
          return (
            <div key={c.zone_id} className="rounded-[14px] p-3.5" style={{ background: 'var(--sf-0a0a0c)', border: '1px solid rgb(var(--ink)/0.08)' }}>
              <div className="flex items-center gap-2">
                <i className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
                <span className="flex-1 truncate text-[14px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{c.name}</span>
                <span className="text-[15px] font-bold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{money(price)}</span>
              </div>
              <div className="mt-2 space-y-0.5 text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.6)' }}>
                {p.online ? (
                  <>
                    <div>{t('vip.rates.preview.client').replace('{pay}', money(p.toPayNow)).replace('{fee}', money(p.fee))}</div>
                    <div>{p.restAtClub > 0 ? t('vip.rates.preview.rest').replace('{rest}', money(p.restAtClub)) : t('vip.rates.preview.nothingLeft')}</div>
                  </>
                ) : <div>{t('vip.rates.preview.onSite').replace('{rest}', money(p.restAtClub))}</div>}
                <div style={{ color: 'rgb(var(--ink)/0.8)' }}>{t('vip.rates.preview.club').replace('{amount}', money(price))}</div>
              </div>
              <label className="mt-3 flex items-center gap-2 text-[13px]" style={{ color: 'rgb(var(--ink)/0.75)' }}>
                <VToggle on={full} disabled={row.tablesSoldOut || !c.default_pack_id} onChange={(on) => toggle(c.default_pack_id!, on)} label={t('vip.rates.events.col.soldOut')} />
                {t('vip.rates.events.col.soldOut')}
              </label>
            </div>
          );
        })}
      </div>
      <p className="text-[12px]" style={{ color: 'rgb(var(--ink)/0.45)' }}>{t('vip.rates.preview.note')}</p>
    </div>
  );
}

/** Prix de la soirée : un pourcentage commun, ou un prix par catégorie. S'ouvre directement en double validation. */
function EventRatesConfirm({ event, row, categories, onClose }: { event: VipEventOption; row: EventRateRow; categories: VipCategory[]; onClose: () => void }) {
  const { t, language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  const money = (n: number) => eur(n, locale);
  const invalidate = useVipInvalidate();
  const view = eventRatesView(row.customPrices, categories);
  const [mode, setMode] = useState<'standard' | 'percent' | 'custom'>(view.kind);
  const [percent, setPercent] = useState<number | null>(view.kind === 'percent' ? view.percent : 20);
  const [prices, setPrices] = useState<Record<string, number | null>>(
    Object.fromEntries(categories.map((c) => [c.default_pack_id ?? c.zone_id, priceForEvent(c, row.customPrices)])));
  const valid = mode === 'standard' || (mode === 'percent' && percentValid(percent))
    || (mode === 'custom' && categories.every((c) => { const v = prices[c.default_pack_id ?? c.zone_id]; return v != null && v >= 0; }));
  const shown = (c: VipCategory) => mode === 'percent' && percentValid(percent) ? priceWithPercent(Number(c.price ?? 0), percent)
    : mode === 'custom' ? (prices[c.default_pack_id ?? c.zone_id] ?? 0) : Number(c.price ?? 0);

  const save = async () => {
    if (mode === 'standard') await vipRpc('vip_set_event_rates', { p_event_id: event.id, p_percent: null, p_prices: null });
    else if (mode === 'percent') await vipRpc('vip_set_event_rates', { p_event_id: event.id, p_percent: percent, p_prices: null });
    else {
      const arr: { packId: string; price: number }[] = categories
        .filter((c) => c.default_pack_id).map((c) => ({ packId: c.default_pack_id as string, price: Number(prices[c.default_pack_id as string] ?? 0) }));
      await vipRpc('vip_set_event_rates', { p_event_id: event.id, p_percent: null, p_prices: arr });
    }
    await invalidate();
    toast.success(t('vip.rates.toast.eventRates'));
  };

  return (
    <VipConfirm open onOpenChange={(o) => !o && onClose()} title={t('vip.rates.rates.title').replace('{event}', event.title)}
      description={t('vip.rates.rates.lead')} confirmDisabled={!valid}
      summary={categories.map((c) => ({ label: c.name, value: `${money(Number(c.price ?? 0))} → ${money(shown(c))}`, tone: shown(c) !== Number(c.price ?? 0) ? 'strong' as const : 'default' as const }))}
      changes={[t('vip.rates.rates.changes.new'), t('vip.rates.rates.changes.kept')]}
      confirmLabel={t('vip.rates.rates.apply')} onConfirm={save}>
      <div className="space-y-3">
        <VChips<'standard' | 'percent' | 'custom'> value={mode} onChange={setMode} options={[
          { value: 'standard', label: t('vip.rates.rates.mode.standard') }, { value: 'percent', label: t('vip.rates.rates.mode.percent') }, { value: 'custom', label: t('vip.rates.rates.mode.custom') }]} />
        {mode === 'percent' && (
          <div><VLabel>{t('vip.rates.rates.percent')}</VLabel>
            <VInput type="number" value={percent ?? ''} invalid={!percentValid(percent)} onChange={(e) => setPercent(e.target.value === '' ? null : Number(e.target.value))} />
            {!percentValid(percent) && <p className="mt-1 text-[12px]" style={{ color: 'var(--acc-ff5c63)' }}>{t('vip.rates.rates.percentError')}</p>}
          </div>
        )}
        {mode === 'custom' && categories.map((c) => (
          <div key={c.zone_id}><VLabel>{c.name}</VLabel>
            <VInput type="number" min={0} value={prices[c.default_pack_id ?? c.zone_id] ?? ''}
              onChange={(e) => setPrices({ ...prices, [c.default_pack_id ?? c.zone_id]: e.target.value === '' ? null : Number(e.target.value) })} /></div>
        ))}
      </div>
    </VipConfirm>
  );
}
