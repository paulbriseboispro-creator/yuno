import { describe, expect, it } from 'vitest';
import {
  GestureOutbox, GestureRejected, classifyFailure, deserializeQueue, serializeQueue, EMPTY_QUEUE, enqueue, QUEUE_MAX_AGE_MS,
  type PendingGesture, type QueueStorage,
} from '../queue';
import { applyPending } from '../overlay';
import { addition, afterOrder, gauge, knownDeposit, linesTotal, moneyHidden, orderTotal, placementNeedsChoice, tableMinimum, upgradeDifference } from '../money';
import { buildTodo, isBeforeOpening, minutesSince, openOrders, prepSummary, type ServerMoment } from '../todo';
import { VipRpcError } from '../../lib/rpc';
import type { VipOrder, VipRequest, VipReservation, VipTonight } from '../../lib/types';

const E1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const NOW = Date.parse('2026-12-13T00:47:00Z');

function resa(p: Partial<VipReservation> & { id: string }): VipReservation {
  return {
    full_name: 'Léa Martin', short_name: 'Léa M.', phone: null, guest_count: 8, zone_id: 'z', pack_id: null,
    status: 'paid', vip_status: 'waiting', assigned_table_id: null, requested_table_id: null, placement_status: 'none',
    placement_adjustment: null, checked_in_at: null, entry_scanned: false, entry_scanned_at: null, finished_at: null,
    created_at: '2026-12-01T10:00:00Z', remarks: null, payment_mode: 'online', purchase_source: null,
    attribution_channel: null, attribution_label: null, arrival_deadline: null, total_price: 1500, minimum_spend: 1500,
    deposit: 120, refund_amount: 0, consumed: 420, guests_total: 8, guests_in: 5, ...p,
  };
}
function order(p: Partial<VipOrder> & { id: string; reservation_id: string }): VipOrder {
  return {
    status: 'pending', source: 'client_qr', total_amount: 212, notes: null, client_first_name: null,
    created_at: '2026-12-13T00:46:00Z', confirmed_at: null, served_at: null, refused_at: null, cancelled_at: null, items: [], ...p,
  };
}
function request(p: Partial<VipRequest> & { id: string; reservation_id: string }): VipRequest {
  return { table_id: null, kind: 'call', status: 'open', source: 'client_qr', client_first_name: 'Camille', created_at: '2026-12-13T00:45:00Z', ack_at: null, ...p };
}
function tonight(p: Partial<VipTonight> = {}): VipTonight {
  return {
    event: { id: E1, title: 'House Of Love', start_at: '2026-12-12T22:30:00Z', end_at: null, venue_id: null, organizer_user_id: null, timezone: null, tables_enabled: true, tables_sold_out: false },
    money_visible: false, plan: null, blocks: [], categories: [], reservations: [], orders: [], requests: [], sessions: [], activity: [], my_sections: null,
    figures: { tables_total: 0, tables_blocked: 0, tables_taken: 0, reservations: 0, to_place: 0, expected: 0, entered: 0, seated: 0, preorders: 0, orders_to_review: 0, orders_to_deliver: 0, requests_open: 0, paid_online: null, on_site_due: null, by_category: [] },
    ...p,
  };
}

// ── File hors réseau ────────────────────────────────────────────────────────────────────────────────
class MemStorage implements QueueStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}

function gesture(id: string, label = id, fn = 'vip_deliver_order'): Omit<PendingGesture, 'attempts' | 'createdAt'> {
  return { requestId: id, fn, args: { p_order_id: `o-${id}` }, eventId: E1, label };
}

