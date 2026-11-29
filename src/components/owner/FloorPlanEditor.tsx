import { useState, useRef, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { toast } from 'sonner';
import { Plus, Trash2, Save, Loader2, GripVertical, Square, Image, ZoomIn, ZoomOut, Move, Copy, Check, AlertTriangle, Ruler, Maximize, Keyboard, Eye, EyeOff, RotateCw } from 'lucide-react';
import { normalizeRotation, rotateBy } from '@/lib/floorPlanRotation';
import { Slider } from '@/components/ui/slider';
import { FloorPlanTableShape } from '@/types';
import { renderTableShape, ShapeIcon } from '@/components/vip/floorPlanShapes';
import { getFittedBackgroundRect } from '@/lib/floorPlanBackground';
import { formatMoneyAuto } from '@/lib/money';
import { useTableAvailability } from '@/hooks/useTableAvailability';
import { parseTableServerError } from '@/lib/tablesConfig';

interface FloorTable {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  capacity: number;
  maxExtraPersons: number;
  extraPersonPrice: number;
  zoneId?: string;
  zoneName?: string;
  zoneColor?: string;
  /** Formule fixée à la table : elle ne se réserve qu'avec ce pack. */
  packId?: string;
  packName?: string;
  shape?: FloorPlanTableShape;
  color?: string;
  borderRadius?: number;
  fillOpacity?: number;
  /** Degrés, multiple de 45 (0 par défaut). */
  rotation?: number;
}

/** Formule (pack) proposable sur une table du plan. */
export interface FloorPlanPackOption {
  id: string;
  name: string;
  zoneId: string;
  baseCapacity: number;
  basePrice: number;
  maxExtraPersons?: number;
  /** Plafond de tables de la formule : le plan ne peut pas lui lier plus de tables. */
  limitTables?: boolean;
  tablesCount?: number;
}

interface FloorZoneArea {
  id: string;
  zoneId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fillOpacity?: number;
  borderRadius?: number;
  showLabel?: boolean;
  labelOffsetX?: number;
  labelOffsetY?: number;
  labelFontSize?: number;
  labelRotation?: number;
}

interface FloorPlanEditorProps {
  open: boolean;
  onClose: () => void;
  venueId: string;
  /**
   * Plan EVENT-scopé (soirée d'organisateur sans club, ou plan propre à une
   * soirée) : la sauvegarde passe par `upsert_event_floor_plan` et l'image de
   * fond va dans le bucket `floor-plans` (ouvert aux organisateurs). Sans lui,
   * l'éditeur écrit le plan de niveau club comme avant.
   */
  eventId?: string | null;
  /**
   * Plan d'une SALLE VIP enregistrée (modèle d'organisateur) : la sauvegarde passe
   * par `update_vip_room_plan`, le fond va dans `floor-plans/room-<id>/`. Le plan se
   * modifie sur la salle elle-même, sans détour par une soirée.
   */
  roomId?: string | null;
  existingLayout?: { tables: FloorTable[]; zoneAreas?: FloorZoneArea[]; bgOffset?: { x: number; y: number }; bgScale?: number; showTableLabels?: boolean } | null;
  existingBackgroundUrl?: string | null;
  zones: { id: string; name: string; color: string }[];
  /**
   * Formules de chaque zone. Quand elles sont fournies, une table peut être
   * fixée à une formule (« les violettes : 6 pers. à 600 € ») — le client ne
   * choisit plus sa formule sur cette table, et la capacité suit la formule.
   */
  packs?: FloorPlanPackOption[];
  onSave: () => void;
}

const GRID_SIZE = 20;
const SNAP_THRESHOLD = 5;
const CANVAS_WIDTH = 600;
const CANVAS_HEIGHT = 400;
// Zoom de TRAVAIL du canvas (confort de l'éditeur, jamais persisté) — distinct
// du « zoom fond », qui règle l'échelle de l'image dans le plan et fait partie
// du layout.
// Une table peut descendre à 8 px : assez pour un point sur un grand plan.
const TABLE_MIN_SIZE = 8;
const TABLE_MAX_SIZE = 200;

// Numeric field that lets the user clear and retype freely; only valid values are applied,
// out-of-range ones show a message instead of being silently clamped.
function SizeInput({ value, min, max, onCommit }: { value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState(String(value));
  const n = Number(draft);
  const invalid = draft.trim() === '' || !Number.isFinite(n) || n < min || n > max;
  // Follow external changes (resizing on the canvas) without overwriting what is being typed.
  useEffect(() => {
    if (Number(draft) !== value) setDraft(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <>
      <Input type="number" value={draft} min={min} max={max} step={1} aria-invalid={invalid}
        className={invalid ? 'border-destructive focus-visible:ring-destructive' : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min && v <= max) onCommit(Math.round(v));
        }} />
      {invalid && <p className="mt-1 text-[11px] text-destructive">{t('vipHost.sizeRange').replace('{min}', String(min)).replace('{max}', String(max))}</p>}
    </>
  );
}
const VIEW_ZOOM_MIN = 0.5;
const VIEW_ZOOM_MAX = 3;
const VIEW_ZOOM_STEP = 0.25;
const clampViewZoom = (z: number) => Math.min(VIEW_ZOOM_MAX, Math.max(VIEW_ZOOM_MIN, Math.round(z * 100) / 100));

const SHAPES: FloorPlanTableShape[] = ['rectangle', 'circle', 'diamond', 'star'];

export function FloorPlanEditor({
  open,
  onClose,
  venueId,
  eventId,
  roomId,
  existingLayout,
  existingBackgroundUrl,
  zones,
  packs = [],
  onSave,
}: FloorPlanEditorProps) {
  const { t } = useLanguage();
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [zoneAreas, setZoneAreas] = useState<FloorZoneArea[]>([]);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [selectedZoneArea, setSelectedZoneArea] = useState<string | null>(null);
  const [hoveredZoneArea, setHoveredZoneArea] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ type: 'table' | 'zone' | 'bg' | 'zone-label'; id: string } | null>(null);
  const [resizing, setResizing] = useState<{ type: 'table' | 'zone'; id: string; corner: string } | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [resizeStart, setResizeStart] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [saving, setSaving] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  // Le contenu du Sheet vit dans un Portal Radix, rendu au rendu SUIVANT
  // l'ouverture : une ref classique est encore nulle quand un effet sur
  // `open` s'exécute. La ref callback expose l'élément en state, et le
  // listener molette se pose dès que la div existe vraiment.
  const [canvasWrapEl, setCanvasWrapEl] = useState<HTMLDivElement | null>(null);
  const bindCanvasWrap = useCallback((el: HTMLDivElement | null) => {
    canvasWrapRef.current = el;
    setCanvasWrapEl(el);
  }, []);
  const [viewZoom, setViewZoom] = useState(1);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [bgOpacity, setBgOpacity] = useState(0.75);
  const [bgOffset, setBgOffset] = useState({ x: 0, y: 0 });
  const [bgScale, setBgScale] = useState(1);
  // Numéros dans les formes (éditeur ET plan client) — réglage du plan, persisté.
  const [showTableLabels, setShowTableLabels] = useState(true);
  const [bgDragMode, setBgDragMode] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [bgImageSize, setBgImageSize] = useState({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
  const [alignGuides, setAlignGuides] = useState<{ type: 'h' | 'v'; pos: number }[]>([]);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedSnapshotRef = useRef<string | null>(null);
  const errorToastShownRef = useRef(false);
  // Where a table sat when its drag began — lets handleEnd tell a real drag from a plain click.
  const tableDragStartRef = useRef<{ x: number; y: number } | null>(null);
  // Latest state, mirrored into a ref so async writers persist the CURRENT layout, never a
  // stale closure. writeChainRef serializes every write so they can't race / clobber.
  const liveRef = useRef({ tables, zoneAreas, bgOffset, bgScale, showTableLabels, backgroundUrl, venueId, eventId, roomId });
  const writeChainRef = useRef<Promise<unknown>>(Promise.resolve());

  // Single canonical serializer — used for both the DB write and the dirty-check,
  // so the autosave snapshot and the saved layout always normalize identically.
  const buildLayout = (
    tbls: FloorTable[] = tables,
    zAreas: FloorZoneArea[] = zoneAreas,
    off: { x: number; y: number } = bgOffset,
    scale: number = bgScale,
    labels: boolean = showTableLabels,
  ) => ({
    tables: tbls.map(t => ({
      id: t.id, name: t.name, x: t.x, y: t.y, width: t.width, height: t.height,
      capacity: t.capacity, maxExtraPersons: t.maxExtraPersons || 0, extraPersonPrice: t.extraPersonPrice || 0,
      zoneId: t.zoneId || null, zoneName: t.zoneName || null,
      packId: t.packId || null, packName: t.packName || null,
      zoneColor: t.zoneColor || null, shape: t.shape || 'rectangle', color: t.color || null,
      borderRadius: t.borderRadius ?? 6, fillOpacity: t.fillOpacity ?? 0.55,
      rotation: normalizeRotation(t.rotation),
    })),
    zoneAreas: zAreas.map(z => ({ id: z.id, zoneId: z.zoneId, x: z.x, y: z.y, width: z.width, height: z.height, fillOpacity: z.fillOpacity ?? 0.05, borderRadius: z.borderRadius ?? 8, showLabel: z.showLabel ?? true, labelOffsetX: z.labelOffsetX ?? 0, labelOffsetY: z.labelOffsetY ?? 0, labelFontSize: z.labelFontSize ?? 10, labelRotation: z.labelRotation ?? 0 })),
    bgOffset: off, bgScale: scale, showTableLabels: labels,
  });

  const snapshotOf = (
    tbls: FloorTable[], zAreas: FloorZoneArea[], off: { x: number; y: number }, scale: number, bgUrl: string | null,
    labels: boolean = showTableLabels,
  ) => JSON.stringify({ layout: buildLayout(tbls, zAreas, off, scale, labels), bg: bgUrl || null });

  // Mirror current state every render so async writers read the latest, not a stale closure.
  liveRef.current = { tables, zoneAreas, bgOffset, bgScale, showTableLabels, backgroundUrl, venueId, eventId, roomId };
  // Une portée suffit : la soirée (event-scopé) ou le club (venue-scopé).
  const hasScope = !!(eventId || venueId || roomId);

  type LiveState = typeof liveRef.current;
  type SaveResult = { ok: boolean; code?: string; message?: string };

  // Tables du plan qui portent une réservation active : on ne les supprime pas (le serveur le refuse aussi, YU003).
  const { unavailableTableIds } = useTableAvailability(open && eventId ? eventId : undefined);

  // Message clair pour un échec d'enregistrement (code stable du serveur, sinon « non enregistré »).
  const saveErrorText = (res: SaveResult): string => {
    const parsed = parseTableServerError({ code: res.code, message: res.message });
    if (parsed?.kind === 'pack_cap') return t('vipHost.floorPlanPackLimit');
    if (parsed?.kind === 'table_has_reservation') {
      const name = liveRef.current.tables.find((x) => x.id === parsed.tableId)?.name;
      return name ? t('tblp.plan.soldTable').replace('{name}', name) : t('tblp.plan.soldTableUnknown');
    }
    if (res.code === '23514') return t('vipHost.floorPlanTableInUse');
    if (res.code === 'NO_ROW') return t('tblp.plan.notSaved');
    return `${t('tblp.plan.notSaved')} ${t('tblp.plan.notSavedHint')}`;
  };

  // Atomic write, via RPC and not a PostgREST upsert: the venue-level plan is now guarded by a
  // PARTIAL unique index (venue_id WHERE event_id IS NULL), so a club can hold both its venue plan
  // and one event-scoped plan per co-event. Postgres cannot infer a partial index without its
  // predicate, and PostgREST cannot emit one — `onConflict: 'venue_id'` fails with 42P10. The RPC
  // spells the predicate out. It stays SECURITY INVOKER, so RLS and the seated-table guard (23514)
  // behave exactly as before. A null id back means the write was blocked (RLS / not the owner),
  // which we surface as an error instead of reporting a phantom success.
  const writeLayout = async (live: LiveState): Promise<SaveResult> => {
    if (!live.venueId && !live.eventId && !live.roomId) return { ok: false, code: 'NO_VENUE' };
    const layout = buildLayout(live.tables, live.zoneAreas, live.bgOffset, live.bgScale, live.showTableLabels);
    const { data: id, error } = live.roomId
      ? await supabase.rpc('update_vip_room_plan', {
          p_room_id: live.roomId,
          p_layout: JSON.parse(JSON.stringify(layout)),
          p_background_image_url: live.backgroundUrl,
        })
      : live.eventId
      ? await supabase.rpc('upsert_event_floor_plan', {
          p_event_id: live.eventId,
          p_layout: JSON.parse(JSON.stringify(layout)),
          p_background_image_url: live.backgroundUrl,
        })
      : await supabase.rpc('upsert_venue_floor_plan', {
          p_venue_id: live.venueId,
          p_layout: JSON.parse(JSON.stringify(layout)),
          p_background_image_url: live.backgroundUrl,
        });
    if (error) {
      console.error('Error saving floor plan:', error);
      return { ok: false, code: (error as { code?: string }).code, message: (error as { message?: string }).message };
    }
    if (!id) {
      console.error('Floor plan save persisted no row (RLS / ownership?)');
      return { ok: false, code: 'NO_ROW' };
    }
    return { ok: true };
  };

  // Single-flight writer: every save (autosave, manual, close) joins one promise chain, so writes
  // never overlap and each link persists the LATEST state from liveRef. Redundant links no-op via
  // the snapshot guard. This is what makes "add tables → save" land the final layout, every time.
  const persist = (): Promise<SaveResult> => {
    const run = writeChainRef.current.then(async () => {
      const live = liveRef.current;
      const snap = snapshotOf(live.tables, live.zoneAreas, live.bgOffset, live.bgScale, live.backgroundUrl, live.showTableLabels);
      if (snap === lastSavedSnapshotRef.current) return { ok: true };
      setSaveState('saving');
      const res = await writeLayout(live);
      if (res.ok) {
        lastSavedSnapshotRef.current = snap;
        errorToastShownRef.current = false;
        setSaveState('saved');
      } else {
        setSaveState('error');
      }
      return res;
    });
    writeChainRef.current = run.catch(() => undefined);
    return run;
  };

  const loadBaseline = () => {
    const nextTables: FloorTable[] = existingLayout?.tables
      ? existingLayout.tables.map(t => ({ ...t, maxExtraPersons: t.maxExtraPersons ?? 0, extraPersonPrice: t.extraPersonPrice ?? 0 }))
      : [];
    const nextZoneAreas: FloorZoneArea[] = existingLayout?.zoneAreas ?? [];
    const nextBgOffset = existingLayout?.bgOffset ?? { x: 0, y: 0 };
    const nextBgScale = existingLayout?.bgScale ?? 1;
    const nextBgUrl = existingBackgroundUrl || null;
    const nextLabels = existingLayout?.showTableLabels ?? true;
    setTables(nextTables);
    setZoneAreas(nextZoneAreas);
    setBgOffset(nextBgOffset);
    setBgScale(nextBgScale);
    setBackgroundUrl(nextBgUrl);
    setShowTableLabels(nextLabels);
    setViewZoom(1);
    // Capture the just-loaded layout as the baseline so autosave doesn't fire on open.
    lastSavedSnapshotRef.current = snapshotOf(nextTables, nextZoneAreas, nextBgOffset, nextBgScale, nextBgUrl, nextLabels);
    setSaveState('saved');
    setCloseError(null);
    errorToastShownRef.current = false;
  };
  useEffect(() => {
    loadBaseline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingLayout, existingBackgroundUrl, open]);

  // Échec définitif d'enregistrement (plan du club vendu, droits) : on rend le dernier plan enregistré et on ferme,
  // sans rien écrire. Sans cette issue, « Réessayer » refaisait le même envoi.
  const discardChanges = () => {
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    loadBaseline();
    onClose();
  };

  // Debounced autosave: persists ~1s after the last change to any saved field.
  // Snapshot equality keeps it from writing when nothing actually changed.
  useEffect(() => {
    if (!open || !hasScope) return;
    const snapshot = snapshotOf(tables, zoneAreas, bgOffset, bgScale, backgroundUrl);
    if (snapshot === lastSavedSnapshotRef.current) return;
    setSaveState('saving');
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      persist().then(res => {
        if (!res.ok && !errorToastShownRef.current) {
          errorToastShownRef.current = true;
          toast.error(saveErrorText(res));
        }
      });
    }, 1000);
    return () => { if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; } };
    // Content-only deps on purpose: reacting to `open` here would race the hydration
    // effect (stale snapshot vs freshly-set baseline). `open`/`venueId` are read via the guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, zoneAreas, bgOffset, bgScale, backgroundUrl, showTableLabels]);

  useEffect(() => {
    if (!backgroundUrl) {
      setBgImageSize({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
      return;
    }

    const image = new window.Image();
    image.onload = () => {
      setBgImageSize({
        width: image.naturalWidth || CANVAS_WIDTH,
        height: image.naturalHeight || CANVAS_HEIGHT,
      });
    };
    image.src = backgroundUrl;
  }, [backgroundUrl]);

  const handleBgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBg(true);
    try {
      const ext = file.name.split('.').pop();
      // Plan de soirée : bucket `floor-plans` (policies organisateur), dossier
      // par soirée. Plan de club : bucket `venue-assets` (policies club).
      const bucket = eventId || roomId ? 'floor-plans' : 'venue-assets';
      const path = roomId ? `room-${roomId}/floor-plan-bg.${ext}` : eventId ? `event-${eventId}/floor-plan-bg.${ext}` : `${venueId}/floor-plan-bg.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(path, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(path);
      const cacheBustedUrl = `${urlData.publicUrl}?v=${Date.now()}`;
      setBackgroundUrl(cacheBustedUrl);
      setBgImageSize({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
      setBgOffset({ x: 0, y: 0 });
      setBgScale(1);
      toast.success(t('vipHost.bgUploaded'));
    } catch {
      toast.error(t('common.error'));
    } finally {
      setUploadingBg(false);
    }
  };

  const addZoneArea = (zoneId: string) => {
    const zone = zones.find(z => z.id === zoneId);
    if (!zone) return;
    const newZoneArea: FloorZoneArea = {
      id: crypto.randomUUID(),
      zoneId,
      x: 40, y: 40, width: 200, height: 150,
    };
    setZoneAreas([...zoneAreas, newZoneArea]);
    setSelectedZoneArea(newZoneArea.id);
    setSelectedTable(null);
  };

  // Next collision-free "Table N" label, scoped to a zone (or to unzoned tables when no zoneId).
  // Uses the highest existing index + 1 — NOT the count — so deletes/renames/duplicates can never
  // produce two tables with the same name in a zone (which would be ambiguous for staff & guests).
  const nextTableName = (pool: FloorTable[], zoneId?: string) => {
    const scoped = pool.filter(t => (zoneId ? t.zoneId === zoneId : !t.zoneId));
    let max = 0;
    for (const t of scoped) {
      const m = /(\d+)\s*$/.exec((t.name || '').trim());
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return `Table ${max + 1}`;
  };

  const addTable = () => {
    // Cascade each new table so they don't stack on the exact same spot.
    const w = 40, h = 40;
    const slot = tables.length % 9;
    const newTable: FloorTable = {
      id: crypto.randomUUID(),
      name: nextTableName(tables),
      x: Math.min(60 + slot * 22, CANVAS_WIDTH - w),
      y: Math.min(60 + slot * 22, CANVAS_HEIGHT - h),
      width: w, height: h, capacity: 6, maxExtraPersons: 0, extraPersonPrice: 0,
      shape: 'rectangle',
    };
    setTables([...tables, newTable]);
    setSelectedTable(newTable.id);
    setSelectedZoneArea(null);
  };

  const duplicateTable = (tableId: string, snapshot?: FloorTable, offsetSteps = 1) => {
    const src = snapshot ?? tables.find(t => t.id === tableId);
    if (!src) return;
    // Dupliquer une table liée à une formule déjà pleine : la copie perd la formule.
    const srcPack = src.packId ? packs.find(p => p.id === src.packId) : undefined;
    const dropPack = !!srcPack && packIsFull(srcPack);
    if (dropPack) toast.info(t('vipHost.packFullOnPlan').replace('{pack}', srcPack!.name).replace('{max}', String(srcPack!.tablesCount)));
    const dup: FloorTable = {
      ...src,
      ...(dropPack ? { packId: undefined, packName: undefined } : {}),
      id: crypto.randomUUID(),
      name: nextTableName(tables, src.zoneId),
      x: Math.min(src.x + 20 * offsetSteps, CANVAS_WIDTH - src.width),
      y: Math.min(src.y + 20 * offsetSteps, CANVAS_HEIGHT - src.height),
    };
    setTables([...tables, dup]);
    setSelectedTable(dup.id);
    setSelectedZoneArea(null);
  };

  // Renumber the tables of each zone (per name prefix) so numbering always restarts at 1
  // without gaps, keeping the current order. Names without a trailing number are untouched.
  const renumberTables = (pool: FloorTable[]): FloorTable[] => {
    const groups = new Map<string, { t: FloorTable; n: number }[]>();
    pool.forEach(t => {
      const m = /^(.*?)(\d+)\s*$/.exec((t.name || '').trim());
      if (!m) return;
      const key = `${t.zoneId ?? ''}|${m[1]}`;
      const arr = groups.get(key) ?? [];
      arr.push({ t, n: parseInt(m[2], 10) });
      groups.set(key, arr);
    });
    const renamed = new Map<string, string>();
    groups.forEach((arr, key) => {
      const prefix = key.slice(key.indexOf('|') + 1);
      arr.sort((a, b) => a.n - b.n).forEach((e, i) => renamed.set(e.t.id, `${prefix}${i + 1}`));
    });
    return pool.map(t => (renamed.has(t.id) && renamed.get(t.id) !== t.name ? { ...t, name: renamed.get(t.id)! } : t));
  };

  const removeTable = (tableId: string) => {
    if (unavailableTableIds.has(tableId)) {
      const name = tables.find(t => t.id === tableId)?.name ?? '';
      toast.error(t('tblp.plan.soldTable').replace('{name}', name));
      return;
    }
    setTables(renumberTables(tables.filter(t => t.id !== tableId)));
    if (selectedTable === tableId) setSelectedTable(null);
  };

  const removeZoneArea = (zoneAreaId: string) => {
    setZoneAreas(zoneAreas.filter(z => z.id !== zoneAreaId));
    if (selectedZoneArea === zoneAreaId) setSelectedZoneArea(null);
  };

  const updateTable = (tableId: string, updates: Partial<FloorTable>) => {
    setTables(tables.map(t => t.id === tableId ? { ...t, ...updates } : t));
  };

  const updateZoneArea = (zoneAreaId: string, updates: Partial<FloorZoneArea>) => {
    setZoneAreas(zoneAreas.map(z => z.id === zoneAreaId ? { ...z, ...updates } : z));
  };

  const clipboardRef = useRef<{ table: FloorTable; pastes: number } | null>(null);

  // Keyboard shortcuts — only when the editor is open and focus isn't in a field.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const tag = (el?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) return;

      if ((e.metaKey || e.ctrlKey) && (e.key === 'd' || e.key === 'D')) {
        if (selectedTable) { e.preventDefault(); duplicateTable(selectedTable); }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'c' || e.key === 'C')) {
        const tbl = selectedTable ? tables.find(t => t.id === selectedTable) : undefined;
        if (tbl) { e.preventDefault(); clipboardRef.current = { table: { ...tbl }, pastes: 0 }; }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'v' || e.key === 'V')) {
        const clip = clipboardRef.current;
        if (clip) {
          e.preventDefault();
          clip.pastes += 1;
          duplicateTable(clip.table.id, clip.table, clip.pastes);
        }
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tbl = selectedTable ? tables.find(t => t.id === selectedTable) : undefined;
        if (tbl) { e.preventDefault(); updateTable(tbl.id, { rotation: rotateBy(tbl.rotation, e.shiftKey ? -1 : 1) }); }
        return;
      }
      if (e.key === 'Escape') { setSelectedTable(null); setSelectedZoneArea(null); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedTable) { e.preventDefault(); removeTable(selectedTable); }
        else if (selectedZoneArea) { e.preventDefault(); removeZoneArea(selectedZoneArea); }
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (!selectedTable) return;
        const tbl = tables.find(t => t.id === selectedTable);
        if (!tbl) return;
        e.preventDefault();
        const dist = e.shiftKey ? 10 : 1;
        let { x, y } = tbl;
        if (e.key === 'ArrowUp') y -= dist;
        if (e.key === 'ArrowDown') y += dist;
        if (e.key === 'ArrowLeft') x -= dist;
        if (e.key === 'ArrowRight') x += dist;
        updateTable(selectedTable, {
          x: Math.max(0, Math.min(x, CANVAS_WIDTH - tbl.width)),
          y: Math.max(0, Math.min(y, CANVAS_HEIGHT - tbl.height)),
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedTable, selectedZoneArea, tables]);

  const getEventPosition = (e: React.MouseEvent | React.TouchEvent) => {
    if (!svgRef.current) return { x: 0, y: 0 };
    const rect = svgRef.current.getBoundingClientRect();
    // Le SVG est rendu à CANVAS × viewZoom px pour un viewBox fixe : on
    // ramène les pixels écran dans l'espace du plan.
    if ('touches' in e) {
      const touch = e.touches[0];
      return { x: (touch.clientX - rect.left) / viewZoom, y: (touch.clientY - rect.top) / viewZoom };
    }
    return { x: ((e as React.MouseEvent).clientX - rect.left) / viewZoom, y: ((e as React.MouseEvent).clientY - rect.top) / viewZoom };
  };

  // Ctrl/⌘ + molette (= pincement sur trackpad) zoome le plan, sans laisser le
  // navigateur zoomer la page. React enregistre `wheel` en passif : on passe
  // par un listener natif non passif.
  useEffect(() => {
    const el = canvasWrapEl;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      // Pincement trackpad = petits deltas continus ; molette = crans. Un
      // facteur proportionnel au delta rend les deux fluides.
      const factor = Math.exp(-ev.deltaY * 0.01);
      setViewZoom(z => clampViewZoom(z * factor));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canvasWrapEl]);

  // Ajuste le plan à la largeur disponible du canvas.
  const fitViewZoom = () => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const available = el.clientWidth - 32; // padding p-4
    setViewZoom(clampViewZoom(available / CANVAS_WIDTH));
  };

  const handleTableStart = (e: React.MouseEvent | React.TouchEvent, tableId: string) => {
    e.preventDefault(); e.stopPropagation();
    if (bgDragMode) return;
    const table = tables.find(t => t.id === tableId);
    if (!table) return;
    const pos = getEventPosition(e);
    setDragging({ type: 'table', id: tableId });
    setDragOffset({ x: pos.x - table.x, y: pos.y - table.y });
    tableDragStartRef.current = { x: table.x, y: table.y };
    setSelectedTable(tableId);
    setSelectedZoneArea(null);
  };

  const handleZoneStart = (e: React.MouseEvent | React.TouchEvent, zoneAreaId: string) => {
    e.preventDefault(); e.stopPropagation();
    if (bgDragMode) return;
    const zoneArea = zoneAreas.find(z => z.id === zoneAreaId);
    if (!zoneArea) return;
    const pos = getEventPosition(e);
    setDragging({ type: 'zone', id: zoneAreaId });
    setDragOffset({ x: pos.x - zoneArea.x, y: pos.y - zoneArea.y });
    setSelectedZoneArea(zoneAreaId);
    setSelectedTable(null);
  };

  const handleBgDragStart = (e: React.MouseEvent | React.TouchEvent) => {
    if (!bgDragMode || !backgroundUrl) return;
    e.preventDefault();
    const pos = getEventPosition(e);
    setDragging({ type: 'bg', id: 'bg' });
    setDragOffset({ x: pos.x - bgOffset.x, y: pos.y - bgOffset.y });
  };

  const handleResizeStart = (e: React.MouseEvent | React.TouchEvent, type: 'table' | 'zone', id: string, corner: string) => {
    e.preventDefault(); e.stopPropagation();
    const pos = getEventPosition(e);
    if (type === 'zone') {
      const zoneArea = zoneAreas.find(z => z.id === id);
      if (zoneArea) setResizeStart({ x: pos.x, y: pos.y, width: zoneArea.width, height: zoneArea.height });
      setSelectedZoneArea(id); setSelectedTable(null);
    } else {
      const table = tables.find(t => t.id === id);
      if (table) setResizeStart({ x: pos.x, y: pos.y, width: table.width, height: table.height });
      setSelectedTable(id); setSelectedZoneArea(null);
    }
    setResizing({ type, id, corner });
  };

  const handleMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (!svgRef.current) return;
    const pos = getEventPosition(e);

    if (resizing) {
      const deltaX = pos.x - resizeStart.x;
      const deltaY = pos.y - resizeStart.y;
      let newWidth = resizeStart.width;
      let newHeight = resizeStart.height;
      if (resizing.corner.includes('e')) newWidth = resizeStart.width + deltaX;
      if (resizing.corner.includes('s')) newHeight = resizeStart.height + deltaY;
      const minSize = resizing.type === 'zone' ? 30 : TABLE_MIN_SIZE;
      // Maj enfoncée : proportions verrouillées. Un cercle reste rond, un
      // rectangle garde son ratio — on applique un seul facteur d'échelle,
      // pris sur l'axe que la souris a le plus étiré, puis on borne ce
      // facteur pour que NI la largeur NI la hauteur ne sortent des limites.
      const keepRatio = !('touches' in e) && (e as React.MouseEvent).shiftKey;
      if (keepRatio && resizeStart.width > 0 && resizeStart.height > 0) {
        const kx = resizing.corner.includes('e') ? newWidth / resizeStart.width : null;
        const ky = resizing.corner.includes('s') ? newHeight / resizeStart.height : null;
        let k = kx !== null && ky !== null ? Math.max(kx, ky) : (kx ?? ky ?? 1);
        const kMin = Math.max(minSize / resizeStart.width, minSize / resizeStart.height);
        const kMax = Math.min(CANVAS_WIDTH / resizeStart.width, CANVAS_HEIGHT / resizeStart.height);
        k = Math.max(kMin, Math.min(k, kMax));
        newWidth = resizeStart.width * k;
        newHeight = resizeStart.height * k;
      } else {
        newWidth = Math.max(minSize, Math.min(newWidth, CANVAS_WIDTH));
        newHeight = Math.max(minSize, Math.min(newHeight, CANVAS_HEIGHT));
      }
      if (resizing.type === 'zone') updateZoneArea(resizing.id, { width: newWidth, height: newHeight });
      else updateTable(resizing.id, { width: newWidth, height: newHeight });
      return;
    }

    if (!dragging) return;

    if (dragging.type === 'bg') {
      setBgOffset({ x: pos.x - dragOffset.x, y: pos.y - dragOffset.y });
      return;
    }

    if (dragging.type === 'zone-label') {
      const zoneArea = zoneAreas.find(z => z.id === dragging.id);
      if (zoneArea) {
        const baseLabelX = zoneArea.x + zoneArea.width / 2;
        const baseLabelY = zoneArea.y + zoneArea.height + 13;
        updateZoneArea(dragging.id, {
          labelOffsetX: pos.x - dragOffset.x - baseLabelX,
          labelOffsetY: pos.y - dragOffset.y - baseLabelY,
        });
      }
      return;
    }

    let newX = pos.x - dragOffset.x;
    let newY = pos.y - dragOffset.y;

    // Smart alignment guides + snap to the nearest table edge/center (Figma-style)
    if (dragging.type === 'table') {
      const table = tables.find(t => t.id === dragging.id);
      if (table) {
        const cx = newX + table.width / 2;
        const cy = newY + table.height / 2;
        const right = newX + table.width;
        const bottom = newY + table.height;

        // Best snap candidate per axis: { dist, target (new x/y), guide (line position) }
        let bestVX: { dist: number; v: number; g: number } | null = null;
        let bestHY: { dist: number; v: number; g: number } | null = null;
        const considerV = (d: number, v: number, g: number) => { if (d < SNAP_THRESHOLD && (!bestVX || d < bestVX.dist)) bestVX = { dist: d, v, g }; };
        const considerH = (d: number, v: number, g: number) => { if (d < SNAP_THRESHOLD && (!bestHY || d < bestHY.dist)) bestHY = { dist: d, v, g }; };

        for (const other of tables) {
          if (other.id === dragging.id) continue;
          const oCx = other.x + other.width / 2;
          const oCy = other.y + other.height / 2;
          const oRight = other.x + other.width;
          const oBottom = other.y + other.height;

          // Vertical alignment (x): left/right edges, centers, edge-to-edge
          considerV(Math.abs(newX - other.x), other.x, other.x);
          considerV(Math.abs(right - oRight), oRight - table.width, oRight);
          considerV(Math.abs(cx - oCx), oCx - table.width / 2, oCx);
          considerV(Math.abs(newX - oRight), oRight, oRight);
          considerV(Math.abs(right - other.x), other.x - table.width, other.x);

          // Horizontal alignment (y): top/bottom edges, centers, edge-to-edge
          considerH(Math.abs(newY - other.y), other.y, other.y);
          considerH(Math.abs(bottom - oBottom), oBottom - table.height, oBottom);
          considerH(Math.abs(cy - oCy), oCy - table.height / 2, oCy);
          considerH(Math.abs(newY - oBottom), oBottom, oBottom);
          considerH(Math.abs(bottom - other.y), other.y - table.height, other.y);
        }

        const guides: { type: 'h' | 'v'; pos: number }[] = [];
        if (bestVX) { newX = (bestVX as { v: number }).v; guides.push({ type: 'v', pos: (bestVX as { g: number }).g }); }
        if (bestHY) { newY = (bestHY as { v: number }).v; guides.push({ type: 'h', pos: (bestHY as { g: number }).g }); }
        setAlignGuides(guides);
        newX = Math.max(0, Math.min(newX, CANVAS_WIDTH - table.width));
        newY = Math.max(0, Math.min(newY, CANVAS_HEIGHT - table.height));
      }
      updateTable(dragging.id, { x: newX, y: newY });
    } else {
      const zoneArea = zoneAreas.find(z => z.id === dragging.id);
      if (zoneArea) {
        newX = Math.max(0, Math.min(newX, CANVAS_WIDTH - zoneArea.width));
        newY = Math.max(0, Math.min(newY, CANVAS_HEIGHT - zoneArea.height));
      }
      updateZoneArea(dragging.id, { x: newX, y: newY });
    }
  };

  const handleEnd = () => {
    // Spatial zone membership only re-evaluates on a real DRAG — a plain click that just
    // selects a table must never change its zone. We compare against where the drag began.
    if (dragging?.type === 'table') {
      const table = tables.find(t => t.id === dragging.id);
      const start = tableDragStartRef.current;
      const moved = !!table && (!start || Math.abs(table.x - start.x) > 3 || Math.abs(table.y - start.y) > 3);
      if (table && moved) {
        const tableCx = table.x + table.width / 2;
        const tableCy = table.y + table.height / 2;
        const containingZone = zoneAreas.find(z =>
          tableCx >= z.x && tableCx <= z.x + z.width &&
          tableCy >= z.y && tableCy <= z.y + z.height
        );
        if (containingZone) {
          const zone = zones.find(z => z.id === containingZone.zoneId);
          if (zone && table.zoneId !== containingZone.zoneId) {
            // Count existing tables in this zone (excluding current)
            const name = nextTableName(tables.filter(t => t.id !== dragging.id), zone.id);
            updateTable(dragging.id, { zoneId: zone.id, zoneName: zone.name, zoneColor: zone.color, name });
          }
        } else if (table.zoneId && zoneAreas.some(z => z.zoneId === table.zoneId)) {
          // Only drop the zone if it's governed by a drawn area on the canvas and the table
          // was dragged out of it. Zones assigned via the dropdown (no area) stay put.
          updateTable(dragging.id, { zoneId: undefined, zoneName: undefined, zoneColor: undefined });
        }
      }
    }
    tableDragStartRef.current = null;
    setDragging(null); setResizing(null); setAlignGuides([]);
  };

  const backgroundRect = getFittedBackgroundRect({
    canvasWidth: CANVAS_WIDTH,
    canvasHeight: CANVAS_HEIGHT,
    imageWidth: bgImageSize.width,
    imageHeight: bgImageSize.height,
    scale: bgScale,
    offsetX: bgOffset.x,
    offsetY: bgOffset.y,
  });

  // Explicit "Save" button — drains the write chain to the latest state, then closes.
  const handleSaveAndClose = async () => {
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    if (!hasScope) { onClose(); return; }
    setSaving(true);
    const res = await persist();
    setSaving(false);
    if (res.ok) {
      toast.success(t('vipHost.floorPlanSaved'));
      onSave();
      onClose();
    } else {
      // 23514 = the prevent_floor_plan_table_removal guard (table still seated).
      toast.error(saveErrorText(res));
    }
  };

  // Closing via the X / overlay — on attend la sauvegarde. Un échec garde l'éditeur ouvert
  // avec l'erreur et « Réessayer » : on ne perd jamais un plan en silence.
  const requestClose = async () => {
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    const live = liveRef.current;
    const snapshot = snapshotOf(live.tables, live.zoneAreas, live.bgOffset, live.bgScale, live.backgroundUrl, live.showTableLabels);
    if (hasScope && snapshot !== lastSavedSnapshotRef.current) {
      setSaving(true);
      const res = await persist();
      setSaving(false);
      if (!res.ok) {
        setCloseError(saveErrorText(res));
        return;
      }
    }
    setCloseError(null);
    onSave();
    onClose();
  };

  const retrySave = async () => {
    setSaving(true);
    const res = await persist();
    setSaving(false);
    if (res.ok) { setCloseError(null); toast.success(t('vipHost.floorPlanSaved')); onSave(); }
    else setCloseError(saveErrorText(res));
  };

  // Tant qu'il reste des changements non enregistrés, fermer l'onglet demande confirmation.
  useEffect(() => {
    if (!open || !hasScope) return;
    const handler = (e: BeforeUnloadEvent) => {
      const live = liveRef.current;
      const snap = snapshotOf(live.tables, live.zoneAreas, live.bgOffset, live.bgScale, live.backgroundUrl, live.showTableLabels);
      if (snap !== lastSavedSnapshotRef.current) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hasScope]);

  const selectedTableData = tables.find(t => t.id === selectedTable);
  const selectedZoneAreaData = zoneAreas.find(z => z.id === selectedZoneArea);
  const getZoneInfo = (zoneId: string) => zones.find(z => z.id === zoneId);

  const handleZoneChange = (tableId: string, zoneId: string) => {
    const zone = zones.find(z => z.id === zoneId);
    const name = nextTableName(tables.filter(t => t.id !== tableId), zoneId);
    // Une formule appartient à une zone : changer de zone détache une formule
    // qui n'y vit pas.
    const current = tables.find(t => t.id === tableId);
    const packStillValid = !!current?.packId && packs.some(p => p.id === current.packId && p.zoneId === zoneId);
    updateTable(tableId, {
      zoneId, zoneName: zone?.name, zoneColor: zone?.color, name,
      ...(packStillValid ? {} : { packId: undefined, packName: undefined }),
    });
  };

  // Fixer une formule à une table : la capacité (et les extras) suivent la
  // formule, l'hôte n'a plus à les recopier. '' = au choix du client.
  // Tables déjà liées à une formule (hors celle qu'on édite).
  const boundCount = (packId: string, exceptTableId?: string) =>
    tables.filter(t => t.packId === packId && t.id !== exceptTableId).length;
  const packIsFull = (pack: FloorPlanPackOption, exceptTableId?: string) =>
    !!pack.limitTables && (pack.tablesCount ?? 0) > 0 && boundCount(pack.id, exceptTableId) >= (pack.tablesCount ?? 0);

  const handlePackChange = (tableId: string, packId: string) => {
    if (!packId) { updateTable(tableId, { packId: undefined, packName: undefined }); return; }
    const pack = packs.find(p => p.id === packId);
    if (!pack) return;
    // Le plafond de la formule est la loi : pas de 8e table sur une formule à 7.
    if (packIsFull(pack, tableId)) {
      toast.error(t('vipHost.packFullOnPlan').replace('{pack}', pack.name).replace('{max}', String(pack.tablesCount)));
      return;
    }
    updateTable(tableId, {
      packId: pack.id, packName: pack.name,
      capacity: pack.baseCapacity,
      maxExtraPersons: pack.maxExtraPersons ?? 0,
    });
  };

  return (
    <Sheet open={open} onOpenChange={(isOpen) => !isOpen && requestClose()}>
      <SheetContent side="bottom" className="h-[90vh] rounded-t-3xl">
        <SheetHeader className="pb-4">
          <SheetTitle className="flex items-center justify-between">
            <span className="flex items-center gap-3">
              {t('vipHost.floorPlanEditor')}
              <span className="flex items-center gap-1.5 text-xs font-normal" aria-live="polite">
                {saveState === 'saving' && <><Loader2 className="h-3 w-3 animate-spin text-muted-foreground" /><span className="text-muted-foreground">{t('vipHost.autoSaving')}</span></>}
                {saveState === 'saved' && <><Check className="h-3 w-3 text-emerald-500" /><span className="text-muted-foreground">{t('vipHost.autoSaved')}</span></>}
                {saveState === 'error' && <><AlertTriangle className="h-3 w-3 text-destructive" /><span className="text-destructive">{t('vipHost.autoSaveError')}</span></>}
              </span>
            </span>
            <div className="flex gap-2 flex-wrap">
              <Select value="" onValueChange={(value) => value && addZoneArea(value)}>
                <SelectTrigger className="w-[140px] h-9">
                  <Square className="h-4 w-4 mr-1" />
                  <span className="text-sm">{t('vipHost.addZone')}</span>
                </SelectTrigger>
                <SelectContent>
                  {zones.map(zone => (
                    <SelectItem key={zone.id} value={zone.id}>
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded" style={{ backgroundColor: zone.color }} />
                        {zone.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label className="cursor-pointer">
                <input type="file" accept="image/*" className="hidden" onChange={handleBgUpload} />
                <Button variant="outline" size="sm" asChild disabled={uploadingBg}>
                  <span>
                    {uploadingBg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Image className="h-4 w-4 mr-1" />}
                    {backgroundUrl ? t('vipHost.changeBg') : t('vipHost.addBg')}
                  </span>
                </Button>
              </label>
              <Button variant="outline" size="sm" onClick={addTable}>
                <Plus className="h-4 w-4 mr-1" />
                {t('vipHost.addTable')}
              </Button>
              <Button size="sm" onClick={handleSaveAndClose} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Save className="h-4 w-4 mr-1" />{t('common.save')}</>}
              </Button>
            </div>
          </SheetTitle>
        </SheetHeader>
        {(closeError || saveState === 'error') && (
          <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" />{closeError ?? t('tblp.plan.notSaved')}</span>
            <Button size="sm" variant="outline" onClick={retrySave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t('tblp.plan.retry')}
            </Button>
            <Button size="sm" variant="ghost" onClick={discardChanges} disabled={saving}>{t('tblp.plan.discard')}</Button>
          </div>
        )}

        <div className="flex gap-4 h-[calc(100%-80px)]">
          {/* Canvas */}
          <div ref={bindCanvasWrap} className="flex-1 bg-muted/30 rounded-xl p-4 overflow-auto">
            {/* Zoom de travail — toujours visible, jamais persisté. */}
            <div className="flex items-center gap-2 mb-3 flex-wrap">
              <span className="text-xs text-muted-foreground whitespace-nowrap">{t('vipHost.canvasZoom')}</span>
              <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={t('vipHost.canvasZoomOut')} onClick={() => setViewZoom(z => clampViewZoom(z - VIEW_ZOOM_STEP))} disabled={viewZoom <= VIEW_ZOOM_MIN}>
                <ZoomOut className="h-3 w-3" />
              </Button>
              <button
                type="button"
                className="h-6 min-w-[3.5rem] rounded-md border border-border px-2 text-xs tabular-nums hover:bg-muted transition-colors"
                title={t('vipHost.canvasZoomReset')}
                onClick={() => setViewZoom(1)}
              >
                {Math.round(viewZoom * 100)}%
              </button>
              <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={t('vipHost.canvasZoomIn')} onClick={() => setViewZoom(z => clampViewZoom(z + VIEW_ZOOM_STEP))} disabled={viewZoom >= VIEW_ZOOM_MAX}>
                <ZoomIn className="h-3 w-3" />
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs" onClick={fitViewZoom}>
                <Maximize className="h-3 w-3 mr-1" />
                {t('vipHost.canvasZoomFit')}
              </Button>
              <span className="text-[11px] text-muted-foreground hidden md:inline">{t('vipHost.canvasZoomHint')}</span>
              <Button
                variant={showTableLabels ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs ml-auto"
                aria-pressed={showTableLabels}
                title={t('vipHost.tableLabelsHint')}
                onClick={() => setShowTableLabels(v => !v)}
              >
                {showTableLabels ? <Eye className="h-3 w-3 mr-1" /> : <EyeOff className="h-3 w-3 mr-1" />}
                {showTableLabels ? t('vipHost.tableLabelsOn') : t('vipHost.tableLabelsOff')}
              </Button>
            </div>

            {/* BG controls */}
            {backgroundUrl && (
              <div className="flex items-center gap-3 mb-3 flex-wrap">
                <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">{t('vipHost.bgOpacity')}</span>
                  <Slider value={[bgOpacity * 100]} onValueChange={([v]) => setBgOpacity(v / 100)} min={5} max={80} step={5} className="flex-1" />
                </div>
                <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">{t('vipHost.bgZoom')}</span>
                  <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setBgScale(s => Math.max(0.2, s - 0.1))}>
                    <ZoomOut className="h-3 w-3" />
                  </Button>
                  <Slider value={[bgScale * 100]} onValueChange={([v]) => setBgScale(v / 100)} min={20} max={300} step={5} className="flex-1" />
                  <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setBgScale(s => Math.min(3, s + 0.1))}>
                    <ZoomIn className="h-3 w-3" />
                  </Button>
                </div>
                <Button
                  variant={bgDragMode ? 'default' : 'outline'}
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setBgDragMode(!bgDragMode)}
                >
                  <Move className="h-3 w-3 mr-1" />
                  {t('vipHost.moveBg')}
                </Button>
              </div>
            )}

            {/* Recommended size hint — always visible */}
            <p className="text-xs text-muted-foreground mb-2 text-center inline-flex w-full items-center justify-center gap-1.5">
              <Ruler className="h-3.5 w-3.5 shrink-0" />
              {t('vipHost.bgRecommended')}
            </p>

            <svg
              ref={svgRef}
              viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
              width={CANVAS_WIDTH * viewZoom}
              height={CANVAS_HEIGHT * viewZoom}
              className={`bg-background rounded-lg border border-border mx-auto touch-none ${bgDragMode ? 'cursor-grab' : ''}`}
              onMouseMove={handleMove}
              onMouseUp={handleEnd}
              onMouseLeave={handleEnd}
              onTouchMove={handleMove}
              onTouchEnd={handleEnd}
              onTouchCancel={handleEnd}
              onMouseDown={(e) => {
                if (bgDragMode) { handleBgDragStart(e); return; }
                if (e.target === svgRef.current || (e.target as SVGElement).tagName === 'rect' && (e.target as SVGElement).getAttribute('fill') === 'url(#grid)') {
                  setSelectedTable(null);
                  setSelectedZoneArea(null);
                }
              }}
              onTouchStart={bgDragMode ? handleBgDragStart : undefined}
            >
              <defs>
                <pattern id="grid" width={GRID_SIZE} height={GRID_SIZE} patternUnits="userSpaceOnUse">
                  <path d={`M ${GRID_SIZE} 0 L 0 0 0 ${GRID_SIZE}`} fill="none" stroke="hsl(var(--border))" strokeWidth="0.3" strokeOpacity="0.15" />
                </pattern>
                <clipPath id="canvas-clip">
                  <rect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} />
                </clipPath>
                <filter id="table-glow">
                  <feGaussianBlur stdDeviation="2" result="blur" />
                  <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                </filter>
              </defs>
              <rect width="100%" height="100%" fill="url(#grid)" />

              {/* Empty-canvas hint */}
              {tables.length === 0 && zoneAreas.length === 0 && !backgroundUrl && (
                <text x={CANVAS_WIDTH / 2} y={CANVAS_HEIGHT / 2} textAnchor="middle" dominantBaseline="middle"
                  className="pointer-events-none select-none" fill="hsl(var(--muted-foreground))" opacity={0.55}
                  style={{ fontSize: '13px' }}>
                  {t('vipHost.emptyCanvasHint')}
                </text>
              )}

              {/* Background image with pan/zoom */}
              {backgroundUrl && (
                <g clipPath="url(#canvas-clip)">
                  <image
                    href={backgroundUrl}
                    x={backgroundRect.x}
                    y={backgroundRect.y}
                    width={backgroundRect.width}
                    height={backgroundRect.height}
                    preserveAspectRatio="xMidYMid meet"
                    opacity={bgOpacity}
                    className="pointer-events-none"
                  />
                </g>
              )}

              {/* Zone Areas — subtle outline only */}
              {zoneAreas.map((zoneArea) => {
                const zone = getZoneInfo(zoneArea.zoneId);
                if (!zone) return null;
                const isHovered = hoveredZoneArea === zoneArea.id;
                const showHandles = isHovered || resizing?.id === zoneArea.id;
                return (
                  <g key={zoneArea.id}
                    onMouseEnter={() => setHoveredZoneArea(zoneArea.id)}
                    onMouseLeave={() => setHoveredZoneArea(null)}
                  >
                    <rect x={zoneArea.x} y={zoneArea.y} width={zoneArea.width} height={zoneArea.height}
                      rx={zoneArea.borderRadius ?? 8} fill={zone.color} fillOpacity={zoneArea.fillOpacity ?? 0.05} stroke={zone.color} strokeWidth={0.75} strokeOpacity={0.4} strokeDasharray="6 4"
                      className="cursor-move touch-none"
                      onMouseDown={(e) => handleZoneStart(e, zoneArea.id)}
                      onTouchStart={(e) => handleZoneStart(e, zoneArea.id)}
                    />
                    {(zoneArea.showLabel !== false) && (
                      <text
                        x={zoneArea.x + zoneArea.width / 2 + (zoneArea.labelOffsetX ?? 0)}
                        y={zoneArea.y + zoneArea.height + 13 + (zoneArea.labelOffsetY ?? 0)}
                        textAnchor="middle" dominantBaseline="middle" fill={zone.color}
                        opacity={0.6}
                        transform={`rotate(${zoneArea.labelRotation ?? 0}, ${zoneArea.x + zoneArea.width / 2 + (zoneArea.labelOffsetX ?? 0)}, ${zoneArea.y + zoneArea.height + 13 + (zoneArea.labelOffsetY ?? 0)})`}
                        className="cursor-grab touch-none select-none" style={{ fontSize: (zoneArea.labelFontSize ?? 10) + 'px', fontWeight: 500, letterSpacing: '0.03em' }}
                        onMouseDown={(e) => {
                          e.preventDefault(); e.stopPropagation();
                          setDragging({ type: 'zone-label', id: zoneArea.id });
                          setDragOffset({ x: 0, y: 0 });
                          setSelectedZoneArea(zoneArea.id);
                          setSelectedTable(null);
                        }}
                        onTouchStart={(e) => {
                          e.preventDefault(); e.stopPropagation();
                          setDragging({ type: 'zone-label', id: zoneArea.id });
                          setDragOffset({ x: 0, y: 0 });
                          setSelectedZoneArea(zoneArea.id);
                          setSelectedTable(null);
                        }}
                      >{zone.name}</text>
                    )}
                    {showHandles && (
                      <>
                        <rect x={zoneArea.x + zoneArea.width - 10} y={zoneArea.y + zoneArea.height - 10} width={14} height={14} rx={3}
                          fill={zone.color} className="cursor-se-resize touch-none"
                          onMouseDown={(e) => handleResizeStart(e, 'zone', zoneArea.id, 'se')}
                          onTouchStart={(e) => handleResizeStart(e, 'zone', zoneArea.id, 'se')} />
                        <rect x={zoneArea.x + zoneArea.width - 3} y={zoneArea.y + zoneArea.height / 2 - 10} width={6} height={20} rx={3}
                          fill={zone.color} className="cursor-e-resize touch-none"
                          onMouseDown={(e) => handleResizeStart(e, 'zone', zoneArea.id, 'e')}
                          onTouchStart={(e) => handleResizeStart(e, 'zone', zoneArea.id, 'e')} />
                        <rect x={zoneArea.x + zoneArea.width / 2 - 10} y={zoneArea.y + zoneArea.height - 3} width={20} height={6} rx={3}
                          fill={zone.color} className="cursor-s-resize touch-none"
                          onMouseDown={(e) => handleResizeStart(e, 'zone', zoneArea.id, 's')}
                          onTouchStart={(e) => handleResizeStart(e, 'zone', zoneArea.id, 's')} />
                      </>
                    )}
                  </g>
                );
              })}

              {/* Tables — solid fill markers */}
              {tables.map((table) => {
                const isSelected = selectedTable === table.id;
                const accentColor = table.color || table.zoneColor || 'hsl(var(--primary))';
                const cx = table.x + table.width / 2;
                const cy = table.y + table.height / 2;
                const shortLabel = table.name.replace(/^table\s*/i, '').trim() || table.name;
                return (
                  <g key={table.id} filter={isSelected ? 'url(#table-glow)' : undefined}>
                    {renderTableShape({
                      shape: table.shape || 'rectangle',
                      x: table.x, y: table.y, width: table.width, height: table.height,
                      fill: accentColor,
                      fillOpacity: isSelected ? Math.min((table.fillOpacity ?? 0.55) + 0.15, 1) : (table.fillOpacity ?? 0.55),
                      stroke: isSelected ? 'rgb(var(--ink))' : accentColor,
                      strokeWidth: isSelected ? 2 : 1,
                      borderRadius: table.borderRadius ?? 6,
                      rotation: table.rotation,
                      className: 'cursor-move touch-none',
                      onMouseDown: (e) => handleTableStart(e, table.id),
                      onTouchStart: (e) => handleTableStart(e, table.id),
                    })}
                    {showTableLabels && (
                      <text x={cx} y={cy}
                        textAnchor="middle" dominantBaseline="central"
                        fill="white" opacity={isSelected ? 1 : 0.9}
                        className="pointer-events-none select-none"
                        style={{ fontSize: Math.min(table.width, table.height) * 0.4 + 'px', fontWeight: 700 }}>
                        {shortLabel}
                      </text>
                    )}
                    {isSelected && (
                      <rect x={table.x + table.width - 6} y={table.y + table.height - 6} width={8} height={8} rx={2}
                        fill={accentColor} opacity={0.8} className="cursor-se-resize touch-none"
                        onMouseDown={(e) => handleResizeStart(e, 'table', table.id, 'se')}
                        onTouchStart={(e) => handleResizeStart(e, 'table', table.id, 'se')} />
                    )}
                  </g>
                );
              })}

              {/* Alignment guides */}
              {alignGuides.map((guide, i) =>
                guide.type === 'v' ? (
                  <line key={`guide-${i}`} x1={guide.pos} y1={0} x2={guide.pos} y2={CANVAS_HEIGHT}
                    stroke="hsl(var(--primary))" strokeWidth={0.5} strokeDasharray="4 3" opacity={0.6} className="pointer-events-none" />
                ) : (
                  <line key={`guide-${i}`} x1={0} y1={guide.pos} x2={CANVAS_WIDTH} y2={guide.pos}
                    stroke="hsl(var(--primary))" strokeWidth={0.5} strokeDasharray="4 3" opacity={0.6} className="pointer-events-none" />
                )
              )}
            </svg>
          </div>

          {/* Properties Panel */}
          <div className="w-72 bg-muted/30 rounded-xl p-4 overflow-y-auto">
            <h4 className="font-medium mb-4">
              {selectedZoneArea ? t('vipHost.zoneProperties') : t('vipHost.tableProperties')}
            </h4>

            {selectedZoneAreaData ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 p-2 bg-muted/50 rounded-lg">
                  <div className="w-4 h-4 rounded" style={{ backgroundColor: getZoneInfo(selectedZoneAreaData.zoneId)?.color }} />
                  <span className="font-medium">{getZoneInfo(selectedZoneAreaData.zoneId)?.name}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">{t('vipHost.width')}</Label>
                    <Input type="number" value={selectedZoneAreaData.width}
                      onChange={(e) => updateZoneArea(selectedZoneAreaData.id, { width: parseInt(e.target.value) || 30 })}
                      min={30} max={600} step={1} />
                  </div>
                  <div>
                    <Label className="text-xs">{t('vipHost.height')}</Label>
                    <Input type="number" value={selectedZoneAreaData.height}
                      onChange={(e) => updateZoneArea(selectedZoneAreaData.id, { height: parseInt(e.target.value) || 30 })}
                      min={30} max={400} step={1} />
                  </div>
                </div>
                {/* Corner radius */}
                <div>
                  <Label className="text-xs">Coins arrondis</Label>
                  <div className="flex items-center gap-2 mt-1">
                    <Slider
                      value={[selectedZoneAreaData.borderRadius ?? 8]}
                      onValueChange={([v]) => updateZoneArea(selectedZoneAreaData.id, { borderRadius: v })}
                      min={0} max={40} step={1}
                      className="flex-1"
                    />
                    <span className="text-xs text-muted-foreground w-6 text-right">{selectedZoneAreaData.borderRadius ?? 8}</span>
                  </div>
                </div>
                {/* Fill opacity */}
                <div>
                  <Label className="text-xs">Opacité du fond</Label>
                  <div className="flex items-center gap-2 mt-1">
                    <Slider
                      value={[Math.round((selectedZoneAreaData.fillOpacity ?? 0.05) * 100)]}
                      onValueChange={([v]) => updateZoneArea(selectedZoneAreaData.id, { fillOpacity: v / 100 })}
                      min={0} max={100} step={5}
                      className="flex-1"
                    />
                    <span className="text-xs text-muted-foreground w-8 text-right">{Math.round((selectedZoneAreaData.fillOpacity ?? 0.05) * 100)}%</span>
                  </div>
                </div>

                {/* Show label toggle */}
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Afficher le nom</Label>
                  <Button
                    variant={selectedZoneAreaData.showLabel !== false ? 'default' : 'outline'}
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => updateZoneArea(selectedZoneAreaData.id, { showLabel: selectedZoneAreaData.showLabel === false ? true : false })}
                  >
                    {selectedZoneAreaData.showLabel !== false ? 'Oui' : 'Non'}
                  </Button>
                </div>

                {/* Label font size & position offsets */}
                {selectedZoneAreaData.showLabel !== false && (
                  <div className="space-y-3">
                    <div>
                      <Label className="text-xs">Taille du texte</Label>
                      <div className="flex items-center gap-2 mt-1">
                        <Slider
                          value={[selectedZoneAreaData.labelFontSize ?? 10]}
                          onValueChange={([v]) => updateZoneArea(selectedZoneAreaData.id, { labelFontSize: v })}
                          min={6} max={24} step={1}
                          className="flex-1"
                        />
                        <span className="text-xs text-muted-foreground w-6 text-right">{selectedZoneAreaData.labelFontSize ?? 10}</span>
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs">Position du texte</Label>
                      <div className="grid grid-cols-2 gap-2 mt-1">
                        <div>
                          <Label className="text-[10px] text-muted-foreground">Décalage X</Label>
                          <Input type="number" value={selectedZoneAreaData.labelOffsetX ?? 0}
                            onChange={(e) => updateZoneArea(selectedZoneAreaData.id, { labelOffsetX: parseInt(e.target.value) || 0 })}
                            step={5} />
                        </div>
                        <div>
                          <Label className="text-[10px] text-muted-foreground">Décalage Y</Label>
                          <Input type="number" value={selectedZoneAreaData.labelOffsetY ?? 0}
                            onChange={(e) => updateZoneArea(selectedZoneAreaData.id, { labelOffsetY: parseInt(e.target.value) || 0 })}
                            step={5} />
                        </div>
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs">Rotation du texte</Label>
                      <div className="flex items-center gap-2 mt-1">
                        <Slider
                          value={[selectedZoneAreaData.labelRotation ?? 0]}
                          onValueChange={([v]) => updateZoneArea(selectedZoneAreaData.id, { labelRotation: v })}
                          min={-180} max={180} step={5}
                          className="flex-1"
                        />
                        <span className="text-xs text-muted-foreground w-8 text-right">{selectedZoneAreaData.labelRotation ?? 0}°</span>
                      </div>
                    </div>
                  </div>
                )}

                <Button variant="destructive" size="sm" className="w-full" onClick={() => removeZoneArea(selectedZoneAreaData.id)}>
                  <Trash2 className="h-4 w-4 mr-1" />
                  {t('vipHost.removeZone')}
                </Button>
              </div>
            ) : selectedTableData ? (
              <div className="space-y-4">
                <div>
                  <Label className="text-xs">{t('vipHost.tableName')}</Label>
                  <Input value={selectedTableData.name}
                    onChange={(e) => updateTable(selectedTableData.id, { name: e.target.value })} placeholder="Table 1" />
                </div>
                <div>
                  <Label className="text-xs">{t('vipHost.tableCapacity')}</Label>
                  <Input type="number" value={selectedTableData.capacity}
                    onChange={(e) => updateTable(selectedTableData.id, { capacity: parseInt(e.target.value) || 1 })}
                    min={1} max={20} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">Max extra pers.</Label>
                    <Input type="number" value={selectedTableData.maxExtraPersons || 0}
                      onChange={(e) => updateTable(selectedTableData.id, { maxExtraPersons: parseInt(e.target.value) || 0 })}
                      min={0} max={20} />
                  </div>
                  <div>
                    <Label className="text-xs">Prix/extra (€)</Label>
                    <Input type="number" step="0.01" value={selectedTableData.extraPersonPrice || 0}
                      onChange={(e) => updateTable(selectedTableData.id, { extraPersonPrice: parseFloat(e.target.value) || 0 })}
                      min={0} />
                  </div>
                </div>

                {/* Shape selector */}
                <div>
                  <Label className="text-xs">{t('vipHost.tableShape')}</Label>
                  <div className="flex gap-1 mt-1">
                    {SHAPES.map(shape => (
                      <Button
                        key={shape}
                        variant={(selectedTableData.shape || 'rectangle') === shape ? 'default' : 'outline'}
                        size="icon"
                        className="h-9 w-9"
                        onClick={() => updateTable(selectedTableData.id, { shape })}
                        title={t(`vipHost.shape_${shape}`)}
                      >
                        <ShapeIcon shape={shape} size={18} color={(selectedTableData.shape || 'rectangle') === shape ? 'white' : undefined} />
                      </Button>
                    ))}
                  </div>
                </div>

                <div>
                  <Label className="text-xs">{t('vipHost.tableRotation')}</Label>
                  <div className="mt-1 flex items-center gap-2">
                    <Button variant="outline" size="sm" className="h-9"
                      onClick={() => updateTable(selectedTableData.id, { rotation: rotateBy(selectedTableData.rotation) })}>
                      <RotateCw className="mr-1.5 h-4 w-4" />
                      {t('vipHost.rotateTable')}
                    </Button>
                    <span className="text-xs text-muted-foreground tabular-nums">{normalizeRotation(selectedTableData.rotation)}°</span>
                  </div>
                </div>

                {/* Corner radius (only for rectangles) */}
                {(!selectedTableData.shape || selectedTableData.shape === 'rectangle') && (
                  <div>
                    <Label className="text-xs">Coins arrondis</Label>
                    <div className="flex items-center gap-2 mt-1">
                      <Slider
                        value={[selectedTableData.borderRadius ?? 6]}
                        onValueChange={([v]) => updateTable(selectedTableData.id, { borderRadius: v })}
                        min={0} max={30} step={1}
                        className="flex-1"
                      />
                      <span className="text-xs text-muted-foreground w-6 text-right">{selectedTableData.borderRadius ?? 6}</span>
                    </div>
                  </div>
                )}

                {/* Fill opacity */}
                <div>
                  <Label className="text-xs">Opacité du fond</Label>
                  <div className="flex items-center gap-2 mt-1">
                    <Slider
                      value={[Math.round((selectedTableData.fillOpacity ?? 0.55) * 100)]}
                      onValueChange={([v]) => updateTable(selectedTableData.id, { fillOpacity: v / 100 })}
                      min={10} max={100} step={5}
                      className="flex-1"
                    />
                    <span className="text-xs text-muted-foreground w-8 text-right">{Math.round((selectedTableData.fillOpacity ?? 0.55) * 100)}%</span>
                  </div>
                </div>

                <div>
                  <Label className="text-xs">{t('vipHost.tableColor')}</Label>
                  <div className="flex items-center gap-2 mt-1">
                    <input
                      type="color"
                      value={selectedTableData.color || selectedTableData.zoneColor || '#6366f1'}
                      onChange={(e) => updateTable(selectedTableData.id, { color: e.target.value })}
                      className="w-8 h-8 rounded border border-border cursor-pointer"
                    />
                    <span className="text-xs text-muted-foreground flex-1">
                      {selectedTableData.color ? t('vipHost.customColor') : t('vipHost.zoneColorDefault')}
                    </span>
                    {selectedTableData.color && (
                      <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => updateTable(selectedTableData.id, { color: undefined })}>
                        {t('common.reset')}
                      </Button>
                    )}
                  </div>
                </div>

                <div>
                  <Label className="text-xs">{t('vipHost.zone')}</Label>
                  <Select value={selectedTableData.zoneId || ''} onValueChange={(value) => handleZoneChange(selectedTableData.id, value)}>
                    <SelectTrigger><SelectValue placeholder={t('vipHost.selectZone')} /></SelectTrigger>
                    <SelectContent>
                      {zones.map(zone => (
                        <SelectItem key={zone.id} value={zone.id}>
                          <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: zone.color }} />
                            {zone.name}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Formule fixée — visible dès que la zone de la table a des packs. */}
                {(() => {
                  const zonePacks = packs.filter(p => p.zoneId === selectedTableData.zoneId);
                  if (!selectedTableData.zoneId || zonePacks.length === 0) return null;
                  const CLIENT_CHOICE = '__client__';
                  return (
                    <div>
                      <Label className="text-xs">{t('vipHost.packForTable')}</Label>
                      <Select
                        value={selectedTableData.packId || CLIENT_CHOICE}
                        onValueChange={(value) => handlePackChange(selectedTableData.id, value === CLIENT_CHOICE ? '' : value)}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={CLIENT_CHOICE}>{t('vipHost.packFree')}</SelectItem>
                          {zonePacks.map(pack => {
                            const full = packIsFull(pack, selectedTableData.id);
                            const bound = boundCount(pack.id, selectedTableData.id) + (selectedTableData.packId === pack.id ? 1 : 0);
                            return (
                              <SelectItem key={pack.id} value={pack.id} disabled={full}>
                                {pack.name} · {pack.baseCapacity} pers. · {formatMoneyAuto(pack.basePrice)}
                                {pack.limitTables && (pack.tablesCount ?? 0) > 0 ? ` · ${bound}/${pack.tablesCount}` : ''}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{t('vipHost.packHint')}</p>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">{t('vipHost.width')}</Label>
                    <SizeInput key={`${selectedTableData.id}-width`} value={selectedTableData.width} min={TABLE_MIN_SIZE} max={TABLE_MAX_SIZE}
                      onCommit={(v) => updateTable(selectedTableData.id, { width: v })} />
                  </div>
                  <div>
                    <Label className="text-xs">{t('vipHost.height')}</Label>
                    <SizeInput key={`${selectedTableData.id}-height`} value={selectedTableData.height} min={TABLE_MIN_SIZE} max={TABLE_MAX_SIZE}
                      onCommit={(v) => updateTable(selectedTableData.id, { height: v })} />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="sm" onClick={() => duplicateTable(selectedTableData.id)}>
                    <Copy className="h-4 w-4 mr-1" />
                    {t('vipHost.duplicateTable')}
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => removeTable(selectedTableData.id)}>
                    <Trash2 className="h-4 w-4 mr-1" />
                    {t('vipHost.removeTable')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="text-center text-muted-foreground py-8">
                <GripVertical className="h-8 w-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">{t('vipHost.selectTableToEdit')}</p>
              </div>
            )}

            {/* Tables List */}
            <div className="mt-6 pt-4 border-t border-border">
              <h5 className="text-xs font-medium text-muted-foreground mb-2">
                {t('vipHost.allTables')} ({tables.length})
              </h5>
              <ScrollArea className="h-40">
                <div className="space-y-1">
                  {tables.map(table => (
                    <div key={table.id}
                      className={`flex items-center justify-between py-2 px-3 rounded-lg cursor-pointer transition-colors ${selectedTable === table.id ? 'bg-primary/10' : 'hover:bg-muted/50'}`}
                      onClick={() => { setSelectedTable(table.id); setSelectedZoneArea(null); }}>
                      <div className="flex items-center gap-2">
                        {table.zoneColor && <div className="w-2 h-2 rounded-full" style={{ backgroundColor: table.color || table.zoneColor }} />}
                        <ShapeIcon shape={table.shape || 'rectangle'} size={14} />
                        <span className="text-sm">{table.name}</span>
                        {table.zoneName && (
                          <span className="text-[10px] text-muted-foreground">({table.zoneName})</span>
                        )}
                        {table.packName && (
                          <span className="rounded border border-border px-1 text-[9px] uppercase tracking-wide text-muted-foreground">{table.packName}</span>
                        )}
                      </div>
                      <Badge variant="secondary" className="text-xs">{table.capacity}</Badge>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>

            {/* Raccourcis — la légende dit ce que fait chaque touche, au lieu
                d'une astuce d'une ligne. */}
            <div className="mt-4 rounded-lg border border-border/70 bg-muted/30 p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <Keyboard className="h-3.5 w-3.5" />
                {t('vipHost.shortcuts.title')}
              </div>
              <dl className="space-y-1.5">
                {([
                  ['⌘/Ctrl + D', t('vipHost.shortcuts.duplicate')],
                  ['⌘/Ctrl + C / V', t('vipHost.shortcuts.copyPaste')],
                  ['⌫ / ' + t('vipHost.shortcuts.deleteKey'), t('vipHost.shortcuts.remove')],
                  ['R / ⇧ + R', t('vipHost.shortcuts.rotate')],
                  ['← ↑ → ↓', t('vipHost.shortcuts.nudge')],
                  ['⇧ + ← ↑ → ↓', t('vipHost.shortcuts.nudgeFast')],
                  ['⇧ + ' + t('vipHost.shortcuts.resizeVerb'), t('vipHost.shortcuts.ratio')],
                  ['⌘/Ctrl + ' + t('vipHost.shortcuts.wheel'), t('vipHost.shortcuts.zoom')],
                  [t('vipHost.shortcuts.escKey'), t('vipHost.shortcuts.deselect')],
                ] as [string, string][]).map(([keys, what]) => (
                  <div key={keys} className="flex items-start gap-2">
                    <dt className="shrink-0">
                      <kbd className="inline-flex h-5 items-center rounded border border-border bg-background px-1.5 font-mono text-[10px] text-foreground/80 whitespace-nowrap">{keys}</kbd>
                    </dt>
                    <dd className="text-[11px] leading-5 text-muted-foreground">{what}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
