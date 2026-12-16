import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat, pctFmt } from '@/components/analytics/kitFormat';
import { OrgCard, POS, T1, T2, T3, F_BORDER, INNER_BG, BORDER } from '@/components/org-ui';
import { feeExample } from '@/lib/paymentsPage';

const LAB = { color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' } as const;
const NUM = { fontVariantNumeric: 'tabular-nums', fontWeight: 640, whiteSpace: 'nowrap' } as const;

/** Prix d'exemple de la carte (celui de la maquette validée). */
const EXAMPLE_PRICE = 20;

function Leg({ label, value, strong, accent }: { label: ReactNode; value: string; strong?: boolean; accent?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3" style={{ padding: '9px 0', borderTop: `1px solid ${F_BORDER}` }}>
      <span style={{ color: strong ? T1 : T2, fontSize: 13.5, fontWeight: strong ? 600 : 400 }}>{label}</span>
      <span style={{ ...NUM, color: accent || T1, fontSize: 14 }}>{value}</span>
    </div>
  );
}

/** Un dépliant du kit : `<details>` natif, au clavier comme à la souris. */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-[14px]" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <summary
        className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden"
        style={{ color: T1, fontSize: 13, fontWeight: 600 }}
      >
        {title}
        <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" style={{ color: T3 }} />
      </summary>
      <div className="px-4 pb-4" style={{ color: T2, fontSize: 12.5, lineHeight: 1.55 }}>{children}</div>
    </details>
  );
}

/**
 * « Comment c'est calculé » : un billet à 20 €, les frais Stripe, ce que vous
 * recevez. Taux lus dans `fees.ts` et `SERVICE_FEE_RATES` (miroir testé de
 * `_shared/commission.ts`). Les frais de service Yuno sont payés par le client.
 */
export function FeeExampleCard({ isAssociation, folds }: { isAssociation: boolean; folds: ReactNode }) {
  const { t } = useLanguage();
  const { eur, locale } = useNumberFormat();
  const ex = feeExample(EXAMPLE_PRICE, isAssociation);
  const stripeRate = `${pctFmt(ex.stripePercent * 100, locale, 1)} + ${eur(ex.stripeFixed)}`;
  const note = t('pay.calc.note')
    .replace('{fee}', eur(ex.yunoFee))
    .replace('{rate}', pctFmt(ex.yunoRate * 100, locale, 1))
    .replace('{min}', eur(ex.yunoMin));

  return (
    <OrgCard className="min-w-0" style={{ padding: '20px 22px' }}>
      <span style={LAB}>{t('pay.calc.title')}</span>
      <div className="mt-2">
        <Leg label={t('pay.calc.price')} value={eur(ex.price)} />
        <Leg
          label={<>{t('pay.calc.stripe')} <span style={{ color: T3 }}>{stripeRate}</span></>}
          value={`− ${eur(ex.stripe)}`}
        />
        <Leg label={t('pay.calc.receive')} value={eur(ex.receive)} strong accent={POS} />
      </div>
      <p style={{ color: T3, fontSize: 12, lineHeight: 1.5, marginTop: 8 }}>{note}</p>
      <div className="mt-4 space-y-2">{folds}</div>
    </OrgCard>
  );
}
