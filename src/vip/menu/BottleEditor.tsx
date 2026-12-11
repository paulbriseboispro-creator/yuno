/** Créer / modifier une bouteille : nom, famille, prix, photo (recadrée 3:4 comme sur la carte client), visibilité. */
import { useRef, useState } from 'react';
import { ImagePlus, Info, Trash2, Wine } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { BottleImageEditor } from '@/components/owner/BottleImageEditor';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BOTTLE_FRAME, BOTTLE_OUTPUT, containFit, DEFAULT_BOTTLE_TRANSFORM, type BottleTransform } from '@/lib/bottleImage';
import { VipRpcError } from '../lib/rpc';
import { useVipInvalidate } from '../lib/hooks';
import type { VipMenuItemAdmin, VipScope } from '../lib/types';
import { bottleErrors, MENU_FAMILY_ORDER } from '../lib/rates';
import { VipConfirm } from '../shared/VipConfirm';
import { VButton, VInput, VLabel, VToggle } from '../rates/ui';
import { deleteBottle, insertBottle, prepareBottlePhoto, readAsDataUrl, updateBottle, uploadBottlePhoto } from './menuWrites';

/** Poids maximal d'une photo choisie (avant réduction). */
const MAX_PHOTO_MB = 10;

const FAMILIES = MENU_FAMILY_ORDER.filter((f) => f !== 'other' && f !== 'extra');

