import { describe, expect, it } from 'vitest';
import { buildTodo, featuredEvent, setupComplete, setupSteps, takenRatio } from '../rules';
import type { VipFigures, VipOverviewEvent } from '../../lib/types';

const fig = (o: Partial<VipFigures> = {}): VipFigures => ({
  tables_total: 22, tables_blocked: 0, tables_taken: 9, reservations: 9, to_place: 0, expected: 57, entered: 0, seated: 0,
  preorders: 0, orders_to_review: 0, orders_to_deliver: 0, requests_open: 0, paid_online: 2000, on_site_due: 4680,
  by_category: [], ...o,
});
const ev = (o: Partial<VipOverviewEvent>): VipOverviewEvent => ({
  event_id: 'e', title: 'X', start_at: '2026-12-13T22:30:00Z', end_at: null, image_url: null, tables_enabled: true,
  tables_sold_out: false, live: false, hosts: 0, money_visible: true, figures: fig(), ...o,
});

describe('soirée mise en avant', () => {
  it('celle en cours, sinon la plus proche', () => {
    expect(featuredEvent([])).toBeNull();
    expect(featuredEvent([ev({ event_id: 'b', start_at: '2026-12-20T22:00:00Z' }), ev({ event_id: 'a' })])?.event_id).toBe('a');
    expect(featuredEvent([ev({ event_id: 'a' }), ev({ event_id: 'l', live: true, start_at: '2026-12-30T22:00:00Z' })])?.event_id).toBe('l');
  });
});

describe('À traiter', () => {
  const base = { placementRequests: 0, tablesEnabled: true, hasEvent: true, hasPlan: true, categories: 3, menuItems: 8 };
  it('rien à faire', () => {
    expect(buildTodo({ ...base, figures: fig() })).toEqual([]);
  });
  it('chaque compteur mène à la bonne page, filtrée', () => {
    const t = buildTodo({ ...base, placementRequests: 2, figures: fig({ to_place: 1, preorders: 2, tables_blocked: 2, orders_to_review: 1, requests_open: 3 }) });
    expect(t.map((x) => x.key)).toEqual(['to_place', 'requests', 'orders_to_review', 'requests_open', 'preorders', 'blocked']);
    expect(t[0]).toMatchObject({ page: 'reservations', params: { filter: 'to_place' }, count: 1, tone: 'urgent' });
    expect(t[1].params).toEqual({ filter: 'requests' });
    expect(t[2].page).toBe('tonight');
    expect(t[5].page).toBe('plan');
  });
  it('compte qui démarre : plan, catégories, carte, tables fermées', () => {
    const t = buildTodo({ ...base, figures: fig(), hasPlan: false, categories: 0, menuItems: 0, tablesEnabled: false });
    expect(t.map((x) => x.key)).toEqual(['tables_closed', 'no_plan', 'no_categories', 'empty_menu']);
  });
  it('inconnu ≠ vide', () => {
    expect(buildTodo({ ...base, figures: null, hasPlan: null, categories: null, menuItems: null, tablesEnabled: null })).toEqual([]);
  });
  it('sans soirée, pas de compteur de soirée', () => {
    expect(buildTodo({ ...base, hasEvent: false, figures: fig({ to_place: 3 }), tablesEnabled: false })).toEqual([]);
  });
});

describe('pas à pas', () => {
  it('coche ce qui est fait, rien par défaut', () => {
    const s = setupSteps({ hasPlan: true, categories: 0, anyEventOpen: null });
    expect(s.map((x) => x.done)).toEqual([true, false, false]);
    expect(setupComplete(s)).toBe(false);
    expect(setupComplete(setupSteps({ hasPlan: true, categories: 2, anyEventOpen: true }))).toBe(true);
  });
  it('ratio borné', () => {
    expect(takenRatio(9, 22)).toBeCloseTo(0.409, 2);
    expect(takenRatio(30, 22)).toBe(1);
    expect(takenRatio(1, 0)).toBe(0);
  });
});
