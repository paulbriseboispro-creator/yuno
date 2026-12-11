/**
 * Gestes d'argent de la fiche Réservations (D-I2, 10/12), chacun derrière la double validation avec résumé :
 *   - « Rembourser une partie » : chemin existant owner-refund (plafond, reste, seul l'encaisseur rembourse — bouton
 *     montré seulement si useCanRefund ET l'action `rights` l'accordent, via useTableCancelRight). Motif obligatoire,
 *     comme RefundReasonDialog. Tout rembourser reste « Annuler et rembourser ».
 *   - « Modifier le minimum » / « Lever le minimum » / « Rétablir le minimum » : vip_set_reservation_minimum
 *     (qui voit l'argent de la soirée, tracé dans le fil). Le serveur et la page QR suivent par la balance.
 */
import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTableCancelRight } from '@/hooks/useTableCancelRight';
import type { OwnerVipReservation } from '@/hooks/useOwnerVipData';
import { VipConfirm } from '../shared/VipConfirm';
import { newRequestId, vipGestures, VipRpcError } from '../lib/rpc';
import type { VipReservation } from '../lib/types';
import { canSetMinimum, minimumState, parseAmount, partialRefundError, suggestedPartialRefund } from './moneyRules';
import { ResaError } from './actions';
import { Btn } from './ui';
import { AMBER, BORDER, ink, useMoney } from './tokens';

type Which = 'refund' | 'minimum' | 'lift' | 'reset' | null;

interface Props {
  r: VipReservation;
  detail: OwnerVipReservation | undefined;
  /** L'appelant voit l'argent de la soirée (vip_tonight.money_visible). */
  moneyVisible: boolean;
  name: string;
  people: string;
  label: string | null;
  onDone: (message: string) => void;
}

