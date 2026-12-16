import { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLanguage } from '@/contexts/LanguageContext';
import { useVenueContext } from '@/hooks/useVenueContext';
import { useCollabReadOnly } from '@/hooks/useCollabReadOnly';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { supabase } from '@/integrations/supabase/client';
import { orgOwnEventsOr } from '@/lib/coorg';
import type { Tables } from '@/integrations/supabase/types';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, subMonths, startOfYear, endOfYear } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';
import { Search, Download, FileText, ChevronDown, Ticket, Wine, Sparkles, Loader2, FileSpreadsheet, Files, Archive, X } from 'lucide-react';
import { toast } from 'sonner';
import { downloadInvoicePDF, generateInvoicePDF, InvoiceData, InvoiceItem } from '@/lib/generateInvoicePDF';
import { buildInvoicePdfModel, type StoredInvoiceItem } from '@/lib/invoicePdfModel';
import { resolveVatRegime, sellerVat, type VatRegime } from '@/lib/generateDocuments';
import { PDFDocument } from 'pdf-lib';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { creditedOn, netTotals, type AccountingCreditNote, type CreditNoteDoc } from '@/lib/creditNote';
import { deliverCreditNote, generateCreditNotePDF } from '@/lib/generateCreditNotePDF';
import type { DocLang } from '@/lib/generateDocuments';

type InvoiceType = 'ticket' | 'table' | 'order';
type ExportPeriod = 'week' | 'month' | 'quarter' | 'semester' | 'year';

// ─── Yuno Design Tokens ──────────────────────────────────────────────────────
const RED       = '#E8192C';
const T1        = 'rgb(var(--ink)/var(--ink-a96,0.96))';
const T2        = 'rgb(var(--ink)/var(--ink-a58,0.58))';
const T3        = 'rgb(var(--ink)/var(--ink-a36,0.36))';
const BORDER    = 'rgb(var(--ink)/0.085)';
const F_BORDER  = 'rgb(var(--ink)/0.055)';
const C_FAINT   = 'rgb(var(--ink)/0.06)';
const INNER_BG  = 'rgb(var(--ink)/0.032)';
const CARD_BG   = 'linear-gradient(180deg,rgb(var(--sheen)/.045) 0%,rgb(var(--sheen)/.008) 100%),var(--sf-0a0a0c)';
const CARD_SHADOW = '0 1px 0 rgb(var(--sheen)/.05) inset,0 18px 40px -28px rgb(0 0 0/calc(.9*var(--pro-shadow-a)))';

const TYPE_CFG: Record<InvoiceType, { label_key: string; color: string; bg: string; border: string; Icon: React.ComponentType<{ className?: string }> }> = {
  ticket: { label_key: 'invoices.ticket',   color: RED,       bg: 'rgba(232,25,44,0.10)',    border: 'rgba(232,25,44,0.30)',   Icon: Ticket   },
  table:  { label_key: 'invoices.vipTable', color: 'var(--acc-fcd34d)', bg: 'rgba(251,191,36,0.10)',  border: 'rgba(251,191,36,0.25)',  Icon: Sparkles },
  order:  { label_key: 'invoices.order',    color: 'var(--acc-818cf8)', bg: 'rgba(129,140,248,0.10)', border: 'rgba(129,140,248,0.25)', Icon: Wine     },
};

function Chip({ label, color, bg, border, icon }: { label: string; color: string; bg: string; border: string; icon?: React.ReactNode }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600,
      color, background: bg, border: `1px solid ${border}`, whiteSpace: 'nowrap',
    }}>{icon}{label}</span>
  );
}