describe('classifyFailure', () => {
  it('garde un geste coupé par le réseau, refuse une règle métier', () => {
    expect(classifyFailure('Failed to fetch', 0)).toEqual({ kind: 'retry', code: 'network' });
    expect(classifyFailure('order_state:served', 0)).toEqual({ kind: 'definitive', code: 'order_state' });
    expect(classifyFailure('table_taken', 0).kind).toBe('definitive');
    expect(classifyFailure('not_allowed', 0).kind).toBe('definitive');
  });
  it('réessaie seulement une vraie panne : pas de réponse, délai, 408 / 425 / 429, 5xx', () => {
    expect(classifyFailure('upstream 504 gateway', 9)).toEqual({ kind: 'retry', code: 'network' });
    expect(classifyFailure({ message: 'Failed to fetch', status: null }, 30)).toEqual({ kind: 'retry', code: 'network' });
    for (const status of [408, 425, 429, 500, 502, 503, 504]) {
      expect(classifyFailure({ message: 'boom', status }, 0)).toEqual({ kind: 'retry', code: 'network' });
    }
    // Une panne qui dure finit en refus : jamais une file bloquée pour la nuit.
    expect(classifyFailure({ message: 'boom', status: 500 }, 4)).toEqual({ kind: 'definitive', code: 'generic' });
  });
  it('toute réponse de la base est un refus définitif, avec son code traduit', () => {
    // Messages relevés dans les RAISE EXCEPTION de la prod (12/12) : créations, placement, commandes, tables voisines.
    const cases: [string, string][] = [
      ['Cette table est déjà prise.', 'table_taken'],
      ['Cette table vient d\u2019être réservée par quelqu\u2019un d\u2019autre. Choisis une autre table sur le plan.', 'table_taken'],
      ["Cette table vient d'être réservée par quelqu'un d'autre. Choisis une autre table sur le plan.", 'table_taken'],
      ["Cette table n'est pas disponible. Choisis une autre table sur le plan.", 'vip_table_blocked'],
      ['La zone "VIP" est complète (6/6 tables).', 'vip_zone_full'],
      ['guest_count_out_of_range', 'guest_count_out_of_range'],
      ['guest_count_below_entered', 'guest_count_below_entered'],
      ['guest_count_changed', 'guest_count_changed'],
      ['forbidden', 'not_allowed'],
      ['not authenticated', 'not_allowed'],
      ['not_authenticated', 'not_allowed'],
      ['pack_not_in_zone', 'vip_pack_invalid'],
      ['pack_not_in_event', 'vip_pack_invalid'],
      ['menu item unavailable: 1f2e', 'vip_menu_item_unavailable'],
      ['vip_menu_item_unavailable', 'vip_menu_item_unavailable'],
      ['reservation closed', 'reservation_not_active'],
      ['reservation not found', 'reservation_not_found'],
      ['order not found', 'order_not_found'],
      ['empty order', 'vip_order_invalid'],
      ['invalid_adjustment', 'vip_invalid_adjustment'],
      ['invalid_adjustment_amount', 'vip_invalid_adjustment'],
      ['already_seated', 'already_seated'],
      ['placement_changed', 'placement_changed'],
      ['zone not found', 'vip_zone_invalid'],
      ['zone not in event', 'vip_zone_invalid'],
      ['event not in venue', 'vip_zone_invalid'],
      ['table_not_found', 'table_unknown'],
      ['table_unknown', 'table_unknown'],
      ['formula_change_requires_adjustment', 'formula_change_requires_adjustment'],
      ['order_state:served', 'order_state'],
      ['orders_open:2', 'orders_open'],
      ['vip_walkin_invalid:guests', 'vip_walkin_invalid'],
      ['permission denied for function vip_open_walkin', 'not_allowed'],
    ];
    for (const [message, code] of cases) {
      expect(classifyFailure({ message, status: 400 }, 0), message).toEqual({ kind: 'definitive', code });
      expect(classifyFailure(message, 0), message).toEqual({ kind: 'definitive', code });
    }
  });
  it('un refus inconnu de la base est définitif et dit « refusé », jamais « réessaie »', () => {
    expect(classifyFailure({ message: 'duplicate key value violates unique constraint', status: 409 }, 0)).toEqual({ kind: 'definitive', code: 'refused' });
    expect(classifyFailure({ message: 'boom', status: 400 }, 0)).toEqual({ kind: 'definitive', code: 'refused' });
    expect(classifyFailure('boom', 0)).toEqual({ kind: 'definitive', code: 'refused' });
  });
});

