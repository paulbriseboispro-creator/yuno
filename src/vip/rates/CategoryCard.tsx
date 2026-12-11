/** Une catégorie de tables (maquette « Tes catégories de tables ») : nom, couleur, places, prix, règlement, acompte. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Archive } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { vipRpc, VipRpcError } from '../lib/rpc';
import { vipHref } from '../lib/routes';
import { useVipInvalidate } from '../lib/hooks';
import type { VipCategory, VipScope } from '../lib/types';
import {
  categoryChangeKind, categoryErrors, clientPays, draftOf, type CategoryDraft, type CategoryField, type VipPayment,
} from '../lib/rates';
import { VipConfirm } from '../shared/VipConfirm';
import { VButton, VCard, VChips, VInput, VLabel, eur } from './ui';
import { useUpcomingBookings } from './useRatesData';
import { AdvancedPacks } from './AdvancedPacks';

export const CATEGORY_COLORS = ['#E8192C', '#F2B23C', '#3B82F6', '#22C55E', '#A855F7', '#EC4899', '#14B8A6', '#9CA3AF'];

const EMPTY: CategoryDraft = { name: '', color: CATEGORY_COLORS[0], capacity: 6, price: null, payment: 'deposit', deposit: null };

interface Props {
  scope: VipScope;
  eventId: string | null;
  /** Null = nouvelle catégorie. */
  category: VipCategory | null;
  nextColor?: string;
  onDone?: () => void;
}

