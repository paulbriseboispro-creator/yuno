/**
 * « Quels plans 3D sont demandés, et lesquels sont en ligne ? » (`/admin/pros/plans-3d`).
 * Page d'ATTENTE posée par le socle de la réservation en 3D : l'entrée de menu, la route et la cible des alertes
 * (`?open=<demande>`, `?package=<paquet>`) existent ; la liste, la demande, le dépôt et le contrôle d'un paquet sont le
 * lot « admin » (RPC prêtes : src/vip/plan3d/api.ts, `fetchAdminVip3dList` et suivantes).
 */
import { Box } from 'lucide-react';
import { EmptyState, Page, useAdminT } from '@/admin/ui';

export default function Plans3dPage() {
  const { t } = useAdminT();
  return (
    <Page title={t('adm.p3d.title')} subtitle={t('adm.p3d.subtitle')}>
      <EmptyState icon={<Box className="a-t3 h-4 w-4" />} title={t('adm.p3d.soon.title')} body={t('adm.p3d.soon.body')} />
    </Page>
  );
}
