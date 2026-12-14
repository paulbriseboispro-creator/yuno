/**
 * L'éditeur 2D du Plan de salle (remplace l'éditeur 3D) : état du document, annuler / rétablir, outils, clavier,
 * enregistrement explicite (contrôle, résumé de ce qui change pour la vente en double validation, conflit de version),
 * plans enregistrés, aperçu par le composant partagé VipFloorPlan. Monté avec `key` = la cible : changer de cible
 * (club ↔ soirée, autre soirée) repart d'un éditeur neuf.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Eye, Grid3x3, Hand, Image as ImageIcon, Library, Loader2, Magnet, Maximize2, Minus, MousePointer2, Plus, Redo2, Save, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { tableNumber } from '../lib/plan';
import { VipRpcError } from '../lib/rpc';
import type { PlanElementKind, VipCategory, VipScope } from '../lib/types';
import { useVipSeesSales, type VipEventOption } from '../lib/hooks';
import { VipConfirm } from '../shared/VipConfirm';
import { PlanCanvas, type CanvasTool, type PlanCanvasHandle } from './PlanCanvas';
import { PlanInspector } from './PlanInspector';
import { PlanSidebar } from './PlanSidebar';
import { PlanPreviewDialog } from './PlanPreviewDialog';
import { SavedPlansDialog } from './SavedPlansDialog';
import { cleanLayout, INK, useT, BORDER, SURFACE, RED } from './format';
import {
  addElement, addLabel, addTables, addWall, allRefs, deleteItems, docFromLayout, docSignature, duplicateItems, itemBox, moveEach,
  moveItems, pruneSelection, renumberPatch, setBackground, takenNumbers, updateTables, type EditorCategory, type EditorDoc, type Selection,
} from './doc';
import { alignDeltas, distributeDeltas, rescaleBackground, snapVec, DEFAULT_SERIES_GAP, DEFAULT_TABLE_SIZE, GRID_STEP, type AlignMode, type Box, type Vec } from './geometry';
import { nextNumbers, sequenceNumbers, compareNumbers, sharedPrefix } from './numbers';
import { blockingIssues, heldTables, planDiff, planIssues, type PlanIssue } from './checks';
import { cancel, commit, initHistory, preview, push, redo, undo, type History } from './history';
import {
  checkPlan, fetchTargetPlan, imageSize, saveFloorPlan, setTableBlock, uploadPlanPhoto, useEventBlocks, useHeldReservations, useInvalidatePlan,
  PlanSaveError, type PlanTarget, type TargetPlan,
} from './usePlanData';
import { Btn, Kbd } from './ui';
import { impactNeedsConfirm, Vip3dCutConfirm, Vip3dSaveNote, type Vip3dEditorGuard } from '../plan3d/console/editorGuard';
import type { Vip3dPlanImpact } from '../plan3d/types';

export interface SeriesConfig {
  categoryId: string;
  count: number;
  shape: 'round' | 'square';
  prefix: string;
}

type Tool = { kind: 'select' } | { kind: 'tables'; cfg: SeriesConfig } | { kind: 'wall' } | { kind: 'background' };

export interface PlanEditorProps {
  scope: VipScope;
  target: PlanTarget;
  targetLabel: string;
  /** Cibles d'application d'un plan enregistré et du sélecteur de pied de page. */
  targets: { target: PlanTarget; label: string }[];
  onTarget?: (t: PlanTarget) => void;
  initial: TargetPlan;
  categories: VipCategory[];
  events: VipEventOption[];
  eventId: string | null;
  onReload: () => void;
  /** Réservation en 3D : la garde qui demande à la base si un enregistrement coupe la 3D. Absente = éditeur d'avant. */
  vip3d?: Vip3dEditorGuard | null;
}

const isTyping = (el: EventTarget | null) => {
  const n = el as HTMLElement | null;
  return !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' || n.isContentEditable);
};

