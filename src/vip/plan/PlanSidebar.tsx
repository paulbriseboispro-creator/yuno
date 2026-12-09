/**
 * Colonne de gauche du Plan de salle (maquette console-vip-v2, mode « prep ») :
 * 1 · Ta salle (photo du plan, partir d'un plan enregistré, salle vide ; murs, éléments, texte ; calque),
 * 2 · Tes catégories (lues dans « Tables et tarifs »),
 * 3 · Tes tables (+ 1, + série dans une catégorie, forme et numéros).
 */
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Eye, EyeOff, LayoutTemplate, Loader2, Move, Plus, Square, Trash2 } from 'lucide-react';
import type { PlanElementKind, VipCategory } from '../lib/types';
import { vipHref } from '../lib/routes';
import type { VipScope } from '../lib/types';
import { Btn, Chip, INK, Panel, SecLabel, Stepper, TextInput, useT, BORDER, SURFACE } from './ui';
import type { SeriesConfig } from './PlanEditor';

const MAIN_ELEMENTS: PlanElementKind[] = ['bar', 'dj', 'stage'];
const MORE_ELEMENTS: PlanElementKind[] = ['entrance', 'wc', 'stairs', 'cloakroom', 'custom'];

export interface PlanSidebarProps {
  scope: VipScope;
  eventId: string | null;
  categories: VipCategory[];
  countByZone: Map<string, number>;
  fullEditing: boolean;
  series: SeriesConfig | null;
  defaultShape: 'round' | 'square';
  onDefaultShape: (s: 'round' | 'square') => void;
  onStartSeries: (cfg: SeriesConfig) => void;
  onWallTool: () => void;
  wallActive: boolean;
  onAddElement: (kind: PlanElementKind) => void;
  onAddLabel: () => void;
  onOpenSavedPlans: () => void;
  onClearRoom: () => void;
  background: { url: string | null; visible: boolean; opacity: number; scale: number; framing: boolean; uploading: boolean };
  onUploadPhoto: (file: File) => void;
  onBackground: (patch: { visible?: boolean; opacity?: number; scale?: number }) => void;
  onToggleFraming: () => void;
  onRemovePhoto: () => void;
  money: (n: number) => string;
}