describe('GestureOutbox', () => {
  it('un geste mis derrière la file, en ligne, prévient les abonnés quand il part (relecture, code de table)', async () => {
    let online = false;
    const box = new GestureOutbox({ storage: new MemStorage(), key: 'k', isOnline: () => online, send: async () => ({ ok: true }) });
    await box.run(gesture('a'));
    online = true;
    const reports: unknown[] = [];
    box.onFlush((r) => reports.push(r));
    const r = await box.run(gesture('b'));
    expect(r.status).toBe('queued');
    await box.flush();
    expect(reports).toEqual([{ sent: 2, rejected: 0, stillPending: 0 }]);
  });
  it('un refus de la base ne bloque pas la file : il est retiré et le geste suivant part', async () => {
    let online = false;
    const sent: string[] = [];
    const box = new GestureOutbox({
      storage: new MemStorage(), key: 'k', isOnline: () => online,
      send: async (_fn, args) => {
        const id = String(args.p_order_id);
        if (id === 'o-a') throw Object.assign(new Error('Cette table est déjà prise.'), { status: 400 });
        sent.push(id);
        return { ok: true };
      },
    });
    await box.run(gesture('a'));
    await box.run(gesture('b'));
    online = true;
    const report = await box.flush();
    expect(report).toEqual({ sent: 1, rejected: 1, stillPending: 0 });
    expect(sent).toEqual(['o-b']);
    expect(box.snapshot.rejected[0]).toMatchObject({ requestId: 'a', code: 'table_taken' });
  });
  it('hors réseau : garde le geste, puis l’envoie au retour avec le MÊME identifiant', async () => {
    let online = false;
    const sent: { fn: string; args: Record<string, unknown> }[] = [];
    const storage = new MemStorage();
    const box = new GestureOutbox({ storage, key: 'k', isOnline: () => online, send: async (fn, args) => { sent.push({ fn, args }); return { ok: true }; } });
    const r = await box.run(gesture('a', '1 Belvedere livré à la 25'));
    expect(r.status).toBe('queued');
    expect(sent).toHaveLength(0);
    expect(box.snapshot.pending).toHaveLength(1);
    // Le téléphone redémarre : la file survit.
    const box2 = new GestureOutbox({ storage, key: 'k', isOnline: () => online, send: async (fn, args) => { sent.push({ fn, args }); return {}; } });
    expect(box2.snapshot.pending.map((p) => p.label)).toEqual(['1 Belvedere livré à la 25']);
    online = true;
    const rep = await box2.flush();
    expect(rep).toEqual({ sent: 1, rejected: 0, stillPending: 0 });
    expect(sent[0].args.p_request_id).toBe('a');
  });

  it('rejoue dans l’ordre, retire et montre un refus, ne renvoie jamais un geste deux fois', async () => {
    let online = false;
    const calls: string[] = [];
    const box = new GestureOutbox({
      storage: new MemStorage(), key: 'k', isOnline: () => online,
      send: async (_fn, args) => {
        const id = String(args.p_request_id);
        calls.push(id);
        if (id === 'b') throw new VipRpcError('order_state:served', 'YU010');
        return {};
      },
    });
    await box.run(gesture('a'));
    await box.run(gesture('b', 'Livrée à la U1'));
    await box.run(gesture('c'));
    online = true;
    const rep = await box.flush();
    expect(calls).toEqual(['a', 'b', 'c']);
    expect(rep).toEqual({ sent: 2, rejected: 1, stillPending: 0 });
    expect(box.snapshot.rejected).toMatchObject([{ requestId: 'b', code: 'order_state', label: 'Livrée à la U1' }]);
    await box.flush();
    expect(calls).toEqual(['a', 'b', 'c']);
    box.dismiss('b');
    expect(box.snapshot.rejected).toHaveLength(0);
  });

  it('réponse perdue : le geste est gardé et la file s’arrête (ordre respecté)', async () => {
    let fail = true;
    const calls: string[] = [];
    const box = new GestureOutbox({
      storage: new MemStorage(), key: 'k', isOnline: () => true,
      send: async (_fn, args) => { calls.push(String(args.p_request_id)); if (fail) throw new VipRpcError('Failed to fetch', null); return {}; },
    });
    expect((await box.run(gesture('a'))).status).toBe('queued');
    // Un second geste passe DERRIÈRE le premier.
    expect((await box.run(gesture('b'))).status).toBe('queued');
    await new Promise((r) => setTimeout(r, 0));
    expect(box.snapshot.pending.map((p) => p.requestId)).toEqual(['a', 'b']);
    fail = false;
    await box.flush();
    expect(box.snapshot.pending).toHaveLength(0);
    expect(calls.filter((c) => c === 'b')).toHaveLength(1);
  });

  it('en ligne, un refus définitif remonte tout de suite et rien n’est gardé', async () => {
    const box = new GestureOutbox({ storage: new MemStorage(), key: 'k', isOnline: () => true, send: async () => { throw new VipRpcError('table_taken', 'YU007'); } });
    await expect(box.run(gesture('a'))).rejects.toBeInstanceOf(GestureRejected);
    expect(box.snapshot.pending).toHaveLength(0);
  });

  it('un même identifiant n’entre qu’une fois dans la file', () => {
    const g = { ...gesture('a'), attempts: 0, createdAt: NOW };
    expect(enqueue(enqueue(EMPTY_QUEUE, g), g).pending).toHaveLength(1);
  });

  it('ignore un stockage abîmé ou périmé', () => {
    expect(deserializeQueue('{nope', NOW)).toEqual(EMPTY_QUEUE);
    const old = { ...gesture('a'), attempts: 0, createdAt: NOW - QUEUE_MAX_AGE_MS - 1 };
    const fresh = { ...gesture('b'), attempts: 2, createdAt: NOW - 1000 };
    const s = deserializeQueue(serializeQueue({ pending: [old, fresh], rejected: [] }), NOW);
    expect(s.pending.map((p) => p.requestId)).toEqual(['b']);
  });
});

