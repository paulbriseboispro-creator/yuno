/**
 * « Mes plans enregistrés » : la bibliothèque de plans d'un club ou d'un organisateur (vip_saved_plans). Enregistrer le
 * plan de l'éditeur sous un nom, le remplacer, renommer, supprimer ; APPLIQUER un plan au plan du club ou d'une soirée,
 * toujours avec une double validation qui dit ce qui est remplacé (règle de Paul du 09/12).
 */
import { useMemo, useState } from 'react';
import { Check, Library, Loader2, Pencil, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { toPlanV2 } from '../lib/plan';
import { VipRpcError } from '../lib/rpc';
import type { VipScope } from '../lib/types';
import type { VipEventOption } from '../lib/hooks';
import { VipConfirm } from '../shared/VipConfirm';
import { VipFloorPlan, type VipFloorPlanCategory } from '../shared/VipFloorPlan';
import type { EditorDoc } from './doc';
import { applySavedPlan, deleteSavedPlan, fetchTargetPlan, saveSavedPlan, targetKey, useInvalidatePlan, useSavedPlans, type PlanTarget, type SavedPlan } from './usePlanData';
import { Btn, TextInput } from './ui';
import { cleanLayout, INK, useT, BORDER, SURFACE } from './format';
import { AskUpdateCheckbox, impactNeedsConfirm, useCutConfirmContent, type Vip3dEditorGuard } from '../plan3d/console/editorGuard';
import type { Vip3dPlanImpact } from '../plan3d/types';

export interface SavedPlansDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: VipScope;
  doc: EditorDoc;
  dirty: boolean;
  /** Cible de l'éditeur (le plan ouvert). */
  current: PlanTarget;
  /** Cibles possibles d'une application (club + soirées, ou soirées de l'organisateur). */
  targets: { target: PlanTarget; label: string }[];
  /** Le plan ouvert a été remplacé : l'éditeur le recharge. */
  onAppliedToCurrent: () => void;
  formatDate: (iso: string) => string;
  /** Couleurs des catégories, pour les miniatures. */
  categories?: VipFloorPlanCategory[];
  /** Réservation en 3D : appliquer un plan peut couper la 3D (la base le dit à blanc). Absente = fenêtre d'avant. */
  vip3d?: Vip3dEditorGuard | null;
}