function ExportDropdown({ label, icon, periods, onSelect, loading, disabled }: {
  label: string; icon: React.ReactNode;
  periods: Record<ExportPeriod, string>;
  onSelect: (p: ExportPeriod) => void;
  loading: boolean; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handler(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => !disabled && setOpen(!open)}
        className="flex items-center gap-2 transition-all duration-150"
        style={{
          background: INNER_BG, border: `1px solid ${open ? 'rgb(var(--ink)/0.15)' : BORDER}`,
          borderRadius: 10, padding: '8px 12px', color: disabled ? T3 : T1,
          fontSize: 13, fontWeight: 500, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
        }}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
        {label}
        <ChevronDown className="h-3.5 w-3.5" style={{ color: T3, transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 0.2s' }} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.15 }}
            style={{
              position: 'absolute', top: 'calc(100% + 6px)', right: 0,
              background: 'var(--sf-0a0a0c)', border: `1px solid ${BORDER}`,
              borderRadius: 12, overflow: 'hidden', zIndex: 50,
              boxShadow: '0 20px 40px -12px rgba(0,0,0,0.9)', minWidth: 160,
            }}
          >
            {(Object.entries(periods) as [ExportPeriod, string][]).map(([p, lbl]) => (
              <button key={p} onClick={() => { onSelect(p); setOpen(false); }}
                className="w-full flex items-center px-4 py-3 text-left transition-all duration-150"
                style={{ borderBottom: `1px solid ${F_BORDER}`, color: T2, fontSize: 13 }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = C_FAINT; (e.currentTarget as HTMLElement).style.color = T1; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'transparent'; (e.currentTarget as HTMLElement).style.color = T2; }}
              >{lbl}</button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface Invoice {
  id: string;
  invoice_number: string;
  created_at: string;
  type: InvoiceType;
  amount: number;
  /** HT et TVA figés à l'émission (export comptable). */
  total_ht: number;
  tva: number;
  customer_email: string;
  customer_name: string | null;
  customer_phone: string | null;
  event_name: string | null;
  event_id: string | null;
  event_date: string | null;
  event_poster: string | null;
  // For PDF generation
  ticket_id: string | null;
  table_reservation_id: string | null;
  order_id: string | null;
  /** Club de la vente ; NULL = soirée d'un organisateur seul (vendeur = l'orga). */
  venue_id?: string | null;
  /** Organisateur vendeur résolu par save_invoice_on_creation. */
  organizer_user_id?: string | null;
}

export default function OwnerInvoices() {
  const { language, t } = useLanguage();
  const { venueId, venue, organizerUserId, scope, loading: venueLoading } = useVenueContext();
  const isOrganizerScope = scope === 'organizer';
  const { canExport } = useCollabReadOnly();
  // In organizer scope there is no venue, so the PDF issuer block is built from the
  // organizer's own legal profile instead of the venue's.
  const allowExport = isOrganizerScope ? true : canExport;
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  // Avoirs (D15) des factures listées : un par remboursement d'une vente facturée.
  const [credits, setCredits] = useState<AccountingCreditNote[]>([]);
  const [downloadingCreditId, setDownloadingCreditId] = useState<string | null>(null);
  const [orgIssuer, setOrgIssuer] = useState<{
    name: string; legalName?: string; address?: string; siret?: string; vatNumber?: string; email?: string;
    rna?: string; vatRegime?: VatRegime;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | InvoiceType>('all');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [exportingPeriod, setExportingPeriod] = useState<ExportPeriod | null>(null);

  const dateLocale = language === 'fr' ? fr : language === 'es' ? es : enUS;

  useEffect(() => {
    if (isOrganizerScope ? organizerUserId : venueId) {
      fetchInvoices();
    }
  }, [venueId, organizerUserId, isOrganizerScope]);

  const fetchInvoices = async () => {
    if (isOrganizerScope ? !organizerUserId : !venueId) return;
    setLoading(true);

    try {
      let invoiceData: Tables<'invoices'>[] | null = null;
      let error: unknown = null;

      if (isOrganizerScope) {
        // Organizer scope: invoices tagged with this organizer OR linked to one of their events.
        const { data: events } = await supabase
          .from('events')
          .select('id')
          .or(orgOwnEventsOr(organizerUserId as string));
        const ids = (events ?? []).map((e) => e.id);
        const orFilter = ids.length > 0
          ? `organizer_user_id.eq.${organizerUserId},event_id.in.(${ids.join(',')})`
          : `organizer_user_id.eq.${organizerUserId}`;
        const res = await supabase
          .from('invoices')
          .select('*')
          .or(orFilter)
          .order('created_at', { ascending: false });
        invoiceData = res.data;
        error = res.error;

        // Load the organizer's legal info once for the PDF issuer block. The
        // legal columns are only readable through get_organizer_legal_identity
        // (owner, team, collab club, super admin — 20260927120000).
        const [{ data: orgProfile }, { data: legalRows }] = await Promise.all([
          supabase
            .from('organizer_profiles')
            .select('display_name, bde_verified')
            .eq('user_id', organizerUserId!)
            .maybeSingle(),
          supabase.rpc('get_organizer_legal_identity', { p_organizer_user_id: organizerUserId! }),
        ]);
        const legal = (Array.isArray(legalRows) ? legalRows[0] : legalRows) ?? null;
        if (orgProfile) {
          setOrgIssuer({
            name: legal?.legal_name || orgProfile.display_name || 'Organisateur',
            legalName: legal?.legal_name || orgProfile.display_name || undefined,
            address: legal?.legal_address || undefined,
            siret: legal?.siret || undefined,
            vatNumber: legal?.vat_number || undefined,
            email: legal?.billing_email || undefined,
            rna: legal?.rna_number || undefined,
            vatRegime: resolveVatRegime({ vat_regime: legal?.vat_regime, bde_verified: orgProfile.bde_verified }),
          });
        }
      } else {
        // Venue scope: invoices from the dedicated invoices table (stored for 2 years)
        const res = await supabase
          .from('invoices')
          .select('*')
          .eq('venue_id', venueId)
          .order('created_at', { ascending: false });
        invoiceData = res.data;
        error = res.error;
      }

      if (error) throw error;

      const mappedInvoices: Invoice[] = (invoiceData || []).map(inv => ({
        id: inv.id,
        invoice_number: inv.invoice_number,
        created_at: inv.created_at,
        type: inv.type as InvoiceType,
        amount: Number(inv.amount) || 0,
        total_ht: Number(inv.total_ht) || 0,
        tva: Number(inv.tva) || 0,
        customer_email: inv.customer_email || '',
        customer_name: inv.customer_name,
        customer_phone: inv.customer_phone,
        event_name: inv.event_name,
        event_id: inv.event_id,
        event_date: inv.event_date,
        event_poster: inv.event_poster,
        ticket_id: inv.ticket_id,
        table_reservation_id: inv.table_reservation_id,
        order_id: inv.order_id,
      }));

      setInvoices(mappedInvoices);

      // Les avoirs de ces factures. Une lecture qui échoue ne cache pas les factures : la liste des avoirs reste vide et le dit dans la console.
      const { data: creditRows, error: creditErr } = await supabase.rpc('get_accounting_credit_notes', {
        p_venue_id: isOrganizerScope ? undefined : venueId ?? undefined,
        p_organizer_user_id: isOrganizerScope ? organizerUserId ?? undefined : undefined,
      });
      if (creditErr) console.error('Error fetching credit notes:', creditErr);
      const ids = new Set(mappedInvoices.map((i) => i.id));
      setCredits(((Array.isArray(creditRows) ? creditRows : []) as unknown as AccountingCreditNote[])
        .filter((c) => ids.has(c.invoice_id))
        .map((c) => ({ ...c, amount: Number(c.amount) || 0, total_ht: Number(c.total_ht) || 0, tva: Number(c.tva) || 0 })));
    } catch (error) {
      console.error('Error fetching invoices:', error);
      toast.error(t('invoices.loadError'));
    } finally {
      setLoading(false);
    }
  };

  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      // Type filter
      if (typeFilter !== 'all' && inv.type !== typeFilter) return false;

      // Search filter
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        return (
          inv.invoice_number.toLowerCase().includes(query) ||
          inv.customer_email.toLowerCase().includes(query) ||
          (inv.customer_name?.toLowerCase().includes(query)) ||
          (inv.event_name?.toLowerCase().includes(query))
        );
      }

      return true;
    });
  }, [invoices, typeFilter, searchQuery]);

  const handleDownloadCredit = async (credit: AccountingCreditNote) => {
    setDownloadingCreditId(credit.id);
    try {
      const { data, error } = await supabase.rpc('get_credit_note_doc', { p_id: credit.id });
      if (error || !data) throw error ?? new Error('credit_note_unavailable');
      const outcome = await deliverCreditNote(data as unknown as CreditNoteDoc, language as DocLang);
      if (outcome === 'failed') toast.error(t('credit.downloadError'));
    } catch (error) {
      console.error('Error downloading credit note:', error);
      toast.error(t('credit.downloadError'));
    } finally {
      setDownloadingCreditId(null);
    }
  };

  const net = useMemo(() => netTotals(invoices, credits), [invoices, credits]);
  const money = (n: number) => `${n.toFixed(2)} €`;

  const getDateRangeForPeriod = (period: ExportPeriod) => {
    const now = new Date();
    switch (period) {
      case 'week':
        return { start: startOfWeek(now, { locale: dateLocale }), end: endOfWeek(now, { locale: dateLocale }) };
      case 'month':
        return { start: startOfMonth(now), end: endOfMonth(now) };
      case 'quarter':
        return { start: startOfQuarter(now), end: endOfQuarter(now) };
      case 'semester':
        return { start: subMonths(startOfMonth(now), 5), end: endOfMonth(now) };
      case 'year':
        return { start: startOfYear(now), end: endOfYear(now) };
    }
  };

  const exportInvoicesCSV = (period: ExportPeriod) => {
    const { start, end } = getDateRangeForPeriod(period);
    
    const periodInvoices = invoices.filter(inv => {
      const date = new Date(inv.created_at);
      return date >= start && date <= end;
    });

    const periodCredits = credits.filter(c => {
      const date = new Date(c.created_at);
      return date >= start && date <= end;
    });

    if (periodInvoices.length === 0 && periodCredits.length === 0) {
      toast.error(t('invoices.noInvoicesPeriod'));
      return;
    }

    // Generate CSV : les factures, puis les avoirs en négatif (avec la facture d'origine et le motif), puis le net.
    const typeLabel = (type: InvoiceType) => type === 'ticket' ? t('invoices.ticket') : type === 'table' ? t('invoices.vipTable') : t('invoices.drink');
    const eur = (n: number) => `${n.toFixed(2)} €`;
    const headers = [t('invoices.csv.number'), t('invoices.csv.date'), t('invoices.csv.type'), t('invoices.csv.amount'), t('credit.csv.ht'), t('credit.csv.vat'), t('invoices.csv.client'), t('invoices.csv.email'), t('invoices.csv.event'), t('credit.csv.invoiceRef'), t('credit.csv.reason')];
    const clean = (v: string) => v.replace(/[;\r\n]+/g, ' ');
    const rows = [
      ...periodInvoices.map(inv => [
        inv.invoice_number,
        format(new Date(inv.created_at), 'dd/MM/yyyy HH:mm'),
        typeLabel(inv.type),
        eur(inv.amount), eur(inv.total_ht), eur(inv.tva),
        inv.customer_name || '-',
        inv.customer_email,
        inv.event_name || '-',
        '', '',
      ]),
      ...periodCredits.map(c => [
        c.credit_number,
        format(new Date(c.created_at), 'dd/MM/yyyy HH:mm'),
        `${t('credit.csv.type')} (${typeLabel(c.type)})`,
        eur(-c.amount), eur(-c.total_ht), eur(-c.tva),
        c.customer_name || '-',
        c.customer_email || '',
        c.event_name || '-',
        c.invoice_number,
        c.reason || '',
      ]),
    ].map(r => r.map(clean));
    const net = netTotals(periodInvoices, periodCredits);
    const totals = periodCredits.length === 0 ? [] : [
      ['', '', t('invoices.totalInvoices'), eur(net.invoices), eur(net.invoicesHt), eur(net.invoices - net.invoicesHt)],
      ['', '', t('credit.csv.credits'), eur(-net.credits), eur(-net.creditsHt), eur(-(net.credits - net.creditsHt))],
      ['', '', t('credit.csv.net'), eur(net.net), eur(net.netHt), eur(net.net - net.netHt)],
    ].map(r => r.map(clean));

    const csv = [headers.join(';'), ...rows.map(r => r.join(';')), ...totals.map(r => r.join(';'))].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    
    const periodLabelsFile: Record<ExportPeriod, string> = {
      week: t('invoices.csv.week'),
      month: t('invoices.csv.month'),
      quarter: t('invoices.csv.quarter'),
      semester: t('invoices.csv.semester'),
      year: t('invoices.csv.year'),
    };
    
    link.href = url;
    link.download = `factures_${periodLabelsFile[period]}_${format(new Date(), 'yyyy-MM-dd')}.csv`;
    link.click();
    URL.revokeObjectURL(url);

    toast.success(t('invoices.exportedCSV').replace('{{count}}', String(periodInvoices.length + periodCredits.length)));
  };

  const exportInvoicesPDF = async (period: ExportPeriod) => {
    const { start, end } = getDateRangeForPeriod(period);
    
    const periodInvoices = invoices.filter(inv => {
      const date = new Date(inv.created_at);
      return date >= start && date <= end;
    });

    const periodCredits = credits.filter(c => {
      const date = new Date(c.created_at);
      return date >= start && date <= end;
    });

    if (periodInvoices.length === 0 && periodCredits.length === 0) {
      toast.error(t('invoices.noInvoicesPeriod'));
      return;
    }

    setExportingPeriod(period);
    toast.info(t('invoices.generating').replace('{{count}}', String(periodInvoices.length + periodCredits.length)));

    try {
      // Create merged PDF
      const mergedPdf = await PDFDocument.create();
      
      for (const invoice of periodInvoices) {
        // Generate invoice data for each invoice
        const invoiceData = await buildInvoiceData(invoice);
        if (invoiceData) {
          const pdfBlob = await generateInvoicePDF(invoiceData, language);
          const pdfBytes = await pdfBlob.arrayBuffer();
          const pdf = await PDFDocument.load(pdfBytes);
          const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
          copiedPages.forEach((page) => mergedPdf.addPage(page));
        }
      }

      // Les avoirs de la période, à la suite des factures.
      for (const credit of periodCredits) {
        const { data: creditDoc } = await supabase.rpc('get_credit_note_doc', { p_id: credit.id });
        if (!creditDoc) continue;
        const pdfBlob = await generateCreditNotePDF(creditDoc as unknown as CreditNoteDoc, language as DocLang);
        const pdf = await PDFDocument.load(await pdfBlob.arrayBuffer());
        const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
        copiedPages.forEach((page) => mergedPdf.addPage(page));
      }

      // Download merged PDF
      const mergedPdfBytes = await mergedPdf.save();
      const blob = new Blob([new Uint8Array(mergedPdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      
      const periodLabelsFile: Record<ExportPeriod, string> = {
        week: 'semaine',
        month: 'mois',
        quarter: 'trimestre',
        semester: 'semestre',
        year: 'annee',
      };
      
      link.href = url;
      link.download = `factures_${periodLabelsFile[period]}_${format(new Date(), 'yyyy-MM-dd')}.pdf`;
      link.click();
      URL.revokeObjectURL(url);

      toast.success(t('invoices.exportedPDF').replace('{{count}}', String(periodInvoices.length + periodCredits.length)));
    } catch (error) {
      console.error('Error exporting PDF:', error);
      toast.error(t('invoices.exportError'));
    } finally {
      setExportingPeriod(null);
    }
  };

  const buildInvoiceData = async (invoice: Invoice): Promise<InvoiceData | null> => {
    // Fetch stored items from invoices table
    const { data: storedInvoice } = await supabase
      .from('invoices')
      .select('items, service_fee, management_fee, insurance_fee, qr_code, ticket_id, table_reservation_id, total_ht, tva, invoice_kind, remaining_on_site')
      .eq('id', invoice.id)
      .maybeSingle();

    const qrCode = storedInvoice?.qr_code || invoice.invoice_number;

    // Short claim reference (TK-/VP-XXXXXX), shown as the ticket number on the bill.
    let referenceCode: string | undefined;
    if (invoice.type === 'ticket' && storedInvoice?.ticket_id) {
      const { data: tk } = await supabase.from('tickets').select('reference_code').eq('id', storedInvoice.ticket_id).maybeSingle();
      referenceCode = tk?.reference_code || undefined;
    } else if (invoice.type === 'table' && storedInvoice?.table_reservation_id) {
      const { data: tr } = await supabase.from('table_reservations').select('reference_code').eq('id', storedInvoice.table_reservation_id).maybeSingle();
      referenceCode = tr?.reference_code || undefined;
    }

    // Repli quand la facture n'a pas de lignes stockées : une ligne selon le type.
    const fallbackItems = (): InvoiceItem[] => {
      if (invoice.type === 'ticket') {
        return [{ description: invoice.event_name || t('invoices.ticket'), quantity: 1, unitPrice: invoice.amount, total: invoice.amount }];
      }
      if (invoice.type === 'table') {
        return [{ description: `${t('invoices.vipTable')} - ${invoice.event_name || ''}`, quantity: 1, unitPrice: invoice.amount, total: invoice.amount }];
      }
      return [{ description: t('invoices.order'), quantity: 1, unitPrice: invoice.amount, total: invoice.amount }];
    };

    // Articles au taux du vendeur (0 % pour une association non assujettie),
    // frais Yuno toujours à 20 % — même règle que le reçu et le trigger
    // save_invoice_on_creation.
    // Le régime n'est celui du lecteur que s'il est l'organisateur VENDEUR de
    // cette facture (pas un co-organisateur d'une soirée menée par un autre).
    const orgVat = isOrganizerScope && !invoice.venue_id && orgIssuer?.vatRegime
      && (!invoice.organizer_user_id || invoice.organizer_user_id === organizerUserId)
      ? sellerVat(orgIssuer.vatRegime, language as 'fr' | 'en' | 'es')
      : { rate: 20 as number, mention: undefined as string | undefined };
    // Une facture de table « A bis » porte ses frais dans ses lignes et sa TVA calculée : le PDF les lit telles
    // quelles (invoicePdfModel). Les autres gardent le calcul d'avant.
    const model = buildInvoicePdfModel(
      {
        type: invoice.type,
        amount: invoice.amount,
        items: (storedInvoice?.items as StoredInvoiceItem[] | null) ?? null,
        service_fee: storedInvoice?.service_fee,
        management_fee: storedInvoice?.management_fee,
        insurance_fee: storedInvoice?.insurance_fee,
        total_ht: storedInvoice?.total_ht,
        tva: storedInvoice?.tva,
        invoice_kind: storedInvoice?.invoice_kind,
        remaining_on_site: storedInvoice?.remaining_on_site,
      },
      (amount, feesTotal) => {
        const itemsTotal = Math.max(0, amount - feesTotal);
        const ht = orgVat.rate === 20
          ? amount / 1.2
          : itemsTotal / (1 + orgVat.rate / 100) + feesTotal / 1.2;
        return { totalHT: ht, tva: amount - ht };
      },
      fallbackItems,
    );

    return {
      invoiceNumber: invoice.invoice_number,
      invoiceDate: new Date(invoice.created_at),
      paymentDate: new Date(invoice.created_at),
      venueName: isOrganizerScope ? (orgIssuer?.name || 'Organisateur') : (venue?.name || 'Venue'),
      venueLegalName: isOrganizerScope ? (orgIssuer?.legalName || orgIssuer?.name) : (venue?.legalName || venue?.name),
      venueAddress: isOrganizerScope ? orgIssuer?.address : venue?.address,
      venueSiret: isOrganizerScope ? orgIssuer?.siret : venue?.siret,
      venueVatNumber: isOrganizerScope ? orgIssuer?.vatNumber : venue?.vatNumber,
      venueRna: isOrganizerScope ? orgIssuer?.rna : undefined,
      vatRate: orgVat.rate,
      vatMention: orgVat.mention,
      venueLogoUrl: isOrganizerScope ? undefined : venue?.logoUrl,
      customerName: invoice.customer_name || invoice.customer_email,
      customerEmail: invoice.customer_email,
      customerPhone: invoice.customer_phone || undefined,
      eventTitle: invoice.event_name || undefined,
      eventDate: invoice.event_date ? new Date(invoice.event_date) : undefined,
      eventPosterUrl: invoice.event_poster || undefined,
      type: invoice.type,
      items: model.items,
      serviceFee: model.serviceFee,
      managementFee: model.managementFee,
      insuranceFee: model.insuranceFee,
      invoiceKind: model.invoiceKind,
      remainingOnSite: model.remainingOnSite,
      totalHT: model.totalHT,
      tva: model.tva,
      totalTTC: model.totalTTC,
      qrCode,
      referenceCode,
    };
  };

  const handleDownloadInvoice = async (invoice: Invoice) => {
    setDownloadingId(invoice.id);
    try {
      const invoiceData = await buildInvoiceData(invoice);
      if (invoiceData) {
        await downloadInvoicePDF(invoiceData, `facture-${invoice.invoice_number}.pdf`);
        toast.success(t('invoices.downloaded'));
      }
    } catch (error) {
      console.error('Error downloading invoice:', error);
      toast.error(t('invoices.downloadError'));
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading || venueLoading) return <OwnerPageSkeleton />;

  const periodLabels: Record<ExportPeriod, string> = {
    week: t('invoices.week'), month: t('invoices.month'),
    quarter: t('invoices.quarter'), semester: t('invoices.semester'), year: t('invoices.year'),
  };

  const typeFilters: { value: 'all' | InvoiceType; label: string }[] = [
    { value: 'all', label: t('invoices.allTypes') },
    { value: 'ticket', label: t('invoices.tickets') },
    { value: 'table', label: t('invoices.vipTables') },
    // Pilier boissons en pause : pas de filtre « Boissons » (src/lib/drinksPillar.ts).
    ...(DRINKS_PILLAR_LIVE ? [{ value: 'order' as const, label: t('invoices.drinks') }] : []),
  ];

  return (
    <div className={isOrganizerScope ? 'pb-12' : 'min-h-screen pb-24'} style={isOrganizerScope ? undefined : { background: 'var(--sf-000000)' }}>
      {!isOrganizerScope && <OwnerHeader title={t('invoices.title')} showBackButton />}

      <div className="w-full px-4 sm:px-6 lg:px-8 py-4">

        {/* Organizer scope renders inside the org shell (which already has a header),
            so we surface the page title in-body instead of via OwnerHeader. */}
        {isOrganizerScope && (
          <div className="mb-5">
            <h1 style={{ color: T1, fontSize: 18, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}>{t('invoices.title')}</h1>
          </div>
        )}

        {/* Retention Notice */}
        <div className="flex items-start gap-3 mb-6"
          style={{ background: 'rgba(232,25,44,0.05)', border: '1px solid rgba(232,25,44,0.18)', borderRadius: 12, padding: '12px 14px' }}>
          <Archive className="h-4 w-4 mt-0.5 flex-none" style={{ color: RED }} />
          <p style={{ color: T2, fontSize: 13, margin: 0 }}>{t('invoices.retentionNotice')}</p>
        </div>

        {/* Stats */}
        <div className={DRINKS_PILLAR_LIVE ? 'grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6' : 'grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6'}>
          {([
            { label: t('invoices.totalInvoices'), value: invoices.length, color: T1 },
            { label: t('invoices.tickets'), value: invoices.filter(i => i.type === 'ticket').length, color: TYPE_CFG.ticket.color },
            { label: t('invoices.vipTables'), value: invoices.filter(i => i.type === 'table').length, color: TYPE_CFG.table.color },
            // Pilier boissons en pause (src/lib/drinksPillar.ts).
            ...(DRINKS_PILLAR_LIVE ? [{ label: t('invoices.drinks'), value: invoices.filter(i => i.type === 'order').length, color: TYPE_CFG.order.color }] : []),
          ] as const).map((s, i) => (
            <div key={i} style={{ background: CARD_BG, border: `1px solid ${BORDER}`, borderRadius: 14, boxShadow: CARD_SHADOW, padding: '14px 16px' }}>
              <p style={{ color: T3, fontSize: 11.5, marginBottom: 4 }}>{s.label}</p>
              <p style={{ color: s.color, fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em', margin: 0 }}>{s.value}</p>
            </div>
          ))}
        </div>

        {/* Net = factures − avoirs (D15) : seulement quand un avoir existe. */}
        {credits.length > 0 && (
          <div className="grid grid-cols-3 gap-3 mb-6">
            {([
              { label: t('credit.kpi.invoices'), value: money(net.invoices), color: T1 },
              { label: t('credit.kpi.credits'), value: money(-net.credits), color: RED },
              { label: t('credit.kpi.net'), value: money(net.net), color: T1 },
            ] as const).map((k, i) => (
              <div key={i} title={i === 2 ? t('credit.net.hint') : undefined}
                style={{ background: CARD_BG, border: `1px solid ${BORDER}`, borderRadius: 14, boxShadow: CARD_SHADOW, padding: '14px 16px' }}>
                <p style={{ color: T3, fontSize: 11.5, marginBottom: 4 }}>{k.label}</p>
                <p style={{ color: k.color, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', margin: 0 }}>{k.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Filters & Export */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4" style={{ color: T3 }} />
            <input
              placeholder={t('invoices.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full outline-none"
              style={{
                background: INNER_BG, border: `1px solid ${searchQuery ? 'rgb(var(--ink)/0.15)' : BORDER}`,
                borderRadius: 10, padding: '9px 36px 9px 36px', color: T1, fontSize: 13.5, fontFamily: 'inherit',
              }}
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2" style={{ color: T3 }}>
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex gap-1.5 flex-wrap">
            {typeFilters.map(f => (
              <button key={f.value} onClick={() => setTypeFilter(f.value)}
                style={{
                  background: typeFilter === f.value ? 'rgb(var(--ink)/0.06)' : 'transparent',
                  border: `1px solid ${typeFilter === f.value ? 'rgb(var(--ink)/0.16)' : BORDER}`,
                  color: typeFilter === f.value ? T1 : T3,
                  borderRadius: 8, padding: '7px 12px', fontSize: 12.5, fontWeight: 500,
                  cursor: 'pointer', transition: 'all 0.15s',
                }}
              >{f.label}</button>
            ))}
          </div>

          {allowExport ? (
            <div className="flex gap-2">
              <ExportDropdown
                label={t('invoices.exportCSV')} icon={<FileSpreadsheet className="h-4 w-4" />}
                periods={periodLabels} onSelect={exportInvoicesCSV}
                loading={exportingPeriod !== null} disabled={exportingPeriod !== null}
              />
              <ExportDropdown
                label={t('invoices.exportPDF')} icon={<Files className="h-4 w-4" />}
                periods={periodLabels} onSelect={exportInvoicesPDF}
                loading={exportingPeriod !== null} disabled={exportingPeriod !== null}
              />
            </div>
          ) : (
            <div className="flex items-center gap-2"
              style={{ background: INNER_BG, border: `1px solid ${BORDER}`, borderRadius: 10, padding: '8px 12px', color: T3, fontSize: 13, opacity: 0.5 }}
              title={t('invoices.exportUnavailableCollab')}
            >
              <Download className="h-4 w-4" />
              {t('invoices.exportDisabledCollab')}
            </div>
          )}
        </div>

        {/* Invoice List */}
        <div style={{ background: CARD_BG, border: `1px solid ${BORDER}`, borderRadius: 18, boxShadow: CARD_SHADOW, overflow: 'hidden' }}>
          {filteredInvoices.length === 0 ? (
            <div className="text-center py-16">
              <FileText className="h-10 w-10 mx-auto mb-3" style={{ color: T3 }} />
              <p style={{ color: T3, fontSize: 14 }}>
                {searchQuery || typeFilter !== 'all' ? t('invoices.noResults') : t('invoices.noInvoices')}
              </p>
            </div>
          ) : (
            filteredInvoices.map((invoice, idx) => {
              const cfg = TYPE_CFG[invoice.type];
              const Icon = cfg.Icon;
              return (
                <div key={invoice.id} className="flex items-center gap-3 flex-wrap"
                  style={{ padding: '12px 16px', borderBottom: idx < filteredInvoices.length - 1 ? `1px solid ${F_BORDER}` : 'none' }}>
                  <p style={{ color: T2, fontSize: 12, fontFamily: 'monospace', margin: 0, minWidth: 80 }}>{invoice.invoice_number}</p>
                  <p style={{ color: T3, fontSize: 12, margin: 0, minWidth: 120 }}>
                    {format(new Date(invoice.created_at), 'dd/MM/yyyy HH:mm', { locale: dateLocale })}
                  </p>
                  <Chip label={cfg.label_key ? t(cfg.label_key) : invoice.type} color={cfg.color} bg={cfg.bg} border={cfg.border}
                    icon={<Icon className="h-3 w-3" />} />
                  <p style={{ color: T1, fontSize: 13, fontWeight: 600, margin: 0, minWidth: 60 }}>{invoice.amount.toFixed(2)} €</p>
                  {creditedOn(invoice.id, credits) > 0 && (
                    <span style={{ color: RED, fontSize: 11.5, fontWeight: 600 }}>
                      {t('credit.credited').replace('{amount}', money(-creditedOn(invoice.id, credits)))}
                    </span>
                  )}
                  <div className="flex-1 min-w-0">
                    {invoice.customer_name && <p className="truncate" style={{ color: T1, fontSize: 13, fontWeight: 500, margin: 0 }}>{invoice.customer_name}</p>}
                    <p className="truncate" style={{ color: T3, fontSize: 12, margin: 0 }}>{invoice.customer_email}</p>
                  </div>
                  <p className="hidden sm:block truncate" style={{ color: T2, fontSize: 12, margin: 0, maxWidth: 140 }}>{invoice.event_name || '—'}</p>
                  <button
                    onClick={() => handleDownloadInvoice(invoice)}
                    disabled={downloadingId === invoice.id}
                    title={t('invoices.downloadPDF')}
                    className="w-9 h-9 flex items-center justify-center rounded-lg cursor-pointer transition-all duration-150 ml-auto"
                    style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T3 }}
                  >
                    {downloadingId === invoice.id
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Download className="h-3.5 w-3.5" />
                    }
                  </button>
                </div>
              );
            })
          )}
        </div>

        {filteredInvoices.length > 0 && (
          <p className="mt-3 text-right" style={{ color: T3, fontSize: 12.5 }}>
            {filteredInvoices.length} {t('invoices.invoiceCount')} &bull;{' '}
            {filteredInvoices.reduce((sum, inv) => sum + inv.amount, 0).toFixed(2)} €
          </p>
        )}

        {/* Avoirs (D15) : un par remboursement d'une vente facturée, avec la facture d'origine. */}
        {credits.length > 0 && (
          <section className="mt-8">
            <h2 style={{ color: T1, fontSize: 15, fontWeight: 600, margin: '0 0 4px' }}>{t('credit.list.title')}</h2>
            <p style={{ color: T3, fontSize: 12.5, margin: '0 0 12px' }}>{t('credit.list.reason')}</p>
            <div style={{ background: CARD_BG, border: `1px solid ${BORDER}`, borderRadius: 18, boxShadow: CARD_SHADOW, overflow: 'hidden' }}>
              {credits.map((credit, idx) => (
                <div key={credit.id} className="flex items-center gap-3 flex-wrap"
                  style={{ padding: '12px 16px', borderBottom: idx < credits.length - 1 ? `1px solid ${F_BORDER}` : 'none' }}>
                  <p style={{ color: T2, fontSize: 12, fontFamily: 'monospace', margin: 0, minWidth: 80 }}>{credit.credit_number}</p>
                  <p style={{ color: T3, fontSize: 12, margin: 0, minWidth: 120 }}>
                    {format(new Date(credit.created_at), 'dd/MM/yyyy HH:mm', { locale: dateLocale })}
                  </p>
                  <p style={{ color: RED, fontSize: 13, fontWeight: 600, margin: 0, minWidth: 60 }}>{money(-credit.amount)}</p>
                  <p style={{ color: T2, fontSize: 12, fontFamily: 'monospace', margin: 0 }} title={t('credit.col.invoice')}>
                    {t('credit.col.invoice')} {credit.invoice_number}
                  </p>
                  <div className="flex-1 min-w-0">
                    {credit.customer_name && <p className="truncate" style={{ color: T1, fontSize: 13, fontWeight: 500, margin: 0 }}>{credit.customer_name}</p>}
                    <p className="truncate" style={{ color: T3, fontSize: 12, margin: 0 }}>{credit.customer_email}</p>
                  </div>
                  <p className="hidden sm:block truncate" style={{ color: T2, fontSize: 12, margin: 0, maxWidth: 140 }}>{credit.event_name || '—'}</p>
                  <button
                    onClick={() => handleDownloadCredit(credit)}
                    disabled={downloadingCreditId === credit.id}
                    title={t('invoices.downloadPDF')}
                    className="w-9 h-9 flex items-center justify-center rounded-lg cursor-pointer transition-all duration-150 ml-auto"
                    style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T3 }}
                  >
                    {downloadingCreditId === credit.id
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Download className="h-3.5 w-3.5" />}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
