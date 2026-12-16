/**
 * Règles pures de la page Paiements (Console Club + Console Organisateur).
 *
 * - `paymentAccountState` : un seul vocabulaire d'état du compte Stripe pour les
 *   deux Consoles (celui de l'organisateur), calculé depuis ce que chaque hook
 *   expose déjà. Le club ne connaît pas l'état « restreint » : il ne le montre pas.
 * - `feeExample` : la carte « Comment c'est calculé », lue dans les constantes
 *   (Stripe : `fees.ts` ; frais de service Yuno : `SERVICE_FEE_RATES`, miroir de
 *   `supabase/functions/_shared/commission.ts`). Aucun taux écrit ici.
 * - `payoutRows` : le tableau « Par soirée », lu dans les rapports de la
 *   Comptabilité (`accountingReports.ts`), même formule que sa bande de totaux.
 */
import { calcStripeFee, STRIPE_PERCENT, STRIPE_FIXED } from '@/utils/fees';
import { SERVICE_FEE_RATES, calculateServiceFee } from '@/types/ticketing';
import { r2, type EventReport } from '@/lib/accountingReports';

export type PaymentAccountState = 'none' | 'pending' | 'restricted' | 'active_payouts_pending' | 'active';

export function paymentAccountState(input: {
  /** Un compte Stripe est relié (club : `connected` ; organisateur : un état ≠ `none`). */
  hasAccount: boolean;
  /** État lu par l'organisateur ; absent côté club. */
  status?: 'none' | 'pending' | 'active' | 'restricted' | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}): PaymentAccountState {
  const { hasAccount, status, chargesEnabled, payoutsEnabled } = input;
  // « Actif » = l'encaissement est ouvert : c'est ce qui permet de vendre.
  if (chargesEnabled) return payoutsEnabled ? 'active' : 'active_payouts_pending';
  if (status === 'restricted') return 'restricted';
  if (status === 'none' || (status == null && !hasAccount)) return 'none';
  return 'pending';
}

export interface FeeExample {
  price: number;
  /** Frais de service Yuno, payés par le client EN PLUS du prix. */
  yunoFee: number;
  /** Ce que la carte du client est débitée. */
  charged: number;
  /** Frais Stripe estimés, sur le montant débité. */
  stripe: number;
  /** Ce que le vendeur reçoit. */
  receive: number;
  /** Taux et minimum appliqués aux frais Yuno (billets et tables). */
  yunoRate: number;
  yunoMin: number;
  stripePercent: number;
  stripeFixed: number;
}

/** Un billet à `price` € : ce que le client paie, ce que Stripe garde, ce que vous recevez. */
export function feeExample(price: number, isAssociation: boolean): FeeExample {
  const yunoFee = calculateServiceFee(price, 'tickets', isAssociation);
  const charged = r2(price + yunoFee);
  const stripe = calcStripeFee(charged);
  return {
    price,
    yunoFee,
    charged,
    stripe,
    receive: r2(price - stripe),
    yunoRate: SERVICE_FEE_RATES.TICKETS,
    yunoMin: isAssociation ? SERVICE_FEE_RATES.TICKETS_MIN_BDE : SERVICE_FEE_RATES.TICKETS_MIN,
    stripePercent: STRIPE_PERCENT,
    stripeFixed: STRIPE_FIXED,
  };
}

export interface PayoutRow {
  id: string;
  title: string;
  startAt: string | null;
  collected: number;
  stripe: number;
  refunded: number;
  net: number;
}

/** Une ligne par soirée, dans l'ordre de la Comptabilité (la plus récente d'abord). */
export function payoutRows(reports: Pick<EventReport, 'event' | 'ttc' | 'stripe' | 'refund'>[]): PayoutRow[] {
  return reports.map((r) => ({
    id: r.event.id,
    title: r.event.title || '',
    startAt: r.event.start_at,
    collected: r.ttc,
    stripe: r.stripe,
    refunded: r.refund,
    net: r2(r.ttc - r.stripe - r.refund),
  }));
}

/** Début de la fenêtre « 30 derniers jours » (ISO), à l'instant `now`. */
export function last30DaysFrom(now: Date): string {
  return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
}
