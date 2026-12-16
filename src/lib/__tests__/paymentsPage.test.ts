import { describe, it, expect } from 'vitest';
import { paymentAccountState, feeExample, payoutRows, last30DaysFrom } from '@/lib/paymentsPage';
import { summarizeReports, buildAccountingReports } from '@/lib/accountingReports';
import { SERVICE_FEE_RATES } from '@/types/ticketing';
import {
  YUNO_TICKET_TABLE_RATE, YUNO_TICKET_TABLE_MIN, YUNO_TICKET_TABLE_MIN_BDE, YUNO_TABLE_MAX, YUNO_DRINK_RATE,
} from '../../../supabase/functions/_shared/commission';

describe('paymentAccountState', () => {
  it('club sans compte = none', () => {
    expect(paymentAccountState({ hasAccount: false, chargesEnabled: false, payoutsEnabled: false })).toBe('none');
  });
  it('club relié sans encaissement = pending (le club ne connaît pas « restreint »)', () => {
    expect(paymentAccountState({ hasAccount: true, chargesEnabled: false, payoutsEnabled: false })).toBe('pending');
  });
  it('encaissement ouvert, virements en vérification', () => {
    expect(paymentAccountState({ hasAccount: true, chargesEnabled: true, payoutsEnabled: false })).toBe('active_payouts_pending');
  });
  it('tout ouvert = active', () => {
    expect(paymentAccountState({ hasAccount: true, chargesEnabled: true, payoutsEnabled: true })).toBe('active');
  });
  it('organisateur : les quatre états de la carte d’origine', () => {
    expect(paymentAccountState({ hasAccount: false, status: 'none', chargesEnabled: false, payoutsEnabled: false })).toBe('none');
    expect(paymentAccountState({ hasAccount: true, status: 'pending', chargesEnabled: false, payoutsEnabled: false })).toBe('pending');
    expect(paymentAccountState({ hasAccount: true, status: 'restricted', chargesEnabled: false, payoutsEnabled: false })).toBe('restricted');
    // L'encaissement ouvert l'emporte sur l'état stocké, comme la carte d'origine.
    expect(paymentAccountState({ hasAccount: true, status: 'restricted', chargesEnabled: true, payoutsEnabled: true })).toBe('active');
    // `none` sans encaissement = non configuré, même si un id existe (règle de la carte d'origine).
    expect(paymentAccountState({ hasAccount: true, status: 'none', chargesEnabled: false, payoutsEnabled: false })).toBe('none');
  });
});

describe('feeExample', () => {
  it('billet à 20 € : maquette validée (0,99 € Yuno, 0,56 € Stripe, 19,44 € reçus)', () => {
    const ex = feeExample(20, false);
    expect(ex.yunoFee).toBe(0.99);
    expect(ex.charged).toBe(20.99);
    expect(ex.stripe).toBe(0.56);
    expect(ex.receive).toBe(19.44);
    expect(ex.yunoMin).toBe(0.99);
  });
  it('association : minimum réduit', () => {
    const ex = feeExample(10, true);
    expect(ex.yunoFee).toBe(0.49);
    expect(ex.yunoMin).toBe(0.49);
  });
  it('au-dessus du minimum : 4 %', () => {
    expect(feeExample(50, false).yunoFee).toBe(2);
  });
});

describe('miroir des frais de service Yuno', () => {
  it('SERVICE_FEE_RATES = commission.ts', () => {
    expect(SERVICE_FEE_RATES.TICKETS).toBe(YUNO_TICKET_TABLE_RATE);
    expect(SERVICE_FEE_RATES.TABLES).toBe(YUNO_TICKET_TABLE_RATE);
    expect(SERVICE_FEE_RATES.TICKETS_MIN).toBe(YUNO_TICKET_TABLE_MIN);
    expect(SERVICE_FEE_RATES.TICKETS_MIN_BDE).toBe(YUNO_TICKET_TABLE_MIN_BDE);
    expect(SERVICE_FEE_RATES.TABLES_MAX).toBe(YUNO_TABLE_MAX);
    expect(SERVICE_FEE_RATES.DRINKS).toBe(YUNO_DRINK_RATE);
  });
});

describe('payoutRows / summarizeReports', () => {
  const ev = (id: string, start: string) => ({
    id, title: id, start_at: start, event_mode: null, revenue_split_rules: null,
    venue_id: 'v1', partner_venue_id: null, organizer_user_id: null, partner_organizer_id: null, is_bde: false,
  });
  const t = (k: string) => k;

  it('le net par soirée et le total suivent la bande de la Comptabilité', () => {
    const reports = buildAccountingReports({
      events: [ev('a', '2026-12-10T22:00:00Z'), ev('b', '2026-12-12T22:00:00Z')],
      invoices: [
        { id: 'i1', type: 'ticket', amount: 20.99, event_id: 'a', invoice_number: '1', created_at: '2026-12-01', ticket_id: 't1',
          sale: { service_fee: 0.99, refund_amount: 0 } },
        { id: 'i2', type: 'ticket', amount: 41.98, event_id: 'b', invoice_number: '2', created_at: '2026-12-02', ticket_id: 't2',
          sale: { service_fee: 1.98, refund_amount: 10 } },
      ],
    }, { side: 'venue', vatRate: 20, t });

    // La plus récente d'abord.
    expect(reports.map((r) => r.event.id)).toEqual(['b', 'a']);
    const rows = payoutRows(reports);
    expect(rows[1]).toMatchObject({ collected: 20, stripe: 0.56, refunded: 0, net: 19.44 });
    expect(rows[0]).toMatchObject({ collected: 40, refunded: 10 });
    expect(rows[0].net).toBeCloseTo(40 - rows[0].stripe - 10, 2);

    const tot = summarizeReports(reports);
    expect(tot.ttc).toBe(60);
    expect(tot.refundCount).toBe(1);
    expect(tot.net).toBeCloseTo(tot.ttc - tot.stripe - tot.refund, 2);
    expect(rows.reduce((s, r) => s + r.net, 0)).toBeCloseTo(tot.net, 2);
  });

  it('aucune soirée = aucun rapport', () => {
    expect(buildAccountingReports({ events: [], invoices: [] }, { side: 'venue', vatRate: 20, t })).toEqual([]);
    expect(summarizeReports([])).toEqual({ ttc: 0, yuno: 0, stripe: 0, refund: 0, net: 0, refundCount: 0 });
  });
});

describe('last30DaysFrom', () => {
  it('30 jours avant', () => {
    expect(last30DaysFrom(new Date('2026-12-31T00:00:00Z'))).toBe('2026-12-01T00:00:00.000Z');
  });
});
