/**
 * Document de l'éditeur du plan de salle et ses opérations (pures, testées). Un document = le plan v2 + l'adresse de la
 * photo de fond (stockée à part en base, `venue_floor_plans.background_image_url`). Toute opération rend un NOUVEAU
 * document : l'historique (annuler / rétablir) garde les anciens tels quels.
 */
import { tableNumber, toPlanV2 } from '../lib/plan';
import type { PlanElement, PlanElementKind, PlanLabel, PlanTable, PlanV2, PlanWall } from '../lib/types';
import { DEFAULT_TABLE_SIZE, normAngle, rectCorners, round2, unionBoxes, boundsOfPoints, type Box, type Vec } from './geometry';
import { numberKey } from './numbers';

export interface EditorDoc {
  plan: PlanV2;
  backgroundUrl: string | null;
}

export type ItemKind = 'table' | 'wall' | 'element' | 'label';
export interface ItemRef { kind: ItemKind; id: string }
export type Selection = ItemRef[];

/** Une catégorie telle que l'éditeur en a besoin (vip_categories, ou zones lues en base). */
export interface EditorCategory {
  zone_id: string;
  name: string;
  color: string;
  capacity: number | null;
  price: number | null;
}

export const ELEMENT_KINDS: PlanElementKind[] = ['bar', 'dj', 'stage', 'entrance', 'wc', 'stairs', 'cloakroom', 'custom'];

/** Taille par défaut d'un élément posé (unités du plan). */
export const ELEMENT_DEFAULT_SIZE: Record<PlanElementKind, { width: number; height: number }> = {
  bar: { width: 90, height: 22 },
  dj: { width: 48, height: 26 },
  stage: { width: 110, height: 40 },
  entrance: { width: 44, height: 16 },
  wc: { width: 32, height: 24 },
  stairs: { width: 40, height: 30 },
  cloakroom: { width: 56, height: 22 },
  custom: { width: 60, height: 24 },
};

export function newId(): string {
  return crypto.randomUUID();
}

export function docFromLayout(layout: unknown, backgroundUrl: string | null): EditorDoc {
  return { plan: toPlanV2(layout), backgroundUrl: backgroundUrl || null };
}

export function emptyDoc(): EditorDoc {
  return { plan: toPlanV2(null), backgroundUrl: null };
}

// ── Lecture ───────────────────────────────────────────────────────────────────────────────────────

export function findItem(plan: PlanV2, ref: ItemRef): PlanTable | PlanWall | PlanElement | PlanLabel | undefined {
  switch (ref.kind) {
    case 'table': return plan.tables.find((t) => t.id === ref.id);
    case 'wall': return plan.walls.find((w) => w.id === ref.id);
    case 'element': return plan.elements.find((e) => e.id === ref.id);
    case 'label': return plan.labels.find((l) => l.id === ref.id);
  }
}

export function sameRef(a: ItemRef, b: ItemRef): boolean {
  return a.kind === b.kind && a.id === b.id;
}

export function inSelection(sel: Selection, ref: ItemRef): boolean {
  return sel.some((s) => sameRef(s, ref));
}

/** Retire de la sélection ce qui n'existe plus dans le plan (après annuler, enregistrer, appliquer…). */
export function pruneSelection(plan: PlanV2, sel: Selection): Selection {
  return sel.filter((r) => !!findItem(plan, r));
}

/** Taille approximative d'une étiquette (pour la boîte de sélection). */
export function labelBox(l: PlanLabel): Box {
  const size = l.size ?? 11;
  const w = Math.max(size, l.text.length * size * 0.72 + l.text.length * size * 0.3);
  return { x: l.x - w / 2, y: l.y - size * 0.7, width: w, height: size * 1.4 };
}

/** Boîte englobante d'un objet, rotation comprise. */
export function itemBox(plan: PlanV2, ref: ItemRef): Box | null {
  const it = findItem(plan, ref);
  if (!it) return null;
  if (ref.kind === 'wall') return boundsOfPoints((it as PlanWall).points.map(([x, y]) => ({ x, y })));
  if (ref.kind === 'label') {
    const l = it as PlanLabel;
    return boundsOfPoints(rectCorners(labelBox(l), l.rotation ?? 0));
  }
  const r = it as PlanTable | PlanElement;
  return boundsOfPoints(rectCorners({ x: r.x, y: r.y, width: r.width, height: r.height }, r.rotation ?? 0));
}

export function selectionBox(plan: PlanV2, sel: Selection): Box | null {
  return unionBoxes(sel.map((r) => itemBox(plan, r)).filter((b): b is Box => !!b));
}