describe('surcouche des gestes en attente', () => {
  it('applique livrée / installée / appel pris en charge, et seulement sur la bonne soirée', () => {
    const t = tonight({
      reservations: [resa({ id: 'r1' })],
      orders: [order({ id: 'o1', reservation_id: 'r1', status: 'confirmed' })],
      requests: [request({ id: 'q1', reservation_id: 'r1' }), request({ id: 'q2', reservation_id: 'r1', kind: 'bill' })],
    });
    const p = (o: PendingGesture['optimistic'], ev = E1): PendingGesture => ({ ...gesture('x'), eventId: ev, attempts: 0, createdAt: NOW, optimistic: o });
    const out = applyPending(t, [
      p([{ kind: 'order', orderId: 'o1', status: 'served' }]),
      p([{ kind: 'reservation', reservationId: 'r1', patch: { vip_status: 'active' } }]),
      p([{ kind: 'request', requestRowId: 'q1', status: 'ack' }, { kind: 'request', requestRowId: 'q2', status: 'done' }]),
      p([{ kind: 'order', orderId: 'o1', status: 'cancelled' }], 'autre-soiree'),
    ])!;
    expect(out.orders[0].status).toBe('served');
    expect(out.reservations[0].vip_status).toBe('active');
    expect(out.requests.map((q) => [q.id, q.status])).toEqual([['q1', 'ack']]);
    expect(applyPending(null, [])).toBeNull();
  });
});