export function CategoryCard({ scope, eventId, category, nextColor, onDone }: Props) {
  const { t, language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  const money = (n: number | null | undefined) => eur(n, locale);
  const invalidate = useVipInvalidate();
  const initial = useMemo<CategoryDraft>(() => (category ? draftOf(category) : { ...EMPTY, color: nextColor ?? EMPTY.color }), [category, nextColor]);
  const [draft, setDraft] = useState<CategoryDraft>(initial);
  const [touched, setTouched] = useState(false);
  const [confirm, setConfirm] = useState<'save' | 'archive' | null>(null);
  const [saving, setSaving] = useState(false);
  const bookings = useUpcomingBookings(category ? category.packs.map((p) => p.id) : []);

  const errors = categoryErrors(draft);
  const bad = (f: CategoryField) => touched && errors.includes(f);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const kind = categoryChangeKind(category ? initial : null, draft);
  const pays = clientPays(draft.price ?? 0, draft.payment, draft.deposit ?? 0);
  const set = (patch: Partial<CategoryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const doSave = async () => {
    await vipRpc('vip_save_category', {
      p_venue_id: scope.venueId, p_event_id: scope.venueId ? null : eventId, p_zone_id: category?.zone_id ?? null,
      p_name: draft.name.trim(), p_color: draft.color, p_capacity: draft.capacity, p_price: draft.price,
      p_payment: draft.payment, p_deposit: draft.payment === 'deposit' ? draft.deposit : null, p_position: null,
    });
    await invalidate();
  };
  const doArchive = async () => {
    await vipRpc('vip_archive_category', { p_zone_id: category!.zone_id });
    await invalidate();
    onDone?.();
  };

  const onSave = async () => {
    setTouched(true);
    if (errors.length) return;
    if (kind === 'terms' || kind === 'price_down') { setConfirm('save'); return; }
    setSaving(true);
    try {
      await doSave();
      toast.success(t(category ? 'vip.rates.toast.saved' : 'vip.rates.toast.created'));
      if (!category) { setDraft(EMPTY); setTouched(false); }
      onDone?.();
    } catch (e) {
      toast.error(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic'));
    } finally { setSaving(false); }
  };

  const nBookings = bookings.data ?? 0;
  const payOptions: { value: VipPayment; label: string }[] = [
    { value: 'deposit', label: t('vip.rates.pay.deposit') },
    { value: 'full', label: t('vip.rates.pay.full') },
    { value: 'on_site', label: t('vip.rates.pay.onSite') },
  ];

  return (
    <VCard className="space-y-4 p-4">
      <div className="flex items-center gap-2.5">
        <label className="relative h-7 w-7 shrink-0 cursor-pointer overflow-hidden rounded-full" style={{ background: draft.color }} title={t('vip.rates.color')}>
          <input type="color" value={draft.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={t('vip.rates.color')} />
        </label>
        <VInput value={draft.name} invalid={bad('name')} onChange={(e) => set({ name: e.target.value })} maxLength={40}
          placeholder={t('vip.rates.namePlaceholder')} aria-label={t('vip.rates.name')} style={{ fontWeight: 600 }} />
        {category && (
          <Link to={vipHref(scope.prefix, 'plan', eventId)} className="shrink-0 whitespace-nowrap text-[12.5px] underline-offset-2 hover:underline" style={{ color: 'rgb(var(--ink)/0.55)' }}>
            {t('vip.rates.tablesOnPlan').replace('{n}', String(category.plan_tables))}
          </Link>
        )}
      </div>
      {!category && (
        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_COLORS.map((c) => (
            <button key={c} type="button" aria-label={c} onClick={() => set({ color: c })} className="h-6 w-6 rounded-full"
              style={{ background: c, outline: draft.color === c ? '2px solid rgb(var(--ink)/0.9)' : 'none', outlineOffset: 2 }} />
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div><VLabel>{t('vip.rates.seats')}</VLabel>
          <VInput type="number" min={1} max={100} value={draft.capacity ?? ''} invalid={bad('capacity')}
            onChange={(e) => set({ capacity: e.target.value === '' ? null : Math.floor(Number(e.target.value)) })} /></div>
        <div><VLabel>{t('vip.rates.price')}</VLabel>
          <VInput type="number" min={0} value={draft.price ?? ''} invalid={bad('price')}
            onChange={(e) => set({ price: e.target.value === '' ? null : Number(e.target.value) })} /></div>
      </div>

      <div>
        <VLabel>{t('vip.rates.payment')}</VLabel>
        <VChips value={draft.payment} options={payOptions} onChange={(payment) => set({ payment, deposit: payment === 'deposit' ? (draft.deposit ?? Math.round((draft.price ?? 0) / 3)) : null })} />
      </div>

      {draft.payment === 'deposit' && (
        <div>
          <VLabel>{t('vip.rates.deposit')}</VLabel>
          <VInput type="number" min={0} value={draft.deposit ?? ''} invalid={bad('deposit')}
            onChange={(e) => set({ deposit: e.target.value === '' ? null : Number(e.target.value) })} />
          {bad('deposit') && <p className="mt-1 text-[12px]" style={{ color: 'var(--acc-ff5c63)' }}>{t('vip.rates.depositError')}</p>}
        </div>
      )}
      <p className="text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>
        {draft.payment === 'on_site' ? t('vip.rates.hint.onSite')
          : draft.payment === 'full' ? t('vip.rates.hint.full').replace('{amount}', money(draft.price ?? 0))
            : t('vip.rates.hint.deposit').replace('{rest}', money(pays.restAtClub))}
      </p>

      {category?.advanced && <AdvancedPacks category={category} />}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {category ? (
          <VButton small tone="ghost" onClick={() => setConfirm('archive')} aria-label={t('vip.rates.archive')}>
            <Archive className="h-3.5 w-3.5" />{t('vip.rates.archive')}
          </VButton>
        ) : <span />}
        <VButton tone="primary" disabled={saving || (!!category && !dirty)} onClick={onSave}>
          {category ? t('vip.rates.save') : t('vip.rates.create')}
        </VButton>
      </div>

      <VipConfirm open={confirm === 'save'} onOpenChange={(o) => !o && setConfirm(null)}
        title={t(kind === 'price_down' ? 'vip.rates.confirm.priceDown.title' : 'vip.rates.confirm.terms.title').replace('{name}', draft.name)}
        summary={[
          { label: t('vip.rates.price'), value: `${money(initial.price)} → ${money(draft.price)}`, tone: 'strong' },
          { label: t('vip.rates.seats'), value: `${initial.capacity} → ${draft.capacity}` },
          { label: t('vip.rates.payment'), value: payOptions.find((p) => p.value === draft.payment)!.label },
          ...(draft.payment === 'deposit' ? [{ label: t('vip.rates.deposit'), value: money(draft.deposit) }] : []),
          { label: t('vip.rates.confirm.upcoming'), value: String(nBookings), tone: nBookings ? 'warn' as const : 'default' as const },
        ]}
        changes={[t('vip.rates.confirm.changes.new'), t('vip.rates.confirm.changes.kept'), t('vip.rates.confirm.changes.events')]}
        confirmLabel={t('vip.rates.save')} onConfirm={async () => { await doSave(); toast.success(t('vip.rates.toast.saved')); onDone?.(); }} />

      {category && (
        <VipConfirm open={confirm === 'archive'} onOpenChange={(o) => !o && setConfirm(null)} tone="danger"
          title={t('vip.rates.confirm.archive.title').replace('{name}', category.name)}
          summary={[
            { label: t('vip.rates.name'), value: category.name },
            { label: t('vip.rates.confirm.tablesPlan'), value: String(category.plan_tables), tone: category.plan_tables ? 'warn' : 'default' },
            { label: t('vip.rates.confirm.upcoming'), value: String(nBookings), tone: nBookings ? 'warn' : 'default' },
          ]}
          changes={[t('vip.rates.confirm.archive.stops'), t('vip.rates.confirm.archive.kept'), t('vip.rates.confirm.archive.plan')]}
          confirmLabel={t('vip.rates.archive')} onConfirm={async () => { await doArchive(); toast.success(t('vip.rates.toast.archived')); }} />
      )}
    </VCard>
  );
}
