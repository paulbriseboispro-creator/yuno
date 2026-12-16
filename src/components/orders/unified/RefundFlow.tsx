/**
 * Rembourser depuis la commande, en trois étapes puis l'écran de fin.
 * L'appel à `owner-refund` est EXACTEMENT celui de la page Remboursements
 * (`{ items: [{ type, id, amount }], reason }`), avec les mêmes messages d'échec.
 * Aucun remboursement d'UNE place d'un billet : `owner-refund` ne le connaît pas
 * (il n'existe qu'à la porte), donc l'étape 1 porte sur la vente entière.
 */
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Check } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import {
  REFUND_REASON_KEYS, amountValid, refundErrorCode, refundIsFull, refundKindOf, requestedAmount,
  type RefundAmounts, type RefundMode, type UnifiedOrder,
} from '@/lib/unifiedOrders';
import { OrderCreditNotes } from './OrderCreditNotes';
import type { TicketPerson } from './useTicketPeople';
import { REASON_KEY } from './labels';
import { BORDER, Btn, Inner, Note, POS, RED, Row, Rows, T1, T2, T3 } from './ui';
import { tint } from '@/lib/proTheme';

/** Résultat unitaire renvoyé par l'edge function owner-refund. */
interface RefundResult { success: boolean; type: string; id: string; error?: string; amount?: number }

export interface RefundDone { amount: number; full: boolean }

function Steps({ step }: { step: 1 | 2 | 3 }) {
  const { t } = useLanguage();
  return (
    <div>
      <div className="flex gap-1.5 mb-1.5" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className="h-1 flex-1 rounded" style={{ background: i <= step ? RED : 'rgb(var(--ink)/0.1)' }} />
        ))}
      </div>
      <p style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase' }}>
        {t('ord.rf.step').replace('{n}', String(step))}
      </p>
    </div>
  );
}

/** Une option à cocher ou à choisir (étapes 1 et 2). */
function Option({ on, onSelect, title, hint, amount, children, disabled, type = 'radio', name }: {
  on: boolean; onSelect?: () => void; title: string; hint?: string; amount?: string;
  children?: React.ReactNode; disabled?: boolean; type?: 'radio' | 'static'; name?: string;
}) {
  const body = (
    <>
      {type === 'radio' && (
        <input type="radio" name={name} checked={on} disabled={disabled} onChange={() => onSelect?.()} className="mt-[3px] shrink-0" style={{ accentColor: RED }} />
      )}
      <div className="min-w-0 flex-1">
        <b style={{ color: T1, fontSize: 13.5, fontWeight: 600 }} className="block">{title}</b>
        {hint && <span style={{ color: T2, fontSize: 12.5 }}>{hint}</span>}
        {children}
      </div>
      {amount && <span style={{ color: T1, fontWeight: 640 }} className="ml-auto whitespace-nowrap tabular-nums">{amount}</span>}
    </>
  );
  const style: React.CSSProperties = {
    border: `1px solid ${on ? RED : 'rgb(var(--ink)/0.1)'}`,
    background: on ? tint(RED, '14') : 'transparent',
    opacity: disabled ? 0.5 : 1,
  };
  return type === 'radio'
    ? <label className={`flex items-start gap-3 rounded-[14px] px-3.5 py-3 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`} style={style}>{body}</label>
    : <div className="flex items-start gap-3 rounded-[14px] px-3.5 py-3" style={style}>{body}</div>;
}

/** « Entré(e) » ou « Pas encore entré(e) », lu sur la place, jamais supposé. */
function EntryState({ entered }: { entered: boolean }) {
  const { t } = useLanguage();
  return entered
    ? <span style={{ color: POS, fontWeight: 560 }}>{t('owner.ticketGuestEntered')}</span>
    : <span style={{ color: T3, fontWeight: 400 }}>{t('ord.notEntered')}</span>;
}

