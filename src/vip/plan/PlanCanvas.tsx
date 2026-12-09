/**
 * Canevas de l'éditeur du plan de salle (îlot sombre, SVG). Il ne possède pas le document : il le dessine, et chaque
 * geste rend un nouveau document à l'éditeur (`onPreview` pendant le geste, `onCommit` à la fin, `onChange` pour un
 * geste instantané). Gestes :
 * - Sélection : clic, Maj / ⌘ + clic pour ajouter, lasso à la souris sur le vide, glisser pour déplacer (aimanté sur la
 *   grille, Alt pour se libérer), poignées pour tourner (Maj = pas de 15°) et redimensionner les éléments, points d'un
 *   mur déplaçables, « + » au milieu d'un segment pour plier le mur, double-clic sur un segment aussi.
 * - Tables : un clic pose la série en rangée, un glisser l'étale du point de départ au point d'arrivée (rangée en biais).
 * - Mur : un clic par angle, Maj = angles de 45°, aimanté sur les extrémités des autres murs ; double-clic, Entrée ou
 *   un clic sur le dernier point pour finir.
 * - Calque : glisser déplace la photo du plan.
 * - Vue : molette de souris ou pincement du trackpad = zoom, deux doigts sur le trackpad = déplacement, barre d'espace
 *   ou bouton du milieu + glisser = déplacement ; au doigt, un doigt sur le vide déplace, deux doigts zooment.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { isRoundShape, planBounds, tableNumber } from '../lib/plan';
import type { PlanElement, PlanLabel, PlanTable, PlanWall } from '../lib/types';
import {
  addTables, findItem, inSelection, insertWallPoint, itemBox, labelBox, moveItems, rotateItem, updateElement, updateWall,
  type EditorDoc, type ItemRef, type Selection,
} from './doc';
import {
  backgroundRect, boxFromCorners, boxesIntersect, constrainAngle, distance, fitBox, nearestPoint, normAngle, rotatePoint,
  round2, seriesCenters, snap, snapVec, zoomView, GRID_STEP, type Vec, type View,
} from './geometry';

export type CanvasTool =
  | { kind: 'select' }
  | { kind: 'tables'; count: number; spacing: number; shape: 'round' | 'square'; color: string; numbers: string[] }
  | { kind: 'wall' }
  | { kind: 'background' };

export interface PlanCanvasHandle {
  fit: () => void;
  zoomBy: (factor: number) => void;
  /** Centre de la vue (unités du plan), pour poser un élément là où l'on regarde. */
  viewCenter: () => Vec;
  /** Recadre sur des objets (« Montrer » d'un contrôle). */
  focus: (refs: Selection) => void;
}

export interface PlanCanvasProps {
  doc: EditorDoc;
  selection: Selection;
  tool: CanvasTool;
  colorOf: (zoneId: string | undefined) => string;
  imageSize: { width: number; height: number } | null;
  snapOn: boolean;
  showBackground: boolean;
  /** Tables signalées par le contrôle (anneau ambre). */
  flaggedIds?: Set<string>;
  /** Tables bloquées pour la soirée cible (hachurées). */
  blockedIds?: Set<string>;
  /** Faux = consultation et déplacement seulement (téléphone) : pas de poignées de rotation ni de points de mur. */
  fullEditing: boolean;
  onSelect: (sel: Selection) => void;
  onPreview: (doc: EditorDoc) => void;
  onCommit: () => void;
  onCancelGesture: () => void;
  onChange: (doc: EditorDoc, mergeKey?: string) => void;
  onPlaceSeries: (centers: Vec[], angle: number) => void;
  onFinishWall: (points: Vec[]) => void;
  /** Rotation en cours (degrés) — l'éditeur l'affiche. */
  onLiveAngle?: (deg: number | null) => void;
  height?: number | string;
  className?: string;
  children?: React.ReactNode;
}

type Gesture =
  | { k: 'pan'; startClient: Vec; startView: View }
  | { k: 'pinch'; startDist: number; startMid: Vec; startView: View }
  | { k: 'move'; start: Vec; base: EditorDoc; refs: Selection; moved: boolean; clicked: ItemRef | null; additive: boolean }
  | { k: 'marquee'; start: Vec; current: Vec; additive: boolean; base: Selection }
  | { k: 'series'; start: Vec; current: Vec }
  | { k: 'rotate'; ref: ItemRef; base: EditorDoc; center: Vec; startAngle: number; startRot: number }
  | { k: 'resize'; ref: ItemRef; base: EditorDoc; anchor: Vec; rot: number; sx: number; sy: number }
  | { k: 'vertex'; wallId: string; index: number; base: EditorDoc }
  | { k: 'bg'; start: Vec; base: EditorDoc };

const WALL_COLOR = '#A1A1AA';
const SELECT_RED = '#E8192C';
const ELEMENT_FILLED = new Set(['dj', 'stage']);

function refOf(el: Element | null): ItemRef | null {
  const node = el?.closest('[data-ref]');
  if (!node) return null;
  const [kind, ...rest] = (node.getAttribute('data-ref') || '').split(':');
  return { kind: kind as ItemRef['kind'], id: rest.join(':') };
}

