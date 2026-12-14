import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import { commitmentsFromRows } from '@/lib/vipCommitments';
import { computeVipStats, computeVipTables, isMinSpendAtRisk } from '@/lib/liveops/extended';
import { tableMinSpendCell } from '@/lib/rosterBuilders';
import { commitmentsFromRows as edgeCommitmentsFromRows } from '../../../supabase/functions/_shared/vip-commitments';

// Le minimum d'une table = l'engagement calculé par la base (celui du Service VIP), lu par
// vip_reservation_commitments. La colonne table_reservations.minimum_spend vaut 0 pour une réservation en
// ligne : aucun de ces lecteurs ne doit la relire.

const online = { id: 'r-online', full_name: 'Léa', status: 'paid', created_at: '2026-12-14T20:00:00Z', entry_scanned: true, checked_in_at: '2026-12-14T23:10:00Z', guest_count: 6 };
const manual = { id: 'r-manual', full_name: 'Marc', status: 'paid', created_at: '2026-12-14T19:00:00Z', entry_scanned: false, checked_in_at: '2026-12-14T23:30:00Z', guest_count: 4 };
const hidden = { id: 'r-hidden', full_name: 'Zoé', status: 'paid', created_at: '2026-12-14T18:00:00Z', entry_scanned: false, checked_in_at: '2026-12-14T23:40:00Z', guest_count: 2 };

describe('commitmentsFromRows', () => {
  const rows = [
    { reservation_id: 'a', commitment: '800.00' },
    { reservation_id: 'b', commitment: 0 },
    { reservation_id: 'c', commitment: null },
    { reservation_id: 42, commitment: 10 },
    null,
  ];
  it('lit les montants (texte ou nombre) et écarte les lignes sans montant', () => {
    const map = commitmentsFromRows(rows);
    expect([...map.entries()]).toEqual([['a', 800], ['b', 0]]);
  });
  it('rend une table vide pour une réponse qui n’est pas une liste', () => {
    expect(commitmentsFromRows(null).size).toBe(0);
    expect(commitmentsFromRows({ message: 'boom' }).size).toBe(0);
  });
  it('le module edge lit la réponse de la même façon', () => {
    expect([...edgeCommitmentsFromRows(rows).entries()]).toEqual([...commitmentsFromRows(rows).entries()]);
  });
});

describe('Nuit en direct : minimum des tables', () => {
  const commitments = new Map([['r-online', 800], ['r-manual', 500]]);
  const consumptions = [
    { table_reservation_id: 'r-online', item_type: 'bottle', quantity: 1, total_price: 300 },
    { table_reservation_id: 'r-manual', item_type: 'bottle', quantity: 2, total_price: '450' },
  ];

  it('une réservation en ligne porte son engagement, plus 0', () => {
    const tables = computeVipTables([online, manual], consumptions, commitments);
    expect(tables.map((t) => [t.id, t.minimumSpend, t.consumedTotal])).toEqual([
      ['r-online', 800, 300],
      ['r-manual', 500, 450],
    ]);
  });

  it('sans engagement visible : 0, donc ni jauge ni alerte', () => {
    const [t] = computeVipTables([hidden], [], commitments);
    expect(t.minimumSpend).toBe(0);
    expect(isMinSpendAtRisk(t, '2026-12-15T05:00:00Z', new Date('2026-12-15T04:00:00Z'))).toBe(false);
  });

  it('à risque sous 60 % dans les 90 dernières minutes, pas avant, pas au-dessus', () => {
    const [on, man] = computeVipTables([online, manual], consumptions, commitments);
    const end = '2026-12-15T05:00:00Z';
    expect(isMinSpendAtRisk(on, end, new Date('2026-12-15T04:00:00Z'))).toBe(true);   // 300 / 800 = 37 %
    expect(isMinSpendAtRisk(on, end, new Date('2026-12-15T02:00:00Z'))).toBe(false);  // trop tôt
    expect(isMinSpendAtRisk(man, end, new Date('2026-12-15T04:00:00Z'))).toBe(false); // 450 / 500 = 90 %
  });

  it('computeVipStats transmet les engagements', () => {
    const stats = computeVipStats([online, manual], consumptions, [], commitments);
    expect(stats.tables.find((t) => t.id === 'r-online')?.minimumSpend).toBe(800);
    expect(stats.consumedTotal).toBe(750);
  });
});

describe('Export des tables : case « Min. dépense »', () => {
  it('montre l’engagement, y compris un minimum levé à 0', () => {
    expect(tableMinSpendCell(800, 'fr').replace(/\s/g, ' ')).toBe('800,00 €');
    expect(tableMinSpendCell(0, 'en')).toBe('€0.00');
  });
  it('reste vide quand le montant n’est pas visible, jamais « 0,00 € »', () => {
    expect(tableMinSpendCell(undefined, 'fr')).toBe('');
    expect(tableMinSpendCell(null, 'fr')).toBe('');
  });
});
