import { describe, expect, it } from 'vitest';
import { planBounds, tableNumber, toPlanV2, isRoundShape } from '../plan';
import { isExtraTableOf, orderStage, reservationAtTable, reservationStage, tableState, reservationNeedsAttention, tableColors, VIP_STATE_COLORS, CLIENT_TAKEN_LOOK, readableInkOn } from '../states';
import { groupReservations, includedLeft, neighborTables, onSiteDue, sortReservations, tablesThatFit, fitsWell } from '../rules';
import { vipHref, vipLegacyHref, vipLegacyTarget, vipPageOf, consolePrefixOf, vipPagesAllowed } from '../routes';
import { parseVipError, vipSurfaceFor } from '../rpc';
import { clientTableAction, elementLabelSize } from '../plan';
import { defaultVipEvent } from '../hooks';
import type { VipReservation } from '../types';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const T3 = '33333333-3333-4333-8333-333333333333';
const Z1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const Z2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function resa(p: Partial<VipReservation> & { id: string }): VipReservation {
  return {
    full_name: 'Thomas Simon', short_name: 'Thomas S.', phone: null, guest_count: 4, zone_id: Z1, pack_id: null,
    status: 'paid', vip_status: 'waiting', assigned_table_id: null, requested_table_id: null, placement_status: 'none',
    placement_adjustment: null, checked_in_at: null, entry_scanned: false, entry_scanned_at: null, finished_at: null,
    created_at: '2026-12-01T10:00:00Z', remarks: null, payment_mode: 'online', purchase_source: null,
    attribution_channel: null, attribution_label: null, arrival_deadline: null, total_price: 600, minimum_spend: 600,
    deposit: 200, refund_amount: 0, consumed: 0, guests_total: 0, guests_in: 0, ...p,
  };
}

describe('toPlanV2', () => {
  it('lit un plan v1 sans perdre un champ de table', () => {
    const v1 = { tables: [{ id: T1, name: 'Table 1', x: 10, y: 20, width: 40, height: 40, zoneId: Z1, packId: 'p', capacity: 6, maxExtraPersons: 2, extraPersonPrice: 50, shape: 'rectangle', custom: 'gardé' }], zoneAreas: [{ id: 'a', zoneId: Z1, x: 0, y: 0, width: 10, height: 10 }], bgOffset: { x: 1, y: 2 }, bgScale: 1.5, showTableLabels: true };
    const p = toPlanV2(v1);
    expect(p.version).toBe(2);
    expect(p.canvas).toEqual({ width: 600, height: 400 });
    expect(p.walls).toEqual([]);
    expect(p.tables[0]).toMatchObject({ id: T1, packId: 'p', capacity: 6, extraPersonPrice: 50, custom: 'gardé' });
    expect(p.zoneAreas).toHaveLength(1);
    expect(p.bgOffset).toEqual({ x: 1, y: 2 });
    expect(p.showTableLabels).toBe(true);
  });
  it('écarte les tables sans id uuid et les doublons, garde murs et éléments v2', () => {
    const p = toPlanV2({
      tables: [{ id: 'pas-un-uuid', x: 0, y: 0 }, { id: T1, name: 'A', x: 0, y: 0, width: 10, height: 10 }, { id: T1, name: 'B', x: 0, y: 0 }],
      walls: [{ id: 'w', points: [[0, 0], [10, 0]] }, { id: 'court', points: [[0, 0]] }],
      elements: [{ id: 'e', kind: 'dj', x: 1, y: 1, width: 5, height: 5, rotation: 37 }, { kind: 'inconnu', x: 0, y: 0 }],
      labels: [{ text: 'FLOOR', x: 1, y: 1 }, { text: '  ', x: 0, y: 0 }],
    });
    expect(p.tables.map((t) => t.name)).toEqual(['A']);
    expect(p.walls.map((w) => w.id)).toEqual(['w']);
    expect(p.elements[0]).toMatchObject({ kind: 'dj', rotation: 37 });
    expect(p.elements[1].kind).toBe('custom');
    expect(p.labels).toHaveLength(1);
  });
  it('rend un plan vide sur un layout absent ou abîmé', () => {
    for (const bad of [null, undefined, 'x', [], { tables: 'x' }]) expect(toPlanV2(bad).tables).toEqual([]);
  });
  it('numéro, forme ronde, boîte', () => {
    expect(tableNumber({ name: 'Table 12' })).toBe('12');
    expect(tableNumber({ name: 'U1', number: ' U1 ' })).toBe('U1');
    expect(isRoundShape('circle')).toBe(true);
    expect(isRoundShape('square')).toBe(false);
    const b = planBounds(toPlanV2({ tables: [{ id: T1, x: 100, y: 50, width: 20, height: 20 }] }), 0);
    expect(b).toEqual({ x: 100, y: 50, width: 20, height: 20 });
  });
});

