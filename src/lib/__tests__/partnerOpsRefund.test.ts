import { describe, expect, it } from 'vitest';
import { operationsHolder, partnerOpsRefundAllowed } from '../../../supabase/functions/_shared/sale-refund.ts';

const org = { party: 'organizer' as const, id: 'o' };
const club = { party: 'venue' as const, id: 'c' };

describe('operationsHolder (miroir de collab_domain_holder)', () => {
  it('lit la clé operations, puis l’ancien vocabulaire, puis le mode', () => {
    expect(operationsHolder({ design: 'organizer', operations: 'both' }, 'co_event')).toBe('both');
    expect(operationsHolder({ operations: 'organizer' }, 'co_event')).toBe('organizer');
    expect(operationsHolder({ ticketing: 'venue' }, 'co_event')).toBe('venue');
    expect(operationsHolder({ ticketing: 'venue', operations: 'x' }, 'co_event')).toBe('both');
    expect(operationsHolder(null, 'org_hosted')).toBe('venue');
    expect(operationsHolder(null, 'co_event')).toBe('both');
  });
});

describe('le club qui tient les tables rembourse une table encaissée par l’orga', () => {
  it('oui : table, encaissée par l’orga, club aux Opérations, droit de rembourser', () => {
    expect(partnerOpsRefundAllowed({ kind: 'table_reservation', collector: org, callerClubRefunder: true, opsHolder: 'both' })).toBe(true);
    expect(partnerOpsRefundAllowed({ kind: 'table_reservation', collector: org, callerClubRefunder: true, opsHolder: 'venue' })).toBe(true);
  });
  it('non : un billet, une table du club, sans les Opérations, ou sans le droit', () => {
    expect(partnerOpsRefundAllowed({ kind: 'ticket', collector: org, callerClubRefunder: true, opsHolder: 'both' })).toBe(false);
    expect(partnerOpsRefundAllowed({ kind: 'table_reservation', collector: club, callerClubRefunder: true, opsHolder: 'both' })).toBe(false);
    expect(partnerOpsRefundAllowed({ kind: 'table_reservation', collector: org, callerClubRefunder: true, opsHolder: 'organizer' })).toBe(false);
    expect(partnerOpsRefundAllowed({ kind: 'table_reservation', collector: org, callerClubRefunder: false, opsHolder: 'both' })).toBe(false);
    expect(partnerOpsRefundAllowed({ kind: 'table_reservation', collector: null, callerClubRefunder: true, opsHolder: 'both' })).toBe(false);
  });
});
