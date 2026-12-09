/**
 * Plan de salle : « Dessiner / corriger la salle. »
 * COQUILLE posée par le socle : la session `vip-plan` y met l'ÉDITEUR 2D (src/vip/plan/*). En attendant, le plan
 * vivant s'affiche en lecture avec le composant partagé (VipFloorPlan), pour vérifier le dessin v1 → v2.
 * Contrat : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
 */
import { VipPageShell } from '../shared/VipPageShell';
import { VipSoonCard } from '../shared/VipSoonCard';
import { VipFloorPlan, VipPlanLegend } from '../shared/VipFloorPlan';
import { useVipLivePlan, useVipZones } from '../lib/hooks';
import type { VipScope } from '../lib/types';

function PlanPreview({ scope, eventId }: { scope: VipScope; eventId: string | null }) {
  const plan = useVipLivePlan(scope, eventId);
  const zones = useVipZones(scope, eventId);
  return (
    <VipFloorPlan
      layout={plan.data?.layout ?? null}
      categories={zones.data ?? []}
      height="min(70vh, 620px)"
      overlay={<VipPlanLegend className="absolute bottom-3 left-3" />}
    />
  );
}

export default function PlanPage() {
  return (
    <VipPageShell page="plan" withEvent="organizer">
      {({ scope, eventId }) => (
        <>
          <VipSoonCard prefix={scope.prefix} page="plan" />
          <PlanPreview scope={scope} eventId={scope.mode === 'organizer' ? eventId : null} />
        </>
      )}
    </VipPageShell>
  );
}