export function MoneyGestures({ r, detail, moneyVisible, name, people, label, onDone }: Props) {
  const { t } = useLanguage();
  const money = useMoney();
  const [which, setWhich] = useState<Which>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  const [amountRaw, setAmountRaw] = useState('');
  const [reason, setReason] = useState('');

  const remaining = detail?.refundRemaining ?? 0;
  const refundable = !!detail?.hasOnlinePayment && remaining > 1;
  // Même porte que l'ancienne fiche : droit de rôle + encaisseur (owner-refund `rights`).
  const refundRight = useTableCancelRight(detail ?? null, refundable && r.status === 'paid');
  const showRefund = refundable && refundRight && r.status === 'paid';

  const minState = minimumState(r.minimum_override);
  const showMinimum = moneyVisible && canSetMinimum(r.status, r.vip_status) && r.commitment !== null && r.commitment !== undefined;
  const normalMin = r.commitment_default ?? r.commitment ?? 0;

  if (!showRefund && !showMinimum) return null;

  const open = (w: Exclude<Which, null>) => {
    setRequestId(newRequestId());
    setReason('');
    if (w === 'refund') setAmountRaw(String(suggestedPartialRefund(remaining)));
    if (w === 'minimum') setAmountRaw(String(r.commitment ?? 0));
    setWhich(w);
  };

  const amount = parseAmount(amountRaw);
  const summary = [{ label: t('vip.reservations.confirm.client'), value: `${name} · ${people}` }];
  if (label) summary.push({ label: t('vip.reservations.confirm.table'), value: label });

  const refundErr = which === 'refund' ? partialRefundError(amount, remaining) : null;
  const minErr = which === 'minimum' && (amount === null || amount <= 0) ? 'amount' : null;

  const inputStyle = { background: 'transparent', border: `1px solid ${BORDER}`, color: ink(0.95) };

  return (
    <>
      <div className="flex flex-wrap gap-2 pt-1">
        {showRefund && <Btn size="sm" tone="ghost" onClick={() => open('refund')}>{t('vip.reservations.money.refundPart')}</Btn>}
        {showMinimum && <Btn size="sm" tone="ghost" onClick={() => open('minimum')}>{t('vip.reservations.money.changeMin')}</Btn>}
        {showMinimum && minState !== 'lifted' && <Btn size="sm" tone="ghost" onClick={() => open('lift')}>{t('vip.reservations.money.liftMin')}</Btn>}
        {showMinimum && minState !== 'normal' && <Btn size="sm" tone="ghost" onClick={() => open('reset')}>{t('vip.reservations.money.resetMin').replace('{amount}', money(normalMin))}</Btn>}
      </div>
      {showMinimum && minState !== 'normal' && (
        <p className="text-[12.5px]" style={{ color: AMBER }}>
          {minState === 'lifted'
            ? t('vip.reservations.money.minLifted')
            : t('vip.reservations.money.minChanged').replace('{amount}', money(r.commitment)).replace('{normal}', money(normalMin))}
        </p>
      )}

      {which === 'refund' && (
        <VipConfirm open onOpenChange={(o) => !o && setWhich(null)} tone="danger"
          title={t('vip.reservations.refund.title').replace('{name}', name)}
          summary={[...summary,
            { label: t('vip.reservations.refund.refundable'), value: money(remaining) },
            ...(detail?.refundedAmount ? [{ label: t('vip.reservations.refund.already'), value: money(detail.refundedAmount) }] : []),
            { label: t('vip.reservations.refund.amount'), value: amount ? money(amount) : '—', tone: 'strong' as const }]}
          changes={[
            t('vip.reservations.refund.changeCard'),
            t('vip.reservations.refund.changeKeep'),
            t('vip.reservations.refund.changeDue').replace('{amount}', amount ? money(amount) : '—'),
          ]}
          confirmLabel={t('vip.reservations.refund.cta').replace('{amount}', amount ? money(amount) : '')}
          confirmDisabled={!!refundErr || reason.trim().length === 0}
          onConfirm={async () => {
            const { data, error } = await supabase.functions.invoke('owner-refund', {
              body: { items: [{ type: 'table_reservation', id: r.id, amount }], reason: reason.trim() },
            });
            if (error) throw new ResaError('vip.reservations.refund.error', error.message);
            const res = (data as { results?: { success?: boolean; error?: string }[] } | null)?.results?.[0];
            if (!res?.success) throw new ResaError('vip.reservations.refund.error', res?.error);
            setWhich(null);
            onDone(t('vip.reservations.refund.done').replace('{amount}', money(amount)));
          }}>
          <label className="block text-[12.5px]" style={{ color: ink(0.6) }}>
            {t('vip.reservations.refund.amountLabel').replace('{max}', money(remaining))}
            <input inputMode="decimal" value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)}
              className="mt-1 h-11 w-full rounded-[12px] px-3 text-[16px]" style={inputStyle} />
          </label>
          {refundErr && amountRaw.trim() !== '' && (
            <p className="mt-1 text-[12.5px]" style={{ color: 'var(--acc-ff7a80)' }}>{t(`vip.reservations.refund.err.${refundErr}`)}</p>
          )}
          <label className="mt-3 block text-[12.5px]" style={{ color: ink(0.6) }}>
            {t('vip.reservations.refund.reason')}
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300}
              placeholder={t('vip.reservations.refund.reasonPh')}
              className="mt-1 w-full rounded-[12px] px-3 py-2 text-[14px]" style={inputStyle} />
          </label>
        </VipConfirm>
      )}

      {(which === 'minimum' || which === 'lift' || which === 'reset') && (
        <VipConfirm open onOpenChange={(o) => !o && setWhich(null)}
          title={t(`vip.reservations.min.${which}.title`).replace('{name}', name)}
          summary={[...summary,
            { label: t('vip.reservations.min.now'), value: minState === 'lifted' ? t('vip.reservations.min.none') : money(r.commitment) },
            { label: t('vip.reservations.min.after'), tone: 'strong' as const,
              value: which === 'lift' ? t('vip.reservations.min.none') : which === 'reset' ? money(normalMin) : amount ? money(amount) : '—' }]}
          changes={[t(`vip.reservations.min.${which}.change`), t('vip.reservations.min.changeServer')]}
          confirmLabel={t(`vip.reservations.min.${which}.cta`)}
          confirmDisabled={!!minErr}
          onConfirm={async () => {
            try {
              await vipGestures.setMinimum(r.id, which === 'lift' ? 0 : which === 'reset' ? null : amount, requestId);
            } catch (e) {
              if (e instanceof VipRpcError) throw e;
              throw new ResaError('vip.err.generic', (e as Error)?.message);
            }
            setWhich(null);
            onDone(t(`vip.reservations.min.${which}.done`).replace('{name}', name));
          }}>
          {which === 'minimum' && (
            <label className="block text-[12.5px]" style={{ color: ink(0.6) }}>
              {t('vip.reservations.min.amountLabel')}
              <input inputMode="decimal" value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)}
                className="mt-1 h-11 w-full rounded-[12px] px-3 text-[16px]" style={inputStyle} />
              <span className="mt-1 block" style={{ color: ink(0.45) }}>{t('vip.reservations.min.normalHint').replace('{amount}', money(normalMin))}</span>
            </label>
          )}
        </VipConfirm>
      )}
    </>
  );
}
