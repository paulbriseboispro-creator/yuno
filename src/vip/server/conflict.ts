/**
 * « Un collègue est passé avant » : la base refuse le geste parce que l'état a déjà changé (commande déjà acceptée,
 * table déjà prise, réservation plus active). Ce n'est pas une erreur à montrer : l'écran se relit et dit qui l'a fait.
 * Pur, testé.
 */
export const COLLEAGUE_CONFLICT_CODES: ReadonlySet<string> = new Set(['order_state', 'reservation_not_active', 'table_taken', 'placement_changed', 'already_seated', 'guest_count_changed']);

export function isColleagueConflict(code: string | null | undefined): boolean {
  return !!code && COLLEAGUE_CONFLICT_CODES.has(code);
}