export const PlanCanvas = forwardRef<PlanCanvasHandle, PlanCanvasProps>(function PlanCanvas(props, ref) {
  const {
    doc, selection, tool, colorOf, imageSize, snapOn, showBackground, flaggedIds, blockedIds, fullEditing,
    onSelect, onPreview, onCommit, onCancelGesture, onChange, onPlaceSeries, onFinishWall, onLiveAngle, height = '100%', className = '', children,
  } = props;
  const plan = doc.plan;
  const frame = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const aspect = size ? size.w / size.h : 1.5;
  const measured = !!size;
  const prevSize = useRef<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View>(() => fitBox(planBounds(plan), 1.5));
  const [hover, setHover] = useState<Vec | null>(null);
  const [wallPts, setWallPts] = useState<Vec[]>([]);
  const [spaceDown, setSpaceDown] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const [, force] = useState(0);
  const pointers = useRef(new Map<number, Vec>());
  const lastClick = useRef<{ t: number; p: Vec } | null>(null);
  const viewRef = useRef(view);
  const boundsRef = useRef(planBounds(plan, 0));
  boundsRef.current = planBounds(plan, 0);
  viewRef.current = view;

  // ── Cadre et vue ──────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height: h } = entry.contentRect;
      if (width > 0 && h > 0) setSize((cur) => (cur && Math.abs(cur.w - width) < 0.5 && Math.abs(cur.h - h) < 0.5 ? cur : { w: width, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Quand le cadre change de taille (panneau de réglages qui s'ouvre ou se ferme, fenêtre redimensionnée), la vue
  // garde son CENTRE et son ZOOM : une unité du plan vaut toujours le même nombre de pixels, rien ne saute.
  // Premier relevé : la vue prend seulement les proportions du cadre.
  useEffect(() => {
    if (!size) return;
    const prev = prevSize.current;
    prevSize.current = size;
    setView((v) => {
      const cx = v.x + v.w / 2; const cy = v.y + v.h / 2;
      if (!prev) {
        const h = v.w / (size.w / size.h);
        return Math.abs(h - v.h) < 0.01 ? v : { x: v.x, y: cy - h / 2, w: v.w, h };
      }
      const pxPerUnit = prev.w / v.w;
      const w = size.w / pxPerUnit; const h = size.h / pxPerUnit;
      const next = { x: cx - w / 2, y: cy - h / 2, w, h };
      // Si toute la salle se voyait, elle reste visible : on recule juste ce qu'il faut, jamais on ne coupe la salle.
      const b = boundsRef.current;
      const inside = (r: View) => b.x >= r.x && b.y >= r.y && b.x + b.width <= r.x + r.w && b.y + b.height <= r.y + r.h;
      if (b.width <= 0 || !inside(v) || inside(next)) return next;
      const m = 12;
      const k = Math.min(pxPerUnit, size.w / (b.width + 2 * m), size.h / (b.height + 2 * m));
      const w2 = size.w / k; const h2 = size.h / k;
      const clampC = (c: number, lo: number, hi: number, half: number) => (hi - lo + 2 * m > 2 * half ? lo + (hi - lo) / 2 : Math.min(Math.max(c, hi + m - half), lo - m + half));
      const cx2 = clampC(cx, b.x, b.x + b.width, w2 / 2); const cy2 = clampC(cy, b.y, b.y + b.height, h2 / 2);
      return { x: cx2 - w2 / 2, y: cy2 - h2 / 2, w: w2, h: h2 };
    });
  }, [size]);

  const fit = useCallback(() => {
    const b = planBounds(plan, 0);
    // La photo n'entre dans le cadrage que tant que la salle est vide (on va la décalquer) : ensuite on cadre la salle,
    // sinon une photo plus grande que la salle (légende, marges) la rend minuscule.
    const empty = !plan.tables.length && !plan.walls.length && !plan.elements.length && !plan.labels.length;
    const withBg = empty && showBackground && doc.backgroundUrl ? [b, backgroundRect(plan.canvas, imageSize, plan.bgScale ?? 1, plan.bgOffset ?? { x: 0, y: 0 })] : [b];
    const xs = withBg.flatMap((r) => [r.x, r.x + r.width]); const ys = withBg.flatMap((r) => [r.y, r.y + r.height]);
    const box = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    setView(fitBox(box.width > 0 ? box : { x: 0, y: 0, width: plan.canvas.width, height: plan.canvas.height }, aspect, 24));
  }, [plan, aspect, showBackground, doc.backgroundUrl, imageSize]);

  // Premier cadrage quand les proportions du cadre sont connues.
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !measured) return;
    fitted.current = true;
    fit();
  }, [measured, fit]);

  const zoomBy = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const r = frame.current?.getBoundingClientRect();
    const px = r && clientX !== undefined ? (clientX - r.left) / r.width : 0.5;
    const py = r && clientY !== undefined ? (clientY - r.top) / r.height : 0.5;
    setView((v) => zoomView(v, factor, px, py, 30, 6000));
  }, []);

  useImperativeHandle(ref, () => ({
    fit,
    zoomBy: (f: number) => zoomBy(f),
    viewCenter: () => ({ x: round2(viewRef.current.x + viewRef.current.w / 2), y: round2(viewRef.current.y + viewRef.current.h / 2) }),
    focus: (refs: Selection) => {
      const boxes = refs.map((r) => itemBox(plan, r)).filter(Boolean) as { x: number; y: number; width: number; height: number }[];
      if (!boxes.length) return;
      const xs = boxes.flatMap((b) => [b.x, b.x + b.width]); const ys = boxes.flatMap((b) => [b.y, b.y + b.height]);
      const box = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
      setView((v) => {
        const target = fitBox(box, aspect, 60);
        return target.w < v.w ? { ...target } : { x: box.x + box.width / 2 - v.w / 2, y: box.y + box.height / 2 - v.h / 2, w: v.w, h: v.h };
      });
    },
  }), [fit, zoomBy, plan, aspect]);

  // Molette : souris = zoom ; trackpad = deux doigts déplacent, pincer zoome (ctrlKey).
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
      if (e.ctrlKey || e.metaKey || mouseWheel) {
        const k = e.ctrlKey && !mouseWheel ? Math.exp(-e.deltaY * 0.01) : (e.deltaY < 0 ? 1.15 : 1 / 1.15);
        zoomBy(k, e.clientX, e.clientY);
        return;
      }
      const r = el.getBoundingClientRect();
      setView((v) => ({ ...v, x: v.x + (e.deltaX / r.width) * v.w, y: v.y + (e.deltaY / r.height) * v.h }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  // Barre d'espace = main (hors champ de saisie).
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => { if (e.code === 'Space' && !typing(e)) { e.preventDefault(); setSpaceDown(true); } };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpaceDown(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // Changement d'outil : le mur en cours est abandonné ; Entrée termine un mur, Échap l'annule.
  useEffect(() => { if (tool.kind !== 'wall') setWallPts([]); }, [tool.kind]);
  const finishWall = useCallback(() => {
    if (wallPts.length >= 2) onFinishWall(wallPts);
    setWallPts([]);
  }, [wallPts, onFinishWall]);
  useEffect(() => {
    if (tool.kind !== 'wall') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') { e.preventDefault(); finishWall(); }
      if (e.key === 'Escape' && wallPts.length) { e.preventDefault(); e.stopPropagation(); setWallPts([]); }
      if (e.key === 'Backspace' && wallPts.length) { e.preventDefault(); e.stopPropagation(); setWallPts((p) => p.slice(0, -1)); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tool.kind, finishWall, wallPts.length]);

  // ── Conversions ───────────────────────────────────────────────────────────────────────────────
  const toPlan = useCallback((clientX: number, clientY: number): Vec => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }, []);
  const rect = frame.current?.getBoundingClientRect();
  const unit = rect && rect.width > 0 ? view.w / rect.width : view.w / 800; // unités du plan par pixel d'écran

  const wallEnds = useMemo(() => plan.walls.flatMap((w) => [w.points[0], w.points[w.points.length - 1]]).map(([x, y]) => ({ x, y })), [plan.walls]);

  /** Point d'un mur : aimanté sur une extrémité proche, sinon sur la grille ; Maj = angles de 45°. */
  const wallPoint = (raw: Vec, prev: Vec | null, shift: boolean): Vec => {
    if (shift && prev) return constrainAngle(prev, raw, 45);
    const near = nearestPoint([...wallEnds, ...wallPts.slice(0, 1)], raw, 9 * unit);
    if (near) return { ...near };
    return snapVec(raw, GRID_STEP, snapOn);
  };

  // ── Gestes ────────────────────────────────────────────────────────────────────────────────────
  const setGesture = (g: Gesture | null) => { gesture.current = g; force((n) => n + 1); };

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-canvas-ui]')) return;
    try { frame.current?.setPointerCapture?.(e.pointerId); } catch { /* pointeur synthétique : pas de capture */ }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      // Deuxième doigt : le geste en cours s'annule, on pince.
      if (gesture.current && gesture.current.k !== 'pan') onCancelGesture();
      const [a, b] = [...pointers.current.values()];
      setGesture({ k: 'pinch', startDist: distance(a, b), startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, startView: view });
      return;
    }
    if (pointers.current.size > 2) return;

    const touch = e.pointerType === 'touch';
    const p = toPlan(e.clientX, e.clientY);
    const target = e.target as Element;

    if (e.button === 1 || spaceDown) {
      setGesture({ k: 'pan', startClient: { x: e.clientX, y: e.clientY }, startView: view });
      return;
    }
    if (e.button !== 0) return;

    if (tool.kind === 'tables') {
      setGesture({ k: 'series', start: snapVec(p, GRID_STEP, snapOn && !e.altKey), current: p });
      return;
    }
    if (tool.kind === 'wall') {
      const prev = wallPts[wallPts.length - 1] ?? null;
      const pt = wallPoint(p, prev, e.shiftKey);
      const now = Date.now();
      const dbl = lastClick.current && now - lastClick.current.t < 350 && distance(lastClick.current.p, pt) < 10 * unit;
      lastClick.current = { t: now, p: pt };
      if (prev && (dbl || distance(prev, pt) < 4 * unit)) { finishWall(); return; }
      setWallPts((pts) => [...pts, pt]);
      return;
    }
    if (tool.kind === 'background') {
      setGesture({ k: 'bg', start: p, base: doc });
      return;
    }

    // Outil sélection.
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle');
    if (handle && selection.length === 1) {
      const sel = selection[0];
      const base = doc;
      if (handle === 'rotate') {
        const box = itemBox(plan, sel);
        const it = findItem(plan, sel) as PlanTable | PlanElement | PlanLabel | undefined;
        if (box && it) {
          const center = sel.kind === 'label' ? { x: (it as PlanLabel).x, y: (it as PlanLabel).y } : { x: (it as PlanElement).x + (it as PlanElement).width / 2, y: (it as PlanElement).y + (it as PlanElement).height / 2 };
          setGesture({ k: 'rotate', ref: sel, base, center, startAngle: Math.atan2(p.y - center.y, p.x - center.x), startRot: it.rotation ?? 0 });
        }
        return;
      }
      if (handle.startsWith('corner:') && sel.kind === 'element') {
        const el = findItem(plan, sel) as PlanElement;
        const [sx, sy] = handle.slice(7).split(',').map(Number);
        const rot = el.rotation ?? 0;
        const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
        const anchor = rotatePoint({ x: c.x - (sx * el.width) / 2, y: c.y - (sy * el.height) / 2 }, c, rot);
        setGesture({ k: 'resize', ref: sel, base, anchor, rot, sx, sy });
        return;
      }
      if (handle.startsWith('vertex:') && sel.kind === 'wall') {
        setGesture({ k: 'vertex', wallId: sel.id, index: Number(handle.slice(7)), base });
        return;
      }
      if (handle.startsWith('mid:') && sel.kind === 'wall') {
        const i = Number(handle.slice(4));
        const w = plan.walls.find((x) => x.id === sel.id)!;
        const a = w.points[i]; const b = w.points[i + 1];
        const inserted = insertWallPoint(doc, sel.id, i, { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 });
        onPreview(inserted);
        setGesture({ k: 'vertex', wallId: sel.id, index: i + 1, base: inserted });
        return;
      }
    }

    const hit = refOf(target);
    if (hit) {
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      let refs = selection;
      if (additive) {
        refs = inSelection(selection, hit) ? selection.filter((r) => !(r.kind === hit.kind && r.id === hit.id)) : [...selection, hit];
        onSelect(refs);
        setGesture(inSelection(refs, hit) ? { k: 'move', start: p, base: doc, refs, moved: false, clicked: null, additive: true } : null);
        return;
      }
      if (!inSelection(selection, hit)) { refs = [hit]; onSelect(refs); }
      setGesture({ k: 'move', start: p, base: doc, refs, moved: false, clicked: hit, additive: false });
      return;
    }

    // Vide.
    if (touch) {
      setGesture({ k: 'pan', startClient: { x: e.clientX, y: e.clientY }, startView: view });
      if (selection.length) onSelect([]);
      return;
    }
    const additive = e.shiftKey || e.metaKey;
    setGesture({ k: 'marquee', start: p, current: p, additive, base: additive ? selection : [] });
  };

  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const p = toPlan(e.clientX, e.clientY);
    if (!g) { if (tool.kind === 'tables' || tool.kind === 'wall') setHover(p); return; }
    const r = frame.current!.getBoundingClientRect();
    switch (g.k) {
      case 'pan': {
        const dx = e.clientX - g.startClient.x; const dy = e.clientY - g.startClient.y;
        setView({ ...g.startView, x: g.startView.x - (dx / r.width) * g.startView.w, y: g.startView.y - (dy / r.height) * g.startView.h });
        break;
      }
      case 'pinch': {
        const pts = [...pointers.current.values()];
        if (pts.length < 2) break;
        const dist = distance(pts[0], pts[1]);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const sv = g.startView;
        const z = zoomView(sv, dist / g.startDist, (g.startMid.x - r.left) / r.width, (g.startMid.y - r.top) / r.height, 30, 6000);
        setView({ ...z, x: z.x - ((mid.x - g.startMid.x) / r.width) * z.w, y: z.y - ((mid.y - g.startMid.y) / r.height) * z.h });
        break;
      }
      case 'move': {
        let dx = p.x - g.start.x; let dy = p.y - g.start.y;
        if (!g.moved && Math.hypot(dx / unit, dy / unit) < 4) break;
        if (!g.moved) { g.moved = true; }
        if (snapOn && !e.altKey) { dx = snap(dx); dy = snap(dy); }
        if (e.shiftKey && !g.additive) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        onPreview(moveItems(g.base, g.refs, dx, dy));
        break;
      }
      case 'marquee': {
        g.current = p;
        force((n) => n + 1);
        break;
      }
      case 'series': {
        g.current = p;
        force((n) => n + 1);
        break;
      }
      case 'rotate': {
        const a = Math.atan2(p.y - g.center.y, p.x - g.center.x);
        let rot = g.startRot + ((a - g.startAngle) * 180) / Math.PI;
        rot = e.shiftKey ? Math.round(rot / 15) * 15 : Math.round(rot);
        rot = normAngle(rot);
        onLiveAngle?.(rot);
        onPreview(rotateItem(g.base, g.ref, rot));
        break;
      }
      case 'resize': {
        const d = rotatePoint(p, g.anchor, -g.rot);
        const local = { x: d.x - g.anchor.x, y: d.y - g.anchor.y };
        let w = Math.max(8, g.sx * local.x); let h = Math.max(6, g.sy * local.y);
        if (snapOn && !e.altKey) { w = Math.max(GRID_STEP, snap(w)); h = Math.max(GRID_STEP, snap(h)); }
        const c = rotatePoint({ x: g.anchor.x + (g.sx * w) / 2, y: g.anchor.y + (g.sy * h) / 2 }, g.anchor, g.rot);
        onPreview(updateElement(g.base, g.ref.id, () => ({ width: round2(w), height: round2(h), x: round2(c.x - w / 2), y: round2(c.y - h / 2) })));
        break;
      }
      case 'vertex': {
        const w = g.base.plan.walls.find((x) => x.id === g.wallId);
        if (!w) break;
        const neighbor = w.points[g.index - 1] ?? w.points[g.index + 1];
        let q: Vec;
        if (e.shiftKey && neighbor) q = constrainAngle({ x: neighbor[0], y: neighbor[1] }, p, 45);
        else {
          const others = plan.walls.flatMap((x) => x.points.filter((_, i) => !(x.id === g.wallId && i === g.index)).map(([px, py]) => ({ x: px, y: py })));
          q = nearestPoint(others, p, 8 * unit) ?? snapVec(p, GRID_STEP, snapOn && !e.altKey);
        }
        onPreview(updateWall(g.base, g.wallId, (x) => ({ points: x.points.map((pt, i) => (i === g.index ? [round2(q.x), round2(q.y)] as [number, number] : pt)) })));
        break;
      }
      case 'bg': {
        const off = g.base.plan.bgOffset ?? { x: 0, y: 0 };
        onPreview({ ...g.base, plan: { ...g.base.plan, bgOffset: { x: round2(off.x + p.x - g.start.x), y: round2(off.y + p.y - g.start.y) } } });
        break;
      }
    }
  };

  const endPointer = (e: RPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.k === 'pinch') {
      if (pointers.current.size === 1) {
        const [only] = [...pointers.current.values()];
        setGesture({ k: 'pan', startClient: only, startView: viewRef.current });
      } else setGesture(null);
      return;
    }
    if (pointers.current.size > 0) return;
    switch (g.k) {
      case 'move':
        if (g.moved) onCommit();
        else if (g.clicked && selection.length > 1 && !g.additive) onSelect([g.clicked]);
        break;
      case 'marquee': {
        const box = boxFromCorners(g.start, g.current);
        if (box.width * box.height > 0 && Math.hypot(box.width / unit, box.height / unit) > 4) {
          const hits = ([] as Selection).concat(
            plan.tables.map((t) => ({ kind: 'table' as const, id: t.id })),
            plan.walls.map((w) => ({ kind: 'wall' as const, id: w.id })),
            plan.elements.map((x) => ({ kind: 'element' as const, id: x.id })),
            plan.labels.map((l) => ({ kind: 'label' as const, id: l.id })),
          ).filter((r) => { const b = itemBox(plan, r); return !!b && boxesIntersect(b, box); });
          const merged = [...g.base];
          for (const h of hits) if (!inSelection(merged, h)) merged.push(h);
          onSelect(merged);
        } else if (!g.additive) onSelect([]);
        break;
      }
      case 'series': {
        if (tool.kind !== 'tables') break;
        const end = snapVec(g.current, GRID_STEP, snapOn);
        const { centers, angle } = seriesCenters(g.start, end, tool.count, tool.spacing);
        onPlaceSeries(centers, angle);
        break;
      }
      case 'rotate':
        onLiveAngle?.(null);
        onCommit();
        break;
      case 'resize': case 'vertex': case 'bg':
        onCommit();
        break;
      default: break;
    }
    setGesture(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool.kind !== 'select' || !fullEditing) return;
    const seg = (e.target as Element).closest('[data-seg]');
    if (!seg) return;
    const [wallId, idx] = (seg.getAttribute('data-seg') || '').split('|');
    const p = snapVec(toPlan(e.clientX, e.clientY), GRID_STEP, snapOn);
    onChange(insertWallPoint(doc, wallId, Number(idx), p));
    onSelect([{ kind: 'wall', id: wallId }]);
  };

  // ── Dessin ────────────────────────────────────────────────────────────────────────────────────
  const g = gesture.current;
  const selected = (r: ItemRef) => inSelection(selection, r);
  const bgVisible = !!doc.backgroundUrl && (showBackground || tool.kind === 'background');
  const bgRect = doc.backgroundUrl ? backgroundRect(plan.canvas, imageSize, plan.bgScale ?? 1, plan.bgOffset ?? { x: 0, y: 0 }) : null;
  const single = selection.length === 1 ? selection[0] : null;
  const hs = 5 * unit; // demi-taille d'une poignée
  const cursor = spaceDown || g?.k === 'pan' ? (g?.k === 'pan' ? 'grabbing' : 'grab')
    : tool.kind === 'tables' || tool.kind === 'wall' ? 'crosshair' : tool.kind === 'background' ? 'move' : 'default';

  const seriesGhost = (() => {
    if (tool.kind !== 'tables') return null;
    if (g?.k === 'series') return seriesCenters(g.start, snapVec(g.current, GRID_STEP, snapOn), tool.count, tool.spacing);
    if (hover) return seriesCenters(snapVec(hover, GRID_STEP, snapOn), null, tool.count, tool.spacing);
    return null;
  })();

  const ghostDoc = seriesGhost && tool.kind === 'tables'
    ? addTables({ plan: { ...plan, tables: [] }, backgroundUrl: null }, seriesGhost.centers.map((c, i) => ({ center: c, number: tool.numbers[i] ?? '', shape: tool.shape, rotation: seriesGhost.angle })), null).doc.plan.tables
    : [];

  const wallGhost = tool.kind === 'wall' && hover ? wallPoint(hover, wallPts[wallPts.length - 1] ?? null, false) : null;

  return (
    <div
      ref={frame}
      data-theme-island="dark"
      className={`relative select-none overflow-hidden rounded-[18px] ${className}`}
      style={{ height, background: 'radial-gradient(circle at 50% 40%, #0d0d10, #000)', border: '1px solid rgba(255,255,255,0.08)', touchAction: 'none', cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={onDoubleClick}
    >
      <svg ref={svgRef} className="absolute inset-0 h-full w-full" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet"
        role="application" aria-roledescription="plan editor">
        <defs>
          <pattern id="vpe-grid" width={GRID_STEP * 2} height={GRID_STEP * 2} patternUnits="userSpaceOnUse">
            <circle cx={0.6} cy={0.6} r={0.6} fill="rgba(255,255,255,0.08)" />
          </pattern>
          <pattern id="vpe-hatch" width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={5} height={5} fill="#1a1a1d" /><rect width={1.6} height={5} fill="#3a3a40" />
          </pattern>
        </defs>
        <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#vpe-grid)" />

        {bgVisible && bgRect && (
          <g opacity={tool.kind === 'background' ? Math.max(0.55, plan.background?.opacity ?? 0.45) : plan.background?.opacity ?? 0.45}>
            <image href={doc.backgroundUrl!} x={bgRect.x} y={bgRect.y} width={bgRect.width} height={bgRect.height} preserveAspectRatio="none" />
            {tool.kind === 'background' && <rect x={bgRect.x} y={bgRect.y} width={bgRect.width} height={bgRect.height} fill="none" stroke="#FFFFFF" strokeWidth={unit * 1.5} strokeDasharray={`${6 * unit} ${4 * unit}`} />}
          </g>
        )}

        {plan.walls.map((w) => <WallShape key={w.id} wall={w} selected={selected({ kind: 'wall', id: w.id })} unit={unit} />)}
        {plan.elements.map((el) => <ElementShape key={el.id} el={el} />)}
        {plan.labels.map((l) => <LabelShape key={l.id} label={l} />)}
        {plan.tables.map((t) => (
          <TableShape key={t.id} table={t} color={colorOf(t.zoneId)} selected={selected({ kind: 'table', id: t.id })}
            flagged={!!flaggedIds?.has(t.id)} blocked={!!t.blocked || !!blockedIds?.has(t.id)} unit={unit} />
        ))}

        {/* Sélection : contours et poignées */}
        {selection.map((r) => {
          if (r.kind === 'table') return null;
          const it = findItem(plan, r);
          if (!it) return null;
          if (r.kind === 'wall') {
            const w = it as PlanWall;
            const showHandles = !!single && single.id === w.id && fullEditing && tool.kind === 'select';
            return showHandles ? (
              <g key={`h-${r.id}`}>
                {w.points.slice(0, -1).map((a, i) => {
                  const b = w.points[i + 1];
                  const mx = (a[0] + b[0]) / 2; const my = (a[1] + b[1]) / 2;
                  if (distance({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }) < 24 * unit) return null;
                  return (
                    <g key={`m${i}`} data-handle={`mid:${i}`} style={{ cursor: 'copy' }}>
                      <circle cx={mx} cy={my} r={hs * 1.1} fill="#0A0A0A" stroke="#FFFFFF" strokeWidth={unit} strokeOpacity={0.6} />
                      <path d={`M${mx - hs * 0.55} ${my}H${mx + hs * 0.55}M${mx} ${my - hs * 0.55}V${my + hs * 0.55}`} stroke="#FFFFFF" strokeWidth={unit * 1.2} />
                    </g>
                  );
                })}
                {w.points.map(([x, y], i) => (
                  <rect key={`v${i}`} data-handle={`vertex:${i}`} x={x - hs} y={y - hs} width={hs * 2} height={hs * 2} rx={unit}
                    fill="#FFFFFF" stroke={SELECT_RED} strokeWidth={unit * 1.5} style={{ cursor: 'move' }} />
                ))}
              </g>
            ) : null;
          }
          const box = r.kind === 'label' ? labelBox(it as PlanLabel) : { x: (it as PlanElement).x, y: (it as PlanElement).y, width: (it as PlanElement).width, height: (it as PlanElement).height };
          const rot = (it as PlanElement).rotation ?? 0;
          const c = r.kind === 'label' ? { x: (it as PlanLabel).x, y: (it as PlanLabel).y } : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          const isSingle = !!single && single.id === r.id && fullEditing && tool.kind === 'select';
          return (
            <g key={`h-${r.id}`} transform={rot ? `rotate(${rot} ${c.x} ${c.y})` : undefined}>
              <rect x={box.x - 2 * unit} y={box.y - 2 * unit} width={box.width + 4 * unit} height={box.height + 4 * unit} fill="none"
                stroke={SELECT_RED} strokeWidth={unit * 1.5} strokeDasharray={isSingle ? undefined : `${4 * unit} ${3 * unit}`} />
              {isSingle && (
                <>
                  <line x1={c.x} y1={box.y - 2 * unit} x2={c.x} y2={box.y - 18 * unit} stroke={SELECT_RED} strokeWidth={unit * 1.2} />
                  <circle data-handle="rotate" cx={c.x} cy={box.y - 22 * unit} r={hs * 1.2} fill="#FFFFFF" stroke={SELECT_RED} strokeWidth={unit * 1.5} style={{ cursor: 'grab' }} />
                  {r.kind === 'element' && [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => (
                    <rect key={`${sx},${sy}`} data-handle={`corner:${sx},${sy}`} x={c.x + (sx * box.width) / 2 - hs} y={c.y + (sy * box.height) / 2 - hs}
                      width={hs * 2} height={hs * 2} rx={unit} fill="#FFFFFF" stroke={SELECT_RED} strokeWidth={unit * 1.5}
                      style={{ cursor: sx === sy ? 'nwse-resize' : 'nesw-resize' }} />
                  ))}
                </>
              )}
            </g>
          );
        })}
        {single?.kind === 'table' && fullEditing && tool.kind === 'select' && (() => {
          const t = findItem(plan, single) as PlanTable | undefined;
          if (!t || isRoundShape(t.shape)) return null;
          const c = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
          return (
            <g transform={t.rotation ? `rotate(${t.rotation} ${c.x} ${c.y})` : undefined}>
              <line x1={c.x} y1={t.y - 5 * unit} x2={c.x} y2={t.y - 16 * unit} stroke={SELECT_RED} strokeWidth={unit * 1.2} />
              <circle data-handle="rotate" cx={c.x} cy={t.y - 20 * unit} r={hs * 1.1} fill="#FFFFFF" stroke={SELECT_RED} strokeWidth={unit * 1.5} style={{ cursor: 'grab' }} />
            </g>
          );
        })()}

        {/* Fantômes : série de tables, mur en cours, lasso */}
        {ghostDoc.map((t) => <TableShape key={t.id} table={t} color={tool.kind === 'tables' ? tool.color : '#FFFFFF'} ghost unit={unit} />)}
        {tool.kind === 'wall' && (wallPts.length > 0 || wallGhost) && (
          <g style={{ pointerEvents: 'none' }}>
            <polyline points={[...wallPts, ...(wallGhost ? [wallGhost] : [])].map((p) => `${p.x},${p.y}`).join(' ')} fill="none"
              stroke="#FFFFFF" strokeOpacity={0.85} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={wallPts.length ? undefined : '0'} />
            {wallPts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={hs * 0.9} fill={i === wallPts.length - 1 ? SELECT_RED : '#FFFFFF'} />)}
            {wallGhost && <circle cx={wallGhost.x} cy={wallGhost.y} r={hs * 0.8} fill="none" stroke="#FFFFFF" strokeWidth={unit} />}
          </g>
        )}
        {g?.k === 'marquee' && (() => {
          const b = boxFromCorners(g.start, g.current);
          return <rect x={b.x} y={b.y} width={b.width} height={b.height} fill="rgba(232,25,44,0.08)" stroke={SELECT_RED} strokeWidth={unit} strokeDasharray={`${4 * unit} ${3 * unit}`} />;
        })()}
      </svg>
      {children}
    </div>
  );
});

