/**
 * Fichier de scène d'un paquet 3D, format v1 : lecture tolérante, contrôle, liste des fichiers cités, et passage des
 * NUMÉROS de table (export de Blender) aux IDS du plan 2D (ce que la base enregistre). Pur, testé.
 * Le contrôle qui fait foi est celui de la base (`admin_vip_3d_register_package`) : celui-ci le précède à l'écran.
 */
import { geometryTables, planGeometryFingerprint } from './fingerprint';
import type { Manifest3d, Manifest3dFlight, Manifest3dSector, Manifest3dTable, Manifest3dView, PlanDiffTable, Uv, Vip3dCheck } from './types';

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isUv = (v: unknown): v is Uv => Array.isArray(v) && v.length >= 2 && isNum(v[0]) && isNum(v[1]);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** Nom de fichier accepté dans un paquet : simple, sans dossier (même règle que la base). */
export const PACKAGE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

/** Repères de poids (avertissement seulement, D9). */
export const PACKAGE_WEIGHT_HINTS = { view: 300_000, thumb: 300_000, seat: 700_000, flight: 700_000, total: 40_000_000 } as const;

export type ManifestProblem =
  | 'not_object' | 'format' | 'views' | 'top_view' | 'view_image' | 'tables' | 'table_at' | 'file_name';

/** Résultat d'une lecture : `ok` et le fichier de scène, ou `manifest: null` et la liste des problèmes. */
export interface ManifestRead {
  ok: boolean;
  manifest: Manifest3d | null;
  problems: { code: ManifestProblem; at?: string }[];
}

function readView(raw: unknown): Manifest3dView | null {
  if (!isObj(raw)) return null;
  const image = str(raw.image);
  if (!image) return null;
  const size: [number, number] = Array.isArray(raw.size) && isNum(raw.size[0]) && isNum(raw.size[1]) ? [raw.size[0], raw.size[1]] : [0, 0];
  return { image, ...(str(raw.light) ? { light: str(raw.light) } : {}), size };
}

function readTable(raw: unknown): Manifest3dTable | null {
  if (!isObj(raw) || !isObj(raw.at)) return null;
  const at: Manifest3dTable['at'] = {};
  for (const [view, pos] of Object.entries(raw.at)) {
    if (isObj(pos) && isUv(pos.c)) at[view] = { c: [pos.c[0], pos.c[1]], r: isNum(pos.r) ? pos.r : 0 };
  }
  const out: Manifest3dTable = { at };
  if (isObj(raw.seat) && str(raw.seat.image)) out.seat = raw.seat as unknown as Manifest3dTable['seat'];
  if (str(raw.thumb)) out.thumb = str(raw.thumb);
  return out;
}

/**
 * Lit un fichier de scène v1. Refuse : pas un objet, `format` ≠ 1, pas de vue `top`, une vue sans image, `tables`
 * absent, une table sans position, un nom de fichier qui n'est pas simple. Les champs inconnus sont ignorés.
 */
export function readManifest(raw: unknown): ManifestRead {
  if (!isObj(raw)) return { ok: false, manifest: null, problems: [{ code: 'not_object' }] };
  const problems: { code: ManifestProblem; at?: string }[] = [];
  if (raw.format !== 1) problems.push({ code: 'format' });
  const views: Record<string, Manifest3dView> = {};
  if (!isObj(raw.views)) problems.push({ code: 'views' });
  else {
    for (const [k, v] of Object.entries(raw.views)) {
      const view = readView(v);
      if (view) views[k] = view;
      else problems.push({ code: 'view_image', at: k });
    }
    if (!views.top) problems.push({ code: 'top_view' });
  }
  const tables: Record<string, Manifest3dTable> = {};
  if (!isObj(raw.tables)) problems.push({ code: 'tables' });
  else {
    for (const [k, v] of Object.entries(raw.tables)) {
      const t = readTable(v);
      if (t) tables[k] = t;
      else problems.push({ code: 'table_at', at: k });
    }
  }
  const manifest: Manifest3d = {
    format: 1,
    plan_fingerprint: str(raw.plan_fingerprint) ?? '',
    views,
    sectors: (Array.isArray(raw.sectors) ? raw.sectors : []).filter((s): s is Raw => isObj(s) && !!str(s.id) && isObj(s.poly)) as unknown as Manifest3dSector[],
    tables,
    flights: (Array.isArray(raw.flights) ? raw.flights : []).filter((f): f is Raw => isObj(f) && !!str(f.from) && !!str(f.to) && !!str(f.video)) as unknown as Manifest3dFlight[],
    marks: isObj(raw.marks) ? (raw.marks as Manifest3d['marks']) : {},
  };
  for (const f of manifestFiles(manifest)) if (!PACKAGE_FILE_NAME.test(f.name)) problems.push({ code: 'file_name', at: f.name });
  return problems.length ? { ok: false, manifest: null, problems } : { ok: true, manifest, problems: [] };
}

export type ManifestFileKind = 'view' | 'seat' | 'thumb' | 'flight';

/** Fichiers cités par le fichier de scène (sans doublon) : c'est ce que le dossier du paquet doit contenir. */
export function manifestFiles(m: Manifest3d): { kind: ManifestFileKind; name: string }[] {
  const out = new Map<string, ManifestFileKind>();
  const add = (kind: ManifestFileKind, name: string | undefined) => { if (name && !out.has(name)) out.set(name, kind); };
  for (const v of Object.values(m.views)) { add('view', v.image); add('view', v.light); }
  for (const t of Object.values(m.tables)) { add('seat', t.seat?.image); add('thumb', t.thumb); }
  for (const f of m.flights) add('flight', f.video);
  return [...out].map(([name, kind]) => ({ kind, name }));
}