export function allRefs(plan: PlanV2): Selection {
  return [
    ...plan.tables.map((t) => ({ kind: 'table' as const, id: t.id })),
    ...plan.walls.map((w) => ({ kind: 'wall' as const, id: w.id })),
    ...plan.elements.map((e) => ({ kind: 'element' as const, id: e.id })),
    ...plan.labels.map((l) => ({ kind: 'label' as const, id: l.id })),
  ];
}

// ── Écriture ──────────────────────────────────────────────────────────────────────────────────────

function withPlan(doc: EditorDoc, plan: Partial<PlanV2>): EditorDoc {
  return { ...doc, plan: { ...doc.plan, ...plan } };
}

/** Nom lisible d'une table pour les anciens lecteurs (« Table 12 », « Mesa 12 »). */
export function tableName(number: string, word = 'Table'): string {
  return `${word} ${number}`.trim();
}

export interface NewTableSpec {
  center: Vec;
  number: string;
  shape: 'round' | 'square';
  rotation?: number;
  size?: number;
}

/** Ajoute des tables dans une catégorie. Rend le document et les références créées. */
export function addTables(doc: EditorDoc, specs: NewTableSpec[], category: EditorCategory | null, word = 'Table'): { doc: EditorDoc; refs: Selection } {
  const created: PlanTable[] = specs.map((s) => {
    const size = s.size ?? DEFAULT_TABLE_SIZE;
    return {
      id: newId(),
      name: tableName(s.number, word),
      number: s.number,
      x: round2(s.center.x - size / 2),
      y: round2(s.center.y - size / 2),
      width: size,
      height: size,
      capacity: category?.capacity ?? 4,
      maxExtraPersons: 0,
      extraPersonPrice: 0,
      zoneId: category?.zone_id,
      zoneName: category?.name,
      zoneColor: category?.color,
      packId: null,
      packName: null,
      shape: s.shape,
      color: null,
      borderRadius: s.shape === 'square' ? 4 : 0,
      fillOpacity: 1,
      rotation: s.shape === 'square' && s.rotation ? normAngle(s.rotation) : 0,
    };
  });
  return {
    doc: withPlan(doc, { tables: [...doc.plan.tables, ...created] }),
    refs: created.map((t) => ({ kind: 'table' as const, id: t.id })),
  };
}

/** Change une ou plusieurs tables. */
export function updateTables(doc: EditorDoc, ids: Iterable<string>, patch: (t: PlanTable) => Partial<PlanTable>): EditorDoc {
  const set = new Set(ids);
  return withPlan(doc, { tables: doc.plan.tables.map((t) => (set.has(t.id) ? { ...t, ...patch(t) } : t)) });
}

/**
 * Renumérote une table. Le nom suit s'il était dérivé du numéro (« Table 3 » → « Table 12 ») ; un nom choisi à la main
 * reste. Rend null si le numéro est vide.
 */
export function renumberPatch(t: PlanTable, next: string, word = 'Table'): Partial<PlanTable> {
  const value = next.trim();
  const old = tableNumber(t);
  const name = (t.name ?? '').trim();
  const derived = !name || name === old || (/^(table|mesa)\s+/i.test(name) && tableNumber({ name }) === old);
  return { number: value, ...(derived ? { name: tableName(value, word) } : {}) };
}

/**
 * Change la catégorie d'une table : zone, couleur, places de la catégorie. La formule liée (`packId`) ne reste que si
 * elle appartient à la nouvelle zone (règle de l'éditeur v1) — sinon le client choisit parmi les formules de la zone.
 */
export function recategorizePatch(t: PlanTable, c: EditorCategory, packZoneOf?: (packId: string) => string | undefined): Partial<PlanTable> {
  const keepPack = !!t.packId && !!packZoneOf && packZoneOf(t.packId) === c.zone_id;
  return {
    zoneId: c.zone_id,
    zoneName: c.name,
    zoneColor: c.color,
    ...(c.capacity ? { capacity: c.capacity } : {}),
    ...(keepPack ? {} : { packId: null, packName: null }),
  };
}

export function setShapePatch(t: PlanTable, shape: 'round' | 'square'): Partial<PlanTable> {
  const size = Math.max(t.width, t.height);
  const cx = t.x + t.width / 2;
  const cy = t.y + t.height / 2;
  // Une table ronde est un cercle : on la rend carrée dans sa boîte (les tables v1 sont souvent des rectangles 28 × 15).
  if (shape === 'round') return { shape, width: size, height: size, x: round2(cx - size / 2), y: round2(cy - size / 2), borderRadius: 0 };
  return { shape, borderRadius: 4 };
}

