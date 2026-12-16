/**
 * Les avoirs d'un billet ou d'une table, téléchargeables depuis le tiroir de
 * Commandes. Même RPC que la page de confirmation du client et que l'ancien
 * détail des tables (`get_sale_credit_notes`, ouverte aux parties de la vente).
 * Rien ne s'affiche tant qu'aucun avoir n'existe.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { deliverCreditNote } from '@/lib/generateCreditNotePDF';
import type { CreditNoteDoc } from '@/lib/creditNote';
import type { DocLang } from '@/lib/generateDocuments';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import { BORDER, INNER_BG, T1 } from './ui';

interface Row { id: string; credit_number: string; amount: number; created_at: string; invoice_number: string }

export function OrderCreditNotes({ kind, id, refreshKey = 0, onCount }: {
  kind: 'ticket' | 'table';
  id: string;
  /** Change après un remboursement : relire (l'avoir naît avec lui). */
  refreshKey?: number;
  onCount?: (n: number) => void;
}) {
  const { t, language } = useLanguage();
  const { eur } = useNumberFormat();
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  // Rappel d'affichage : il ne relance pas la lecture.
  const onCountRef = useRef(onCount);
  onCountRef.current = onCount;

  useEffect(() => {
    let live = true;
    setRows([]);
    supabase.rpc('get_sale_credit_notes', {
      p_ticket_id: kind === 'ticket' ? id : null,
      p_table_reservation_id: kind === 'table' ? id : null,
      p_order_id: null,
    }).then(({ data }) => {
      if (!live) return;
      const list = Array.isArray(data) ? (data as unknown as Row[]) : [];
      setRows(list);
      onCountRef.current?.(list.length);
    });
    return () => { live = false; };
  }, [kind, id, refreshKey]);

  const download = useCallback(async (row: Row) => {
    setBusy(row.id);
    try {
      const { data, error } = await supabase.rpc('get_credit_note_doc', { p_id: row.id });
      if (error || !data) throw error ?? new Error('credit_note_unavailable');
      const outcome = await deliverCreditNote(data as unknown as CreditNoteDoc, language as DocLang);
      if (outcome === 'failed') toast.error(t('credit.downloadError'));
    } catch {
      toast.error(t('credit.downloadError'));
    } finally {
      setBusy(null);
    }
  }, [language, t]);

  if (rows.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          onClick={() => download(row)}
          disabled={busy === row.id}
          className="flex w-full items-center gap-2 rounded-[12px] px-3 py-2.5 text-left text-[13px] cursor-pointer disabled:opacity-60"
          style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T1 }}
        >
          <FileText className="h-3.5 w-3.5 shrink-0" />
          {t('credit.download').replace('{number}', row.credit_number).replace('{amount}', eur(-Number(row.amount)))}
        </button>
      ))}
    </div>
  );
}