describe('montants', () => {
  const lea = resa({ id: 'r' });
  it('minimum, jauge et effet d’une commande', () => {
    expect(tableMinimum({ minimum_spend: 0, total_price: 600 })).toBe(600);
    expect(gauge(lea)).toBeCloseTo(0.28);
    expect(afterOrder(resa({ id: 'x', consumed: 340, minimum_spend: 600, total_price: 600 }), 212)).toEqual({ after: 552, minimum: 600, reached: false, hasMinimum: true });
    expect(linesTotal([{ quantity: 1, unit_price: 180 }, { quantity: 4, unit_price: 8 }])).toBe(212);
  });
  it('addition de la maquette : 1 500 − 120 = 1 380 à régler sous le minimum', () => {
    expect(addition(lea)).toMatchObject({ consumed: 420, formula: 1500, belowMinimum: true, gross: 1500, deposit: 120, due: 1380 });
    expect(addition(resa({ id: 'y', consumed: 1800 })).due).toBe(1680);
  });
  it('acompte invisible = reste inconnu, sauf règlement sur place ou sans réservation', () => {
    expect(addition(resa({ id: 'y', deposit: null })).due).toBeNull();
    expect(knownDeposit(resa({ id: 'y', deposit: null, payment_mode: 'on_site' }))).toBe(0);
    expect(knownDeposit(resa({ id: 'y', deposit: null, purchase_source: 'manual' }))).toBe(0);
  });
  it('sans droit d’argent : tout se lit dans balance, aucun montant recalculé depuis les NULL', () => {
    const hid = resa({ id: 'h', consumed: null, total_price: null, minimum_spend: null, deposit: null, balance: { included_left: 350, minimum_reached: false, bill_due: 400 } });
    expect(moneyHidden(hid)).toBe(true);
    expect(moneyHidden(lea)).toBe(false);
    expect(gauge(hid)).toBeNull();
    expect(afterOrder(hid, 200)).toMatchObject({ after: null, minimum: null, reached: false, hasMinimum: true, leftAfter: 150, hidden: true });
    expect(afterOrder(hid, 500)).toMatchObject({ reached: true, leftAfter: 0 });
    expect(addition(hid)).toMatchObject({ consumed: null, formula: null, gross: null, hidden: true, belowMinimum: true, due: 400 });
    const done = resa({ id: 'd', consumed: null, total_price: null, minimum_spend: null, balance: { included_left: 0, minimum_reached: true, bill_due: 900 } });
    expect(gauge(done)).toBe(1);
    expect(addition(done).belowMinimum).toBe(false);
    const none = resa({ id: 'n', consumed: null, total_price: null, minimum_spend: null, balance: { included_left: null, minimum_reached: null, bill_due: 0 } });
    expect(afterOrder(none, 100).hasMinimum).toBe(false);
  });
  it('avec droit d’argent, « à régler » de la base prime (différence D3 comprise)', () => {
    expect(addition(resa({ id: 'v', balance: { included_left: 0, minimum_reached: true, bill_due: 1580 } })).due).toBe(1580);
  });
  it('total d’une commande recalculé depuis ses lignes quand la base le cache', () => {
    const items = [{ menu_item_id: 'm', name: 'Moët', quantity: 2, unit_price: 190, parent_order_item_id: null }];
    expect(orderTotal({ total_amount: null, items })).toBe(380);
    expect(orderTotal({ total_amount: 400, items })).toBe(400);
  });
  it('choix D3 : autre formule liée, ou autre catégorie sans formule liée', () => {
    expect(placementNeedsChoice({ pack_id: 'p1', zone_id: 'z1' }, { packId: 'p2' })).toBe(true);
    expect(placementNeedsChoice({ pack_id: 'p1', zone_id: 'z1' }, { packId: 'p1', zoneId: 'z2' })).toBe(false);
    expect(placementNeedsChoice({ pack_id: null, zone_id: 'z1' }, { zoneId: 'z2' })).toBe(true);
    expect(placementNeedsChoice({ pack_id: 'p1', zone_id: 'z1' }, { zoneId: 'z1' })).toBe(false);
    expect(placementNeedsChoice({ pack_id: null, zone_id: null }, { zoneId: 'z2' })).toBe(false);
  });
  it('différence de catégorie (surclassement D3)', () => {
    expect(upgradeDifference(300, 1500)).toBe(1200);
    expect(upgradeDifference(600, 300)).toBe(-300);
  });
});

