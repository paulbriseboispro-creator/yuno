/**
 * Ce soir : le centre de contrôle du patron pendant la soirée (session `vip-ce-soir`).
 * Plan vivant, chiffres de l'instant, ce qui attend, fil d'activité en direct, serveurs en service, gestes de service.
 * Contrat (RPC, hooks, composants) : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
 */
import { Link } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { VipPageShell } from '../shared/VipPageShell';
import { useVipScope } from '../lib/hooks';
import { staffHref } from './links';
import { TonightBoard } from './TonightBoard';
import { INK } from './tokens';

export default function TonightPage() {
  const { t } = useLanguage();
  const scope = useVipScope();
  const invite = (
    <Link to={staffHref(scope.prefix)} className="inline-flex h-9 items-center gap-1.5 rounded-[12px] px-3.5 text-[13px] font-semibold"
      style={{ background: INK(0.06), color: INK(0.9), border: `1px solid ${INK(0.1)}` }}>
      <UserPlus className="h-3.5 w-3.5" />{t('vip.tonight.invite')}
    </Link>
  );
  return (
    <VipPageShell page="tonight" withEvent actions={invite}>
      {({ scope: s, events, eventId }) => <TonightBoard scope={s} events={events} eventId={eventId} />}
    </VipPageShell>
  );
}