export function RefundFlow({ order, amounts, people, onBehalfName, onCancel, onClose, onFinished, onRequested, onBusyChange }: {
  order: UnifiedOrder;
  amounts: RefundAmounts;
  /** Les autres personnes d'un billet (places 2..N). */
  people: TicketPerson[];
  /** Table encaissée par l'organisateur, remboursée par le club depuis son compte. */
  onBehalfName: string | null;
  onCancel: () => void;
  onClose: () => void;
  onFinished: (done: RefundDone) => void;
  /** Stripe a refusé depuis le compte de l'organisateur : la demande lui est partie. */
  onRequested: (message: string) => void;
  /** L'envoi est en cours : le tiroir ne se ferme pas tant qu'il dure. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useLanguage();
  const { eur } = useNumberFormat();
  const [step, setStep] = useState<1 | 2 | 3 | 'done'>(1);
  const [mode, setMode] = useState<RefundMode>('full');
  const [custom, setCustom] = useState('');
  const [reason, setReason] = useState('');
  const [chip, setChip] = useState<string | null>(null);
  const [autoReason, setAutoReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<RefundDone | null>(null);
  const [creditCount, setCreditCount] = useState(0);

  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  /** Le message d'échec du serveur, traduit (le code brut reste derrière s'il est inconnu). */
  const errorText = (raw: string | undefined): string => {
    const e = refundErrorCode(raw);
    switch (e.code) {
      case 'collectedBy': return t('ord.why.collectedBy').split('{name}').join(e.name ?? '');
      case 'unauthorized': return t('ord.err.unauthorized');
      case 'notFound': return t('ord.err.notFound');
      case 'nothingLeft': return t('ord.err.nothingLeft');
      case 'invalidAmount': return t('ord.err.invalidAmount');
      case 'noStripe': return t('refund.noStripeId');
      case 'concurrent': return t('ord.err.concurrent');
      case 'support': return t('refund.blockedSupport');
      case 'stripe': return t('ord.err.stripe').replace('{detail}', e.detail ?? '');
      default: return e.detail ? t('ord.err.generic').replace('{detail}', e.detail) : t('ord.err.genericShort');
    }
  };

  const amount = requestedAmount(mode, amounts, custom);
  const valid = amountValid(amount, amounts);
  const first = order.name.split(' ')[0] || order.name;
  const tk = order.ticket;
  const tb = order.table;
  const saleLine = tk ? `${tk.quantity}× ${tk.roundName}` : tb ? (tb.zoneName ? `${t('owner.vipTable')} · ${tb.zoneName}` : t('owner.vipTable')) : '';

  const reasons = useMemo(() => REFUND_REASON_KEYS.map((k) => t(REASON_KEY[k])), [t]);

  const pickChip = (label: string) => {
    setChip(label);
    // Le motif proposé ne remplace jamais un texte écrit à la main.
    if (!reason.trim() || autoReason) { setReason(`${label}.`); setAutoReason(true); }
  };

  const submit = async () => {
    const kind = refundKindOf(order);
    if (!kind || !valid || !reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: fnError } = await supabase.functions.invoke('owner-refund', {
        body: { items: [{ type: kind, id: order.id, amount }], reason: reason.trim() },
      });
      if (fnError) throw fnError;
      const results: RefundResult[] = (data as { results?: RefundResult[] } | null)?.results || [];
      const r = results[0];
      if (r?.success) {
        const refunded = typeof r.amount === 'number' ? r.amount : amount;
        toast.success(`1 ${t('refund.refundedSuccess')}`);
        const d = { amount: refunded, full: refundIsFull(amounts, refunded) };
        setDone(d);
        setStep('done');
        onFinished(d);
        return;
      }
      if (r?.error?.startsWith('refund_requested:')) {
        const msg = t('refund.requestSent').replace('{name}', r.error.slice('refund_requested:'.length));
        toast.info(msg);
        onRequested(msg);
        return;
      }
      const msg = errorText(r?.error);
      toast.error(msg);
      setError(msg);
    } catch (err) {
      const msg = errorText((err as Error).message);
      toast.error(msg);
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  // ── Écran de fin ──────────────────────────────────────────────────────────
  if (step === 'done' && done) {
    const outcomeKey = tk
      ? (done.full ? 'ord.done.ticketFull' : 'ord.done.ticketPartial')
      : (done.full ? 'ord.done.tableFull' : 'ord.done.tablePartial');
    const Line = ({ title, note }: { title: string; note?: string }) => (
      <div className="flex items-start gap-2.5 py-2">
        <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: POS }} />
        <div>
          <b style={{ color: T1, fontSize: 13.5, fontWeight: 600 }} className="block">{title}</b>
          {note && <span style={{ color: T2, fontSize: 12.5 }}>{note}</span>}
        </div>
      </div>
    );
    return (
      <div className="flex flex-col gap-3.5">
        <Inner>
          <Line title={t('ord.done.card').replace('{amount}', eur(done.amount))} note={t('ord.done.cardNote')} />
          {order.email && <Line title={t('ord.done.email').replace('{email}', order.email)} note={t('ord.done.emailNote')} />}
          <Line title={t(outcomeKey)} note={t('ord.done.figures')} />
        </Inner>
        {(tk || tb) && (
          <div className={creditCount > 0 ? 'space-y-1.5' : 'hidden'}>
            <p style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase' }}>{t('ord.done.creditNote')}</p>
            <OrderCreditNotes kind={tk ? 'ticket' : 'table'} id={order.id} refreshKey={1} onCount={setCreditCount} />
          </div>
        )}
        <div className="sticky bottom-0 -mx-[22px] mt-1 flex items-center gap-2.5 px-[22px] py-3.5" style={{ borderTop: `1px solid ${BORDER}`, background: 'var(--sf-0a0a0c)' }}>
          <span className="flex-1" />
          <Btn onClick={onClose}>{t('ord.close')}</Btn>
        </div>
      </div>
    );
  }

  // ── Les trois étapes ──────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-3.5">
      <Steps step={step as 1 | 2 | 3} />

      {step === 1 && (
        <>
          <h3 style={{ color: T1, fontSize: 15, fontWeight: 600 }}>{t('ord.rf.whatTitle')}</h3>
          <Option
            type="static" on
            title={tb ? t('ord.rf.tableDeposit') : saleLine}
            hint={tk ? t('ord.rf.ticketHint') : t('ord.rf.tableHint')}
            amount={eur(amounts.remaining)}
          />
          {tk && people.length > 0 && (
            <Inner title={t('ord.rf.wholeTicket').replace('{n}', String(tk.quantity))}>
              <Rows>
                <Row label={order.name} value={<EntryState entered={tk.entryScanned} />} />
                {people.map((p, i) => (
                  <Row key={p.id} label={p.fullName || `${t('owner.ticketGuest')} ${i + 1}`} value={<EntryState entered={p.entered} />} />
                ))}
              </Rows>
            </Inner>
          )}
          {amounts.already > 0 && <Note>{t('ord.rf.already').replace('{amount}', eur(amounts.already))}</Note>}
          {onBehalfName && <Note tone="warn">{t('ord.rf.onBehalf').split('{name}').join(onBehalfName)}</Note>}
          {!(tk?.stripePaymentIntentId ?? tb?.stripePaymentIntentId) && <Note tone="warn">{t('refund.noStripeId')}</Note>}
        </>
      )}

      {step === 2 && (
        <>
          <h3 style={{ color: T1, fontSize: 15, fontWeight: 600 }}>{t('ord.rf.howMuch')}</h3>
          <Option name="rf-mode" on={mode === 'full'} onSelect={() => setMode('full')} title={t('ord.rf.full')} hint={t('ord.rf.fullHint')} amount={eur(amounts.remaining)} />
          <Option
            name="rf-mode" on={mode === 'net'} onSelect={() => setMode('net')} disabled={amounts.suggested <= 0}
            title={t('ord.rf.net')} hint={t('ord.rf.netHint')} amount={eur(amounts.suggested)}
          />
          <Option name="rf-mode" on={mode === 'custom'} onSelect={() => setMode('custom')} title={t('ord.rf.custom')} hint={t('ord.rf.customHint').replace('{amount}', eur(amounts.remaining))}>
            {mode === 'custom' && (
              <div className="mt-2 flex items-center gap-2">
                <input
                  autoFocus
                  inputMode="decimal"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  placeholder="0,00"
                  aria-label={t('ord.rf.custom')}
                  className="w-[120px] rounded-[12px] px-3 py-2 text-right text-[13px] tabular-nums"
                  style={{ background: 'rgb(var(--ink)/0.03)', border: `1px solid ${BORDER}`, color: T1, outline: 'none' }}
                />
                <span style={{ color: T2 }}>€</span>
              </div>
            )}
          </Option>
          {mode === 'custom' && amount > amounts.remaining && <Note tone="warn">{t('refund.maxRefund')}: {eur(amounts.remaining)}</Note>}
          <Note>
            {t('ord.rf.feesNote').replace('{yuno}', eur(amounts.yunoFees)).replace('{stripe}', eur(amounts.stripeFee))}
          </Note>
        </>
      )}

      {step === 3 && (
        <>
          <h3 style={{ color: T1, fontSize: 15, fontWeight: 600 }}>{t('ord.rf.why')}</h3>
          <div className="flex flex-wrap gap-1.5">
            {reasons.map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => pickChip(label)}
                aria-pressed={chip === label}
                className="rounded-full px-3 py-1.5 text-[13px]"
                style={{ border: `1px solid ${chip === label ? RED : 'rgb(var(--ink)/0.12)'}`, color: chip === label ? RED : T1 }}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="sr-only">{t('refund.reasonLabel')}</span>
            <textarea
              value={reason}
              onChange={(e) => { setReason(e.target.value); setAutoReason(false); }}
              placeholder={t('ord.rf.reasonPlaceholder')}
              rows={3}
              className="w-full resize-y rounded-[12px] px-3 py-2 text-[13.5px]"
              style={{ background: 'rgb(var(--ink)/0.03)', border: `1px solid ${BORDER}`, color: T1, outline: 'none', minHeight: 76 }}
            />
          </label>
          <Note>{t('refund.reasonNote')}</Note>
          <Inner title={t('ord.rf.recap')}>
            <Rows>
              <Row label={order.name} value={eur(amount)} />
              <Row tone="muted" label={t('ord.rf.recapSale')} value={saleLine} />
            </Rows>
            <p style={{ color: T2, fontSize: 12.5, marginTop: 6 }}>{t('ord.rf.recapCard')}</p>
          </Inner>
          {error && <Note tone="neg">{error}</Note>}
        </>
      )}

      <div className="sticky bottom-0 -mx-[22px] mt-1 flex items-center gap-2.5 px-[22px] py-3.5" style={{ borderTop: `1px solid ${BORDER}`, background: 'var(--sf-0a0a0c)' }}>
        <Btn tone="ghost" onClick={() => (step === 1 ? onCancel() : setStep((s) => (s === 3 ? 2 : 1)))} disabled={busy}>
          {t('ord.back')}
        </Btn>
        <span className="flex-1" />
        {step === 3 ? (
          <Btn tone="red" onClick={submit} disabled={busy || !valid || !reason.trim()}>
            {busy ? t('refund.processing') : t('ord.rf.submit').replace('{amount}', eur(amount)).replace('{name}', first)}
          </Btn>
        ) : (
          <Btn tone="red" onClick={() => setStep(step === 1 ? 2 : 3)} disabled={step === 2 && !valid}>
            {t('ord.continue')}
          </Btn>
        )}
      </div>
    </div>
  );
}
