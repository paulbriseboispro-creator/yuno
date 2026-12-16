import type { ReactNode } from 'react';
import { ExternalLink, Banknote, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDashboardMode } from '@/contexts/DashboardModeContext';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { OrgButton, T1, T2, T3 } from '@/components/org-ui';
import { AccountStatusBand } from './AccountStatusBand';
import { PayoutKpis, PayoutByNight, PayoutError } from './PayoutSummary';
import { FeeExampleCard, Fold } from './FeeExampleCard';
import { usePayoutSummary } from './usePayoutSummary';
import type { PaymentAccount } from './types';

/**
 * La page « Paiements », commune à la Console Club (`/owner/billing`) et à la
 * Console Organisateur (`/organizer-app/payments`), maquette « direction B »
 * (`docs/audit/2026-12-15-v1-console/maquettes/ventes.html#payB`) :
 * 1. en-tête + « Tableau de bord Stripe » (seulement si un compte existe) ;
 * 2. l'état du compte en une ligne ;
 * 3. quatre chiffres sur 30 jours + le tableau « Par soirée » (mêmes chiffres
 *    que la Comptabilité, masqués pour qui ne voit pas l'argent) ;
 * 4. « Comment c'est calculé » et ses dépliants.
 */
export function PaymentsPage({
  shell,
  account,
  canSeeMoney,
  venueId,
  organizerUserId,
  isAssociation,
  extraFolds,
  footer,
}: {
  shell: 'owner' | 'org';
  account: PaymentAccount;
  canSeeMoney: boolean;
  venueId: string | null;
  organizerUserId: string | null;
  isAssociation: boolean;
  /** Dépliants propres à une Console (IBAN des règlements entre partenaires). */
  extraFolds?: ReactNode;
  /** Bloc sous la page (abonnement club, caché tant que le drapeau est éteint). */
  footer?: ReactNode;
}) {
  const { t } = useLanguage();
  const { basePath } = useDashboardMode();
  const summary = usePayoutSummary({
    side: shell === 'org' ? 'organizer' : 'venue',
    venueId,
    organizerUserId,
    enabled: canSeeMoney,
  });

  if (account.loading || (canSeeMoney && summary.loading && summary.rows.length === 0 && !summary.error)) {
    return <OwnerPageSkeleton variant="stats" />;
  }

  const dashboardButton = account.hasAccount ? (
    <OrgButton size="sm" onClick={account.openDashboard}>
      <ExternalLink className="h-4 w-4" />
      {t('pay.stripeDashboard')}
    </OrgButton>
  ) : null;

  const hasSales = summary.rows.length > 0;

  return (
    <div>
      {shell === 'owner' && (
        <OwnerHeader title={t('pay.title')} showBackButton backTo="/owner/dashboard" rightContent={dashboardButton} />
      )}
      <div className="w-full px-4 pb-16 pt-4 sm:px-6 lg:px-8">
        {shell === 'org' ? (
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 style={{ color: T1, fontSize: 18, fontWeight: 650, letterSpacing: '-0.01em', margin: 0 }}>{t('pay.title')}</h1>
              <p style={{ color: T2, fontSize: 13.5, marginTop: 3 }}>{t('pay.subtitle')}</p>
            </div>
            {dashboardButton}
          </div>
        ) : (
          <p className="mb-4" style={{ color: T2, fontSize: 13.5 }}>{t('pay.subtitle')}</p>
        )}

        <AccountStatusBand account={account} />

        {canSeeMoney && summary.error && <PayoutError onRetry={summary.reload} />}
        {canSeeMoney && !summary.error && hasSales && <PayoutKpis summary={summary} />}

        <div className={canSeeMoney && !summary.error
          ? 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start'
          : 'grid grid-cols-1 gap-4 lg:max-w-xl'}
        >
          {canSeeMoney && !summary.error && <PayoutByNight summary={summary} basePath={basePath} />}
          <FeeExampleCard
            isAssociation={isAssociation}
            folds={(
              <>
                <Fold title={t('pay.fold.balance')}>
                  <p>{t('pay.fold.balanceBody')}</p>
                </Fold>
                {extraFolds}
                <Fold title={t('pay.fold.stripe')}>
                  <p>{t('pay.stripe.intro')}</p>
                  <div className="mt-3 space-y-2.5">
                    {[
                      { icon: ShieldCheck, title: t('pay.stripe.safeTitle'), desc: t('pay.stripe.safeDesc') },
                      { icon: Banknote, title: t('pay.stripe.payoutTitle'), desc: t('pay.stripe.payoutDesc') },
                    ].map(({ icon: Icon, title, desc }) => (
                      <div key={title} className="flex items-start gap-2.5">
                        <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: T3 }} />
                        <div>
                          <p style={{ color: T1, fontSize: 12.5, fontWeight: 600 }}>{title}</p>
                          <p style={{ color: T3, fontSize: 12, lineHeight: 1.5, marginTop: 1 }}>{desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Fold>
              </>
            )}
          />
        </div>

        {footer && <div className="mt-6">{footer}</div>}
      </div>
    </div>
  );
}
