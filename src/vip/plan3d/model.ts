/**
 * Modèle de la réservation en 3D côté CLIENT : ce que la page Billets et le calque montrent, tiré du paquet
 * (`get_event_vip_3d`) et des lectures d'aujourd'hui (catégories, formules, « Complet », tables prises). Pur, testé.
 *
 * Le paquet ne connaît AUCUN prix ni catégorie : seulement des secteurs (polygones) et des positions de tables. Les
 * prix, couleurs et états viennent de la base, en direct (SPEC 5.4). Règles de prix (PLAN-CONSTRUCTION § 4) :
 *   E2  l'acompte est celui de la formule (%, fixe, tout payer, ou « réglé sur place ») ;
 *   E3  prix d'une table = sa formule si elle en a une encore en vente, sinon la moins chère de sa catégorie ;
 *   E4  « par personne » = prix ÷ places, arrondi à l'euro supérieur, jamais envoyé au serveur ;
 *   E11 seules les formules vendables comptent (paiements prêts, « Complet », plafond de tables).
 */
import { isPackSoldOut, type SoldOutFlags } from '@/lib/soldOut';
import { siblingTables, table3dState, type Table3dContext, type Table3dInfo } from './tableStates';
import { zoneTablesLeft } from '@/lib/tableZoneCapacity';
import type { EventVip3d, Manifest3d, Manifest3dSeat, Manifest3dSector, Uv, Vip3dPlanTable } from './types';

// ── Entrées de la page ──────────────────────────────────────────────────────────────────────────────
export interface Zone3dInput {
  id: string;
  name: string;
  color: string;
  /** Tables annoncées pour la catégorie (`table_zones.tables_count`) : le plafond du paiement. */
  tablesCount?: number;
}

export interface Pack3dInput {
  id: string;
  zoneId: string;
  name: string;
  basePrice: number;
  baseCapacity: number;
  maxExtraPersons: number;
  deposit: number;
  depositType: 'fixed' | 'percentage';
  paymentMode?: 'online' | 'on_site';
  tablesCount: number;
  limitTables?: boolean;
}

/** Ce que la page Billets sait déjà (aucune lecture de plus que celles d'aujourd'hui, sauf la séparation prise / bloquée). */
export interface PageTablesInput {
  zones: readonly Zone3dInput[];
  /** Formules proposées (déjà filtrées par la porte « paiements prêts », comme la section d'aujourd'hui). */
  packs: readonly Pack3dInput[];
  soldOut: SoldOutFlags;
  /** Réservations actives par formule (plafond `limit_tables`). */
  reservationsByPack: Readonly<Record<string, number>>;
  /**
   * Réservations actives par catégorie, placées ou non. Avec `Zone3dInput.tablesCount`, c'est le plafond que le paiement
   * applique (`create-table-checkout`, garde de capacité de zone) : absent = pas de plafond (aperçus de la Console).
   */
  reservationsByZone?: Readonly<Record<string, number>>;
  taken: ReadonlySet<string>;
  blockedTonight: ReadonlySet<string>;
  /** La soirée a une liste d'attente (E8). */
  waitlist: boolean;
}

// ── Couleurs ────────────────────────────────────────────────────────────────────────────────────────
/** `#RRGGBB` → `"r,g,b"`. Une couleur illisible devient le gris des écrans publics. */
export function hexToRgb(hex: string | null | undefined): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return '154,154,154';
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

/**
 * Couleur d'un TEXTE posé sur fond sombre : la couleur de la catégorie, éclaircie quand elle est trop sombre pour se
 * lire (le bleu Pasillo #2E6BFF devient 120,165,255, comme dans la maquette).
 */
export function readableRgb(rgb: string): string {
  const [r, g, b] = rgb.split(',').map(Number);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  if (lum >= 0.25) return rgb;
  const k = 0.42;
  return [r, g, b].map((c) => Math.round(c + (255 - c) * k)).join(',');
}

// ── Argent ──────────────────────────────────────────────────────────────────────────────────────────
export type Deposit3d =
  | { kind: 'on_site' }
  | { kind: 'deposit'; amount: number }
  | { kind: 'full'; amount: number };

/** Ce que le client paie aujourd'hui pour une formule. Même calcul que la carte de formule d'aujourd'hui (`PackCard`). */
export function depositOf(pack: Pick<Pack3dInput, 'basePrice' | 'deposit' | 'depositType' | 'paymentMode'>): Deposit3d {
  if (pack.paymentMode === 'on_site') return { kind: 'on_site' };
  if ((pack.deposit ?? 0) > 0) {
    const amount = pack.depositType === 'percentage' ? Math.round((pack.basePrice * pack.deposit) / 100) : pack.deposit;
    if (amount < pack.basePrice) return { kind: 'deposit', amount };
  }
  return { kind: 'full', amount: pack.basePrice };
}

/** « dès 100 € / personne » : prix ÷ places, à l'euro supérieur (E4). */
export function perPerson(price: number, seats: number | null): number | null {
  if (!seats || seats <= 0 || !(price > 0)) return null;
  return Math.ceil(price / seats);
}