describe('états', () => {
  it('étapes d’une réservation', () => {
    expect(reservationStage(resa({ id: 'a' }))).toBe('to_place');
    expect(reservationStage(resa({ id: 'a', assigned_table_id: T1 }))).toBe('placed');
    expect(reservationStage(resa({ id: 'a', assigned_table_id: T1, entry_scanned: true }))).toBe('arrived');
    expect(reservationStage(resa({ id: 'a', checked_in_at: 'x' }))).toBe('arrived');
    expect(reservationStage(resa({ id: 'a', vip_status: 'active' }))).toBe('seated');
    expect(reservationStage(resa({ id: 'a', vip_status: 'finished' }))).toBe('done');
    expect(reservationStage(resa({ id: 'a', vip_status: 'no_show' }))).toBe('no_show');
    expect(reservationStage(resa({ id: 'a', status: 'refunded', vip_status: 'active' }))).toBe('cancelled');
    expect(reservationStage(resa({ id: 'a', status: 'pending' }))).toBe('cancelled');
  });
  it('états d’une table', () => {
    const blockedIds = new Set([T3]);
    const reservations = [
      resa({ id: 'r1', assigned_table_id: T1, vip_status: 'active' }),
      resa({ id: 'r2', assigned_table_id: T2, entry_scanned: true }),
      resa({ id: 'old', assigned_table_id: T3, vip_status: 'finished' }),
    ];
    const ctx = { reservations, blockedIds };
    expect(tableState({ id: T1 }, ctx)).toBe('seated');
    expect(tableState({ id: T2 }, ctx)).toBe('arrived');
    expect(tableState({ id: T3 }, ctx)).toBe('blocked');
    expect(tableState({ id: 'x', blocked: true }, ctx)).toBe('blocked');
    expect(tableState({ id: 'y' }, ctx)).toBe('free');
  });
  it('commandes et pastille rouge', () => {
    expect(orderStage('pending')).toBe('review');
    expect(orderStage('preparing')).toBe('deliver');
    expect(orderStage('served')).toBe('delivered');
    expect(orderStage('refused')).toBe('refused');
    expect(reservationNeedsAttention('r', [{ reservation_id: 'r', status: 'confirmed' }], [])).toBe(false);
    expect(reservationNeedsAttention('r', [{ reservation_id: 'r', status: 'pending' }], [])).toBe(true);
    expect(reservationNeedsAttention('r', [], [{ reservation_id: 'r', status: 'ack' }])).toBe(true);
  });
  it('couleurs : la couleur dit la catégorie, le remplissage dit l’état (décision du 18/12)', () => {
    expect(tableColors('free', '#A78BFA')).toMatchObject({ fill: VIP_STATE_COLORS.freeFill, stroke: '#A78BFA', seatedMark: false });
    for (const st of ['reserved', 'arrived', 'seated'] as const) {
      expect(tableColors(st, '#A78BFA')).toMatchObject({ fill: '#A78BFA', stroke: '#A78BFA' });
    }
    expect(tableColors('reserved', '#A78BFA')).toMatchObject({ pulse: false, seatedMark: false });
    expect(tableColors('arrived', '#A78BFA')).toMatchObject({ pulse: true, seatedMark: false });
    expect(tableColors('seated', '#A78BFA')).toMatchObject({ pulse: false, seatedMark: true });
    expect(tableColors('blocked', '#A78BFA').hatched).toBe(true);
    // Page client (D12) : la table prise reste blanche, jamais à la couleur de sa catégorie.
    expect(CLIENT_TAKEN_LOOK.fill).toBe(VIP_STATE_COLORS.reserved);
  });
  it('numéro auto-contrasté sur une table pleine', () => {
    expect(readableInkOn('#E8192C')).toBe('#FFFFFF');
    expect(readableInkOn('#7C3AED')).toBe('#FFFFFF');
    expect(readableInkOn('#2DD4BF')).toBe('#0A0A0A');
    expect(readableInkOn('#FBBF24')).toBe('#0A0A0A');
    expect(readableInkOn('#FFFFFF')).toBe('#0A0A0A');
    expect(readableInkOn('#fff')).toBe('#0A0A0A');
    expect(readableInkOn('rgb(1,2,3)')).toBe('#FFFFFF');
    expect(tableColors('reserved', '#2DD4BF').text).toBe('#0A0A0A');
  });
});

