/**
 * Règles pures de l'onglet 3D de la Console (Plan de salle). Pur, testé : aucune lecture réseau ici.
 * L'état vient de `vip_3d_state` ; ce fichier décide seulement QUEL écran de la maquette montrer (`p1` à `p4`) et
 * comment écrire l'écart de géométrie rendu par la base. La décision de couper la 3D vient toujours de la base
 * (`vip_3d_plan_impact`), jamais d'un calcul du navigateur.
 */
import type { PlanGeometryDiff, Vip3dRequest, Vip3dState, Vip3dStats } from '../types';

/**
 * Écran à montrer :
 *   none      p1  jamais demandé (ou demande annulée)
 *   refused   p1 + bandeau provisoire (D7, mot à valider)
 *   requested p2  demande envoyée, Yuno doit contacter
 *   building  p2  Yuno fabrique (passée « en fabrication », ou livrée mais pas encore en ligne)
 *   active    p3  3D en ligne
 *   cut       p4  le plan 2D a changé (club : paquet `outdated` / `plan_changed` ; organisateur : coupure de la soirée)
 *   cut_yuno  p4  coupée par Yuno (ne se réactive que par Yuno)
 */
export type Vip3dView = 'none' | 'refused' | 'requested' | 'building' | 'active' | 'cut' | 'cut_yuno';

export type Vip3dPill = 'requested' | 'active' | 'outdated' | null;

const OPEN: ReadonlyArray<Vip3dRequest['status']> = ['to_contact', 'in_progress'];

export function isRequestOpen(r: Pick<Vip3dRequest, 'status'> | null | undefined): boolean {
  return !!r && OPEN.includes(r.status);
}

export function vip3dView(state: Pick<Vip3dState, 'package' | 'request' | 'event_cut'> | null | undefined): Vip3dView {
  if (!state) return 'none';
  const pkg = state.package;
  if (state.event_cut) return 'cut';
  if (pkg?.status === 'active') return 'active';
  if (pkg?.status === 'outdated') return pkg.disabled_reason === 'yuno' ? 'cut_yuno' : 'cut';
  const r = state.request;
  if (r?.status === 'to_contact') return 'requested';
  if (r?.status === 'in_progress' || r?.status === 'delivered') return 'building';
  if (r?.status === 'refused') return 'refused';
  return 'none';
}

/** Pastille de l'onglet « 3D » (maquette : « Demandée », « Active », « À mettre à jour »). */
export function vip3dPill(view: Vip3dView): Vip3dPill {
  switch (view) {
    case 'requested':
    case 'building':
      return 'requested';
    case 'active':
      return 'active';
    case 'cut':
    case 'cut_yuno':
      return 'outdated';
    default:
      return null;
  }
}

/**
 * Le plan existe-t-il assez pour demander une 3D ? La base refuse un plan sans table (`vip_3d_plan_required`).
 */
export function canRequestWith(plan: { tables: number } | null | undefined): boolean {
  return !!plan && plan.tables > 0;
}

// ── Écart de géométrie ────────────────────────────────────────────────────────────────────────────
export type DiffKind = 'added' | 'removed' | 'moved' | 'rotated' | 'resized';

export interface DiffLine {
  /** `table` : une table ; `walls` : des murs (comptés) ; `element` : un élément (bar, DJ…). */
  subject: 'table' | 'walls' | 'element';
  kind: DiffKind;
  /** Table : son id ; élément : son type ; murs : vide. */
  ref: string;
  /** Table : son numéro ; élément : son type ; murs : le nombre. */
  label: string;
}

/** L'écart rendu par la base, une ligne par changement, dans l'ordre de la maquette (ajouts d'abord). */
export function diffLines(diff: PlanGeometryDiff | null | undefined): DiffLine[] {
  if (!diff) return [];
  const out: DiffLine[] = [];
  const t = diff.tables;
  const order: DiffKind[] = ['added', 'moved', 'rotated', 'resized', 'removed'];
  for (const kind of order) {
    for (const row of t?.[kind] ?? []) out.push({ subject: 'table', kind, ref: row.id, label: row.label });
  }
  if ((diff.walls?.added ?? 0) > 0) out.push({ subject: 'walls', kind: 'added', ref: '', label: String(diff.walls.added) });
  if ((diff.walls?.removed ?? 0) > 0) out.push({ subject: 'walls', kind: 'removed', ref: '', label: String(diff.walls.removed) });
  for (const kind of ['added', 'moved', 'removed'] as const) {
    for (const type of diff.elements?.[kind] ?? []) out.push({ subject: 'element', kind, ref: type, label: type });
  }
  return out;
}

/** Morceaux de la phrase de la fenêtre de confirmation (`p5`) : « déplacez la table 4 », « ajoutez la table 10 »… */
export interface DiffPhrase {
  key: string;
  /** Numéros (tables) ou types (éléments) concernés. */
  items: string[];
}