const LOCALES: Record<string, string> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES' };

/** Montant en euros au format de la langue, sans centimes quand il n'y en a pas (« 1 000 € », « €1,000 »). */
export function formatEur(n: number, language: string): string {
  return new Intl.NumberFormat(LOCALES[language] ?? 'fr-FR', {
    style: 'currency', currency: 'EUR', minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2,
  }).format(n).replace(/\u202f/g, '\u00a0'); // espace pleine largeur, comme la maquette (« 1 000 € »), jamais coupée
}

// ── Le modèle ───────────────────────────────────────────────────────────────────────────────────────
export interface Cat3d {
  id: string;
  name: string;
  hex: string;
  rgb: string;
  /** Couleur des textes de la catégorie (lisible sur noir). */
  txt: string;
  /** Formule la moins chère encore en vente, ou null : catégorie complète (rien à vendre). */
  packId: string | null;
  price: number | null;
  sellable: boolean;
  /** Ordre de la catégorie dans la salle (sert au tri des listes). */
  order: number;
}

export interface Sector3d {
  id: string;
  /** Nom à l'écran : celui de la catégorie quand le secteur n'en a qu'une, sinon celui du secteur. */
  name: string;
  multi: boolean;
  /** Vue rapprochée (`zoom:<id>`) si le paquet en a une. */
  zoomKey: string | null;
  catIds: string[];
  tableIds: string[];
  raw: Manifest3dSector;
}

export interface Table3d {
  id: string;
  /** Numéro affiché (« 3 »). Vide quand le club place lui-même (la base ne le rend pas). */
  number: string;
  plan: Vip3dPlanTable;
  catId: string | null;
  sectorId: string | null;
  /** Formule de CETTE table (E3), ou null si sa catégorie n'a plus rien à vendre. */
  packId: string | null;
  price: number | null;
  deposit: Deposit3d | null;
  /** Le prix est un « dès » (la table n'a pas de formule propre). */
  priceFrom: boolean;
  seats: number | null;
  hasSeat: boolean;
}

export interface Model3d {
  clientPicks: boolean;
  manifest: Manifest3d;
  cats: Map<string, Cat3d>;
  sectors: Sector3d[];
  tables: Map<string, Table3d>;
  /** Tables dans l'ordre de la salle (numéro, puis id). */
  order: string[];
  fullZoneIds: Set<string>;
  /** Places restantes par catégorie au sens du paiement (`zoneTablesLeft`) ; absente = pas de plafond. */
  zoneLeft: Map<string, number>;
  waitlist: boolean;
}

/** Numéro d'une table pour l'écran : « Table 3 » ou « Mesa 3 » ramené à « 3 ». */
export function tableNumberLabel(raw: string | undefined): string {
  const n = (raw ?? '').trim();
  const m = n.match(/^(?:table|mesa)\s+(.+)$/i);
  return m ? m[1] : n;
}