describe('à faire', () => {
  const thomas = resa({ id: 'th', full_name: 'Thomas G.', assigned_table_id: 't9', checked_in_at: '2026-12-13T00:33:00Z' });
  const sofia = resa({ id: 'so', vip_status: 'active', assigned_table_id: 't21' });
  const camille = resa({ id: 'ca', vip_status: 'active', assigned_table_id: 't22' });
  const nina = resa({ id: 'ni', vip_status: 'active', assigned_table_id: 't24' });
  const lea = resa({ id: 'le', vip_status: 'active', assigned_table_id: 'tU1' });
  const t = tonight({
    reservations: [thomas, sofia, camille, nina, lea, resa({ id: 'gone', vip_status: 'finished' })],
    orders: [order({ id: 'o1', reservation_id: 'so' }), order({ id: 'o2', reservation_id: 'le', status: 'confirmed' })],
    requests: [request({ id: 'q1', reservation_id: 'ca' }), request({ id: 'q2', reservation_id: 'ni', kind: 'bill' })],
  });
  const moments: ServerMoment[] = [
    { id: 'm1', reservationId: 'le', kind: 'birthday', label: 'Anniversaire de Léa', scheduledAt: '2026-12-13T00:55:00Z', status: 'scheduled' },
    { id: 'm2', reservationId: 'le', kind: 'show', label: null, scheduledAt: '2026-12-13T03:00:00Z', status: 'scheduled' },
  ];
  it('arrivée d’abord, puis appel, commande à relire, addition, moment proche', () => {
    const items = buildTodo(t, moments, NOW);
    expect(items.map((i) => i.type)).toEqual(['arrival', 'call', 'order', 'bill', 'moment']);
    expect(items[0].reservation.id).toBe('th');
    expect(minutesSince(items[0].since, NOW)).toBe(14);
  });
  it('les commandes en route : à relire, à livrer, précommandes, livrées', () => {
    const o = openOrders(t.orders);
    expect(o.review.map((x) => x.id)).toEqual(['o1']);
    expect(o.deliver.map((x) => x.id)).toEqual(['o2']);
  });
  it('avant l’ouverture', () => {
    expect(isBeforeOpening('2026-12-13T01:00:00Z', NOW)).toBe(true);
    expect(isBeforeOpening('2026-12-12T22:30:00Z', NOW)).toBe(false);
    const p = prepSummary(tonight({ reservations: [resa({ id: 'a' }), resa({ id: 'b', assigned_table_id: 'x' })], orders: [order({ id: 'p', reservation_id: 'b', status: 'preorder' })] }), moments);
    expect(p.toPlace.map((r) => r.id)).toEqual(['a']);
    expect(p.tablesReserved).toBe(1);
    expect(p.preorders).toHaveLength(1);
  });
  it('une réservation ARRIVÉE sans table reste à placer, en tête (16/12)', () => {
    const p = prepSummary(tonight({ reservations: [
      resa({ id: 'attendue' }),
      resa({ id: 'arrivee', entry_scanned: true, checked_in_at: '2026-12-13T00:40:00Z' }),
      resa({ id: 'arrivee-placee', entry_scanned: true, checked_in_at: '2026-12-13T00:40:00Z', assigned_table_id: 't1' }),
      resa({ id: 'installee', vip_status: 'active', assigned_table_id: 't2' }),
    ], orders: [] }), moments);
    expect(p.toPlace.map((r) => r.id)).toEqual(['arrivee', 'attendue']);
  });
});