describe('règles', () => {
  it('classe « à placer » d’abord, puis par catégorie, puis par étape', () => {
    const list = [
      resa({ id: 'seatedZ1', zone_id: Z1, vip_status: 'active', assigned_table_id: T1 }),
      resa({ id: 'placedZ2', zone_id: Z2, assigned_table_id: T2 }),
      resa({ id: 'toplaceZ2', zone_id: Z2 }),
      resa({ id: 'arrivedZ1', zone_id: Z1, assigned_table_id: T3, checked_in_at: 'x' }),
    ];
    expect(sortReservations(list, 'category', [Z1, Z2]).map((r) => r.id)).toEqual(['toplaceZ2', 'arrivedZ1', 'seatedZ1', 'placedZ2']);
    expect(sortReservations(list, 'status').map((r) => r.id)).toEqual(['toplaceZ2', 'arrivedZ1', 'placedZ2', 'seatedZ1']);
    expect(groupReservations(list, [Z1, Z2]).map((g) => g.key)).toEqual(['to_place', Z1, Z2]);
  });
  it('heure : 01:00 passe après 23:30', () => {
    const list = [resa({ id: 'late', arrival_deadline: '01:00', assigned_table_id: T1 }), resa({ id: 'early', arrival_deadline: '23:30', assigned_table_id: T2 })];
    expect(sortReservations(list, 'time').map((r) => r.id)).toEqual(['early', 'late']);
  });
  it('tables qui conviennent : libres, même catégorie et assez de places d’abord', () => {
    const tables = [
      { id: T1, name: 'Table 1', x: 0, y: 0, width: 1, height: 1, zoneId: Z1, capacity: 6 },
      { id: T2, name: 'Table 2', x: 0, y: 0, width: 1, height: 1, zoneId: Z1, capacity: 2 },
      { id: T3, name: 'Table 3', x: 0, y: 0, width: 1, height: 1, zoneId: Z2, capacity: 10 },
    ];
    const ctx = { reservations: [] as VipReservation[], blockedIds: new Set<string>() };
    const fits = tablesThatFit(resa({ id: 'r', zone_id: Z1, guest_count: 5 }), tables, ctx);
    expect(fits.map((f) => f.table.id)).toEqual([T1, T2, T3]);
    expect(fits.filter(fitsWell).map((f) => f.table.id)).toEqual([T1]);
    const taken = { reservations: [resa({ id: 'x', assigned_table_id: T1 })], blockedIds: new Set([T2]) };
    expect(tablesThatFit(resa({ id: 'r', zone_id: Z1 }), tables, taken, { sameCategoryOnly: true })).toEqual([]);
  });
  it('crédit restant : jamais un cumul au-delà', () => {
    expect(includedLeft(600, 420)).toBe(180);
    expect(includedLeft(600, 600)).toBeNull();
    expect(includedLeft(600, 900)).toBeNull();
    expect(includedLeft(0, 0)).toBeNull();
    expect(onSiteDue(1500, 500)).toBe(1000);
    expect(onSiteDue(1500, null)).toBeNull();
  });
});