/** Numéro affiché d'une table du plan (même règle que `tableNumber` de `src/vip/lib/plan.ts`). */
function planNumber(t: { number?: unknown; name?: unknown }): string {
  if (typeof t.number === 'string' && t.number.trim()) return t.number.trim();
  const n = typeof t.name === 'string' ? t.name.trim() : '';
  const m = n.match(/^(?:table|mesa)\s+(.+)$/i);
  return m ? m[1] : n;
}

export interface ManifestConversion {
  manifest: Manifest3d;
  /** Deux tables du plan portent ce numéro : le passage aux ids est impossible. */
  duplicateNumbers: string[];
  /** Numéros du paquet absents du plan. */
  unknownNumbers: string[];
  /** Tables du plan sans entrée dans le paquet. */
  missingTables: PlanDiffTable[];
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Passe les clés de `tables` du NUMÉRO (export de Blender) à l'ID du plan 2D, et réécrit les références aux tables
 * (`flights[].to = seat:<n>`, `seat.tags[].table`). Une clé qui est déjà un id du plan est gardée. Ne lève jamais : les
 * écarts sont rendus (numéros en double, inconnus, tables oubliées) et la clé inconnue reste telle quelle.
 */
export function manifestToTableIds(m: Manifest3d, layout: unknown): ManifestConversion {
  const rawTables = isObj(layout) && Array.isArray(layout.tables) ? (layout.tables.filter(isObj) as Raw[]) : [];
  const ids = new Set(geometryTables(layout).map((t) => t.id));
  const byNumber = new Map<string, string[]>();
  for (const t of rawTables) {
    const id = typeof t.id === 'string' ? t.id.toLowerCase() : '';
    if (!ids.has(id)) continue;
    const n = norm(planNumber(t));
    if (!n) continue;
    byNumber.set(n, [...(byNumber.get(n) ?? []), id]);
  }
  const duplicateNumbers: string[] = [];
  const unknownNumbers: string[] = [];
  const keyToId = new Map<string, string>();
  for (const key of Object.keys(m.tables)) {
    if (ids.has(key.toLowerCase())) { keyToId.set(key, key.toLowerCase()); continue; }
    const found = byNumber.get(norm(key)) ?? [];
    if (found.length === 1) keyToId.set(key, found[0]);
    else if (found.length > 1) duplicateNumbers.push(key);
    else unknownNumbers.push(key);
  }
  const mapKey = (key: string) => keyToId.get(key) ?? key;
  const tables: Record<string, Manifest3dTable> = {};
  for (const [key, t] of Object.entries(m.tables)) {
    tables[mapKey(key)] = t.seat?.tags
      ? { ...t, seat: { ...t.seat, tags: t.seat.tags.map((tag) => ({ ...tag, table: mapKey(tag.table) })) } }
      : t;
  }
  const flights = m.flights.map((f) => (f.to.startsWith('seat:') ? { ...f, to: `seat:${mapKey(f.to.slice(5))}` } : f))
    .map((f) => (f.from.startsWith('seat:') ? { ...f, from: `seat:${mapKey(f.from.slice(5))}` } : f));
  const placed = new Set(Object.keys(tables));
  const missingTables = geometryTables(layout).filter((t) => !placed.has(t.id)).map((t) => ({ id: t.id, label: t.label }));
  return { manifest: { ...m, tables, flights }, duplicateNumbers, unknownNumbers, missingTables };
}

/**
 * Contrôle d'un fichier de scène (clés = ids) contre le plan visé : mêmes codes et mêmes niveaux que la base, sans les
 * fichiers (`files`, `weight`), que seule la base peut voir. `planFingerprint` : celle du plan vivant, lue en base ;
 * par défaut, le miroir.
 */
export function checkManifest(m: Manifest3d, layout: unknown, planFingerprint: string = planGeometryFingerprint(layout)): Vip3dCheck[] {
  const plan = geometryTables(layout);
  const ids = new Set(plan.map((t) => t.id));
  const label = (t: { id: string; label: string }): PlanDiffTable => ({ id: t.id, label: t.label });
  const notPlaced = plan.filter((t) => !m.tables[t.id]?.at?.top).map(label);
  const unknown = Object.keys(m.tables).filter((k) => !ids.has(k)).sort();
  const noSeat = plan.filter((t) => !m.tables[t.id]?.seat?.image).map(label);
  const formatOk = m.format === 1 && !!m.views.top?.image;
  return [
    { code: 'format', level: formatOk ? 'ok' : 'error' },
    { code: 'tables_placed', level: notPlaced.length ? 'error' : 'ok', tables: notPlaced },
    { code: 'tables_unknown', level: unknown.length ? 'error' : 'ok', keys: unknown },
    m.plan_fingerprint === planFingerprint
      ? { code: 'fingerprint', level: 'ok' }
      : { code: 'fingerprint', level: 'error', expected: planFingerprint, got: m.plan_fingerprint || null },
    { code: 'seat_missing', level: noSeat.length ? 'warning' : 'ok', tables: noSeat },
  ];
}

/** Un rapport de contrôle laisse-t-il enregistrer le paquet ? (aucune ligne `error`.) */
export function checksPass(checks: readonly Vip3dCheck[]): boolean {
  return checks.every((c) => c.level !== 'error');
}
