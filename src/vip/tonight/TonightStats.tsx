/** Bandeau des chiffres de l'instant : tables, personnes entrées, commandes en cours, consommé (argent), catégories. */
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import type { VipTonight } from '../lib/types';
import { fill } from './format';
import { INK } from './tokens';
import { Card } from './ui';

export interface TableCounts { seated: number; expected: number; free: number; total: number }

export function TonightStats({ data, counts, consumed }: { data: VipTonight; counts: TableCounts; consumed: number }) {
  const { t } = useLanguage();
  const { eur, n } = useNumberFormat();
  const f = data.figures;
  const k = (s: string) => t(`vip.tonight.stats.${s}`);
  const ordersNow = f.orders_to_review + f.orders_to_deliver;
  const tiles: { l: string; v: string; sub?: string }[] = [
    { l: k('tables'), v: `${counts.seated}`, sub: fill(k('tablesSub'), { a: counts.expected, b: counts.free, c: counts.total }) },
    { l: k('entered'), v: `${n(f.entered)}`, sub: fill(k('enteredSub'), { n: n(f.expected) }) },
    { l: k('orders'), v: `${ordersNow}`, sub: ordersNow ? fill(k('ordersSub'), { a: f.orders_to_review, b: f.orders_to_deliver }) : k('ordersNone') },
    ...(data.money_visible ? [{ l: k('consumed'), v: eur(consumed), sub: k('consumedSub') }] : []),
  ];
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-stretch">
        {tiles.map((x, i) => (
          <div key={x.l} className="min-w-[150px] flex-1 px-4 py-3.5" style={{ borderLeft: i ? `1px solid ${INK(0.07)}` : undefined }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: INK(0.45) }}>{x.l}</div>
            <div className="mt-0.5 text-[26px] font-bold leading-tight" style={{ color: INK(0.95) }}>{x.v}</div>
            {x.sub && <div className="text-[12px]" style={{ color: INK(0.5) }}>{x.sub}</div>}
          </div>
        ))}
        {f.by_category.length > 0 && (
          <div className="flex min-w-[220px] flex-[2] flex-wrap items-center justify-end gap-2 px-4 py-3" style={{ borderLeft: `1px solid ${INK(0.07)}` }}>
            {f.by_category.map((c) => (
              <div key={c.zone_id} className="rounded-[12px] px-3 py-1.5 text-[12.5px]" style={{ background: INK(0.04), border: `1px solid ${INK(0.08)}`, color: INK(0.8) }}>
                {c.name} <b style={{ color: INK(0.95) }}>{c.taken}/{c.tables}</b>
                <div className="mt-1 h-[3px] overflow-hidden rounded-full" style={{ background: INK(0.1) }}>
                  <i className="block h-full" style={{ width: `${c.tables ? Math.min(100, (c.taken / c.tables) * 100) : 0}%`, background: c.color }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
