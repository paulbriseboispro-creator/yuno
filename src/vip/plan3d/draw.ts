/**
 * Dessin d'une vue fixe (vue de haut, vue rapprochée) sur canvas : l'image, les cadres des zones, la lumière de chaque
 * table teintée à la couleur de sa catégorie, et les marques des tables éteintes (croix = prise, hachures = bloquée).
 * Partagé par l'aperçu de la page Billets et par le calque. Repris de la maquette validée (`drawPlanRaw`).
 */
import type { Table3dInfo } from './tableStates';
import { framesOf, toScreen, type Model3d, type View2d } from './model';

export interface ViewImages {
  image: HTMLImageElement;
  light: HTMLImageElement | null;
}

export interface DrawOptions {
  /** Aperçu de la page : pas de cadres, pas de respiration. */
  still?: boolean;
  /** Catégorie choisie : ses tables respirent, les autres baissent. */
  focusCat?: string | null;
  /** Secteur choisi (carte touchée). */
  focusSector?: string | null;
  /**
   * Vue d'une zone : seuls ses cadres sont dessinés, et les tables des AUTRES zones restent neutres (gris, sans la couleur
   * de leur catégorie ; une table prise reste barrée). Audit du 18/12, C7.
   */
  zone?: string | null;
  /** « Sur le plan » : seule cette table est allumée, deux anneaux pulsent autour. */
  only?: string | null;
  /** Éclat des tables qui conviennent (0 à 1), à la validation du nombre de personnes. */
  flash?: number;
  /** « Réduire les animations » : ni respiration ni anneaux qui s'élargissent. */
  reduced?: boolean;
  now?: number;
}

/** Couleur d'une table sans mise en avant (autre zone, catégorie inconnue). */
export const NEUTRAL = '#9A9A9A';

/** Couleur du halo d'une table : celle de sa catégorie, NEUTRE si on regarde une autre zone (C7). Pure, testée. */
export function tableHex(model: Model3d, id: string, zone?: string | null): string {
  const t = model.tables.get(id);
  if (!t || (zone && t.sectorId !== zone)) return NEUTRAL;
  return (t.catId && model.cats.get(t.catId)?.hex) || NEUTRAL;
}

const sprites = new Map<string, { c: HTMLCanvasElement; cx: number; cy: number; R: number }>();

/** Halo d'une table : le masque des lumières, teinté, fondu sur les bords. Gardé en cache par vue, table et couleur. */
function sprite(model: Model3d, key: string, imgs: ViewImages, id: string, hex: string) {
  const k = `${imgs.image.src}|${key}|${id}|${hex}`;
  const hit = sprites.get(k);
  if (hit) return hit;
  const at = model.manifest.tables[id].at[key];
  const im = imgs.image;
  const cx = at.c[0] * im.naturalWidth;
  const cy = at.c[1] * im.naturalHeight;
  const R = Math.max(4, Math.ceil(at.r * 2.6));
  const c = document.createElement('canvas');
  c.width = c.height = R * 2;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = hex;
    g.fillRect(0, 0, R * 2, R * 2);
    if (imgs.light) {
      g.globalCompositeOperation = 'multiply';
      g.drawImage(imgs.light, cx - R, cy - R, R * 2, R * 2, 0, 0, R * 2, R * 2);
    }
    g.globalCompositeOperation = 'destination-in';
    const rg = g.createRadialGradient(R, R, at.r * 1.5, R, R, R);
    rg.addColorStop(0, '#fff');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, R * 2, R * 2);
  }
  const out = { c, cx, cy, R };
  sprites.set(k, out);
  return out;
}

/** Dessine une vue avec sa rotation (aperçu horizontal de la page, pivot). */
export function drawView(ctx: CanvasRenderingContext2D, v: View2d, model: Model3d, imgs: ViewImages, states: Map<string, Table3dInfo>, opt: DrawOptions = {}) {
  const im = imgs.image;
  const w = im.naturalWidth * v.s;
  const h = im.naturalHeight * v.s;
  ctx.save();
  ctx.translate(v.tx + w / 2, v.ty + h / 2);
  ctx.rotate(v.a || 0);
  ctx.translate(-w / 2, -h / 2);
  drawRaw(ctx, { s: v.s, tx: 0, ty: 0, a: 0, key: v.key }, model, imgs, states, opt);
  ctx.restore();
}

