import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { useOwnerVenue } from '@/hooks/useOwnerVenue';
import { useSubscriptionPlan } from '@/hooks/useSubscriptionPlan';
import { useStripeConnect } from '@/hooks/useStripeConnect';
import { useConnectCountry } from '@/hooks/useConnectCountry';
import { SUBSCRIPTIONS_ENABLED } from '@/lib/planFeatures';
import { paymentAccountState } from '@/lib/paymentsPage';
import { PaymentsPage } from '@/components/payments/PaymentsPage';
import { ClubSubscriptionSection } from '@/components/payments/ClubSubscriptionSection';

/**
 * Paiements de la Console Club (`/owner/billing`) : enveloppe de la page commune
 * `PaymentsPage`. Garde ici ce qui est propre au club : le hook Stripe du club,
 * les retours de Stripe (`?stripe=` et `?subscription=`) et l'abonnement (caché
 * tant que SUBSCRIPTIONS_ENABLED est faux).
 *
 * La route est réservée au propriétaire du club (OwnerRoute) : il voit l'argent.
 */
export default function OwnerBilling() {
  const { t } = useLanguage();
  const { venueId } = useOwnerVenue();
  const subscription = useSubscriptionPlan();
  const { loading, refreshPlan } = subscription;
  const { stripeStatus, loading: stripeLoading, startingOnboarding, startOnboarding, openDashboard, refreshStatus, manageSubscription } = useStripeConnect(venueId);
  // Pays du compte à ouvrir : lu seulement tant qu'aucun compte n'existe (il est figé ensuite).
  const connectCountry = useConnectCountry({ kind: 'venue', venueId }, !stripeLoading && !stripeStatus.connected);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    const stripeParam = searchParams.get('stripe');
    if (stripeParam === 'success') {
      toast.success(t('plan.stripeOnboardingSuccess'));
      searchParams.delete('stripe'); setSearchParams(searchParams, { replace: true }); refreshStatus();
    } else if (stripeParam === 'refresh') {
      toast.error(t('plan.stripeOnboardingIncomplete'));
      searchParams.delete('stripe'); setSearchParams(searchParams, { replace: true });
    }
    const subParam = searchParams.get('subscription');
    if (subParam === 'success') {
      toast.success(t('plan.subscriptionActivated'));
      searchParams.delete('subscription'); setSearchParams(searchParams, { replace: true }); refreshPlan();
    } else if (subParam === 'canceled') {
      toast.info(t('plan.subscriptionCanceled'));
      searchParams.delete('subscription'); setSearchParams(searchParams, { replace: true });
    }
    // Sans paramètre de retour Stripe dans l'URL, l'effet ne fait rien : le
    // relancer quand `t` ou un rafraîchisseur change est sans effet.
  }, [searchParams, setSearchParams, t, refreshStatus, refreshPlan]);

  if (loading) return <OwnerPageSkeleton variant="stats" />;

  return (
    <PaymentsPage
      shell="owner"
      canSeeMoney
      venueId={venueId}
      organizerUserId={null}
      // Le plancher réduit est celui d'une association (organisateur), jamais d'un club.
      isAssociation={false}
      account={{
        loading: stripeLoading,
        hasAccount: stripeStatus.connected,
        state: paymentAccountState({
          hasAccount: stripeStatus.connected,
          chargesEnabled: stripeStatus.chargesEnabled,
          payoutsEnabled: stripeStatus.payoutsEnabled,
        }),
        country: stripeStatus.country,
        chargesEnabled: stripeStatus.chargesEnabled,
        payoutsEnabled: stripeStatus.payoutsEnabled,
        startingOnboarding,
        startOnboarding: (opts) => { void startOnboarding(opts); },
        openDashboard: () => { void openDashboard(); },
        refresh: () => { void refreshStatus(); },
        connectCountry,
      }}
      footer={SUBSCRIPTIONS_ENABLED
        ? <ClubSubscriptionSection venueId={venueId} subscription={subscription} manageSubscription={manageSubscription} />
        : null}
    />
  );
}
