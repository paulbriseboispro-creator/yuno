/**
 * Audit du 18/12 : navigation (C4), table prise (C3), vues d'une zone (C5, C7), une seule clé de vue (C2). Paquet
 * Casanova (seule Backstage a une vue rapprochée livrée) : Palco et Pista passent par le zoom calculé.
 */
import { describe, expect, it } from 'vitest';
import pkg from './fixtures/casanova-v1.json';
import { ARRIVAL_PAN, arrivalPanMs, arrivalU, buildModel, easeInOutSine, contextOf, fitView, framesOf, LABEL_GAP, LABEL_HALF, statesOf, toScreen, zoneKeyOf, zoneLabels, zoneView, type ImgSize, type Pack3dInput, type PageTablesInput } from '../model';
import { navStep, ROOM, tableRefusal, type Nav, type NavEvent, type NavInput } from '../nav';
import type { EventVip3d } from '../types';
import { NEUTRAL, tableHex } from '../draw';
import { flightTransform } from '../flight';

const vip3d = pkg as unknown as EventVip3d;
const Z = {
  cabina: '66120dd5-b358-4f35-ac52-d5b72fa3b443',
  pasillo: 'fd9f7ba9-4649-4efc-8aa4-cd65f985171d',
  palco: 'b0476718-7143-4c12-a270-c397925956a4',
  pista: '21dad245-b463-4d84-ad03-ba5640c97e9d',
};
const T = (n: number) => `ca5a0000-0000-4000-8000-00000000000${n}`;
const pack = (id: string, zoneId: string, basePrice: number): Pack3dInput => ({
  id, zoneId, name: id, basePrice, baseCapacity: 6, maxExtraPersons: 0, deposit: basePrice / 2, depositType: 'fixed', paymentMode: 'online', tablesCount: 0,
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
  // 2, 8 prises ; 6 bloquée ce soir.
  taken: new Set([T(2), T(8)]),
  blockedTonight: new Set([T(6)]),
  waitlist: false,
  ...over,
});

const input = (picks = true, guests?: number): NavInput => {
  const model = buildModel({ ...vip3d, client_picks: picks }, page());
  const ctx = contextOf(model, page(), guests);
  return { model, ctx, states: statesOf(model, ctx) };
};
const run = (inp: NavInput, nav: Nav, ...evs: NavEvent[]) => evs.reduce((r, ev) => navStep(inp, r.nav, ev), { nav } as ReturnType<typeof navStep>);
const zone = (z: string): Nav => ({ at: 'zone', zone: z });

