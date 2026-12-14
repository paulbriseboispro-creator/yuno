/**
 * Règles pures de Pros › Plans 3D (lot D) : état d'une demande, 3D en ligne, portée d'un compte, export du plan 2D en
 * .zip, et pré-contrôle À L'ÉCRAN d'un dossier déposé (mêmes codes que la base, qui reste juge à l'enregistrement).
 * Aucun appel réseau ici : testé par src/admin/pros/__tests__/plans3d.test.ts.
 */
import { strToU8, zipSync } from 'fflate';
import { tableNumber, toPlanV2 } from '@/vip/lib/plan';
import type { Tone } from '@/admin/ui/tone';
import { planGeometryFingerprint } from '@/vip/plan3d/fingerprint';
import {
  checkManifest, manifestFiles, manifestToTableIds, PACKAGE_FILE_NAME, PACKAGE_WEIGHT_HINTS, readManifest,
  type ManifestFileKind, type ManifestProblem,
} from '@/vip/plan3d/manifest';
import type {
  AdminVip3dRequestRow, Manifest3d, PlanGeometryDiff, Vip3dCheck, Vip3dDisabledReason, Vip3dPackageStatus, Vip3dRequestStatus,
} from '@/vip/plan3d/types';

// ── État d'une demande ────────────────────────────────────────────────────────────────────────────────────────────────
/** Ordre des filtres de la liste (maquette a1), « refusées » à la fin : leur mot n'est pas encore validé (Q5). */
export const REQUEST_FILTERS = ['all', 'to_contact', 'in_progress', 'delivered', 'cancelled', 'refused'] as const;
export type RequestFilter = (typeof REQUEST_FILTERS)[number];

/** À contacter = l'attention (rouge Yuno) ; en fabrication = en cours ; livrée = vert. */
export const REQUEST_TONE: Record<Vip3dRequestStatus, Tone> = {
  to_contact: 'accent', in_progress: 'warning', delivered: 'positive', refused: 'neutral', cancelled: 'neutral',
};

export const isOpenRequest = (s: Vip3dRequestStatus) => s === 'to_contact' || s === 'in_progress';

export function countByFilter(rows: readonly Pick<AdminVip3dRequestRow, 'status'>[]): Record<RequestFilter, number> {
  const out = Object.fromEntries(REQUEST_FILTERS.map((f) => [f, 0])) as Record<RequestFilter, number>;
  out.all = rows.length;
  for (const r of rows) out[r.status] += 1;
  return out;
}

export function filterRows<T extends Pick<AdminVip3dRequestRow, 'status'>>(rows: readonly T[], f: RequestFilter): T[] {
  return f === 'all' ? [...rows] : rows.filter((r) => r.status === f);
}

export function readFilter(v: string | null): RequestFilter {
  return (REQUEST_FILTERS as readonly string[]).includes(v ?? '') ? (v as RequestFilter) : 'all';
}

