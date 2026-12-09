/**
 * Votre commande : la feuille qui relit le panier avant l'envoi. « Un serveur vient relire votre commande » ; rien à payer
 * ici ; la note pour le serveur ; AUCUN total (décision de Paul). Après une coupure, le panier est verrouillé tant que
 * l'envoi n'est pas reconnu ou relâché (on ne renvoie jamais une commande qui est peut-être déjà partie).
 */
import { useEffect, useState } from 'react';
import { Loader2, Minus, Plus, Wine } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { bumpBottleQty } from '@/lib/tableBottles';
import { cartCount, cooldownLeft, sanitizeNote, type Cart, type QrMenuItem } from './rules';
import type { OrderState } from './useTableQr';
import type { QrT } from './qrText';

interface Props {
  t: QrT;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  items: QrMenuItem[];
  cart: Cart;
  onCart: (c: Cart) => void;
  note: string;
  onNote: (n: string) => void;
  order: OrderState;
  onSend: () => void;
  onRelease: () => void;
}

export function QrCartSheet({ t, open, onOpenChange, items, cart, onCart, note, onNote, order, onSend, onRelease }: Props) {
  const lines = items.filter((i) => (cart[i.id] ?? 0) > 0);
  const [now, setNow] = useState(() => Date.now());
  const wait = cooldownLeft(order.lastSentAt, now);
  useEffect(() => {
    if (!open || wait <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, wait]);
  useEffect(() => { if (open) setNow(Date.now()); }, [open]);

  const locked = order.pending || order.sending;
  const n = cartCount(cart);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="flex max-h-[88vh] flex-col rounded-t-3xl border-white/[0.08] bg-[var(--sf-0a0a0a)] p-0 text-white">
        <SheetHeader className="border-b border-white/[0.08] px-4 pb-3 pt-5 text-left">
          <SheetTitle className="text-[17px] font-semibold text-white">{t('cart.title')}</SheetTitle>
          <SheetDescription className="text-[13px] leading-relaxed text-white/55">{t('cart.sub')}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {lines.map((it) => (
            <div key={it.id} className="flex items-center gap-3">
              <div className="flex h-12 w-12 flex-none items-center justify-center overflow-hidden rounded-lg border border-white/[0.06] bg-black/40">
                {it.image_url ? <img src={it.image_url} alt="" className="h-full w-full object-contain" loading="lazy" /> : <Wine className="h-4 w-4" style={{ color: 'rgb(var(--ink)/0.18)' }} aria-hidden />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-medium text-white/90">{it.name}</div>
                {it.brand && <div className="truncate text-[11px] text-white/40">{it.brand}</div>}
              </div>
              <span className="flex items-center gap-2">
                <button type="button" disabled={locked} onClick={() => onCart(bumpBottleQty(cart, it.id, -1))} aria-label={t('menu.minus', { name: it.name })} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] disabled:opacity-40"><Minus className="h-4 w-4" /></button>
                <span className="w-5 text-center text-[14px] font-bold tabular-nums">{cart[it.id]}</span>
                <button type="button" disabled={locked} onClick={() => onCart(bumpBottleQty(cart, it.id, 1))} aria-label={t('menu.add', { name: it.name })} className="flex h-8 w-8 items-center justify-center rounded-full bg-primary disabled:opacity-40"><Plus className="h-4 w-4 text-snow" /></button>
              </span>
            </div>
          ))}

          <label className="block pt-1 text-[12px] font-medium text-white/70" htmlFor="vipqr-note">{t('cart.note')}</label>
          <textarea
            id="vipqr-note"
            value={note}
            disabled={locked}
            onChange={(e) => onNote(e.target.value.slice(0, 200))}
            onBlur={() => onNote(sanitizeNote(note))}
            placeholder={t('cart.note.ph')}
            rows={2}
            maxLength={200}
            className="w-full resize-none rounded-xl border border-white/[0.12] bg-[var(--sf-1f1f22)] px-3.5 py-2.5 text-[14px] text-white placeholder:text-white/30 focus:border-primary/60 focus:outline-none disabled:opacity-50"
          />
        </div>

        <div className="space-y-2.5 border-t border-white/[0.08] px-4 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)' }}>
          {order.error && (
            <div role="alert" className="rounded-xl border border-[#ff7684]/30 bg-[#ff7684]/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#ff9aa5]">{t(order.error)}</div>
          )}
          {wait > 0 && !order.pending && <p className="text-center text-[12px] text-white/55">{t('cart.cooldown', { s: wait })}</p>}
          <button
            type="button"
            onClick={onSend}
            disabled={order.sending || n === 0 || (wait > 0 && !order.pending)}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold text-snow transition-all active:scale-[0.98] disabled:opacity-40"
            style={{ background: '#E8192C', boxShadow: '0 8px 24px rgba(232,25,44,0.30)' }}
          >
            {order.sending ? <><Loader2 className="h-4 w-4 animate-spin" />{t('cart.sending')}</> : order.pending ? t('cart.retry') : t('cart.send')}
          </button>
          {order.pending && !order.sending && (
            <button type="button" onClick={onRelease} className="h-10 w-full text-[13px] text-white/55 underline-offset-2 hover:underline">{t('cart.edit')}</button>
          )}
          <p className="text-center text-[11px] text-white/40">{t('cart.free')}</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