describe('C4 : salle → zone → table, la même règle pour toutes les zones', () => {
  const inp = input();

  it('salle : toucher une table libre s\'arrête sur SA zone (Backstage, vue livrée), jamais sur la table', () => {
    expect(navStep(inp, ROOM, { type: 'tapTable', table: T(3) })).toEqual({ nav: zone('backstage') });
  });
  it('salle : toucher une table d\'une zone sans vue livrée (Palco) s\'arrête aussi sur la zone', () => {
    expect(navStep(inp, ROOM, { type: 'tapTable', table: T(5) })).toEqual({ nav: zone('alcova') });
  });
  it('salle : toucher une table PRISE zoome sur sa zone, sans rien ouvrir', () => {
    expect(navStep(inp, ROOM, { type: 'tapTable', table: T(8) })).toEqual({ nav: zone('pista') });
  });
  it('salle : toucher une zone (carte ou cadre) zoome sur la zone, même à un seul prix', () => {
    expect(navStep(inp, ROOM, { type: 'tapZone', zone: 'alcova' })).toEqual({ nav: zone('alcova') });
    expect(navStep(inp, ROOM, { type: 'tapZone', zone: 'backstage' })).toEqual({ nav: zone('backstage') });
    expect(navStep(inp, ROOM, { type: 'tapZone', zone: 'nulle-part' })).toEqual({ nav: ROOM });
  });
  it('zone : toucher la table voulue ouvre la table', () => {
    expect(navStep(inp, zone('backstage'), { type: 'tapTable', table: T(3) }).nav).toEqual({ at: 'table', zone: 'backstage', table: T(3), cat: Z.pasillo });
    expect(navStep(inp, zone('alcova'), { type: 'tapTable', table: T(7) }).nav).toEqual({ at: 'table', zone: 'alcova', table: T(7), cat: Z.palco });
  });
  it('zone : une carte de prix ouvre la première table libre de ce prix', () => {
    expect(navStep(inp, zone('backstage'), { type: 'tapCat', cat: Z.cabina }).nav).toEqual({ at: 'table', zone: 'backstage', table: T(1), cat: Z.cabina });
  });
  it('zone : une table d\'une AUTRE zone est neutre (toucher sans effet)', () => {
    expect(navStep(inp, zone('backstage'), { type: 'tapTable', table: T(5) })).toEqual({ nav: zone('backstage') });
  });
  it('retours : table → zone → salle → fermer', () => {
    const t: Nav = { at: 'table', zone: 'alcova', table: T(5), cat: Z.palco };
    expect(navStep(inp, t, { type: 'back' })).toEqual({ nav: zone('alcova') });
    expect(navStep(inp, zone('alcova'), { type: 'back' })).toEqual({ nav: ROOM });
    expect(navStep(inp, ROOM, { type: 'back' })).toEqual({ nav: ROOM, close: true });
  });
  it('parcours entier : salle → Backstage → table 3 → retour Backstage → retour salle', () => {
    const r = run(inp, ROOM, { type: 'tapTable', table: T(3) }, { type: 'tapTable', table: T(3) });
    expect(r.nav).toMatchObject({ at: 'table', table: T(3) });
    expect(run(inp, r.nav, { type: 'back' }).nav).toEqual(zone('backstage'));
    expect(run(inp, r.nav, { type: 'back' }, { type: 'back' }).nav).toEqual(ROOM);
  });
  it('vue d\'une table : le plan ne se touche pas', () => {
    const t: Nav = { at: 'table', zone: 'backstage', table: T(3), cat: Z.pasillo };
    expect(navStep(inp, t, { type: 'tapTable', table: T(1) })).toEqual({ nav: t });
  });
});

describe('C3 (D12) : une table prise ne s\'ouvre jamais, par aucun chemin', () => {
  const inp = input();
  const t3: Nav = { at: 'table', zone: 'backstage', table: T(3), cat: Z.pasillo };

  it('toucher sur le plan (zone) : refus « prise », on reste sur la zone', () => {
    expect(navStep(inp, zone('backstage'), { type: 'tapTable', table: T(2) })).toEqual({ nav: zone('backstage'), refused: { reason: 'taken', table: T(2), cat: Z.cabina } });
  });
  it('bloquée ce soir : refus « bloquée »', () => {
    expect(navStep(inp, zone('alcova'), { type: 'tapTable', table: T(6) }).refused?.reason).toBe('blocked');
  });
  it('trop petite pour le groupe : refus « trop petite »', () => {
    const big = input(true, 12);
    expect(navStep(big, zone('alcova'), { type: 'tapTable', table: T(5) }).refused?.reason).toBe('too_small');
  });
  it('lien de table partagé : refus, on reste sur la salle', () => {
    expect(navStep(inp, ROOM, { type: 'open', table: T(2), via: 'link' })).toEqual({ nav: ROOM, refused: { reason: 'taken', table: T(2), cat: Z.cabina } });
  });
  it('retour depuis « Vos infos » sur une table devenue prise : refus, on s\'arrête sur sa zone', () => {
    expect(navStep(inp, ROOM, { type: 'open', table: T(2), via: 'resume' })).toMatchObject({ nav: zone('backstage'), refused: { reason: 'taken' } });
  });
  it('liste : refus, on s\'arrête sur la zone de la table', () => {
    expect(navStep(inp, ROOM, { type: 'open', table: T(8), via: 'list' })).toMatchObject({ nav: zone('pista'), refused: { reason: 'taken' } });
  });
  it('flèches et étiquettes de la vue assise : refus, la vue reste sur la table d\'origine', () => {
    for (const via of ['arrow', 'tag', 'chip'] as const) expect(navStep(inp, t3, { type: 'open', table: T(2), via })).toMatchObject({ nav: t3, refused: { reason: 'taken' } });
  });
  it('une table libre s\'ouvre directement par lien, liste, flèche', () => {
    for (const via of ['link', 'list', 'arrow'] as const) expect(navStep(inp, ROOM, { type: 'open', table: T(4), via }).nav).toEqual({ at: 'table', zone: 'backstage', table: T(4), cat: Z.pasillo });
  });
  it('une catégorie entièrement prise : refus « complet » sur sa carte', () => {
    const full = { ...input(), states: statesOf(buildModel(vip3d, page()), contextOf(buildModel(vip3d, page()), { taken: new Set([T(1), T(2)]), blockedTonight: new Set() })) };
    expect(navStep(full, zone('backstage'), { type: 'tapCat', cat: Z.cabina }).refused?.reason).toBe('full');
  });
  it('tableRefusal : seule « libre » s\'ouvre', () => {
    expect(tableRefusal(inp.states, T(3))).toBeNull();
    expect(tableRefusal(inp.states, T(2))).toBe('taken');
    expect(tableRefusal(inp.states, 'inconnue')).toBe('taken');
  });
});