/** Point dans un polygone (fractions de l'image). */
export function inPoly(p: Uv, poly: readonly Uv[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const numCmp = (a: string, b: string) => {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && a !== '' && b !== '') return na - nb;
  return a.localeCompare(b, 'fr', { numeric: true });
};

/** Une formule encore en vente ce soir : pas « Complet », plafond de tables non atteint. */
/** Catégorie pleine au sens du paiement (`zoneTablesLeft`, source unique avec la section 2D et `create-table-checkout`). */
export function zoneCapacityReached(zoneId: string, page: Pick<PageTablesInput, 'zones' | 'reservationsByZone'>): boolean {
  return zoneTablesLeft(page.zones.find((z) => z.id === zoneId)?.tablesCount, page.reservationsByZone?.[zoneId]) === 0;
}

export function packSellable(pack: Pack3dInput, page: Pick<PageTablesInput, 'soldOut' | 'reservationsByPack'> & Partial<Pick<PageTablesInput, 'zones' | 'reservationsByZone'>>): boolean {
  if (isPackSoldOut(page.soldOut, pack.id)) return false;
  if (page.zones && zoneCapacityReached(pack.zoneId, { zones: page.zones, reservationsByZone: page.reservationsByZone })) return false;
  if (pack.limitTables && pack.tablesCount > 0 && (page.reservationsByPack[pack.id] ?? 0) >= pack.tablesCount) return false;
  return true;
}

/**
 * Une vue rapprochée est la vue de haut prise de la même caméra, objectif plus long (maquette, `topMatch`) : on passe de
 * l'une à l'autre par une similitude (échelle + translation). Toute table que le paquet ne place pas dans une vue
 * rapprochée y reçoit donc sa position calculée depuis la vue de haut, si son disque entre dans l'image : elle y porte
 * son état comme sur la vue de haut (prise = éteinte et barrée). Il faut au moins deux tables placées dans la vue.
 * Sur Casanova, le calcul retombe sur les positions de la maquette à la 4e décimale. Pur ; le manifeste n'est pas modifié.
 */
export function withZoomPositions(manifest: Manifest3d): Manifest3d {
  const top = manifest.views.top?.size;
  if (!top) return manifest;
  let tables = manifest.tables;
  for (const [key, view] of Object.entries(manifest.views)) {
    if (key === 'top' || !view?.size) continue;
    const [zw, zh] = view.size;
    const pairs = Object.values(manifest.tables).filter((t) => t.at?.top && t.at?.[key]);
    if (pairs.length < 2) continue;
    const A = pairs.map((t) => [t.at[key].c[0] * zw, t.at[key].c[1] * zh]);
    const B = pairs.map((t) => [t.at.top.c[0] * top[0], t.at.top.c[1] * top[1]]);
    const ca = [0, 1].map((i) => A.reduce((u, q) => u + q[i], 0) / A.length);
    const cb = [0, 1].map((i) => B.reduce((u, q) => u + q[i], 0) / B.length);
    let num = 0;
    let den = 0;
    A.forEach((q, k) => { const r = B[k]; num += (q[0] - ca[0]) * (r[0] - cb[0]) + (q[1] - ca[1]) * (r[1] - cb[1]); den += (r[0] - cb[0]) ** 2 + (r[1] - cb[1]) ** 2; });
    if (!(den > 0) || !(num > 0)) continue;
    const sc = num / den;
    for (const [id, t] of Object.entries(manifest.tables)) {
      if (!t.at?.top || t.at[key]) continue;
      const x = (ca[0] + (t.at.top.c[0] * top[0] - cb[0]) * sc) / zw;
      const y = (ca[1] + (t.at.top.c[1] * top[1] - cb[1]) * sc) / zh;
      const r = t.at.top.r * sc;
      if (x + r / zw <= 0 || x - r / zw >= 1 || y + r / zh <= 0 || y - r / zh >= 1) continue;
      if (tables === manifest.tables) tables = { ...manifest.tables };
      tables[id] = { ...t, at: { ...t.at, [key]: { c: [x, y], r } } };
    }
  }
  return tables === manifest.tables ? manifest : { ...manifest, tables };
}

export function buildModel(vip3d: EventVip3d, page: PageTablesInput): Model3d {
  const manifest = withZoomPositions(vip3d.manifest);
  const zonesById = new Map(page.zones.map((z) => [z.id, z]));
  const sellable = page.packs.filter((p) => packSellable(p, page));
  const cheapest = (zoneId: string) =>
    sellable.filter((p) => p.zoneId === zoneId).sort((a, b) => a.basePrice - b.basePrice)[0] ?? null;

  // Tables du paquet ET du plan, dans l'ordre de la salle.
  const planTables = vip3d.plan_tables.filter((t) => manifest.tables[t.id]?.at?.top);
  const ordered = [...planTables].sort((a, b) => numCmp(tableNumberLabel(a.number), tableNumberLabel(b.number)) || a.id.localeCompare(b.id));

  // Secteur d'une table : celui dont le polygone de la vue de haut contient son centre.
  const sectorOf = (id: string): string | null => {
    const c = manifest.tables[id]?.at?.top?.c;
    if (!c) return null;
    for (const s of manifest.sectors) if (s.poly?.top && inPoly(c, s.poly.top)) return s.id;
    return null;
  };

  const cats = new Map<string, Cat3d>();
  const tables = new Map<string, Table3d>();
  for (const t of ordered) {
    const zone = t.zone_id ? zonesById.get(t.zone_id) : undefined;
    if (zone && !cats.has(zone.id)) {
      const pack = cheapest(zone.id);
      const rgb = hexToRgb(zone.color);
      cats.set(zone.id, {
        id: zone.id, name: zone.name, hex: /^#[0-9a-f]{6}$/i.test(zone.color) ? zone.color : `rgb(${rgb})`, rgb, txt: readableRgb(rgb),
        packId: pack?.id ?? null, price: pack?.basePrice ?? null, sellable: !!pack, order: cats.size,
      });
    }
    const own = t.pack_id ? sellable.find((p) => p.id === t.pack_id && p.zoneId === t.zone_id) : undefined;
    const pack = own ?? (zone ? cheapest(zone.id) : null);
    const seats = t.capacity ? t.capacity + (t.max_extra ?? 0) : pack ? pack.baseCapacity + (pack.maxExtraPersons ?? 0) : null;
    tables.set(t.id, {
      id: t.id,
      number: tableNumberLabel(t.number),
      plan: t,
      catId: zone?.id ?? null,
      sectorId: sectorOf(t.id),
      packId: pack?.id ?? null,
      price: pack?.basePrice ?? null,
      deposit: pack ? depositOf(pack) : null,
      priceFrom: !own,
      seats,
      hasSeat: !!manifest.tables[t.id]?.seat?.image,
    });
  }

  const fullZoneIds = new Set<string>();
  for (const t of planTables) if (t.zone_id && !cats.get(t.zone_id)?.sellable) fullZoneIds.add(t.zone_id);

  const sectors: Sector3d[] = manifest.sectors
    .map((raw) => {
      const tableIds = ordered.filter((t) => sectorOf(t.id) === raw.id).map((t) => t.id);
      // Catégories du secteur, de haut en bas dans la vue de haut (le dégradé du cadre suit cet ordre).
      const yOf = (catId: string) => Math.min(...tableIds.filter((id) => tables.get(id)?.catId === catId).map((id) => manifest.tables[id].at.top.c[1]));
      const catIds = [...new Set(tableIds.map((id) => tables.get(id)?.catId).filter((c): c is string => !!c))].sort((a, b) => yOf(a) - yOf(b));
      const multi = catIds.length > 1;
      const zoomKey = raw.zoom && manifest.views[raw.zoom] ? raw.zoom : null;
      return {
        id: raw.id,
        name: multi ? (raw.name || raw.id) : (catIds[0] ? cats.get(catIds[0])?.name ?? raw.name ?? raw.id : raw.name ?? raw.id),
        multi, zoomKey, catIds, tableIds, raw,
      };
    })
    .filter((s) => s.tableIds.length > 0);

  // L'ordre d'une catégorie : celui de son secteur, puis du haut vers le bas.
  let k = 0;
  for (const s of sectors) for (const c of s.catIds) { const cat = cats.get(c); if (cat) cat.order = k++; }

  const zoneLeft = new Map<string, number>();
  for (const z of page.zones) { const left = zoneTablesLeft(z.tablesCount, page.reservationsByZone?.[z.id]); if (left != null) zoneLeft.set(z.id, left); }
  return { clientPicks: vip3d.client_picks, manifest, cats, sectors, tables, order: ordered.map((t) => t.id), fullZoneIds, zoneLeft, waitlist: page.waitlist };
}

// ── États ───────────────────────────────────────────────────────────────────────────────────────────
export function contextOf(model: Model3d, page: Pick<PageTablesInput, 'taken' | 'blockedTonight'>, guests?: number): Table3dContext {
  return { taken: page.taken, blockedTonight: page.blockedTonight, fullZoneIds: model.fullZoneIds, guestCount: guests || undefined, clientPicks: model.clientPicks };
}

export function statesOf(model: Model3d, ctx: Table3dContext): Map<string, Table3dInfo> {
  const out = new Map<string, Table3dInfo>();
  for (const id of model.order) out.set(id, table3dState(model.tables.get(id)!.plan, ctx));
  return out;
}

const isFree = (states: Map<string, Table3dInfo>, id: string) => states.get(id)?.state === 'free';

/** Tables libres (et assez grandes pour le groupe) d'une liste. */
export function freeIn(ids: readonly string[], states: Map<string, Table3dInfo>): string[] {
  return ids.filter((id) => isFree(states, id));
}

export function catTableIds(model: Model3d, catId: string): string[] {
  return model.order.filter((id) => model.tables.get(id)?.catId === catId);
}

/** Catégorie complète : plus rien à vendre, ou plus aucune table qui ne soit prise ou bloquée. */
export function catFull(model: Model3d, catId: string, states: Map<string, Table3dInfo>): boolean {
  if (!model.cats.get(catId)?.sellable) return true;
  return catTableIds(model, catId).every((id) => { const s = states.get(id)?.state; return s === 'taken' || s === 'blocked' || s === 'category_full'; });
}

export function sectorFull(model: Model3d, sector: Sector3d, states: Map<string, Table3dInfo>): boolean {
  return sector.catIds.length > 0 && sector.catIds.every((c) => catFull(model, c, states));
}

/** Combien de tables conviennent au groupe dans toute la salle (« Voir les 5 tables pour 6 »). */
export function fitCount(model: Model3d, states: Map<string, Table3dInfo>): number {
  return freeCount(model, model.order, states);
}

/**
 * Combien de tables d'une liste on peut encore réserver : les tables libres du plan, plafonnées catégorie par catégorie
 * par les places que le paiement laisse (une réservation payée SANS table en prend une aussi). Bord de piste du club
 * démo : 2 tables libres sur le plan, 1 réservation payée non placée, 2 tables annoncées → 1.
 */
export function freeCount(model: Model3d, ids: readonly string[], states: Map<string, Table3dInfo>): number {
  const byCat = new Map<string, number>();
  let other = 0;
  for (const id of freeIn(ids, states)) {
    const c = model.tables.get(id)?.catId;
    if (c) byCat.set(c, (byCat.get(c) ?? 0) + 1); else other++;
  }
  let n = other;
  for (const [c, k] of byCat) n += Math.min(k, model.zoneLeft.get(c) ?? k);
  return n;
}

/** Prix le plus bas d'une liste de catégories encore en vente. */
export function minPrice(model: Model3d, catIds: readonly string[], states?: Map<string, Table3dInfo>): number | null {
  const prices = catIds
    .filter((c) => (states ? !catFull(model, c, states) : model.cats.get(c)?.sellable))
    .map((c) => model.cats.get(c)?.price)
    .filter((p): p is number => typeof p === 'number');
  return prices.length ? Math.min(...prices) : null;
}

/** Une ligne de la liste des zones sous l'aperçu de la page Billets. */
export interface ZoneRow {
  catId: string;
  sectorName: string | null;
  full: boolean;
  free: number;
}

export function zoneRows(model: Model3d, states: Map<string, Table3dInfo>): ZoneRow[] {
  const rows: ZoneRow[] = [];
  for (const s of model.sectors) {
    for (const c of s.catIds) {
      rows.push({ catId: c, sectorName: s.multi ? s.name : null, full: catFull(model, c, states), free: freeCount(model, catTableIds(model, c), states) });
    }
  }
  return rows;
}

// ── Cartes du bas du calque ──────────────────────────────────────────────────────────────────────────
export interface SectorCard {
  sectorId: string;
  name: string;
  multi: boolean;
  /** Couleurs de la pastille (une, ou le dégradé des catégories). */
  colors: string[];
  rgb: string;
  full: boolean;
  price: number | null;
  /** Tables qui conviennent au groupe dans le secteur. */
  fit: number;
  prices: number;
}

export function sectorCards(model: Model3d, states: Map<string, Table3dInfo>): SectorCard[] {
  return model.sectors.map((s) => {
    const cats = s.catIds.map((c) => model.cats.get(c)!).filter(Boolean);
    return {
      sectorId: s.id, name: s.name, multi: s.multi, colors: cats.map((c) => c.hex), rgb: s.multi ? '255,255,255' : cats[0]?.rgb ?? '255,255,255',
      full: sectorFull(model, s, states), price: minPrice(model, s.catIds, states), fit: freeCount(model, s.tableIds, states), prices: s.catIds.length,
    };
  });
}

export interface CatCard {
  catId: string;
  name: string;
  rgb: string;
  price: number | null;
  fit: number;
  seats: number | null;
}

export function catCards(model: Model3d, sector: Sector3d, states: Map<string, Table3dInfo>): CatCard[] {
  return sector.catIds.map((c) => {
    const cat = model.cats.get(c)!;
    const ids = catTableIds(model, c);
    const seats = Math.max(0, ...ids.map((id) => model.tables.get(id)?.seats ?? 0)) || null;
    return { catId: c, name: cat.name, rgb: cat.rgb, price: cat.price, fit: freeCount(model, ids, states), seats };
  });
}

// ── Vue assise : flèches, étiquettes des autres tables ────────────────────────────────────────────────
/** Tables du même prix entre lesquelles passent les flèches (la courante comprise). */
export function ringOf(model: Model3d, tableId: string, ctx: Table3dContext): string[] {
  const plan = model.order.map((id) => model.tables.get(id)!.plan);
  return siblingTables(tableId, plan, ctx).filter((id) => id === tableId || model.tables.get(id)?.hasSeat);
}

export type TagTone = 'up' | 'down' | 'same' | 'off';

export interface TagInfo {
  tone: TagTone;
  /** Écart de prix avec la table où l'on est (autre − la mienne). */
  delta: number;
  /** Pourquoi l'étiquette est grisée. */
  off: 'taken' | 'small' | null;
}

export function tagOf(model: Model3d, mine: string, other: string, states: Map<string, Table3dInfo>): TagInfo {
  const a = model.tables.get(mine);
  const b = model.tables.get(other);
  const st = states.get(other)?.state;
  const delta = (b?.price ?? 0) - (a?.price ?? 0);
  if (!b || st !== 'free' || !b.hasSeat) return { tone: 'off', delta, off: st === 'too_small' ? 'small' : 'taken' };
  return { tone: delta > 0 ? 'up' : delta < 0 ? 'down' : 'same', delta, off: null };
}

// ── Géométrie des vues fixes ──────────────────────────────────────────────────────────────────────────
/** Vue = { s, tx, ty, a, key } : (tx, ty) = coin du rectangle NON tourné ; la rotation `a` se fait autour de son centre. */
export interface View2d {
  s: number;
  tx: number;
  ty: number;
  a: number;
  key: string;
}

export type ImgSize = { width: number; height: number };

/** Point de l'image (fractions) → écran. */
export function toScreen(v: View2d, im: ImgSize, n: Uv): [number, number] {
  const a = v.a || 0;
  const dx = (n[0] * im.width - im.width / 2) * v.s;
  const dy = (n[1] * im.height - im.height / 2) * v.s;
  return [v.tx + (im.width * v.s) / 2 + dx * Math.cos(a) - dy * Math.sin(a), v.ty + (im.height * v.s) / 2 + dx * Math.sin(a) + dy * Math.cos(a)];
}

/** La vue entière dans le cadre [top, bot] de l'écran (barre du haut, feuille du bas). */
export function fitView(key: string, im: ImgSize, W: number, top: number, bot: number): View2d {
  const s = Math.min(W / im.width, (bot - top) / im.height);
  return { s, tx: (W - im.width * s) / 2, ty: top + (bot - top - im.height * s) / 2, a: 0, key };
}

/**
 * Bande verticale où la salle se cadre (`fitView`, `clampView`). Plein écran (client) : sous la barre du haut (`bar`),
 * jusqu'à 26 px SOUS le haut de la carte du bas (la carte est dégradée, la salle glisse dessous). Intégré dans la Console
 * (`embed`, « Ce que voient vos clients ») : sous le titre réellement mesuré, jusqu'au bas du cadre moins une marge
 * quand aucune carte n'est ouverte. Avant le 18/12 l'intégré reprenait la règle du plein écran : sans carte, la bande
 * finissait 26 px SOUS le cadre et la salle était rognée en bas.
 */
export function fitBand(H: number, sheet: number, opts: { embed?: boolean; bar: number; titleBottom?: number }): { top: number; bot: number } {
  if (!opts.embed) return { top: opts.bar, bot: H - sheet + 26 };
  const top = Math.max(16, (opts.titleBottom ?? 0) + 12);
  const bot = sheet > 0 ? H - sheet + 26 : H - 16;
  return { top, bot: Math.max(top + 40, bot) };
}

/** Plan HORIZONTAL de la page : la vue de haut tournée d'un quart de tour, la salle remplit la carte. */
export const LAND_ANGLE = -Math.PI / 2;
export function landView(im: ImgSize, W: number, H: number): View2d {
  const s = Math.min(W / im.height, H / im.width) * 1.02;
  return { s, tx: W / 2 - (im.width * s) / 2, ty: H / 2 - (im.height * s) / 2, a: LAND_ANGLE, key: 'top' };
}

/** Zoom libre : entre la vue entière et 4 fois, la salle ne sort jamais du cadre (marge 40 px). */
export function clampView(v: View2d, im: ImgSize, W: number, top: number, bot: number): View2d {
  const b = fitView(v.key, im, W, top, bot);
  const s = Math.max(b.s, Math.min(b.s * 4, v.s));
  const w = im.width * s;
  const h = im.height * s;
  const m = 40;
  const tx = w <= W ? (W - w) / 2 : Math.min(m, Math.max(W - w - m, v.tx));
  const ty = h <= bot - top ? top + (bot - top - h) / 2 : Math.min(top + m, Math.max(bot - h - m, v.ty));
  return { ...v, s, tx, ty };
}

export function lerpView(a: View2d, b: View2d, e: number, im: ImgSize): View2d {
  const ca = [a.tx + (im.width * a.s) / 2, a.ty + (im.height * a.s) / 2];
  const cb = [b.tx + (im.width * b.s) / 2, b.ty + (im.height * b.s) / 2];
  const s = Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * e);
  const cx = ca[0] + (cb[0] - ca[0]) * e;
  const cy = ca[1] + (cb[1] - ca[1]) * e;
  return { s, tx: cx - (im.width * s) / 2, ty: cy - (im.height * s) / 2, a: (a.a || 0) + ((b.a || 0) - (a.a || 0)) * e, key: a.key };
}

