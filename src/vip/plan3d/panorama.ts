/**
 * Vue assise : panorama partiel (repris de la démo Madrid, sans dépendance). Un doigt tourne la tête, deux doigts
 * zooment, bornes = bords de l'image. Sans WebGL : l'image plate qu'on fait glisser (SPEC 2.5). Les repères (DJ, bar)
 * et les étiquettes des autres tables sont des éléments du DOM que ce module place à chaque image ; leur contenu est
 * dessiné par React, dans le même ordre que `marks`.
 */
import { arrivalPanMs, easeInOutSine } from './model';
import type { Manifest3dSeat } from './types';

export interface PanoMark {
  u: number;
  v: number;
  /** Étiquette d'une autre table (déplacée pour ne pas couvrir une plus proche). */
  tag?: boolean;
}

/** Position d'un repère à l'écran, gardée pour le désencombrement des étiquettes. */
interface Placed {
  el: HTMLElement;
  x: number;
  y: number;
  v: number;
  tag: boolean;
}

/**
 * Étiquettes des autres tables : la plus proche devant, la plus lointaine plus petite (jusqu'à −22 %) et derrière ; une
 * étiquette qui en chevaucherait une plus proche monte d'autant (son trait s'allonge), sans jamais la couvrir.
 */
function declutter(items: Placed[]) {
  const tags = items.filter((p) => p.tag && p.el.style.display !== 'none').sort((a, b) => b.v - a.v);
  if (!tags.length) return;
  const vmax = Math.max(...tags.map((t) => t.v));
  const placed: number[][] = [];
  for (const it of tags) {
    const d = Math.min(1, Math.max(0, (vmax - it.v) / 0.12));
    const sc = 1 - 0.22 * d;
    const bt = it.el.querySelector('button');
    const w = (bt?.offsetWidth ?? 80) * sc;
    const h = (bt?.offsetHeight ?? 36) * sc;
    const stem = 22 * sc + 8;
    let lift = 0;
    for (let k = 0; k < 12; k++) {
      const bx0 = it.x - w / 2 - 4;
      const bx1 = it.x + w / 2 + 4;
      const by1 = it.y - stem - lift + 4;
      const by0 = by1 - h - 8;
      const hit = placed.find((r) => bx0 < r[2] && bx1 > r[0] && by0 < r[3] && by1 > r[1]);
      if (!hit) { placed.push([bx0, by0, bx1, by1]); break; }
      lift += by1 - hit[1];
    }
    it.el.style.setProperty('--lift', `${lift / sc}px`);
    it.el.style.zIndex = String(100 - Math.round(d * 50));
    it.el.style.opacity = String(1 - 0.25 * d);
    it.el.style.transform = `translate(${it.x}px,${it.y}px) translate(-50%,-100%) scale(${sc})`;
  }
}

const VS = 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}';
const FS = `precision highp float;varying vec2 v;uniform sampler2D t;uniform float yaw,pitch,tv,asp,lon,lat0,lat1,cy0;
void main(){vec3 d=normalize(vec3(v.x*tv*asp,(v.y-cy0)*tv,1.));float cp=cos(pitch),sp=sin(pitch);d=vec3(d.x,d.y*cp+d.z*sp,-d.y*sp+d.z*cp);
float cy=cos(yaw),sy=sin(yaw);d=vec3(d.x*cy+d.z*sy,d.y,-d.x*sy+d.z*cy);float lo=degrees(atan(d.x,d.z)),la=degrees(asin(clamp(d.y,-1.,1.)));
vec2 uv=vec2(.5+lo/lon,(lat1-la)/(lat1-lat0));if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.)gl_FragColor=vec4(0.,0.,0.,1.);else gl_FragColor=texture2D(t,uv);}`;

