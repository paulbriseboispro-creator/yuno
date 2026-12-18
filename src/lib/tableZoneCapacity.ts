/**
 * Tables encore réservables dans une catégorie (zone) de tables VIP pour une soirée. SOURCE UNIQUE côté client, miroir
 * de la garde de capacité de `create-table-checkout` : une réservation active (en cours de paiement, payée, confirmée),
 * placée sur une table ou non, prend une place ; au-delà de `table_zones.tables_count`, le paiement refuse.
 * Lue par la section Tables VIP de la page Billets (2D) et par la réservation en 3D (`src/vip/plan3d/model.ts`).
 *
 * `null` = la catégorie n'annonce pas de nombre de tables (0 ou absent) : le paiement ne plafonne pas.
 */
export function zoneTablesLeft(tablesCount: number | null | undefined, reserved: number | null | undefined): number | null {
  const max = Number(tablesCount) || 0;
  if (max <= 0) return null;
  return Math.max(0, max - (Number(reserved) || 0));
}