describe('routes', () => {
  it('adresses des pages', () => {
    expect(vipHref('/owner', 'home')).toBe('/owner/vip');
    expect(vipHref('/organizer-app', 'tonight', 'e1')).toBe('/organizer-app/vip/tonight?event=e1');
    expect(vipPageOf('/manager/vip/plan')).toBe('plan');
    expect(vipPageOf('/owner/vip')).toBe('home');
    expect(vipPageOf('/owner/vip-service')).toBeNull();
    expect(consolePrefixOf('/crm/x')).toBeNull();
  });
  it('anciennes adresses → la page qui répond, paramètres gardés sauf tab', () => {
    expect(vipLegacyTarget('/owner/vip-service')).toBe('/owner/vip');
    expect(vipLegacyTarget('/owner/vip-service', '?tab=reservations&event=e1')).toBe('/owner/vip/reservations?event=e1');
    expect(vipLegacyTarget('/manager/vip-service', '?tab=menu')).toBe('/manager/vip/menu');
    expect(vipLegacyTarget('/owner/vip-service', '?tab=staff')).toBe('/owner/vip/tonight');
    expect(vipLegacyTarget('/owner/tables', '?tab=zones')).toBe('/owner/vip/rates');
    expect(vipLegacyTarget('/organizer-app/tables', '?tab=rooms')).toBe('/organizer-app/vip/plan');
    expect(vipLegacyTarget('/organizer-app/tables', '?event=e2')).toBe('/organizer-app/vip/rates?event=e2');
    expect(vipLegacyTarget('/owner/events')).toBeNull();
    expect(vipLegacyTarget('/promoter/tables')).toBeNull();
  });
  it('lien de secours des coquilles vers la page qui répond aujourd’hui', () => {
    expect(vipLegacyHref('/owner', 'reservations')).toBe('/owner/vip-service?tab=reservations');
    expect(vipLegacyHref('/organizer-app', 'menu')).toBe('/organizer-app/tables');
    expect(vipLegacyHref('/manager', 'plan')).toBe('/manager/tables');
    expect(vipLegacyHref('/manager', 'tonight')).toBe('/manager/vip-service');
  });
});

describe('erreurs des RPC', () => {
  it('codes stables', () => {
    expect(parseVipError('orders_open:2')).toEqual({ code: 'orders_open', detail: '2' });
    expect(parseVipError('vip_rates_invalid:price').code).toBe('vip_rates_invalid');
    expect(parseVipError('vip_category_not_found').code).toBe('vip_category_not_found');
    expect(parseVipError('vip_brief_invalid:length').code).toBe('vip_brief_invalid');
    expect(parseVipError('vip_sections_invalid:zone').code).toBe('vip_sections_invalid');
    expect(parseVipError('order_state:served').code).toBe('order_state');
    expect(parseVipError('vip_category_invalid:deposit').code).toBe('vip_category_invalid');
    expect(parseVipError('TypeError: Failed to fetch').code).toBe('network');
    expect(parseVipError('permission denied for function vip_tonight').code).toBe('not_allowed');
    expect(parseVipError('boom').code).toBe('generic');
    expect(parseVipError('vip_add_invalid:name')).toEqual({ code: 'vip_add_invalid', detail: 'name' });
    expect(parseVipError('table_is_main').code).toBe('table_is_main');
    expect(parseVipError('vip_plan_invalid:duplicate_number:12')).toEqual({ code: 'vip_plan_duplicate_number', detail: '12' });
    expect(parseVipError('vip_plan_invalid:too_many_tables').code).toBe('vip_plan_invalid');
    expect(parseVipError('vip_moment_state:done').code).toBe('vip_moment_invalid');
    expect(parseVipError('vip_sale_invalid:method')).toEqual({ code: 'vip_sale_invalid', detail: 'method' });
    expect(parseVipError('menu item unavailable').code).toBe('vip_menu_item_unavailable');
  });
});

