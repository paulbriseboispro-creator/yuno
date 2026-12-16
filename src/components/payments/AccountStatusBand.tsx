import { CreditCard, Loader2, RefreshCw } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { OrgCard, OrgButton, OrgPill, T1, T2, T3 } from '@/components/org-ui';
import { StripeCountryField } from '@/components/stripe/StripeCountryField';
import { connectCountryName } from '@/lib/stripeConnectCountry';
import type { PaymentAccount } from './types';

/**
 * L'état du compte Stripe en UNE ligne (pastille + phrase + pays + encaissement
 * et virements + « Actualiser »). Sans compte, la bande s'agrandit en carte :
 * pays d'immatriculation puis « Activer les paiements ». Chaque état garde son
 * action d'origine : Reprendre (en attente), Compléter (restreint, ou virements
 * en vérification).
 */
export function AccountStatusBand({ account }: { account: PaymentAccount }) {
  const { t, language } = useLanguage();
  const { state, country, startingOnboarding } = account;

  if (state === 'none') {
    const choice = account.connectCountry;
    return (
      <OrgCard className="mb-4" style={{ padding: 20 }}>
        <div className="flex flex-wrap items-center gap-3">
          <OrgPill tone="muted" dot>{t('pay.state.none')}</OrgPill>
          <p style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{t('pay.none.title')}</p>
        </div>
        <p className="mt-2" style={{ color: T2, fontSize: 13, lineHeight: 1.5 }}>{t('pay.none.desc')}</p>
        <div className="mt-4 max-w-xl space-y-3">
          <StripeCountryField choice={choice} />
          <OrgButton
            variant="primary"
            onClick={() => account.startOnboarding({ country: choice.country })}
            disabled={startingOnboarding || !choice.canCreate}
          >
            {startingOnboarding ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
            {t('pay.none.cta')}
          </OrgButton>
        </div>
      </OrgCard>
    );
  }

  const active = state === 'active' || state === 'active_payouts_pending';
  const pill = active
    ? <OrgPill tone="success" dot>{t('pay.state.active')}</OrgPill>
    : state === 'restricted'
      ? <OrgPill tone="danger" dot>{t('pay.state.restricted')}</OrgPill>
      : <OrgPill tone="warn" dot>{t('pay.state.pending')}</OrgPill>;
  const title = active ? t('pay.active.title') : state === 'restricted' ? t('pay.restricted.title') : t('pay.pending.title');
  const facts = [
    country ? connectCountryName(country, language) : null,
    account.chargesEnabled ? t('pay.charges.open') : t('pay.charges.closed'),
    account.payoutsEnabled ? t('pay.payouts.open') : t('pay.payouts.pending'),
  ].filter(Boolean).join(' · ');
  const detail = state === 'pending' ? t('pay.pending.desc')
    : state === 'restricted' ? t('pay.restricted.desc')
    : state === 'active_payouts_pending' ? t('pay.payoutsPending.desc')
    : null;
  const action = state === 'pending' ? t('pay.pending.cta') : state === 'active' ? null : t('pay.complete');

  return (
    <OrgCard className="mb-4" style={{ padding: '16px 20px' }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {pill}
        <p className="min-w-0" style={{ fontSize: 13.5 }}>
          <span style={{ color: T1, fontWeight: 600 }}>{title}</span>
          <span style={{ color: T2 }}> · {facts}</span>
        </p>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          {action && (
            <OrgButton
              variant={active ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => account.startOnboarding()}
              disabled={startingOnboarding}
            >
              {startingOnboarding && <Loader2 className="h-4 w-4 animate-spin" />}
              {action}
            </OrgButton>
          )}
          <OrgButton variant="ghost" size="sm" onClick={account.refresh}>
            <RefreshCw className="h-3.5 w-3.5" />
            {t('pay.refresh')}
          </OrgButton>
        </div>
      </div>
      {detail && <p className="mt-2" style={{ color: T3, fontSize: 12.5, lineHeight: 1.5 }}>{detail}</p>}
    </OrgCard>
  );
}
