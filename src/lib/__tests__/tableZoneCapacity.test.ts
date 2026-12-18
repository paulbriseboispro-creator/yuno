import { describe, expect, it } from 'vitest';
import { zoneTablesLeft } from '../tableZoneCapacity';

describe('zoneTablesLeft (miroir de la garde de capacité de create-table-checkout)', () => {
  it('places restantes = tables annoncées − réservations actives, jamais négatif', () => {
    expect(zoneTablesLeft(2, 2)).toBe(0);
    expect(zoneTablesLeft(2, 1)).toBe(1);
    expect(zoneTablesLeft(2, 5)).toBe(0);
    expect(zoneTablesLeft(3, undefined)).toBe(3);
  });
  it('sans nombre de tables annoncé : pas de plafond', () => {
    expect(zoneTablesLeft(0, 4)).toBeNull();
    expect(zoneTablesLeft(null, 0)).toBeNull();
  });
});