/** Courbe des vols de Blender : départ doux, milieu rapide, longue arrivée (la même que la maquette). */
export function easePivot(t: number): number {
  let lo = 0;
  let hi = 1;
  let m = 0;
  for (let i = 0; i < 26; i++) {
    m = (lo + hi) / 2;
    const x = 3 * (1 - m) ** 2 * m * 0.6 + 3 * (1 - m) * m * m * 0.12 + m ** 3;
    if (x < t) lo = m; else hi = m;
  }
  return 3 * (1 - m) * m * m + m ** 3;
}

export const easeOutCubic = (k: number) => 1 - Math.pow(1 - k, 3);

/**
 * Vue de haut calée exactement sur la vue rapprochée d'un secteur (même caméra, objectif plus long) : moindres carrés
 * sur les tables présentes dans les deux vues. La salle s'agrandit, puis l'image nette du zoom prend le relais sans saut.
 */
export function topMatch(manifest: Manifest3d, zoomKey: string, zoomView: View2d, top: ImgSize, zoom: ImgSize): View2d | null {
  const ids = Object.keys(manifest.tables).filter((id) => manifest.tables[id].at.top && manifest.tables[id].at[zoomKey]);
  if (ids.length < 2) return null;
  const A = ids.map((id) => { const c = manifest.tables[id].at[zoomKey].c; return [c[0] * zoom.width * zoomView.s + zoomView.tx, c[1] * zoom.height * zoomView.s + zoomView.ty]; });
  const B = ids.map((id) => { const c = manifest.tables[id].at.top.c; return [c[0] * top.width, c[1] * top.height]; });
  const ca = [0, 1].map((i) => A.reduce((t, p) => t + p[i], 0) / A.length);
  const cb = [0, 1].map((i) => B.reduce((t, p) => t + p[i], 0) / B.length);
  let num = 0;
  let den = 0;
  A.forEach((p, k) => { const q = B[k]; num += (p[0] - ca[0]) * (q[0] - cb[0]) + (p[1] - ca[1]) * (q[1] - cb[1]); den += (q[0] - cb[0]) ** 2 + (q[1] - cb[1]) ** 2; });
  if (!den) return null;
  const sc = num / den;
  return { s: sc, tx: ca[0] - cb[0] * sc, ty: ca[1] - cb[1] * sc, a: 0, key: 'top' };
}

