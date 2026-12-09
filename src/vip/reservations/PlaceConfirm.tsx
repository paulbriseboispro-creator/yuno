/**
 * Double validation d'un placement (placer, déplacer, donner la table demandée, combiner) : qui, combien, quelle table,
 * quelle catégorie ; si la catégorie change, le choix D3 « surclassement offert » / « différence à régler sur place » ;
 * table bloquée ou trop petite dites en clair. Confirmer = la règle serveur existante, jamais un UPDATE direct.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { VipConfirm, type VipConfirmRow } from '../shared/VipConfirm';
import { tableNumber } from '../lib/plan';
import { newRequestId } from '../lib/rpc';
import type { PlanTable, VipReservation } from '../lib/types';
import { placementPreview, type CategoryPrice } from './rules';
import { combineTable, placeReservation, type GestureOutcome } from './actions';
import { Pill } from './ui';
import { BORDER, ink, useMoney } from './tokens';

export type PlaceMode = 'place' | 'move' | 'request' | 'combine';

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  mode: PlaceMode;
  eventId: string;
  reservation: VipReservation;
  table: PlanTable;
  /** Table actuelle (déplacement, combinaison). */
  currentTable: PlanTable | null;
  categories: CategoryPrice[];
  blockedIds: ReadonlySet<string>;
  moneyVisible: boolean;
  /** Reste à régler au club AVANT ce geste (null si l'argent n'est pas visible). */
  onSiteDue: number | null;
  onDone: (outcome: GestureOutcome) => void;
  /** Le serveur a refusé (table prise entre-temps…) : relire la soirée. */
  onFailed?: () => void;
}

