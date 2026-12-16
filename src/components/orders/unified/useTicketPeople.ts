/**
 * Les autres personnes d'un billet (places 2..N, nommées par l'acheteur).
 * Même lecture que l'ancien détail de Commandes › Billets.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface TicketPerson { id: string; fullName: string | null; email: string | null; phone: string | null; entered: boolean }

/**
 * Les autres personnes d'un billet (places 2..N, nommées par l'acheteur).
 * Même lecture que l'ancien détail : la place 1 est l'acheteur (QR « …-1 »).
 */
export function useTicketPeople(ticketId: string | null, quantity: number) {
  const [people, setPeople] = useState<TicketPerson[]>([]);
  useEffect(() => {
    setPeople([]);
    if (!ticketId || quantity < 2) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('ticket_attendees')
        .select('id, full_name, email, phone, entry_scanned, created_at, qr_code')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true });
      if (cancelled || error || !data) return;
      const buyerPlace = data.find((a) => /-1$/.test(a.qr_code ?? '')) ?? data[0];
      setPeople(data.filter((a) => a !== buyerPlace).map((a) => ({
        id: a.id, fullName: a.full_name, email: a.email, phone: a.phone, entered: !!a.entry_scanned,
      })));
    })();
    return () => { cancelled = true; };
  }, [ticketId, quantity]);
  return people;
}