/** Déplace la sélection. */
export function moveItems(doc: EditorDoc, sel: Selection, dx: number, dy: number): EditorDoc {
  if (!dx && !dy) return doc;
  const ids = (k: ItemKind) => new Set(sel.filter((r) => r.kind === k).map((r) => r.id));
  const t = ids('table'); const w = ids('wall'); const e = ids('element'); const l = ids('label');
  return withPlan(doc, {
    tables: doc.plan.tables.map((x) => (t.has(x.id) ? { ...x, x: round2(x.x + dx), y: round2(x.y + dy) } : x)),
    walls: doc.plan.walls.map((x) => (w.has(x.id) ? { ...x, points: x.points.map(([px, py]) => [round2(px + dx), round2(py + dy)] as [number, number]) } : x)),
    elements: doc.plan.elements.map((x) => (e.has(x.id) ? { ...x, x: round2(x.x + dx), y: round2(x.y + dy) } : x)),
    labels: doc.plan.labels.map((x) => (l.has(x.id) ? { ...x, x: round2(x.x + dx), y: round2(x.y + dy) } : x)),
  });
}

/** Déplace chaque objet de son propre décalage (alignement, espacement régulier). */
export function moveEach(doc: EditorDoc, sel: Selection, deltas: Vec[]): EditorDoc {
  let out = doc;
  sel.forEach((r, i) => { const d = deltas[i]; if (d) out = moveItems(out, [r], d.x, d.y); });
  return out;
}

/** Supprime la sélection (les tables tenues par une réservation sont filtrées AVANT, par l'écran). */
export function deleteItems(doc: EditorDoc, sel: Selection): EditorDoc {
  const ids = (k: ItemKind) => new Set(sel.filter((r) => r.kind === k).map((r) => r.id));
  const t = ids('table'); const w = ids('wall'); const e = ids('element'); const l = ids('label');
  return withPlan(doc, {
    tables: doc.plan.tables.filter((x) => !t.has(x.id)),
    walls: doc.plan.walls.filter((x) => !w.has(x.id)),
    elements: doc.plan.elements.filter((x) => !e.has(x.id)),
    labels: doc.plan.labels.filter((x) => !l.has(x.id)),
  });
}

/**
 * Duplique la sélection, décalée. Les tables copiées prennent de nouveaux numéros (fournis dans l'ordre des tables de
 * la sélection) et un nouvel identifiant : jamais deux tables avec le même id ou le même numéro.
 */
export function duplicateItems(doc: EditorDoc, sel: Selection, offset: Vec, newNumbers: string[], word = 'Table'): { doc: EditorDoc; refs: Selection } {
  const refs: Selection = [];
  const plan = doc.plan;
  const tables = [...plan.tables]; const walls = [...plan.walls]; const elements = [...plan.elements]; const labels = [...plan.labels];
  let k = 0;
  for (const r of sel) {
    const it = findItem(plan, r);
    if (!it) continue;
    const id = r.kind === 'table' ? newId() : `${r.kind}-${newId()}`;
    if (r.kind === 'table') {
      const t = it as PlanTable;
      const num = newNumbers[k++] ?? `${tableNumber(t)}-2`;
      tables.push({ ...t, id, number: num, name: tableName(num, word), x: round2(t.x + offset.x), y: round2(t.y + offset.y), blocked: undefined, blockedReason: undefined });
    } else if (r.kind === 'wall') {
      const w = it as PlanWall;
      walls.push({ ...w, id, points: w.points.map(([x, y]) => [round2(x + offset.x), round2(y + offset.y)] as [number, number]) });
    } else if (r.kind === 'element') {
      const e = it as PlanElement;
      elements.push({ ...e, id, x: round2(e.x + offset.x), y: round2(e.y + offset.y) });
    } else {
      const l = it as PlanLabel;
      labels.push({ ...l, id, x: round2(l.x + offset.x), y: round2(l.y + offset.y) });
    }
    refs.push({ kind: r.kind, id });
  }
  return { doc: withPlan(doc, { tables, walls, elements, labels }), refs };
}

export function addWall(doc: EditorDoc, points: Vec[], thickness = 3): { doc: EditorDoc; ref: ItemRef } {
  const id = `wall-${newId()}`;
  const wall: PlanWall = { id, points: points.map((p) => [round2(p.x), round2(p.y)] as [number, number]), thickness };
  return { doc: withPlan(doc, { walls: [...doc.plan.walls, wall] }), ref: { kind: 'wall', id } };
}

export function updateWall(doc: EditorDoc, id: string, patch: (w: PlanWall) => Partial<PlanWall>): EditorDoc {
  return withPlan(doc, { walls: doc.plan.walls.map((w) => (w.id === id ? { ...w, ...patch(w) } : w)) });
}

