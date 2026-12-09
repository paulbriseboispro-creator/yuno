/** La liste des bouteilles, par famille (maquette : photo, nom, prix, visible aux clients, commandée ce mois). */
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Pencil, Wine } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useVipInvalidate } from '../lib/hooks';
import { VipRpcError } from '../lib/rpc';
import type { VipMenuItemAdmin, VipScope } from '../lib/types';
import { groupByFamily, moveInFamily } from '../lib/rates';
import { VButton, VCard, VInput, VTag, VToggle, eur } from '../rates/ui';
import { BottleEditor } from './BottleEditor';
import { updateBottle } from './menuWrites';

export function BottleList({ scope, eventId, items }: { scope: VipScope; eventId: string | null; items: VipMenuItemAdmin[] }) {
  const { t, language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  const invalidate = useVipInvalidate();
  const [editing, setEditing] = useState<VipMenuItemAdmin | 'new' | null>(null);
  const [defaultFamily, setDefaultFamily] = useState<string | undefined>();
  const groups = useMemo(() => groupByFamily(items), [items]);
  const famLabel = (f: string) => { const k = `vip.menu.fam.${f}`; const v = t(k); return v === k ? f : v; };

  const patch = async (id: string, p: Parameters<typeof updateBottle>[1]) => {
    try { await updateBottle(id, p); await invalidate(); }
    catch (e) { toast.error(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic')); }
  };
  const move = async (family: VipMenuItemAdmin[], id: string, dir: -1 | 1) => {
    const changes = moveInFamily(family, id, dir);
    try { await Promise.all(changes.map((c) => updateBottle(c.id, { position: c.position }))); await invalidate(); }
    catch { toast.error(t('vip.err.generic')); }
  };

  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <VCard className="px-6 py-12 text-center">
          <Wine className="mx-auto mb-2 h-6 w-6" style={{ color: 'rgb(var(--ink)/0.4)' }} />
          <h3 className="text-[15px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t('vip.menu.empty.title')}</h3>
          <p className="mx-auto mt-1 max-w-sm text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('vip.menu.empty.body')}</p>
        </VCard>
      ) : (
        <VCard className="overflow-hidden">
          <div className="hidden grid-cols-[56px_1fr_110px_90px_90px_110px_72px] items-center gap-3 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.07em] lg:grid" style={{ color: 'rgb(var(--ink)/0.4)' }}>
            <span>{t('vip.menu.col.photo')}</span><span>{t('vip.menu.col.bottle')}</span><span>{t('vip.menu.col.price')}</span>
            <span>{t('vip.menu.col.visible')}</span><span>{t('vip.menu.col.stock')}</span><span>{t('vip.menu.col.ordered')}</span><span />
          </div>
          {groups.map((g) => (
            <div key={g.family}>
              <div className="px-4 pb-1 pt-4 text-[11.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'rgb(var(--ink)/0.45)' }}>{famLabel(g.family)}</div>
              {g.items.map((b, i) => (
                <div key={b.id} className="grid grid-cols-[56px_1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-2.5 lg:grid-cols-[56px_1fr_110px_90px_90px_110px_72px]"
                  style={{ borderTop: '1px solid rgb(var(--ink)/0.06)', opacity: b.is_active ? 1 : 0.6 }}>
                  <button type="button" onClick={() => setEditing(b)} aria-label={t(b.image_url ? 'vip.menu.edit.changePhoto' : 'vip.menu.edit.addPhoto')}
                    className="flex h-[52px] w-[44px] items-center justify-center overflow-hidden rounded-[8px]"
                    style={{ background: 'rgb(var(--ink)/0.05)', border: b.image_url ? '1px solid rgb(var(--ink)/0.1)' : '1.5px dashed rgb(var(--ink)/0.2)', color: 'rgb(var(--ink)/0.45)' }}>
                    {b.image_url ? <img src={b.image_url} alt="" className="h-full w-full object-contain" loading="lazy" /> : <ImagePlus className="h-4 w-4" />}
                  </button>
                  <div className="min-w-0">
                    <div className="truncate text-[14.5px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{b.name}</div>
                    <div className="flex flex-wrap items-center gap-x-2 text-[12px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>
                      {[b.brand, b.volume_cl ? `${b.volume_cl} cl` : null].filter(Boolean).join(' · ')}
                      {b.hidden_from_clients && <VTag tone="amber">{t('vip.menu.hiddenTag')}</VTag>}
                      {!b.is_active && <VTag tone="red">{t('vip.menu.outTag')}</VTag>}
                    </div>
                  </div>
                  <PriceCell value={b.price} locale={locale} onSave={(v) => patch(b.id, { price: v })} />
                  <div className="flex items-center gap-2 lg:block"><span className="text-[12px] lg:hidden" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.col.visible')}</span>
                    <VToggle on={!b.hidden_from_clients} label={t('vip.menu.visible')} onChange={(v) => patch(b.id, { hidden_from_clients: !v })} /></div>
                  <div className="flex items-center gap-2 lg:block"><span className="text-[12px] lg:hidden" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.col.stock')}</span>
                    <VToggle on={b.is_active} label={t('vip.menu.inStock')} onChange={(v) => patch(b.id, { is_active: v })} /></div>
                  <div className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>
                    {b.ordered_this_month > 0 ? t('vip.menu.orderedTimes').replace('{n}', String(b.ordered_this_month)) : t('vip.menu.neverOrdered')}</div>
                  <div className="flex items-center justify-end gap-0.5">
                    <button type="button" aria-label={t('vip.menu.moveUp')} disabled={i === 0} onClick={() => move(g.items, b.id, -1)} className="rounded-full p-1.5 disabled:opacity-25" style={{ color: 'rgb(var(--ink)/0.6)' }}><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={t('vip.menu.moveDown')} disabled={i === g.items.length - 1} onClick={() => move(g.items, b.id, 1)} className="rounded-full p-1.5 disabled:opacity-25" style={{ color: 'rgb(var(--ink)/0.6)' }}><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={t('vip.menu.edit.titleEdit')} onClick={() => setEditing(b)} className="rounded-full p-1.5" style={{ color: 'rgb(var(--ink)/0.6)' }}><Pencil className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
          ))}
          <div className="h-2" />
        </VCard>
      )}
      <VButton small onClick={() => { setDefaultFamily(undefined); setEditing('new'); }}>+ {t('vip.menu.add')}</VButton>
      {editing && (
        <BottleEditor scope={scope} eventId={eventId} item={editing === 'new' ? null : editing} defaultFamily={defaultFamily}
          nextPosition={items.length} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function PriceCell({ value, locale, onSave }: { value: number; locale: string; onSave: (v: number) => void }) {
  const [draft, setDraft] = useState<string>(String(value));
  const [focus, setFocus] = useState(false);
  const commit = () => { setFocus(false); const n = Number(draft); if (draft !== '' && n >= 0 && n !== value) onSave(n); else setDraft(String(value)); };
  return focus
    ? <VInput type="number" min={0} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} style={{ height: 36, width: 100 }} />
    : <button type="button" onClick={() => { setDraft(String(value)); setFocus(true); }} className="h-9 rounded-[10px] px-3 text-left text-[14px] font-semibold tabular-nums"
        style={{ background: 'rgb(var(--ink)/0.05)', border: '1px solid rgb(var(--ink)/0.08)', color: 'rgb(var(--ink)/0.95)', width: 100 }}>{eur(value, locale)}</button>;
}