describe('serverTableLabels', () => {
  it('garde le numéro unique, préfixe un numéro répété par l\'initiale de sa catégorie', async () => {
    const { serverTableLabels } = await import('../labels');
    const cats: Record<string, string> = { g: 'Gold', s: 'Silver' };
    const m = serverTableLabels([
      { id: 'a', name: 'Table 1', zoneId: 'g' }, { id: 'b', name: 'Table 1', zoneId: 's' },
      { id: 'c', number: '12', name: 'x', zoneId: 'g' }, { id: 'd', number: 'G2', name: 'x', zoneId: 'g' }, { id: 'e', number: 'G2', name: 'y', zoneId: 'g' },
    ] as never, (z) => (z ? cats[z] : null));
    expect(m.get('a')).toBe('G1');
    expect(m.get('b')).toBe('S1');
    expect(m.get('c')).toBe('12');
    expect(m.get('d')).toBe('G2');
  });
});

describe('collègue passé avant', () => {
  it('le refus « état changé » de la base est un conflit, rejeté une fois, jamais gardé ni renvoyé', async () => {
    const { isColleagueConflict } = await import('../conflict');
    let calls = 0;
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    // B a ouvert sa confirmation avant que A accepte : sa demande part et la base répond `order_state`.
    const box = new GestureOutbox({ storage, key: 'b', isOnline: () => true, send: async () => { calls += 1; throw new Error('order_state'); } });
    let code: string | null = null;
    try { await box.run(gesture('req-b', 'Commande de la S5 acceptée')); } catch (e) { code = e instanceof GestureRejected ? e.code : null; }
    expect(code).toBe('order_state');
    expect(isColleagueConflict(code)).toBe(true);
    expect(calls).toBe(1);
    expect(box.snapshot.pending).toHaveLength(0);
    expect(await box.flush()).toEqual({ sent: 0, rejected: 0, stillPending: 0 });
    expect(isColleagueConflict('table_taken')).toBe(true);
    expect(isColleagueConflict('reservation_not_active')).toBe(true);
    expect(isColleagueConflict('not_allowed')).toBe(false);
    expect(isColleagueConflict(null)).toBe(false);
  });
});

describe('recherche dans la carte', () => {
  it('cherche nom et marque, accents et casse ignorés, tous les mots, ordre de la carte gardé', async () => {
    const { searchMenu } = await import('../menuSearch');
    const menu = [
      { id: '1', name: 'Moët & Chandon Brut Rosé', brand: 'Moët & Chandon' },
      { id: '2', name: 'Cristal', brand: 'Louis Roederer' },
      { id: '3', name: 'Grey Goose', brand: null },
      { id: '4', name: 'Moët & Chandon Brut Impérial', brand: 'Moët & Chandon' },
    ];
    expect(searchMenu(menu, 'moet').map((m) => m.id)).toEqual(['1', '4']);
    expect(searchMenu(menu, 'MOËT rose').map((m) => m.id)).toEqual(['1']);
    expect(searchMenu(menu, 'roederer').map((m) => m.id)).toEqual(['2']);
    expect(searchMenu(menu, 'imperial').map((m) => m.id)).toEqual(['4']);
    expect(searchMenu(menu, '  ').length).toBe(4);
    expect(searchMenu(menu, 'whisky')).toEqual([]);
  });
});

describe('attente lisible', () => {
  it('minutes, puis heures, puis plus de compteur au-delà d\'une nuit', async () => {
    const { waitParts } = await import('../wait');
    expect(waitParts(0)).toEqual({ kind: 'min', n: 0 });
    expect(waitParts(59)).toEqual({ kind: 'min', n: 59 });
    expect(waitParts(60)).toEqual({ kind: 'h', h: 1, m: 0 });
    expect(waitParts(130)).toEqual({ kind: 'h', h: 2, m: 10 });
    expect(waitParts(719)).toEqual({ kind: 'h', h: 11, m: 59 });
    expect(waitParts(720)).toEqual({ kind: 'long' });
    expect(waitParts(3942)).toEqual({ kind: 'long' });
    expect(waitParts(-5)).toEqual({ kind: 'min', n: 0 });
  });
});
