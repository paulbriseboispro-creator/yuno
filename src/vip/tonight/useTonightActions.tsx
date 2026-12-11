/**
 * Gestes de service depuis la Console : le patron fait ce que ferait un serveur, TOUJOURS par une RPC du socle
 * (jamais un UPDATE) et, pour ce qui change quelque chose, par la double validation avec résumé (VipConfirm).
 */
import { useMemo, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import { VipConfirm, type VipConfirmRow } from '../shared/VipConfirm';
import { newRequestId, vipGestures } from '../lib/rpc';
import { useVipInvalidate } from '../lib/hooks';
import type { VipOrder, VipReservation } from '../lib/types';
import { fill, orderSummary } from './format';

export type TonightAction =
  | { kind: 'install'; res: VipReservation; tableId: string; tableLabel: string; categoryName: string | null }
  | { kind: 'arrived'; res: VipReservation; tableLabel: string }
  | { kind: 'accept' | 'refuse' | 'deliver'; res: VipReservation; order: VipOrder; tableLabel: string }
  | { kind: 'finish'; res: VipReservation; tableLabel: string; openOrders: number }
  | { kind: 'uncombine'; res: VipReservation; tableId: string; tableLabel: string };

const who = (r: VipReservation) => r.short_name || r.full_name || '—';


/** Fenêtre de confirmation du geste choisi ; `null` = rien d'ouvert. `money` = l'appelant voit l'argent. */
export function TonightActionHost({ action, money, onClose }: { action: TonightAction | null; money: boolean; onClose: () => void }) {
  const { t } = useLanguage();
  const { eur } = useNumberFormat();
  const invalidate = useVipInvalidate();
  const key = action ? `${action.kind}:${action.res.id}:${'order' in action ? action.order.id : ''}:${'tableId' in action ? action.tableId : ''}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- un identifiant par geste choisi (rejouable après une erreur)
  const requestId = useMemo(() => newRequestId(), [key]);
  const [reason, setReason] = useState('');
  const [force, setForce] = useState(false);
  const a = action;
  const k = (s: string) => t(`vip.tonight.act.${s}`);

  let title = ''; let confirmLabel = ''; let tone: 'default' | 'danger' = 'default';
  let summary: VipConfirmRow[] = []; let changes: string[] = []; let run: () => Promise<unknown> = async () => undefined;
  let extra: React.ReactNode = null; let disabled = false;

  if (a) {
    const base: VipConfirmRow[] = [{ label: k('client'), value: `${who(a.res)} · ${fill(k('persons'), { n: a.res.guest_count ?? 1 })}` }, { label: k('table'), value: a.tableLabel }];
    if (a.kind === 'install') {
      title = fill(k('install.title'), { name: who(a.res), table: a.tableLabel });
      confirmLabel = k('install.confirm');
      summary = [...base.slice(0, 1), { label: k('table'), value: a.categoryName ? `${a.tableLabel} · ${a.categoryName}` : a.tableLabel, tone: 'strong' }];
      changes = [k('install.c1'), k('install.c2')];
      run = () => vipGestures.install(a.res.id, a.tableId, requestId);
    } else if (a.kind === 'arrived') {
      title = fill(k('arrived.title'), { name: who(a.res) });
      confirmLabel = k('arrived.confirm');
      summary = base;
      changes = [k('arrived.c1')];
      run = () => vipGestures.arrived(a.res.id, requestId);
    } else if (a.kind === 'accept') {
      title = fill(k('accept.title'), { name: who(a.res), table: a.tableLabel });
      confirmLabel = k('accept.confirm');
      summary = [...base, { label: k('order'), value: orderSummary(a.order) }, ...(money && a.order.total_amount != null ? [{ label: k('amount'), value: eur(a.order.total_amount), tone: 'strong' as const }] : [])];
      changes = [k('accept.c1')];
      run = () => vipGestures.acceptOrder(a.order.id, undefined, requestId);
    } else if (a.kind === 'refuse') {
      title = fill(k('refuse.title'), { name: who(a.res), table: a.tableLabel });
      confirmLabel = k('refuse.confirm'); tone = 'danger';
      summary = [...base, { label: k('order'), value: orderSummary(a.order) }];
      changes = [k('refuse.c1')];
      extra = <label className="block text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{k('refuse.reason')}
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} className="mt-1 h-10 w-full rounded-[10px] px-3 text-[14px]"
          style={{ background: 'rgb(var(--ink)/0.05)', border: '1px solid rgb(var(--ink)/0.12)', color: 'rgb(var(--ink)/0.95)' }} /></label>;
      run = () => vipGestures.refuseOrder(a.order.id, reason.trim() || undefined, requestId);
    } else if (a.kind === 'deliver') {
      title = fill(k('deliver.title'), { name: who(a.res), table: a.tableLabel });
      confirmLabel = k('deliver.confirm');
      summary = [...base, { label: k('order'), value: orderSummary(a.order) }, ...(money && a.order.total_amount != null ? [{ label: k('amount'), value: eur(a.order.total_amount), tone: 'strong' as const }] : [])];
      changes = [money && a.order.total_amount != null ? fill(k('deliver.c1money'), { amount: eur(a.order.total_amount) }) : k('deliver.c1')];
      run = () => vipGestures.deliverOrder(a.order.id, requestId);
    } else if (a.kind === 'uncombine') {
      title = fill(k('uncombine.title'), { table: a.tableLabel, name: who(a.res) });
      confirmLabel = k('uncombine.confirm');
      summary = base;
      changes = [k('uncombine.c1')];
      run = () => vipGestures.setExtraTable(a.res.id, a.tableId, false, requestId);
    } else if (a.kind === 'finish') {
      title = fill(k('finish.title'), { table: a.tableLabel });
      confirmLabel = k('finish.confirm');
      const consumed = Number(a.res.consumed) || 0;
      // « À régler » = celui de la base (_vip_table_balance : engagement, minimum levé ou modifié, écart D3,
      // remboursements partiels), jamais recalculé ici.
      const due = a.res.balance ? Number(a.res.balance.bill_due) || 0 : null;
      summary = [...base, ...(money && due !== null ? [
        { label: k('consumed'), value: eur(consumed) },
        { label: k('due'), value: eur(due), tone: 'strong' as const }] : [])];
      changes = [k('finish.c1'), k('finish.c2')];
      if (a.openOrders > 0) {
        changes.push(fill(k(a.openOrders === 1 ? 'finish.openOne' : 'finish.open'), { n: a.openOrders }));
        extra = <label className="flex items-start gap-2 text-[13px]" style={{ color: 'var(--acc-fbbf24)' }}>
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-1" />{k('finish.force')}</label>;
        disabled = !force;
      }
      run = () => vipGestures.finish(a.res.id, a.openOrders > 0 && force, requestId);
    }
  }

  return (
    <VipConfirm open={!!a} onOpenChange={(o) => { if (!o) { setReason(''); setForce(false); onClose(); } }}
      title={title} summary={summary} changes={changes} confirmLabel={confirmLabel} tone={tone} confirmDisabled={disabled}
      onConfirm={async () => { await run(); invalidate(); }}>
      {extra}
    </VipConfirm>
  );
}
