/**
 * Mode avancé : une zone qui a plusieurs formules actives (comptes d'avant la refonte). Rien ne se perd : les autres
 * formules restent vendues telles quelles et se modifient ici, une par une (table_packs, mêmes droits que l'ancienne
 * page). Aucune formule vendue n'est retirée de l'écran.
 */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { useVipInvalidate } from '../lib/hooks';
import type { VipCategory, VipCategoryPack } from '../lib/types';
import { VipConfirm } from '../shared/VipConfirm';
import { VButton, VInput, VLabel, VTag, VToggle, eur } from './ui';

export function AdvancedPacks({ category }: { category: VipCategory }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const others = category.packs.filter((p) => !p.is_default);
  if (!others.length) return null;
  return (
    <div className="rounded-[12px]" style={{ background: 'rgb(var(--ink)/0.03)', border: '1px solid rgb(var(--ink)/0.07)' }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left">
        <span className="text-[13px] font-medium" style={{ color: 'rgb(var(--ink)/0.8)' }}>
          {t(others.length === 1 ? 'vip.rates.adv.titleOne' : 'vip.rates.adv.title').replace('{n}', String(others.length))}
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: 'rgb(var(--ink)/0.5)' }} />
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3">
          <p className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.rates.adv.lead')}</p>
          {others.map((p) => <PackRow key={p.id} pack={p} />)}
        </div>
      )}
    </div>
  );
}

function PackRow({ pack }: { pack: VipCategoryPack }) {
  const { t } = useLanguage();
  const invalidate = useVipInvalidate();
  const [name, setName] = useState(pack.name);
  const [price, setPrice] = useState<number | null>(pack.base_price);
  const [seats, setSeats] = useState<number | null>(pack.base_capacity);
  const [deposit, setDeposit] = useState<number | null>(pack.deposit ?? 0);
  const [onSite, setOnSite] = useState(pack.payment_mode === 'on_site');
  const [active, setActive] = useState(pack.is_active);
  const [confirm, setConfirm] = useState(false);
  const valid = name.trim().length > 0 && price != null && price >= 0 && seats != null && seats >= 1 && (deposit ?? 0) >= 0 && (deposit ?? 0) <= (price ?? 0);
  const dirty = name !== pack.name || price !== pack.base_price || seats !== pack.base_capacity || (deposit ?? 0) !== (pack.deposit ?? 0)
    || onSite !== (pack.payment_mode === 'on_site') || active !== pack.is_active;

  const save = async () => {
    const { data, error } = await supabase.from('table_packs').update({
      name: name.trim(), base_price: price, minimum_spend: price, base_capacity: seats, deposit: onSite ? 0 : (deposit ?? 0),
      payment_mode: onSite ? 'on_site' : 'online', is_active: active,
    }).eq('id', pack.id).select('id');
    if (error || !data?.length) throw new Error('not_allowed');
    await invalidate();
    toast.success(t('vip.rates.toast.saved'));
  };

  return (
    <div className="space-y-2.5 rounded-[12px] p-3" style={{ border: '1px solid rgb(var(--ink)/0.08)' }}>
      <div className="flex items-center gap-2">
        <VInput value={name} onChange={(e) => setName(e.target.value)} aria-label={t('vip.rates.name')} style={{ fontWeight: 600 }} />
        {!pack.is_active && <VTag tone="amber">{t('vip.rates.adv.inactive')}</VTag>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div><VLabel>{t('vip.rates.seats')}</VLabel><VInput type="number" min={1} value={seats ?? ''} onChange={(e) => setSeats(e.target.value === '' ? null : Number(e.target.value))} /></div>
        <div><VLabel>{t('vip.rates.price')}</VLabel><VInput type="number" min={0} value={price ?? ''} onChange={(e) => setPrice(e.target.value === '' ? null : Number(e.target.value))} /></div>
        <div><VLabel>{t('vip.rates.deposit')}</VLabel><VInput type="number" min={0} disabled={onSite} value={onSite ? 0 : (deposit ?? '')} onChange={(e) => setDeposit(e.target.value === '' ? null : Number(e.target.value))} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <label className="flex items-center gap-2 text-[13px]" style={{ color: 'rgb(var(--ink)/0.75)' }}>
          <VToggle on={onSite} onChange={setOnSite} label={t('vip.rates.pay.onSite')} />{t('vip.rates.pay.onSite')}
        </label>
        <label className="flex items-center gap-2 text-[13px]" style={{ color: 'rgb(var(--ink)/0.75)' }}>
          <VToggle on={active} onChange={setActive} label={t('vip.rates.adv.sold')} />{t('vip.rates.adv.sold')}
        </label>
        <VButton small tone="primary" className="ml-auto" disabled={!dirty || !valid} onClick={() => setConfirm(true)}>{t('vip.rates.save')}</VButton>
      </div>
      <VipConfirm open={confirm} onOpenChange={setConfirm} title={t('vip.rates.adv.confirm.title').replace('{name}', name)}
        summary={[
          { label: t('vip.rates.price'), value: `${eur(pack.base_price)} → ${eur(price)}`, tone: 'strong' },
          { label: t('vip.rates.seats'), value: `${pack.base_capacity} → ${seats}` },
          { label: t('vip.rates.adv.sold'), value: active ? t('vip.rates.yes') : t('vip.rates.no'), tone: active ? 'default' : 'warn' },
        ]}
        changes={[t('vip.rates.confirm.changes.new'), t('vip.rates.confirm.changes.kept')]}
        confirmLabel={t('vip.rates.save')} onConfirm={save} />
    </div>
  );
}
