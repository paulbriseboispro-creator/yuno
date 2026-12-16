import { useEffect } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { translate } from '@/i18n/orgTranslate';
import { useOrganizerStripe } from '@/hooks/useOrganizerStripe';
import { useConnectCountry } from '@/hooks/useConnectCountry';
import { useIsAssociation } from '@/hooks/useIsAssociation';
import { useActingOrganizer } from '@/hooks/useActingOrganizer';
import { paymentAccountState } from '@/lib/paymentsPage';
import { PaymentsPage } from '@/components/payments/PaymentsPage';
import { Fold } from '@/components/payments/FeeExampleCard';
import { CollabIbanCard } from '@/components/payments/CollabIbanCard';

/**
 * Paiements de la Console Organisateur (`/organizer-app/payments`, et
 * `/organizer-app/settings`, cible du retour de Stripe) : enveloppe de la page
 * commune `PaymentsPage`. Garde ici le hook Stripe de l'organisateur, le retour
 * de Stripe (`?stripe=`) et le dépliant IBAN des règlements entre partenaires.
 *
 * Le compte Stripe et l'IBAN restent ceux de la personne (`user.id`, comme
 * avant : la route est réservée au fondateur, `manageOrganization`). Les
 * chiffres d'argent, eux, sont lus sur l'organisation (`organizerId`).
 */
export default function OrgAppPayments() {
  const { user } = useAuth();
  const { language, t: tk } = useLanguage();
  const acting = useActingOrganizer();
  const isAssociation = useIsAssociation(acting.organizerId) === true;
  const stripe = useOrganizerStripe(user?.id);
  // Pays du compte à ouvrir : lu seulement tant qu'aucun compte n'existe (il est figé ensuite).
  const connectCountry = useConnectCountry(
    { kind: 'organizer', userId: user?.id },
    !stripe.loading && stripe.status === 'none' && !stripe.chargesEnabled,
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('stripe') === 'success') {
      toast.success(translate(language, 'Onboarding Stripe terminé', 'Stripe onboarding complete'));
      window.history.replaceState({}, '', window.location.pathname);
    } else if (params.get('stripe') === 'refresh') {
      toast.info(translate(language, 'Reprenez votre onboarding Stripe', 'Resume your Stripe onboarding'));
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [language]);

  const hasAccount = !!stripe.accountId || stripe.chargesEnabled;

  return (
    <PaymentsPage
      shell="org"
      canSeeMoney={acting.can.viewFinance}
      venueId={null}
      organizerUserId={acting.organizerId}
      isAssociation={isAssociation}
      account={{
        loading: stripe.loading || acting.loading,
        hasAccount,
        state: paymentAccountState({
          hasAccount,
          status: stripe.status,
          chargesEnabled: stripe.chargesEnabled,
          payoutsEnabled: stripe.payoutsEnabled,
        }),
        country: stripe.country,
        chargesEnabled: stripe.chargesEnabled,
        payoutsEnabled: stripe.payoutsEnabled,
        startingOnboarding: stripe.startingOnboarding,
        startOnboarding: (opts) => { void stripe.startOnboarding(opts); },
        openDashboard: () => { void stripe.openDashboard(); },
        refresh: () => { void stripe.refresh(); },
        connectCountry,
      }}
      extraFolds={(
        <Fold title={tk('pay.fold.iban')}>
          <CollabIbanCard userId={user?.id} />
        </Fold>
      )}
    />
  );
}
