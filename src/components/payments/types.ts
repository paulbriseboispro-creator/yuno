import type { ConnectCountryChoice } from '@/hooks/useConnectCountry';
import type { PaymentAccountState } from '@/lib/paymentsPage';

/**
 * Ce que la page Paiements sait du compte Stripe, quelle que soit la Console.
 * Les enveloppes (club : `useStripeConnect`, organisateur : `useOrganizerStripe`)
 * le remplissent sans rien changer à leurs appels à `stripe-connect`.
 */
export interface PaymentAccount {
  loading: boolean;
  hasAccount: boolean;
  state: PaymentAccountState;
  country: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  startingOnboarding: boolean;
  startOnboarding: (opts?: { country?: string }) => void;
  openDashboard: () => void;
  refresh: () => void;
  connectCountry: ConnectCountryChoice;
}
