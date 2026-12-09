/**
 * Yuno Pro › Hôte VIP (`/vip-host`) : l'app du serveur VIP, reconstruite sur la maquette validée
 * (`docs/audit/2026-12-09-tables-vip-refonte/maquette/app-serveur-vip-v5.html`). Tout vit dans `src/vip/server`.
 */
import { StaffOnboardingGate } from '@/components/staff/StaffOnboardingGate';
import { ServerApp } from '@/vip/server/ServerApp';

export default function VipHostDashboard() {
  return (
    <>
      <StaffOnboardingGate />
      <ServerApp />
    </>
  );
}
