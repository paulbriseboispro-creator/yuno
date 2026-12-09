/**
 * Géométrie de l'éditeur du plan de salle (pure, testée) : grille et aimantation, rotation, boîtes, pose de tables en
 * série le long d'un geste, alignement et espacement réguliers, angles des murs, zoom. Toutes les valeurs sont dans le
 * repère du plan (v1 : 600 × 400 unités), jamais en pixels d'écran.
 */

export interface Vec { x: number; y: number }
export interface Box { x: number; y: number; width: number; height: number }
export interface View { x: number; y: number; w: number; h: number }

/** Pas de la grille et de l'aimantation (unités du plan). */
export const GRID_STEP = 5;
/** Taille d'une table posée (unités du plan) : ~1 m² à l'échelle d'un plan de club v1. */
export const DEFAULT_TABLE_SIZE = 24;
/** Écart entre deux tables d'une série. */
export const DEFAULT_SERIES_GAP = 8;

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function snap(value: number, step = GRID_STEP): number {
  if (step <= 0) return round2(value);
  return round2(Math.round(value / step) * step);
}

export function snapVec(p: Vec, step = GRID_STEP, on = true): Vec {
  return on ? { x: snap(p.x, step), y: snap(p.y, step) } : { x: round2(p.x), y: round2(p.y) };
}

/** Normalise un angle en degrés dans ]-180, 180]. */
export function normAngle(deg: number): number {
  let a = deg % 360;
  if (a <= -180) a += 360;
  if (a > 180) a -= 360;
  return round2(a);
}

export function rotatePoint(p: Vec, c: Vec, deg: number): Vec {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** Coins d'un rectangle tourné autour de son centre. */
export function rectCorners(b: Box, rotation = 0): Vec[] {
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const pts = [
    { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height },
  ];
  return rotation ? pts.map((p) => rotatePoint(p, c, rotation)) : pts;
}

/** Boîte englobante (non tournée) d'un nuage de points. */
export function boundsOfPoints(points: Vec[]): Box | null {
  if (points.length === 0) return null;
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function unionBoxes(boxes: Box[]): Box | null {
  return boundsOfPoints(boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }]));
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Boîte normalisée entre deux coins (sélection au lasso). */
export function boxFromCorners(a: Vec, b: Vec): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function distanceToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Distance d'un point à une ligne brisée. */
export function distanceToPolyline(p: Vec, points: Vec[]): number {
  if (points.length === 1) return distance(p, points[0]);
  let d = Infinity;
  for (let i = 1; i < points.length; i++) d = Math.min(d, distanceToSegment(p, points[i - 1], points[i]));
  return d;
}

/** Contraint un point à un angle multiple de `step` degrés autour de `from` (Maj enfoncée en traçant un mur). */
export function constrainAngle(from: Vec, to: Vec, step = 45): Vec {
  const len = distance(from, to);
  if (len === 0) return { ...to };
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const s = (step * Math.PI) / 180;
  const a = Math.round(angle / s) * s;
  return { x: round2(from.x + Math.cos(a) * len), y: round2(from.y + Math.sin(a) * len) };
}

/** Point existant le plus proche à moins de `radius` (aimantation des murs sur leurs extrémités). */
export function nearestPoint(points: Vec[], p: Vec, radius: number): Vec | null {
  let best: Vec | null = null;
  let bestD = radius;
  for (const q of points) {
    const d = distance(p, q);
    if (d <= bestD) { best = q; bestD = d; }
  }
  return best;
}

/**
 * Centres d'une série de `count` tables posée d'un geste.
 * - Un clic (fin absente ou trop proche) : une rangée horizontale, `spacing` entre deux centres, la première au clic.
 * - Un glisser : les tables s'étalent régulièrement du point de départ au point d'arrivée (rangée en biais d'un geste).
 * Rend aussi l'angle de la rangée (degrés), qui sert à tourner les tables carrées avec elle.
 */
export function seriesCenters(start: Vec, end: Vec | null, count: number, spacing: number): { centers: Vec[]; angle: number } {
  const n = Math.max(1, Math.floor(count));
  if (n === 1) return { centers: [{ ...start }], angle: 0 };
  const dragged = end && distance(start, end) >= spacing * 0.75;
  if (!dragged || !end) {
    return { centers: Array.from({ length: n }, (_, i) => ({ x: round2(start.x + i * spacing), y: round2(start.y) })), angle: 0 };
  }
  const angle = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
  return {
    centers: Array.from({ length: n }, (_, i) => ({
      x: round2(start.x + ((end.x - start.x) * i) / (n - 1)),
      y: round2(start.y + ((end.y - start.y) * i) / (n - 1)),
    })),
    angle: normAngle(angle),
  };
}

