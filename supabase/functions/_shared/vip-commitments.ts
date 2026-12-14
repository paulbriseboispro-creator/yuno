// L'ENGAGEMENT (le minimum) d'une réservation de table, lu au même endroit que le Service VIP.
//
// La base le calcule (`_vip_reservation_commitment` : minimum fixé à la main, sinon prix de la table +
// différence de surclassement) et la RPC `vip_reservation_commitments` le rend par réservation. Ne JAMAIS lire
// `table_reservations.minimum_spend` pour ça : la colonne vaut 0 pour toute réservation faite en ligne.
// Aucune formule ici. Avec un client au rôle service, toutes les réservations demandées sont rendues ; avec le
// client d'un utilisateur, seulement celles dont il voit l'argent.

import type { RpcClient } from "./rpc-client.ts";

const CHUNK = 500;

/** Réponse de la RPC → table id → engagement. Lignes illisibles écartées. */
export function commitmentsFromRows(rows: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!Array.isArray(rows)) return out;
  for (const row of rows as { reservation_id?: unknown; commitment?: unknown }[]) {
    if (!row || typeof row.reservation_id !== "string" || row.commitment == null) continue;
    const n = Number(row.commitment);
    if (Number.isFinite(n)) out.set(row.reservation_id, n);
  }
  return out;
}

/**
 * Engagement de chaque réservation demandée. Ne lève jamais : une panne rend une table vide, et l'appelant
 * traite une réservation absente comme « minimum inconnu » (pas d'alerte), jamais comme 0 atteint.
 */
export async function loadReservationCommitments(client: RpcClient, reservationIds: readonly string[]): Promise<Map<string, number>> {
  const ids = [...new Set(reservationIds.filter(Boolean))];
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    try {
      const { data, error } = await client.rpc("vip_reservation_commitments", { p_reservation_ids: ids.slice(i, i + CHUNK) });
      if (error) continue;
      for (const [id, value] of commitmentsFromRows(data)) out.set(id, value);
    } catch {
      // réseau : ce lot reste inconnu
    }
  }
  return out;
}
