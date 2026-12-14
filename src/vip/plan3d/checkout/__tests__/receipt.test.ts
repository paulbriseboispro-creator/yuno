import { describe, expect, it } from 'vitest';
import {
  buildTable3dReceipt, decideTable3d, formatReceiptMoney, roomReturnHref, tableNumberLabel, ticketZoneLabel,
  type Table3dPackPrice, type Table3dPricing,
} from '../receipt';
import { TABLE3D_WORDS, optInText, table3dWord } from '../words';

const pack: Table3dPackPrice = { basePrice: 800, baseCapacity: 6, extraPersonPrice: 50, maxExtraPersons: 2, paymentMode: 'online' };
// Ce que rend calculatePricing pour la table 3 de la maquette : acompte 50 %, frais 4 % de l'acompte.
const pricing: Table3dPricing = { totalPrice: 800, deposit: 400, managementFee: 16, toPay: 416, remainingBalance: 400, discount: 0 };

describe('buildTable3dReceipt', () => {
  it('range les montants de la maquette (table 3, 6 personnes)', () => {
    const r = buildTable3dReceipt(pack, pricing, 6);
    expect(r).toMatchObject({ minimum: 800, extraGuests: 0, fee: 16, total: 816, perPerson: 136, online: 416, atClub: 400, onSite: false, fullOnline: false });
  });

  it('le total = en ligne + au club, toujours', () => {
    const r = buildTable3dReceipt(pack, { ...pricing, totalPrice: 850, deposit: 425, managementFee: 17, toPay: 442, remainingBalance: 425 }, 7);
    expect(r.online + r.atClub).toBeCloseTo(r.total, 2);
    expect(r.extraGuests).toBe(1);
    expect(r.extraAmount).toBe(50);
  });

  it('arrondit le prix par personne à l\'euro supérieur', () => {
    const r = buildTable3dReceipt(pack, { ...pricing, managementFee: 16.4, toPay: 416.4 }, 6);
    expect(r.total).toBe(816.4);
    expect(r.perPerson).toBe(137);
  });

  it('formule réglée sur place : rien en ligne, pas de frais, tout au club', () => {
    const r = buildTable3dReceipt({ ...pack, paymentMode: 'on_site' }, { totalPrice: 800, deposit: 0, managementFee: 0, toPay: 0, remainingBalance: 800, discount: 0 }, 6);
    expect(r).toMatchObject({ onSite: true, fee: 0, online: 0, atClub: 800, total: 800 });
  });

  it('formule sans acompte : tout est payé en ligne', () => {
    const r = buildTable3dReceipt(pack, { totalPrice: 800, deposit: 800, managementFee: 25, toPay: 825, remainingBalance: 0, discount: 0 }, 6);
    expect(r.fullOnline).toBe(true);
    expect(r.online).toBe(825);
    expect(r.atClub).toBe(0);
  });

  it('borne le groupe à la capacité de la formule', () => {
    expect(buildTable3dReceipt(pack, pricing, 40).guests).toBe(8);
    expect(buildTable3dReceipt(pack, pricing, 0).guests).toBe(1);
  });

  it('garde la remise du calcul existant', () => {
    const r = buildTable3dReceipt(pack, { totalPrice: 760, deposit: 360, managementFee: 14.4, toPay: 374.4, remainingBalance: 400, discount: 40 }, 6);
    expect(r.discount).toBe(40);
    expect(r.total).toBe(774.4);
  });
});

describe('formatReceiptMoney', () => {
  it('sans centimes quand le montant est rond', () => {
    expect(formatReceiptMoney(800, 'fr-FR').replace(/\s/g, ' ')).toBe('800 €');
    expect(formatReceiptMoney(166.4, 'fr-FR')).toBe('166,40 €');
  });
});

describe('roomReturnHref', () => {
  it('rouvre la salle à la table, depuis la page Billets', () => {
    expect(roomReturnHref('/events/club/soiree', 'abc')).toBe('/events/club/soiree/billets?table=abc');
    expect(roomReturnHref('/events/club/soiree/', 'abc', { askGroup: true })).toBe('/events/club/soiree/billets?table=abc&guests=ask');
  });
});

