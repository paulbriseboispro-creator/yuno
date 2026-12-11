/**
 * « Nouvelle réservation » : un client qui appelle. Prénom et nom, téléphone (PhoneInputWithCountry), e-mail facultatif
 * (et confirmation avec QR si coché), personnes, catégorie, table facultative, montant réglé au club. Formulaire puis
 * résumé (double validation), puis vipGestures.addReservation (RPC vip_add_reservation, « à placer » sans table) ;
 * l'e-mail de confirmation part ensuite par send-vip-confirmation, comme l'ancienne Console.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { PhoneInputWithCountry } from '@/components/PhoneInputWithCountry';
import { sendVipEmail } from '@/lib/vipTableApi';
import { newRequestId, vipGestures } from '../lib/rpc';
import { VipConfirm } from '../shared/VipConfirm';
import { tableNumber } from '../lib/plan';
import type { PlanTable } from '../lib/types';
import type { CategoryPrice } from './rules';
import { Btn, Pill } from './ui';
import { BORDER, ink, useMoney } from './tokens';

export interface NewReservationProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  eventId: string;
  eventTitle: string;
  categories: (CategoryPrice & { default_pack_id: string | null })[];
  freeTables: PlanTable[];
  /** Table choisie sur le plan avant d'ouvrir (facultative). */
  presetTable?: PlanTable | null;
  onCreated: (email: 'none' | 'sent' | 'queued' | 'failed') => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function NewReservationDialog(p: NewReservationProps) {
  const { t } = useLanguage();
  const isMobile = useIsMobile();
  const money = useMoney();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [send, setSend] = useState(false);
  const [guests, setGuests] = useState('4');
  const [zone, setZone] = useState<string>('');
  const [table, setTable] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [touched, setTouched] = useState(false);
  const [review, setReview] = useState(false);
  // Un jeton par OUVERTURE de la fenêtre : « Continuer » plusieurs fois, ou une réponse perdue puis rejouée, recrée
  // toujours la même réservation (jamais deux).
  const [requestId, setRequestId] = useState(newRequestId);
  // Réservations dont l'e-mail est déjà parti depuis cette fenêtre : un rejeu (réponse perdue) l'envoie une fois.
  const mailed = useRef(new Set<string>());

  useEffect(() => {
    if (!p.open) return;
    setRequestId(newRequestId());
    setFirst(''); setLast(''); setPhone(''); setEmail(''); setSend(false); setGuests('4'); setTouched(false); setReview(false);
    const z = p.presetTable?.zoneId ?? p.categories[0]?.zone_id ?? '';
    setZone(z);
    setTable(p.presetTable?.id ?? '');
    const price = p.categories.find((c) => c.zone_id === z)?.price;
    setAmount(price != null ? String(price) : '');
  }, [p.open, p.presetTable, p.categories]);

  const cat = p.categories.find((c) => c.zone_id === zone) ?? null;
  const tablesOfZone = useMemo(() => p.freeTables.filter((tb) => !zone || tb.zoneId === zone), [p.freeTables, zone]);
  const pickZone = (z: string) => {
    setZone(z);
    setTable('');
    const price = p.categories.find((c) => c.zone_id === z)?.price;
    setAmount(price != null ? String(price) : '');
  };
  const n = Math.round(Number(guests));
  const total = Math.max(0, Number(amount.replace(',', '.')) || 0);
  const errors = {
    first: !first.trim(), last: !last.trim(),
    phone: phone.replace(/\D/g, '').length < 6,
    email: (!!email.trim() && !EMAIL_RE.test(email.trim())) || (send && !email.trim()),
    guests: !(n >= 1 && n <= 50),
    zone: !zone,
  };
  const valid = !Object.values(errors).some(Boolean);
  const chosen = p.freeTables.find((tb) => tb.id === table) ?? null;
  const fullName = `${first.trim()} ${last.trim()}`.trim();

  const submit = async () => {
    const wantsEmail = send && !!email.trim();
    // Erreurs : VipRpcError, que VipConfirm affiche. Même jeton tant que la fenêtre est ouverte : un double clic
    // ou une réponse perdue rejoue la même création (`replayed`), jamais deux réservations.
    const res = await vipGestures.addReservation({
      eventId: p.eventId, fullName, guestCount: n, zoneId: zone, tableId: table || null,
      phone: phone.trim() || null, email: email.trim() || null, packId: cat?.default_pack_id ?? null,
      totalPrice: total, minimumSpend: total, sendConfirmation: wantsEmail,
    }, requestId);
    let mail: 'none' | 'sent' | 'queued' | 'failed' = 'none';
    // Rejeu : la première réponse a été perdue, donc l'e-mail n'est jamais parti d'ici ; il part maintenant, une fois.
    if (wantsEmail && res?.reservation_id && !mailed.current.has(res.reservation_id)) {
      mailed.current.add(res.reservation_id);
      const sent = await sendVipEmail(res.reservation_id, 'confirmed');
      mail = sent.error ? 'failed' : sent.queued ? 'queued' : 'sent';
    }
    p.onCreated(mail);
    p.onOpenChange(false);
  };

  const field = (label: string, err: boolean, node: React.ReactNode, hint?: string) => (
    <label className="block text-[12px]" style={{ color: ink(0.62) }}>
      {label}
      <div className="mt-1">{node}</div>
      {touched && err && <span className="mt-1 block text-[12px]" style={{ color: 'var(--acc-ff7a80)' }}>{hint ?? t('vip.reservations.new.required')}</span>}
    </label>
  );
  const inputCls = 'h-10 w-full rounded-[10px] px-3 text-[14px] outline-none';
  const inputStyle = { background: ink(0.04), border: `1px solid ${BORDER}`, color: ink(0.95) };

  const body = (
    <div className="mt-3 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {field(t('vip.reservations.new.first'), errors.first, <input className={inputCls} style={inputStyle} value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="off" />)}
        {field(t('vip.reservations.new.last'), errors.last, <input className={inputCls} style={inputStyle} value={last} onChange={(e) => setLast(e.target.value)} autoComplete="off" />)}
      </div>
      {field(t('vip.reservations.new.phone'), errors.phone, <PhoneInputWithCountry value={phone} onChange={setPhone} />)}
      {field(t('vip.reservations.new.email'), errors.email, <input type="email" className={inputCls} style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('vip.reservations.new.optional')} />, t('vip.reservations.new.emailInvalid'))}
      <label className="flex items-center gap-2 text-[13px]" style={{ color: ink(0.8) }}>
        <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} disabled={!email.trim()} />
        {t('vip.reservations.new.send')}
      </label>
      <div className="grid grid-cols-2 gap-2">
        {field(t('vip.reservations.new.guests'), errors.guests, <input inputMode="numeric" className={inputCls} style={inputStyle} value={guests} onChange={(e) => setGuests(e.target.value)} />)}
        {field(t('vip.reservations.new.amount'), false, <input inputMode="decimal" className={inputCls} style={inputStyle} value={amount} onChange={(e) => setAmount(e.target.value)} />)}
      </div>
      <div>
        <p className="mb-1.5 text-[12px]" style={{ color: ink(0.62) }}>{t('vip.reservations.new.category')}</p>
        <div className="flex flex-wrap gap-1.5">
          {p.categories.map((c) => (
            <Pill key={c.zone_id} active={zone === c.zone_id} onClick={() => pickZone(c.zone_id)}>
              <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />{c.name}{c.price != null ? ` · ${money(c.price)}` : ''}
            </Pill>
          ))}
        </div>
        {p.categories.length === 0 && <p className="text-[12.5px]" style={{ color: ink(0.5) }}>{t('vip.reservations.new.noCategory')}</p>}
      </div>
      <div>
        <p className="mb-1.5 text-[12px]" style={{ color: ink(0.62) }}>{t('vip.reservations.new.table')}</p>
        <div className="flex flex-wrap gap-1.5">
          <Pill active={!table} onClick={() => setTable('')}>{t('vip.reservations.new.noTable')}</Pill>
          {tablesOfZone.slice(0, 24).map((tb) => <Pill key={tb.id} active={table === tb.id} onClick={() => setTable(tb.id)}>{tableNumber(tb)}</Pill>)}
        </div>
      </div>
      <p className="text-[12px]" style={{ color: ink(0.5) }}>{t('vip.reservations.new.payHint')}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Btn onClick={() => p.onOpenChange(false)}>{t('vip.confirm.back')}</Btn>
        <Btn tone="primary" onClick={() => { setTouched(true); if (valid) setReview(true); }}>{t('vip.reservations.new.continue')}</Btn>
      </div>
    </div>
  );

  const title = t('vip.reservations.new.title');
  return (
    <>
      {isMobile ? (
        <Drawer open={p.open && !review} onOpenChange={p.onOpenChange}>
          <DrawerContent className="max-h-[94vh]">
            <div className="mx-auto w-full max-w-md overflow-y-auto px-4 pb-6 pt-2">
              <DrawerTitle className="text-[18px] font-semibold">{title}</DrawerTitle>
              <DrawerDescription className="text-[13px]">{p.eventTitle}</DrawerDescription>
              {body}
            </div>
          </DrawerContent>
        </Drawer>
      ) : (
        <Dialog open={p.open && !review} onOpenChange={p.onOpenChange}>
          <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
            <DialogTitle className="text-[18px] font-semibold">{title}</DialogTitle>
            <DialogDescription className="text-[13px]">{p.eventTitle}</DialogDescription>
            {body}
          </DialogContent>
        </Dialog>
      )}
      <VipConfirm open={p.open && review} onOpenChange={(o) => { if (!o) setReview(false); }}
        title={t('vip.reservations.new.confirmTitle').replace('{name}', fullName)}
        summary={[
          { label: t('vip.reservations.confirm.client'), value: `${fullName} · ${t('vip.reservations.people').replace('{n}', String(n))}` },
          { label: t('vip.reservations.new.phone'), value: phone },
          ...(email.trim() ? [{ label: t('vip.reservations.new.email'), value: email.trim() }] : []),
          { label: t('vip.reservations.new.category'), value: cat ? <span style={{ color: cat.color }}>{cat.name}</span> : '—' },
          { label: t('vip.reservations.confirm.table'), value: chosen ? tableNumber(chosen) : t('vip.reservations.new.noTable') },
          { label: t('vip.reservations.money.dueOnSite'), value: money(total), tone: 'strong' },
        ]}
        changes={[
          t('vip.reservations.new.changePaid'),
          send && email.trim() ? t('vip.reservations.new.changeEmail') : t('vip.reservations.new.changeNoEmail'),
        ]}
        cancelLabel={t('vip.reservations.new.edit')}
        confirmLabel={t('vip.reservations.new.create')} onConfirm={submit} />
    </>
  );
}
