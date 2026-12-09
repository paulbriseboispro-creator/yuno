/** Colonne de gauche : ce qui attend (avec le temps écoulé), puis la salle par étape. */
import { useLanguage } from '@/contexts/LanguageContext';
import { reservationStage, VIP_STATE_COLORS } from '../lib/states';
import { isLiveReservation } from '../lib/states';
import type { PlanTable, VipReservation } from '../lib/types';
import { tableNumber } from '../lib/plan';
import { fill, fmtDuration } from './format';
import type { WaitItem } from './rules';
import { AMBER_TEXT, INK, RED_TEXT } from './tokens';
import { Card, Dot, SectionTitle, TableBadge } from './ui';

const nameOf = (r: VipReservation) => r.short_name || r.full_name || '—';

export function TonightTodo({ waits, reservations, tableById, colorOf, onOpenTable, onOpenReservation, selectedTableId }: {
  waits: WaitItem[];
  reservations: VipReservation[];
  tableById: Map<string, PlanTable>;
  colorOf: Map<string, string>;
  onOpenTable: (tableId: string) => void;
  onOpenReservation: (r: VipReservation) => void;
  selectedTableId: string | null;
}) {
  const { t } = useLanguage();
  const k = (s: string) => t(`vip.tonight.todo.${s}`);
  const byId = new Map(reservations.map((r) => [r.id, r]));
  const live = reservations.filter(isLiveReservation);
  const groups: { key: 'seated' | 'placed' | 'to_place'; items: VipReservation[] }[] = [
    { key: 'seated', items: live.filter((r) => reservationStage(r) === 'seated') },
    { key: 'placed', items: live.filter((r) => reservationStage(r) === 'placed') },
    { key: 'to_place', items: live.filter((r) => reservationStage(r) === 'to_place') },
  ];

  return (
    <div className="space-y-5">
      <div>
        <SectionTitle tone={waits.length ? 'alert' : undefined} right={waits.length || undefined}>{k('waiting')}</SectionTitle>
        {waits.length === 0 ? (
          <Card className="px-4 py-3.5 text-[13px]" style={{ color: INK(0.6) }}>{k('nothing')}</Card>
        ) : (
          <div className="space-y-2">
            {waits.map((w) => {
              const r = byId.get(w.reservationId);
              if (!r) return null;
              const table = w.tableId ? tableById.get(w.tableId) : undefined;
              const color = r.zone_id ? colorOf.get(r.zone_id) : undefined;
              return (
                <button key={w.key} type="button" onClick={() => (w.tableId ? onOpenTable(w.tableId) : onOpenReservation(r))}
                  className="block w-full rounded-[16px] px-3.5 py-3 text-left transition-colors"
                  style={{ background: 'var(--sf-0a0a0c)', border: `1px solid ${w.tableId && w.tableId === selectedTableId ? INK(0.4) : INK(0.085)}`, borderLeft: `3px solid ${color ?? INK(0.2)}` }}>
                  <div className="flex items-center gap-3">
                    <TableBadge label={table ? tableNumber(table) : k('toPlace')} empty={!table} color={color} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold" style={{ color: INK(0.95) }}>{nameOf(r)}</div>
                      <div className="text-[12.5px]" style={{ color: INK(0.55) }}>{fill(k('persons'), { n: r.guest_count ?? 1 })}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-[12.5px] font-semibold" style={{ color: w.late ? RED_TEXT : INK(0.7) }}>{fmtDuration(w.minutes)}</div>
                      {w.late && <div className="text-[11px]" style={{ color: RED_TEXT }}>{k('late')}</div>}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2 text-[12.5px]" style={{ color: w.kind === 'arrived' ? VIP_STATE_COLORS.arrived : w.kind === 'deliver' ? AMBER_TEXT : RED_TEXT }}>
                    <Dot color={w.kind === 'arrived' ? VIP_STATE_COLORS.arrived : w.kind === 'deliver' ? '#FBBF24' : VIP_STATE_COLORS.alert} pulse={w.kind === 'arrived'} />
                    {t(`vip.tonight.wait.${w.kind}`)}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {groups.map((g) => g.items.length > 0 && (
        <div key={g.key}>
          <SectionTitle right={g.items.length}>{k(`g.${g.key}`)}</SectionTitle>
          <div>
            {g.items.map((r) => {
              const table = r.assigned_table_id ? tableById.get(r.assigned_table_id) : undefined;
              const color = r.zone_id ? colorOf.get(r.zone_id) : undefined;
              return (
                <button key={r.id} type="button" onClick={() => (r.assigned_table_id ? onOpenTable(r.assigned_table_id) : onOpenReservation(r))}
                  className="flex w-full items-center gap-3 py-2 text-left" style={{ borderTop: `1px solid ${INK(0.07)}` }}>
                  <TableBadge label={table ? tableNumber(table) : '·'} empty={!table} color={color} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold" style={{ color: INK(0.92) }}>{nameOf(r)}</div>
                    <div className="text-[12px]" style={{ color: INK(0.5) }}>{fill(k('persons'), { n: r.guest_count ?? 1 })}{r.arrival_deadline ? ` · ${r.arrival_deadline}` : ''}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
