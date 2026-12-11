/**
 * Règles pures de la Vue d'ensemble VIP (testées) : la soirée mise en avant, « À traiter » (chaque ligne mène à la
 * bonne page, déjà filtrée) et le pas à pas d'un compte qui démarre. Aucun chiffre n'est calculé ici : tout vient de
 * vip_overview / vip_tonight ; on ne fait que choisir quoi dire et où mener.
 */
import type { VipPage } from '../lib/routes';
import type { VipFigures, VipOverviewEvent } from '../lib/types';

/** Soirée en cours d'abord, sinon la prochaine (vip_overview rend déjà les soirées à venir, la plus proche en tête). */
export function featuredEvent(events: VipOverviewEvent[] | null | undefined): VipOverviewEvent | null {
  if (!events?.length) return null;
  return events.find((e) => e.live) ?? [...events].sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
}

export type TodoKey =
  | 'to_place' | 'requests' | 'orders_to_review' | 'requests_open' | 'preorders' | 'tables_closed' | 'blocked'
  | 'no_plan' | 'no_categories' | 'empty_menu';

export interface TodoItem {
  key: TodoKey;
  /** Nombre affiché dans la pastille (null = pas de nombre : une étape, pas un compteur). */
  count: number | null;
  page: VipPage;
  /** Paramètres ajoutés à l'adresse (`filter=to_place`…). */
  params?: Record<string, string>;
  /** `urgent` = rouge (un client attend), `todo` = ambre, `info` = neutre. */
  tone: 'urgent' | 'todo' | 'info';
}

export interface TodoInput {
  figures: VipFigures | null;
  /** Demandes de table des clients encore à traiter (D2), lues dans vip_tonight. null = inconnu. */
  placementRequests: number | null;
  tablesEnabled: boolean | null;
  /** Une soirée existe-t-elle ? Sans soirée, rien de « soirée » n'est à traiter. */
  hasEvent: boolean;
  hasPlan: boolean | null;
  categories: number | null;
  menuItems: number | null;
}

export function buildTodo(i: TodoInput): TodoItem[] {
  const out: TodoItem[] = [];
  const f = i.figures;
  if (i.hasEvent && f) {
    if (f.to_place > 0) out.push({ key: 'to_place', count: f.to_place, page: 'reservations', params: { filter: 'to_place' }, tone: 'urgent' });
    if ((i.placementRequests ?? 0) > 0) out.push({ key: 'requests', count: i.placementRequests, page: 'reservations', params: { filter: 'requests' }, tone: 'urgent' });
    if (f.orders_to_review > 0) out.push({ key: 'orders_to_review', count: f.orders_to_review, page: 'tonight', tone: 'urgent' });
    if (f.requests_open > 0) out.push({ key: 'requests_open', count: f.requests_open, page: 'tonight', tone: 'urgent' });
    if (f.preorders > 0) out.push({ key: 'preorders', count: f.preorders, page: 'reservations', params: { filter: 'preorders' }, tone: 'todo' });
    if (f.tables_blocked > 0) out.push({ key: 'blocked', count: f.tables_blocked, page: 'plan', tone: 'info' });
  }
  if (i.hasEvent && i.tablesEnabled === false) out.push({ key: 'tables_closed', count: null, page: 'rates', tone: 'todo' });
  if (i.hasPlan === false) out.push({ key: 'no_plan', count: null, page: 'plan', tone: 'todo' });
  if (i.categories === 0) out.push({ key: 'no_categories', count: null, page: 'rates', tone: 'todo' });
  if (i.menuItems === 0) out.push({ key: 'empty_menu', count: null, page: 'menu', tone: 'info' });
  return out;
}

export type SetupStepKey = 'plan' | 'categories' | 'event_open';

export interface SetupStep {
  key: SetupStepKey;
  done: boolean;
  page: VipPage;
}

/**
 * Pas à pas honnête d'un compte qui démarre : dessiner la salle, poser ses catégories (prix, acompte), ouvrir les tables
 * d'une soirée. Rendu tant qu'une étape manque ; `null` = on ne sait pas encore (lecture en cours), l'étape n'est pas
 * cochée par défaut.
 */
export function setupSteps(i: { hasPlan: boolean | null; categories: number | null; anyEventOpen: boolean | null }): SetupStep[] {
  return [
    { key: 'plan', done: i.hasPlan === true, page: 'plan' },
    { key: 'categories', done: (i.categories ?? 0) > 0, page: 'rates' },
    { key: 'event_open', done: i.anyEventOpen === true, page: 'rates' },
  ];
}

export function setupComplete(steps: SetupStep[]): boolean {
  return steps.every((s) => s.done);
}

/** Part des tables prises (0..1), jamais au-delà de 1 ; 0 sans table. */
export function takenRatio(taken: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.max(0, Math.min(1, taken / total));
}
