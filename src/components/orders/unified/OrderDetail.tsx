/**
 * Le détail d'une commande dans le tiroir : tout ce que montraient les trois
 * anciennes fenêtres (billet, table VIP, inscription guest list), champ par champ.
 */
import { useEffect, useState } from 'react';
import type { TicketPerson } from './useTicketPeople';
import { format } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';
import { Crown, UserCheck } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { fetchReservationCommitments } from '@/lib/vipCommitments';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import { SaleSourceCard } from '@/components/orders/SaleSource';
import { TicketEmailBouncePanel } from '@/components/owner/TicketEmailBouncePanel';
import type { UnifiedOrder } from '@/lib/unifiedOrders';
import { OrderCreditNotes } from './OrderCreditNotes';
import { AMBER, Inner, POS, Row, Rows, StatusTag, T1, T2, T3 } from './ui';
import { entryTypeLabelKey, statusLabelKey } from './labels';

export function OrderDetail({ order, people, refreshKey, onEmailFixed }: {
  order: UnifiedOrder;
  people: TicketPerson[];
  refreshKey: number;
  onEmailFixed: (email: string) => void;
}) {
  const { t, language } = useLanguage();
  const { eur } = useNumberFormat();
  const dateLocale = language === 'fr' ? fr : language === 'es' ? es : enUS;
  const fmt = (iso: string) => format(new Date(iso), 'dd/MM/yyyy HH:mm', { locale: dateLocale });

  // Minimum de la table = l'engagement calculé par la base (celui du Service VIP).
  const tableId = order.table?.id ?? null;
  const [minimum, setMinimum] = useState<{ id: string; value: number | null } | null>(null);
  useEffect(() => {
    if (!tableId) return;
    let cancelled = false;
    fetchReservationCommitments([tableId]).then((map) => {
      if (!cancelled) setMinimum({ id: tableId, value: map.get(tableId) ?? null });
    });
    return () => { cancelled = true; };
  }, [tableId]);
  const minimumValue = minimum && minimum.id === tableId ? minimum.value : null;

  const tk = order.ticket;
  const tb = order.table;
  const gl = order.guest;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <StatusTag status={order.status} label={t(statusLabelKey(order.status, order.kind))} />
          {tb && (
            <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: 'var(--acc-fcd34d)', background: 'rgb(var(--ink)/0.05)' }}>
              <Crown className="h-3 w-3" />VIP
            </span>
          )}
        </div>
        <span style={{ color: T1, fontSize: 24, fontWeight: 640, letterSpacing: '-0.02em' }} className="tabular-nums">
          {gl ? t('ord.free') : eur(order.amount ?? 0)}
        </span>
      </div>

      {/* La soirée et les dates */}
      <Inner>
        <p style={{ color: T1, fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>{order.eventTitle}</p>
        <Rows>
          <Row label={t('owner.eventDate')} value={fmt(order.eventStartAt)} />
          {gl && <Row label={t('owner.gl.th.list')} value={gl.partLabel} />}
          <Row label={t('owner.createdOn')} value={fmt(order.createdAt)} />
          {tk?.paidAt && <Row label={t('owner.paidOn')} value={fmt(tk.paidAt)} />}
          {tb?.paidAt && <Row label={t('owner.paidOn')} value={fmt(tb.paidAt)} />}
          {gl?.scannedAt && <Row label={t('owner.gl.enteredAt')} value={<span style={{ color: POS }}>{fmt(gl.scannedAt)}</span>} />}
        </Rows>
      </Inner>

      {/* Le client */}
      <Inner title={t('owner.customerInfo')}>
        <Rows>
        <Row label={t('ord.name')} value={tk?.fullName ?? tb?.fullName ?? gl?.fullName ?? '—'} />
        <Row label={t('ord.email')} value={order.email} />
        {order.phone && <Row label={t('ord.phone')} value={order.phone} />}
        {tb?.guestCount ? <Row label={t('owner.guests')} value={tb.guestCount} /> : null}
        {gl?.gender && <Row label={t('ord.gender')} value={t(gl.gender === 'female' ? 'guestList.female' : 'guestList.male')} />}
        {gl && <Row label={t('ord.entryType')} value={t(entryTypeLabelKey(gl.entryType))} />}
        {gl?.reservationCode && <Row label={t('owner.gl.code')} value={gl.reservationCode} />}
        </Rows>
      </Inner>

      {/* Les autres personnes d'un billet : nom, e-mail, téléphone, entrée. */}
      {people.length > 0 && (
        <Inner title={t('ord.people')}>
          {people.map((p, idx) => (
            <div key={p.id} className="py-2" style={idx === 0 ? undefined : { borderTop: '1px solid rgb(var(--ink)/0.055)' }}>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: T1, fontSize: 13, fontWeight: 560 }}>
                  <span style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', marginRight: 8 }}>
                    {t('owner.ticketGuest')} {idx + 1}
                  </span>
                  {p.fullName || '—'}
                </span>
                {p.entered
                  ? <span className="inline-flex items-center gap-1 text-[12px] font-semibold shrink-0" style={{ color: POS }}><UserCheck className="h-3.5 w-3.5" />{t('owner.ticketGuestEntered')}</span>
                  : <span style={{ color: T3, fontSize: 12 }} className="shrink-0">{t('ord.notEntered')}</span>}
              </div>
              {p.email && <p style={{ color: T2, fontSize: 12.5 }}>{p.email}</p>}
              {p.phone && <p style={{ color: T2, fontSize: 12.5 }}>{p.phone}</p>}
            </div>
          ))}
        </Inner>
      )}

      {/* Le paiement : articles et frais, exactement ceux des anciennes fenêtres. */}
      {tk && (
        <Inner title={t('owner.items')}>
          <Rows>
          <Row label={<>{`${tk.quantity}× ${tk.roundName}`}{tk.ticketType === 'vip' && <span style={{ color: 'var(--acc-fcd34d)', marginLeft: 6 }}>VIP</span>}</>} value={eur(tk.unitPrice * tk.quantity)} />
          {tk.serviceFee > 0 && <Row tone="muted" label={t('owner.serviceFee')} value={eur(tk.serviceFee)} />}
          {(tk.insuranceFee ?? 0) > 0 && <Row tone="muted" label={t('owner.insuranceFee')} value={eur(tk.insuranceFee!)} />}
          {order.refunded > 0 && <Row tone="neg" label={t('tblm.orders.refunded')} value={`-${eur(order.refunded)}`} />}
          </Rows>
        </Inner>
      )}
      {tb && (
        <Inner title={t('owner.items')}>
          <Rows>
          {tb.zoneName && <Row label={`${t('owner.vipTable')} · ${tb.zoneName}`} value={eur(tb.deposit || tb.totalPrice)} />}
          {tb.serviceFee > 0 && <Row tone="muted" label={t('owner.serviceFee')} value={eur(tb.serviceFee)} />}
          {(tb.managementFee ?? 0) > 0 && <Row tone="muted" label={t('owner.managementFee')} value={eur(tb.managementFee!)} />}
          {order.refunded > 0 && <Row tone="neg" label={t('tblm.orders.refunded')} value={`-${eur(order.refunded)}`} />}
          {minimumValue != null && minimumValue > 0 && <Row tone="muted" label={t('owner.minimumSpend')} value={eur(minimumValue)} />}
          </Rows>
        </Inner>
      )}

      {/* Avoirs (un par remboursement d'une vente facturée). */}
      {(tk || tb) && order.refunded > 0 && <OrderCreditNotes kind={tk ? 'ticket' : 'table'} id={order.id} refreshKey={refreshKey} />}

      <SaleSourceCard channel={order.sourceChannel} label={order.sourceLabel} email={order.email} />

      {/* E-mail du billet rebondi (adresse qui n'existe pas) : corriger et renvoyer. */}
      {tk && <TicketEmailBouncePanel key={tk.id} ticketId={tk.id} qrCode={tk.qrCode} onFixed={onEmailFixed} />}

      {order.status === 'refunded' && (
        <p style={{ color: AMBER, fontSize: 12.5 }}>{t('ord.fullyRefunded')}</p>
      )}
    </div>
  );
}
