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

/**
 * Réservations actives par catégorie, depuis la lecture publique `get_event_table_availability` : une ligne par
 * réservation qui tient une place (les lignes de blocage et de tables voisines n'ont pas de catégorie). Même compte que
 * la garde du paiement. Lu par la page Billets (`useTableAvailability`) et l'aperçu 3D de la Console.
 */
export function reservationsByZoneOf(rows: readonly { zone_id?: string | null }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) if (r.zone_id) out[r.zone_id] = (out[r.zone_id] ?? 0) + 1;
  return out;
}
