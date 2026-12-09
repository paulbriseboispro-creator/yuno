/**
 * Réservations : liste classée + plan, placement avec double validation.
 * COQUILLE posée par le socle : la session `vip-reservations` remplit cette page (et seulement les fichiers de src/vip/reservations/).
 * Contrat (RPC, hooks, composants) : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
 */
import { VipPageShell } from '../shared/VipPageShell';
import { VipSoonCard } from '../shared/VipSoonCard';

export default function ReservationsPage() {
  return (
    <VipPageShell page="reservations" withEvent>
      {({ scope }) => <VipSoonCard prefix={scope.prefix} page="reservations" />}
    </VipPageShell>
  );
}
