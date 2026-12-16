import { supabase } from '@/integrations/supabase/client';

/**
 * Porte d'une table à tickets d'invités (table_reservation_guests). Les règles
 * sont en base : la garde refuse l'invité d'une réservation non payée, et le
 * premier invité entré marque la réservation (arrivée, hôte VIP prévenu une
 * fois). Ici, seulement les lectures et les écritures conditionnelles de la porte.
 */

export interface TableGuestRow {
  id: string;
  reservation_id: string;
  guest_number: number;
  full_name: string | null;
  entry_scanned: boolean;
  entry_scanned_at: string | null;
}

/** Le ticket d'une personne d'une table, par son QR (null = ce n'est pas un ticket de table). */
export async function findTableGuestByQr(qr: string, signal?: AbortSignal): Promise<TableGuestRow | null> {
  const query = supabase
    .from('table_reservation_guests')
    .select('id, reservation_id, guest_number, full_name, entry_scanned, entry_scanned_at')
    .eq('qr_code', qr);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  if (error) {
    // Table pas encore créée (base pas à jour) : ce QR n'est pas un ticket de table.
    if (error.code === 'PGRST205' || error.code === '42P01') return null;
    throw error;
  }
  return data;
}

/** Tickets d'une réservation : combien en tout, combien encore dehors (null = aucun ticket). */
export async function tableGuestsOf(reservationId: string, signal?: AbortSignal): Promise<{ total: number; remaining: number } | null> {
  const query = supabase
    .from('table_reservation_guests')
    .select('entry_scanned')
    .eq('reservation_id', reservationId);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw error;
  if (!data || data.length === 0) return null;
  return { total: data.length, remaining: data.filter((g) => !g.entry_scanned).length };
}

/** Une personne entre (premier scan gagne). Rend 1 si c'est ce scan qui l'a fait entrer. */
export async function enterTableGuest(guestId: string, signal?: AbortSignal): Promise<number> {
  const query = supabase
    .from('table_reservation_guests')
    .update({ entry_scanned: true })
    .eq('id', guestId)
    .eq('entry_scanned', false)
    .select('id');
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw error;
  return data?.length ?? 0;
}

/** La personne d'une table qu'un scan du QR de la réservation vient de faire entrer. */
export interface EnteredTableGuest {
  id: string;
  qr: string;
  guest_number: number;
  full_name: string | null;
  /** Personnes de la table encore dehors après ce scan. */
  left: number;
  /** Personnes de la table en tout. */
  total: number;
}

/**
 * QR de la RÉSERVATION : UNE personne entre par scan, la prochaine encore dehors
 * (le titulaire d'abord, puis Invité 1, 2…). Jamais toute la table d'un coup :
 * un ticket = une personne (Paul, 16/12), même règle que le QR du billet entier
 * (18/11). Une table qui n'a que ce QR le fait scanner une fois par personne.
 *
 * Premier scan gagne, personne par personne (un collègue qui prend la même fait
 * passer à la suivante). Un réessai réseau rejoue la MÊME personne, jamais la
 * suivante : une réponse perdue ne fait pas entrer deux personnes. `null` = plus
 * personne à faire entrer (table complète).
 */
export async function enterNextTableGuest(
  reservationId: string,
  by: string | null,
  signal?: AbortSignal,
  attempts = 3,
): Promise<EnteredTableGuest | null> {
  const read = supabase
    .from('table_reservation_guests')
    .select('id, qr_code, guest_number, full_name, entry_scanned')
    .eq('reservation_id', reservationId);
  const { data, error } = await (signal ? read.abortSignal(signal) : read);
  if (error) throw error;
  const total = data?.length ?? 0;
  const free = (data ?? [])
    .filter((g) => !g.entry_scanned)
    .sort((a, b) => a.guest_number - b.guest_number);

  for (let i = 0; i < free.length; i++) {
    const guest = free[i];
    let won = false;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < Math.max(1, attempts); attempt++) {
      try {
        const upd = supabase
          .from('table_reservation_guests')
          .update({ entry_scanned: true })
          .eq('id', guest.id)
          .eq('entry_scanned', false)
          .select('id');
        const res = await (signal ? upd.abortSignal(signal) : upd);
        if (res.error) throw res.error;
        if ((res.data?.length ?? 0) > 0) { won = true; break; }
        // 0 ligne : un collègue l'a fait entrer, ou MON essai précédent est passé
        // et sa réponse s'est perdue.
        if (attempt > 0 && (await tableGuestsEnteredByMeJustNow(reservationId, by, guest.id)) > 0) won = true;
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        if (signal?.aborted) break;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    if (lastError) throw lastError;
    if (won) {
      return {
        id: guest.id, qr: guest.qr_code, guest_number: guest.guest_number, full_name: guest.full_name,
        left: free.length - i - 1, total,
      };
    }
  }
  return null;
}

/**
 * Réponse perdue sur le wifi du club : les personnes de cette table que J'AI fait
 * entrer il y a moins d'une minute (le renvoi tombe sinon sur « déjà scanné »).
 * Avec `guestId`, seulement ce ticket-là.
 */
export async function tableGuestsEnteredByMeJustNow(
  reservationId: string,
  me: string | null,
  guestId?: string,
): Promise<number> {
  if (!me) return 0;
  const since = new Date(Date.now() - 60_000).toISOString();
  let query = supabase
    .from('table_reservation_guests')
    .select('id', { count: 'exact', head: true })
    .eq('reservation_id', reservationId)
    .eq('entry_scanned_by', me)
    .gte('entry_scanned_at', since);
  if (guestId) query = query.eq('id', guestId);
  const { count, error } = await query;
  return error ? 0 : count ?? 0;
}