export function PlanEditor(p: PlanEditorProps) {
  const { t, language } = useT();
  const isMobile = useIsMobile();
  const fullEditing = !isMobile;
  const canvas = useRef<PlanCanvasHandle>(null);
  const invalidate = useInvalidatePlan();
  const tableWord = language === 'es' ? 'Mesa' : 'Table';

  const source = p.initial.row ?? p.initial.inherited;
  const initialDoc = useMemo(() => docFromLayout(source?.layout ?? null, source?.background_image_url ?? null), [source]);
  const [h, setH] = useState<History<EditorDoc>>(() => initHistory(initialDoc));
  const doc = h.present;
  const [base, setBase] = useState<{ doc: EditorDoc; updatedAt: string | null; savedAt: string | null }>(() => ({ doc: initialDoc, updatedAt: p.initial.row?.updated_at ?? null, savedAt: null }));
  const [selection, setSelection] = useState<Selection>([]);
  const [tool, setTool] = useState<Tool>({ kind: 'select' });
  const [defaultShape, setDefaultShape] = useState<'round' | 'square'>('round');
  const [snapOn, setSnapOn] = useState(true);
  const [showBg, setShowBg] = useState(() => !!initialDoc.backgroundUrl && initialDoc.plan.background?.visible !== false);
  const [imgSize, setImgSize] = useState<{ width: number; height: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [liveAngle, setLiveAngle] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'warn' | 'error' | 'info'; text: string } | null>(null);
  const [issues, setIssues] = useState<PlanIssue[] | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [conflictAction, setConflictAction] = useState<'theirs' | 'mine' | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  // Réservation en 3D : la réponse de la base qui demande une confirmation, et ce qui accompagne l'enregistrement.
  const [cut3d, setCut3d] = useState<Vip3dPlanImpact | null>(null);
  const pending3d = useRef<{ impact: Vip3dPlanImpact | null; ask: boolean } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [blockAsk, setBlockAsk] = useState<{ tableId: string; blocked: boolean } | null>(null);
  const [blockReason, setBlockReason] = useState('');
  const targetEventId = p.target.kind === 'event' ? p.target.eventId : null;
  const blockEvents = useMemo(() => (targetEventId ? p.events.filter((e) => e.id === targetEventId) : p.events.filter((e) => (e.endAt ? new Date(e.endAt).getTime() : new Date(e.startAt).getTime() + 8 * 3600_000) > Date.now()).slice().reverse()), [p.events, targetEventId]);
  const [blockEventId, setBlockEventId] = useState<string | null>(() => blockEvents[0]?.id ?? null);
  useEffect(() => { if (!blockEventId && blockEvents[0]) setBlockEventId(blockEvents[0].id); }, [blockEvents, blockEventId]);
  const blocks = useEventBlocks(blockEventId);
  const blockedIds = useMemo(() => new Set((blocks.data ?? []).map((b) => b.table_id)), [blocks.data]);
  const blockReasons = useMemo(() => new Map((blocks.data ?? []).map((b) => [b.table_id, b.reason])), [blocks.data]);
  const heldQ = useHeldReservations(p.target);
  const held = useMemo(() => heldTables(heldQ.data ?? []), [heldQ.data]);

  const fmtMoney = useMemo(() => new Intl.NumberFormat(language === 'en' ? 'en-GB' : language === 'es' ? 'es-ES' : 'fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }), [language]);
  const money = useCallback((n: number) => fmtMoney.format(n), [fmtMoney]);
  const fmtDate = useCallback((iso: string) => new Date(iso).toLocaleDateString(language === 'en' ? 'en-GB' : language === 'es' ? 'es-ES' : 'fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }), [language]);
  const fmtTime = useCallback((iso: string) => new Date(iso).toLocaleTimeString(language === 'en' ? 'en-GB' : language === 'es' ? 'es-ES' : 'fr-FR', { hour: '2-digit', minute: '2-digit' }), [language]);

  const catById = useMemo(() => new Map(p.categories.map((c) => [c.zone_id, c])), [p.categories]);
  const editorCats: EditorCategory[] = useMemo(() => p.categories.map((c) => ({ zone_id: c.zone_id, name: c.name, color: c.color, capacity: c.capacity, price: c.price })), [p.categories]);
  const colorOf = useCallback((z: string | undefined) => (z && catById.get(z)?.color) || '#A1A1AA', [catById]);

  // ── Historique ─────────────────────────────────────────────────────────────────────────────────
  const change = useCallback((next: EditorDoc, key?: string) => setH((x) => push(x, next, key ?? null)), []);
  const previewDoc = useCallback((next: EditorDoc) => setH((x) => preview(x, next)), []);
  const commitGesture = useCallback(() => setH((x) => commit(x, (a, b) => docSignature(a) === docSignature(b))), []);
  const cancelGesture = useCallback(() => setH((x) => cancel(x)), []);
  const doUndo = useCallback(() => setH((x) => undo(x)), []);
  const doRedo = useCallback(() => setH((x) => redo(x)), []);
  useEffect(() => { setSelection((s) => { const n = pruneSelection(doc.plan, s); return n.length === s.length ? s : n; }); }, [doc.plan]);

  const dirty = docSignature(doc) !== docSignature(base.doc);

  // Taille réelle de la photo (le calque garde ses proportions).
  useEffect(() => {
    if (!doc.backgroundUrl) { setImgSize(null); return; }
    let alive = true;
    imageSize(doc.backgroundUrl).then((s) => { if (alive) setImgSize(s.width ? s : null); });
    return () => { alive = false; };
  }, [doc.backgroundUrl]);

  // ── Garde « modifications non enregistrées » (barre globale, sortie protégée, brouillon local) ──────
  const guardValue = useMemo(() => ({ doc, base: base.updatedAt }), [doc, base.updatedAt]);
  const requestSaveRef = useRef<() => Promise<boolean>>(async () => false);
  const guard = useUnsavedGuard({
    scope: `vip-plan:${p.target.kind === 'venue' ? p.target.venueId : p.target.eventId}`,
    label: t('vip.page.plan'),
    ready: true,
    value: guardValue,
    onRestore: (v) => {
      if (v.doc) setH((x) => push(x, v.doc));
      // Un brouillon pris sur une version plus ancienne : l'enregistrement le dira (conflit), il n'écrase rien en silence.
      if (v.base !== undefined && v.base !== base.updatedAt) setBase((b) => ({ ...b, updatedAt: v.base ?? b.updatedAt }));
    },
    onSave: () => requestSaveRef.current(),
  });

  // ── Contrôles et enregistrement ────────────────────────────────────────────────────────────────
  const catName = useCallback((z: string | undefined) => (z ? catById.get(z)?.name ?? null : null), [catById]);
  const diff = useMemo(() => planDiff(base.doc.plan, doc.plan, catName), [base.doc.plan, doc.plan, catName]);
  const liveIssues = useMemo(() => planIssues(doc.plan, p.categories.map((c) => c.zone_id)), [doc.plan, p.categories]);
  const flagged = useMemo(() => new Set((issues ?? []).flatMap((i) => i.tableIds)), [issues]);

  const performSave = useCallback(async (expected: string | null): Promise<boolean> => {
    setSaving(true);
    try {
      const layout = cleanLayout(doc);
      await checkPlan(layout);
      const res = await saveFloorPlan(p.target, layout, doc.backgroundUrl, expected);
      setBase({ doc, updatedAt: res.updated_at, savedAt: new Date().toISOString() });
      guard.markSaved({ doc, base: res.updated_at });
      if (p.vip3d) void p.vip3d.afterSave(pending3d.current?.impact ?? null, pending3d.current?.ask ?? false, p.target);
      pending3d.current = null;
      setIssues(null);
      setConflict(false);
      invalidate();
      toast.success(t('vip.plan.save.done'));
      return true;
    } catch (e) {
      if (e instanceof VipRpcError && e.code === 'vip_plan_changed') { setConflict(true); return false; }
      if (e instanceof PlanSaveError && e.tableId) {
        const tb = doc.plan.tables.find((x) => x.id === e.tableId) ?? base.doc.plan.tables.find((x) => x.id === e.tableId);
        setNotice({ tone: 'error', text: t('vip.plan.err.heldNamed', { n: tb ? tableNumber(tb) : '?' }) });
        heldQ.refetch();
        return false;
      }
      if (e instanceof PlanSaveError && e.key === 'vip.plan.err.duplicate') {
        setNotice({ tone: 'error', text: t('vip.plan.err.duplicate', { n: e.raw }) });
        setIssues(planIssues(doc.plan, p.categories.map((c) => c.zone_id)));
        return false;
      }
      if (e instanceof PlanSaveError && e.key === 'vip.plan.err.packLimit') { setNotice({ tone: 'error', text: e.raw }); return false; }
      throw e;
    } finally {
      setSaving(false);
    }
  }, [doc, p.target, p.vip3d, guard, invalidate, t, base.doc.plan.tables, heldQ, p.categories]);

  /** Bouton Enregistrer (et barre globale) : contrôle, puis enregistre direct si rien ne change pour la vente, sinon résumé. */
  const requestSave = useCallback(async (): Promise<boolean> => {
    setNotice(null);
    const blocking = blockingIssues(liveIssues);
    if (blocking.length) { setIssues(liveIssues); return false; }
    // Réservation en 3D : la base dit à blanc si cet enregistrement coupe la 3D (fenêtre de double validation).
    pending3d.current = null;
    if (p.vip3d) {
      const impact = await p.vip3d.check(cleanLayout(doc), p.target);
      if (impactNeedsConfirm(impact)) { setCut3d(impact); return false; }
      pending3d.current = { impact, ask: false };
    }
    if (!diff.salesNeutral) { setConfirmSave(true); return false; }
    try { return await performSave(base.updatedAt); } catch (e) {
      setNotice({ tone: 'error', text: e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic') });
      return false;
    }
  }, [liveIssues, diff.salesNeutral, performSave, base.updatedAt, t, p.vip3d, p.target, doc]);
  requestSaveRef.current = requestSave;

  // ── Gestes de l'éditeur ────────────────────────────────────────────────────────────────────────
  const deleteSelection = useCallback(() => {
    if (!selection.length) return;
    const blockedRefs = selection.filter((r) => r.kind === 'table' && held.has(r.id));
    const rest = selection.filter((r) => !(r.kind === 'table' && held.has(r.id)));
    if (rest.length) change(deleteItems(doc, rest));
    if (blockedRefs.length) {
      const first = held.get(blockedRefs[0].id)![0];
      const nums = blockedRefs.map((r) => { const tb = doc.plan.tables.find((x) => x.id === r.id); return tb ? tableNumber(tb) : '?'; }).sort(compareNumbers);
      setNotice({ tone: 'warn', text: t(nums.length > 1 ? 'vip.plan.del.heldMany' : 'vip.plan.del.held', { n: nums.join(', '), name: first.guestName ?? '—', event: first.eventTitle ?? '', date: first.eventStart ? fmtDate(first.eventStart) : '' }) });
      setSelection(blockedRefs);
    } else setSelection([]);
  }, [selection, held, doc, change, t, fmtDate]);

  const duplicateSelection = useCallback(() => {
    if (!selection.length) return;
    const tCount = selection.filter((r) => r.kind === 'table').length;
    const nums = nextNumbers(takenNumbers(doc.plan), tCount);
    const { doc: next, refs } = duplicateItems(doc, selection, { x: GRID_STEP * 4, y: GRID_STEP * 4 }, nums, tableWord);
    change(next);
    setSelection(refs);
  }, [selection, doc, change, tableWord]);

  const boxesOf = useCallback((sel: Selection) => sel.map((r) => itemBox(doc.plan, r)).filter((b): b is Box => !!b), [doc.plan]);
  const align = useCallback((mode: AlignMode) => change(moveEach(doc, selection, alignDeltas(boxesOf(selection), mode))), [doc, selection, boxesOf, change]);
  const distribute = useCallback((axis: 'h' | 'v' | 'line') => change(moveEach(doc, selection, distributeDeltas(boxesOf(selection), axis))), [doc, selection, boxesOf, change]);

  const renumber = useCallback((start: number, prefix: string) => {
    const ids = selection.filter((r) => r.kind === 'table').map((r) => r.id);
    const tabs = doc.plan.tables.filter((x) => ids.includes(x.id));
    // Ordre de lecture : de gauche à droite, puis de haut en bas (par rangées de la hauteur d'une table).
    const ordered = [...tabs].sort((a, b) => (Math.abs(a.y - b.y) > DEFAULT_TABLE_SIZE * 0.75 ? a.y - b.y : a.x - b.x));
    const nums = sequenceNumbers(ordered.length, start, prefix);
    const clash = takenNumbers(doc.plan, ids).filter((n) => nums.some((m) => m.toUpperCase() === n.toUpperCase()));
    if (clash.length) { setNotice({ tone: 'warn', text: t('vip.plan.renumber.clash', { n: clash.join(', ') }) }); return; }
    let next = doc;
    ordered.forEach((tb, i) => { next = updateTables(next, [tb.id], (x) => renumberPatch(x, nums[i], tableWord)); });
    change(next);
    setNotice(null);
  }, [selection, doc, change, t, tableWord]);

  /** Lettre de la série : celle que le pro a tapée, sinon celle que portent déjà les tables de la catégorie. */
  const seriesPrefix = useCallback((cfg: SeriesConfig) => cfg.prefix
    || sharedPrefix(doc.plan.tables.filter((tb) => tb.zoneId === cfg.categoryId).map((tb) => tableNumber(tb))), [doc.plan.tables]);

  const startSeries = useCallback((cfg: SeriesConfig) => { setSelection([]); setTool({ kind: 'tables', cfg }); setNotice(null); }, []);

  const placeSeries = useCallback((centers: Vec[], angle: number) => {
    if (tool.kind !== 'tables') return;
    const cat = editorCats.find((c) => c.zone_id === tool.cfg.categoryId) ?? null;
    const nums = nextNumbers(takenNumbers(doc.plan), centers.length, seriesPrefix(tool.cfg));
    const { doc: next, refs } = addTables(doc, centers.map((c, i) => ({ center: c, number: nums[i], shape: tool.cfg.shape, rotation: angle })), cat, tableWord);
    change(next);
    setSelection(refs);
  }, [tool, editorCats, doc, change, tableWord, seriesPrefix]);

  const finishWall = useCallback((pts: Vec[]) => {
    const { doc: next, ref } = addWall(doc, pts);
    change(next);
    setSelection([ref]);
  }, [doc, change]);

  const center = () => snapVec(canvas.current?.viewCenter() ?? { x: doc.plan.canvas.width / 2, y: doc.plan.canvas.height / 2 });
  const addEl = (kind: PlanElementKind) => {
    const { doc: next, ref } = addElement(doc, kind, center(), t(`vip.plan.el.${kind}`));
    change(next); setSelection([ref]); setTool({ kind: 'select' });
  };
  const addText = () => {
    const { doc: next, ref } = addLabel(doc, t('vip.plan.labelDefault'), center());
    change(next); setSelection([ref]); setTool({ kind: 'select' });
  };

  const onUploadPhoto = async (file: File) => {
    setUploading(true);
    try {
      const up = await uploadPlanPhoto(file, p.target);
      change(setBackground(doc, { url: up.url, opacity: 0.45, visible: true, scale: 1, offset: { x: 0, y: 0 } }));
      setImgSize(up.width ? { width: up.width, height: up.height } : null);
      setShowBg(true);
      setTool({ kind: 'background' });
      setTimeout(() => canvas.current?.fit(), 50);
      toast.success(t('vip.plan.bg.uploaded'));
    } catch {
      toast.error(t('vip.plan.bg.uploadFailed'));
    } finally { setUploading(false); }
  };

  const bgScale = doc.plan.bgScale ?? 1;
  const onBackground = (patch: { visible?: boolean; opacity?: number; scale?: number }) => {
    if (patch.visible !== undefined) setShowBg(patch.visible);
    let next = doc;
    if (patch.scale !== undefined) {
      const r = rescaleBackground(doc.plan.canvas, imgSize, { scale: bgScale, offset: doc.plan.bgOffset ?? { x: 0, y: 0 } }, patch.scale);
      next = setBackground(next, { scale: r.scale, offset: r.offset });
    }
    next = setBackground(next, { opacity: patch.opacity, visible: patch.visible });
    change(next, patch.opacity !== undefined ? 'bg-opacity' : patch.scale !== undefined ? 'bg-scale' : undefined);
  };

  // ── Clavier ────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('[role="dialog"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
      if (mod && k === 'y') { e.preventDefault(); doRedo(); return; }
      if (mod && k === 's') { e.preventDefault(); void requestSave(); return; }
      if (mod && k === 'd') { e.preventDefault(); duplicateSelection(); return; }
      if (mod && k === 'a') { e.preventDefault(); setSelection(allRefs(doc.plan)); return; }
      if (e.key === 'Escape') { if (tool.kind !== 'select') setTool({ kind: 'select' }); else setSelection([]); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection.length) { e.preventDefault(); deleteSelection(); return; }
      if (e.key.startsWith('Arrow') && selection.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        change(moveItems(doc, selection, dx, dy), 'nudge');
        return;
      }
      if (!mod && k === 'v') setTool({ kind: 'select' });
      if (!mod && k === 'w' && fullEditing) { setSelection([]); setTool({ kind: 'wall' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, selection, tool.kind, fullEditing, doUndo, doRedo, requestSave, duplicateSelection, deleteSelection, change]);

  // ── Chiffres du haut (maquette : Tables, Places, par catégorie, Si tout est vendu) ──────────────
  const countByZone = useMemo(() => {
    const m = new Map<string, number>();
    for (const tb of doc.plan.tables) if (tb.zoneId) m.set(tb.zoneId, (m.get(tb.zoneId) ?? 0) + 1);
    return m;
  }, [doc.plan.tables]);
  const seats = doc.plan.tables.reduce((s, tb) => s + (tb.capacity ?? catById.get(tb.zoneId ?? '')?.capacity ?? 0), 0);
  const seesSales = useVipSeesSales();
  const allSold = doc.plan.tables.reduce((s, tb) => s + (tb.blocked ? 0 : catById.get(tb.zoneId ?? '')?.price ?? 0), 0);

  const canvasTool: CanvasTool = tool.kind === 'tables'
    ? { kind: 'tables', count: tool.cfg.count, spacing: DEFAULT_TABLE_SIZE + DEFAULT_SERIES_GAP, shape: tool.cfg.shape, color: colorOf(tool.cfg.categoryId), numbers: nextNumbers(takenNumbers(doc.plan), tool.cfg.count, seriesPrefix(tool.cfg)) }
    : tool;

  const toolCat = tool.kind === 'tables' ? catById.get(tool.cfg.categoryId) : null;
  const banner = tool.kind === 'tables' && toolCat
    ? t(tool.cfg.count > 1 ? 'vip.plan.banner.series' : 'vip.plan.banner.one', { n: tool.cfg.count, cat: toolCat.name })
    : tool.kind === 'wall' ? t(fullEditing ? 'vip.plan.banner.wall' : 'vip.plan.banner.wallTouch')
    : tool.kind === 'background' ? t('vip.plan.banner.frame') : null;

  const savedIds = useMemo(() => new Set(base.doc.plan.tables.map((x) => x.id)), [base.doc.plan.tables]);
  const hasSelection = selection.length > 0;
  // Bouton de souris / doigt appuyé sur le plan : le panneau attend qu'on relâche pour s'ouvrir.
  const [pressing, setPressing] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  useEffect(() => {
    if (!pressing) return;
    const up = () => setPressing(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, [pressing]);
  useEffect(() => {
    // Ouvrir ou fermer change la largeur du plan : jamais pendant un geste (lasso, glisser), seulement au relâchement.
    if (!pressing) setPanelOpen(hasSelection);
  }, [hasSelection, pressing]);

  const saveSummary = [
    { label: t('vip.plan.save.target'), value: p.targetLabel },
    { label: t('vip.plan.save.tables'), value: `${base.doc.plan.tables.length} → ${doc.plan.tables.length}`, tone: 'strong' as const },
  ];
  const saveChanges = [
    ...(diff.added.length ? [t(diff.added.length === 1 ? 'vip.plan.save.addedOne' : 'vip.plan.save.added', { n: diff.added.length, list: diff.added.slice(0, 12).join(', ') })] : []),
    ...(diff.removed.length ? [t(diff.removed.length === 1 ? 'vip.plan.save.removedOne' : 'vip.plan.save.removed', { n: diff.removed.length, list: diff.removed.slice(0, 12).join(', ') })] : []),
    ...diff.renumbered.slice(0, 6).map((r) => t('vip.plan.save.renumbered', { from: r.from, to: r.to })),
    ...(diff.renumbered.length > 6 ? [t(diff.renumbered.length === 7 ? 'vip.plan.save.renumberedMoreOne' : 'vip.plan.save.renumberedMore', { n: diff.renumbered.length - 6 })] : []),
    ...diff.recategorized.slice(0, 6).map((r) => t('vip.plan.save.recategorized', { n: r.number, cat: r.to ?? '—' })),
    ...(diff.recategorized.length > 6 ? [t(diff.recategorized.length === 7 ? 'vip.plan.save.recategorizedMoreOne' : 'vip.plan.save.recategorizedMore', { n: diff.recategorized.length - 6 })] : []),
    // Une table réservée qui change de catégorie : la réservation garde la formule achetée (son prix, son acompte),
    // la table affiche la nouvelle. On le dit avant d'enregistrer, nom et soirée à l'appui.
    ...diff.recategorized.filter((r) => held.has(r.id)).flatMap((r) => (held.get(r.id) ?? []).map((h) =>
      t('vip.plan.save.recategorizedHeld', { n: r.number, name: h.guestName ?? '—', from: r.from ?? '—', event: h.eventTitle ?? '', date: h.eventStart ? fmtDate(h.eventStart) : '' }))),
    t('vip.plan.save.live'),
  ];

  const layout3d = useMemo(() => (p.vip3d ? cleanLayout(doc) : null), [p.vip3d, doc]);
  const categoryOf3d = useCallback((id: string) => catName((doc.plan.tables.find((x) => x.id === id) ?? base.doc.plan.tables.find((x) => x.id === id))?.zoneId), [catName, doc.plan.tables, base.doc.plan.tables]);

  const statusLine = saving ? t('vip.plan.status.saving')
    : dirty ? t('vip.plan.status.dirty')
    : base.savedAt ? t('vip.plan.status.savedAt', { time: fmtTime(base.savedAt) })
    : p.initial.row ? t('vip.plan.status.savedOn', { date: fmtDate(p.initial.row.updated_at), time: fmtTime(p.initial.row.updated_at) })
    : p.initial.inherited ? t('vip.plan.status.inherited') : t('vip.plan.status.new');

  // ── Rendu ──────────────────────────────────────────────────────────────────────────────────────
  const inspector = (
    <PlanInspector doc={doc} selection={selection} categories={p.categories} held={held} fullEditing={fullEditing} tableWord={tableWord}
      blockEvents={blockEvents} blockEventId={blockEventId} onBlockEvent={setBlockEventId} blockedIds={blockedIds} blockReasons={blockReasons}
      savedIds={savedIds} onChange={change} onDelete={deleteSelection} onDuplicate={duplicateSelection} onAlign={align} onDistribute={distribute}
      onRenumber={renumber} onBlock={(tableId, blocked) => { setBlockReason(''); setBlockAsk({ tableId, blocked }); }} onClose={() => setSelection([])}
      money={money} formatDate={fmtDate} />
  );

  const sidebar = (
    <PlanSidebar scope={p.scope} eventId={p.eventId} categories={p.categories} countByZone={countByZone} fullEditing={fullEditing}
      series={tool.kind === 'tables' ? tool.cfg : null} defaultShape={defaultShape} onDefaultShape={setDefaultShape} onStartSeries={startSeries}
      onWallTool={() => { setSelection([]); setTool((x) => (x.kind === 'wall' ? { kind: 'select' } : { kind: 'wall' })); }} wallActive={tool.kind === 'wall'}
      onAddElement={addEl} onAddLabel={addText} onOpenSavedPlans={() => setSavedOpen(true)} onClearRoom={() => setClearOpen(true)}
      background={{ url: doc.backgroundUrl, visible: showBg, opacity: doc.plan.background?.opacity ?? 0.45, scale: bgScale, framing: tool.kind === 'background', uploading }}
      onUploadPhoto={onUploadPhoto} onBackground={onBackground}
      onToggleFraming={() => { setSelection([]); setShowBg(true); setTool((x) => (x.kind === 'background' ? { kind: 'select' } : { kind: 'background' })); }}
      onRemovePhoto={() => { change(setBackground(doc, { url: null })); setShowBg(false); if (tool.kind === 'background') setTool({ kind: 'select' }); }}
      money={money} />
  );

  return (
    <div className="space-y-3">
      {/* Barre d'état et d'actions */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px]"
          style={{ background: dirty ? 'rgba(242,178,60,0.12)' : SURFACE, border: `1px solid ${dirty ? 'rgba(242,178,60,0.45)' : BORDER}`, color: dirty ? 'var(--acc-fbbf24)' : INK(0.65) }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: dirty ? '#F2B23C' : '#22C55E' }} />{statusLine}
        </span>
        <span className="hidden text-[12px] lg:inline" style={{ color: INK(0.45) }}>{t('vip.plan.sameEverywhere')}</span>
        <span className="flex-1" />
        <Btn onClick={() => setSavedOpen(true)}><Library className="h-4 w-4" /><span className="hidden sm:inline">{t('vip.plan.saved.title')}</span></Btn>
        <Btn onClick={() => setPreviewOpen(true)}><Eye className="h-4 w-4" /><span className="hidden sm:inline">{t('vip.plan.preview.open')}</span></Btn>
        {!saving && !dirty && !!p.initial.row && (
          <span className="text-[12px]" style={{ color: INK(0.55) }}>
            {t('vip.plan.save.nothingNew')}{' '}
            <button type="button" className="font-semibold underline underline-offset-2" style={{ color: INK(0.8) }} onClick={() => setSavedOpen(true)}>{t('vip.plan.save.keepCopy')}</button>
          </span>
        )}
        {p.vip3d && <Vip3dSaveNote guard={p.vip3d} layout={layout3d} dirty={dirty} target={p.target} />}
        <Btn tone={dirty ? 'primary' : 'default'} disabled={saving || (!dirty && !!p.initial.row)} title={!dirty && p.initial.row ? t('vip.plan.save.nothingNew') : undefined} onClick={() => void requestSave()}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{t('vip.plan.save.button')}
        </Btn>
      </div>

      {/* Chiffres */}
      <div className="flex overflow-x-auto rounded-[14px]" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
        <Stat label={t('vip.plan.stat.tables')} value={String(doc.plan.tables.length)} />
        <Stat label={t('vip.plan.stat.seats')} value={String(seats)} />
        {p.categories.map((c) => (
          <Stat key={c.zone_id} label={c.name} color={c.color} value={String(countByZone.get(c.zone_id) ?? 0)}
            small={`${t('vip.plan.stat.tablesWord')}${seesSales && c.price != null ? ` · ${money((countByZone.get(c.zone_id) ?? 0) * c.price)}` : ''}`} />
        ))}
        {seesSales && <Stat label={t('vip.plan.stat.allSold')} value={money(allSold)} />}
      </div>

      {conflict && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[14px] px-4 py-3" style={{ background: 'rgba(232,25,44,0.08)', border: '1px solid rgba(232,25,44,0.35)' }}>
          <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: RED }} />
          <div className="min-w-0 flex-1 text-[13px]" style={{ color: INK(0.9) }}><b>{t('vip.plan.conflict.title')}</b> {t('vip.plan.conflict.body')}</div>
          <Btn size="sm" onClick={() => setConflictAction('theirs')}>{t('vip.plan.conflict.theirs')}</Btn>
          <Btn size="sm" tone="primary" onClick={() => setConflictAction('mine')}>{t('vip.plan.conflict.mine')}</Btn>
        </div>
      )}

      {issues && blockingIssues(issues).length > 0 && (
        <div role="alert" className="rounded-[14px] px-4 py-3" style={{ background: 'rgba(242,178,60,0.08)', border: '1px solid rgba(242,178,60,0.4)' }}>
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: '#F2B23C' }} />
            <div className="min-w-0 flex-1 space-y-1.5 text-[13px]" style={{ color: INK(0.9) }}>
              <b>{t('vip.plan.check.title')}</b>
              {issues.map((i) => (
                <div key={i.code} className="flex flex-wrap items-center gap-2">
                  <span>{t(i.code === 'empty_number' && i.tableIds.length === 1 ? 'vip.plan.check.empty_numberOne' : `vip.plan.check.${i.code}`, { n: i.numbers.join(', '), count: i.tableIds.length })}</span>
                  {i.tableIds.length > 0 && <button type="button" className="text-[12.5px] font-semibold underline" onClick={() => { const refs = i.tableIds.map((id) => ({ kind: 'table' as const, id })); setSelection(refs); canvas.current?.focus(refs); }}>{t('vip.plan.check.show')}</button>}
                  {i.code === 'duplicate_number' && <button type="button" className="text-[12.5px] font-semibold underline" onClick={() => { setSelection(i.tableIds.map((id) => ({ kind: 'table' as const, id }))); }}>{t('vip.plan.check.renumber')}</button>}
                </div>
              ))}
            </div>
            <button type="button" aria-label={t('vip.plan.insp.close')} onClick={() => setIssues(null)} style={{ color: INK(0.5) }}><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}

      {/* Le panneau de réglages n'existe que s'il y a quelque chose à régler. Il s'ouvre au RELÂCHEMENT du clic
          (jamais pendant qu'on fait glisser une table : le plan rétrécirait sous le curseur), et le plan garde son centre
          et son zoom quand sa largeur change (PlanCanvas). */}
      <div className={`grid gap-3 ${panelOpen ? 'lg:grid-cols-[290px_minmax(0,1fr)_300px]' : 'lg:grid-cols-[290px_minmax(0,1fr)]'}`}>
        <aside className="order-3 lg:order-1 lg:max-h-[calc(100dvh-250px)] lg:min-h-[560px] lg:overflow-y-auto lg:pr-1">{sidebar}</aside>

        <div className="order-1 min-w-0 lg:order-2" onPointerDownCapture={() => setPressing(true)}>
          <PlanCanvas ref={canvas} doc={doc} selection={selection} tool={canvasTool} colorOf={colorOf} imageSize={imgSize} snapOn={snapOn}
            showBackground={showBg} flaggedIds={flagged} blockedIds={blockedIds} fullEditing={fullEditing}
            onSelect={setSelection} onPreview={previewDoc} onCommit={commitGesture} onCancelGesture={cancelGesture} onChange={change}
            onPlaceSeries={placeSeries} onFinishWall={finishWall} onLiveAngle={setLiveAngle}
            height={isMobile ? '58vh' : 'max(560px, calc(100dvh - 250px))'}>
            {/* Outils sur le plan */}
            <div data-canvas-ui className="absolute left-3 top-3 z-10 flex gap-1.5">
              <Btn tone="dark" size="sm" active={tool.kind === 'select'} onClick={() => setTool({ kind: 'select' })} title={`${t('vip.plan.tool.select')} (V)`} aria-label={t('vip.plan.tool.select')}><MousePointer2 className="h-3.5 w-3.5" /></Btn>
              {fullEditing && <Btn tone="dark" size="sm" active={tool.kind === 'wall'} onClick={() => { setSelection([]); setTool({ kind: 'wall' }); }} title={`${t('vip.plan.tool.wall')} (W)`}>{t('vip.plan.tool.wall')}</Btn>}
              <Btn tone="dark" size="sm" active={snapOn} onClick={() => setSnapOn((s) => !s)} title={t('vip.plan.tool.snap')} aria-label={t('vip.plan.tool.snap')}><Magnet className="h-3.5 w-3.5" /></Btn>
            </div>
            <div data-canvas-ui className="absolute right-3 top-3 z-10 flex gap-1.5">
              {doc.backgroundUrl && <Btn tone="dark" size="sm" active={showBg} onClick={() => onBackground({ visible: !showBg })}><ImageIcon className="h-3.5 w-3.5" /><span className="hidden md:inline">{showBg ? t('vip.plan.bg.hidePhoto') : t('vip.plan.bg.showPhoto')}</span></Btn>}
              <Btn tone="dark" size="sm" disabled={!h.past.length && !h.pending} onClick={doUndo} title={`${t('vip.plan.tool.undo')} (⌘Z)`} aria-label={t('vip.plan.tool.undo')}><Undo2 className="h-3.5 w-3.5" /><span className="hidden md:inline">{t('vip.plan.tool.undo')}</span></Btn>
              <Btn tone="dark" size="sm" disabled={!h.future.length} onClick={doRedo} title={`${t('vip.plan.tool.redo')} (⇧⌘Z)`} aria-label={t('vip.plan.tool.redo')}><Redo2 className="h-3.5 w-3.5" /></Btn>
            </div>
            {banner && (
              <div data-canvas-ui className="absolute left-1/2 top-14 z-10 flex max-w-[92%] -translate-x-1/2 items-center gap-3 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-black shadow-[0_8px_30px_rgba(0,0,0,0.6)]">
                <span className="truncate">{banner}</span>
                <button type="button" className="shrink-0 font-semibold text-black/55" onClick={() => setTool({ kind: 'select' })}>{t('vip.plan.banner.done')}</button>
              </div>
            )}
            {notice && (
              <div data-canvas-ui role="status" className="absolute left-1/2 top-14 z-20 flex w-[min(560px,92%)] -translate-x-1/2 items-start gap-2 rounded-[14px] px-3.5 py-2.5 text-[13px] text-white shadow-[0_8px_30px_rgba(0,0,0,0.6)]"
                style={{ background: notice.tone === 'error' ? '#3a0d12' : notice.tone === 'warn' ? '#2e2410' : '#16161a', border: `1px solid ${notice.tone === 'error' ? 'rgba(232,25,44,0.6)' : notice.tone === 'warn' ? 'rgba(242,178,60,0.55)' : 'rgba(255,255,255,0.15)'}` }}>
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: notice.tone === 'error' ? RED : '#F2B23C' }} />
                <span className="flex-1">{notice.text}</span>
                <button type="button" aria-label={t('vip.plan.insp.close')} onClick={() => setNotice(null)} className="text-white/60"><X className="h-4 w-4" /></button>
              </div>
            )}
            {liveAngle !== null && <div data-canvas-ui className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/80 px-3 py-1 text-[12px] font-semibold tabular-nums text-white">{liveAngle}°</div>}
            {/* Légende des catégories */}
            {p.categories.length > 0 && (
              <div data-canvas-ui className="absolute bottom-3 left-3 z-10 hidden flex-wrap gap-3 rounded-[10px] px-2.5 py-1.5 text-[11px] text-white/70 md:flex" style={{ background: 'rgba(10,10,12,0.85)', border: '1px solid rgba(255,255,255,0.08)' }}>
                {p.categories.map((c) => <span key={c.zone_id} className="inline-flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded-[4px]" style={{ background: c.color }} />{c.name}</span>)}
              </div>
            )}
            <div data-canvas-ui className="absolute bottom-3 right-3 z-10 flex flex-col gap-1.5">
              <Btn tone="dark" size="sm" onClick={() => canvas.current?.zoomBy(1.3)} aria-label={t('vip.plan.zoomIn')}><Plus className="h-3.5 w-3.5" /></Btn>
              <Btn tone="dark" size="sm" onClick={() => canvas.current?.zoomBy(1 / 1.3)} aria-label={t('vip.plan.zoomOut')}><Minus className="h-3.5 w-3.5" /></Btn>
              <Btn tone="dark" size="sm" onClick={() => canvas.current?.fit()} aria-label={t('vip.plan.fit')}><Maximize2 className="h-3.5 w-3.5" /></Btn>
            </div>
          </PlanCanvas>
          {fullEditing && (
            <p className="mt-2 hidden flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] lg:flex" style={{ color: INK(0.45) }}>
              {!hasSelection && <span>{t('vip.plan.insp.emptyHint')}</span>}
              <span><Hand className="mr-1 inline h-3 w-3" /><Kbd>{t('vip.plan.keys.space')}</Kbd> {t('vip.plan.keys.pan')}</span>
              <span><Kbd>⇧</Kbd> {t('vip.plan.keys.shift')}</span>
              <span><Kbd>⌥</Kbd> {t('vip.plan.keys.alt')}</span>
              <span><Kbd>⌘D</Kbd> {t('vip.plan.insp.duplicate')}</span>
              <span><Kbd>⌫</Kbd> {t('vip.plan.insp.delete')}</span>
              <span><Grid3x3 className="mr-1 inline h-3 w-3" />{t('vip.plan.keys.grid')}</span>
            </p>
          )}
          {liveIssues.some((i) => i.code === 'overlap') && !issues && (
            <p className="mt-1.5 text-[12px]" style={{ color: 'var(--acc-fbbf24)' }}>{t('vip.plan.check.overlapHint')}</p>
          )}
        </div>

        {panelOpen && (
          <aside className="order-2 rounded-[18px] p-4 lg:order-3 lg:max-h-[calc(100dvh-250px)] lg:min-h-[560px] lg:overflow-y-auto" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
            {inspector}
            {p.vip3d?.active && <p className="mt-4 text-[12px] leading-[1.5]" style={{ color: INK(0.5) }}>{t('vip.plan3d.save.inspectorHint')}</p>}
          </aside>
        )}
      </div>

      {/* Pied : quel plan on modifie */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 text-[12px]" style={{ color: INK(0.55) }}>
        <span>{t('vip.plan.foot.plan')}</span>
        {p.onTarget && p.targets.length > 1 ? (
          <select aria-label={t('vip.plan.foot.plan')} value={p.targets.findIndex((x) => x.label === p.targetLabel)}
            onChange={(e) => { const next = p.targets[Number(e.target.value)]; if (next) guard.guard(() => p.onTarget?.(next.target)); }}
            className="h-8 rounded-[8px] px-2 text-[12.5px] font-semibold" style={{ background: INK(0.04), color: INK(0.92), border: `1px solid ${INK(0.1)}` }}>
            {p.targets.map((x, i) => <option key={i} value={i}>{x.label}</option>)}
          </select>
        ) : <b style={{ color: INK(0.9) }}>{p.targetLabel}</b>}
        {p.initial.inherited && !p.initial.row && <span>{t('vip.plan.foot.inherited')}</span>}
        <span className="flex-1" />
        <span>{t('vip.plan.sameEverywhere')}</span>
      </div>

      {/* Fenêtres */}
      <VipConfirm open={confirmSave} onOpenChange={setConfirmSave} title={t('vip.plan.save.confirmTitle')} summary={saveSummary} changes={saveChanges}
        confirmLabel={t('vip.plan.save.button')} onConfirm={async () => { const ok = await performSave(base.updatedAt); if (!ok) setConfirmSave(false); }} />

      {p.vip3d && (
        <Vip3dCutConfirm impact={cut3d} open={!!cut3d} onOpenChange={(o) => { if (!o) setCut3d(null); }} saveLabel={t('vip.plan.save.button')}
          extraChanges={diff.salesNeutral ? undefined : saveChanges} categoryOf={categoryOf3d}
          onConfirm={async (ask) => {
            pending3d.current = { impact: cut3d, ask };
            const ok = await performSave(base.updatedAt);
            if (!ok) setCut3d(null);
          }} />
      )}

      <VipConfirm open={conflictAction === 'mine'} onOpenChange={(o) => { if (!o) setConflictAction(null); }} title={t('vip.plan.conflict.mineTitle')}
        summary={[{ label: t('vip.plan.save.target'), value: p.targetLabel }, { label: t('vip.plan.save.tables'), value: String(doc.plan.tables.length), tone: 'strong' }]}
        changes={[t('vip.plan.conflict.mineChange')]} confirmLabel={t('vip.plan.conflict.mine')}
        onConfirm={async () => {
          const fresh = await fetchTargetPlan(p.target);
          const ok = await performSave(fresh.row?.updated_at ?? null);
          if (ok) setConflictAction(null);
        }} />
      <VipConfirm open={conflictAction === 'theirs'} onOpenChange={(o) => { if (!o) setConflictAction(null); }} tone="danger" title={t('vip.plan.conflict.theirsTitle')}
        summary={[{ label: t('vip.plan.save.target'), value: p.targetLabel }]}
        changes={[t('vip.plan.conflict.theirsChange')]} confirmLabel={t('vip.plan.conflict.theirs')}
        onConfirm={() => { guard.discard(); p.onReload(); }} />

      <VipConfirm open={clearOpen} onOpenChange={setClearOpen} tone="danger" title={t('vip.plan.clear.title')}
        summary={[
          { label: t('vip.plan.stat.tables'), value: String(doc.plan.tables.length) },
          { label: t('vip.plan.clear.drawing'), value: t('vip.plan.clear.drawingValue', { w: doc.plan.walls.length, e: doc.plan.elements.length + doc.plan.labels.length }) },
        ]}
        changes={[t('vip.plan.clear.change1'), ...(doc.plan.tables.some((x) => held.has(x.id)) ? [t('vip.plan.clear.keepHeld')] : []), t('vip.plan.clear.change2')]}
        confirmLabel={t('vip.plan.clear.go')}
        onConfirm={() => {
          const keep = doc.plan.tables.filter((x) => held.has(x.id));
          change({ ...doc, plan: { ...doc.plan, tables: keep, walls: [], elements: [], labels: [] } });
          setSelection([]);
        }} />

      {blockAsk && (() => {
        const tb = doc.plan.tables.find((x) => x.id === blockAsk.tableId);
        const ev = blockEvents.find((e) => e.id === blockEventId);
        if (!tb || !ev) return null;
        return (
          <VipConfirm open onOpenChange={(o) => { if (!o) setBlockAsk(null); }}
            title={t(blockAsk.blocked ? 'vip.plan.block.title' : 'vip.plan.unblock.title', { n: tableNumber(tb), event: ev.title })}
            summary={[{ label: t('vip.plan.insp.table'), value: `${tableNumber(tb)} · ${catName(tb.zoneId) ?? '—'}` }, { label: t('vip.plan.block.night'), value: `${ev.title} · ${fmtDate(ev.startAt)}` }]}
            changes={blockAsk.blocked ? [t('vip.plan.block.change1'), t('vip.plan.block.change2')] : [t('vip.plan.unblock.change')]}
            confirmLabel={t(blockAsk.blocked ? 'vip.plan.insp.block' : 'vip.plan.insp.unblock')}
            onConfirm={async () => { await setTableBlock(ev.id, tb.id, blockAsk.blocked, blockReason.trim() || null); blocks.refetch(); setBlockAsk(null); }}>
            {blockAsk.blocked && (
              <label className="block">
                <span className="mb-1 block text-[12px]" style={{ color: INK(0.6) }}>{t('vip.plan.block.reason')}</span>
                <input value={blockReason} maxLength={120} onChange={(e) => setBlockReason(e.target.value)} placeholder={t('vip.plan.block.reasonPh')}
                  className="h-10 w-full rounded-[10px] px-3 text-[14px] outline-none" style={{ background: INK(0.04), color: INK(0.95), border: `1px solid ${INK(0.1)}` }} />
              </label>
            )}
          </VipConfirm>
        );
      })()}

      <SavedPlansDialog open={savedOpen} onOpenChange={setSavedOpen} scope={p.scope} doc={doc} dirty={dirty} current={p.target} targets={p.targets}
        onAppliedToCurrent={() => { guard.discard(); p.onReload(); }} formatDate={fmtDate} vip3d={p.vip3d ?? null}
        categories={p.categories.map((c) => ({ zone_id: c.zone_id, color: c.color, name: c.name }))} />
      <PlanPreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} doc={doc} categories={p.categories} eventId={p.target.kind === 'event' ? p.target.eventId : blockEventId} />
    </div>
  );
}

function Stat({ label, value, small, color }: { label: string; value: string; small?: string; color?: string }) {
  return (
    <div className="min-w-[128px] shrink-0 px-4 py-2.5" style={{ borderRight: `1px solid ${BORDER}` }}>
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.06em]" style={{ color: INK(0.4) }}>
        {color && <i className="inline-block h-2 w-2 rounded-[2px]" style={{ background: color }} />}{label}
      </div>
      <div className="mt-0.5 text-[20px] font-semibold tabular-nums" style={{ color: INK(0.95) }}>
        {value}{small && <small className="ml-1 text-[12px] font-medium" style={{ color: INK(0.45) }}>{small}</small>}
      </div>
    </div>
  );
}

