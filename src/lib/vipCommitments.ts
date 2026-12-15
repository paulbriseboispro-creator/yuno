/**
 * L'ENGAGEMENT (le minimum) d'une réservation de table, lu au même endroit que le Service VIP : la base le
 * calcule (`_vip_reservation_commitment` : minimum fixé à la main, sinon prix de la table + différence de
 * surclassement). Ne JAMAIS lire `table_reservations.minimum_spend` pour ça : la colonne vaut 0 pour toute
 * réservation faite en ligne. Aucune formule ici : la RPC `vip_reservation_commitments` rend le chiffre, et
 * seulement à qui voit l'argent de la soirée (une réservation absente du résultat = montant non visible).
 */
import { supabase } from '@/integrations/supabase/client';

type CommitmentRow = { reservation_id: string; commitment: number | string | null };
type RpcResult = { data: unknown; error: { message: string } | null };
type RpcFn = (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;

/** Taille d'un appel (la base en accepte 2 000). */
const CHUNK = 500;

/** Réponse de la RPC → table id → engagement. Lignes sans montant lisible écartées. Pur, testé. */
export function commitmentsFromRows(rows: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!Array.isArray(rows)) return out;
  for (const row of rows as Partial<CommitmentRow>[]) {
    if (!row || typeof row.reservation_id !== 'string' || row.commitment == null) continue;
    const n = Number(row.commitment);
    if (Number.isFinite(n)) out.set(row.reservation_id, n);
  }
  return out;
}

/**
 * Engagement de chaque réservation demandée. Une panne ou un refus rend une table vide : l'écran se passe du
 * minimum (pas de jauge, case vide), il ne montre jamais un faux « 0 ».
 */
export async function fetchReservationCommitments(reservationIds: readonly string[]): Promise<Map<string, number>> {
  const ids = [...new Set(reservationIds.filter(Boolean))];
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const rpc = supabase.rpc.bind(supabase) as unknown as RpcFn;
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  const parts = await Promise.all(chunks.map(async (chunk) => {
    try {
      const { data, error } = await rpc('vip_reservation_commitments', { p_reservation_ids: chunk });
      if (error) return new Map<string, number>();
      return commitmentsFromRows(data);
    } catch {
      return new Map<string, number>();
    }
  }));
  for (const part of parts) for (const [id, value] of part) out.set(id, value);
  return out;
}