export function diffPhrases(diff: PlanGeometryDiff | null | undefined, maxPerKind = 3): DiffPhrase[] {
  if (!diff) return [];
  const out: DiffPhrase[] = [];
  for (const kind of ['moved', 'added', 'removed', 'rotated', 'resized'] as const) {
    const rows = diff.tables?.[kind] ?? [];
    if (!rows.length) continue;
    const labels = rows.map((r) => r.label);
    const shown = labels.slice(0, maxPerKind);
    if (labels.length > maxPerKind) shown.push('…');
    out.push({ key: rows.length === 1 ? `vip.plan3d.phrase.${kind}` : `vip.plan3d.phrase.${kind}Many`, items: shown });
  }
  if ((diff.walls?.added ?? 0) + (diff.walls?.removed ?? 0) > 0) out.push({ key: 'vip.plan3d.phrase.walls', items: [] });
  const els = [...(diff.elements?.added ?? []), ...(diff.elements?.moved ?? []), ...(diff.elements?.removed ?? [])];
  if (els.length) out.push({ key: 'vip.plan3d.phrase.elements', items: [...new Set(els)] });
  return out;
}

// ── Erreurs ───────────────────────────────────────────────────────────────────────────────────────
/**
 * Clé du message d'une erreur d'une RPC 3D. `code` = `vip3dErrorCode(e)` ; `message` = le texte brut, pour reconnaître
 * l'aperçu démo (transaction en lecture seule côté serveur, ou garde du navigateur `read_only_preview`).
 */
export function vip3dErrorKey(code: string, message?: string | null): string {
  if (/read[-_ ]only/i.test(message ?? '')) return 'vip.plan3d.err.preview';
  switch (code) {
    case 'support_session_forbidden':
      return 'vip.plan3d.err.support';
    case 'vip_3d_request_open':
      return 'vip.plan3d.err.requestOpen';
    case 'vip_3d_plan_required':
      return 'vip.plan3d.err.planRequired';
    case 'vip_3d_plan_differs':
      return 'vip.plan3d.err.planDiffers';
    case 'vip_3d_contact_required':
      return 'vip.plan3d.ask.contactMissing';
    case 'not_allowed':
      return 'vip.err.not_allowed';
    case 'network':
      return 'vip.err.network';
    default:
      return 'vip.err.generic';
  }
}

/** Le contact suffit-il à la base ? (un nom, et un téléphone OU un e-mail). */
export function contactReady(c: { name?: string | null; phone?: string | null; email?: string | null } | null | undefined): boolean {
  if (!c) return false;
  const name = (c.name ?? '').trim();
  const phone = (c.phone ?? '').replace(/[^\d]/g, '');
  const email = (c.email ?? '').trim();
  return name.length > 0 && name.length <= 120 && (phone.length >= 6 || /.+@.+\..+/.test(email));
}

/** « Álex García » → « Álex » (ligne « par … » de la demande). */
export function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}

/**
 * La ligne « Vue en 3D » de l'écran p3 (la maquette dit « Vu par N clients · M tables choisies ») : des VISITES, des
 * tables choisies et des réservations (`vip_3d_stats`, lot F). `null` = pas de ligne : fonction absente ou en erreur
 * (migration pas appliquée), mesure pas commencée (`since` NULL). Jamais un zéro inventé.
 */
export interface StatsPart { key: string; n: number }

export function statsParts(stats: Vip3dStats | null | undefined): StatsPart[] | null {
  if (!stats || !stats.since) return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
  const opened = n(stats.opened), chosen = n(stats.chosen), reserved = n(stats.reserved);
  if (opened === null || chosen === null || reserved === null) return null;
  // Zéro a sa forme : singulier en français (« 0 réservée »), pluriel en anglais et en espagnol.
  const part = (base: string, v: number): StatsPart => ({ key: `vip.plan3d.stats.${base}${v === 1 ? 'One' : v === 0 ? 'Zero' : ''}`, n: v });
  return [part('opened', opened), part('chosen', chosen), part('reserved', reserved)];
}

/**
 * La soirée montrée par l'aperçu en direct (club) : la prochaine soirée pas encore finie qui a des tables ouvertes,
 * la plus proche d'abord. Fin = `end_at`, sinon début + 8 h (règle des autres écrans). `null` : aucune.
 */
export function previewEventOf<E extends { id: string; startAt: string; endAt: string | null; tablesEnabled: boolean }>(events: readonly E[], now = Date.now()): E | null {
  const end = (e: E) => (e.endAt ? new Date(e.endAt).getTime() : new Date(e.startAt).getTime() + 8 * 3600_000);
  return [...events].filter((e) => e.tablesEnabled && end(e) > now).sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())[0] ?? null;
}
