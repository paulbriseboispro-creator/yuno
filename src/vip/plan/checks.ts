/**
 * Contrôles de l'éditeur du plan (purs, testés) :
 * - `planIssues` : ce qui empêche d'enregistrer (numéro vide ou en double, table sans catégorie, plafonds) et ce qui
 *   mérite un coup d'œil (tables qui se chevauchent). La base revérifie la forme (vip_plan_check) et les gardes de
 *   `venue_floor_plans` (table vendue retirée, plafond d'une formule).
 * - `planDiff` : ce qu'un enregistrement change pour la vente (tables ajoutées, retirées, renumérotées, changées de
 *   catégorie) — résumé de la double validation.
 * - `heldTables` : les tables qu'une réservation vivante tient (jamais supprimables).
 */
import { PLAN_LIMITS, tableNumber } from '../lib/plan';
import type { PlanTable, PlanV2 } from '../lib/types';
import { boxesIntersect } from './geometry';
import { duplicateNumbers, numberKey } from './numbers';

export type PlanIssueCode =
  | 'empty_number' | 'duplicate_number' | 'no_category' | 'too_many_tables' | 'too_many_walls' | 'too_many_elements'
  | 'too_many_labels' | 'overlap';

export interface PlanIssue {
  code: PlanIssueCode;
  /** `block` empêche d'enregistrer ; `warn` se signale seulement. */
  severity: 'block' | 'warn';
  tableIds: string[];
  /** Numéros concernés, dans l'ordre du plan (pour le message). */
  numbers: string[];
}

export function planIssues(plan: PlanV2, categoryIds: Iterable<string>): PlanIssue[] {
  const cats = new Set(categoryIds);
  const issues: PlanIssue[] = [];
  const num = (t: PlanTable) => tableNumber(t);

  const empty = plan.tables.filter((t) => !numberKey(num(t)));
  if (empty.length) issues.push({ code: 'empty_number', severity: 'block', tableIds: empty.map((t) => t.id), numbers: [] });

  const dup = duplicateNumbers(plan.tables.map(num));
  if (dup.size) {
    const tabs = plan.tables.filter((t) => dup.has(numberKey(num(t))));
    issues.push({ code: 'duplicate_number', severity: 'block', tableIds: tabs.map((t) => t.id), numbers: [...new Set(tabs.map(num))] });
  }

  const noCat = plan.tables.filter((t) => !t.zoneId || !cats.has(t.zoneId));
  if (noCat.length) issues.push({ code: 'no_category', severity: 'block', tableIds: noCat.map((t) => t.id), numbers: noCat.map(num) });

  if (plan.tables.length > PLAN_LIMITS.tables) issues.push({ code: 'too_many_tables', severity: 'block', tableIds: [], numbers: [String(PLAN_LIMITS.tables)] });
  if (plan.walls.length > PLAN_LIMITS.walls) issues.push({ code: 'too_many_walls', severity: 'block', tableIds: [], numbers: [String(PLAN_LIMITS.walls)] });
  if (plan.elements.length > PLAN_LIMITS.elements) issues.push({ code: 'too_many_elements', severity: 'block', tableIds: [], numbers: [String(PLAN_LIMITS.elements)] });
  if (plan.labels.length > PLAN_LIMITS.labels) issues.push({ code: 'too_many_labels', severity: 'block', tableIds: [], numbers: [String(PLAN_LIMITS.labels)] });

  // Chevauchement : deux tables dont les boîtes se recouvrent de plus d'un tiers de la plus petite.
  const over = new Set<string>();
  const ts = plan.tables;
  for (let i = 0; i < ts.length; i++) {
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i]; const b = ts[j];
      if (!boxesIntersect(a, b)) continue;
      const ix = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const iy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      const small = Math.min(a.width * a.height, b.width * b.height);
      if (small > 0 && (ix * iy) / small > 0.34) { over.add(a.id); over.add(b.id); }
    }
  }
  if (over.size) {
    const tabs = ts.filter((t) => over.has(t.id));
    issues.push({ code: 'overlap', severity: 'warn', tableIds: tabs.map((t) => t.id), numbers: tabs.map(num) });
  }
  return issues;
}

