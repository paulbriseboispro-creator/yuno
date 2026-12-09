/**
 * Petites briques d'écran partagées par Vue d'ensemble et Réservations (DA pro, clair et sombre : uniquement des
 * variables du thème, jamais un blanc en dur pour du texte ou un noir pour un fond).
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';

export const ink = (a: number) => `rgb(var(--ink)/${a})`;
export const CARD = 'var(--sf-0a0a0c)';
export const ELEV = 'var(--sf-141416)';
export const BORDER = ink(0.085);
export const BORDER_STRONG = ink(0.16);
export const RED = '#E8192C';
export const AMBER = 'var(--acc-f2b23c)';
export const GREEN = 'var(--acc-22c55e)';
export const BLUE = 'var(--acc-5b9cff)';

export function useMoney() {
  const { language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  return (n: number | null | undefined) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2 })
      .format(Number(n) || 0);
}

export function useClock() {
  const { language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  return {
    time: (iso: string, tz?: string | null) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: tz || undefined }).format(new Date(iso)),
    day: (iso: string, tz?: string | null) => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz || undefined }).format(new Date(iso)),
    shortDay: (iso: string, tz?: string | null) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz || undefined }).format(new Date(iso)),
  };
}

export function Pill({ active, children, onClick, count }: { active?: boolean; children: ReactNode; onClick?: () => void; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12.5px] font-medium transition-colors"
      style={active
        ? { background: ink(0.95), color: 'var(--sf-0a0a0c)' }
        : { background: CARD, color: ink(0.7), border: `1px solid ${BORDER}` }}>
      {children}
      {count !== undefined && <span style={{ opacity: 0.7 }}>· {count}</span>}
    </button>
  );
}

export function Btn({ tone = 'default', size = 'md', className = '', children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'default' | 'primary' | 'danger' | 'ghost'; size?: 'sm' | 'md' }) {
  const styles: Record<string, React.CSSProperties> = {
    default: { background: ink(0.06), color: ink(0.92), border: `1px solid ${BORDER}` },
    primary: { background: RED, color: '#FFFFFF', border: `1px solid ${RED}` },
    danger: { background: 'transparent', color: 'var(--acc-ff7a80)', border: `1px solid ${BORDER}` },
    ghost: { background: 'transparent', color: ink(0.8), border: `1px solid ${BORDER}` },
  };
  return (
    <button type="button" {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-[12px] font-semibold transition-opacity disabled:opacity-45 ${size === 'sm' ? 'h-8 px-3 text-[12.5px]' : 'h-11 px-4 text-[14px]'} ${className}`}
      style={styles[tone]}>
      {children}
    </button>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 mt-4 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.07em] first:mt-0" style={{ color: ink(0.4) }}>
      <span className="flex items-center gap-1.5">{children}</span>
      {right && <span>{right}</span>}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-[132px] px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: ink(0.4) }}>{label}</div>
      <div className="mt-0.5 text-[22px] font-semibold tabular-nums" style={{ color: ink(0.96) }}>
        {value}{sub && <small className="text-[13px] font-medium" style={{ color: ink(0.4) }}>{sub}</small>}
      </div>
    </div>
  );
}

export function Bar({ ratio, color = GREEN }: { ratio: number; color?: string }) {
  return (
    <div className="mt-1.5 h-[3px] overflow-hidden rounded-full" style={{ background: ink(0.1) }}>
      <i className="block h-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`, background: color }} />
    </div>
  );
}

/** Numéro de table (« U1 ») ou « À placer » en pointillé ambre. */
export function TableBadge({ label, toPlaceLabel }: { label: string | null; toPlaceLabel: string }) {
  if (!label) {
    return (
      <span className="inline-flex h-7 min-w-[52px] shrink-0 items-center justify-center rounded-[8px] px-1.5 text-[11px] font-semibold"
        style={{ border: `1px dashed ${AMBER}`, color: AMBER }}>{toPlaceLabel}</span>
    );
  }
  return (
    <span className="inline-flex h-7 min-w-[34px] shrink-0 items-center justify-center rounded-[8px] px-1.5 text-[13px] font-bold"
      style={{ background: ink(0.1), color: ink(0.95) }}>{label}</span>
  );
}