/** Disposition d'un bloc de tables en grille (`cols` par rangée). */
export function gridCenters(start: Vec, count: number, cols: number, spacing: number): Vec[] {
  const c = Math.max(1, Math.floor(cols));
  return Array.from({ length: Math.max(1, Math.floor(count)) }, (_, i) => ({
    x: round2(start.x + (i % c) * spacing),
    y: round2(start.y + Math.floor(i / c) * spacing),
  }));
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** Déplacements (dx, dy) qui alignent chaque boîte sur le bord ou le centre commun. */
export function alignDeltas(boxes: Box[], mode: AlignMode): Vec[] {
  const u = unionBoxes(boxes);
  if (!u) return [];
  return boxes.map((b) => {
    switch (mode) {
      case 'left': return { x: round2(u.x - b.x), y: 0 };
      case 'right': return { x: round2(u.x + u.width - (b.x + b.width)), y: 0 };
      case 'hcenter': return { x: round2(u.x + u.width / 2 - (b.x + b.width / 2)), y: 0 };
      case 'top': return { x: 0, y: round2(u.y - b.y) };
      case 'bottom': return { x: 0, y: round2(u.y + u.height - (b.y + b.height)) };
      case 'vcenter': return { x: 0, y: round2(u.y + u.height / 2 - (b.y + b.height / 2)) };
    }
  });
}

/**
 * Espacement régulier : les centres sont répartis à pas égal entre les deux extrêmes, dans l'ordre de l'axe.
 * `axis = 'line'` : le long de la droite qui joint la première et la dernière boîte (groupe en biais).
 */
export function distributeDeltas(boxes: Box[], axis: 'h' | 'v' | 'line'): Vec[] {
  const n = boxes.length;
  if (n < 3 && axis !== 'line') return boxes.map(() => ({ x: 0, y: 0 }));
  if (n < 2) return boxes.map(() => ({ x: 0, y: 0 }));
  const centers = boxes.map((b, i) => ({ i, x: b.x + b.width / 2, y: b.y + b.height / 2 }));
  let order: typeof centers;
  if (axis === 'h') order = [...centers].sort((a, b) => a.x - b.x);
  else if (axis === 'v') order = [...centers].sort((a, b) => a.y - b.y);
  else {
    // Les deux boîtes les plus éloignées donnent la droite ; les autres s'ordonnent par leur projection sur elle.
    let a = centers[0]; let b = centers[1]; let best = -1;
    for (const p of centers) for (const q of centers) { const d = distance(p, q); if (d > best) { best = d; a = p; b = q; } }
    const dx = b.x - a.x; const dy = b.y - a.y; const len2 = dx * dx + dy * dy || 1;
    order = [...centers].sort((p, q) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 - ((q.x - a.x) * dx + (q.y - a.y) * dy) / len2);
  }
  const first = order[0];
  const last = order[order.length - 1];
  const out: Vec[] = boxes.map(() => ({ x: 0, y: 0 }));
  order.forEach((c, k) => {
    const t = order.length === 1 ? 0 : k / (order.length - 1);
    const tx = first.x + (last.x - first.x) * t;
    const ty = first.y + (last.y - first.y) * t;
    out[c.i] = {
      x: axis === 'v' ? 0 : round2(tx - c.x),
      y: axis === 'h' ? 0 : round2(ty - c.y),
    };
  });
  return out;
}

/** Zoom de la vue autour d'un point (fractions 0..1 du cadre), borné. */
export function zoomView(v: View, factor: number, px = 0.5, py = 0.5, minW = 40, maxW = 4000): View {
  const w = Math.min(maxW, Math.max(minW, v.w / factor));
  const h = (w / v.w) * v.h;
  return { x: v.x + (v.w - w) * px, y: v.y + (v.h - h) * py, w, h };
}

/** Vue qui montre `b` dans un cadre de proportions `aspect` (largeur / hauteur), avec une marge. */
export function fitBox(b: Box, aspect: number, margin = 24): View {
  let x = b.x - margin; let y = b.y - margin;
  let w = Math.max(1, b.width + margin * 2); let h = Math.max(1, b.height + margin * 2);
  if (w / h > aspect) { const nh = w / aspect; y -= (nh - h) / 2; h = nh; } else { const nw = h * aspect; x -= (nw - w) / 2; w = nw; }
  return { x, y, w, h };
}

/**
 * Rectangle de la photo du plan dans le repère : la photo « tient » dans le canevas (proportions gardées), centrée, puis
 * agrandie (`scale`) et décalée (`offset`). Même règle que l'éditeur v1 (src/lib/floorPlanBackground.ts) : un plan
 * existant garde son calque au même endroit.
 */
export function backgroundRect(canvas: { width: number; height: number }, image: { width: number; height: number } | null, scale = 1, offset: Vec = { x: 0, y: 0 }): Box {
  const iw = image && image.width > 0 ? image.width : canvas.width;
  const ih = image && image.height > 0 ? image.height : canvas.height;
  const s = scale > 0 ? scale : 1;
  const fit = Math.min(canvas.width / iw, canvas.height / ih);
  const width = iw * fit * s;
  const height = ih * fit * s;
  return { x: (canvas.width - width) / 2 + offset.x, y: (canvas.height - height) / 2 + offset.y, width, height };
}

/** Échelle du calque qui garde le même centre visuel en changeant d'échelle (décalage compensé). */
export function rescaleBackground(canvas: { width: number; height: number }, image: { width: number; height: number } | null, from: { scale: number; offset: Vec }, toScale: number): { scale: number; offset: Vec } {
  const a = backgroundRect(canvas, image, from.scale, from.offset);
  const b = backgroundRect(canvas, image, toScale, { x: 0, y: 0 });
  const cx = a.x + a.width / 2; const cy = a.y + a.height / 2;
  return { scale: toScale, offset: { x: round2(cx - (b.x + b.width / 2)), y: round2(cy - (b.y + b.height / 2)) } };
}