/** Rectangle englobant d'un polygone (fractions). */
export function bbox(poly: readonly Uv[]): [number, number, number, number] {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Cadres de la vue `key` : un par secteur (son `frame`) sur la vue de haut ; sur une vue rapprochée, un par catégorie,
 * qui serre ses tables (le paquet ne connaît pas les catégories). Rectangles en fractions de l'image.
 */
export interface Frame3d {
  rect: [number, number, number, number];
  catIds: string[];
  sectorId: string | null;
}

export function framesOf(model: Model3d, key: string, im: ImgSize, zone?: string | null): Frame3d[] {
  // Vue d'une zone (rapprochée ou calculée sur la vue de haut) : un cadre par catégorie de CETTE zone seulement.
  const sector = zone ? model.sectors.find((s) => s.id === zone) : key === 'top' ? undefined : model.sectors.find((s) => s.zoomKey === key);
  if (!sector) {
    if (key !== 'top') return [];
    return model.sectors.filter((s) => s.raw.frame?.top?.length).map((s) => ({ rect: bbox(s.raw.frame!.top), catIds: s.catIds, sectorId: s.id }));
  }
  return sector.catIds.map((c) => {
    const ats = catTableIds(model, c).map((id) => model.manifest.tables[id].at[key]).filter(Boolean);
    const xs = ats.flatMap((a) => [a.c[0] - (a.r * 1.15) / im.width, a.c[0] + (a.r * 1.15) / im.width]);
    const ys = ats.flatMap((a) => [a.c[1] - (a.r * 1.15) / im.height, a.c[1] + (a.r * 1.15) / im.height]);
    return { rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number], catIds: [c], sectorId: sector.id };
  }).filter((f) => Number.isFinite(f.rect[0]));
}

