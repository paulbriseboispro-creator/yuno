import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTERS, amountValid, estimatedStripeFee, filterOrders, fromGuest, fromTable, fromTicket, mergeOrders,
  mergeById, ordersHeadline, ordersProgress, parseAmount, refundAmounts, refundBlock, refundErrorCode, refundIsFull, requestedAmount, statusOptionsFor,
  tabFromType, typeFromTab, type GuestSource, type TableSource, type TicketSource,
} from '@/lib/unifiedOrders';

const ev = { eventId: 'e1', eventTitle: 'House Of Masquerade', eventStartAt: '2026-12-20T22:00:00Z', eventTimezone: null, venueName: 'Club' };

function ticket(p: Partial<TicketSource> = {}): TicketSource {
  return {
    id: 't1', ...ev, userEmail: 'camille@example.com', fullName: 'Camille Roux', phone: '+33 6 39 98 12 04',
    quantity: 2, unitPrice: 15, totalPrice: 31.98, serviceFee: 1.98, insuranceFee: null, feeAbsorbed: false,
    refundAmount: 0, status: 'paid', ticketType: 'standard', entryScanned: false, createdAt: '2026-12-14T20:42:00Z',
    paidAt: '2026-12-14T20:43:00Z', roundName: 'First Release', qrCode: 'QR', stripePaymentIntentId: 'pi_1',
    sourceChannel: 'instagram', sourceLabel: null, ...p,
  };
}

function table(p: Partial<TableSource> = {}): TableSource {
  return {
    id: 'r1', ...ev, userEmail: 'hugo@example.com', fullName: 'Hugo Lambert', phone: null, guestCount: 6,
    deposit: 300, totalPrice: 600, serviceFee: 12, managementFee: 0, feeAbsorbed: false, refundAmount: 0,
    status: 'paid', vipStatus: null, createdAt: '2026-12-13T17:05:00Z', paidAt: null, zoneName: 'Carré Or',
    stripePaymentIntentId: 'pi_2', sourceChannel: null, sourceLabel: null, ...p,
  };
}

function guest(p: Partial<GuestSource> = {}): GuestSource {
  return {
    id: 'g1', ...ev, partLabel: 'Liste Léo', fullName: 'Yanis Haddad', email: 'yanis@example.com', phone: null,
    gender: null, entryType: 'drink', state: 'registered', scannedAt: null, createdAt: '2026-12-15T09:12:00Z',
    reservationCode: null, sourceChannel: null, sourceLabel: null, ...p,
  };
}

describe('fusion des trois listes', () => {
  it('une ligne par vente, la plus récente d\'abord', () => {
    const rows = mergeOrders([ticket()], [table()], [guest()]);
    expect(rows.map((r) => r.key)).toEqual(['guestlist:g1', 'ticket:t1', 'table:r1']);
    expect(fromGuest(guest()).amount).toBeNull();
    expect(fromTicket(ticket()).people).toBe(2);
    expect(fromTable(table()).people).toBe(6);
  });
});

describe('filtres', () => {
  const rows = mergeOrders(
    [ticket(), ticket({ id: 't2', status: 'refunded', eventId: 'e2', fullName: 'Thomas Petit', userEmail: 't@example.com', phone: null })],
    [table()],
    [guest(), guest({ id: 'g2', entryType: 'normal', state: 'entered', fullName: 'Sarah Benali' })],
  );
  it('type, soirée, statut', () => {
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, type: 'ticket' })).toHaveLength(2);
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, eventId: 'e2' })).toHaveLength(1);
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, status: 'entered' })).toHaveLength(1);
  });
  it('type d\'entrée seulement sous Guest list', () => {
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, type: 'guestlist', entryType: 'drink' }).map((r) => r.id)).toEqual(['g1']);
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, entryType: 'drink' })).toHaveLength(5);
  });
  it('recherche nom, e-mail, liste, téléphone sans espaces', () => {
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, q: 'léo' })).toHaveLength(2);
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, q: 'hugo@' })).toHaveLength(1);
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, q: '06 39 98 12' }).map((r) => r.id)).toEqual(['t1']);
  });
  it('tri par montant puis par nom', () => {
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, sort: 'amount' })[0].id).toBe('r1');
    expect(filterOrders(rows, { ...DEFAULT_FILTERS, sort: 'name' })[0].name).toBe('Camille Roux');
  });
  it('anciennes adresses ?tab=', () => {
    expect(typeFromTab('vip')).toBe('table');
    expect(typeFromTab('drinks')).toBeNull();
    expect(tabFromType('guestlist')).toBe('guestlist');
    expect(statusOptionsFor('guestlist')).toEqual(['registered', 'entered', 'cancelled']);
  });
});

