import { describe, expect, it } from 'vitest';
import {
  bottleErrors, categoryChangeKind, categoryErrors, clientPays, depositAmount, eventRatesView, groupByFamily, moveInFamily,
  paymentOf, percentValid, priceForEvent, priceWithPercent, type CategoryDraft,
} from '../rates';

const base: CategoryDraft = { name: 'VIP', color: '#E8192C', capacity: 6, price: 600, payment: 'deposit', deposit: 200 };

describe('clientPays', () => {
  it('acompte : frais de 4 % sur l’acompte, reste au club', () => {
    const p = clientPays(600, 'deposit', 200);
    expect(p).toMatchObject({ deposit: 200, fee: 8, toPayNow: 208, restAtClub: 400, online: true });
  });
  it('tout en ligne : le total est payé, rien au club', () => {
    const p = clientPays(600, 'full', 0);
    expect(p.deposit).toBe(600);
    expect(p.restAtClub).toBe(0);
  });
  it('règle au club : rien en ligne, pas de frais', () => {
    expect(clientPays(600, 'on_site', 0)).toMatchObject({ toPayNow: 0, fee: 0, restAtClub: 600, online: false });
  });
  it('frais bornés entre 0,99 € et 25 €', () => {
    expect(clientPays(100, 'deposit', 10).fee).toBe(0.99);
    expect(clientPays(5000, 'full', 0).fee).toBe(25);
  });
});

describe('paymentOf / depositAmount', () => {
  it('lit le mode comme le pro le voit', () => {
    expect(paymentOf({ payment_mode: 'on_site', deposit: 0, deposit_type: 'fixed', price: 500 })).toBe('on_site');
    expect(paymentOf({ payment_mode: 'online', deposit: 0, deposit_type: 'fixed', price: 500 })).toBe('full');
    expect(paymentOf({ payment_mode: 'online', deposit: 150, deposit_type: 'fixed', price: 500 })).toBe('deposit');
  });
  it('convertit un acompte en pourcentage', () => {
    expect(depositAmount({ deposit: 30, deposit_type: 'percentage', price: 500 })).toBe(150);
  });
});

describe('categoryErrors', () => {
  it('accepte une catégorie complète', () => expect(categoryErrors(base)).toEqual([]));
  it('refuse nom vide, couleur, places, prix, acompte', () => {
    expect(categoryErrors({ ...base, name: ' ', color: 'red', capacity: 0, price: -1, deposit: 0 }))
      .toEqual(['name', 'color', 'capacity', 'price', 'deposit']);
  });
  it('un acompte supérieur au prix est refusé, hors mode acompte il est ignoré', () => {
    expect(categoryErrors({ ...base, deposit: 700 })).toEqual(['deposit']);
    expect(categoryErrors({ ...base, payment: 'full', deposit: null })).toEqual([]);
  });
});

describe('categoryChangeKind', () => {
  it('distingue création, baisse de prix, conditions et simple habillage', () => {
    expect(categoryChangeKind(null, base)).toBe('create');
    expect(categoryChangeKind(base, { ...base, price: 500 })).toBe('price_down');
    expect(categoryChangeKind(base, { ...base, price: 700 })).toBe('terms');
    expect(categoryChangeKind(base, { ...base, name: 'Ultra' })).toBe('cosmetic');
  });
});

describe('tarif de soirée', () => {
  const cats = [{ default_pack_id: 'a', price: 600 }, { default_pack_id: 'b', price: 1000 }];
  it('habituel, pourcentage, prix propres', () => {
    expect(eventRatesView([], cats)).toEqual({ kind: 'standard' });
    expect(eventRatesView([{ packId: 'a', customPrice: 900, percent: 50 }, { packId: 'b', customPrice: 1500, percent: 50 }], cats)).toEqual({ kind: 'percent', percent: 50 });
    expect(eventRatesView([{ packId: 'a', customPrice: 700 }, { packId: 'b', customPrice: 1000 }], cats)).toEqual({ kind: 'custom', count: 1 });
    expect(eventRatesView([{ packId: 'a', customPrice: 600 }], cats)).toEqual({ kind: 'standard' });
  });
  it('prix d’une catégorie pour une soirée', () => {
    expect(priceForEvent(cats[0], [{ packId: 'a', customPrice: 900 }])).toBe(900);
    expect(priceForEvent(cats[1], [{ packId: 'a', customPrice: 900 }])).toBe(1000);
  });
  it('pourcentage borné comme la RPC', () => {
    expect(priceWithPercent(600, 50)).toBe(900);
    expect(percentValid(-91)).toBe(false);
    expect(percentValid(500)).toBe(true);
    expect(percentValid(null)).toBe(false);
  });
});

describe('carte', () => {
  const items = [
    { id: '1', category: 'vodka', position: 1, name: 'B' }, { id: '2', category: 'champagne', position: 0, name: 'Z' },
    { id: '3', category: 'vodka', position: 0, name: 'A' }, { id: '4', category: 'zz', position: null, name: 'Q' },
  ];
  it('familles dans l’ordre de la carte client, bouteilles par position', () => {
    const g = groupByFamily(items);
    expect(g.map((x) => x.family)).toEqual(['champagne', 'vodka', 'zz']);
    expect(g[1].items.map((i) => i.id)).toEqual(['3', '1']);
  });
  it('déplacer renvoie les nouvelles positions de la famille', () => {
    expect(moveInFamily(items.filter((i) => i.category === 'vodka'), '3', 1)).toEqual([{ id: '1', position: 0 }, { id: '3', position: 1 }]);
    expect(moveInFamily(items.filter((i) => i.category === 'vodka'), '3', -1)).toEqual([]);
  });
  it('bouteille : nom et prix, un diluant peut être gratuit', () => {
    expect(bottleErrors({ name: '', category: 'vodka', price: 0, volume_cl: 70 })).toEqual(['name', 'price']);
    expect(bottleErrors({ name: 'Eau', category: 'mixer', price: 0, volume_cl: null })).toEqual([]);
  });
});
