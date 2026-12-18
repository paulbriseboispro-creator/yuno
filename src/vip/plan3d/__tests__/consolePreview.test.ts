import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: async () => ({ data: null, error: null }) } }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (k: string) => k, language: 'fr' }), useLocaleSection: () => true }));

import { consolePageInput, IPHONE_16_PRO, phoneScale } from '../console/Vip3dPreviewLauncher';
import { readExampleSide } from '../console/data';
import type { VipCategory } from '../../lib/types';

const cat = (over: Partial<VipCategory>): VipCategory => ({
  zone_id: 'z1', name: 'Cabina', color: '#B8862E', position: 0, tables_count: 2, default_pack_id: 'p1', capacity: 10,
  price: 1000, minimum_spend: null, deposit: 500, deposit_type: 'fixed', payment_mode: 'online', extra_person_price: null,
  max_extra_persons: 2, is_active: true, is_marked: true, advanced: false, plan_tables: 2,
  packs: [{ id: 'p1', name: 'Cabina', base_price: 1000, base_capacity: 10, deposit: 500, deposit_type: 'fixed', payment_mode: 'online', minimum_spend: null, is_active: true, is_default: true, position: 0 }],
  ...over,
});

describe('aperçu de la Console', () => {
  it('tire zones et formules actives des catégories, sans table prise', () => {
    const page = consolePageInput([cat({}), cat({ zone_id: 'z2', is_active: false })]);
    expect(page.zones).toEqual([{ id: 'z1', name: 'Cabina', color: '#B8862E', tablesCount: 2 }]);
    expect(page.packs).toHaveLength(1);
    expect(page.packs[0]).toMatchObject({ id: 'p1', zoneId: 'z1', basePrice: 1000, maxExtraPersons: 2, tablesCount: 2 });
    expect(page.taken.size).toBe(0);
  });

  it('refuse un exemple sans prix ni catégorie (jamais inventés)', () => {
    expect(readExampleSide(null)).toBeNull();
    expect(readExampleSide({ zones: [], packs: [], tables: {} })).toBeNull();
    const ok = readExampleSide({
      zones: [{ id: 'z1', name: 'Cabina', color: '#B8862E' }],
      packs: [{ id: 'p1', zoneId: 'z1', name: 'Cabina', basePrice: 1000, baseCapacity: 10, maxExtraPersons: 0, deposit: 500, depositType: 'fixed', tablesCount: 2 }],
      tables: { '1': { zone_id: 'z1', number: '1' } },
    });
    expect(ok?.page.packs).toHaveLength(1);
    expect(ok?.tables['1'].zone_id).toBe('z1');
  });
});

import { previewEventOf, statsParts } from '../console/model';

describe('ligne « Vue en 3D » (vip_3d_stats)', () => {
  const base = { since: '2026-12-14T16:08:15Z', opened: 412, chosen: 38, reserved: 9, events: 3, last_opened_at: null };
  it('absente quand la fonction manque ou a échoué (null), jamais un zéro inventé', () => {
    expect(statsParts(null)).toBeNull();
    expect(statsParts(undefined)).toBeNull();
  });
  it('absente quand la mesure n\'a pas commencé (since NULL)', () => {
    expect(statsParts({ ...base, since: null, opened: 0, chosen: 0, reserved: 0 })).toBeNull();
  });
  it('rend visites, tables choisies et réservations, singulier compris', () => {
    expect(statsParts(base)).toEqual([
      { key: 'vip.plan3d.stats.opened', n: 412 }, { key: 'vip.plan3d.stats.chosen', n: 38 }, { key: 'vip.plan3d.stats.reserved', n: 9 },
    ]);
    expect(statsParts({ ...base, opened: 1, chosen: 1, reserved: 0 })?.map((p) => p.key)).toEqual([
      'vip.plan3d.stats.openedOne', 'vip.plan3d.stats.chosenOne', 'vip.plan3d.stats.reservedZero',
    ]);
  });
  it('un chiffre illisible fait disparaître la ligne', () => {
    expect(statsParts({ ...base, opened: Number.NaN })).toBeNull();
  });
});

describe('previewEventOf', () => {
  const now = Date.parse('2026-12-15T20:00:00Z');
  const ev = (id: string, startAt: string, endAt: string | null = null, tablesEnabled = true) => ({ id, startAt, endAt, tablesEnabled });
  it('prend la prochaine soirée pas finie qui a des tables', () => {
    const r = previewEventOf([ev('b', '2026-12-20T22:00:00Z'), ev('a', '2026-12-18T22:00:00Z'), ev('c', '2026-12-17T22:00:00Z', null, false)], now);
    expect(r?.id).toBe('a');
  });
  it('garde une soirée commencée pas encore finie (fin = début + 8 h sans end_at)', () => {
    expect(previewEventOf([ev('x', '2026-12-15T14:00:00Z'), ev('y', '2026-12-16T22:00:00Z')], now)?.id).toBe('x');
    expect(previewEventOf([ev('x', '2026-12-15T10:00:00Z'), ev('y', '2026-12-16T22:00:00Z')], now)?.id).toBe('y');
  });
  it('lit end_at quand il existe', () => {
    expect(previewEventOf([ev('x', '2026-12-15T10:00:00Z', '2026-12-15T21:00:00Z')], now)?.id).toBe('x');
  });
  it('rend null sans soirée', () => {
    expect(previewEventOf([], now)).toBeNull();
    expect(previewEventOf([ev('z', '2026-12-01T22:00:00Z')], now)).toBeNull();
  });
});

describe('phoneScale (fenêtre iPhone 16 Pro)', () => {
  it('taille réelle quand l\'écran est assez grand', () => {
    expect(IPHONE_16_PRO).toEqual({ w: 402, h: 874 });
    expect(phoneScale(1920, 1080)).toBe(1);
  });
  it('réduite proportionnellement par la hauteur ou la largeur', () => {
    expect(phoneScale(1440, 900)).toBeCloseTo((900 - 48) / 874, 5);
    expect(phoneScale(430, 932)).toBeCloseTo((430 - 48) / 402, 5);
  });
  it('jamais sous 0,3', () => {
    expect(phoneScale(100, 100)).toBe(0.3);
  });
});
