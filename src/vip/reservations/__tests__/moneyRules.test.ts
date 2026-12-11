import { describe, expect, it } from 'vitest';
import { canSetMinimum, minimumState, parseAmount, partialRefundError, suggestedPartialRefund } from '../moneyRules';
import { guestKey } from '../../server/plural';
import { addition, afterOrder, gauge, tableMinimum } from '../../server/money';

describe('remboursement partiel (D-I2)', () => {
  it('refuse vide, zéro, négatif ; refuse le reste entier (= annuler)', () => {
    expect(partialRefundError(null, 300)).toBe('amount');
    expect(partialRefundError(0, 300)).toBe('amount');
    expect(partialRefundError(-5, 300)).toBe('amount');
    expect(partialRefundError(300, 300)).toBe('tooMuch');
    expect(partialRefundError(300.01, 300)).toBe('tooMuch');
    expect(partialRefundError(299.99, 300)).toBeNull();
    expect(partialRefundError(50, 300)).toBeNull();
  });
  it('propose la moitié du reste, arrondie à l’euro, jamais le tout', () => {
    expect(suggestedPartialRefund(300)).toBe(150);
    expect(suggestedPartialRefund(3)).toBe(1);
    expect(suggestedPartialRefund(1)).toBe(0);
  });
  it('lit « 12,50 » et « 12.5 », refuse le reste', () => {
    expect(parseAmount('12,50')).toBe(12.5);
    expect(parseAmount(' 12.5 ')).toBe(12.5);
    expect(parseAmount('1 200')).toBe(1200);
    expect(parseAmount('12,555')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
});

describe('minimum d’une réservation (D-I2)', () => {
  it('état lu sur minimum_override', () => {
    expect(minimumState(null)).toBe('normal');
    expect(minimumState(undefined)).toBe('normal');
    expect(minimumState(0)).toBe('lifted');
    expect(minimumState(250)).toBe('changed');
  });
  it('réservation vivante seulement (même règle que la RPC)', () => {
    expect(canSetMinimum('paid', 'waiting')).toBe(true);
    expect(canSetMinimum('confirmed', 'active')).toBe(true);
    expect(canSetMinimum('paid', 'finished')).toBe(false);
    expect(canSetMinimum('cancelled', 'waiting')).toBe(false);
    expect(canSetMinimum('paid', 'no_show')).toBe(false);
  });
  it('le serveur qui voit l’argent suit l’engagement de la base (minimum levé ou modifié)', () => {
    const base = { minimum_spend: 800, total_price: 800, consumed: 200, deposit: 800, payment_mode: 'online' as const, purchase_source: null };
    expect(tableMinimum({ ...base, commitment: 500 })).toBe(500);
    expect(tableMinimum({ ...base, commitment: 0 })).toBe(0);
    expect(gauge({ ...base, commitment: 0 })).toBe(0);
    expect(afterOrder({ ...base, commitment: 0 }, 100).hasMinimum).toBe(false);
    expect(addition({ ...base, commitment: 0 }).gross).toBe(200);
    expect(addition({ ...base, commitment: 500 }).gross).toBe(500);
    // Sans engagement rendu : règle d'avant.
    expect(tableMinimum(base)).toBe(800);
  });
});

describe('verbe accordé au nombre de convives', () => {
  it('une personne → clé « One »', () => {
    expect(guestKey('vip.server.act.installAt', 1)).toBe('vip.server.act.installAtOne');
    expect(guestKey('vip.server.act.installAt', null)).toBe('vip.server.act.installAtOne');
    expect(guestKey('vip.server.act.installAt', 4)).toBe('vip.server.act.installAt');
  });
});
