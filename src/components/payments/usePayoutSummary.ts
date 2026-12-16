import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { fetchAccountingReports, summarizeReports, type EventReport } from '@/lib/accountingReports';
import { last30DaysFrom, payoutRows, type PayoutRow } from '@/lib/paymentsPage';

export interface PayoutSummary {
  loading: boolean;
  error: boolean;
  rows: PayoutRow[];
  totals: ReturnType<typeof summarizeReports>;
  reload: () => void;
}

/**
 * L'argent des 30 derniers jours, lu EXACTEMENT comme la Comptabilité
 * (`fetchAccountingReports` : factures de la portée, part de co-production,
 * frais Yuno réellement prélevés, Stripe estimé, remboursements). Rien n'est
 * lu quand `enabled` est faux (qui ne voit pas l'argent ne déclenche rien).
 */
export function usePayoutSummary(opts: {
  side: 'venue' | 'organizer';
  venueId: string | null;
  organizerUserId: string | null;
  enabled: boolean;
}): PayoutSummary {
  const { t } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const { side, venueId, organizerUserId, enabled } = opts;
  const scopeReady = side === 'organizer' ? !!organizerUserId : !!venueId;

  const [reports, setReports] = useState<EventReport[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled || !scopeReady) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    setError(false);
    const now = new Date();
    fetchAccountingReports({
      venueId, organizerUserId, side,
      from: last30DaysFrom(now), to: now.toISOString(),
      // Le taux de TVA ne change que le HT, que cette page n'affiche pas.
      vatRate: 20,
      t: (k) => tRef.current(k),
    })
      .then((r) => { if (active) setReports(r); })
      .catch((e) => { console.error('usePayoutSummary', e); if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [enabled, scopeReady, side, venueId, organizerUserId, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { loading, error, rows: payoutRows(reports), totals: summarizeReports(reports), reload };
}