// ── Formes ──────────────────────────────────────────────────────────────────────────────────────

function TableShape({ table: t, color, selected = false, flagged = false, blocked = false, ghost = false, unit }: {
  table: PlanTable; color: string; selected?: boolean; flagged?: boolean; blocked?: boolean; ghost?: boolean; unit: number;
}) {
  const c = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
  const round = isRoundShape(t.shape);
  const r = Math.min(t.width, t.height) / 2;
  const num = tableNumber(t);
  const fill = blocked ? 'url(#vpe-hatch)' : `${color}33`;
  const common = { fill, stroke: color, strokeWidth: Math.max(1, unit * 1.4), strokeOpacity: blocked ? 0.5 : 1 };
  const font = Math.max(5, Math.min(r * 0.95, (Math.min(t.width, t.height) * 0.9) / Math.max(1, num.length * 0.62)));
  return (
    <g data-ref={ghost ? undefined : `table:${t.id}`} opacity={ghost ? 0.55 : 1} style={{ cursor: ghost ? 'crosshair' : 'move', pointerEvents: ghost ? 'none' : undefined }}>
      {selected && (round
        ? <circle cx={c.x} cy={c.y} r={r + 3.5 * unit + 1} fill="none" stroke={SELECT_RED} strokeWidth={unit * 2} />
        : <rect x={t.x - 3.5 * unit - 1} y={t.y - 3.5 * unit - 1} width={t.width + 7 * unit + 2} height={t.height + 7 * unit + 2} rx={4 + 3 * unit}
            fill="none" stroke={SELECT_RED} strokeWidth={unit * 2} transform={t.rotation ? `rotate(${t.rotation} ${c.x} ${c.y})` : undefined} />)}
      {flagged && <circle cx={c.x} cy={c.y} r={Math.max(t.width, t.height) / 2 + 7 * unit} fill="none" stroke="#F2B23C" strokeWidth={unit * 1.5} strokeDasharray={`${3 * unit} ${2 * unit}`} />}
      <g transform={t.rotation ? `rotate(${t.rotation} ${c.x} ${c.y})` : undefined}>
        {round
          ? <circle cx={c.x} cy={c.y} r={r} {...common} />
          : <rect x={t.x} y={t.y} width={t.width} height={t.height} rx={Math.min(t.borderRadius ?? 4, r)} {...common}
              transform={t.shape === 'diamond' ? `rotate(45 ${c.x} ${c.y})` : undefined} />}
      </g>
      <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize={font} fontWeight={700}
        fill={blocked ? 'rgba(255,255,255,0.45)' : '#FFFFFF'} style={{ pointerEvents: 'none' }}>{num}</text>
    </g>
  );
}