export function PlanSidebar(p: PlanSidebarProps) {
  const { t } = useT();
  const file = useRef<HTMLInputElement>(null);
  const [more, setMore] = useState(false);
  const [seriesFor, setSeriesFor] = useState<string | null>(null);
  const [count, setCount] = useState(4);
  const [prefix, setPrefix] = useState('');
  const bg = p.background;

  return (
    <div className="space-y-1">
      <SecLabel>{t('vip.plan.side.room')}</SecLabel>
      <div className="grid grid-cols-3 gap-1.5">
        <StartCard icon={bg.uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} label={t('vip.plan.side.photo')}
          on={!!bg.url} disabled={!p.fullEditing || bg.uploading} onClick={() => file.current?.click()} />
        <StartCard icon={<LayoutTemplate className="h-4 w-4" />} label={t('vip.plan.side.template')} onClick={p.onOpenSavedPlans} />
        <StartCard icon={<Plus className="h-4 w-4" />} label={t('vip.plan.side.empty')} onClick={p.onClearRoom} />
      </div>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onUploadPhoto(f); e.target.value = ''; }} />

      {bg.url ? (
        <Panel className="mt-2 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold" style={{ color: INK(0.92) }}>{t('vip.plan.bg.title')}</span>
            <button type="button" onClick={() => p.onBackground({ visible: !bg.visible })} className="inline-flex items-center gap-1 text-[12px]" style={{ color: INK(0.65) }}>
              {bg.visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{bg.visible ? t('vip.plan.bg.hide') : t('vip.plan.bg.show')}
            </button>
          </div>
          <label className="block text-[12px]" style={{ color: INK(0.6) }}>
            {t('vip.plan.bg.opacity')} · {Math.round(bg.opacity * 100)} %
            <input type="range" min={10} max={100} value={Math.round(bg.opacity * 100)} className="mt-1 w-full accent-[#E8192C]"
              onChange={(e) => p.onBackground({ opacity: Number(e.target.value) / 100, visible: true })} />
          </label>
          {p.fullEditing && (
            <label className="block text-[12px]" style={{ color: INK(0.6) }}>
              {t('vip.plan.bg.scale')} · {Math.round(bg.scale * 100)} %
              <input type="range" min={20} max={400} value={Math.round(bg.scale * 100)} className="mt-1 w-full accent-[#E8192C]"
                onChange={(e) => p.onBackground({ scale: Number(e.target.value) / 100, visible: true })} />
            </label>
          )}
          <div className="flex flex-wrap gap-1.5">
            {p.fullEditing && <Btn size="sm" active={bg.framing} onClick={p.onToggleFraming}><Move className="h-3.5 w-3.5" />{bg.framing ? t('vip.plan.bg.framingDone') : t('vip.plan.bg.frame')}</Btn>}
            {p.fullEditing && <Btn size="sm" tone="ghost" onClick={() => file.current?.click()}>{t('vip.plan.bg.replace')}</Btn>}
            <Btn size="sm" tone="danger" onClick={p.onRemovePhoto}><Trash2 className="h-3.5 w-3.5" />{t('vip.plan.bg.remove')}</Btn>
          </div>
        </Panel>
      ) : (
        <p className="pt-2 text-[12px] leading-snug" style={{ color: INK(0.45) }}>{t('vip.plan.side.photoHint')}</p>
      )}

      {p.fullEditing ? (
        <>
          <div className="flex flex-wrap gap-1.5 pt-2.5">
            <Chip on={p.wallActive} onClick={p.onWallTool}>+ {t('vip.plan.tool.wall')}</Chip>
            {MAIN_ELEMENTS.map((k) => <Chip key={k} onClick={() => p.onAddElement(k)}>+ {t(`vip.plan.el.${k}`)}</Chip>)}
            <Chip onClick={p.onAddLabel}>+ {t('vip.plan.tool.text')}</Chip>
            <Chip on={more} onClick={() => setMore((m) => !m)}>{more ? t('vip.plan.side.lessEls') : t('vip.plan.side.moreEls')}</Chip>
          </div>
          {more && (
            <div className="flex flex-wrap gap-1.5 pt-1.5">
              {MORE_ELEMENTS.map((k) => <Chip key={k} onClick={() => p.onAddElement(k)}>+ {t(`vip.plan.el.${k}`)}</Chip>)}
            </div>
          )}
        </>
      ) : (
        <p className="pt-2 text-[12px]" style={{ color: INK(0.5) }}>{t('vip.plan.side.desktopOnly')}</p>
      )}

      <SecLabel right={<Link to={vipHref(p.scope.prefix, 'rates', p.eventId)} className="normal-case tracking-normal" style={{ color: INK(0.55) }}>{t('vip.plan.side.ratesLink')}</Link>}>
        {t('vip.plan.side.categories')}
      </SecLabel>
      {p.categories.length === 0 ? (
        <Panel><p className="text-[13px]" style={{ color: INK(0.6) }}>{t('vip.plan.side.noCategory')}</p>
          <Link to={vipHref(p.scope.prefix, 'rates', p.eventId)} className="mt-2 inline-block text-[13px] font-semibold" style={{ color: INK(0.92) }}>{t('vip.plan.side.createCategory')}</Link></Panel>
      ) : p.categories.map((c) => (
        <div key={c.zone_id} className="grid grid-cols-[14px_1fr_auto] items-center gap-2.5 rounded-[14px] px-3 py-2.5" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
          <span className="h-3.5 w-3.5 rounded-[4px]" style={{ background: c.color }} />
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-semibold" style={{ color: INK(0.95) }}>{c.name}</div>
            <div className="truncate text-[12px]" style={{ color: INK(0.6) }}>{categoryLine(c, t, p.money)}</div>
          </div>
          <span className="text-[12px]" style={{ color: INK(0.45) }}>{t('vip.plan.side.nTables', { n: p.countByZone.get(c.zone_id) ?? 0 })}</span>
        </div>
      ))}
      {p.categories.length > 0 && <p className="pt-1 text-[12px]" style={{ color: INK(0.45) }}>{t('vip.plan.side.priceOnce')}</p>}

      {p.categories.length > 0 && (
        <>
          <SecLabel>{t('vip.plan.side.tables')}</SecLabel>
          <div className="mb-2 flex items-center gap-1.5">
            <span className="text-[12px]" style={{ color: INK(0.6) }}>{t('vip.plan.shape')}</span>
            <Chip on={p.defaultShape === 'round'} onClick={() => p.onDefaultShape('round')}>{t('vip.plan.shape.round')}</Chip>
            <Chip on={p.defaultShape === 'square'} onClick={() => p.onDefaultShape('square')}><Square className="h-3 w-3" />{t('vip.plan.shape.square')}</Chip>
          </div>
          {p.categories.map((c) => {
            const active = p.series?.categoryId === c.zone_id;
            return (
              <div key={c.zone_id} className="rounded-[12px]" style={active ? { background: INK(0.04), border: `1px solid ${INK(0.12)}` } : { border: '1px solid transparent' }}>
                <div className="flex items-center gap-1.5 px-1.5 py-1">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: c.color }} />
                  <span className="min-w-0 flex-1 truncate text-[13.5px]" style={{ color: INK(0.9) }}>{c.name}</span>
                  <Btn size="sm" active={active && p.series?.count === 1} onClick={() => { setSeriesFor(null); p.onStartSeries({ categoryId: c.zone_id, count: 1, shape: p.defaultShape, prefix: '' }); }}>+ 1</Btn>
                  <Btn size="sm" active={seriesFor === c.zone_id || (active && (p.series?.count ?? 0) > 1)} onClick={() => setSeriesFor((s) => (s === c.zone_id ? null : c.zone_id))}>+ {t('vip.plan.side.series')}</Btn>
                </div>
                {seriesFor === c.zone_id && (
                  <div className="space-y-2 px-2 pb-2.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px]" style={{ color: INK(0.6) }}>{t('vip.plan.series.count')}</span>
                      <Stepper value={count} onChange={setCount} min={2} max={40} label={t('vip.plan.series.count')} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px]" style={{ color: INK(0.6) }}>{t('vip.plan.series.prefix')}</span>
                      <TextInput value={prefix} maxLength={3} placeholder={t('vip.plan.series.prefixNone')} onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} className="!h-9 !w-24 text-center" />
                    </div>
                    <Btn tone="primary" className="w-full" onClick={() => { p.onStartSeries({ categoryId: c.zone_id, count, shape: p.defaultShape, prefix }); setSeriesFor(null); }}>
                      {t('vip.plan.series.place', { n: count, cat: c.name })}
                    </Btn>
                  </div>
                )}
              </div>
            );
          })}
          <p className="pt-2 text-[12px] leading-snug" style={{ color: INK(0.45) }}>{t('vip.plan.side.tablesHint')}</p>
        </>
      )}
    </div>
  );
}

