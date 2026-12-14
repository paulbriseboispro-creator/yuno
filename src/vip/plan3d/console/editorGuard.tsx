/**
 * La 3D dans l'éditeur 2D (maquette `p5`) : AVANT `vip_save_floor_plan` et avant « Appliquer un plan enregistré »,
 * la base dit à blanc (`vip_3d_plan_impact`) si l'enregistrement couperait la 3D. Si oui : double validation
 * (« Votre plan 3D sera désactivé », ce qui change, case « Demander la mise à jour à Yuno » cochée). Sinon, quand une 3D
 * existe : le petit mot « Ce changement ne touche pas votre 3D. » La décision vient TOUJOURS de la base.
 *
 * Sans `useVip3dVisible()` (interrupteur éteint), la page ne crée pas de garde : l'éditeur reste celui d'aujourd'hui.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { VipScope } from '../../lib/types';
import { Loader2 } from 'lucide-react';
import { VipRpcError } from '../../lib/rpc';
import type { VipConfirmRow } from '../../shared/VipConfirm';
import { targetKey, type PlanTarget } from '../../plan/usePlanData';
import { fetchVip3dPlanImpact, requestVip3d, vip3dErrorCode } from '../api';
import type { Vip3dPlanImpact } from '../types';
import { useInvalidateVip3d, useVip3dState } from './data';
import { useDiffWords, type TableCategoryOf } from './DiffList';
import { usePlan3dT } from './i18n';
import { contactReady, diffLines, isRequestOpen, vip3dView } from './model';
import { Chk, INK, Modal, ModalActions, ModalSum, PBtn, Pill } from './ui3d';

export interface Vip3dEditorGuard {
  /** La 3D de cette portée est montrée aujourd'hui (pastille « 3D active » de la barre). */
  active: boolean;
  /** Une 3D (même coupée) ou une demande existe : le petit mot sous « Enregistrer » a un sens. */
  relevant: boolean;
  /** À blanc : cet enregistrement touche-t-il la 3D ? `null` = on ne sait pas (panne, fonction absente) : on enregistre. */
  check: (layout: unknown, target: PlanTarget) => Promise<Vip3dPlanImpact | null>;
  /** Après un enregistrement réussi : rafraîchir, proposer « Réactiver la 3D », demander la mise à jour si cochée. */
  afterSave: (impact: Vip3dPlanImpact | null, askUpdate: boolean, target: PlanTarget) => Promise<void>;
}

export function impactTarget(target: PlanTarget) {
  return target.kind === 'venue' ? { venueId: target.venueId } : { eventId: target.eventId };
}

/** Une confirmation est-elle due ? (coupure, ou soirée qui quitte la 3D du club). */
export function impactNeedsConfirm(impact: Vip3dPlanImpact | null | undefined): boolean {
  return !!impact && (impact.cuts || impact.loses_club_3d);
}

export function useVip3dEditorGuard({ scope, eventId, enabled, onOpen3d }: {
  scope: VipScope;
  eventId: string | null;
  enabled: boolean;
  /** Ouvre l'onglet 3D (`ask` : avec la fenêtre de demande de mise à jour). */
  onOpen3d: (ask: boolean) => void;
}): Vip3dEditorGuard | null {
  const { t } = usePlan3dT();
  const scope3d = useMemo(() => ({ venueId: scope.venueId, organizerUserId: scope.organizerUserId }), [scope.venueId, scope.organizerUserId]);
  const isOrg = !scope.venueId;
  const state = useVip3dState(scope3d, isOrg ? eventId : null, enabled);
  const invalidate = useInvalidateVip3d();
  const view = vip3dView(state.data);
  const active = view === 'active';
  const relevant = (view !== 'none' && view !== 'refused') || isRequestOpen(state.data?.request);

  const check = useCallback(async (layout: unknown, target: PlanTarget) => {
    try {
      return await fetchVip3dPlanImpact(impactTarget(target), layout);
    } catch {
      // Fonction absente, réseau, droit : on n'empêche jamais d'enregistrer. La base coupe la 3D de toute façon.
      return null;
    }
  }, []);

  const afterSave = useCallback(async (impact: Vip3dPlanImpact | null, askUpdate: boolean, target: PlanTarget) => {
    invalidate();
    if (!impact) return;
    if (impact.restores) {
      toast.success(t('vip.plan3d.save.restored'), { action: { label: t('vip.plan3d.cut.reactivate'), onClick: () => onOpen3d(false) } });
    }
    if (!impact.cuts || !askUpdate) return;
    const contact = state.data?.contact;
    if (!contactReady(contact)) { onOpen3d(true); return; }
    try {
      await requestVip3d(scope3d, {
        eventId: isOrg && target.kind === 'event' ? target.eventId : null,
        contactName: (contact?.name ?? '').trim(),
        contactPhone: contact?.phone ?? null,
        contactEmail: contact?.email ?? null,
      });
      toast.success(t('vip.plan3d.cut.updateAsked'));
      invalidate();
    } catch (e) {
      // Une demande est déjà ouverte : elle suit le plan, rien à refaire.
      if (vip3dErrorCode(e) === 'vip_3d_request_open') return;
      toast.error(t('vip.plan3d.err.updateNotSent'));
      onOpen3d(true);
    }
  }, [invalidate, t, onOpen3d, state.data?.contact, scope3d, isOrg]);

  return useMemo(() => (enabled ? { active, relevant, check, afterSave } : null), [enabled, active, relevant, check, afterSave]);
}