function drawFrames(ctx: CanvasRenderingContext2D, v: View2d, model: Model3d, im: HTMLImageElement, states: Map<string, Table3dInfo>, opt: DrawOptions) {
  const W = im.naturalWidth;
  const H = im.naturalHeight;
  for (const f of framesOf(model, v.key, { width: W, height: H }, opt.zone)) {
    const x0 = f.rect[0] * W * v.s + v.tx;
    const y0 = f.rect[1] * H * v.s + v.ty;
    const x1 = f.rect[2] * W * v.s + v.tx;
    const y1 = f.rect[3] * H * v.s + v.ty;
    const cats = f.catIds.map((c) => model.cats.get(c)).filter((c): c is NonNullable<typeof c> => !!c);
    if (!cats.length) continue;
    const isFull = f.catIds.every((c) => !model.cats.get(c)?.sellable || model.order.filter((id) => model.tables.get(id)?.catId === c).every((id) => {
      const s = states.get(id)?.state; return s === 'taken' || s === 'blocked' || s === 'category_full';
    }));
    const on = (!!opt.focusCat && f.catIds.includes(opt.focusCat)) || (!!opt.focusSector && f.sectorId === opt.focusSector && v.key === 'top');
    let stroke: string | CanvasGradient;
    if (cats.length > 1) {
      const gr = ctx.createLinearGradient(x0, y0, x0, y1);
      cats.forEach((c, i) => gr.addColorStop(i / (cats.length - 1), c.hex));
      stroke = gr;
    } else stroke = isFull ? '#5A5A5E' : cats[0].hex;
    ctx.save();
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 6);
    else ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = isFull ? 0.04 : on ? 0.12 : 0.05;
    ctx.fillStyle = cats.length > 1 ? cats[0].hex : (stroke as string);
    ctx.fill();
    ctx.globalAlpha = isFull ? 0.35 : on ? 0.95 : 0.55;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = on ? 1.6 : 1.1;
    ctx.setLineDash(isFull ? [4, 4] : []);
    ctx.stroke();
    ctx.restore();
  }
}

function drawRaw(ctx: CanvasRenderingContext2D, v: View2d, model: Model3d, imgs: ViewImages, states: Map<string, Table3dInfo>, opt: DrawOptions) {
  const im = imgs.image;
  const W = im.naturalWidth;
  const H = im.naturalHeight;
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(im, v.tx, v.ty, W * v.s, H * v.s);
  if (!opt.still) drawFrames(ctx, v, model, im, states, opt);
  const now = opt.now ?? performance.now();
  const breath = opt.reduced ? 1 : 0.78 + 0.22 * Math.sin(now / 420);
  const ids = model.order.filter((id) => model.manifest.tables[id]?.at?.[v.key]);

  ctx.globalCompositeOperation = 'lighter';
  for (const id of ids) {
    const t = model.tables.get(id)!;
    const st = states.get(id)?.state ?? 'taken';
    const neutral = !!opt.zone && t.sectorId !== opt.zone;
    let a = st === 'free' ? 0.85 * (1 + 0.7 * (opt.flash || 0)) : st === 'too_small' ? 0.1 : 0.14;
    if (neutral) a = 0.12;
    if (opt.only) a = id === opt.only ? 0.95 + 0.25 * breath : 0.06;
    else if (!neutral && (opt.focusCat || opt.focusSector) && st === 'free') {
      const hit = (opt.focusCat && t.catId === opt.focusCat) || (opt.focusSector && t.sectorId === opt.focusSector);
      a = hit ? (opt.still ? 1 : 0.7 + 0.45 * breath) : 0.3;
    }
    const sp = sprite(model, v.key, imgs, id, tableHex(model, id, opt.zone));
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(sp.c, (sp.cx - sp.R) * v.s + v.tx, (sp.cy - sp.R) * v.s + v.ty, sp.R * 2 * v.s, sp.R * 2 * v.s);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  if (opt.only && model.manifest.tables[opt.only]?.at?.[v.key]) {
    // « Vous êtes ici » : deux anneaux qui s'élargissent autour de la table choisie (fixes si « Réduire les animations »).
    const at = model.manifest.tables[opt.only].at[v.key];
    const x = at.c[0] * W * v.s + v.tx;
    const y = at.c[1] * H * v.s + v.ty;
    const r = at.r * v.s;
    for (const ph of [0, 0.5]) {
      const k = opt.reduced ? 0.25 + ph * 0.5 : (now / 1600 + ph) % 1;
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, r * (1.25 + 1.6 * k), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  for (const id of ids) {
    const st = states.get(id)?.state;
    if (st !== 'taken' && st !== 'blocked') continue;
    const at = model.manifest.tables[id].at[v.key];
    const t = model.tables.get(id)!;
    const rgb = (!(opt.zone && t.sectorId !== opt.zone) && t.catId && model.cats.get(t.catId)?.rgb) || '154,154,154';
    const x = at.c[0] * W * v.s + v.tx;
    const y = at.c[1] * H * v.s + v.ty;
    const r = at.r * v.s;
    const sh = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 1.9);
    sh.addColorStop(0, 'rgba(0,0,0,.55)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(${rgb},.4)`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
    ctx.clip();
    ctx.lineWidth = 1.1;
    if (st === 'taken') {
      ctx.strokeStyle = 'rgba(255,255,255,.45)';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.5, y - r * 0.5); ctx.lineTo(x + r * 0.5, y + r * 0.5);
      ctx.moveTo(x + r * 0.5, y - r * 0.5); ctx.lineTo(x - r * 0.5, y + r * 0.5);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,.3)';
      for (let d = -2 * r; d < 2 * r; d += 4) { ctx.beginPath(); ctx.moveTo(x + d, y - r); ctx.lineTo(x + d + 2 * r, y + r); ctx.stroke(); }
    }
    ctx.restore();
  }
}

/** Prépare un canvas à la taille de son cadre (écran Retina plafonné à 2). */
export function sizeCanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D | null; W: number; H: number; dpr: number } {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W: r.width, H: r.height, dpr };
}

/** Position écran d'un point de l'image d'une vue. */
export function screenOf(v: View2d, im: HTMLImageElement, n: [number, number]): [number, number] {
  return toScreen(v, { width: im.naturalWidth, height: im.naturalHeight }, n);
}