/** Attente courte, comme la maquette : « il y a 2 h » le jour même, puis « 3 j ». Pur (`now` en paramètre). */
export function waitShort(iso: string, lang: string, now: number = Date.now()): string {
  const ms = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(ms / 60_000);
  const h = Math.floor(min / 60);
  const d = Math.floor(h / 24);
  const L = lang === 'fr' ? { min: (n: number) => `il y a ${n} min`, h: (n: number) => `il y a ${n} h`, d: (n: number) => `${n} j` }
    : lang === 'es' ? { min: (n: number) => `hace ${n} min`, h: (n: number) => `hace ${n} h`, d: (n: number) => `${n} d` }
      : { min: (n: number) => `${n} min ago`, h: (n: number) => `${n} h ago`, d: (n: number) => `${n} d` };
  return d >= 1 ? L.d(d) : h >= 1 ? L.h(h) : L.min(Math.max(1, min));
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Date courte de la maquette : « 20/12 » ; avec l'heure : « 20/12 16:02 ». Heure locale du navigateur. */
export function ddmm(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  return withTime ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}` : day;
}
export const hhmm = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** L'attente d'une demande ouverte compte depuis son envoi ; une demande close n'attend plus (null). */
export function waitingSince(r: Pick<AdminVip3dRequestRow, 'status' | 'created_at'>): string | null {
  return isOpenRequest(r.status) ? r.created_at : null;
}

// ── 3D en ligne ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type OnlineState = 'live' | 'plan_changed' | 'yuno' | 'none';

/** Ce que voient les clients de ce pro aujourd'hui. */
export function onlineState(status: Vip3dPackageStatus | null | undefined, reason?: Vip3dDisabledReason | null): OnlineState {
  if (status === 'active') return 'live';
  if (status === 'outdated') return reason === 'yuno' ? 'yuno' : 'plan_changed';
  return 'none';
}

export const ONLINE_TONE: Record<OnlineState, Tone> = { live: 'positive', plan_changed: 'warning', yuno: 'neutral', none: 'neutral' };

// ── Portée ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `venue:<id>` → club ; `org:<uuid>` → organisateur. Sert le dossier du paquet dans le seau. */
export function scopeOfKey(key: string): { venueId: string | null; organizerUserId: string | null } {
  const at = key.indexOf(':');
  const kind = key.slice(0, at);
  const ref = key.slice(at + 1);
  if (at <= 0 || !ref) return { venueId: null, organizerUserId: null };
  return kind === 'venue' ? { venueId: ref, organizerUserId: null } : kind === 'org' ? { venueId: null, organizerUserId: ref } : { venueId: null, organizerUserId: null };
}

/** Résumé court d'un écart de géométrie : « table 10 ajoutée, table 4 déplacée, mur modifié » (mots fournis par l'écran). */
export function diffParts(d: PlanGeometryDiff | null | undefined): { kind: 'added' | 'removed' | 'moved' | 'rotated' | 'resized' | 'walls' | 'elements'; labels: string[] }[] {
  if (!d?.changed) return [];
  const out: ReturnType<typeof diffParts> = [];
  for (const kind of ['added', 'removed', 'moved', 'rotated', 'resized'] as const) {
    const list = d.tables[kind];
    if (list.length) out.push({ kind, labels: list.map((t) => t.label || t.id.slice(0, 8)) });
  }
  if (d.walls.added || d.walls.removed) out.push({ kind: 'walls', labels: [] });
  const el = [...d.elements.added, ...d.elements.removed, ...d.elements.moved];
  if (el.length) out.push({ kind: 'elements', labels: [...new Set(el)] });
  return out;
}

/** Empreinte courte, lisible à l'œil : « a91f…3c2e ». */
export function shortFingerprint(fp: string | null | undefined): string {
  const hex = (fp ?? '').replace(/^sha256:/, '');
  return hex.length > 10 ? `${hex.slice(0, 4)}…${hex.slice(-4)}` : hex || '—';
}

// ── Export du plan 2D (.zip) ──────────────────────────────────────────────────────────────────────────────────────────
export interface PlanExportInput {
  /** Le plan à reproduire : le plan vivant (celui contre lequel la livraison sera contrôlée). */
  layout: unknown;
  fingerprint: string;
  account: { key: string; name: string | null };
  requestId: string;
  planUpdatedAt?: string | null;
  /** Image de fond du plan, déjà téléchargée (facultative). */
  background?: { name: string; bytes: Uint8Array } | null;
  now?: Date;
}

/** Fichier de base pour Blender : plan v2 complet, une ligne par table (numéro ↔ id), empreinte, image de fond. */
export function buildPlanExportFiles(input: PlanExportInput): Record<string, Uint8Array> {
  const plan = toPlanV2(input.layout);
  const tables = plan.tables.map((t) => ({
    id: t.id, number: tableNumber(t), name: t.name, zone: t.zoneName ?? null,
    x: t.x, y: t.y, width: t.width, height: t.height, rotation: t.rotation ?? 0, shape: t.shape ?? 'rect',
  }));
  const doc = {
    format: 'yuno-plan-2d',
    version: 2,
    exported_at: (input.now ?? new Date()).toISOString(),
    account: input.account,
    request_id: input.requestId,
    plan_updated_at: input.planUpdatedAt ?? null,
    plan_fingerprint: input.fingerprint,
    // Les numéros servent de clés dans `manifest.json` ; la livraison les ramène aux ids ci-dessous.
    tables,
    plan,
  };
  const csv = ['number;id;name;zone', ...tables.map((t) => [t.number, t.id, t.name, t.zone ?? ''].map((v) => String(v).replace(/;/g, ',')).join(';'))].join('\n');
  const files: Record<string, Uint8Array> = {
    'plan.json': strToU8(`${JSON.stringify(doc, null, 2)}\n`),
    'tables.csv': strToU8(`${csv}\n`),
    'fingerprint.txt': strToU8(`${input.fingerprint}\n`),
  };
  if (input.background) files[input.background.name] = input.background.bytes;
  return files;
}

export function buildPlanZip(input: PlanExportInput): Uint8Array {
  return zipSync(buildPlanExportFiles(input), { level: 6 });
}

/** Nom du .zip : « plan-3d-casanova-20261220.zip ». */
export function planZipName(name: string | null, now = new Date()): string {
  const slug = (name ?? 'plan').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'plan';
  const d = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `plan-3d-${slug}-${d}.zip`;
}

// ── Pré-contrôle d'un dossier déposé ──────────────────────────────────────────────────────────────────────────────────
export interface DroppedFile { name: string; size: number }

export interface LocalCheck {
  /** null : le fichier de scène est illisible (problèmes ci-dessous), rien d'autre n'est contrôlé. */
  manifest: Manifest3d | null;
  problems: { code: ManifestProblem | 'no_manifest' | 'manifest_json' | 'duplicate_numbers'; at?: string }[];
  /** Mêmes codes que la base (`format`, `files`, `tables_placed`, `tables_unknown`, `fingerprint`, `seat_missing`, `weight`). */
  checks: Vip3dCheck[];
  /** Fichiers à téléverser (cités par le fichier de scène ET présents dans le dossier). */
  upload: { name: string; kind: ManifestFileKind }[];
  bytesTotal: number;
  /** Poids de la vue de haut et de la plus lourde vue assise (ligne « Poids » de la maquette). */
  topBytes: number;
  seatMax: number;
}

const HINT: Record<ManifestFileKind, number> = { view: PACKAGE_WEIGHT_HINTS.view, thumb: PACKAGE_WEIGHT_HINTS.thumb, seat: PACKAGE_WEIGHT_HINTS.seat, flight: PACKAGE_WEIGHT_HINTS.flight };

/**
 * Pré-contrôle : lit `manifest.json`, passe les numéros de tables aux ids du plan visé (`manifestToTableIds`), puis
 * contrôle comme la base (`checkManifest`) en ajoutant ce que seul le navigateur voit avant l'envoi : fichiers cités
 * absents du dossier, poids au-dessus des repères. Une table sans vue assise est un AVERTISSEMENT (plan 2.8).
 */
export function preCheck(manifestText: string | null, files: readonly DroppedFile[], layout: unknown, planFingerprint: string = planGeometryFingerprint(layout)): LocalCheck {
  const empty: LocalCheck = { manifest: null, problems: [], checks: [], upload: [], bytesTotal: 0, topBytes: 0, seatMax: 0 };
  if (manifestText == null) return { ...empty, problems: [{ code: 'no_manifest' }] };
  let raw: unknown;
  try { raw = JSON.parse(manifestText); } catch { return { ...empty, problems: [{ code: 'manifest_json' }] }; }
  const read = readManifest(raw);
  if (!read.ok || !read.manifest) return { ...empty, problems: read.problems };
  const conv = manifestToTableIds(read.manifest, layout);
  const manifest = conv.manifest;
  const problems: LocalCheck['problems'] = conv.duplicateNumbers.map((n) => ({ code: 'duplicate_numbers' as const, at: n }));
  const byName = new Map(files.map((f) => [f.name, f]));
  const cited = manifestFiles(manifest);
  const missing = cited.filter((f) => !byName.has(f.name) || !PACKAGE_FILE_NAME.test(f.name)).map((f) => f.name).sort();
  const upload = cited.filter((f) => byName.has(f.name));
  const heavy = upload.filter((f) => (byName.get(f.name)?.size ?? 0) > HINT[f.kind])
    .map((f) => ({ name: f.name, kind: f.kind, bytes: byName.get(f.name)?.size ?? 0 }));
  const bytesTotal = upload.reduce((s, f) => s + (byName.get(f.name)?.size ?? 0), 0);
  const base = checkManifest(manifest, layout, planFingerprint);
  const at = base.findIndex((c) => c.code === 'tables_placed');
  const filesCheck: Vip3dCheck = { code: 'files', level: missing.length ? 'error' : 'ok', missing };
  const checks: Vip3dCheck[] = [...base.slice(0, at), filesCheck, ...base.slice(at)];
  checks.push({ code: 'weight', level: heavy.length || bytesTotal > PACKAGE_WEIGHT_HINTS.total ? 'warning' : 'ok', files: heavy, bytes_total: bytesTotal });
  const topBytes = byName.get(manifest.views.top?.image ?? '')?.size ?? 0;
  const seatMax = upload.filter((f) => f.kind === 'seat').reduce((m, f) => Math.max(m, byName.get(f.name)?.size ?? 0), 0);
  return { manifest, problems, checks, upload, bytesTotal, topBytes, seatMax };
}

/** Un pré-contrôle laisse-t-il envoyer ? Aucun problème de lecture, aucune ligne `error`. */
export function canUpload(c: LocalCheck): boolean {
  return !!c.manifest && c.problems.length === 0 && c.checks.every((x) => x.level !== 'error');
}

/** Type MIME d'un fichier du paquet (le seau n'accepte qu'images, vidéos, json). */
export function mimeOf(name: string, fallback?: string | null): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const map: Record<string, string> = {
    webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif',
    mp4: 'video/mp4', webm: 'video/webm', json: 'application/json',
  };
  return map[ext] ?? fallback ?? 'application/octet-stream';
}

/** Un an : un paquet est un dossier neuf, jamais réécrit. */
export const PACKAGE_CACHE_SECONDS = '31536000';