/** Lignes du résumé et phrase de la fenêtre, à partir de la réponse de la base. */
export function useCutConfirmContent(impact: Vip3dPlanImpact | null, categoryOf?: TableCategoryOf) {
  const { t } = usePlan3dT();
  const words = useDiffWords(categoryOf);
  if (!impact) return null;
  if (impact.cuts) {
    const rows: VipConfirmRow[] = diffLines(impact.diff).slice(0, 6).map((l) => ({ label: words.tag(l), value: words.text(l) }));
    rows.push({ label: t('vip.plan3d.cut.row3d'), value: t('vip.plan3d.cut.row3dValue'), tone: 'warn' });
    return { kind: 'cut' as const, title: t('vip.plan3d.cut.confirmTitle'), lead: words.lead(impact.diff), rows, confirmLabel: t('vip.plan3d.cut.saveGo') };
  }
  if (impact.loses_club_3d) {
    return {
      kind: 'loses' as const,
      title: t('vip.plan3d.loses.title'),
      lead: t('vip.plan3d.loses.change'),
      rows: [{ label: t('vip.plan3d.loses.row'), value: t('vip.plan3d.loses.rowValue'), tone: 'warn' as const }],
      confirmLabel: null,
    };
  }
  return null;
}

/** La case de la maquette : « Demander la mise à jour à Yuno », cochée par défaut. */
export function AskUpdateCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { t } = usePlan3dT();
  return <Chk checked={checked} onChange={onChange}>{t('vip.plan3d.cut.askCheckbox')}</Chk>;
}

/**
 * La fenêtre de double validation de l'éditeur (`p5`, à l'identique de la maquette : titre, phrase, résumé avec
 * « 3D · Désactivée dès l'enregistrement », case, « Annuler » / « Enregistrer et désactiver la 3D »).
 * `extraChanges` : ce que l'enregistrement change pour la vente (le résumé habituel de l'éditeur), pour qu'il n'y ait
 * qu'UNE fenêtre ; absent de la maquette, montré seulement quand il y a quelque chose à dire.
 */
export function Vip3dCutConfirm({ impact, open, onOpenChange, saveLabel, extraChanges, categoryOf, onConfirm }: {
  impact: Vip3dPlanImpact | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Libellé du bouton quand la 3D n'est pas coupée (soirée qui quitte la 3D du club) : « Enregistrer ». */
  saveLabel: string;
  extraChanges?: string[];
  categoryOf?: TableCategoryOf;
  onConfirm: (askUpdate: boolean) => Promise<unknown>;
}) {
  const { t } = usePlan3dT();
  const content = useCutConfirmContent(impact, categoryOf);
  const [askUpdate, setAskUpdate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setAskUpdate(true); setError(null); } }, [open]);
  if (!content) return null;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(content.kind === 'cut' && askUpdate);
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }} title={content.title} lead={content.lead}>
      <ModalSum rows={content.rows.map((r) => ({ label: r.label, value: r.value, warn: r.tone === 'warn' }))} />
      {!!extraChanges?.length && (
        <ul className="mt-3 space-y-1">
          {extraChanges.map((c, i) => <li key={i} className="text-[12.5px] leading-[1.45]" style={{ color: INK(0.62) }}>· {c}</li>)}
        </ul>
      )}
      {content.kind === 'cut' && <AskUpdateCheckbox checked={askUpdate} onChange={setAskUpdate} />}
      {error && <p role="alert" className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-ff5c63)' }}>{error}</p>}
      <ModalActions>
        <PBtn tone="ghost" disabled={busy} onClick={() => onOpenChange(false)}>{t('vip.plan3d.ask.cancel')}</PBtn>
        <PBtn tone="pri" disabled={busy} onClick={() => void go()}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{content.confirmLabel ?? saveLabel}</PBtn>
      </ModalActions>
    </Modal>
  );
}

/**
 * Sous la barre de l'éditeur : la pastille « 3D active » et, pendant une modification qui ne touche pas la 3D, le petit
 * mot « Ce changement ne touche pas votre 3D. » — demandé à la base, une seconde après la dernière modification.
 */
export function Vip3dSaveNote({ guard, layout, dirty, target }: { guard: Vip3dEditorGuard; layout: unknown; dirty: boolean; target: PlanTarget }) {
  const { t } = usePlan3dT();
  const [untouched, setUntouched] = useState(false);
  const key = targetKey(target);
  // La cible est décrite par sa clé (un objet neuf à chaque rendu ne doit pas relancer la question).
  const targetRef = useRef(target);
  targetRef.current = target;
  const { check, relevant } = guard;
  useEffect(() => {
    setUntouched(false);
    if (!dirty || !relevant) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      check(layout, targetRef.current).then((impact) => {
        if (alive) setUntouched(!!impact && !impact.cuts && !impact.loses_club_3d && !impact.changes_geometry);
      });
    }, 1000);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [layout, dirty, relevant, check, key]);
  if (!guard.active && !untouched) return null;
  return (
    <span className="inline-flex items-center gap-2">
      {untouched && <span className="text-[12px]" style={{ color: INK(0.55) }}>{t('vip.plan3d.save.untouched')}</span>}
      {guard.active && <Pill tone="g">{t('vip.plan3d.pill.3dActive')}</Pill>}
    </span>
  );
}