describe('C4, le club place lui-même (D10) : on choisit une zone, puis sa catégorie', () => {
  const inp = input(false);
  it('salle : une table ou une zone zoome sur la zone', () => {
    expect(navStep(inp, ROOM, { type: 'tapTable', table: T(1) })).toEqual({ nav: zone('backstage') });
  });
  it('zone : une table ou une carte ouvre la vue de SA catégorie (table représentative), retour = la zone', () => {
    const a = navStep(inp, zone('backstage'), { type: 'tapTable', table: T(4) });
    expect(a.nav).toMatchObject({ at: 'table', zone: 'backstage', cat: Z.pasillo });
    const b = navStep(inp, zone('backstage'), { type: 'tapCat', cat: Z.pasillo });
    expect(b.nav).toEqual(a.nav);
    expect(navStep(inp, a.nav, { type: 'back' }).nav).toEqual(zone('backstage'));
  });
});

describe('D10, paquet « une vue et un vol par prix » (règle du 11/12)', () => {
  // Paquet du club qui place : la vue assise n'existe que pour UNE table par prix (3 pour Pasillo, 1 pour Cabina).
  const strip = (keep: number[]): EventVip3d => {
    const tables = Object.fromEntries(Object.entries(vip3d.manifest.tables).map(([id, t]) => [id, keep.some((n) => T(n) === id) ? t : { ...t, seat: undefined }]));
    return { ...vip3d, client_picks: false, manifest: { ...vip3d.manifest, tables } };
  };
  const inp = (keep: number[]): NavInput => {
    const model = buildModel(strip(keep), page());
    const ctx = contextOf(model, page());
    return { model, ctx, states: statesOf(model, ctx) };
  };
  it('la vue d\'une catégorie est celle de la table qui a la vue, pas la table du milieu', () => {
    expect(navStep(inp([1, 4]), zone('backstage'), { type: 'tapCat', cat: Z.pasillo }).nav).toMatchObject({ at: 'table', table: T(4), cat: Z.pasillo });
    expect(navStep(inp([1, 3]), zone('backstage'), { type: 'tapCat', cat: Z.pasillo }).nav).toMatchObject({ at: 'table', table: T(3), cat: Z.pasillo });
  });
  it('même si la seule table qui a la vue est prise ce soir (elle illustre le prix, le club place)', () => {
    // Table 2 (Cabina) prise : la catégorie a encore la table 1 libre, la vue de la 2 sert d'illustration.
    expect(navStep(inp([2, 4]), zone('backstage'), { type: 'tapCat', cat: Z.cabina }).nav).toMatchObject({ at: 'table', table: T(2), cat: Z.cabina });
  });
});