/** Vue d'écran d'une zone : sa vue rapprochée si le paquet en a une, sinon la vue de haut (zoom calculé). */
export function zoneKeyOf(model: Model3d, zone: string): string {
  return model.sectors.find((s) => s.id === zone)?.zoomKey ?? 'top';
}

/** Marge autour des tables d'une zone (halo compris), en rayons de table. */
export const ZONE_PAD_R = 1.5;
/** Marge minimale entre ce qu'on montre d'une zone et les bords de la scène, en points d'écran. */
export const ZONE_PAD_PX = 14;
/** Demi-taille d'une étiquette de prix à l'écran (centrée sur son ancrage), en points. */
export const LABEL_HALF: [number, number] = [62, 20];
/** Écart entre une étiquette posée au-dessus d'un cadre et ce cadre, en points. */
export const LABEL_GAP = 4;
/** Zoom maximal d'une zone : vue rapprochée livrée (image nette) 4 fois, zoom calculé sur la vue de haut 2,5 fois. */
export const ZONE_MAX_ZOOM = { zoom: 4, top: 2.5 };

/**
 * Ancrage de l'étiquette de prix de chaque catégorie d'une zone, dans la vue `key` (du haut vers le bas). Posé à la main
 * dans le paquet (`label_at["<vue>#<n>"]`), sinon : à gauche du cadre sur une vue rapprochée, au-dessus du cadre sur la
 * vue de haut. Une seule source pour l'écran et pour le cadrage.
 */
