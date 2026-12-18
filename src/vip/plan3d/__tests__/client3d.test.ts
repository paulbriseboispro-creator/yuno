/**
 * Lot A, parcours client de la réservation 3D : règles pures du modèle (prix, acompte, états, cartes, étiquettes,
 * géométrie) sur le paquet Casanova converti (`scripts/vip-3d/casanova-to-v1.mjs`), et non-régression de la page
 * Billets : sans paquet 3D, la section Tables VIP d'aujourd'hui reste octet pour octet celle d'avant.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import pkg from './fixtures/casanova-v1.json';
import {
  buildModel, catCards, fitBand, freeCount, minPrice, catTableIds, contextOf, tablesOnView, depositOf, easePivot, fitCount, fitView, formatEur, framesOf, landView, perPerson, ringOf,
  sectorCards, statesOf, tableNumberLabel, tagOf, toScreen, withZoomPositions, zoneRows, type Pack3dInput, type PageTablesInput,
} from '../model';
import { shortEventDate, vip3dSectionActive } from '../useVip3dSection';
import type { EventVip3d } from '../types';

const vip3d = pkg as unknown as EventVip3d;
const Z = {
  cabina: '66120dd5-b358-4f35-ac52-d5b72fa3b443',
  pasillo: 'fd9f7ba9-4649-4efc-8aa4-cd65f985171d',
  palco: 'b0476718-7143-4c12-a270-c397925956a4',
  pista: '21dad245-b463-4d84-ad03-ba5640c97e9d',
};
const T = (n: number) => `ca5a0000-0000-4000-8000-00000000000${n}`;
const pack = (id: string, zoneId: string, basePrice: number, extra: Partial<Pack3dInput> = {}): Pack3dInput => ({
  id, zoneId, name: id, basePrice, baseCapacity: 6, maxExtraPersons: 0, deposit: basePrice / 2, depositType: 'fixed', paymentMode: 'online', tablesCount: 0, ...extra,
});
const page = (over: Partial<PageTablesInput> = {}): PageTablesInput => ({
  zones: [
    { id: Z.cabina, name: 'Cabina', color: '#F2B23C' },
    { id: Z.pasillo, name: 'Pasillo', color: '#2E6BFF' },
    { id: Z.palco, name: 'Palco', color: '#B388FF' },
    { id: Z.pista, name: 'Pista', color: '#2FC4C4' },
  ],
  packs: [pack('p-cab', Z.cabina, 1000), pack('p-pas', Z.pasillo, 800), pack('p-pal', Z.palco, 500), pack('p-pis', Z.pista, 300)],
  soldOut: { ticketsSoldOut: false, tablesSoldOut: false, guestListSoldOut: false, soldOutPackIds: [] },
  reservationsByPack: {},
  // États de la maquette : 2, 8, 9 prises ; 6 bloquée ce soir.
  taken: new Set([T(2), T(8), T(9)]),
  blockedTonight: new Set([T(6)]),
  waitlist: false,
  ...over,
});

describe('modèle du paquet Casanova', () => {
  const model = buildModel(vip3d, page());

  it('tables dans l\'ordre de la salle, secteurs et catégories du haut vers le bas', () => {
    expect(model.order).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(T));
    expect(model.sectors.map((s) => s.id)).toEqual(['backstage', 'alcova', 'pista']);
    const bs = model.sectors[0];
    expect(bs.multi).toBe(true);
    expect(bs.zoomKey).toBe('zoom:backstage');
    expect(bs.catIds).toEqual([Z.cabina, Z.pasillo]);
    // Un secteur à un seul prix prend le nom de sa catégorie (« Palco », pas « Alcova »).
    expect(model.sectors[1].name).toBe('Palco');
  });

  it('prix d\'une table = sa formule, sinon la moins chère de sa catégorie ; places = capacité du plan', () => {
    const t3 = model.tables.get(T(3))!;
    expect(t3.price).toBe(800);
    expect(t3.priceFrom).toBe(true);
    expect(t3.seats).toBe(10);
    expect(t3.hasSeat).toBe(true);
    expect(model.tables.get(T(8))!.hasSeat).toBe(false);
  });

  it('lignes de zones sous l\'aperçu : libres, complet, nom du secteur seulement s\'il a plusieurs prix', () => {
    const rows = zoneRows(model, statesOf(model, contextOf(model, page())));
    expect(rows.map((r) => [r.catId, r.sectorName, r.free, r.full])).toEqual([
      [Z.cabina, 'Backstage', 1, false],
      [Z.pasillo, 'Backstage', 2, false],
      [Z.palco, null, 2, false],
      [Z.pista, null, 0, true],
    ]);
  });

  it('« Voir les 5 tables pour 6 » et cartes de secteur', () => {
    const st = statesOf(model, contextOf(model, page(), 6));
    expect(fitCount(model, st)).toBe(5);
    const cards = sectorCards(model, st);
    expect(cards.map((c) => [c.sectorId, c.price, c.prices, c.fit, c.full])).toEqual([
      ['backstage', 800, 2, 3, false],
      ['alcova', 500, 1, 2, false],
      ['pista', null, 1, 0, true],
    ]);
    expect(catCards(model, model.sectors[0], st).map((c) => [c.name, c.price, c.fit, c.seats])).toEqual([['Cabina', 1000, 1, 10], ['Pasillo', 800, 2, 10]]);
  });

  it('groupe trop grand : la table s\'éteint (trop petite), sans toucher aux autres', () => {
    const st = statesOf(model, contextOf(model, page(), 9));
    expect(st.get(T(5))?.state).toBe('too_small');
    expect(st.get(T(1))?.state).toBe('free');
    expect(fitCount(model, st)).toBe(3);
  });

  it('« Complet » posé à la main sur une formule : la catégorie est complète', () => {
    const m = buildModel(vip3d, page({ soldOut: { ticketsSoldOut: false, tablesSoldOut: false, guestListSoldOut: false, soldOutPackIds: ['p-pal'] } }));
    const st = statesOf(m, contextOf(m, page()));
    expect(st.get(T(5))?.state).toBe('category_full');
    expect(zoneRows(m, st).find((r) => r.catId === Z.palco)?.full).toBe(true);
  });

  it('étiquettes de la vue assise : écart de prix, prise, même prix', () => {
    const st = statesOf(model, contextOf(model, page(), 6));
    expect(tagOf(model, T(3), T(1), st)).toEqual({ tone: 'up', delta: 200, off: null });
    expect(tagOf(model, T(1), T(3), st)).toEqual({ tone: 'down', delta: -200, off: null });
    expect(tagOf(model, T(3), T(4), st).tone).toBe('same');
    expect(tagOf(model, T(3), T(2), st)).toMatchObject({ tone: 'off', off: 'taken' });
  });

  it('flèches de la vue assise : tables libres du même prix', () => {
    expect(ringOf(model, T(3), contextOf(model, page(), 6))).toEqual([T(3), T(4)]);
  });
});

describe('argent et mots', () => {
  it('acompte : fixe, pourcentage arrondi, tout payé, réglé au club', () => {
    expect(depositOf({ basePrice: 800, deposit: 400, depositType: 'fixed', paymentMode: 'online' })).toEqual({ kind: 'deposit', amount: 400 });
    expect(depositOf({ basePrice: 333, deposit: 50, depositType: 'percentage', paymentMode: 'online' })).toEqual({ kind: 'deposit', amount: 167 });
    expect(depositOf({ basePrice: 300, deposit: 0, depositType: 'fixed', paymentMode: 'online' })).toEqual({ kind: 'full', amount: 300 });
    expect(depositOf({ basePrice: 300, deposit: 300, depositType: 'fixed', paymentMode: 'online' })).toEqual({ kind: 'full', amount: 300 });
    expect(depositOf({ basePrice: 300, deposit: 100, depositType: 'fixed', paymentMode: 'on_site' })).toEqual({ kind: 'on_site' });
  });

  it('prix par personne arrondi à l\'euro supérieur', () => {
    expect(perPerson(800, 10)).toBe(80);
    expect(perPerson(1000, 6)).toBe(167);
    expect(perPerson(800, 0)).toBeNull();
  });

  it('montants : espace insécable pleine largeur (« 1 000 € », comme la maquette), trois langues', () => {
    expect(formatEur(1000, 'fr')).toBe('1 000 €');
    expect(formatEur(1000, 'fr')).not.toContain(' ');
    expect(formatEur(1000, 'en')).toBe('€1,000');
    expect(formatEur(12.5, 'es')).toMatch(/12,50\s€/);
  });

  it('numéro de table ramené au chiffre', () => {
    expect(tableNumberLabel('Table 3')).toBe('3');
    expect(tableNumberLabel('Mesa 12')).toBe('12');
    expect(tableNumberLabel(' 7 ')).toBe('7');
  });

  it('date courte du calque', () => {
    expect(shortEventDate('2026-11-18T22:30:00Z', 'fr', 'Europe/Paris')).toBe('Mer 18 nov');
    expect(shortEventDate(undefined, 'fr')).toBe('');
  });
});

describe('vue rapprochée : toutes les tables visibles portent leur état', () => {
  // Le paquet déposé en démo (comme cette fixture) ne place que les tables 1 à 4 dans la vue rapprochée.
  it('la position d\'une table hors secteur se déduit de la vue de haut (positions de la maquette)', () => {
    expect(vip3d.manifest.tables[T(8)].at['zoom:backstage']).toBeUndefined();
    const m = withZoomPositions(vip3d.manifest);
    const z8 = m.tables[T(8)].at['zoom:backstage'];
    expect(z8.c[0]).toBeCloseTo(0.12555, 3);
    expect(z8.c[1]).toBeCloseTo(0.78514, 3);
    expect(z8.r).toBeCloseTo(141, 0);
    expect(m.tables[T(5)].at['zoom:backstage'].c[1]).toBeCloseTo(0.99677, 3);
    // Hors de l'image : pas de position (table 9, table 6).
    expect(m.tables[T(9)].at['zoom:backstage']).toBeUndefined();
    expect(m.tables[T(6)].at['zoom:backstage']).toBeUndefined();
    // Le manifeste reçu n'est pas modifié.
    expect(vip3d.manifest.tables[T(8)].at['zoom:backstage']).toBeUndefined();
  });

  it('la table 8, prise, est dessinée éteinte dans la vue rapprochée ; ses numéros et cadres restent ceux du Backstage', () => {
    const model = buildModel(vip3d, page());
    expect(tablesOnView(model, 'zoom:backstage')).toEqual([1, 2, 3, 4, 5, 8].map(T));
    expect(statesOf(model, contextOf(model, page())).get(T(8))?.state).toBe('taken');
    const im = { width: 1755, height: 2700 };
    expect(framesOf(model, 'zoom:backstage', im).flatMap((f) => f.catIds).sort()).toEqual([Z.cabina, Z.pasillo].sort());
  });
});

describe('géométrie', () => {
  const im = { width: 1755, height: 2700 };
  it('vue ajustée : centrée, dans la bande utile', () => {
    const v = fitView('top', im, 390, 120, 700);
    const [x0, y0] = toScreen(v, im, [0, 0]);
    const [x1, y1] = toScreen(v, im, [1, 1]);
    expect(Math.round((x0 + x1) / 2)).toBe(195);
    expect(y0).toBeGreaterThanOrEqual(120 - 0.01);
    expect(y1).toBeLessThanOrEqual(700 + 0.01);
  });
  it('aperçu couché : un quart de tour (tables en haut)', () => {
    expect(landView(im, 350, 230).a).toBeCloseTo(-Math.PI / 2);
  });
  it('courbe du pivot : 0 → 1, monotone', () => {
    expect(easePivot(0)).toBeCloseTo(0);
    expect(easePivot(1)).toBeCloseTo(1);
    let prev = -1;
    for (let k = 0; k <= 20; k++) { const e = easePivot(k / 20); expect(e).toBeGreaterThanOrEqual(prev - 1e-9); prev = e; }
  });
  it('vue rapprochée : un cadre par prix', () => {
    const model = buildModel(vip3d, page());
    const fr = framesOf(model, 'zoom:backstage', im);
    expect(fr.map((f) => f.catIds[0]).sort()).toEqual([Z.cabina, Z.pasillo].sort());
  });
});

describe('page Billets sans paquet 3D : la section d\'aujourd\'hui ne change pas', () => {
  it('la section 3D ne s\'affiche qu\'avec un paquet et sans repli', () => {
    expect(vip3dSectionActive(null, null)).toBe(false);
    expect(vip3dSectionActive(undefined, null)).toBe(false);
    expect(vip3dSectionActive(vip3d, null)).toBe(true);
    expect(vip3dSectionActive(vip3d, 'timeout')).toBe(false);
    expect(vip3dSectionActive({ ...vip3d, plan_tables: [] }, null)).toBe(false);
  });

  it('le bloc Tables VIP d\'avant est intact, octet pour octet', () => {
    const src = readFileSync(new URL('../../../pages/TicketSelection.tsx', import.meta.url), 'utf8');
    const k = src.indexOf(') : (\n', src.indexOf('<Vip3dTables')) + ') : (\n'.length;
    const block = src.slice(k, src.indexOf('\n        ))}', k));
    // Empreinte du bloc (avant la 3D : commit 8d6791c1). Seul changement depuis, le 18/12 à la demande de Paul : les places
    // restantes d'une catégorie viennent de `zoneTablesLeft` (src/lib/tableZoneCapacity.ts, source unique avec la 3D),
    // même résultat à l'écran : « Complet » dès que les réservations atteignent les tables, ou sans nombre de tables.
    expect(createHash('sha256').update(block).digest('hex')).toBe('57a8ca4d1e1e61848c6a5e244198e82aede6c0636da5e5822b72f17e06dc3749');
  });
});

describe('aperçu de l\'admin', () => {
  it('zones et formules lues → entrées du calque, aucune table prise ; le paquet Casanova s\'y construit', async () => {
    const { adminPageInput } = await import('../preview/pageInput');
    const pg = adminPageInput(
      [{ id: Z.pista, name: 'Pista', color: '#2FC4C4', position: 4 }, { id: Z.cabina, name: 'Cabina', color: '#F2B23C', position: 1 },
        { id: Z.pasillo, name: 'Pasillo', color: '#2E6BFF', position: 2 }, { id: Z.palco, name: 'Palco', color: '#B388FF', position: 3 }],
      [{ id: 'p1', zone_id: Z.cabina, name: 'Cabina', base_price: '1000', base_capacity: 10, max_extra_persons: 0, deposit: '500', deposit_type: 'fixed', payment_mode: 'online', tables_count: 2, limit_tables: false },
        { id: 'p2', zone_id: Z.pasillo, name: 'Pasillo', base_price: 800, base_capacity: 10, max_extra_persons: null, deposit: 50, deposit_type: 'percentage', payment_mode: null, tables_count: null, limit_tables: null }],
    );
    expect(pg.zones.map((z) => z.name)).toEqual(['Cabina', 'Pasillo', 'Palco', 'Pista']);
    expect(pg.packs[0]).toMatchObject({ basePrice: 1000, deposit: 500, depositType: 'fixed', paymentMode: 'online' });
    expect(pg.packs[1]).toMatchObject({ basePrice: 800, depositType: 'percentage', paymentMode: 'online', tablesCount: 1, limitTables: false });
    expect(pg.taken.size).toBe(0);
    const m = buildModel(vip3d, pg);
    expect(m.cats.get(Z.cabina)?.price).toBe(1000);
    expect(m.cats.get(Z.palco)?.sellable).toBe(false);
  });
});

describe('cadrage de la salle (fitBand + fitView)', () => {
  const im = { width: 1755, height: 2700 };
  it('plein écran client : règle inchangée (sous la barre, 26 px sous le haut de la carte)', () => {
    expect(fitBand(844, 300, { bar: 96 })).toEqual({ top: 96, bot: 570 });
  });
  it('aperçu de la Console sans carte : la salle entière tient dans le cadre, sous le titre, centrée', () => {
    // Cadre de la capture de Paul (18/12) : 555 × 648, titre jusqu'à 48 px.
    const { top, bot } = fitBand(648, 0, { embed: true, bar: 96, titleBottom: 48 });
    expect(bot).toBeLessThanOrEqual(648);
    const v = fitView('top', im, 555, top, bot);
    expect(v.ty).toBeGreaterThanOrEqual(top);
    expect(v.ty + im.height * v.s).toBeLessThanOrEqual(648);
    expect(v.tx).toBeGreaterThanOrEqual(0);
    expect(Math.abs(v.tx * 2 + im.width * v.s - 555)).toBeLessThan(1e-6);
  });
  it('aperçu large et court : contenu en largeur comme en hauteur', () => {
    const { top, bot } = fitBand(420, 0, { embed: true, bar: 96, titleBottom: 48 });
    const v = fitView('top', im, 1100, top, bot);
    expect(v.ty + im.height * v.s).toBeLessThanOrEqual(420);
    expect(v.tx + im.width * v.s).toBeLessThanOrEqual(1100);
  });
});

describe('catégorie pleine au sens du paiement (create-table-checkout)', () => {
  // Cas du club démo le 18/12 : Salon, 2 tables annoncées, 2 réservations payées dont une SANS table. La 2D disait
  // « Complet », la 3D « 1 libre », et le paiement aurait refusé la réservation suivante.
  const withCaps = (reservationsByZone: Record<string, number>) => page({
    zones: page().zones.map((z) => ({ ...z, tablesCount: z.id === Z.pasillo ? 2 : 0 })),
    reservationsByZone,
    taken: new Set([T(3)]),
    blockedTonight: new Set(),
  });
  const row = (p: PageTablesInput) => { const m = buildModel(vip3d, p); return zoneRows(m, statesOf(m, contextOf(m, p))).find((r) => r.catId === Z.pasillo)!; };

  it('autant de réservations que de tables : complet, même si une table du plan reste libre', () => {
    const r = row(withCaps({ [Z.pasillo]: 2 }));
    expect(r.full).toBe(true);
    expect(r.free).toBe(0);
  });

  it('sous le plafond, les tables libres du plan restent libres', () => {
    expect(row(withCaps({ [Z.pasillo]: 1 })).full).toBe(false);
  });

  it('sans plafond connu (aperçus de la Console), rien ne change', () => {
    expect(row(page({ taken: new Set([T(3)]), blockedTonight: new Set(), reservationsByZone: { [Z.pasillo]: 9 } })).full).toBe(false);
  });
});

describe('cas du club démo le 18/12 : places restantes au sens du paiement', () => {
  // Salon (Pasillo ici) : 2 tables, 2 réservations payées dont une seule placée (table 3). Bord de piste (Pista) : 2
  // tables, 1 réservation payée NON placée, ses deux tables libres sur le plan.
  const demo = page({
    zones: page().zones.map((z) => ({ ...z, tablesCount: z.id === Z.pasillo || z.id === Z.pista ? 2 : 0 })),
    reservationsByZone: { [Z.pasillo]: 2, [Z.pista]: 1 },
    taken: new Set([T(3)]),
    blockedTonight: new Set(),
  });
  const m = buildModel(vip3d, demo);
  const st = statesOf(m, contextOf(m, demo));
  const rows = new Map(zoneRows(m, st).map((r) => [r.catId, r]));

  it('Salon complet, ses tables éteintes et non réservables, absent du prix d\'appel', () => {
    expect(rows.get(Z.pasillo)).toMatchObject({ full: true, free: 0 });
    for (const id of catTableIds(m, Z.pasillo)) expect(st.get(id)?.state).not.toBe('free');
    expect(minPrice(m, [Z.pasillo], st)).toBeNull();
  });

  it('Bord de piste : 1 libre, pas 2 (la réservation sans table prend une place)', () => {
    expect(catTableIds(m, Z.pista).filter((id) => st.get(id)?.state === 'free').length).toBe(2);
    expect(rows.get(Z.pista)).toMatchObject({ full: false, free: 1 });
    expect(freeCount(m, catTableIds(m, Z.pista), st)).toBe(1);
  });
});
