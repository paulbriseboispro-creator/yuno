import { supabase } from '@/integrations/supabase/client';
import type { LineupEntry } from '@/lib/djLineup';

/**
 * Ce que le formulaire de soirée a le DROIT d'écrire sur la moitié « DJ Yuno »
 * du line-up (V1 Console, point E5, décision de Paul du 11/12).
 *
 * Le formulaire n'ajoute plus de DJ Yuno : plus de recherche, plus de demande
 * de booking. Il montre ceux qui sont déjà là (event_djs confirmés, demandes en
 * attente) et laisse seulement en RETIRER un. D'où une règle simple :
 *
 *  - seule une entrée présente À L'OUVERTURE du formulaire et absente au moment
 *    d'enregistrer donne lieu à une écriture (suppression de SA ligne
 *    event_djs, ou annulation de SA demande en attente) ;
 *  - une entrée qui n'était pas là à l'ouverture est ignorée (le formulaire ne
 *    peut plus en créer, mais on ne s'y fie pas) ;
 *  - rien n'est jamais inséré, et aucune suppression « toutes les lignes de la
 *    soirée » n'existe : un DJ qui a accepté sa demande pendant que le
 *    formulaire était ouvert reste à l'affiche.
 *
 * Remplace `saveLineup` (djLineup.ts, delete + reinsert) dans les deux
 * formulaires de soirée. `saveLineup` reste dans la bibliothèque, inutilisé.
 */
export type LineupRemovalPlan = {
  /** dj_ids dont la ligne event_djs de la soirée est à supprimer. */
  removeDjIds: string[];
  /** Demandes de booking en attente à annuler. */
  cancelRequestIds: string[];
  /** Entrées correspondantes (pour nommer une erreur). */
  removed: LineupEntry[];
  /** dj_ids confirmés qui restent à l'affiche (diff send-event-update). */
  keptConfirmedIds: string[];
};

export function planLineupRemovals(initial: LineupEntry[], current: LineupEntry[]): LineupRemovalPlan {
  const keptConfirmed = new Set(current.filter((e) => e.status === 'confirmed').map((e) => e.djId));
  const keptRequests = new Set(
    current.filter((e) => e.status === 'pending' && e.requestId).map((e) => e.requestId as string),
  );
  const plan: LineupRemovalPlan = { removeDjIds: [], cancelRequestIds: [], removed: [], keptConfirmedIds: [] };
  for (const e of initial) {
    if (e.status === 'confirmed') {
      if (keptConfirmed.has(e.djId)) {
        if (!plan.keptConfirmedIds.includes(e.djId)) plan.keptConfirmedIds.push(e.djId);
      } else if (!plan.removeDjIds.includes(e.djId)) {
        plan.removeDjIds.push(e.djId);
        plan.removed.push(e);
      }
    } else if (e.status === 'pending' && e.requestId && !keptRequests.has(e.requestId)) {
      plan.cancelRequestIds.push(e.requestId);
      plan.removed.push(e);
    }
  }
  return plan;
}

export type LineupRemovalResult = {
  /** dj_ids confirmés encore présents après l'enregistrement. */
  directIds: string[];
  errors: Array<{ name: string; message: string }>;
};

/** Applique le plan : une suppression ciblée par DJ retiré, rien d'autre. */
export async function saveLineupRemovals(args: {
  eventId: string;
  initialEntries: LineupEntry[];
  entries: LineupEntry[];
}): Promise<LineupRemovalResult> {
  const plan = planLineupRemovals(args.initialEntries, args.entries);
  const result: LineupRemovalResult = { directIds: [...plan.keptConfirmedIds], errors: [] };
  const nameOf = (pred: (e: LineupEntry) => boolean) => plan.removed.find(pred)?.name ?? 'DJ';

  for (const djId of plan.removeDjIds) {
    const { data, error } = await supabase
      .from('event_djs')
      .delete()
      .eq('event_id', args.eventId)
      .eq('dj_id', djId)
      .select('id');
    // Une suppression refusée par la RLS ne rend aucune erreur : 0 ligne = échec.
    if (error || !data || data.length === 0) {
      result.errors.push({
        name: nameOf((e) => e.djId === djId),
        message: error?.message ?? 'Aucune ligne supprimée (droits insuffisants ?)',
      });
      result.directIds.push(djId); // toujours à l'affiche
    }
  }
  for (const requestId of plan.cancelRequestIds) {
    const { error } = await supabase.rpc('cancel_dj_booking_request', { p_id: requestId });
    if (error) result.errors.push({ name: nameOf((e) => e.requestId === requestId), message: error.message });
  }
  return result;
}