/**
 * Cadrage de la maquette (téléphone de 390 × 844, 80° de haut) tenu sur tout écran : même champ HORIZONTAL, et le centre
 * de la vue posé à la même hauteur relative au-dessus de la carte (422 px pour une carte qui commence à 521 px, au téléphone de la maquette). Un écran
 * plus court garde donc l'enseigne et les platines au milieu de ce qu'on voit, au lieu de les glisser sous la carte.
 * À 390 × 844, le rendu est celui de la maquette au pixel près (rapport 1, centre au milieu de l'écran).
 */
const REF_ASP = 390 / 844;
const REF_CENTER = 422 / 521;

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

/**
 * Projection de la vue assise : `tv` = tangente de la demi-hauteur, `c` = centre optique (-1 bas, 1 haut). Le centre
 * optique suit le haut de la carte (`win`) : c'est pourquoi la fin d'un vol se calcule avec la carte DÉJÀ en place.
 */
export function seatProjection(asp: number, H: number, win: number, fov: number): { tv: number; c: number; asp: number } {
  const k = Math.max(0.55, Math.min(1, REF_ASP / asp));
  const tv = Math.tan((fov * Math.PI) / 360) * k;
  const centerY = win > 0 ? REF_CENTER * win : H / 2;
  const c = H ? Math.max(-0.6, Math.min(0.6, 1 - (2 * centerY) / H)) : 0;
  return { tv, c, asp };
}

/** Rectangle de la dernière image d'un vol (83° de haut) pour qu'elle recouvre exactement la vue assise de départ (80°). */
export function flightEndRect(W: number, H: number, win: number): { h: number; cx: number; cy: number } {
  const { tv, c } = seatProjection(W / Math.max(1, H), H, win, 80);
  return { h: (H * Math.tan((41.5 * Math.PI) / 180)) / tv, cx: W / 2, cy: ((1 - c) / 2) * H };
}

/** Bornes du tangage (degrés) : la vue ne sort jamais de l'image, à 1° près. */
export function seatPitchRange(tv: number, c: number, lat0: number, lat1: number): { p0: number; p1: number } {
  const up = (Math.atan((1 - c) * tv) * 180) / Math.PI;
  const down = (Math.atan((1 + c) * tv) * 180) / Math.PI;
  return { p0: lat0 + down + 1, p1: lat1 - up - 1 };
}

export class Panorama {
  private gl: WebGLRenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private tex: WebGLTexture | null = null;
  private yaw = 0;
  private pitch = -4;
  private fov = 80;
  private tYaw = 0;
  private tPitch = -4;
  /** Inclinaison voulue (avant les bornes) : un cadrage provisoire ne la déplace jamais pour de bon. */
  private wantPitch = -4;
  private tFov = 80;
  private dirty = true;
  private LON = 200;
  private LAT0 = -65;
  private LAT1 = 40;
  private Y0 = 0;
  private turn: { a: number; b: number; t0: number; ms?: number; soft?: boolean } | null = null;
  private marks: PanoMark[] = [];
  private img: HTMLImageElement | null = null;
  /** Repère de l'image plate (0 à 100 %), sans WebGL. */
  private flatX = 50;
  W = 0;
  H = 0;
  /** Haut de la carte (px depuis le haut de la scène) : la partie visible du panorama s'arrête là. 0 = inconnu. */
  private win = 0;
  /** WebGL indisponible (ou texture refusée) : image plate. */
  flat = false;

