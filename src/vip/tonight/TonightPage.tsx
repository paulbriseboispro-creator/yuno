/**
 * Ce soir : la salle en direct, fil d'activité, plan vivant.
 * COQUILLE posée par le socle : la session `vip-ce-soir` remplit cette page (et seulement les fichiers de src/vip/tonight/).
 * Contrat (RPC, hooks, composants) : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
 */
import { VipPageShell } from '../shared/VipPageShell';
import { VipSoonCard } from '../shared/VipSoonCard';

export default function TonightPage() {
  return (
    <VipPageShell page="tonight" withEvent>
      {({ scope }) => <VipSoonCard prefix={scope.prefix} page="tonight" />}
    </VipPageShell>
  );
}
