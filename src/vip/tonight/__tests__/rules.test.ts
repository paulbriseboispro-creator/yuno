import { describe, expect, it } from 'vitest';
import { buildHosts, feedActors, feedTables, filterFeed, isStale, minutesSince, sortFeed, tonightPhase, waitingItems, WAIT_LATE_MIN } from '../rules';

const NOW = new Date('2026-12-13T23:40:00Z').getTime();
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
type Res = Parameters<typeof waitingItems>[0]['reservations'][number];
const res = (id: string, over: Record<string, unknown> = {}): Res => ({ id, status: 'paid', vip_status: 'waiting', assigned_table_id: 't-' + id, checked_in_at: null, entry_scanned: false, entry_scanned_at: null, created_at: ago(600), ...over } as Res);

describe('waitingItems', () => {
  it('classe « trop longtemps » d’abord, puis le plus ancien, et ignore ce qui est pris en charge', () => {
    const items = waitingItems({
      reservations: [res('a', { checked_in_at: ago(2) }), res('b', { checked_in_at: ago(9) }), res('c', { vip_status: 'active' }), res('d', { vip_status: 'finished' })],
      orders: [
        { id: 'o1', reservation_id: 'c', status: 'pending', created_at: ago(4), confirmed_at: null },
        { id: 'o2', reservation_id: 'c', status: 'confirmed', created_at: ago(30), confirmed_at: ago(3) },
        { id: 'o3', reservation_id: 'd', status: 'pending', created_at: ago(40), confirmed_at: null },
        { id: 'o4', reservation_id: 'c', status: 'served', created_at: ago(50), confirmed_at: ago(49) },
      ],
      requests: [
        { id: 'q1', reservation_id: 'c', table_id: 't-c', kind: 'call', status: 'open', created_at: ago(1) },
        { id: 'q2', reservation_id: 'c', table_id: 't-c', kind: 'bill', status: 'ack', created_at: ago(20) },
      ],
    }, NOW);
    expect(items.map((i) => i.key)).toEqual(['arrived:b', 'order:o1', 'deliver:o2', 'arrived:a', 'call:q1']);
    expect(items.map((i) => i.late)).toEqual([true, true, false, false, false]);
    expect(items[0].minutes).toBe(9);
  });
  it('une réservation annulée ou absente ne fait rien attendre', () => {
    expect(waitingItems({
      reservations: [res('x', { status: 'refunded' }), res('y', { vip_status: 'no_show' })],
      orders: [{ id: 'o', reservation_id: 'x', status: 'pending', created_at: ago(30), confirmed_at: null }],
      requests: [{ id: 'q', reservation_id: 'y', table_id: null, kind: 'call', status: 'open', created_at: ago(30) }],
    }, NOW)).toEqual([]);
  });
  it('les seuils sont ceux annoncés', () => {
    const at = (m: number) => waitingItems({ reservations: [res('a', { checked_in_at: ago(m) })], orders: [], requests: [] }, NOW)[0].late;
    expect(at(WAIT_LATE_MIN.arrived - 1)).toBe(false);
    expect(at(WAIT_LATE_MIN.arrived)).toBe(true);
  });
  it('minutesSince ne devient jamais négatif', () => {
    expect(minutesSince(new Date(NOW + 5 * 60_000).toISOString(), NOW)).toBe(0);
    expect(minutesSince(null, NOW)).toBe(0);
  });
});

const act = (id: string, m: number, over: Record<string, unknown> = {}) => ({ id, created_at: ago(m), actor_role: 'staff' as const, actor_name: 'Sarah', table_id: 'T1', table_label: '1', ...over });

describe('fil d’activité', () => {
  it('trie du plus récent au plus ancien, ordre stable à égalité', () => {
    const l = sortFeed([act('a', 10), act('c', 1), act('b', 1)]);
    expect(l.map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });
  it('filtre par serveur et par table', () => {
    const l = [act('1', 5), act('2', 4, { actor_name: 'Léo', table_id: 'T2', table_label: '2' }), act('3', 3, { actor_role: 'door', actor_name: null, table_id: 'T2', table_label: '2' })];
    expect(filterFeed(l, { actor: 'staff:Léo', table: null }).map((x) => x.id)).toEqual(['2']);
    expect(filterFeed(l, { actor: null, table: 'T2' }).map((x) => x.id)).toEqual(['2', '3']);
    expect(filterFeed(l, { actor: 'door:', table: 'T1' })).toEqual([]);
    expect(filterFeed(l, { actor: null, table: null })).toHaveLength(3);
  });
  it('liste les acteurs et les tables du fil', () => {
    const l = [act('1', 5), act('2', 4), act('3', 3, { actor_role: 'client', actor_name: 'Julia' }), act('4', 2, { table_id: 'T10', table_label: '10' }), act('5', 2, { table_id: null, table_label: null })];
    expect(feedActors(l)).toEqual([{ key: 'staff:Sarah', name: 'Sarah', role: 'staff', count: 4 }, { key: 'client:', name: null, role: 'client', count: 1 }]);
    expect(feedActors(l).find((a) => a.role === 'client')?.name).toBeNull();
    expect(feedTables(l).map((t) => t.label)).toEqual(['1', '10']);
  });
});

describe('buildHosts', () => {
  it('actif = geste dans les 20 dernières minutes ; secteurs sans geste = inactif', () => {
    const rows = buildHosts(
      [{ user_id: 'u1', zone_ids: ['z1'] }, { user_id: 'u3', zone_ids: [] }],
      [{ actor_user_id: 'u1', actor_name: 'Léo', created_at: ago(5) }, { actor_user_id: 'u2', actor_name: 'Sarah', created_at: ago(45) }, { actor_user_id: null, actor_name: 'Porte', created_at: ago(1) }],
      new Map([['u3', 'Nadia']]), NOW);
    expect(rows.map((r) => [r.userId, r.name, r.active])).toEqual([['u1', 'Léo', true], ['u3', 'Nadia', false], ['u2', 'Sarah', false]]);
    expect(rows[0].zoneIds).toEqual(['z1']);
  });
});

describe('tonightPhase / isStale', () => {
  const ev = { start_at: '2026-12-14T00:30:00Z', end_at: '2026-12-14T06:00:00Z' };
  it('far, before, live, after', () => {
    expect(tonightPhase(ev, NOW - 13 * 3600_000)).toBe('far');
    expect(tonightPhase(ev, NOW)).toBe('before');
    expect(tonightPhase(ev, NOW + 3600_000)).toBe('live');
    expect(tonightPhase(ev, NOW + 7 * 3600_000)).toBe('after');
    expect(tonightPhase({ start_at: ev.start_at, end_at: null }, new Date('2026-12-14T08:29:00Z').getTime())).toBe('live');
  });
  it('lecture trop vieille', () => {
    expect(isStale(NOW - 60_000, NOW)).toBe(false);
    expect(isStale(NOW - 200_000, NOW)).toBe(true);
    expect(isStale(0, NOW)).toBe(false);
  });
});