export function PlaceConfirm({ open, onOpenChange, mode, eventId, reservation: r, table, currentTable, categories, blockedIds, moneyVisible, onSiteDue, onDone, onFailed }: Props) {
  const { t } = useLanguage();
  const money = useMoney();
  const p = useMemo(() => placementPreview(r, table, categories, blockedIds), [r, table, categories, blockedIds]);
  const [choice, setChoice] = useState<'upgrade_free' | 'pay_on_site' | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [requestId, setRequestId] = useState(newRequestId);
  useEffect(() => {
    if (!open) return;
    setChoice(p.needsAdjustment && p.cheaper ? 'upgrade_free' : null);
    setAmount(p.difference > 0 ? String(p.difference) : '0');
    setNote('');
    setRequestId(newRequestId());
  }, [open, p.needsAdjustment, p.cheaper, p.difference]);

  const name = r.short_name || r.full_name || t('vip.reservations.noName');
  const num = tableNumber(table);
  const people = t('vip.reservations.people').replace('{n}', String(r.guest_count ?? 1));
  const combine = mode === 'combine';
  const needsChoice = !combine && p.needsAdjustment;
  const extra = choice === 'pay_on_site' ? Math.max(0, Number(amount.replace(',', '.')) || 0) : 0;

  const title = t(`vip.reservations.confirm.${mode}.title`).replace('{name}', name).replace('{table}', num);
  const rows: VipConfirmRow[] = [
    { label: t('vip.reservations.confirm.client'), value: `${name} · ${people}` },
    { label: t('vip.reservations.confirm.booked'), value: <CatValue cat={p.fromCategory} price={moneyVisible || r.payment_mode !== 'online' ? r.total_price : null} money={money} /> },
  ];
  if (currentTable && (mode === 'move' || combine)) rows.push({ label: t('vip.reservations.confirm.currentTable'), value: tableNumber(currentTable) });
  rows.push({
    label: t(combine ? 'vip.reservations.confirm.addedTable' : 'vip.reservations.confirm.newTable'),
    value: <>{num} · <CatValue cat={p.targetCategory} money={money} />{p.seats ? ` · ${t('vip.reservations.seats').replace('{n}', String(p.seats))}` : ''}</>,
    tone: 'strong',
  });
  if (moneyVisible && r.deposit !== null && r.payment_mode === 'online') rows.push({ label: t('vip.reservations.money.paidOnline'), value: money(r.deposit) });
  if (onSiteDue !== null) rows.push({ label: t('vip.reservations.money.dueOnSite'), value: money(onSiteDue + extra) });

  const warnings: string[] = [];
  if (p.blocked) warnings.push(t('vip.reservations.confirm.blocked'));
  if (p.tooSmall) warnings.push(t('vip.reservations.confirm.tooSmall').replace('{n}', String(p.seats)));

  const changes: string[] = [];
  if (combine) changes.push(t('vip.reservations.confirm.combineChange').replace('{table}', num));
  else if (mode === 'move' || (mode === 'request' && r.requested_table_id && r.requested_table_id !== table.id)) changes.push(t('vip.reservations.confirm.emailChange'));
  else changes.push(t('vip.reservations.confirm.placeChange').replace('{table}', num));
  if (mode === 'move' && currentTable) changes.push(t('vip.reservations.confirm.freed').replace('{table}', tableNumber(currentTable)));

  const confirm = async () => {
    try { await run(); } catch (e) { onFailed?.(); throw e; }
  };
  const run = async () => {
    if (combine) {
      await combineTable(r.id, table.id, requestId);
      onDone({});
      return;
    }
    const out = await placeReservation({
      reservationId: r.id, tableId: table.id, expectedPlacementStatus: r.placement_status,
      adjustment: needsChoice && choice ? { kind: choice, amount: extra } : null,
      note,
    });
    onDone(out);
  };

  return (
    <VipConfirm open={open} onOpenChange={onOpenChange} title={title} summary={rows} changes={changes}
      confirmLabel={t(`vip.reservations.confirm.${mode}.cta`)} confirmDisabled={needsChoice && !choice} onConfirm={confirm}>
      {warnings.map((w) => (
        <p key={w} className="rounded-[12px] px-3 py-2 text-[13px]" style={{ background: 'rgba(242,178,60,0.1)', color: 'var(--acc-f2b23c)', border: '1px solid rgba(242,178,60,0.28)' }}>{w}</p>
      ))}
      {needsChoice && (
        <div>
          <p className="mb-2 text-[13px]" style={{ color: ink(0.7) }}>
            {p.cheaper
              ? t('vip.reservations.confirm.cheaper')
              : p.difference > 0
                ? t('vip.reservations.confirm.pricier').replace('{amount}', money(p.difference))
                : t('vip.reservations.confirm.otherCategory')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Pill active={choice === 'upgrade_free'} onClick={() => setChoice('upgrade_free')}>{t('vip.reservations.confirm.upgradeFree')}</Pill>
            {!p.cheaper && <Pill active={choice === 'pay_on_site'} onClick={() => setChoice('pay_on_site')}>{t('vip.reservations.confirm.payOnSite')}</Pill>}
          </div>
          {choice === 'pay_on_site' && (
            <label className="mt-3 block text-[12px]" style={{ color: ink(0.6) }}>
              {t('vip.reservations.confirm.amount')}
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)}
                className="mt-1 h-10 w-full rounded-[10px] px-3 text-[14px] tabular-nums outline-none"
                style={{ background: ink(0.04), border: `1px solid ${BORDER}`, color: ink(0.95) }} />
            </label>
          )}
        </div>
      )}
      {!combine && (
        <label className="block text-[12px]" style={{ color: ink(0.6) }}>
          {t('vip.reservations.confirm.note')}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={t('vip.reservations.confirm.notePlaceholder')}
            className="mt-1 h-10 w-full rounded-[10px] px-3 text-[14px] outline-none"
            style={{ background: ink(0.04), border: `1px solid ${BORDER}`, color: ink(0.95) }} />
        </label>
      )}
    </VipConfirm>
  );
}

function CatValue({ cat, price, money }: { cat: CategoryPrice | null; price?: number | null; money: (n: number | null | undefined) => string }) {
  if (!cat) return <>{price != null ? money(price) : '—'}</>;
  return <><span style={{ color: cat.color }}>{cat.name}</span>{price != null ? ` · ${money(price)}` : ''}</>;
}
