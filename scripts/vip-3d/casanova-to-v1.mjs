#!/usr/bin/env node
// Convertit le paquet de la maquette (salle Casanova, démo Madrid du 12/12) au format v1 de la réservation en 3D
// (SPEC.md 5.4, src/vip/plan3d/types.ts). Aucun rendu : on relit les fichiers déjà rendus et les ancrages choisis à la
// main dans la maquette validée (maquette/reservation-3d.html : ANCH, FRAMES, SEAT_DATA).
//
//   node scripts/vip-3d/casanova-to-v1.mjs --out /tmp/casanova-v1 [--copy] [--layout plan.json] [--fingerprint sha256:…]
//
//   --src          dossier `casanova/` de la maquette (par défaut : celui de ce dépôt)
//   --out          dossier de sortie : `manifest.json` (+ les fichiers avec --copy)
//   --copy         copie les images et vidéos citées à côté du fichier de scène (prêt à téléverser)
//   --layout       plan 2D (JSON `layout` de venue_floor_plans) : les clés de tables passent du NUMÉRO à l'ID
//                  (même règle que manifestToTableIds). Sans lui, les clés restent les numéros : l'écran admin les
//                  convertit au dépôt (lot D).
//   --fingerprint  empreinte du plan visé (`vip_plan_geometry_fingerprint`), sinon « sha256:TODO » (refusée au contrôle).
//   --zoom-labels  nombre d'étiquettes de prix gardées dans la vue rapprochée du Backstage (1 ou 2, défaut 2) : une
//                  étiquette par catégorie du secteur (la page dessine un cadre par catégorie). Casanova chez les
//                  organisateurs (lot E2) : 1, un seul prix dans tout le Backstage.
//   --seat-marks   repères gardés dans la vue assise, séparés par des virgules (`dj`, `bar` ; défaut : les deux).
//                  Réglage Casanova de Paul (lot E2) : `dj`, « Voir le DJ » seul, pas de bouton du bar.
//
// Utilisé par le lot E (démo `womber`) et E2 (OUI.JADORE, Amoris).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i === -1 ? null : args[i + 1]; };
const SRC = path.resolve(arg('--src') ?? path.join(ROOT, 'docs/audit/2026-12-11-reservation-3d/maquette/casanova'));
const OUT = arg('--out');
if (!OUT) { console.error('--out manquant'); process.exit(1); }

const scene = JSON.parse(fs.readFileSync(path.join(SRC, 'scene.json'), 'utf8'));
const ZOOM = 'zoom:backstage';
const ZOOM_LABELS = Number(arg('--zoom-labels') ?? 2);
if (![1, 2].includes(ZOOM_LABELS)) { console.error('--zoom-labels : 1 ou 2'); process.exit(1); }
const SEAT_MARKS = (arg('--seat-marks') ?? 'dj,bar').split(',').map((k) => k.trim()).filter(Boolean);
if (!SEAT_MARKS.length || SEAT_MARKS.some((k) => !['dj', 'bar'].includes(k))) { console.error('--seat-marks : dj, bar'); process.exit(1); }

