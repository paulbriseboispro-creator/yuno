/** Petites pièces de formulaire partagées par « Tables et tarifs » et « Carte des bouteilles » (thème pro, tokens `--ink`). */
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

const INK = (a: number) => `rgb(var(--ink)/${a})`;

export function VCard({ children, className = '', style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`rounded-[18px] ${className}`} style={{ background: 'var(--sf-0a0a0c)', border: `1px solid ${INK(0.085)}`, ...style }}>
      {children}
    </div>
  );
}

export function VHeading({ title, lead, right }: { title: string; lead?: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-[17px] font-semibold" style={{ color: INK(0.95) }}>{title}</h2>
        {lead && <p className="mt-0.5 max-w-2xl text-[13px]" style={{ color: INK(0.55) }}>{lead}</p>}
      </div>
      {right}
    </div>
  );
}

export const VLabel = ({ children }: { children: ReactNode }) => (
  <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: INK(0.45) }}>{children}</span>
);

export const VInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function VInput({ invalid, style, ...rest }, ref) {
    return (
      <input ref={ref} {...rest}
        className={`h-10 w-full rounded-[10px] px-3 text-[14px] outline-none ${rest.className ?? ''}`}
        style={{ background: INK(0.05), color: INK(0.95), border: `1px solid ${invalid ? 'var(--acc-ff5c63)' : INK(0.1)}`, ...style }} />
    );
  });

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'ghost' | 'danger'; small?: boolean };
export function VButton({ tone = 'ghost', small, style, children, ...rest }: BtnProps) {
  const base: React.CSSProperties = tone === 'primary'
    ? { background: 'rgb(var(--ink)/0.95)', color: 'var(--sf-0a0a0c)', border: '1px solid transparent' }
    : tone === 'danger'
      ? { background: 'rgba(232,25,44,0.1)', color: 'var(--acc-ff5c63)', border: '1px solid rgba(232,25,44,0.25)' }
      : { background: INK(0.06), color: INK(0.9), border: `1px solid ${INK(0.1)}` };
  return (
    <button type="button" {...rest}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[12px] font-semibold transition-opacity disabled:opacity-40 ${small ? 'h-9 px-3 text-[13px]' : 'h-10 px-4 text-[14px]'} ${rest.className ?? ''}`}
      style={{ ...base, ...style }}>
      {children}
    </button>
  );
}

export function VToggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40"
      style={{ background: on ? 'var(--acc-34d399)' : INK(0.18) }}>
      <span className="absolute top-0.5 h-5 w-5 rounded-full transition-all" style={{ left: on ? 22 : 2, background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.35)' }} />
    </button>
  );
}

export function VChips<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className="h-9 rounded-full px-3.5 text-[13px] font-medium"
            style={on ? { background: 'rgb(var(--ink)/0.95)', color: 'var(--sf-0a0a0c)' } : { background: INK(0.05), color: INK(0.75), border: `1px solid ${INK(0.1)}` }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function VTag({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'amber' | 'green' | 'red' }) {
  const col = { muted: INK(0.65), amber: 'var(--acc-fbbf24)', green: 'var(--acc-34d399)', red: 'var(--acc-ff5c63)' }[tone];
  return <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium" style={{ color: col, border: `1px solid ${tone === 'muted' ? INK(0.15) : col}` }}>{children}</span>;
}

export const eur = (n: number | null | undefined, locale = 'fr-FR') =>
  n == null ? '—' : new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
