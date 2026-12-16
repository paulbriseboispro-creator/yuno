import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { useVenueContext } from '@/hooks/useVenueContext';
import { useDashboardMode } from '@/contexts/DashboardModeContext';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import {
  OrgCard, OrgEmptyState, POS, RED, T1, T2, T3, BORDER, INNER_BG, C_FAINT,
} from '@/components/org-ui';
import { computeYunoFee, getEffectiveSplit } from '@/utils/coEventSplit';
import {
  fetchAccountingReports, summarizeReports, isCoEvent, labelForType, r2, type EventReport,
} from '@/lib/accountingReports';
import { downloadAccountingPDF, type AccountingPdfLine } from '@/lib/generateAccountingPDF';
import { startOfMonth, endOfMonth, subMonths, format } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';
import { Calculator, Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const dfLocale = (lng: string) => (lng === 'fr' ? fr : lng === 'es' ? es : enUS);
const eur = (n: number) => `${(n || 0).toFixed(2)} €`;
// CSV-escape a free-text cell (delimiter is ';'): quote + double inner quotes when needed.
const csvCell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

// Guard against malformed dates: a truthy-but-invalid `start_at`/`created_at`
// string would make date-fns `format()` throw "Invalid time value" mid-render
// and crash the whole page through the route ErrorBoundary.
const safeDate = (s?: string | null): Date | null => {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};
const safeFormat = (s: string | null | undefined, fmt: string, opts?: Parameters<typeof format>[2]): string => {
  const d = safeDate(s);
  return d ? format(d, fmt, opts) : '';
};

/**
 * Shared accounting page for the Club Console AND the Organizer Console.
 * Aggregates the issued invoices across every event the viewer is party to,
 * one card per event, applying the co-production split so all figures reflect
 * "your share". Mounted at /owner/accounting and /organizer-app/accounting.
 */
export default function OwnerAccounting() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { venueId, organizerUserId, scope, loading: venueLoading } = useVenueContext();
  const { basePath } = useDashboardMode();
  const isOrganizerScope = scope === 'organizer';
  const side: 'venue' | 'organizer' = isOrganizerScope ? 'organizer' : 'venue';
  const scopeReady = isOrganizerScope ? !!organizerUserId : !!venueId;

  const [vatRate, setVatRate] = useState(20);
  const [period, setPeriod] = useState<string>(format(new Date(), 'yyyy-MM'));
  const [reports, setReports] = useState<EventReport[]>([]);
  // Nom de l'entité (club ou orga) pour l'en-tête du PDF — le PDF affichait le
  // TITRE DE L'EVENT à la place du nom du lieu.
  const [scopeName, setScopeName] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Last 12 months + all-time, for the period selector.
  const periodOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [{ value: 'all', label: t('acct.allTime') }];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = subMonths(now, i);
      opts.push({ value: format(d, 'yyyy-MM'), label: format(d, 'MMMM yyyy', { locale: dfLocale(language) }) });
    }
    return opts;
  }, [language, t]);

  useEffect(() => {
    if (!scopeReady) return;
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueId, organizerUserId, isOrganizerScope, scopeReady, period]);

  async function fetchAll() {
    setLoading(true);
    try {
      const scopeId = isOrganizerScope ? organizerUserId! : venueId!;

      if (isOrganizerScope) {
        supabase.from('organizer_profiles').select('display_name').eq('user_id', scopeId).maybeSingle()
          .then(({ data }) => setScopeName((data as { display_name?: string } | null)?.display_name ?? ''));
      } else {
        supabase.from('venues').select('name').eq('id', scopeId).maybeSingle()
          .then(({ data }) => setScopeName((data as { name?: string } | null)?.name ?? ''));
      }

      // UNE lecture serveur : toutes les factures de la portée et de la période,
      // chacune avec la vente qu'elle facture (frais Yuno stockés, remboursement,
      // nom du tarif ou de la formule). Le calcul vit dans `accountingReports.ts`,
      // partagé avec la page Paiements.
      let from: string | null = null;
      let to: string | null = null;
      if (period !== 'all') {
        const [yy, mm] = period.split('-').map(Number);
        from = startOfMonth(new Date(yy, mm - 1)).toISOString();
        to = endOfMonth(new Date(yy, mm - 1)).toISOString();
      }
      const built = await fetchAccountingReports({
        venueId: isOrganizerScope ? null : scopeId,
        organizerUserId: isOrganizerScope ? scopeId : null,
        side, from, to, vatRate, t,
      });
      setReports(built);
    } catch (err) {
      console.error(err);
      toast.error(t('acct.loadError'));
    } finally {
      setLoading(false);
    }
  }

  // Recompute HT/VAT split when the VAT selector changes (cheap, no refetch).
  const displayReports = useMemo(() => reports.map(rep => {
    const ht = r2(rep.ttc / (1 + vatRate / 100));
    return {
      ...rep, ht, vat: r2(rep.ttc - ht),
      lines: rep.lines.map(l => ({ ...l, htShare: r2(l.ttcShare / (1 + vatRate / 100)) })),
    };
  }), [reports, vatRate]);

  const totals = useMemo(() => {
    const { ttc, yuno, stripe, refund, net } = summarizeReports(displayReports);
    const ht = r2(ttc / (1 + vatRate / 100));
    return { ttc, ht, vat: r2(ttc - ht), yuno, stripe, refund, net };
  }, [displayReports, vatRate]);

  async function handlePdf(rep: EventReport, lang: 'fr' | 'en') {
    setDownloading(`${rep.event.id}-${lang}`);
    try {
      const lines: AccountingPdfLine[] = rep.lines.map(l => ({
        label: l.label, qty: l.qty, htShare: r2(l.ttcShare / (1 + vatRate / 100)), ttcShare: l.ttcShare,
      }));
      const ht = r2(rep.ttc / (1 + vatRate / 100));
      downloadAccountingPDF({
        venueName: scopeName || rep.event.title || '',
        eventTitle: rep.event.title || '—',
        eventDate: rep.event.start_at ? new Date(rep.event.start_at) : undefined,
        creatorSharePct: rep.creatorPct,
        vatRate,
        lines,
        totalHt: ht,
        totalVat: r2(rep.ttc - ht),
        totalBalance: rep.ttc,
      }, `compta-${(rep.event.title || 'event').slice(0, 24).replace(/\s+/g, '-')}-${lang}.pdf`, lang);
    } finally {
      setDownloading(null);
    }
  }

  function exportCSV() {
    if (displayReports.length === 0) { toast.error(t('acct.nothingToExport')); return; }
    setExporting(true);
    try {
      const headers = [
        t('acct.csvEvent'), t('acct.csvDate'), t('acct.csvInvoice'), t('acct.csvType'), t('acct.csvDetail'),
        t('acct.csvClient'), t('acct.csvAmountTtc'), t('acct.csvShareTtc'), t('acct.csvShareHt'), t('acct.csvVat'),
      ];
      const rows: string[][] = [];
      displayReports.forEach(rep => {
        const co = isCoEvent(rep.event);
        rep.invoices.forEach(inv => {
          const split = getEffectiveSplit(rep.event.revenue_split_rules, inv.type, rep.event.event_mode);
          const pct = co ? (side === 'venue' ? split.venue_pct : split.organizer_pct) : 100;
          // Reuse the fee resolved at fetch time; never re-derive it here, or the CSV
          // would disagree with the on-screen report for pre-cap reservations.
          const yuno = inv.yunoFee ?? computeYunoFee(inv.type, inv.amount, rep.event.is_bde ?? false);
          const ttcShare = r2((inv.amount - yuno) * pct / 100);
          const htShare = r2(ttcShare / (1 + vatRate / 100));
          rows.push([
            csvCell(rep.event.title || ''), safeFormat(inv.created_at, 'dd/MM/yyyy'),
            inv.invoice_number, labelForType(inv.type, t), csvCell(inv.detail || ''),
            csvCell(inv.customer_name || inv.customer_email),
            inv.amount.toFixed(2), ttcShare.toFixed(2), htShare.toFixed(2), r2(ttcShare - htShare).toFixed(2),
          ]);
        });
      });
      const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
      const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `compta-${period}-${side}-${format(new Date(), 'yyyy-MM-dd')}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(`${rows.length} ${t('acct.exported')}`);
    } finally {
      setExporting(false);
    }
  }

  if (venueLoading || (loading && reports.length === 0)) {
    return (
      <div>
        {!isOrganizerScope && <OwnerHeader title={t('acct.title')} />}
        <OwnerPageSkeleton />
      </div>
    );
  }

  const selectStyle: React.CSSProperties = {
    background: INNER_BG, border: `1px solid ${BORDER}`, borderRadius: 10,
    color: T1, fontSize: 13, padding: '8px 11px', outline: 'none', cursor: 'pointer',
  };

  const periodVatControls = (
    <div className="flex items-center gap-2">
      <select value={period} onChange={e => setPeriod(e.target.value)} style={selectStyle}>
        {periodOptions.map(o => <option key={o.value} value={o.value} style={{ background: 'var(--sf-0a0a0c)' }}>{o.label}</option>)}
      </select>
      <select value={vatRate} onChange={e => setVatRate(Number(e.target.value))} style={selectStyle}>
        {[20, 10, 5.5, 0].map(rt => <option key={rt} value={rt} style={{ background: 'var(--sf-0a0a0c)' }}>{t('acct.vat')} {rt}%</option>)}
      </select>
    </div>
  );

  return (
    <div>
      {/* Organizer scope renders inside the org shell (which already has its own
          header + OwnerVenueProvider-free context), so we surface the title and
          controls in-body instead of via OwnerHeader to avoid the provider crash. */}
      {/* Sous lg, l'en-tête n'a pas la place des deux sélecteurs : ils passent dans le corps. */}
      {!isOrganizerScope && <OwnerHeader title={t('acct.title')} rightContent={<div className="hidden lg:block">{periodVatControls}</div>} />}

      <div className="w-full px-4 sm:px-6 lg:px-8 pt-4 pb-16">
        {!isOrganizerScope && <div className="mb-4 lg:hidden">{periodVatControls}</div>}
        {isOrganizerScope && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h1 style={{ color: T1, fontSize: 18, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>{t('acct.title')}</h1>
            {periodVatControls}
          </div>
        )}
        <p style={{ color: T3, fontSize: 13, marginBottom: 16 }}>{t('acct.subtitle')}</p>

        {/* Global summary */}
        <OrgCard className="mb-5" style={{ padding: 20 }}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-5 gap-x-3">
            <Kpi label={t('acct.kpiHt')} value={eur(totals.ht)} />
            <Kpi label={t('acct.kpiVat')} value={eur(totals.vat)} />
            <Kpi label={t('acct.kpiTtc')} value={eur(totals.ttc)} />
            <Kpi label={t('acct.kpiNet')} value={eur(totals.net)} accent={POS} />
            <Kpi label={t('acct.kpiYuno')} value={eur(totals.yuno)} muted />
            <Kpi label={t('acct.kpiStripe')} value={`- ${eur(totals.stripe)}`} muted />
            <Kpi label={t('acct.kpiRefunds')} value={`- ${eur(totals.refund)}`} muted />
            <div className="flex items-end">
              <button
                onClick={exportCSV}
                disabled={exporting || displayReports.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-semibold disabled:opacity-50"
                style={{ background: C_FAINT, border: `1px solid ${BORDER}`, color: T2 }}
              >
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
                {t('acct.exportCsv')}
              </button>
            </div>
          </div>
        </OrgCard>

        {/* Per-event cards */}
        {displayReports.length === 0 ? (
          <OrgEmptyState icon={Calculator} title={t('acct.emptyTitle')} description={t('acct.emptyDesc')} />
        ) : (
          <div className="space-y-4">
            {displayReports.map(rep => {
              const co = isCoEvent(rep.event);
              return (
              <OrgCard key={rep.event.id} style={{ padding: 22 }}>
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 style={{ color: T1, fontSize: 17, fontWeight: 700, letterSpacing: '-0.01em' }}>
                        {rep.event.title || '—'}
                      </h3>
                      <ModePill co={co} pct={rep.creatorPct} t={t} />
                    </div>
                    <p style={{ color: T3, fontSize: 12, marginTop: 3 }}>
                      {safeFormat(rep.event.start_at, 'EEEE d MMMM yyyy', { locale: dfLocale(language) })}
                      {'  ·  '}{t('acct.vat')}: {vatRate}%
                    </p>
                  </div>
                  <div className="flex flex-shrink-0 gap-2">
                    <PdfBtn loading={downloading === `${rep.event.id}-fr`} onClick={() => handlePdf(rep, 'fr')} label="PDF FR" />
                    <PdfBtn loading={downloading === `${rep.event.id}-en`} onClick={() => handlePdf(rep, 'en')} label="PDF EN" />
                  </div>
                </div>

                {/* Line items */}
                <div className="overflow-x-auto">
                  <table className="w-full" style={{ borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ color: T3, textAlign: 'left' }}>
                        <th style={{ padding: '6px 8px', fontWeight: 600 }}>{t('acct.colRate')}</th>
                        <th style={{ padding: '6px 8px', fontWeight: 600, textAlign: 'right' }}>{t('acct.colQty')}</th>
                        <th style={{ padding: '6px 8px', fontWeight: 600, textAlign: 'right' }}>{t('acct.colHt')}</th>
                        <th style={{ padding: '6px 8px', fontWeight: 600, textAlign: 'right' }}>{t('acct.colTtc')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rep.lines.map((l, i) => (
                        <tr key={i} style={{ borderTop: `1px solid ${BORDER}`, color: T1 }}>
                          <td style={{ padding: '9px 8px' }}>{l.label}</td>
                          <td style={{ padding: '9px 8px', textAlign: 'right', color: T2 }}>{l.qty}</td>
                          <td style={{ padding: '9px 8px', textAlign: 'right', color: T2, fontVariantNumeric: 'tabular-nums' }}>{eur(l.htShare)}</td>
                          <td style={{ padding: '9px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{eur(l.ttcShare)}</td>
                        </tr>
                      ))}
                      <tr style={{ borderTop: `1px solid ${BORDER}`, color: T2 }}>
                        <td colSpan={3} style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 600 }}>{t('acct.totalHt')}</td>
                        <td style={{ padding: '9px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{eur(rep.ht)}</td>
                      </tr>
                      <tr style={{ color: T2 }}>
                        <td colSpan={3} style={{ padding: '4px 8px', textAlign: 'right', fontWeight: 600 }}>{t('acct.vat')}</td>
                        <td style={{ padding: '4px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{eur(rep.vat)}</td>
                      </tr>
                      <tr style={{ borderTop: `1px solid ${BORDER}` }}>
                        <td colSpan={3} style={{ padding: '11px 8px', textAlign: 'right', color: T1, fontWeight: 800, letterSpacing: '0.02em' }}>{t('acct.totalBalance')}</td>
                        <td style={{ padding: '11px 8px', textAlign: 'right', color: T1, fontSize: 18, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{eur(rep.ttc)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </OrgCard>
              );
            })}
          </div>
        )}

        <p style={{ color: T3, fontSize: 11.5, marginTop: 18, lineHeight: 1.5 }}>{t('acct.footnote')}</p>
      </div>
    </div>
  );
}

/**
 * Settlement-mode badge. Solo events are direct Stripe charges (the viewer is the
 * merchant of record, money settles straight to their connected account); co-events
 * settle by split/transfer, so we surface the viewer's share right on the card.
 */
function ModePill({ co, pct, t }: { co: boolean; pct: number; t: (k: string) => string }) {
  const label = co ? `${t('acct.modeCoPro')} · ${pct.toFixed(0)}% ${t('acct.modeShare')}` : t('acct.modeSolo');
  return (
    <span style={{
      fontSize: 10.5, fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase',
      padding: '3px 8px', borderRadius: 999, whiteSpace: 'nowrap',
      color: co ? RED : T3,
      background: co ? 'rgba(232,25,44,0.12)' : C_FAINT,
      border: `1px solid ${co ? 'rgba(232,25,44,0.28)' : BORDER}`,
    }}>{label}</span>
  );
}

function Kpi({ label, value, accent, muted }: { label: string; value: string; accent?: string; muted?: boolean }) {
  return (
    <div>
      <p style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: 4 }}>{label}</p>
      <p style={{ color: accent || (muted ? T2 : T1), fontSize: 19, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{value}</p>
    </div>
  );
}

function PdfBtn({ loading, onClick, label }: { loading: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold disabled:opacity-50"
      style={{ background: C_FAINT, border: `1px solid ${BORDER}`, color: T2 }}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
      {label}
    </button>
  );
}
