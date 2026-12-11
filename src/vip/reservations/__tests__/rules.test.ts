import { describe, expect, it } from 'vitest';
import {
  categoryPrices, filterCounts, fold, isPlacementRequest, matchesQuery, placementPreview, resaActions, visibleReservations,
} from '../rules';
import type { VipReservation } from '../../lib/types';

const base: VipReservation = {
  id: 'r', full_name: 'Inès Martin', short_name: 'Inès M.', phone: '+33 6 12 34 56 78', guest_count: 4, zone_id: 'z-floor',
  pack_id: 'p-floor', status: 'paid', vip_status: 'waiting', assigned_table_id: null, requested_table_id: null,
  placement_status: null, placement_adjustment: null, checked_in_at: null, entry_scanned: false, entry_scanned_at: null,
  finished_at: null, created_at: '2026-12-13T20:00:00Z', remarks: null, payment_mode: 'online', purchase_source: null,
  attribution_channel: null, attribution_label: null, arrival_deadline: null, total_price: 300, minimum_spend: 300,
  deposit: 100, refund_amount: 0, consumed: 0, guests_total: 0, guests_in: 0,
};
const r = (o: Partial<VipReservation>): VipReservation => ({ ...base, ...o });

describe('recherche et filtres', () => {
  it('plie accents et casse', () => {
    expect(fold('  Inès ')).toBe('ines');
    expect(matchesQuery(base, 'ines')).toBe(true);
    expect(matchesQuery(base, 'mart')).toBe(true);
    expect(matchesQuery(base, '5678')).toBe(true);
    expect(matchesQuery(base, '56')).toBe(false);
    expect(matchesQuery(base, 'u1', 'U1')).toBe(true);
  });

  it('compte les filtres', () => {
    const list = [
      r({ id: 'a' }),
      r({ id: 'b', assigned_table_id: 't1' }),
      r({ id: 'c', payment_mode: 'on_site', assigned_table_id: 't2' }),
      r({ id: 'd', placement_status: 'requested', requested_table_id: 't9' }),
      r({ id: 'e', status: 'refunded' }),
      r({ id: 'f', vip_status: 'active', assigned_table_id: 't3' }),
    ];
    const c = filterCounts(list);
    expect(c.to_place).toBe(2);
    expect(c.requests).toBe(1);
    expect(c.on_site).toBe(1);
    expect(c.online).toBe(4);
    expect(c.cancelled).toBe(1);
    expect(c.arrived).toBe(1);
  });

  it('« Toutes » cache les annulées sauf si on cherche un nom', () => {
    const list = [r({ id: 'a' }), r({ id: 'e', status: 'refunded', full_name: 'Zoé' })];
    expect(visibleReservations(list, 'all', '', () => null).map((x) => x.id)).toEqual(['a']);
    expect(visibleReservations(list, 'all', 'zoe', () => null).map((x) => x.id)).toEqual(['e']);
    expect(visibleReservations(list, 'cancelled', '', () => null).map((x) => x.id)).toEqual(['e']);
  });

  it('une demande de table n’en est plus une une fois la table donnée', () => {
    expect(isPlacementRequest(r({ placement_status: 'requested', requested_table_id: 't' }))).toBe(true);
    expect(isPlacementRequest(r({ placement_status: 'requested', requested_table_id: 't', assigned_table_id: 't' }))).toBe(false);
    expect(isPlacementRequest(r({ placement_status: 'approved', requested_table_id: 't' }))).toBe(false);
  });
});

describe('aperçu d’un placement', () => {
  const cats = [
    { zone_id: 'z-floor', name: 'Floor', color: '#3B82F6', price: 300 },
    { zone_id: 'z-vip', name: 'VIP', color: '#A855F7', price: 600 },
  ];
  it('même catégorie : libre', () => {
    const p = placementPreview(base, { id: 't1', zoneId: 'z-floor', capacity: 4 }, cats, new Set());
    expect(p).toMatchObject({ sameCategory: true, needsAdjustment: false, difference: 0, blocked: false, tooSmall: false });
  });
  it('autre catégorie plus chère : différence = prix de la soirée − prix payé', () => {
    const p = placementPreview(base, { id: 't2', zoneId: 'z-vip', capacity: 6 }, cats, new Set());
    expect(p).toMatchObject({ sameCategory: false, needsAdjustment: true, difference: 300, cheaper: false });
    expect(p.targetCategory?.name).toBe('VIP');
  });
  it('autre catégorie moins chère : rien à demander', () => {
    const p = placementPreview(r({ zone_id: 'z-vip', total_price: 600 }), { id: 't', zoneId: 'z-floor' }, cats, new Set());
    expect(p).toMatchObject({ needsAdjustment: true, difference: 0, cheaper: true });
  });
  it('table bloquée et trop petite : dit, pas refusé', () => {
    const p = placementPreview(r({ guest_count: 8 }), { id: 't3', zoneId: 'z-floor', capacity: 4, maxExtraPersons: 2 }, cats, new Set(['t3']));
    expect(p).toMatchObject({ blocked: true, tooSmall: true, seats: 6 });
    expect(placementPreview(base, { id: 't4', zoneId: 'z-floor', blocked: true }, cats, new Set()).blocked).toBe(true);
  });
});

describe('prix des catégories pour la soirée', () => {
  it('tarif de la soirée d’abord, sinon prix de base', () => {
    const out = categoryPrices(
      [{ zone_id: 'z1', name: 'Floor', color: '#fff', default_pack_id: 'p1' }, { zone_id: 'z2', name: 'VIP', color: '#fff', default_pack_id: null }],
      [{ id: 'p1', zone_id: 'z1', base_price: 300 }, { id: 'p2', zone_id: 'z2', base_price: 600 }],
      [{ packId: 'p1', customPrice: '450' }, { packId: 'bad', customPrice: -1 }],
    );
    expect(out.map((c) => c.price)).toEqual([450, 600]);
    expect(categoryPrices([{ zone_id: 'z', name: 'X', color: '#fff', default_pack_id: null }], [], null)[0].price).toBeNull();
  });
});

describe('gestes permis', () => {
  it('à placer', () => {
    expect(resaActions(base)).toMatchObject({ place: true, move: false, unplace: false, arrived: true, noShow: true, cancel: true });
  });
  it('placée puis installée', () => {
    expect(resaActions(r({ assigned_table_id: 't' }))).toMatchObject({ place: false, move: true, unplace: true, arrived: true });
    expect(resaActions(r({ assigned_table_id: 't', vip_status: 'active' }))).toMatchObject({ move: true, unplace: false, arrived: false, noShow: false, cancel: true });
  });
  it('arrivé : plus d’absent', () => {
    expect(resaActions(r({ assigned_table_id: 't', checked_in_at: '2026-12-13T23:00:00Z' }))).toMatchObject({ arrived: false, noShow: false, move: true });
  });
  it('annulée : rien', () => {
    expect(Object.values(resaActions(r({ status: 'refunded' }))).some(Boolean)).toBe(false);
  });
  it('demande de table à traiter', () => {
    expect(resaActions(r({ placement_status: 'requested', requested_table_id: 't9' })).answerRequest).toBe(true);
  });
});
