/**
 * Tables et tarifs : catégories, prix, acomptes, soirées ouvertes.
 * COQUILLE posée par le socle : la session `vip-tarifs-carte` remplit cette page (et seulement les fichiers de src/vip/rates/).
 * Contrat (RPC, hooks, composants) : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
 */
import { VipPageShell } from '../shared/VipPageShell';
import { VipSoonCard } from '../shared/VipSoonCard';

export default function RatesPage() {
  return (
    <VipPageShell page="rates">
      {({ scope }) => <VipSoonCard prefix={scope.prefix} page="rates" />}
    </VipPageShell>
  );
}
