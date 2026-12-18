/**
 * Navigation du calque 3D : UNE règle pour toutes les salles (audit du 18/12, C3 et C4). Pure, testée.
 *
 *   salle ──toucher une table ou une zone──▶ zone ──toucher une table (ou une carte de prix)──▶ table
 *   table ──retour──▶ zone ──retour──▶ salle ──retour──▶ fermer
 *
 * Un toucher dans la salle n'ouvre JAMAIS une table : il s'arrête sur sa zone (vue rapprochée livrée, sinon zoom calculé
 * sur la vue de haut). Une table qui n'est pas libre ne s'ouvre JAMAIS (D12), d'où qu'on vienne : toucher, liste, lien
 * partagé, retour du paiement, flèches, étiquettes de la vue assise. Le refus dit pourquoi ; l'écran affiche le message
 * court existant et reste où il est.
 *
 * Le club place lui-même (D10, `clientPicks` faux) : même règle. Dans la zone, toucher une table ou une carte de prix
 * ouvre la vue de sa CATÉGORIE (la table représentative de `zoneStates`, sans numéro) ; l'état « table » porte alors la
 * catégorie.
 */
import { catFull, catTableIds, freeIn, type Model3d } from './model';
import { zoneStates, type Table3dContext, type Table3dInfo } from './tableStates';

export type Nav =
  | { at: 'room' }
  | { at: 'zone'; zone: string }
  | { at: 'table'; zone: string; table: string; cat: string | null };

/** D'où vient une ouverture de table directe (hors toucher sur le plan). */
export type OpenVia = 'list' | 'link' | 'resume' | 'arrow' | 'tag' | 'chip';

export type NavEvent =
  | { type: 'tapTable'; table: string }
  | { type: 'tapZone'; zone: string }
  | { type: 'tapCat'; cat: string }
  | { type: 'open'; table: string; via: OpenVia }
  | { type: 'back' };

export type RefusalReason = 'taken' | 'blocked' | 'too_small' | 'full' | 'none_big';

export interface Refusal {
  reason: RefusalReason;
  table?: string;
  cat?: string;
}

export interface NavResult {
  nav: Nav;
  refused?: Refusal;
  /** Retour depuis la salle : fermer le calque. */
  close?: boolean;
}

export const ROOM: Nav = { at: 'room' };

export interface NavInput {
  model: Model3d;
  states: Map<string, Table3dInfo>;
  ctx: Table3dContext;
}

const sectorOfTable = (model: Model3d, id: string) => model.tables.get(id)?.sectorId ?? null;
const sectorOfCat = (model: Model3d, cat: string) => model.sectors.find((s) => s.catIds.includes(cat))?.id ?? null;

/** Pourquoi une table ne s'ouvre pas (null : elle s'ouvre). */
export function tableRefusal(states: Map<string, Table3dInfo>, id: string): RefusalReason | null {
  const st = states.get(id)?.state ?? 'taken';
  if (st === 'free') return null;
  if (st === 'blocked') return 'blocked';
  if (st === 'too_small') return 'too_small';
  if (st === 'category_full') return 'full';
  return 'taken';
}

/**
 * La table que montre une catégorie quand le club place lui-même (D10). Règle de Paul (11/12) : le paquet peut n'avoir
 * qu'UNE vue (et un vol) par prix. On prend donc d'abord une table de la catégorie qui a sa vue assise (libre de
 * préférence), sinon la table du milieu de `zoneStates` (paquet à une vue par table).
 */
function viewTableOfCat(input: NavInput, cat: string): string | null {
  const { model, ctx, states } = input;
  const withSeat = catTableIds(model, cat).filter((id) => model.tables.get(id)?.hasSeat);
  if (withSeat.length) return freeIn(withSeat, states)[0] ?? withSeat[0];
  const z = zoneStates(model.order.map((id) => model.tables.get(id)!.plan), ctx).find((x) => x.zoneId === cat);
  return z?.viewTableId ?? null;
}

/** Ouvre la vue d'une table (choisie) ou d'une catégorie (D10). */
function openTable(input: NavInput, table: string, from: Nav): NavResult {
  const { model, states } = input;
  const info = model.tables.get(table);
  if (!info) return { nav: from };
  const zone = info.sectorId;
  if (!zone) return { nav: from };
  if (!model.clientPicks) return openCat(input, info.catId, from);
  const why = tableRefusal(states, table);
  if (why) return { nav: from, refused: { reason: why, table, cat: info.catId ?? undefined } };
  return { nav: { at: 'table', zone, table, cat: info.catId } };
}

function openCat(input: NavInput, cat: string | null, from: Nav): NavResult {
  const { model, states } = input;
  if (!cat) return { nav: from };
  const zone = sectorOfCat(model, cat);
  if (!zone) return { nav: from };
  if (catFull(model, cat, states)) return { nav: from, refused: { reason: 'full', cat } };
  const table = model.clientPicks ? freeIn(catTableIds(model, cat), states)[0] : viewTableOfCat(input, cat);
  if (!table) return { nav: from, refused: { reason: 'none_big', cat } };
  return { nav: { at: 'table', zone, table, cat } };
}

export function navStep(input: NavInput, nav: Nav, ev: NavEvent): NavResult {
  const { model } = input;
  if (ev.type === 'back') {
    if (nav.at === 'table') return { nav: { at: 'zone', zone: nav.zone } };
    if (nav.at === 'zone') return { nav: ROOM };
    return { nav, close: true };
  }
  if (ev.type === 'open') {
    const r = openTable(input, ev.table, nav);
    if (!r.refused || nav.at === 'table') return r;
    // Refusée : un lien partagé reste sur la salle ; la liste et le retour du paiement s'arrêtent sur la zone de la table.
    const zone = sectorOfTable(model, ev.table);
    if (ev.via === 'link' || !zone) return { ...r, nav: nav.at === 'zone' ? nav : ROOM };
    return { ...r, nav: { at: 'zone', zone } };
  }
  if (nav.at === 'room') {
    const zone = ev.type === 'tapTable' ? sectorOfTable(model, ev.table) : ev.type === 'tapZone' ? ev.zone : sectorOfCat(model, ev.cat);
    if (!zone || !model.sectors.some((s) => s.id === zone)) return { nav };
    return { nav: { at: 'zone', zone } };
  }
  if (nav.at === 'zone') {
    if (ev.type === 'tapZone') return ev.zone === nav.zone || !model.sectors.some((s) => s.id === ev.zone) ? { nav } : { nav: { at: 'zone', zone: ev.zone } };
    if (ev.type === 'tapCat') return sectorOfCat(model, ev.cat) === nav.zone ? openCat(input, ev.cat, nav) : { nav };
    // Une table d'une autre zone est neutre dans cette vue (C7) : un toucher dessus ne fait rien.
    if (sectorOfTable(model, ev.table) !== nav.zone) return { nav };
    return openTable(input, ev.table, nav);
  }
  // Vue d'une table : le plan n'est pas touchable (seules les flèches, étiquettes et puces ouvrent, par `open`).
  return { nav };
}
