import { Link } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat, pctFmt } from '@/components/analytics/kitFormat';
import { OrgCard, OrgButton, POS, T1, T2, T3, F_BORDER } from '@/components/org-ui';
import { STRIPE_PERCENT, STRIPE_FIXED } from '@/utils/fees';
import type { PayoutSummary as Summary } from './usePayoutSummary';

const LAB = { color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' } as const;
const NUM = { fontVariantNumeric: 'tabular-nums', fontWeight: 640, letterSpacing: '-0.02em', whiteSpace: 'nowrap' } as const;

/** « − 96,43 € » : un montant retiré, jamais « - 96,43 € » ni « −0,00 € » écrit à la main. */
function minus(eur: (v: number) => string, v: number) {
  return v > 0 ? `− ${eur(v)}` : eur(0);
}

function Kpi({ label, value, hint, accent }: { label: string; value: string; hint: string; accent?: string }) {
  return (
    <OrgCard style={{ padding: '16px 18px' }}>
      <span style={LAB}>{label}</span>
      <span className="block" style={{ ...NUM, color: accent || T1, fontSize: 'clamp(22px, 2.4vw, 28px)', lineHeight: 1, marginTop: 8 }}>{value}</span>
      <span className="block" style={{ color: T2, fontSize: 12.5, marginTop: 6 }}>{hint}</span>
    </OrgCard>
  );
}

/** Les quatre chiffres des 30 derniers jours (même calcul que la Comptabilité). */
export function PayoutKpis({ summary }: { summary: Summary }) {
  const { t } = useLanguage();
  const { eur, locale } = useNumberFormat();
  const { totals } = summary;
  const rate = `${pctFmt(STRIPE_PERCENT * 100, locale, 1)} + ${eur(STRIPE_FIXED)}`;
  const refundsHint = totals.refundCount === 0 ? t('pay.kpi.refundsNone')
    : totals.refundCount === 1 ? t('pay.kpi.refundsOne')
    : t('pay.kpi.refundsMany').replace('{n}', String(totals.refundCount));
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi label={t('pay.kpi.collected')} value={eur(totals.ttc)} hint={t('pay.kpi.collectedHint')} />
      <Kpi label={t('pay.kpi.stripe')} value={minus(eur, totals.stripe)} hint={t('pay.kpi.stripeHint').replace('{rate}', rate)} />
      <Kpi label={t('pay.kpi.refunds')} value={minus(eur, totals.refund)} hint={refundsHint} />
      <Kpi label={t('pay.kpi.net')} value={eur(totals.net)} hint={t('pay.kpi.netHint')} accent={POS} />
    </div>
  );
}

/** Le tableau « Par soirée », avec les liens vers Commandes et Comptabilité. */
export function PayoutByNight({ summary, basePath }: { summary: Summary; basePath: string }) {
  const { t } = useLanguage();
  const { eur, locale } = useNumberFormat();
  const date = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(d);
  };
  const [before, middle, after] = splitNote(t('pay.byNight.note'));
  const linkStyle = { color: T1, fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3 } as const;

  return (
    <OrgCard className="min-w-0 overflow-hidden">
      <div style={{ padding: '20px 22px 8px' }}>
        <p style={{ color: T1, fontSize: 15, fontWeight: 600 }}>{t('pay.byNight.title')}</p>
        <p style={{ color: T3, fontSize: 12.5, marginTop: 3, lineHeight: 1.5 }}>
          {before}<Link to={`${basePath}/orders`} style={linkStyle}>{t('pay.link.orders')}</Link>
          {middle}<Link to={`${basePath}/accounting`} style={linkStyle}>{t('pay.link.accounting')}</Link>{after}
        </p>
      </div>
      {summary.rows.length === 0 ? (
        <div className="px-6 pb-10 pt-6 text-center">
          <Wallet className="mx-auto mb-3 h-8 w-8" style={{ color: 'rgb(var(--ink)/0.14)' }} />
          <p style={{ color: T1, fontSize: 14, fontWeight: 560 }}>{t('pay.empty.title')}</p>
          <p style={{ color: T3, fontSize: 12.5, marginTop: 4 }}>{t('pay.empty.desc')}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full" style={{ borderCollapse: 'collapse', fontSize: 13.5 }}>
            <thead>
              <tr>
                <th style={{ ...LAB, textAlign: 'left', padding: '10px 16px 10px 22px', whiteSpace: 'nowrap' }}>{t('pay.col.night')}</th>
                <th style={{ ...LAB, textAlign: 'right', padding: '10px 16px', whiteSpace: 'nowrap' }}>{t('pay.col.collected')}</th>
                <th className="hidden sm:table-cell" style={{ ...LAB, textAlign: 'right', padding: '10px 16px', whiteSpace: 'nowrap' }}>{t('pay.col.stripe')}</th>
                <th className="hidden sm:table-cell" style={{ ...LAB, textAlign: 'right', padding: '10px 16px', whiteSpace: 'nowrap' }}>{t('pay.col.refunded')}</th>
                <th style={{ ...LAB, textAlign: 'right', padding: '10px 22px 10px 16px', whiteSpace: 'nowrap' }}>{t('pay.col.net')}</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((r) => (
                <tr key={r.id} style={{ borderTop: `1px solid ${F_BORDER}` }}>
                  <td style={{ padding: '13px 16px 13px 22px', minWidth: 140 }}>
                    <span className="block" style={{ color: T1, fontWeight: 600 }}>{r.title || '—'}</span>
                    {date(r.startAt) && <span className="block" style={{ color: T3, fontSize: 12 }}>{date(r.startAt)}</span>}
                  </td>
                  <td style={{ ...NUM, color: T1, textAlign: 'right', padding: '13px 16px' }}>{eur(r.collected)}</td>
                  <td className="hidden sm:table-cell" style={{ ...NUM, fontWeight: 500, color: T2, textAlign: 'right', padding: '13px 16px' }}>{minus(eur, r.stripe)}</td>
                  <td className="hidden sm:table-cell" style={{ ...NUM, fontWeight: 500, color: T2, textAlign: 'right', padding: '13px 16px' }}>{minus(eur, r.refunded)}</td>
                  <td style={{ ...NUM, color: T1, textAlign: 'right', padding: '13px 22px 13px 16px' }}>{eur(r.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ color: T3, fontSize: 11.5, padding: '10px 22px 16px', borderTop: `1px solid ${F_BORDER}` }}>{t('pay.shareNote')}</p>
        </div>
      )}
    </OrgCard>
  );
}

/** Les chiffres n'ont pas pu être lus : on le dit, avec « Réessayer ». */
export function PayoutError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <OrgCard className="mb-4 flex flex-wrap items-center justify-between gap-3" style={{ padding: '16px 20px' }}>
      <p style={{ color: T2, fontSize: 13 }}>{t('pay.error')}</p>
      <OrgButton size="sm" onClick={onRetry}>{t('pay.retry')}</OrgButton>
    </OrgCard>
  );
}

/** « … dans {orders}, … dans {accounting}. » → trois morceaux de texte autour des deux liens. */
function splitNote(s: string): [string, string, string] {
  const i = s.indexOf('{orders}');
  const j = s.indexOf('{accounting}');
  if (i < 0 || j < 0 || j < i) return [s, ' ', ''];
  return [s.slice(0, i), s.slice(i + 8, j), s.slice(j + 12)];
}
