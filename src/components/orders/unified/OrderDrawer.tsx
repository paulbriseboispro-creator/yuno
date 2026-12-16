/**
 * Le tiroir d'une commande : à droite sur ordinateur, plein écran sur
 * téléphone. Radix Dialog : focus piégé dans le tiroir, Échap ferme, le focus
 * revient sur la ligne qui l'a ouvert. Il porte le détail, puis le
 * remboursement en trois étapes et son écran de fin.
 */
import { useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/integrations/supabase/client';
import { useCanRefund } from '@/hooks/useCanRefund';
import { refundAmounts, refundBlock, refundKindOf, type UnifiedOrder } from '@/lib/unifiedOrders';
import { OrderDetail } from './OrderDetail';
import { useTicketPeople } from './useTicketPeople';
import { RefundFlow } from './RefundFlow';
import { KIND_KEY } from './labels';
import { BORDER, Btn, Note, T1, T2, T3 } from './ui';

type Rights =
  | { state: 'idle' | 'loading' }
  | { state: 'error' }
  | { state: 'ready'; allowed: boolean; collector: string | null; onBehalf: boolean; blocked: boolean };

export function OrderDrawer({ order, onClose, onRefunded, onEmailFixed }: {
  order: UnifiedOrder | null;
  onClose: () => void;
  /** Un remboursement vient de partir : relire les listes. */
  onRefunded: () => void;
  onEmailFixed: (order: UnifiedOrder, email: string) => void;
}) {
  const { t } = useLanguage();
  const canRefund = useCanRefund();
  const key = order?.key ?? null;
  const [view, setView] = useState<'detail' | 'refund'>('detail');
  const [rights, setRights] = useState<Rights>({ state: 'idle' });
  const [requested, setRequested] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // Un remboursement part : ni Échap, ni le voile, ni « Fermer » ne ferment le
  // tiroir avant la réponse (l'écran de fin serait perdu).
  const [sending, setSending] = useState(false);
  const people = useTicketPeople(order?.ticket?.id ?? null, order?.ticket?.quantity ?? 0);

  const block = order ? refundBlock(order) : 'free';
  const amounts = order ? refundAmounts(order) : null;

  // Une autre commande : on repart du détail.
  useEffect(() => { setView('detail'); setRequested(null); setSending(false); }, [key]);

  // Seul l'ENCAISSEUR rembourse : le serveur le dit pour CETTE vente (action
  // `rights` d'owner-refund, la même que la page Remboursements).
  const kind = order ? refundKindOf(order) : null;
  const id = order?.id ?? null;
  const askRights = canRefund && block === null && !!kind && !!id;
  useEffect(() => {
    if (!askRights || !kind || !id) { setRights({ state: 'idle' }); return; }
    let live = true;
    setRights({ state: 'loading' });
    supabase.functions.invoke('owner-refund', { body: { action: 'rights', items: [{ type: kind, id }] } })
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { setRights({ state: 'error' }); return; }
        const d = data as { rights?: Record<string, { allowed: boolean; collector: string | null; on_behalf?: boolean }>; blocked?: string } | null;
        const r = d?.rights?.[id];
        setRights({
          state: 'ready',
          allowed: !!r?.allowed,
          collector: r?.collector ?? null,
          onBehalf: !!r?.on_behalf,
          blocked: d?.blocked === 'support_session',
        });
      });
    return () => { live = false; };
  }, [askRights, kind, id, refreshKey]);

  const canStart = rights.state === 'ready' && rights.allowed && !!amounts && amounts.remaining > 0;

  /** Pourquoi il n'y a pas de bouton « Rembourser » (rien quand le rôle ne rembourse pas). */
  const footerNote = (): string | null => {
    if (!order) return null;
    if (block === 'free') return t('ord.why.free');
    if (order.status === 'refunded' || (block === 'nothingLeft' && order.refunded > 0)) return t('ord.why.refunded');
    // Reste nul sans remboursement : vente à 0 € (rien n'a été payé).
    if (block === 'nothingLeft') return t('ord.why.nothingToRefund');
    if (block === 'onSite') return t('ord.why.onSite');
    if (block === 'entered') return t('ord.why.entered');
    if (block === 'status') return order.status === 'cancelled' ? t('ord.why.cancelled') : t('ord.why.status');
    if (!canRefund) return null;
    if (rights.state === 'error') return t('refund.rightsError');
    if (rights.state === 'ready' && rights.blocked) return t('refund.blockedSupport');
    if (rights.state === 'ready' && !rights.allowed) {
      return rights.collector ? t('ord.why.collectedBy').split('{name}').join(rights.collector) : t('ord.why.collectedByOther');
    }
    return null;
  };

  const note = footerNote();
  const showFooter = !!requested || canStart || rights.state === 'loading' || !!note;

  const finished = () => {
    setRefreshKey((k) => k + 1);
    onRefunded();
  };

  const subtitle = order
    ? order.ticket ? `${order.ticket.quantity}× ${order.ticket.roundName}`
      : order.table ? [order.table.zoneName, order.table.guestCount ? `${order.table.guestCount} ${t('owner.guests')}` : null].filter(Boolean).join(' · ')
      : order.listLabel ?? ''
    : '';

  return (
    <DialogPrimitive.Root open={!!order} onOpenChange={(o) => { if (!o && !sending) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          style={{ background: 'rgb(0 0 0/0.55)' }}
        />
        <DialogPrimitive.Content
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col sm:w-[min(560px,100vw)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right data-[state=open]:duration-200"
          style={{ background: 'var(--sf-0a0a0c)', borderLeft: `1px solid ${BORDER}` }}
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => { if (sending) e.preventDefault(); }}
          onPointerDownOutside={(e) => { if (sending) e.preventDefault(); }}
          onInteractOutside={(e) => { if (sending) e.preventDefault(); }}
        >
          {order && (
            <>
              <div className="flex items-start gap-3 px-[22px] py-[18px]" style={{ borderBottom: `1px solid ${BORDER}` }}>
                <div className="min-w-0 flex-1">
                  <p style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase' }} className="truncate">
                    {t(KIND_KEY[order.kind])} · {order.eventTitle}
                  </p>
                  <DialogPrimitive.Title style={{ color: T1, fontSize: 18, fontWeight: 650, marginTop: 4 }} className="truncate">
                    {view === 'refund' ? t('ord.rf.title').replace('{name}', order.name.split(' ')[0] || order.name) : order.name}
                  </DialogPrimitive.Title>
                  {subtitle && <p style={{ color: T2, fontSize: 13 }} className="truncate">{subtitle}</p>}
                </div>
                <DialogPrimitive.Close asChild>
                  <Btn tone="ghost" disabled={sending}>{t('ord.close')}</Btn>
                </DialogPrimitive.Close>
              </div>

              <div className="flex-1 overflow-y-auto px-[22px] pt-[18px]">
                {view === 'detail' || !amounts ? (
                  <>
                    <OrderDetail order={order} people={people} refreshKey={refreshKey} onEmailFixed={(email) => onEmailFixed(order, email)} />
                    {showFooter ? (
                      <div className="sticky bottom-0 -mx-[22px] mt-4 flex flex-wrap items-center gap-2.5 px-[22px] py-3.5" style={{ borderTop: `1px solid ${BORDER}`, background: 'var(--sf-0a0a0c)' }}>
                        {requested && <div className="w-full"><Note tone="warn">{requested}</Note></div>}
                        {canStart && <Btn tone="red" onClick={() => setView('refund')}>{t('ord.refund')}</Btn>}
                        {rights.state === 'loading' && <Btn tone="red" disabled>{t('ord.refund')}</Btn>}
                        {note && <p style={{ color: T2, fontSize: 12.5 }} className="min-w-0 flex-1">{note}</p>}
                      </div>
                    ) : <div className="h-6" />}
                  </>
                ) : (
                  <RefundFlow
                    order={order}
                    amounts={amounts}
                    people={people}
                    onBehalfName={rights.state === 'ready' && rights.onBehalf ? rights.collector : null}
                    onCancel={() => setView('detail')}
                    onClose={onClose}
                    onFinished={finished}
                    onRequested={(msg) => { setRequested(msg); setView('detail'); }}
                    onBusyChange={setSending}
                  />
                )}
              </div>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
