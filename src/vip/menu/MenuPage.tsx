/**
 * Carte des bouteilles : bouteilles, prix, photos, visibles ou non.
 * COQUILLE posée par le socle : la session `vip-tarifs-carte` remplit cette page (et seulement les fichiers de src/vip/menu/).
 * Contrat (RPC, hooks, composants) : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
 */
import { VipPageShell } from '../shared/VipPageShell';
import { VipSoonCard } from '../shared/VipSoonCard';

export default function MenuPage() {
  return (
    <VipPageShell page="menu" withEvent="organizer">
      {({ scope }) => <VipSoonCard prefix={scope.prefix} page="menu" />}
    </VipPageShell>
  );
}