export function SavedPlansDialog(p: SavedPlansDialogProps) {
  const { t } = useT();
  const plans = useSavedPlans(p.scope);
  const invalidate = useInvalidatePlan();
  const [name, setName] = useState('');
  const [nameMissing, setNameMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [apply, setApply] = useState<{ plan: SavedPlan; targetIndex: number; currentCount: number | null; impact?: Vip3dPlanImpact | null } | null>(null);
  const [askUpdate, setAskUpdate] = useState(true);
  const [replace, setReplace] = useState<SavedPlan | null>(null);
  const [remove, setRemove] = useState<SavedPlan | null>(null);
  const curKey = targetKey(p.current);
  const defaultTarget = Math.max(0, p.targets.findIndex((x) => targetKey(x.target) === curKey));
  const layout = useMemo(() => cleanLayout(p.doc), [p.doc]);
  const count = (l: unknown) => toPlanV2(l).tables.length;
  const cats = p.categories ?? [];

  const saveNew = async () => {
    const n = name.trim();
    if (!n) { setNameMissing(true); return; }
    setNameMissing(false);
    setBusy(true);
    try {
      await saveSavedPlan({ venueId: p.scope.venueId, organizerUserId: p.scope.organizerUserId, name: n, layout, backgroundUrl: p.doc.backgroundUrl });
      setName('');
      toast.success(t('vip.plan.saved.created', { name: n }));
      plans.refetch();
    } catch (e) {
      toast.error(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic'));
    } finally { setBusy(false); }
  };

  const rename = async () => {
    if (!renaming || !renaming.name.trim()) return;
    try {
      await saveSavedPlan({ id: renaming.id, venueId: null, organizerUserId: null, name: renaming.name.trim(), layout: null, backgroundUrl: null });
      setRenaming(null);
      plans.refetch();
    } catch (e) {
      toast.error(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic'));
    }
  };

  // Réservation en 3D : la base dit à blanc si ce plan, appliqué à cette cible, couperait la 3D (`undefined` = en cours).
  const checkImpact = (plan: SavedPlan, i: number) => {
    const tp = p.targets[i];
    if (!p.vip3d || !tp) return;
    p.vip3d.check(plan.layout, tp.target).then((impact) => setApply((a) => (a && a.plan.id === plan.id && a.targetIndex === i ? { ...a, impact } : a)));
  };
  const openApply = async (plan: SavedPlan) => {
    setAskUpdate(true);
    setApply({ plan, targetIndex: defaultTarget, currentCount: null, impact: p.vip3d ? undefined : null });
    const tp = p.targets[defaultTarget];
    if (tp) fetchTargetPlan(tp.target).then((r) => setApply((a) => (a && a.plan.id === plan.id ? { ...a, currentCount: count((r.row ?? r.inherited)?.layout) } : a))).catch(() => {});
    checkImpact(plan, defaultTarget);
  };
  const chooseTarget = (i: number) => {
    setApply((a) => (a ? { ...a, targetIndex: i, currentCount: null, impact: p.vip3d ? undefined : null } : a));
    const tp = p.targets[i];
    if (tp) fetchTargetPlan(tp.target).then((r) => setApply((a) => (a && a.targetIndex === i ? { ...a, currentCount: count((r.row ?? r.inherited)?.layout) } : a))).catch(() => {});
    if (apply) checkImpact(apply.plan, i);
  };
  const cut = useCutConfirmContent(apply?.impact ?? null);
  const cuts3d = impactNeedsConfirm(apply?.impact);

  const applyTarget = apply ? p.targets[apply.targetIndex] : null;
  const applyIsCurrent = !!applyTarget && targetKey(applyTarget.target) === curKey;

  return (
    <>
      <Dialog open={p.open && !apply && !replace && !remove} onOpenChange={p.onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogTitle className="text-[18px] font-semibold">{t('vip.plan.saved.title')}</DialogTitle>
          <DialogDescription className="text-[13px]">{t('vip.plan.saved.lead')}</DialogDescription>

          <div className="mt-1 rounded-[14px] p-3" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
            <div className="mb-2 text-[13px] font-semibold" style={{ color: INK(0.9) }}>{t('vip.plan.saved.saveCurrent')}</div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <TextInput value={name} maxLength={60} placeholder={t('vip.plan.saved.namePh')} aria-label={t('vip.plan.saved.name')}
                onChange={(e) => { setName(e.target.value); if (nameMissing) setNameMissing(false); }} onKeyDown={(e) => { if (e.key === 'Enter') saveNew(); }} />
              <Btn tone="primary" disabled={busy} onClick={saveNew}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{t('vip.plan.saved.saveAs')}</Btn>
            </div>
            <p className="mt-1.5 text-[12px]" style={{ color: nameMissing ? 'var(--acc-ff5c63)' : INK(0.5) }}>
              {nameMissing ? t('vip.plan.saved.nameNeeded') : t('vip.plan.saved.saveAsHint', { n: p.doc.plan.tables.length })}
            </p>
          </div>

          {plans.isLoading && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => <div key={i} className="h-[236px] animate-pulse rounded-[14px]" style={{ background: INK(0.05) }} />)}
            </div>
          )}
          {plans.isError && (
            <div className="rounded-[14px] px-4 py-6 text-center" style={{ border: `1px solid ${INK(0.12)}` }}>
              <p className="text-[13.5px] font-semibold" style={{ color: INK(0.9) }}>{t('vip.plan.saved.loadError')}</p>
              <p className="mt-1 text-[12.5px]" style={{ color: INK(0.55) }}>{t('vip.plan.saved.loadErrorHint')}</p>
              <Btn size="sm" className="mt-3" onClick={() => plans.refetch()}>{t('vip.plan.saved.retry')}</Btn>
            </div>
          )}
          {plans.data?.length === 0 && (
            <div className="flex flex-col items-center rounded-[14px] px-4 py-10 text-center" style={{ border: `1px dashed ${INK(0.15)}` }}>
              <span className="mb-3 grid h-12 w-12 place-items-center rounded-full" style={{ background: INK(0.06), color: INK(0.6) }}><Library className="h-5 w-5" /></span>
              <p className="text-[14px] font-semibold" style={{ color: INK(0.92) }}>{t('vip.plan.saved.emptyTitle')}</p>
              <p className="mt-1 max-w-sm text-[12.5px]" style={{ color: INK(0.55) }}>{t('vip.plan.saved.emptyBody')}</p>
            </div>
          )}
          {!!plans.data?.length && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {plans.data.map((sp) => (
                <div key={sp.id} className="flex flex-col overflow-hidden rounded-[14px]" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
                  <div data-theme-island="dark" className="pointer-events-none" style={{ background: '#0A0A0C' }}>
                    <VipFloorPlan layout={sp.layout} categories={cats} backgroundUrl={sp.background_image_url} interactive={false} height={140} />
                  </div>
                  <div className="flex flex-1 flex-col p-3">
                    {renaming?.id === sp.id ? (
                      <div className="flex gap-2">
                        <TextInput autoFocus value={renaming.name} maxLength={60} aria-label={t('vip.plan.saved.name')} onChange={(e) => setRenaming({ id: sp.id, name: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(null); }} />
                        <Btn onClick={rename} aria-label={t('vip.confirm.confirm')}><Check className="h-4 w-4" /></Btn>
                      </div>
                    ) : (
                      <>
                        <div className="truncate text-[14px] font-semibold" style={{ color: INK(0.95) }} title={sp.name}>{sp.name}</div>
                        <div className="text-[12px]" style={{ color: INK(0.55) }}>{t('vip.plan.saved.meta', { n: count(sp.layout), date: p.formatDate(sp.updated_at) })}</div>
                      </>
                    )}
                    <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
                      <Btn size="sm" tone="primary" onClick={() => openApply(sp)}>{t('vip.plan.saved.apply')}</Btn>
                      <Btn size="sm" tone="ghost" onClick={() => setRenaming({ id: sp.id, name: sp.name })}><Pencil className="h-3.5 w-3.5" />{t('vip.plan.saved.rename')}</Btn>
                      <Btn size="sm" tone="danger" onClick={() => setRemove(sp)} aria-label={t('vip.plan.saved.delete')} title={t('vip.plan.saved.delete')}><Trash2 className="h-3.5 w-3.5" /></Btn>
                    </div>
                    <button type="button" onClick={() => setReplace(sp)} className="mt-2 self-start text-[12px] underline-offset-2 hover:underline" style={{ color: INK(0.55) }}>
                      {t('vip.plan.saved.replace')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {apply && applyTarget && (
        <VipConfirm
          open
          onOpenChange={(o) => { if (!o) setApply(null); }}
          title={cuts3d && cut ? cut.title : t('vip.plan.saved.applyTitle', { name: apply.plan.name })}
          description={cuts3d && cut ? cut.lead : undefined}
          summary={[
            { label: t('vip.plan.saved.applyPlan'), value: `${apply.plan.name} · ${t('vip.plan.side.nTables', { n: count(apply.plan.layout) })}` },
            { label: t('vip.plan.saved.applyTo'), value: applyTarget.label, tone: 'strong' },
            { label: t('vip.plan.saved.applyReplaces'), value: apply.currentCount === null ? '…' : apply.currentCount === 0 ? t('vip.plan.saved.applyNothing') : t('vip.plan.side.nTables', { n: apply.currentCount }) },
            ...(cuts3d && cut ? cut.rows : []),
          ]}
          confirmDisabled={apply.impact === undefined}
          changes={[
            t('vip.plan.saved.applyChange1'),
            t('vip.plan.saved.applyChange2'),
            t('vip.plan.saved.applyChange3'),
            ...(applyIsCurrent && p.dirty ? [t('vip.plan.saved.applyDirty')] : []),
          ]}
          confirmLabel={cuts3d && cut?.confirmLabel ? cut.confirmLabel : t('vip.plan.saved.applyGo')}
          onConfirm={async () => {
            await applySavedPlan(apply.plan.id, applyTarget.target);
            invalidate();
            if (p.vip3d) void p.vip3d.afterSave(apply.impact ?? null, cut?.kind === 'cut' && askUpdate, applyTarget.target);
            toast.success(t('vip.plan.saved.applied', { name: apply.plan.name, target: applyTarget.label }));
            if (applyIsCurrent) p.onAppliedToCurrent();
            setApply(null);
            p.onOpenChange(false);
          }}
        >
          {p.targets.length > 1 && (
            <label className="block">
              <span className="mb-1 block text-[12px]" style={{ color: INK(0.6) }}>{t('vip.plan.saved.applyTo')}</span>
              <select value={apply.targetIndex} onChange={(e) => chooseTarget(Number(e.target.value))}
                className="h-10 w-full rounded-[10px] px-2 text-[13.5px]" style={{ background: INK(0.04), color: INK(0.92), border: `1px solid ${INK(0.1)}` }}>
                {p.targets.map((x, i) => <option key={targetKey(x.target)} value={i}>{x.label}</option>)}
              </select>
            </label>
          )}
          {cuts3d && cut?.kind === 'cut' && <AskUpdateCheckbox checked={askUpdate} onChange={setAskUpdate} />}
        </VipConfirm>
      )}

      {replace && (
        <VipConfirm
          open
          onOpenChange={(o) => { if (!o) setReplace(null); }}
          title={t('vip.plan.saved.replaceTitle', { name: replace.name })}
          summary={[
            { label: t('vip.plan.saved.replaceOld'), value: t('vip.plan.side.nTables', { n: count(replace.layout) }) },
            { label: t('vip.plan.saved.replaceNew'), value: t('vip.plan.side.nTables', { n: p.doc.plan.tables.length }), tone: 'strong' },
          ]}
          changes={[t('vip.plan.saved.replaceChange')]}
          confirmLabel={t('vip.plan.saved.replaceGo')}
          onConfirm={async () => {
            await saveSavedPlan({ id: replace.id, venueId: null, organizerUserId: null, name: replace.name, layout, backgroundUrl: p.doc.backgroundUrl });
            toast.success(t('vip.plan.saved.replaced', { name: replace.name }));
            plans.refetch();
            setReplace(null);
          }}
        />
      )}

      {remove && (
        <VipConfirm
          open
          onOpenChange={(o) => { if (!o) setRemove(null); }}
          tone="danger"
          title={t('vip.plan.saved.deleteTitle', { name: remove.name })}
          summary={[{ label: t('vip.plan.saved.applyPlan'), value: `${remove.name} · ${t('vip.plan.side.nTables', { n: count(remove.layout) })}` }]}
          changes={[t('vip.plan.saved.deleteChange')]}
          confirmLabel={t('vip.plan.saved.delete')}
          onConfirm={async () => {
            await deleteSavedPlan(remove.id);
            plans.refetch();
            setRemove(null);
          }}
        />
      )}
    </>
  );
}