function WallShape({ wall, selected, unit }: { wall: PlanWall; selected: boolean; unit: number }) {
  const pts = wall.points.map(([x, y]) => `${x},${y}`).join(' ');
  return (
    <g data-ref={`wall:${wall.id}`} style={{ cursor: 'move' }}>
      {/* Zone de clic plus large que le trait. */}
      {wall.points.slice(0, -1).map((a, i) => (
        <line key={i} data-seg={`${wall.id}|${i}`} x1={a[0]} y1={a[1]} x2={wall.points[i + 1][0]} y2={wall.points[i + 1][1]}
          stroke="transparent" strokeWidth={Math.max(10 * unit, (wall.thickness ?? 3) + 6 * unit)} strokeLinecap="round" />
      ))}
      <polyline points={pts} fill="none" stroke={selected ? SELECT_RED : WALL_COLOR} strokeWidth={wall.thickness ?? 3}
        strokeLinejoin="round" strokeLinecap="round" style={{ pointerEvents: 'none' }} />
    </g>
  );
}

function ElementShape({ el }: { el: PlanElement }) {
  const filled = ELEMENT_FILLED.has(el.kind);
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const label = (el.label || el.kind).toUpperCase();
  return (
    <g data-ref={`element:${el.id}`} transform={el.rotation ? `rotate(${el.rotation} ${cx} ${cy})` : undefined} style={{ cursor: 'move' }}>
      <rect x={el.x} y={el.y} width={el.width} height={el.height} rx={3}
        fill={filled ? '#EDEDED' : 'rgba(255,255,255,0.03)'} stroke={filled ? 'none' : '#71717A'} strokeWidth={1.5} />
      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontSize={Math.max(6, Math.min(el.height * 0.42, 14))}
        fontWeight={700} letterSpacing="0.12em" fill={filled ? '#0A0A0A' : '#A1A1AA'} style={{ pointerEvents: 'none' }}>{label}</text>
    </g>
  );
}

function LabelShape({ label: l }: { label: PlanLabel }) {
  const box = labelBox(l);
  return (
    <g data-ref={`label:${l.id}`} transform={l.rotation ? `rotate(${l.rotation} ${l.x} ${l.y})` : undefined} style={{ cursor: 'move' }}>
      <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="transparent" />
      <text x={l.x} y={l.y} textAnchor="middle" dominantBaseline="central" fontSize={l.size ?? 11} fontWeight={600} letterSpacing="0.3em"
        fill="rgba(255,255,255,0.42)" style={{ pointerEvents: 'none' }}>{l.text.toUpperCase()}</text>
    </g>
  );
}
