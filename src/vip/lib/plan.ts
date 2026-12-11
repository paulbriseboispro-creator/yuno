/**
 * Plan 2D v2 : lecture tolérante d'un `venue_floor_plans.layout` v1 ou v2, sans rien perdre. Le JSON enregistré garde
 * TOUS les champs v1 (le checkout, le choix de table du client et l'éditeur actuel ne lisent que `tables[]`) ; v2 ajoute
 * murs, éléments, étiquettes, numéro, rotation libre, blocage. Règle de forme vérifiée aussi en base (vip_plan_check).
 */
import type { PlanElement, PlanElementKind, PlanLabel, PlanTable, PlanTableShape, PlanV2, PlanWall, PlanZoneArea } from './types';

export const PLAN_DEFAULT_CANVAS = { width: 600, height: 400 } as const;
export const PLAN_LIMITS = { tables: 300, walls: 200, elements: 100, labels: 100 } as const;

const ELEMENT_KINDS: PlanElementKind[] = ['bar', 'dj', 'stage', 'entrance', 'wc', 'stairs', 'cloakroom', 'custom'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Forme « ronde » ou « carrée » pour le dessin (les formes v1 diamant / étoile restent dessinées telles quelles). */
export function isRoundShape(shape: PlanTableShape | undefined): boolean {
  return shape === 'round' || shape === 'circle';
}

/** Numéro affiché d'une table : `number`, sinon le nom sans « Table ». */
export function tableNumber(t: Pick<PlanTable, 'number' | 'name'>): string {
  if (t.number && t.number.trim()) return t.number.trim();
  const n = (t.name || '').trim();
  const m = n.match(/^(?:table|mesa)\s+(.+)$/i);
  return m ? m[1] : n;
}

function readTable(raw: unknown): PlanTable | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !UUID.test(raw.id)) return null;
  // On garde le reste de la ligne tel quel : un champ v1 inconnu ici n'est jamais effacé.
  const t: PlanTable = {
    ...(raw as unknown as PlanTable),
    id: raw.id,
    name: str(raw.name) ?? '',
    x: num(raw.x),
    y: num(raw.y),
    width: Math.max(1, num(raw.width, 40)),
    height: Math.max(1, num(raw.height, 40)),
  };
  if (raw.rotation !== undefined) t.rotation = num(raw.rotation);
  if (raw.blocked !== undefined) t.blocked = raw.blocked === true;
  return t;
}

function readWall(raw: unknown, i: number): PlanWall | null {
  if (!isObj(raw)) return null;
  const points = arr(raw.points)
    .map((p) => (Array.isArray(p) && p.length >= 2 ? ([num(p[0]), num(p[1])] as [number, number]) : null))
    .filter((p): p is [number, number] => !!p);
  if (points.length < 2) return null;
  return { id: str(raw.id) ?? `wall-${i}`, points, ...(raw.thickness !== undefined ? { thickness: num(raw.thickness, 3) } : {}) };
}

function readElement(raw: unknown, i: number): PlanElement | null {
  if (!isObj(raw)) return null;
  const kind = ELEMENT_KINDS.includes(raw.kind as PlanElementKind) ? (raw.kind as PlanElementKind) : 'custom';
  return {
    id: str(raw.id) ?? `el-${i}`,
    kind,
    label: str(raw.label),
    x: num(raw.x), y: num(raw.y),
    width: Math.max(1, num(raw.width, 40)), height: Math.max(1, num(raw.height, 20)),
    rotation: num(raw.rotation),
  };
}

function readLabel(raw: unknown, i: number): PlanLabel | null {
  if (!isObj(raw) || typeof raw.text !== 'string' || !raw.text.trim()) return null;
  return { id: str(raw.id) ?? `label-${i}`, text: raw.text, x: num(raw.x), y: num(raw.y), rotation: num(raw.rotation), size: raw.size !== undefined ? num(raw.size, 12) : undefined };
}

/**
 * Convertit n'importe quel layout (v1, v2, vide, abîmé) en plan v2. Pur, sans effet : rien n'est écrit tant que le pro
 * n'enregistre pas (vip_save_floor_plan). Les champs inconnus d'une table sont conservés.
 */
