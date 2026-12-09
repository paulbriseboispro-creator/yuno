/**
 * Vue d'ensemble : « Où en est mon VIP, que dois-je faire ? »
 * COQUILLE posée par le socle : la session `vip-reservations` remplit cette page (et seulement les fichiers de src/vip/home/).
 * Contrat (RPC, hooks, composants) : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
 */
import { VipPageShell } from '../shared/VipPageShell';
import { VipSoonCard } from '../shared/VipSoonCard';

export default function HomePage() {
  return (
    <VipPageShell page="home">
      {({ scope }) => <VipSoonCard prefix={scope.prefix} page="home" />}
    </VipPageShell>
  );
}
