/**
 * TableQrPage — `/q/:token` (publique, SANS compte, SANS connexion).
 *
 * Le client scanne le QR collé sur sa table. Table pas encore installée : la carte en consultation. Table installée : le
 * code à 3 chiffres que le serveur lui a dit, puis commander (toujours relu par un serveur, rien n'est payé en ligne),
 * « Appeler le serveur », « Demander l'addition ». « Il vous reste X € inclus » tant qu'il reste du crédit, puis plus
 * aucun montant : on ne fait jamais réaliser sa dépense au client.
 *
 * Ce n'est PAS le bar : le pilier boissons reste en pause, rien ici ne passe par `DRINKS_PILLAR_LIVE`.
 * Aucun bandeau d'installation d'app, aucun mur, aucune étape d'accueil (la route est une page publique de lien).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { BellRing, Check, Loader2, Receipt, WifiOff } from 'lucide-react';
import { useLanguage, useLocaleSection } from '@/contexts/LanguageContext';
import { Wordmark } from '@/components/brand/Wordmark';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { QrCodeEntry } from './QrCodeEntry';
import { QrMenuGrid } from './QrMenuGrid';
import { QrCartSheet } from './QrCartSheet';
import { makeQrT, type QrT } from './qrText';
import { useTableQr } from './useTableQr';
import { cartCount, clientOrderStage, creditLine, formatEuro, pruneCart, requestOpen, type Cart, type ClientOrderStage } from './rules';

const STAGE_STYLE: Record<ClientOrderStage, string> = {
  review: 'border-[#F2B23C]/40 text-[#F2B23C]',
  preparing: 'border-[#3B82F6]/40 text-[#7fb0ff]',
  served: 'border-[#22C55E]/40 text-[#4ade80]',
  refused: 'border-[#ff7684]/40 text-[#ff7684]',
  cancelled: 'border-white/15 text-white/45',
};

export default function TableQrPage() {
  const { token } = useParams<{ token: string }>();
  const ready = useLocaleSection('vip');
  const { language, t: rawT } = useLanguage();
  const t = useMemo(() => makeQrT(rawT), [rawT]);
  const qr = useTableQr(token);

  const [cart, setCart] = useState<Cart>({});
  const [note, setNote] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [confirm, setConfirm] = useState<'call' | 'bill' | null>(null);

  const menu = qr.open?.menu.items;
  // Une bouteille retirée de la carte entre deux lectures sort du panier, et le client en est prévenu.
  useEffect(() => {
    if (!menu) return;
    const next = pruneCart(cart, menu);
    if (Object.keys(next).length !== Object.keys(cart).length) { setCart(next); qr.markPruned(); }
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps

  // Session perdue (table libérée, code renouvelé) : le panier et la note n'ont plus de sens.
  useEffect(() => { if (!qr.client) { setCart({}); setNote(''); setCartOpen(false); setConfirm(null); } }, [qr.client]);

  const send = useCallback(async () => {
    const ok = await qr.sendOrder(cart, note);
    if (ok) { setCart({}); setNote(''); setCartOpen(false); }
  }, [qr, cart, note]);

  const release = useCallback(async () => {
    const r = await qr.releasePending();
    if (r === 'sent') { setCart({}); setNote(''); setCartOpen(false); }
  }, [qr]);

  const askConfirmed = async () => {
    const kind = confirm;
    setConfirm(null);
    if (kind) await qr.request(kind);
  };

  if (!ready) return <Shell><div className="flex justify-center py-24"><Loader2 className="h-5 w-5 animate-spin text-white/40" /></div></Shell>;

  const open = qr.open;
  const connected = !!qr.client && !!qr.status;
  const n = cartCount(cart);
  const tableLabel = qr.status?.tableLabel ?? open?.table?.label ?? null;

  let body: React.ReactNode;
  if (qr.phase === 'loading') {
    body = <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 py-24 text-[13px] text-white/50"><Loader2 className="h-5 w-5 animate-spin" />{t('loading')}</div>;
  } else if (qr.phase === 'error') {
    body = <Notice t={t} title={t('error.title')} body={t('error.body')} action={{ label: t('retry'), onClick: () => void qr.reload() }} />;
  } else if (qr.phase === 'unknown' || !open) {
    body = <Notice t={t} title={t('unknown.title')} body={t('unknown.body')} />;
  } else if (!open.event) {
    body = <Notice t={t} title={t('noevent.title')} body={t('noevent.body')} />;
  } else {
    body = (
      <>
        {qr.notice && (
          <div role="status" className="mb-4 rounded-2xl border border-white/[0.1] bg-white/[0.04] p-4">
            <div className="text-[15px] font-semibold text-white">{qr.notice === 'released' ? t('closed.title') : t('closed.code')}</div>
            {qr.notice === 'released' && <p className="mt-1 text-[13px] leading-relaxed text-white/60">{t('closed.body')}</p>}
          </div>
        )}

        {connected && qr.status ? (
          <Connected t={t} language={language} qr={qr} onAsk={setConfirm} />
        ) : open.tableOpen && open.canOrder ? (
          <QrCodeEntry t={t} state={qr.codeState} initialName={qr.firstName ?? ''} onSubmit={(code, name) => void qr.verify(code, name)} />
        ) : qr.notice === 'released' ? null : (
          <div className="rounded-2xl border border-white/[0.08] bg-[var(--sf-141414)] p-4">
            <h2 className="text-[17px] font-semibold text-white">{t('consult.title')}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-white/60">{open.tableOpen && !open.canOrder ? t('consult.off') : t('consult.body')}</p>
          </div>
        )}

        {qr.pruned && <p role="status" className="mt-3 text-[12px] text-[#F2B23C]">{t('cart.pruned')}</p>}

        {connected && qr.status && qr.status.orders.length > 0 && <OrdersList t={t} orders={qr.status.orders} />}

        <div className="mt-7">
          <QrMenuGrid t={t} language={language} items={open.menu.items} cart={cart} canOrder={connected && open.canOrder} locked={qr.order.pending} onCart={setCart} />
        </div>
      </>
    );
  }

  return (
    <Shell>
      <Helmet><meta name="robots" content="noindex,nofollow" /><title>{tableLabel ? `${t('table', { n: tableLabel })} · Yuno` : 'Yuno'}</title></Helmet>
      <header className="mb-5 flex items-center justify-between gap-3">
        <Wordmark height={22} alt="Yuno" />
        <div className="min-w-0 text-right">
          {open?.hostName && <div className="truncate text-[12px] font-medium text-white/80">{open.hostName}</div>}
          {open?.event?.title && <div className="truncate font-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--tx-7a7a7e)' }}>{open.event.title}</div>}
        </div>
      </header>

      {open?.ok && tableLabel && (
        <div className="mb-3 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.14] bg-white/[0.05] px-2 py-1 font-display text-[13px] font-bold tabular-nums">
            {open.table?.color && <i className="h-2 w-2 rounded-full" style={{ background: open.table.color }} aria-hidden />}
            {t('table', { n: tableLabel })}
          </span>
          {open.table?.category && <span className="font-mono text-[10px] uppercase tracking-[0.1em]" style={{ color: 'var(--tx-7a7a7e)' }}>{open.table.category}</span>}
        </div>
      )}

      {!qr.online && (
        <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-[#F2B23C]/30 bg-[#F2B23C]/[0.07] px-3.5 py-2.5 text-[12px] text-[#F2B23C]">
          <WifiOff className="h-4 w-4 flex-none" aria-hidden />{t('offline')}
        </div>
      )}

      {body}

      {connected && n > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[rgba(10,10,10,0.95)] px-4 pt-3 backdrop-blur" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
          <button type="button" onClick={() => setCartOpen(true)} className="mx-auto flex h-12 w-full max-w-md items-center justify-center rounded-full text-[14px] font-semibold text-snow transition-all active:scale-[0.98]" style={{ background: '#E8192C', boxShadow: '0 8px 24px rgba(232,25,44,0.30)' }}>
            {n === 1 ? t('cart.bar.one') : t('cart.bar.many', { n })}
          </button>
        </div>
      )}

      {open && (
        <QrCartSheet
          t={t} open={cartOpen} onOpenChange={setCartOpen} items={open.menu.items} cart={cart} onCart={setCart}
          note={note} onNote={setNote} order={qr.order} onSend={() => void send()} onRelease={() => void release()}
        />
      )}

      <Sheet open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <SheetContent side="bottom" className="rounded-t-3xl border-white/[0.08] bg-[var(--sf-0a0a0a)] text-white" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}>
          <SheetHeader className="text-left">
            <SheetTitle className="text-[17px] font-semibold text-white">{confirm ? t(`confirm.${confirm}.title`) : ''}</SheetTitle>
            <SheetDescription className="text-[13px] leading-relaxed text-white/60">{confirm ? t(`confirm.${confirm}.body`) : ''}</SheetDescription>
          </SheetHeader>
          <div className="mt-5 space-y-2.5">
            <button type="button" onClick={() => void askConfirmed()} className="h-12 w-full rounded-full text-[14px] font-semibold text-snow" style={{ background: '#E8192C' }}>{t('confirm.yes')}</button>
            <button type="button" onClick={() => setConfirm(null)} className="h-11 w-full rounded-full text-[14px] text-white/70">{t('confirm.no')}</button>
          </div>
        </SheetContent>
      </Sheet>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--sf-0a0a0a)] text-white" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 96px)' }}>
      <main className="mx-auto w-full max-w-md px-4 pt-5">{children}</main>
    </div>
  );
}

function Notice({ title, body, action }: { t: QrT; title: string; body: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div role="status" className="rounded-2xl border border-white/[0.08] bg-[var(--sf-141414)] p-5">
      <h1 className="text-[17px] font-semibold text-white">{title}</h1>
      <p className="mt-1.5 text-[13px] leading-relaxed text-white/60">{body}</p>
      {action && <button type="button" onClick={action.onClick} className="mt-4 h-11 rounded-full bg-white/[0.08] px-5 text-[13px] font-semibold text-white">{action.label}</button>}
    </div>
  );
}

function Connected({ t, language, qr, onAsk }: { t: QrT; language: string; qr: ReturnType<typeof useTableQr>; onAsk: (k: 'call' | 'bill') => void }) {
  const status = qr.status!;
  const credit = creditLine(status.includedLeft);
  const callOpen = requestOpen(status.requests, 'call');
  const billOpen = requestOpen(status.requests, 'bill');
  const flash = qr.requestFlash;
  return (
    <div>
      <h1 className="font-display text-[24px] font-bold leading-tight">{status.firstName ?? qr.firstName ? t('hello', { name: status.firstName ?? qr.firstName ?? '' }) : t('hello.anon')}</h1>

      {credit.kind === 'left' ? (
        <div className="mt-3 rounded-2xl border border-primary/35 bg-primary/[0.06] p-4">
          <div className="text-[12px] text-white/60">{t('credit.label')}</div>
          <div className="mt-0.5 text-[22px] font-bold leading-tight">{t('credit.left', { amount: formatEuro(credit.amount, language) })}</div>
          <div className="mt-1 text-[12px] text-white/45">{t('credit.hint')}</div>
        </div>
      ) : status.minimumLifted ? null : (
        <div className="mt-3 rounded-2xl border border-[#22C55E]/35 bg-[#22C55E]/[0.07] p-4">
          <div className="text-[14px] font-semibold text-[#4ade80]">{t('reached.title')}</div>
          <div className="mt-0.5 text-[12px] text-white/55">{t('reached.body')}</div>
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <ActionButton done={callOpen} busy={qr.requestBusy === 'call'} onClick={() => onAsk('call')} icon={<BellRing className="h-4 w-4" aria-hidden />} label={callOpen ? t('call.sent') : t('call')} />
        <ActionButton done={billOpen} busy={qr.requestBusy === 'bill'} onClick={() => onAsk('bill')} icon={<Receipt className="h-4 w-4" aria-hidden />} label={billOpen ? t('bill.sent') : t('bill')} />
      </div>
      {flash && <p role="status" className="mt-2.5 text-[12px] leading-relaxed text-white/60">{t(flash.key)}</p>}

      {qr.order.justSent && (
        <div role="status" className="mt-3 flex items-start gap-3 rounded-2xl border border-[#22C55E]/35 bg-[#22C55E]/[0.07] p-4">
          <Check className="mt-0.5 h-5 w-5 flex-none text-[#4ade80]" aria-hidden />
          <div>
            <div className="text-[14px] font-semibold text-white">{t('sent.title')}</div>
            <div className="mt-0.5 text-[12px] text-white/60">{t('sent.body')}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function ActionButton({ done, busy, onClick, icon, label }: { done: boolean; busy: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      disabled={done || busy}
      onClick={onClick}
      className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-[13px] font-semibold transition-all active:scale-[0.98] ${done ? 'border-[#22C55E]/40 bg-[#22C55E]/[0.08] text-[#4ade80]' : 'border-white/[0.14] bg-white/[0.05] text-white'}`}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}{label}
    </button>
  );
}

function OrdersList({ t, orders }: { t: QrT; orders: { id: string; status: string; items: { name: string; quantity: number }[] }[] }) {
  return (
    <section className="mt-6" aria-label={t('orders.title')}>
      <div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--tx-7a7a7e)' }}>{t('orders.title')}</div>
      <ul>
        {orders.map((o) => {
          const stage = clientOrderStage(o.status);
          return (
            <li key={o.id} className="flex items-start gap-3 border-t border-white/[0.07] py-2.5">
              <div className="min-w-0 flex-1">
                {o.items.map((i, k) => <div key={k} className="text-[14px] text-white/90">{i.quantity > 1 ? `${i.quantity} × ` : ''}{i.name}</div>)}
                {stage === 'refused' && <div className="mt-0.5 text-[11px] text-white/45">{t('stage.refused.hint')}</div>}
              </div>
              <span className={`flex-none rounded-md border px-2 py-0.5 text-[11px] font-medium ${STAGE_STYLE[stage]}`}>{t(`stage.${stage}`)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