export const blockingIssues = (issues: PlanIssue[]) => issues.filter((i) => i.severity === 'block');

export interface PlanDiff {
  added: string[];
  removed: string[];
  renumbered: { from: string; to: string }[];
  recategorized: { id: string; number: string; from: string | null; to: string | null }[];
  moved: number;
  drawingChanged: boolean;
  /** Seuls des déplacements / du dessin : rien ne change pour la vente. */
  salesNeutral: boolean;
}

/** Ce que l'enregistrement change, du point de vue de la vente (numéros affichés). */
export function planDiff(before: PlanV2, after: PlanV2, categoryName: (zoneId: string | undefined) => string | null = (z) => z ?? null): PlanDiff {
  const prev = new Map(before.tables.map((t) => [t.id, t]));
  const next = new Map(after.tables.map((t) => [t.id, t]));
  const added = after.tables.filter((t) => !prev.has(t.id)).map((t) => tableNumber(t));
  const removed = before.tables.filter((t) => !next.has(t.id)).map((t) => tableNumber(t));
  const renumbered: PlanDiff['renumbered'] = [];
  const recategorized: PlanDiff['recategorized'] = [];
  let moved = 0;
  for (const t of after.tables) {
    const o = prev.get(t.id);
    if (!o) continue;
    if (numberKey(tableNumber(o)) !== numberKey(tableNumber(t))) renumbered.push({ from: tableNumber(o), to: tableNumber(t) });
    if ((o.zoneId ?? null) !== (t.zoneId ?? null)) recategorized.push({ id: t.id, number: tableNumber(t), from: categoryName(o.zoneId), to: categoryName(t.zoneId) });
    if (o.x !== t.x || o.y !== t.y || o.width !== t.width || o.height !== t.height || (o.rotation ?? 0) !== (t.rotation ?? 0) || o.shape !== t.shape) moved++;
  }
  const blockedChanged = after.tables.some((t) => { const o = prev.get(t.id); return !!o && !!o.blocked !== !!t.blocked; });
  const drawingChanged = JSON.stringify([before.walls, before.elements, before.labels, before.background, before.bgOffset, before.bgScale])
    !== JSON.stringify([after.walls, after.elements, after.labels, after.background, after.bgOffset, after.bgScale]);
  return {
    added, removed, renumbered, recategorized, moved, drawingChanged,
    salesNeutral: !added.length && !removed.length && !renumbered.length && !recategorized.length && !blockedChanged,
  };
}

/** Une réservation qui tient (ou demande) une table, ramenée à ce que l'éditeur affiche. */
export interface HeldReservation {
  tableId: string;
  guestName: string | null;
  eventTitle: string | null;
  eventStart: string | null;
}

/** Tables tenues par une réservation vivante, indexées par id. */
export function heldTables(rows: HeldReservation[]): Map<string, HeldReservation[]> {
  const m = new Map<string, HeldReservation[]>();
  for (const r of rows) {
    const list = m.get(r.tableId) ?? [];
    list.push(r);
    m.set(r.tableId, list);
  }
  return m;
}

/** « table_has_reservation:<id> » (garde de la base) → l'id de la table, sinon null. */
export function heldTableFromError(message: string | null | undefined): string | null {
  const m = (message ?? '').match(/table_has_reservation:\s*([0-9a-f-]{36})/i);
  return m ? m[1] : null;
}

/** « vip_plan_invalid:duplicate_table » → « duplicate_table », sinon null. */
export function planInvalidReason(message: string | null | undefined): string | null {
  const m = (message ?? '').match(/vip_plan_invalid:([a-z_]+)/);
  return m ? m[1] : null;
}