  constructor(private canvas: HTMLCanvasElement, private marksRoot: HTMLElement, private flatEl: HTMLElement, private onFlatChange: (flat: boolean) => void) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) { this.flat = true; return; }
    const sh = (type: number, src: string) => { const o = gl.createShader(type)!; gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const prog = gl.createProgram();
    if (!prog) { this.flat = true; return; }
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { this.flat = true; return; }
    gl.useProgram(prog);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.gl = gl;
    this.prog = prog;
  }

  private U(n: string, v: number) {
    if (this.gl && this.prog) this.gl.uniform1f(this.gl.getUniformLocation(this.prog, n), v);
  }

  /** Projection : `tv` = tangente de la demi-hauteur, `c` = centre optique (-1 bas, 1 haut), `asp` = largeur ÷ hauteur. */
  private proj(fov = this.fov) {
    const asp = this.W && this.H ? this.W / this.H : this.canvas.width / Math.max(1, this.canvas.height);
    return seatProjection(asp, this.H, this.win, fov);
  }

  private lim() {
    const { tv, c, asp } = this.proj();
    const hh = (Math.atan(tv * asp) * 180) / Math.PI;
    const { p0, p1 } = seatPitchRange(tv, c, this.LAT0, this.LAT1);
    return { yaw: Math.max(0, this.LON / 2 - hh - 2), p0, p1, fmax: Math.min(82, this.LAT1 - this.LAT0 - 3) };
  }

  /** Haut de la carte, pour cadrer la partie visible (voir REF_CENTER). */
  setWindow(top: number) {
    const t = Math.round(top);
    if (t === this.win) return;
    this.win = t;
    if (this.flat) { this.flatPlace(); return; }
    this.clampAll();
    this.dirty = true;
  }

  /** Fin d'un vol : la dernière image de la vidéo (83° de haut) recouvre exactement le panorama de départ. */
  flightEnd(): { h: number; cx: number; cy: number } {
    return flightEndRect(this.W, this.H, this.win);
  }

  private clampAll() {
    this.tFov = Math.max(46, Math.min(this.lim().fmax, this.tFov));
    this.fov = this.tFov;
    const L = this.lim();
    this.tYaw = Math.max(-L.yaw, Math.min(L.yaw, this.tYaw));
    this.tPitch = Math.max(L.p0, Math.min(Math.max(L.p0, L.p1), this.wantPitch));
  }

  private yawOf(u: number) { return (u - 0.5) * this.LON; }

  /** Nouvelle vue assise. `marks` = repères puis étiquettes, dans l'ordre des éléments de `marksRoot`. */
  set(img: HTMLImageElement, seat: Manifest3dSeat, marks: PanoMark[]) {
    this.img = img;
    this.marks = marks;
    this.LON = seat.lon ?? 200;
    this.LAT0 = seat.lat?.[0] ?? -65;
    this.LAT1 = seat.lat?.[1] ?? 40;
    const look = seat.look_u ?? 0.5;
    this.flatEl.style.backgroundImage = `url("${img.src}")`;
    this.flatX = look * 100;
    this.flatEl.style.backgroundPosition = `${this.flatX}% 55%`;
    let flat = !this.gl;
    if (this.gl) {
      const gl = this.gl;
      try {
        if (!this.tex) this.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        if (gl.getError() !== gl.NO_ERROR) flat = true;
      } catch { flat = true; }
      if (!flat) {
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
      }
    }
    if (flat !== this.flat) { this.flat = flat; this.onFlatChange(flat); }
    if (flat) { this.tex = null; requestAnimationFrame(() => this.flatPlace()); return; }
    this.Y0 = this.yawOf(look);
    this.yaw = this.tYaw = 0;
    this.pitch = this.tPitch = this.wantPitch = -4;
    this.fov = this.tFov = 80;
    this.clampAll();
    this.pitch = this.tPitch;
    this.dirty = true;
    this.resize(this.W, this.H);
  }

  /** Après le vol : le regard tourne doucement vers son départ (instantané si `reduced`). */
  turnToStart(reduced: boolean) {
    if (this.flat) return;
    if (reduced) { this.yaw = this.tYaw = this.Y0; this.turn = null; this.clampAll(); this.dirty = true; return; }
    this.turn = { a: this.yaw, b: this.Y0, t0: performance.now() + 150 };
    this.tYaw = this.Y0;
    this.dirty = true;
  }

  /** Garder le même regard en changeant de table (flèches). */
  get look(): { yaw: number; pitch: number; fov: number } { return { yaw: this.tYaw, pitch: this.tPitch, fov: this.tFov }; }
  setLook(l: { yaw: number; pitch: number; fov: number }) {
    if (this.flat) return;
    this.yaw = this.tYaw = l.yaw; this.pitch = this.tPitch = this.wantPitch = l.pitch; this.fov = this.tFov = l.fov; this.turn = null;
    this.clampAll(); this.dirty = true;
  }

  /**
   * Raccord de la descente : depuis là où la vidéo finit, un panoramique DOUX et lent vers `u` (le DJ), durée
   * proportionnelle à l'angle (model.arrivalPanMs). Aucun mouvement si l'écart est nul.
   */
  panTo(u: number, reduced: boolean) {
    if (this.flat || reduced) { this.lookAt(u, { instant: true }); return; }
    const b = this.yawOf(u);
    const ms = arrivalPanMs(b - this.yaw);
    if (!ms) return;
    this.tYaw = b;
    this.wantPitch = this.tPitch;
    this.clampAll(); // le regard reste dans les bornes du panorama : on vise la borne si le DJ est au-delà
    this.turn = { a: this.yaw, b: this.tYaw, t0: performance.now(), ms: arrivalPanMs(this.tYaw - this.yaw) || ms, soft: true };
    this.dirty = true;
  }

  /** Regarder vers `u` (bouton « Voir le DJ », « Le bar », « Recentrer »). */
  lookAt(u: number, opts: { instant?: boolean; reduced?: boolean } = {}) {
    if (this.flat) {
      const im = this.img;
      if (!im) return;
      const Wi = (this.H * im.naturalWidth) / im.naturalHeight;
      this.flatX = Math.max(0, Math.min(100, ((this.W / 2 - u * Wi) / (this.W - Wi)) * 100));
      this.flatEl.style.backgroundPosition = `${this.flatX}% 55%`;
      this.flatPlace();
      return;
    }
    const b = this.yawOf(u);
    if (opts.instant || opts.reduced) { this.yaw = this.tYaw = b; this.turn = null; } else { this.turn = { a: this.yaw, b, t0: performance.now() }; this.tYaw = b; }
    this.wantPitch = -4;
    this.clampAll();
    this.dirty = true;
  }

  resize(W: number, H: number) {
    this.W = W;
    this.H = H;
    if (this.flat) { this.flatPlace(); return; }
    if (!this.gl || !W) return;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(W * d);
    this.canvas.height = Math.round(H * d);
    this.clampAll();
    this.dirty = true;
  }

  /** Un doigt : tourner la tête. */
  drag(dx: number, dy: number) {
    if (this.flat) {
      this.flatX = Math.max(0, Math.min(100, this.flatX - dx * 0.15));
      this.flatEl.style.backgroundPosition = `${this.flatX}% 55%`;
      this.flatPlace();
      return;
    }
    this.turn = null;
    const k = (2 * Math.atan(this.proj().tv) * 180) / Math.PI / Math.max(1, this.H);
    this.tYaw -= dx * k;
    this.wantPitch = this.tPitch + dy * k;
    this.clampAll();
    this.wantPitch = this.tPitch;
    this.dirty = true;
  }

  zoom(f: number) {
    if (this.flat) return;
    this.tFov /= f;
    this.clampAll();
    this.dirty = true;
  }

  /** Image plate : repères posés sur l'image elle-même. */
  flatPlace() {
    const im = this.img;
    if (!this.flat || !im) return;
    const Wi = (this.H * im.naturalWidth) / im.naturalHeight;
    const ox = (this.W - Wi) * (this.flatX / 100);
    const els = this.marksRoot.children;
    const items: Placed[] = [];
    this.marks.forEach((m, k) => {
      const el = els[k] as HTMLElement | undefined;
      if (!el) return;
      const px = ox + m.u * Wi;
      const py = (m.v - 0.02) * this.H;
      el.style.display = px < 20 || px > this.W - 20 || py > this.H - 280 ? 'none' : '';
      el.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`;
      items.push({ el, x: px, y: py, v: m.v, tag: !!m.tag });
    });
    declutter(items);
  }

  private placeMarks() {
    const els = this.marksRoot.children;
    const { tv, c, asp } = this.proj();
    const bottom = this.win > 0 ? this.win + 16 : this.H - 280;
    const cy = Math.cos((this.yaw * Math.PI) / 180);
    const sy = Math.sin((this.yaw * Math.PI) / 180);
    const cp = Math.cos((this.pitch * Math.PI) / 180);
    const sp = Math.sin((this.pitch * Math.PI) / 180);
    const items: Placed[] = [];
    this.marks.forEach((m, k) => {
      const el = els[k] as HTMLElement | undefined;
      if (!el) return;
      const lo = ((m.u - 0.5) * this.LON * Math.PI) / 180;
      const la = ((this.LAT1 - m.v * (this.LAT1 - this.LAT0)) * Math.PI) / 180;
      const x1 = Math.cos(la) * Math.sin(lo);
      const y1 = Math.sin(la);
      const z1 = Math.cos(la) * Math.cos(lo);
      const x = x1 * cy - z1 * sy;
      const z2 = x1 * sy + z1 * cy;
      const y = y1 * cp - z2 * sp;
      const z = y1 * sp + z2 * cp;
      if (z <= 0.05) { el.style.display = 'none'; return; }
      const px = ((x / z / (tv * asp) + 1) / 2) * this.W;
      const py = ((1 - (y / z / tv + c)) / 2) * this.H;
      el.style.display = px < -60 || px > this.W + 60 || py < 130 || py > bottom ? 'none' : '';
      el.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`;
      items.push({ el, x: px, y: py, v: m.v, tag: !!m.tag });
    });
    declutter(items);
  }

  /** L'image affichée, en PNG : redessinée puis lue dans la même tâche (pas besoin de garder le tampon WebGL). */
  snapshot(): string | null {
    if (this.flat || !this.gl || !this.tex) return null;
    try { this.dirty = true; this.draw(true); return this.canvas.toDataURL('image/jpeg', 0.9); } catch { return null; }
  }

  /** Une image : rattrape le regard visé, dessine, replace les repères. */
  draw(force = false) {
    if (this.flat || !this.gl || !this.tex) return;
    let ny = this.yaw + (this.tYaw - this.yaw) * 0.22;
    const np = this.pitch + (this.tPitch - this.pitch) * 0.22;
    if (this.turn) {
      const k = Math.max(0, Math.min(1, (performance.now() - this.turn.t0) / (this.turn.ms ?? 1400)));
      ny = this.turn.a + (this.turn.b - this.turn.a) * (this.turn.soft ? easeInOutSine(k) : ease(k));
      this.dirty = true;
      if (k >= 1) { ny = this.turn.b; this.turn = null; }
    }
    if (!force && !this.dirty && Math.abs(ny - this.yaw) < 0.01 && Math.abs(np - this.pitch) < 0.01) return;
    this.yaw = ny;
    this.pitch = np;
    this.dirty = false;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.U('yaw', (this.yaw * Math.PI) / 180);
    this.U('pitch', (this.pitch * Math.PI) / 180);
    const { tv, c } = this.proj();
    this.U('tv', tv);
    this.U('cy0', c);
    this.U('asp', this.canvas.width / Math.max(1, this.canvas.height));
    this.U('lon', this.LON);
    this.U('lat0', this.LAT0);
    this.U('lat1', this.LAT1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.placeMarks();
  }

  /** Le panorama a changé de taille ou de repères sans mouvement : replacer. */
  refresh() { this.dirty = true; if (this.flat) this.flatPlace(); }
}