export function BottleEditor({ scope, eventId, item, nextPosition, defaultFamily, onClose }: {
  scope: VipScope; eventId: string | null; item: VipMenuItemAdmin | null; nextPosition: number; defaultFamily?: string; onClose: () => void;
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const invalidate = useVipInvalidate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(item?.name ?? '');
  const [family, setFamily] = useState(item?.category ?? defaultFamily ?? 'champagne');
  const [brand, setBrand] = useState(item?.brand ?? '');
  const [volume, setVolume] = useState<number | null>(item ? item.volume_cl : 70);
  const [price, setPrice] = useState<number | null>(item?.price ?? null);
  const [description, setDescription] = useState(item?.description ?? '');
  const [hidden, setHidden] = useState(item?.hidden_from_clients ?? false);
  const [active, setActive] = useState(item?.is_active ?? true);
  const [needsMixer, setNeedsMixer] = useState(item?.needs_mixer ?? false);
  const [src, setSrc] = useState<string>(item?.image_url ?? '');
  const [fresh, setFresh] = useState(false);
  const [transform, setTransform] = useState<BottleTransform>(DEFAULT_BOTTLE_TRANSFORM);
  const [adjusted, setAdjusted] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(false);
  const errors = bottleErrors({ name, category: family, price, volume_cl: volume });

  const pick = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error(t('vip.menu.edit.photoType')); return; }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) { toast.error(t('vip.menu.edit.photoTooBig').replace('{mb}', String(MAX_PHOTO_MB))); return; }
    setSrc(await readAsDataUrl(await prepareBottlePhoto(file)));
    setFresh(true); setAdjusted(false); setTransform(DEFAULT_BOTTLE_TRANSFORM);
  };

  const save = async () => {
    setTouched(true);
    if (errors.length) return;
    setSaving(true);
    try {
      let imageUrl: string | null = item?.image_url ?? null;
      if (!src) imageUrl = null;
      else if (fresh || adjusted) {
        try { imageUrl = await uploadBottlePhoto(scope, user?.id ?? '', src, transform); }
        catch (e) { if (fresh) throw e; /* recadrer une image déjà en ligne peut être refusé (canvas) : on garde l'actuelle */ }
      }
      const body = {
        name: name.trim(), category: family, brand: brand.trim() || null, volume_cl: volume || null, price: price ?? 0,
        description: description.trim() || null, image_url: imageUrl, is_active: active, hidden_from_clients: hidden,
        needs_mixer: family !== 'mixer' && needsMixer, max_mixers: 1,
      };
      if (item) await updateBottle(item.id, body); else await insertBottle(scope, eventId, body, nextPosition);
      await invalidate();
      toast.success(t(item ? 'vip.menu.toast.saved' : 'vip.menu.toast.created'));
      onClose();
    } catch (e) {
      toast.error(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic'));
    } finally { setSaving(false); }
  };

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
          <DialogTitle className="text-[18px] font-semibold">{t(item ? 'vip.menu.edit.titleEdit' : 'vip.menu.edit.titleNew')}</DialogTitle>
          <DialogDescription className="sr-only">{t('vip.menu.edit.titleEdit')}</DialogDescription>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
              <div><VLabel>{t('vip.menu.edit.name')}</VLabel><VInput value={name} invalid={touched && errors.includes('name')} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus={!item} /></div>
              <div><VLabel>{t('vip.menu.edit.family')}</VLabel>
                <select value={family} onChange={(e) => setFamily(e.target.value)} className="h-10 w-full rounded-[10px] px-3 text-[14px]"
                  style={{ background: 'rgb(var(--ink)/0.05)', color: 'rgb(var(--ink)/0.95)', border: '1px solid rgb(var(--ink)/0.1)' }}>
                  {[...FAMILIES, ...(FAMILIES.includes(family) ? [] : [family])].map((f) => <option key={f} value={f}>{t(`vip.menu.fam.${f}`) === `vip.menu.fam.${f}` ? f : t(`vip.menu.fam.${f}`)}</option>)}
                </select></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><VLabel>{t('vip.menu.edit.price')}</VLabel><VInput type="number" min={0} value={price ?? ''} invalid={touched && errors.includes('price')} onChange={(e) => setPrice(e.target.value === '' ? null : Number(e.target.value))} /></div>
              <div><VLabel>{t('vip.menu.edit.volume')}</VLabel><VInput type="number" min={0} value={volume ?? ''} onChange={(e) => setVolume(e.target.value === '' ? null : Number(e.target.value))} /></div>
              <div><VLabel>{t('vip.menu.edit.brand')}</VLabel><VInput value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={60} /></div>
            </div>
            <div><VLabel>{t('vip.menu.edit.description')}</VLabel><VInput value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} /></div>

            <div>
              <div className="flex items-center gap-1.5">
                <VLabel>{t('vip.menu.edit.photo')}</VLabel>
                <Popover>
                  <PopoverTrigger asChild>
                    <button type="button" aria-label={t('vip.menu.edit.photoInfo')} className="-mt-1.5 rounded-full p-0.5" style={{ color: 'rgb(var(--ink)/0.5)' }}><Info className="h-3.5 w-3.5" /></button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80 text-[12.5px] leading-snug">
                    <p className="mb-2 font-semibold">{t('vip.menu.edit.photoInfo')}</p>
                    <ul className="list-disc space-y-1 pl-4">
                      <li>{t('vip.menu.edit.info.format').replace('{w}', String(BOTTLE_OUTPUT.w)).replace('{h}', String(BOTTLE_OUTPUT.h))}</li>
                      <li>{t('vip.menu.edit.info.source').replace('{w}', String(BOTTLE_OUTPUT.w * 2)).replace('{h}', String(BOTTLE_OUTPUT.h * 2))}</li>
                      <li>{t('vip.menu.edit.info.weight').replace('{mb}', String(MAX_PHOTO_MB))}</li>
                      <li>{t('vip.menu.edit.info.background')}</li>
                      <li>{t('vip.menu.edit.info.framing')}</li>
                    </ul>
                  </PopoverContent>
                </Popover>
              </div>
              {src ? (
                <div className="space-y-3">
                  {fresh && <p className="text-[12.5px] font-semibold" style={{ color: 'rgb(var(--ink)/0.85)' }}>{t('vip.menu.edit.cropStep')}</p>}
                  <BottleImageEditor src={src} transform={transform} onChange={(tr) => { setTransform(tr); setAdjusted(true); }}
                    onClear={() => { setSrc(''); setFresh(false); setAdjusted(false); }} />
                  <div className="flex items-end gap-3">
                    <ClientCard src={src} transform={transform} name={name.trim() || t('vip.menu.edit.name')} brand={brand.trim()} price={price} />
                    <p className="pb-1 text-[12px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.edit.cardPreview')}</p>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => fileRef.current?.click()} className="flex h-[132px] w-full flex-col items-center justify-center gap-1.5 rounded-[14px] text-[13px]"
                  style={{ border: '1.5px dashed rgb(var(--ink)/0.2)', color: 'rgb(var(--ink)/0.6)' }}>
                  <ImagePlus className="h-5 w-5" />{t('vip.menu.edit.addPhoto')}
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
              {src && <button type="button" className="mt-2 text-[12.5px] underline" style={{ color: 'rgb(var(--ink)/0.55)' }} onClick={() => fileRef.current?.click()}>{t('vip.menu.edit.changePhoto')}</button>}
              <p className="mt-1.5 text-[12px]" style={{ color: 'rgb(var(--ink)/0.45)' }}>{t('vip.menu.edit.photoHint')}</p>
            </div>

            <div className="space-y-2.5 rounded-[14px] p-3.5" style={{ background: 'rgb(var(--ink)/0.03)', border: '1px solid rgb(var(--ink)/0.07)' }}>
              <label className="flex items-start gap-3"><VToggle on={!hidden} onChange={(v) => setHidden(!v)} label={t('vip.menu.visible')} />
                <span><span className="block text-[14px] font-medium" style={{ color: 'rgb(var(--ink)/0.9)' }}>{t('vip.menu.visible')}</span>
                  <span className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.visibleSub')}</span></span></label>
              <label className="flex items-start gap-3"><VToggle on={active} onChange={setActive} label={t('vip.menu.inStock')} />
                <span><span className="block text-[14px] font-medium" style={{ color: 'rgb(var(--ink)/0.9)' }}>{t('vip.menu.inStock')}</span>
                  <span className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.inStockSub')}</span></span></label>
              {family !== 'mixer' && (
                <label className="flex items-start gap-3"><VToggle on={needsMixer} onChange={setNeedsMixer} label={t('vip.menu.edit.needsMixer')} />
                  <span className="text-[14px] font-medium" style={{ color: 'rgb(var(--ink)/0.9)' }}>{t('vip.menu.edit.needsMixer')}</span></label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {item ? <VButton tone="danger" small onClick={() => setDel(true)}><Trash2 className="h-3.5 w-3.5" />{t('vip.menu.edit.delete')}</VButton> : <span />}
              <div className="flex gap-2">
                <VButton onClick={onClose}>{t('vip.confirm.back')}</VButton>
                <VButton tone="primary" disabled={saving} onClick={save}>{t(item ? 'vip.rates.save' : 'vip.menu.edit.create')}</VButton>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {item && (
        <VipConfirm open={del} onOpenChange={setDel} tone="danger" title={t('vip.menu.confirm.delete.title').replace('{name}', item.name)}
          summary={[{ label: t('vip.menu.edit.name'), value: item.name }, { label: t('vip.menu.col.ordered'), value: String(item.ordered_this_month) }]}
          changes={[t('vip.menu.confirm.delete.removes'), t('vip.menu.confirm.delete.kept')]} confirmLabel={t('vip.menu.edit.delete')}
          onConfirm={async () => { const gone = await deleteBottle(item.id); await invalidate(); toast.success(t(gone ? 'vip.menu.toast.deleted' : 'vip.menu.toast.retired')); onClose(); }} />
      )}
    </>
  );
}


/**
 * La vignette telle qu'elle apparaît sur la carte client (grille de `VipMenuPreview` et du QR : 3:4, photo en
 * « contain », nom, marque, prix), avec le cadrage en cours, réduit à 132 px de large.
 */
function ClientCard({ src, transform, name, brand, price }: { src: string; transform: BottleTransform; name: string; brand: string; price: number | null }) {
  const { t } = useLanguage();
  const W = 132;
  const k = W / BOTTLE_FRAME.w;
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const base = nat ? containFit(nat.w, nat.h, BOTTLE_FRAME.w, BOTTLE_FRAME.h) : null;
  return (
    <div data-theme-island="dark" className="shrink-0 overflow-hidden rounded-xl border border-white/[0.08]" style={{ width: W, background: '#0A0A0A' }}>
      <div className="relative overflow-hidden bg-black/40" style={{ width: W, height: W * 4 / 3 }}>
        {src ? (
          <img src={src} alt="" draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
            className="pointer-events-none absolute left-1/2 top-1/2"
            style={base ? { width: base.w * k, height: base.h * k, transformOrigin: 'center',
              transform: `translate(-50%, -50%) translate(${transform.x * k}px, ${transform.y * k}px) scale(${transform.scale})` } : { opacity: 0 }} />
        ) : <Wine className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 text-white/20" />}
      </div>
      <div className="p-2">
        <div className="truncate text-[12px] font-medium text-white/90">{name}</div>
        {brand && <div className="truncate text-[10.5px] text-white/40">{brand}</div>}
        <div className="mt-1 text-[12px] tabular-nums text-white/80">{price === null ? '—' : price > 0 ? `${price} €` : t('vip.qr.price.included')}</div>
      </div>
    </div>
  );
}
