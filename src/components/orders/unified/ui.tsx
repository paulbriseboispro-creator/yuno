/**
 * Primitives de la page Commandes (Console, thème sombre ET clair) : encre
 * `rgb(var(--ink)/…)`, surfaces `var(--sf-…)`, accents `var(--acc-…)` passés
 * par `tint()` pour leur alpha. Jamais de blanc ou de noir en dur.
 */
import { forwardRef, type ReactNode, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { tint } from '@/lib/proTheme';
import type { OrderStatus } from '@/lib/unifiedOrders';

import { AMBER, BORDER, CARD_BG, CARD_SHADOW, F_BORDER, INNER_BG, LABEL_STYLE, NEG, POS, RED, T1, T2, T3 } from './tokens';

export { AMBER, BORDER, CARD_BG, CARD_SHADOW, F_BORDER, INNER_BG, LABEL_STYLE, NEG, POS, RED, T1, T2, T3 } from './tokens';

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={className} style={{ background: CARD_BG, border: `1px solid ${BORDER}`, borderRadius: 18, boxShadow: CARD_SHADOW, ...style }}>
      {children}
    </div>
  );
}

/** Bloc intérieur d'une carte (coins 14). */
export function Inner({ children, className = '', title }: { children: ReactNode; className?: string; title?: ReactNode }) {
  return (
    <div className={`rounded-[14px] px-4 py-3.5 ${className}`} style={{ background: INNER_BG, border: `1px solid ${F_BORDER}` }}>
      {title && <p style={{ ...LABEL_STYLE, marginBottom: 6 }}>{title}</p>}
      {children}
    </div>
  );
}

/** Des lignes séparées par un filet. */
export function Rows({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-[rgb(var(--ink)/0.055)]">{children}</div>;
}

/** Une ligne « libellé · valeur » d'un bloc intérieur (dans `Rows`). */
export function Row({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: 'muted' | 'neg' | 'pos' }) {
  const color = tone === 'neg' ? NEG : tone === 'pos' ? POS : tone === 'muted' ? T2 : T1;
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <span style={{ color: tone ? color : T2, fontSize: 13 }} className="min-w-0">{label}</span>
      <span style={{ color, fontSize: 13, fontWeight: 560 }} className="text-right tabular-nums min-w-0 break-words">{value}</span>
    </div>
  );
}

const STATUS_TONE: Record<OrderStatus, string> = {
  paid: POS,
  confirmed: POS,
  entered: POS,
  registered: T2,
  pending: T2,
  refunded: AMBER,
  cancelled: NEG,
};

export function StatusTag({ status, label, partial }: { status: OrderStatus; label: string; partial?: string }) {
  const color = STATUS_TONE[status];
  const neutral = color === T2;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[12px] font-semibold whitespace-nowrap"
        style={{ color, background: neutral ? 'rgb(var(--ink)/0.06)' : tint(color, '21') }}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'currentColor' }} />
        {label}
      </span>
      {partial && <span style={{ color: AMBER, fontSize: 11.5 }} className="whitespace-nowrap">{partial}</span>}
    </span>
  );
}

type PillButtonProps = { on?: boolean; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>;
/** Référence transmise : utilisable comme enfant `asChild` d'un déclencheur Radix. */
export const PillButton = forwardRef<HTMLButtonElement, PillButtonProps>(function PillButton({ on, children, className = '', style, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={on}
      {...rest}
      className={`rounded-[10px] px-3 py-1.5 text-[13px] font-[560] whitespace-nowrap transition-colors ${on ? 'text-snow' : ''} ${className}`}
      style={{ ...(on ? { background: RED, border: `1px solid ${RED}` } : { border: `1px solid rgb(var(--ink)/0.1)`, color: T1 }), ...style }}
    >
      {children}
    </button>
  );
});

export function SelectField({ children, className = '', ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <div className={`relative ${className}`}>
      <select
        {...rest}
        className="w-full appearance-none cursor-pointer rounded-[12px] py-2 pl-3 pr-8 text-[13px]"
        style={{ background: INNER_BG, border: `1px solid rgb(var(--ink)/0.1)`, color: T1, outline: 'none' }}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: T3 }} />
    </div>
  );
}

type BtnTone = 'default' | 'ghost' | 'red';
type BtnProps = { tone?: BtnTone; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>;
/** Référence transmise : utilisable comme enfant `asChild` d'un déclencheur Radix (menu, fenêtre). */
export const Btn = forwardRef<HTMLButtonElement, BtnProps>(function Btn({ tone = 'default', children, className = '', style, ...rest }, ref) {
  const toneStyle: React.CSSProperties =
    tone === 'red' ? { background: RED, border: `1px solid ${RED}` }
    : tone === 'ghost' ? { background: 'transparent', border: `1px solid rgb(var(--ink)/0.12)`, color: T1 }
    : { background: 'rgb(var(--ink)/0.04)', border: `1px solid rgb(var(--ink)/0.12)`, color: T1 };
  return (
    <button
      ref={ref}
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[12px] px-[15px] py-[9px] text-[13.5px] font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${tone === 'red' ? 'text-snow' : ''} ${className}`}
      style={{ ...toneStyle, ...style }}
    >
      {children}
    </button>
  );
});

export function Note({ children, tone }: { children: ReactNode; tone?: 'warn' | 'neg' }) {
  if (tone) {
    const c = tone === 'warn' ? AMBER : NEG;
    return <div className="rounded-[12px] px-3 py-2.5 text-[13px] leading-snug" style={{ background: tint(c, '1F'), color: c }}>{children}</div>;
  }
  return <p style={{ color: T2, fontSize: 12.5, lineHeight: 1.45 }}>{children}</p>;
}