describe('soirée par défaut', () => {
  const now = Date.parse('2026-12-13T23:00:00Z');
  const ev = (id: string, start: string, end: string | null = null) => ({ id, title: id, startAt: start, endAt: end, tablesEnabled: true });
  it('en cours, sinon la prochaine, sinon la dernière passée', () => {
    expect(defaultVipEvent([ev('past', '2026-12-01T22:00:00Z'), ev('live', '2026-12-13T22:30:00Z'), ev('next', '2026-12-19T22:00:00Z')], now)).toBe('live');
    expect(defaultVipEvent([ev('past', '2026-12-01T22:00:00Z'), ev('next2', '2026-12-31T22:00:00Z'), ev('next', '2026-12-19T22:00:00Z')], now)).toBe('next');
    expect(defaultVipEvent([ev('old', '2026-11-01T22:00:00Z'), ev('past', '2026-12-01T22:00:00Z')], now)).toBe('past');
    expect(defaultVipEvent([], now)).toBeNull();
  });
});

describe('table demandée par un client', () => {
  it('une demande en attente ou acceptée tient la table (comme la base) ; refusée ou placée ailleurs, elle la rend', () => {
    const asked = resa({ id: 'q', assigned_table_id: null, requested_table_id: T1, placement_status: 'requested' });
    const ctx = (r: typeof asked) => ({ reservations: [r], blockedIds: new Set<string>() });
    expect(tableState({ id: T1 }, ctx(asked))).toBe('reserved');
    expect(reservationAtTable(T1, [asked])?.id).toBe('q');
    expect(tableState({ id: T1 }, ctx({ ...asked, placement_status: 'approved' }))).toBe('reserved');
    expect(tableState({ id: T1 }, ctx({ ...asked, placement_status: 'rejected' }))).toBe('free');
    expect(tableState({ id: T1 }, ctx({ ...asked, assigned_table_id: T2, placement_status: 'approved' }))).toBe('free');
    expect(tableState({ id: T1 }, ctx({ ...asked, status: 'cancelled' }))).toBe('free');
  });
});

describe('tables voisines', () => {
  const T4 = '44444444-4444-4444-8444-444444444444';
  const T5 = '55555555-5555-4555-8555-555555555555';
  const tables = [
    { id: T1, name: 'Table 1', x: 0, y: 0, width: 40, height: 40, zoneId: Z1, capacity: 6 },
    { id: T2, name: 'Table 2', x: 50, y: 0, width: 40, height: 40, zoneId: Z1, capacity: 6 },
    { id: T3, name: 'Table 3', x: 300, y: 0, width: 40, height: 40, zoneId: Z2, capacity: 6 },
    { id: T4, name: 'Table 4', x: 0, y: 50, width: 40, height: 40, zoneId: Z1, capacity: 6 },
    { id: T5, name: 'Table 5', x: 100, y: 0, width: 40, height: 40, zoneId: Z1, capacity: 6 },
  ];
  it('une voisine prend l’état de sa réservation, une voisine d’une réservation finie redevient libre', () => {
    const seated = resa({ id: 'g', assigned_table_id: T1, extra_table_ids: [T2], vip_status: 'active' });
    const ctx = { reservations: [seated], blockedIds: new Set<string>() };
    expect(tableState({ id: T2 }, ctx)).toBe('seated');
    expect(reservationAtTable(T2, [seated])?.id).toBe('g');
    expect(isExtraTableOf(T2, seated)).toBe(true);
    expect(isExtraTableOf(T1, seated)).toBe(false);
    const done = { ...seated, vip_status: 'finished' as const };
    expect(tableState({ id: T2 }, { reservations: [done], blockedIds: new Set<string>() })).toBe('free');
  });
  it('une voisine prise n’est plus proposée comme table libre', () => {
    const g = resa({ id: 'g', assigned_table_id: T1, extra_table_ids: [T2] });
    const ctx = { reservations: [g], blockedIds: new Set<string>() };
    const free = tablesThatFit(resa({ id: 'r', zone_id: Z1 }), tables, ctx).map((f) => f.table.id);
    expect(free).not.toContain(T2);
    expect(free).not.toContain(T1);
  });
  it('propose les tables libres les plus proches de la principale, contiguës d’abord', () => {
    const g = resa({ id: 'g', zone_id: Z1, assigned_table_id: T1, extra_table_ids: [T5] });
    const other = resa({ id: 'o', assigned_table_id: T4 });
    const ctx = { reservations: [g, other], blockedIds: new Set<string>() };
    const n = neighborTables(g, tables, ctx);
    expect(n.map((x) => x.table.id)).toEqual([T2, T3]);
    expect(n[0].adjacent).toBe(true);
    expect(n[1].adjacent).toBe(false);
    expect(n[0].sameCategory).toBe(true);
    expect(neighborTables(resa({ id: 'x' }), tables, ctx)).toEqual([]);
    expect(neighborTables(g, tables, ctx, { limit: 1 })).toHaveLength(1);
  });
});