export function zoneLabels(model: Model3d, zone: string, key: string, im: ImgSize): { catId: string; at: Uv; up: boolean }[] {
  const s = model.sectors.find((x) => x.id === zone);
  if (!s) return [];
  const frames = [...framesOf(model, key, im, zone)].sort((x, y) => x.rect[1] - y.rect[1]);
  return frames.map((f, i) => {
    const hand = s.raw.label_at?.[`${key}#${i + 1}`];
    const at: Uv = hand ?? (key === 'top' ? [(f.rect[0] + f.rect[2]) / 2, f.rect[1]] : [Math.max(0.04, f.rect[0] - 0.1), f.rect[1] + 0.03]);
    // Sur la vue de haut, l'étiquette se pose AU-DESSUS du cadre (posée sur son centre, elle couvrirait la première table).
    return { catId: f.catIds[0], at, up: !hand && key === 'top' };
  });
}

/**
 * Cadrage d'une zone (règle unique, audit du 18/12, C5) : ses tables (halo compris) ET ses étiquettes de prix tiennent
 * ENTIÈRES entre la barre du haut (`top`) et le haut des cartes du bas (`bot`), aussi grandes que possible (plafond
 * `ZONE_MAX_ZOOM`). L'image ne laisse pas de bande vide là où elle peut couvrir l'écran. Sert la vue rapprochée livrée
 * ET le zoom calculé sur la vue de haut d'une zone qui n'en a pas. `null` : aucune table de la zone n'est dans cette vue.
 */