function StartCard({ icon, label, on, onClick, disabled }: { icon: React.ReactNode; label: string; on?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="flex flex-col items-center justify-center gap-1.5 rounded-[12px] px-1.5 py-2.5 text-center text-[12px] leading-tight transition-colors disabled:opacity-40"
      style={{ background: SURFACE, border: `1px solid ${on ? INK(0.6) : BORDER}`, color: on ? INK(0.95) : INK(0.65) }}>
      {icon}{label}
    </button>
  );
}

export function categoryLine(c: VipCategory, t: (k: string, v?: Record<string, string | number>) => string, money: (n: number) => string): string {
  const parts: string[] = [];
  if (c.capacity) parts.push(t('vip.plan.side.pers', { n: c.capacity }));
  if (c.price != null) parts.push(money(c.price));
  if (c.payment_mode === 'on_site') parts.push(t('vip.plan.side.onSite'));
  else if (c.deposit != null && c.deposit > 0 && c.deposit_type === 'percentage' && c.deposit < 100) parts.push(t('vip.plan.side.deposit', { v: `${c.deposit} %` }));
  else if (c.deposit != null && c.deposit > 0 && c.deposit_type !== 'percentage' && c.price != null && c.deposit < c.price) parts.push(t('vip.plan.side.deposit', { v: money(c.deposit) }));
  else if (c.price != null) parts.push(t('vip.plan.side.fullOnline'));
  return parts.join(' · ');
}