describe('vipSurfaceFor', () => {
  it('l\'app du serveur n\'envoie pas l\'en-tête Console', () => {
    expect(vipSurfaceFor('/vip-host')).toBe('host');
    expect(vipSurfaceFor('/vip-host/table/3')).toBe('host');
    expect(vipSurfaceFor('/owner/vip/tonight')).toBe('console');
    expect(vipSurfaceFor('/vip-hostess')).toBe('console');
  });
});

describe('plan : texte des éléments et choix du client', () => {
  it('« VESTIAIRE » tient dans une boîte étroite, un mot court garde sa taille', () => {
    const s = elementLabelSize('VESTIAIRE', 60, 30);
    expect(s * 0.74 * 9).toBeLessThanOrEqual(60 * 0.88 + 1e-9);
    expect(elementLabelSize('DJ', 200, 30)).toBeCloseTo(12.6);
    expect(elementLabelSize('ESCALIER', 4, 4)).toBe(4);
  });
  it('choix du client : prise, trop petite, autre catégorie, sa catégorie', () => {
    const ctx = { unavailable: new Set(['t-taken']), primaryZoneId: 'floor', guestCount: 6 };
    expect(clientTableAction({ id: 't-taken', zoneId: 'floor', capacity: 8 }, ctx)).toBe('none');
    expect(clientTableAction({ id: 't-off', zoneId: 'floor', capacity: 8, blocked: true }, ctx)).toBe('none');
    expect(clientTableAction({ id: 't-small', zoneId: 'floor', capacity: 4 }, ctx)).toBe('too_small');
    expect(clientTableAction({ id: 't-vip', zoneId: 'vip', capacity: 8 }, ctx)).toBe('upsell');
    expect(clientTableAction({ id: 't-ok', zoneId: 'floor', capacity: 4, maxExtraPersons: 2 }, ctx)).toBe('select');
    expect(clientTableAction({ id: 't-pack', zoneId: 'floor', capacity: 8, packId: 'p2' }, { ...ctx, packId: 'p1', packNames: { p2: 'Magnum' } })).toBe('upsell');
  });
});

describe('pages VIP ouvertes (D-I6)', () => {
  it('manager « Service VIP » seul : ni Plan, ni Tables et tarifs, ni Carte', () => {
    const s = vipPagesAllowed('manager', { canManageTables: false });
    expect(s.has('plan')).toBe(false);
    expect(s.has('rates')).toBe(false);
    expect(s.has('reservations')).toBe(true);
    expect(s.has('tonight')).toBe(true);
    expect(s.has('menu')).toBe(false);
  });
  it('manager tables, club, organisateur : les six', () => {
    expect(vipPagesAllowed('manager', { canManageTables: true }).size).toBe(6);
    expect(vipPagesAllowed('owner').size).toBe(6);
    expect(vipPagesAllowed('organizer', null).size).toBe(6);
  });
});
