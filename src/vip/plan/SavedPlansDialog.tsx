/**
 * « Mes plans enregistrés » : la bibliothèque de plans d'un club ou d'un organisateur (vip_saved_plans). Enregistrer le
 * plan de l'éditeur sous un nom, le remplacer, renommer, supprimer ; APPLIQUER un plan au plan du club ou d'une soirée,
 * toujours avec une double validation qui dit ce qui est remplacé (règle de Paul du 09/12).
 */
import { useMemo, useState } from 'react';
import { Check, Loader2, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { toPlanV2, planToLayout } from '../lib/plan';
import { VipRpcError } from '../lib/rpc';
import type { VipScope } from '../lib/types';
import type { VipEventOption } from '../lib/hooks';
import { VipConfirm } from '../shared/VipConfirm';
import type { EditorDoc } from './doc';
import { applySavedPlan, deleteSavedPlan, fetchTargetPlan, saveSavedPlan, targetKey, useInvalidatePlan, useSavedPlans, type PlanTarget, type SavedPlan } from './usePlanData';
import { Btn, INK, TextInput, useT, BORDER, SURFACE } from './ui';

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
}

export function SavedPlansDialog(p: SavedPlansDialogProps) {
  const { t } = useT();
  const plans = useSavedPlans(p.scope);
  const invalidate = useInvalidatePlan();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [apply, setApply] = useState<{ plan: SavedPlan; targetIndex: number; currentCount: number | null } | null>(null);
  const [replace, setReplace] = useState<SavedPlan | null>(null);
  const [remove, setRemove] = useState<SavedPlan | null>(null);
  const curKey = targetKey(p.current);
  const defaultTarget = Math.max(0, p.targets.findIndex((x) => targetKey(x.target) === curKey));
  const layout = useMemo(() => cleanLayout(p.doc), [p.doc]);
  const count = (l: unknown) => toPlanV2(l).tables.length;

  const saveNew = async () => {
    const n = name.trim();
    if (!n) return;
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

  const openApply = async (plan: SavedPlan) => {
    setApply({ plan, targetIndex: defaultTarget, currentCount: null });
    const tp = p.targets[defaultTarget];
    if (tp) fetchTargetPlan(tp.target).then((r) => setApply((a) => (a && a.plan.id === plan.id ? { ...a, currentCount: count((r.row ?? r.inherited)?.layout) } : a))).catch(() => {});
  };
  const chooseTarget = (i: number) => {
    setApply((a) => (a ? { ...a, targetIndex: i, currentCount: null } : a));
    const tp = p.targets[i];
    if (tp) fetchTargetPlan(tp.target).then((r) => setApply((a) => (a && a.targetIndex === i ? { ...a, currentCount: count((r.row ?? r.inherited)?.layout) } : a))).catch(() => {});
  };

  const applyTarget = apply ? p.targets[apply.targetIndex] : null;
  const applyIsCurrent = !!applyTarget && targetKey(applyTarget.target) === curKey;

  return (
    <>
      <Dialog open={p.open && !apply && !replace && !remove} onOpenChange={p.onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogTitle className="text-[18px] font-semibold">{t('vip.plan.saved.title')}</DialogTitle>
          <DialogDescription className="text-[13px]">{t('vip.plan.saved.lead')}</DialogDescription>

          <div className="mt-2 flex gap-2">
            <TextInput value={name} maxLength={60} placeholder={t('vip.plan.saved.namePh')} aria-label={t('vip.plan.saved.name')}
              onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveNew(); }} />
            <Btn tone="primary" disabled={!name.trim() || busy} onClick={saveNew}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t('vip.plan.saved.saveAs')}</Btn>
          </div>
          <p className="text-[12px]" style={{ color: INK(0.5) }}>{t('vip.plan.saved.saveAsHint')}</p>

          <div className="mt-2 max-h-[52vh] space-y-2 overflow-y-auto">
            {plans.isLoading && <p className="py-6 text-center text-[13px]" style={{ color: INK(0.5) }}>…</p>}
            {plans.data?.length === 0 && <p className="rounded-[12px] px-3 py-6 text-center text-[13px]" style={{ color: INK(0.5), border: `1px dashed ${INK(0.15)}` }}>{t('vip.plan.saved.none')}</p>}
            {plans.data?.map((sp) => (
              <div key={sp.id} className="rounded-[14px] p-3" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
                {renaming?.id === sp.id ? (
                  <div className="flex gap-2">
                    <TextInput autoFocus value={renaming.name} maxLength={60} aria-label={t('vip.plan.saved.name')} onChange={(e) => setRenaming({ id: sp.id, name: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(null); }} />
                    <Btn onClick={rename} aria-label={t('vip.confirm.confirm')}><Check className="h-4 w-4" /></Btn>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-semibold" style={{ color: INK(0.95) }}>{sp.name}</div>
                      <div className="text-[12px]" style={{ color: INK(0.55) }}>{t('vip.plan.saved.meta', { n: count(sp.layout), date: p.formatDate(sp.updated_at) })}</div>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button type="button" aria-label={t('vip.plan.saved.rename')} title={t('vip.plan.saved.rename')} onClick={() => setRenaming({ id: sp.id, name: sp.name })} className="rounded-full p-1.5" style={{ color: INK(0.5) }}><Pencil className="h-3.5 w-3.5" /></button>
                      <button type="button" aria-label={t('vip.plan.saved.delete')} title={t('vip.plan.saved.delete')} onClick={() => setRemove(sp)} className="rounded-full p-1.5" style={{ color: INK(0.5) }}><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <Btn size="sm" onClick={() => openApply(sp)}>{t('vip.plan.saved.apply')}</Btn>
                  <Btn size="sm" tone="ghost" onClick={() => setReplace(sp)}>{t('vip.plan.saved.replace')}</Btn>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {apply && applyTarget && (
        <VipConfirm
          open
          onOpenChange={(o) => { if (!o) setApply(null); }}
          title={t('vip.plan.saved.applyTitle', { name: apply.plan.name })}
          summary={[
            { label: t('vip.plan.saved.applyPlan'), value: `${apply.plan.name} · ${t('vip.plan.side.nTables', { n: count(apply.plan.layout) })}` },
            { label: t('vip.plan.saved.applyTo'), value: applyTarget.label, tone: 'strong' },
            { label: t('vip.plan.saved.applyReplaces'), value: apply.currentCount === null ? '…' : apply.currentCount === 0 ? t('vip.plan.saved.applyNothing') : t('vip.plan.side.nTables', { n: apply.currentCount }) },
          ]}
          changes={[
            t('vip.plan.saved.applyChange1'),
            t('vip.plan.saved.applyChange2'),
            t('vip.plan.saved.applyChange3'),
            ...(applyIsCurrent && p.dirty ? [t('vip.plan.saved.applyDirty')] : []),
          ]}
          confirmLabel={t('vip.plan.saved.applyGo')}
          onConfirm={async () => {
            await applySavedPlan(apply.plan.id, applyTarget.target);
            invalidate();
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

/** Ce qu'on enregistre : le plan v2, sans étiquette vide. */
export function cleanLayout(doc: EditorDoc): Record<string, unknown> {
  return planToLayout({ ...doc.plan, labels: doc.plan.labels.filter((l) => l.text.trim()) });
}