// Ancrages et cadres choisis à la main dans la maquette validée (en fractions de l'image).
const ANCH = {
  top: { backstage: [0.726, 0.213], pista: [0.479, 0.6], alcova: [0.64, 0.705] },
  land: { backstage: [0.737, 0.152], alcova: [0.728, 0.655], pista: [0.48, 0.628] },
  // Vue rapprochée : une étiquette par prix, du haut vers le bas (`zoom:<secteur>#1`, `#2`).
  zoom: [[0.42, 0.112], [0.34, 0.6]],
};
const MARKS = {
  top: [{ kind: 'dj', at: [0.49, 0.33] }, { kind: 'bar', at: [0.462, 0.828] }, { kind: 'entrance', at: [0.15, 0.112] }],
  [ZOOM]: [{ kind: 'dj', at: [0.25, 0.31] }],
  land: [{ kind: 'dj', at: [0.52, 0.33] }, { kind: 'bar', at: [0.5, 0.86] }],
};
const FRAMES = { backstage: [0.695, 0.274, 0.795, 0.561], alcova: [0.802, 0.568, 0.895, 0.77], pista: [0.355, 0.495, 0.605, 0.556] };
const rect = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// Vue assise de chaque table : repères DJ / bar (calculés dans Blender) et où l'on voit les autres tables (relevé à l'œil).
const SEAT_DATA = {"1":{"marks":[{"t":"DJ","u":0.4245,"v":0.5243},{"t":"Bar","u":0.7306,"v":0.468}],"tags":[{"t":"2","u":0.163,"v":0.625},{"t":"3","u":0.108,"v":0.545},{"t":"4","u":0.088,"v":0.5}]},"2":{"marks":[{"t":"DJ","u":0.5775,"v":0.5241},{"t":"Bar","u":0.7734,"v":0.4537}],"tags":[{"t":"3","u":0.162,"v":0.6},{"t":"4","u":0.108,"v":0.545},{"t":"1","u":0.835,"v":0.6}]},"3":{"marks":[{"t":"DJ","u":0.6962,"v":0.4969},{"t":"Bar","u":0.1684,"v":0.3933}],"tags":[{"t":"4","u":0.162,"v":0.6},{"t":"2","u":0.835,"v":0.6},{"t":"1","u":0.893,"v":0.55}]},"4":{"marks":[{"t":"DJ","u":0.7688,"v":0.47},{"t":"Bar","u":0.1958,"v":0.3959}],"tags":[{"t":"3","u":0.835,"v":0.6},{"t":"2","u":0.893,"v":0.55},{"t":"1","u":0.913,"v":0.51}]},"5":{"marks":[{"t":"Bar","u":0.2921,"v":0.3966}],"tags":[{"t":"6","u":0.172,"v":0.625},{"t":"7","u":0.117,"v":0.54},{"t":"4","u":0.655,"v":0.57}]},"6":{"marks":[{"t":"DJ","u":0.7888,"v":0.434},{"t":"Bar","u":0.349,"v":0.3991}],"tags":[{"t":"5","u":0.828,"v":0.625},{"t":"7","u":0.172,"v":0.625},{"t":"4","u":0.775,"v":0.51}]},"7":{"marks":[{"t":"DJ","u":0.8122,"v":0.427},{"t":"Bar","u":0.4227,"v":0.4011}],"tags":[{"t":"6","u":0.828,"v":0.625},{"t":"5","u":0.885,"v":0.535},{"t":"4","u":0.817,"v":0.47}]}};
const BACKSTAGE = ['1', '2', '3', '4'];
// Regard de départ : vers le DJ pour la Cabina (tables 1, 2), droit devant ailleurs (maquette, `seatOf`).
const LOOK_DJ = ['1', '2'];

const tables = {};
for (const [n, at] of Object.entries(scene.top.tables)) {
  const t = { at: { top: { c: at.c, r: at.r } } };
  // Vue rapprochée : toute table dont le disque entre dans l'image y a sa position (la maquette les éclaire toutes,
  // prise = éteinte et barrée) ; seuls les numéros se limitent au secteur zoomé, côté page.
  const z = scene.zoom_bs.tables[n];
  if (z) {
    const [w, h] = scene.zoom_bs.res, rx = z.r / w, ry = z.r / h;
    if (z.c[0] + rx > 0 && z.c[0] - rx < 1 && z.c[1] + ry > 0 && z.c[1] - ry < 1) t.at[ZOOM] = { c: z.c, r: z.r };
  }
  const sd = SEAT_DATA[n];
  if (sd && fs.existsSync(path.join(SRC, `pano_t${n}.jpg`))) {
    const pj = JSON.parse(fs.readFileSync(path.join(SRC, `pano_t${n}.json`), 'utf8'));
    const dj = sd.marks.find((m) => m.t === 'DJ');
    t.seat = {
      image: `pano_t${n}.jpg`,
      lon: pj.lon ?? 200,
      lat: pj.lat ?? [-65, 40],
      look_u: LOOK_DJ.includes(n) && dj ? dj.u : 0.5,
      marks: sd.marks.map((m) => ({ kind: m.t === 'DJ' ? 'dj' : 'bar', u: m.u, v: m.v })).filter((m) => SEAT_MARKS.includes(m.kind)),
      tags: sd.tags.map((x) => ({ table: x.t, u: x.u, v: x.v })),
    };
  }
  tables[n] = t;
}