describe('decideTable3d', () => {
  it('sans from=3d ou sans table : l\'écran d\'aujourd\'hui', () => {
    expect(decideTable3d({ from3d: false, tableId: 'a', ready: true, action: 'select' })).toBe('off');
    expect(decideTable3d({ from3d: true, tableId: null, ready: true, action: 'select' })).toBe('off');
  });
  it('attend les données', () => {
    expect(decideTable3d({ from3d: true, tableId: 'a', ready: false, action: null })).toBe('pending');
  });
  it('choisissable → maquette ; prise → salle ; le reste → écran d\'aujourd\'hui', () => {
    expect(decideTable3d({ from3d: true, tableId: 'a', ready: true, action: 'select' })).toBe('on');
    expect(decideTable3d({ from3d: true, tableId: 'a', ready: true, action: 'none' })).toBe('taken');
    expect(decideTable3d({ from3d: true, tableId: 'a', ready: true, action: 'upsell' })).toBe('off');
    expect(decideTable3d({ from3d: true, tableId: 'a', ready: true, action: 'too_small' })).toBe('off');
    expect(decideTable3d({ from3d: true, tableId: 'a', ready: true, action: null })).toBe('off');
  });
});

describe('tableNumberLabel', () => {
  it('retire le mot « Table »', () => {
    expect(tableNumberLabel('Table 3')).toBe('3');
    expect(tableNumberLabel('Mesa 12')).toBe('12');
    expect(tableNumberLabel('Carré VIP')).toBe('Carré VIP');
  });
});

describe('mots', () => {
  it('trois langues, mêmes variables', () => {
    for (const [key, triple] of Object.entries(TABLE3D_WORDS)) {
      const vars = triple.map((s) => (s.match(/\{\w+\}/g) ?? []).sort().join(','));
      expect(new Set(vars).size, key).toBe(1);
      triple.forEach((s) => expect(s.trim(), key).not.toBe(''));
    }
  });
  it('remplace les variables, anglais par défaut', () => {
    expect(table3dWord('fr', 'taken', { table: 3 })).toBe('La table 3 est déjà prise');
    expect(table3dWord('de', 'cta')).toBe('Continue to payment');
  });
});

describe('optInText', () => {
  it('élide devant une voyelle, jamais devant Y', () => {
    expect(optInText('fr', 'Amoris')).toBe("Recevoir les prochaines soirées d'Amoris par e-mail (facultatif)");
    expect(optInText('fr', 'Yuno')).toBe('Recevoir les prochaines soirées de Yuno par e-mail (facultatif)');
    expect(optInText('es', 'Amoris')).toBe('Recibir las próximas fiestas de Amoris por e-mail (opcional)');
  });
});

describe('ticketZoneLabel', () => {
  const sq = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][];
  const manifest = {
    sectors: [
      { id: 'backstage', name: 'Backstage', poly: { top: sq(0.5, 0, 1, 0.5) } },
      { id: 'pista', name: 'Pasillo', poly: { top: sq(0, 0.5, 0.5, 1) } },
      { id: 'sans-nom', poly: { top: sq(0, 0, 0.5, 0.5) } },
    ],
    tables: {
      t3: { at: { top: { c: [0.7, 0.3] as [number, number], r: 10 } } },
      t8: { at: { top: { c: [0.2, 0.8] as [number, number], r: 10 } } },
      t1: { at: { top: { c: [0.2, 0.2] as [number, number], r: 10 } } },
      t9: { at: { top: { c: [0.9, 0.9] as [number, number], r: 10 } } },
    },
  };
  it('secteur · catégorie quand ils diffèrent', () => {
    expect(ticketZoneLabel(manifest, 't3', 'Pasillo')).toBe('Backstage · Pasillo');
  });
  it('la catégorie seule : même nom, secteur sans nom, hors secteur, sans paquet', () => {
    expect(ticketZoneLabel(manifest, 't8', 'pasillo')).toBe('pasillo');
    expect(ticketZoneLabel(manifest, 't1', 'Cabina')).toBe('Cabina');
    expect(ticketZoneLabel(manifest, 't9', 'Pista')).toBe('Pista');
    expect(ticketZoneLabel(null, 't3', 'Pasillo')).toBe('Pasillo');
  });
});
