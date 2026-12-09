import { useLanguage } from '@/contexts/LanguageContext';
import { reservationStage, type ReservationStage } from '../lib/states';
import type { VipReservation } from '../lib/types';
import { isPlacementRequest, paysOnSite } from './rules';
import { AMBER, BLUE, BORDER, CARD, GREEN, ink, RED, TableBadge, useMoney } from './ui';

export const STAGE_DOT: Record<ReservationStage, string> = {
  to_place: 'var(--acc-f2b23c)', placed: ink(0.9), arrived: BLUE, seated: GREEN, done: ink(0.35), cancelled: RED, no_show: ink(0.35),
};

export interface CardCategory { name: string; color: string }

interface Props {
  r: VipReservation;
  tableLabel: string | null;
  category: CardCategory | null;
  selected: boolean;
  attention: boolean;
  combinedLabels: string[];
  moneyVisible: boolean;
  onClick: () => void;
}

/** Une réservation dans la liste : table (ou « À placer »), nom, personnes · catégorie · heure, argent, état en mots. */
export function ReservationCard({ r, tableLabel, category, selected, attention, combinedLabels, moneyVisible, onClick }: Props) {
  const { t } = useLanguage();
  const money = useMoney();
  const stage = reservationStage(r);
  const dim = stage === 'cancelled' || stage === 'no_show' || stage === 'done';
  const onSite = paysOnSite(r);
  const source = r.attribution_label || (r.purchase_source === 'manual' || r.payment_mode === 'manual' ? t('vip.reservations.source.manual') : t('vip.reservations.source.site'));
  const label = tableLabel ? [tableLabel, ...combinedLabels].join('+') : null;
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      className="relative mb-2 block w-full rounded-[14px] px-3 py-2.5 text-left transition-colors"
      style={{
        background: CARD, opacity: dim ? 0.6 : 1,
        border: `1px solid ${selected ? RED : BORDER}`,
        borderLeft: `3px solid ${category?.color ?? ink(0.2)}`,
      }}>
      {attention && <span aria-label={t('vip.state.alert')} className="absolute right-2 top-2 h-2 w-2 rounded-full" style={{ background: RED }} />}
      <div className="flex items-start gap-2.5">
        <TableBadge label={label} toPlaceLabel={t('vip.stage.to_place')} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold" style={{ color: ink(0.96) }}>{r.short_name || r.full_name || t('vip.reservations.noName')}</div>
          <div className="text-[12px]" style={{ color: ink(0.6) }}>
            {t('vip.reservations.people').replace('{n}', String(r.guest_count ?? 1))}
            {category && <> · <span className="font-semibold" style={{ color: category.color }}>{category.name}</span></>}
            {r.arrival_deadline && <> · {r.arrival_deadline.slice(0, 5)}</>}
          </div>
        </div>
        <div className="shrink-0 text-right">
          {onSite ? (
            <div className="text-[13px] font-semibold" style={{ color: ink(0.92) }}>{t('vip.reservations.onSite')}</div>
          ) : moneyVisible && r.deposit !== null ? (
            <>
              <div className="text-[14px] font-semibold tabular-nums" style={{ color: ink(0.96) }}>{money(r.deposit)}</div>
              <div className="text-[11.5px]" style={{ color: ink(0.45) }}>{t('vip.reservations.ofTotal').replace('{total}', money(r.total_price))}</div>
            </>
          ) : null}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[12.5px]">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STAGE_DOT[stage] }} />
        <span style={{ color: ink(0.62) }}>{t(`vip.stage.${stage}`)}</span>
        {isPlacementRequest(r) && (
          <span className="rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold" style={{ color: AMBER, border: `1px solid ${AMBER}` }}>
            {t('vip.reservations.requestBadge')}
          </span>
        )}
        <span className="flex-1" />
        <span className="max-w-[45%] truncate rounded-[6px] px-1.5 py-0.5 text-[11px]" style={{ color: ink(0.6), border: `1px solid ${BORDER}` }}>{source}</span>
      </div>
    </button>
  );
}