describe('C4 sans dépendre du nombre de prix : une zone à un seul prix qui a une vue rapprochée se zoome', () => {
  // Backstage réduit à un seul prix (démo à venir : Backstage 1-4 à un prix).
  const one = (): NavInput => {
    const pg = page({ zones: page().zones.map((z) => (z.id === Z.pasillo ? { ...z, id: Z.cabina } : z)) });
    const plan = vip3d.plan_tables.map((t) => (t.zone_id === Z.pasillo ? { ...t, zone_id: Z.cabina } : t));
    const model = buildModel({ ...vip3d, plan_tables: plan }, pg);
    const ctx = contextOf(model, pg);
    return { model, ctx, states: statesOf(model, ctx) };
  };
  it('Backstage à un prix : pas « multi », mais salle → zone → table quand même, sur sa vue rapprochée', () => {
    const i = one();
    const bs = i.model.sectors.find((s) => s.id === 'backstage')!;
    expect(bs.multi).toBe(false);
    expect(zoneKeyOf(i.model, 'backstage')).toBe('zoom:backstage');
    expect(navStep(i, ROOM, { type: 'tapTable', table: T(3) }).nav).toEqual(zone('backstage'));
    expect(navStep(i, zone('backstage'), { type: 'tapTable', table: T(3) }).nav).toMatchObject({ at: 'table', table: T(3) });
  });
});

describe('C5 : cadrage d\'une zone à trois hauteurs d\'écran', () => {
  const { model } = input();
  const BAR = 96;
  const sizes: [string, number, number, number][] = [
    ['petit iPhone 375 × 667', 375, 667, 190],
    ['iPhone 16 Pro 402 × 874', 402, 874, 190],
    ['grand écran 1280 × 900', 1280, 900, 190],
  ];
  const im = (key: string): ImgSize => ({ width: model.manifest.views[key].size![0], height: model.manifest.views[key].size![1] });

  for (const [name, W, H, sheet] of sizes) {
    for (const s of model.sectors) {
      it(`${name} : toutes les tables de ${s.id} tiennent entre la barre et les cartes`, () => {
        const key = zoneKeyOf(model, s.id);
        const bot = H - sheet;
        const v = zoneView(model, s.id, key, im(key), W, BAR, bot)!;
        expect(v).not.toBeNull();
        expect(v.key).toBe(key);
        for (const id of s.tableIds) {
          const at = model.manifest.tables[id].at[key];
          const [x, y] = toScreen(v, im(key), at.c);
          const r = at.r * v.s;
          expect(x - r).toBeGreaterThanOrEqual(0);
          expect(x + r).toBeLessThanOrEqual(W);
          expect(y - r).toBeGreaterThanOrEqual(BAR);
          expect(y + r).toBeLessThanOrEqual(bot);
        }
        // Les étiquettes de prix de la zone aussi : jamais sous la barre, sous les cartes ni hors du bord.
        for (const l of zoneLabels(model, s.id, key, im(key))) {
          const [x, y] = toScreen(v, im(key), l.at);
          expect(x - LABEL_HALF[0]).toBeGreaterThanOrEqual(0);
          expect(x + LABEL_HALF[0]).toBeLessThanOrEqual(W);
          const [above, below] = l.up ? [2 * LABEL_HALF[1] + LABEL_GAP, -LABEL_GAP] : [LABEL_HALF[1], LABEL_HALF[1]];
          expect(y - above).toBeGreaterThanOrEqual(BAR);
          expect(y + below).toBeLessThanOrEqual(bot);
        }
        // La zone est plus grande que dans la salle entière (on zoome vraiment), sans dépasser 4 fois.
        const whole = fitView(key, im(key), W, BAR, bot).s;
        expect(v.s).toBeGreaterThanOrEqual(whole * 0.999);
        expect(v.s).toBeLessThanOrEqual(whole * (key === 'top' ? 2.5 : 4) + 1e-9);
      });
    }
    it(`${name} : la vue rapprochée livrée couvre la largeur ou tient entière (pas de vue coupée sur le côté)`, () => {
      const key = 'zoom:backstage';
      const v = zoneView(model, 'backstage', key, im(key), W, BAR, H - sheet)!;
      const w = im(key).width * v.s;
      if (w >= W) { expect(v.tx).toBeLessThanOrEqual(0); expect(v.tx + w).toBeGreaterThanOrEqual(W); } else { expect(v.tx).toBeGreaterThanOrEqual(0); expect(v.tx + w).toBeLessThanOrEqual(W); }
    });
  }

  for (const [name, W, H, sheet] of sizes) {
    it(`${name} : salle entière, aucune table sous les cartes ni sous la barre`, () => {
      const v = fitView('top', im('top'), W, BAR, H - sheet + 26);
      for (const id of model.order) {
        const at = model.manifest.tables[id].at.top;
        const [, y] = toScreen(v, im('top'), at.c);
        expect(y - at.r * v.s).toBeGreaterThanOrEqual(BAR);
        expect(y + at.r * v.s).toBeLessThanOrEqual(H - sheet);
      }
    });
  }

  it('Palco et Pista (pas de vue livrée) : zoom calculé sur la vue de haut, cadres d\'une seule zone', () => {
    expect(zoneKeyOf(model, 'alcova')).toBe('top');
    expect(zoneKeyOf(model, 'pista')).toBe('top');
    const fr = framesOf(model, 'top', im('top'), 'alcova');
    expect(fr.map((f) => f.catIds)).toEqual([[Z.palco]]);
    expect(framesOf(model, 'top', im('top')).length).toBe(3); // la salle entière garde ses trois cadres
  });
});

