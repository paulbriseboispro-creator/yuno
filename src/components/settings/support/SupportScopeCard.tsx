import { Check, X } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { OrgCard, T1, T2, POS, NEG } from '@/components/org-ui';

/**
 * « Ce que cet accès couvre » : le contrat, vérifié dans le code (R9).
 *   can1 : soirées, billets, guest lists, tables VIP, plan de salle (triggers
 *          de journal, aucun verrou sur ces tables) ;
 *   can2 : profil public (organizer_profiles / venues hors colonnes légales et
 *          Stripe, gardes block_support_sensitive_*) ;
 *   can3 : importer des contacts (20260915170000, attested_via_support) ;
 *   can4 : préparer et envoyer une campagne E-MAIL à la demande du pro
 *          (20260917120000, send-campaign) ; le SMS reste refusé
 *          (send-sms-campaign, support_session_forbidden).
 *   cant1 : argent (Stripe, IBAN, virements, remboursements : owner-refund
 *           refuse, gardes de la migration 20260824120000) ;
 *   cant2 : e-mail de connexion, code, double authentification ;
 *   cant3 : supprimer le compte, s'accorder plus d'accès.
 */
export function SupportScopeCard() {
  const { t } = useLanguage();
  const can = ['supj.can1', 'supj.can2', 'supj.can3', 'supj.can4'];
  const cant = ['supj.cant1', 'supj.cant2', 'supj.cant3'];
  return (
    <OrgCard style={{ padding: 20 }}>
      <h2 style={{ color: T1, fontSize: 15, fontWeight: 650, margin: 0 }}>{t('supportAccess.scopeTitle')}</h2>
      <ul className="mt-3 space-y-2.5">
        {can.map((k) => (
          <li key={k} className="flex items-start gap-2.5" style={{ fontSize: 13, lineHeight: 1.5, color: T2 }}>
            <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: POS }} aria-hidden />
            <span>{t(k)}</span>
          </li>
        ))}
        {cant.map((k) => (
          <li key={k} className="flex items-start gap-2.5" style={{ fontSize: 13, lineHeight: 1.5, color: T2 }}>
            <X className="mt-0.5 h-4 w-4 shrink-0" style={{ color: NEG }} aria-hidden />
            <span>{t(k)}</span>
          </li>
        ))}
      </ul>
    </OrgCard>
  );
}