export function zoneView(model: Model3d, zone: string, key: string, im: ImgSize, W: number, top: number, bot: number): View2d | null {
  const sector = model.sectors.find((s) => s.id === zone);
  if (!sector) return null;
  // Points à montrer : (x, y) dans l'image, rayon dans l'image (tables), demi-taille fixe à l'écran (étiquettes).
  const pts: { x: number; y: number; r: number; hx: number; hy0: number; hy1: number }[] = [];
  for (const id of sector.tableIds) {
    const a = model.manifest.tables[id]?.at?.[key];
    if (a) pts.push({ x: a.c[0] * im.width, y: a.c[1] * im.height, r: a.r * ZONE_PAD_R, hx: 0, hy0: 0, hy1: 0 });
  }
  if (!pts.length) return null;
  for (const l of zoneLabels(model, zone, key, im)) {
    pts.push({ x: l.at[0] * im.width, y: l.at[1] * im.height, r: 0, hx: LABEL_HALF[0], hy0: l.up ? 2 * LABEL_HALF[1] + LABEL_GAP : LABEL_HALF[1], hy1: l.up ? -LABEL_GAP : LABEL_HALF[1] });
  }
  const aw = W - 2 * ZONE_PAD_PX;
  const ah = bot - top - 2 * ZONE_PAD_PX;
  if (aw <= 0 || ah <= 0) return null;
  const ext = (sc: number) => {
    const xs0 = Math.min(...pts.map((p) => (p.x - p.r) * sc - p.hx));
    const xs1 = Math.max(...pts.map((p) => (p.x + p.r) * sc + p.hx));
    const ys0 = Math.min(...pts.map((p) => (p.y - p.r) * sc - p.hy0));
    const ys1 = Math.max(...pts.map((p) => (p.y + p.r) * sc + p.hy1));
    return { xs0, xs1, ys0, ys1 };
  };
  const fits = (sc: number) => { const e = ext(sc); return e.xs1 - e.xs0 <= aw && e.ys1 - e.ys0 <= ah; };
  const s0 = fitView(key, im, W, top, bot).s;
  let lo = s0 * 0.05;
  let hi = s0 * (key === 'top' ? ZONE_MAX_ZOOM.top : ZONE_MAX_ZOOM.zoom);
  if (fits(hi)) lo = hi;
  else for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  const s = lo;
  const e = ext(s);
  // Bornes de translation qui gardent tout ce qu'on montre dans la zone utile.
  const txMin = ZONE_PAD_PX - e.xs0;
  const txMax = txMin + (aw - (e.xs1 - e.xs0));
  const tyMin = top + ZONE_PAD_PX - e.ys0;
  const tyMax = tyMin + (ah - (e.ys1 - e.ys0));
  let tx = (txMin + txMax) / 2;
  let ty = (tyMin + tyMax) / 2;
  const w = im.width * s;
  const h = im.height * s;
  // Couvrir l'écran quand l'image est plus grande que lui ; plus petite, elle reste entière. Toujours dans les bornes.
  const cov = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  tx = w >= W ? cov(tx, W - w, 0) : cov(tx, 0, W - w);
  ty = h >= bot - top ? cov(ty, bot - h, top) : cov(ty, top, bot - h);
  tx = cov(tx, txMin, txMax);
  ty = cov(ty, tyMin, tyMax);
  return { s, tx, ty, a: 0, key };
}

/** Tables dessinées sur une vue : celles qui y ont une position (dans une vue rapprochée, aussi les tables voisines que l'image montre, voir `withZoomPositions`). */
export function tablesOnView(model: Model3d, key: string): string[] {
  return model.order.filter((id) => !!model.manifest.tables[id]?.at?.[key]);
}

/**
 * Regard d'arrivée dans la vue assise (audit du 18/12, C6, règle de Paul : « la descente doit TOUJOURS finir sur une vue
 * orientée vers le DJ »). Le repère DJ de la table s'il existe, sinon `look_u`, sinon tout droit. C'est aussi
 * « Recentrer », et l'ouverture directe (lien, retour, « Réduire les animations »).
 */
export function arrivalU(seat: Pick<Manifest3dSeat, 'look_u' | 'marks'> | undefined): number {
  const dj = seat?.marks?.find((m) => m.kind === 'dj');
  return dj?.u ?? seat?.look_u ?? 0.5;
}

/** Où regarde la fin d'une vidéo de descente des paquets actuels : tout droit. */
export const FLIGHT_END_U = 0.5;
/** Panoramique de raccord : lent, proportionnel à l'angle (ms par degré), borné. Aucun mouvement sous un demi-degré. */
export const ARRIVAL_PAN = { msPerDeg: 40, min: 1100, max: 3400, still: 0.5 };

/** Durée du panoramique doux entre la fin de la vidéo et le regard d'arrivée (0 : déjà sur le DJ, rien ne bouge). */
export function arrivalPanMs(deltaDeg: number): number {
  const d = Math.abs(deltaDeg);
  if (d < ARRIVAL_PAN.still) return 0;
  return Math.round(Math.min(ARRIVAL_PAN.max, Math.max(ARRIVAL_PAN.min, d * ARRIVAL_PAN.msPerDeg)));
}

/** Courbe du panoramique : départ et arrivée doux, vitesse nulle aux deux bouts (le mouvement ne s'arrête jamais sec). */
export const easeInOutSine = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, k)));