describe('C7 : dans la vue d\'une zone, les tables des autres zones restent neutres', () => {
  const { model } = input();
  it('table 5 (Palco) vue depuis Backstage : gris neutre, pas le violet de sa catégorie', () => {
    expect(tableHex(model, T(5), 'backstage')).toBe(NEUTRAL);
    expect(tableHex(model, T(5), 'alcova')).toBe('#B388FF');
    expect(tableHex(model, T(3), 'backstage')).toBe('#2E6BFF');
    expect(tableHex(model, T(5), null)).toBe('#B388FF'); // salle entière : chaque table a sa couleur
  });
});

describe('C6 : descente et arrivée', () => {
  it('l\'arrivée vise TOUJOURS le repère DJ de la table, sinon look_u, sinon tout droit', () => {
    expect(arrivalU({ look_u: 0.5, marks: [{ kind: 'bar', u: 0.2, v: 0.5 }, { kind: 'dj', u: 0.7, v: 0.5 }] })).toBe(0.7);
    expect(arrivalU({ look_u: 0.3, marks: [] })).toBe(0.3);
    expect(arrivalU(undefined)).toBe(0.5);
  });
  it('panoramique de raccord : aucun mouvement si la vidéo finit déjà sur le DJ, lent et proportionnel sinon, borné', () => {
    expect(arrivalPanMs(0)).toBe(0);
    expect(arrivalPanMs(0.3)).toBe(0);
    expect(arrivalPanMs(10)).toBe(ARRIVAL_PAN.min); // petit écart : jamais un coup sec
    expect(arrivalPanMs(-40)).toBe(1600);
    expect(arrivalPanMs(60)).toBe(2400);
    expect(arrivalPanMs(200)).toBe(ARRIVAL_PAN.max);
  });
  it('courbe douce : vitesse nulle au départ et à l\'arrivée, symétrique', () => {
    expect(easeInOutSine(0)).toBe(0);
    expect(easeInOutSine(1)).toBe(1);
    expect(easeInOutSine(0.5)).toBeCloseTo(0.5, 10);
    expect(easeInOutSine(0.01)).toBeLessThan(0.001); // départ doux
    expect(1 - easeInOutSine(0.99)).toBeLessThan(0.001); // arrivée douce
  });
  it('tables 3 à 7 du paquet Casanova : l\'arrivée vise leur repère DJ, plus look_u = 0,5', () => {
    const { model } = input();
    for (const n of [3, 4, 6, 7]) {
      const seat = model.manifest.tables[T(n)].seat!;
      const dj = seat.marks!.find((m) => m.kind === 'dj')!;
      expect(arrivalU(seat)).toBe(dj.u);
      expect(arrivalU(seat)).not.toBe(0.5);
    }
  });
  it('le cadre de la vidéo ne bouge que par transform : départ posé sur la vue, arrivée = identité', () => {
    const base = { h: 600, cx: 200, cy: 300 };
    expect(flightTransform(base, base)).toBe('translate(0px, 0px) scale(1)');
    expect(flightTransform({ h: 300, cx: 150, cy: 400 }, base)).toBe('translate(-50px, 100px) scale(0.5)');
  });
});
