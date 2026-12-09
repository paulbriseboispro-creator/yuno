/** Primitives visuelles de Ce soir (cartes, étiquettes, pastilles) — tokens de la surface pro, thème clair et sombre. */
import type { CSSProperties, ReactNode } from 'react';

export const INK = (a: number) => `rgb(var(--ink)/${a})`;
export const CARD: CSSProperties = { background: 'var(--sf-0a0a0c)', border: `1px solid ${INK(0.085)}` };
export const RED_TEXT = 'var(--acc-ff5c63)';
export const AMBER_TEXT = 'var(--acc-fbbf24)';

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div className={`rounded-[18px] ${className}`} style={{ ...CARD, ...style }}>{children}</div>;
}

export function SectionTitle({ children, right, tone }: { children: ReactNode; right?: ReactNode; tone?: 'alert' }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.07em]"
      style={{ color: tone === 'alert' ? RED_TEXT : INK(0.45) }}>
      <span>{children}</span>{right && <span className="normal-case tracking-normal">{right}</span>}
    </div>
  );
}

export function Chip({ children, active, onClick, title }: { children: ReactNode; active?: boolean; onClick?: () => void; title?: string }) {
  const style: CSSProperties = active
    ? { background: INK(0.95), color: 'var(--sf-0a0a0c)', border: `1px solid ${INK(0.95)}` }
    : { background: INK(0.05), color: INK(0.75), border: `1px solid ${INK(0.09)}` };
  if (!onClick) return <span className="inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-medium" style={style} title={title}>{children}</span>;
  return <button type="button" onClick={onClick} title={title} aria-pressed={!!active} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors" style={style}>{children}</button>;
}

/** Numéro de table dans un rond/carré, comme la maquette (« 25 », « U1 »). */
export function TableBadge({ label, color, empty }: { label: string; color?: string; empty?: boolean }) {
  return (
    <span className="inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-[10px] px-1.5 text-[13px] font-bold"
      style={empty ? { border: `1.5px dashed ${color ?? INK(0.4)}`, color: color ?? INK(0.6) } : { background: INK(0.07), color: INK(0.95), border: `1px solid ${color ?? INK(0.12)}` }}>
      {label}
    </span>
  );
}

export function Dot({ color, pulse }: { color: string; pulse?: boolean }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${pulse ? 'animate-pulse' : ''}`} style={{ background: color }} />;
}

export function PrimaryButton({ children, onClick, tone = 'default', disabled, className = '' }: { children: ReactNode; onClick: () => void; tone?: 'default' | 'go' | 'danger' | 'ghost'; disabled?: boolean; className?: string }) {
  const style: CSSProperties =
    tone === 'go' ? { background: '#22C55E', color: '#04130A' }
    : tone === 'danger' ? { background: 'rgba(232,25,44,0.1)', color: RED_TEXT, border: '1px solid rgba(232,25,44,0.3)' }
    : tone === 'ghost' ? { background: 'transparent', color: INK(0.7), border: `1px solid ${INK(0.12)}` }
    : { background: INK(0.95), color: 'var(--sf-0a0a0c)' };
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-[12px] px-4 py-2 text-[14px] font-semibold transition-opacity disabled:opacity-50 ${className}`} style={style}>
      {children}
    </button>
  );
}