const flights = [];
for (const n of Object.keys(tables)) {
  const bs = BACKSTAGE.includes(n);
  const video = bs ? `fly_bs_t${n}.mp4` : `fly_room_t${n}.mp4`;
  if (fs.existsSync(path.join(SRC, video))) flights.push({ from: bs ? ZOOM : 'top', to: `seat:${n}`, video });
}

const manifest = {
  format: 1,
  plan_fingerprint: arg('--fingerprint') ?? 'sha256:TODO',
  views: {
    top: { image: 'top.webp', light: 'top_light.webp', size: scene.top.res },
    [ZOOM]: { image: 'zoom_bs.webp', light: 'zoom_bs_light.webp', size: scene.zoom_bs.res },
  },
  sectors: [
    { id: 'backstage', name: 'Backstage', zoom: ZOOM, poly: { top: scene.top.areas.backstage, [ZOOM]: scene.zoom_bs.areas.backstage }, frame: { top: rect(FRAMES.backstage) }, label_at: { top: ANCH.top.backstage, land: ANCH.land.backstage, ...Object.fromEntries(ANCH.zoom.slice(0, ZOOM_LABELS).map((a, i) => [`${ZOOM}#${i + 1}`, a])) } },
    { id: 'alcova', name: 'Alcova', poly: { top: scene.top.areas.alcova }, frame: { top: rect(FRAMES.alcova) }, label_at: { top: ANCH.top.alcova, land: ANCH.land.alcova } },
    { id: 'pista', name: 'Pista', poly: { top: scene.top.areas.pista }, frame: { top: rect(FRAMES.pista) }, label_at: { top: ANCH.top.pista, land: ANCH.land.pista } },
  ],
  tables,
  flights,
  marks: MARKS,
};

// --layout : numéros → ids du plan (même règle que manifestToTableIds de src/vip/plan3d/manifest.ts).
const layoutFile = arg('--layout');
if (layoutFile) {
  const layout = JSON.parse(fs.readFileSync(layoutFile, 'utf8'));
  const num = (t) => { const s = String(t.number ?? '').trim() || String(t.name ?? '').trim(); const m = s.match(/^(?:table|mesa)\s+(.+)$/i); return (m ? m[1] : s).toLowerCase(); };
  const byNum = new Map();
  for (const t of layout.tables ?? []) if (t?.id) byNum.set(num(t), [...(byNum.get(num(t)) ?? []), String(t.id).toLowerCase()]);
  const map = (k) => { const ids = byNum.get(k.toLowerCase()) ?? []; if (ids.length !== 1) throw new Error(`table ${k} : ${ids.length} correspondance(s) dans le plan`); return ids[0]; };
  manifest.tables = Object.fromEntries(Object.entries(manifest.tables).map(([k, t]) => [map(k), t.seat?.tags ? { ...t, seat: { ...t.seat, tags: t.seat.tags.map((x) => ({ ...x, table: map(x.table) })) } } : t]));
  manifest.flights = manifest.flights.map((f) => ({ ...f, to: f.to.startsWith('seat:') ? `seat:${map(f.to.slice(5))}` : f.to }));
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
const files = new Set([...Object.values(manifest.views).flatMap((v) => [v.image, v.light]), ...Object.values(manifest.tables).map((t) => t.seat?.image), ...manifest.flights.map((f) => f.video)].filter(Boolean));
if (args.includes('--copy')) for (const f of files) fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));
console.log(`manifest.json : ${Object.keys(manifest.tables).length} tables, ${manifest.flights.length} vols, ${files.size} fichiers${args.includes('--copy') ? ' copiés' : ''} → ${OUT}`);