export function toPlanV2(layout: unknown): PlanV2 {
  const l = isObj(layout) ? layout : {};
  const canvasRaw = isObj(l.canvas) ? l.canvas : {};
  const plan: PlanV2 = {
    version: 2,
    canvas: {
      width: Math.max(100, num(canvasRaw.width, PLAN_DEFAULT_CANVAS.width)),
      height: Math.max(100, num(canvasRaw.height, PLAN_DEFAULT_CANVAS.height)),
    },
    walls: arr(l.walls).map(readWall).filter((w): w is PlanWall => !!w).slice(0, PLAN_LIMITS.walls),
    elements: arr(l.elements).map(readElement).filter((e): e is PlanElement => !!e).slice(0, PLAN_LIMITS.elements),
    labels: arr(l.labels).map(readLabel).filter((e): e is PlanLabel => !!e).slice(0, PLAN_LIMITS.labels),
    tables: [],
    zoneAreas: arr(l.zoneAreas).filter(isObj) as unknown as PlanZoneArea[],
  };
  const seen = new Set<string>();
  for (const raw of arr(l.tables)) {
    const t = readTable(raw);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    plan.tables.push(t);
    if (plan.tables.length >= PLAN_LIMITS.tables) break;
  }
  if (isObj(l.background)) plan.background = { opacity: l.background.opacity !== undefined ? num(l.background.opacity, 1) : undefined, visible: l.background.visible !== false };
  if (isObj(l.bgOffset)) plan.bgOffset = { x: num(l.bgOffset.x), y: num(l.bgOffset.y) };
  if (l.bgScale !== undefined) plan.bgScale = num(l.bgScale, 1);
  if (l.showTableLabels !== undefined) plan.showTableLabels = l.showTableLabels === true;
  return plan;
}

/** Ce qu'on enregistre : le plan v2 tel quel (les champs v1 des tables y sont toujours). */
export function planToLayout(plan: PlanV2): Record<string, unknown> {
  return { ...plan, version: 2 };
}

/** Boîte qui contient tout ce qui est dessiné (tables, murs, éléments, étiquettes), avec une marge. */
export function planBounds(plan: PlanV2, margin = 16): { x: number; y: number; width: number; height: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const t of plan.tables) { xs.push(t.x, t.x + t.width); ys.push(t.y, t.y + t.height); }
  for (const w of plan.walls) for (const [x, y] of w.points) { xs.push(x); ys.push(y); }
  for (const e of plan.elements) { xs.push(e.x, e.x + e.width); ys.push(e.y, e.y + e.height); }
  for (const l of plan.labels) { xs.push(l.x); ys.push(l.y); }
  if (xs.length === 0) return { x: 0, y: 0, width: plan.canvas.width, height: plan.canvas.height };
  const minX = Math.min(...xs) - margin;
  const minY = Math.min(...ys) - margin;
  return { x: minX, y: minY, width: Math.max(...xs) + margin - minX, height: Math.max(...ys) + margin - minY };
}

/** Centre d'une table (pour les noms, pastilles, flèches). */
export function tableCenter(t: Pick<PlanTable, 'x' | 'y' | 'width' | 'height'>): { x: number; y: number } {
  return { x: t.x + t.width / 2, y: t.y + t.height / 2 };
}

/**
 * Taille du texte d'un élément (« VESTIAIRE », « ESCALIER ») qui tient dans sa boîte : au plus 42 % de la hauteur et
 * 14, et assez petite pour que le mot entier tienne dans 88 % de la largeur (capitales grasses ≈ 0,62 em + 0,12 em
 * d'espacement). Jamais sous 4. Pur, testé.
 */
export function elementLabelSize(label: string, width: number, height: number): number {
  const n = Math.max(1, [...label].length);
  const byHeight = Math.min(height * 0.42, 14);
  const byWidth = (width * 0.88) / (n * 0.74);
  return Math.max(4, Math.min(byHeight, byWidth));
}

/** Ce que le client peut faire d'une table. Pur, testé. */
export function clientTableAction(
  table: Pick<PlanTable, 'id' | 'zoneId' | 'packId' | 'capacity' | 'maxExtraPersons' | 'blocked'>,
  ctx: { unavailable: ReadonlySet<string>; primaryZoneId?: string; packId?: string; packNames?: Record<string, string>; guestCount?: number },
): 'none' | 'select' | 'upsell' | 'too_small' {
  if (table.blocked || ctx.unavailable.has(table.id)) return 'none';
  if (ctx.guestCount && ctx.guestCount > (table.capacity || 99) + (table.maxExtraPersons || 0)) return 'too_small';
  if (ctx.packId && table.packId && table.packId !== ctx.packId && ctx.packNames?.[table.packId]) return 'upsell';
  if (ctx.primaryZoneId && table.zoneId && table.zoneId !== ctx.primaryZoneId) return 'upsell';
  return 'select';
}