describe('chiffres d\'en-tête : formules des trois anciens onglets', () => {
  it('additionne billets, tables et guest list', () => {
    const h = ordersHeadline(mergeOrders(
      [
        ticket(), ticket({ id: 't2', status: 'refunded', refundAmount: 15 }),
        ticket({ id: 't3', insuranceFee: 1, totalPrice: 16, serviceFee: 0.99, quantity: 1 }),
        // Billet encore payé, remboursé en partie : 10 € déduits de « Ventes ».
        ticket({ id: 't4', quantity: 1, refundAmount: 10 }),
      ],
      [table({ refundAmount: 50 }), table({ id: 'r2', status: 'confirmed', feeAbsorbed: true, managementFee: 20 }), table({ id: 'r3', status: 'cancelled' })],
      [guest(), guest({ id: 'g2', state: 'entered' }), guest({ id: 'g3', state: 'cancelled' })],
    ));
    // 3 billets payés + 2 tables vendues + 2 inscrits non annulés
    expect(h.orders).toBe(7);
    expect(h.people).toBe(3 + 1 + 12 + 2);
    // billets : (31,98 − 1,98) + (16 − 0,99 − 1) + (31,98 − 1,98 − 10) ;
    // tables : (600 − 12 − 50) + (600 − 12 − 20). Un remboursement partiel est
    // déduit des billets comme des tables.
    expect(h.revenue).toBeCloseTo(30 + 14.01 + 20 + 538 + 568, 2);
    expect(h.refunded).toBe(75);
    expect(h.refundCount).toBe(3);
    expect(h.glShowRate).toBe(50);
    expect(h.glCancelled).toBe(1);
  });
});

describe('remboursement', () => {
  it('éligibilité : billet payé non scanné, table payée, reste > 0', () => {
    expect(refundBlock(fromTicket(ticket()))).toBeNull();
    expect(refundBlock(fromTicket(ticket({ entryScanned: true })))).toBe('entered');
    expect(refundBlock(fromTicket(ticket({ status: 'refunded' })))).toBe('status');
    expect(refundBlock(fromTable(table({ status: 'confirmed' })))).toBe('status');
    expect(refundBlock(fromGuest(guest()))).toBe('free');
    expect(refundBlock(fromTicket(ticket({ refundAmount: 30 })))).toBe('nothingLeft');
    // Table réglée sur place : rien n'est passé par Yuno, pas de bouton.
    expect(refundBlock(fromTable(table({ paymentMode: 'on_site', deposit: 0 })))).toBe('onSite');
    // Billet à 0 € : rien à rendre, jamais remboursé.
    expect(refundBlock(fromTicket(ticket({ totalPrice: 0, serviceFee: 0, unitPrice: 0 })))).toBe('nothingLeft');
  });
  it('montants : plafond, reste, suggestion moins les frais Stripe', () => {
    const a = refundAmounts(fromTicket(ticket({ refundAmount: 5 })))!;
    expect(a.cap).toBe(30);
    expect(a.remaining).toBe(25);
    expect(a.stripeFee).toBe(estimatedStripeFee(31.98));
    expect(estimatedStripeFee(0)).toBe(0);
    expect(a.suggested).toBeCloseTo(30 - 0.73 - 5, 2);
    const tb = refundAmounts(fromTable(table()))!;
    expect(tb.cap).toBe(300);
    expect(tb.charged).toBe(312);
    expect(tb.stripeFee).toBe(estimatedStripeFee(312));
  });
  it('étape 2 : tout, net, autre montant borné au reste', () => {
    const a = refundAmounts(fromTicket(ticket()))!;
    expect(requestedAmount('full', a, '')).toBe(30);
    expect(requestedAmount('net', a, '')).toBe(a.suggested);
    expect(requestedAmount('custom', a, '12,50')).toBe(12.5);
    expect(amountValid(30.01, a)).toBe(false);
    expect(amountValid(0, a)).toBe(false);
    expect(parseAmount('abc')).toBeNull();
    expect(refundIsFull(a, 30)).toBe(true);
    expect(refundIsFull(a, 12)).toBe(false);
  });
});

describe('messages d\'échec d\'owner-refund', () => {
  it('reconnaît les codes du serveur', () => {
    expect(refundErrorCode('Collected by Amoris: only they can refund it')).toEqual({ code: 'collectedBy', name: 'Amoris' });
    expect(refundErrorCode('Nothing left to refund').code).toBe('nothingLeft');
    expect(refundErrorCode('Already refunded').code).toBe('nothingLeft');
    expect(refundErrorCode('No Stripe payment found for this item').code).toBe('noStripe');
    expect(refundErrorCode('This sale was just refunded from another screen — reload').code).toBe('concurrent');
    expect(refundErrorCode('Stripe: card_declined')).toEqual({ code: 'stripe', detail: 'card_declined' });
    expect(refundErrorCode('boom')).toEqual({ code: 'generic', detail: 'boom' });
    expect(refundErrorCode(undefined)).toEqual({ code: 'generic', detail: undefined });
  });
});

describe('chargement progressif', () => {
  it('fusion incrémentale : ajoute à la fin, remplace un doublon à sa place', () => {
    const a = [{ id: '1', v: 'a' }, { id: '2', v: 'b' }];
    const merged = mergeById(a, [{ id: '2', v: 'B' }, { id: '3', v: 'c' }, { id: '4', v: 'd' }]);
    expect(merged.map((r) => r.id)).toEqual(['1', '2', '3', '4']);
    expect(merged[1].v).toBe('B');
    expect(mergeById(a, [])).toBe(a);
    // Une vente arrivée entre deux pages décale l'offset : la ligne revue n'est pas doublée.
    expect(mergeById(merged, [{ id: '4', v: 'd' }, { id: '5', v: 'e' }]).map((r) => r.id)).toEqual(['1', '2', '3', '4', '5']);
  });
  it('mention « partiel » tant qu\'une source n\'est pas finie', () => {
    expect(ordersProgress([{ rows: 1000, done: false }, { rows: 40, done: true }, { rows: 0, done: true }]))
      .toEqual({ complete: false, loaded: 1040 });
    expect(ordersProgress([{ rows: 12000, done: true }, { rows: 40, done: true }, { rows: 3, done: true }]))
      .toEqual({ complete: true, loaded: 12043 });
  });
});