/** Retire un point d'un mur ; un mur qui n'aurait plus qu'un point disparaît. */
export function removeWallPoint(doc: EditorDoc, id: string, index: number): EditorDoc {
  const w = doc.plan.walls.find((x) => x.id === id);
  if (!w) return doc;
  if (w.points.length <= 2) return deleteItems(doc, [{ kind: 'wall', id }]);
  return updateWall(doc, id, (x) => ({ points: x.points.filter((_, i) => i !== index) }));
}

/** Insère un point au milieu d'un segment (pour plier un mur). */
export function insertWallPoint(doc: EditorDoc, id: string, afterIndex: number, p: Vec): EditorDoc {
  return updateWall(doc, id, (w) => {
    const pts = [...w.points];
    pts.splice(afterIndex + 1, 0, [round2(p.x), round2(p.y)]);
    return { points: pts };
  });
}

export function addElement(doc: EditorDoc, kind: PlanElementKind, center: Vec, label: string): { doc: EditorDoc; ref: ItemRef } {
  const id = `el-${newId()}`;
  const s = ELEMENT_DEFAULT_SIZE[kind];
  const el: PlanElement = { id, kind, label, x: round2(center.x - s.width / 2), y: round2(center.y - s.height / 2), width: s.width, height: s.height, rotation: 0 };
  return { doc: withPlan(doc, { elements: [...doc.plan.elements, el] }), ref: { kind: 'element', id } };
}

export function updateElement(doc: EditorDoc, id: string, patch: (e: PlanElement) => Partial<PlanElement>): EditorDoc {
  return withPlan(doc, { elements: doc.plan.elements.map((e) => (e.id === id ? { ...e, ...patch(e) } : e)) });
}

export function addLabel(doc: EditorDoc, text: string, at: Vec, size = 11): { doc: EditorDoc; ref: ItemRef } {
  const id = `label-${newId()}`;
  return { doc: withPlan(doc, { labels: [...doc.plan.labels, { id, text, x: round2(at.x), y: round2(at.y), rotation: 0, size }] }), ref: { kind: 'label', id } };
}

export function updateLabel(doc: EditorDoc, id: string, patch: (l: PlanLabel) => Partial<PlanLabel>): EditorDoc {
  return withPlan(doc, { labels: doc.plan.labels.map((l) => (l.id === id ? { ...l, ...patch(l) } : l)) });
}

/** Tourne un objet (table carrée, élément, étiquette) — degrés libres. */
export function rotateItem(doc: EditorDoc, ref: ItemRef, rotation: number): EditorDoc {
  const r = normAngle(rotation);
  if (ref.kind === 'table') return updateTables(doc, [ref.id], () => ({ rotation: r }));
  if (ref.kind === 'element') return updateElement(doc, ref.id, () => ({ rotation: r }));
  if (ref.kind === 'label') return updateLabel(doc, ref.id, () => ({ rotation: r }));
  return doc;
}

/** Numéros de toutes les tables du plan (clés de comparaison). */
export function takenNumbers(plan: PlanV2, exceptIds: Iterable<string> = []): string[] {
  const ex = new Set(exceptIds);
  return plan.tables.filter((t) => !ex.has(t.id)).map((t) => tableNumber(t));
}

export function isNumberTaken(plan: PlanV2, value: string, exceptId?: string): boolean {
  const k = numberKey(value);
  return !!k && plan.tables.some((t) => t.id !== exceptId && numberKey(tableNumber(t)) === k);
}

export function setBackground(doc: EditorDoc, patch: { url?: string | null; opacity?: number; visible?: boolean; scale?: number; offset?: Vec }): EditorDoc {
  const plan = { ...doc.plan };
  if (patch.opacity !== undefined || patch.visible !== undefined) {
    plan.background = {
      ...(plan.background ?? {}),
      ...(patch.opacity !== undefined ? { opacity: Math.max(0.05, Math.min(1, patch.opacity)) } : {}),
      ...(patch.visible !== undefined ? { visible: patch.visible } : {}),
    };
  }
  if (patch.scale !== undefined) plan.bgScale = Math.max(0.1, Math.min(8, round2(patch.scale)));
  if (patch.offset !== undefined) plan.bgOffset = { x: round2(patch.offset.x), y: round2(patch.offset.y) };
  return { plan, backgroundUrl: patch.url !== undefined ? patch.url : doc.backgroundUrl };
}

/** Comparaison stable de deux documents (état « modifié » de la page). */
export function docSignature(doc: EditorDoc): string {
  return JSON.stringify({ p: doc.plan, b: doc.backgroundUrl });
}
