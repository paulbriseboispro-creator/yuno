/**
 * Petites briques d'interface de la page Plan de salle, aux couleurs du thème pro (clair ET sombre : encre
 * `rgb(var(--ink)/a)`, surfaces `var(--sf-…)`), dessinées d'après la maquette console-vip-v2 (cartes 14 px, puces
 * rondes, boutons 12 px). Le plan lui-même reste un îlot sombre (data-theme-island="dark").
 */
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';

export const INK = (a: number) => `rgb(var(--ink)/${a})`;
export const SURFACE = 'var(--sf-0a0a0c)';
export const BORDER = INK(0.085);
export const RED = '#E8192C';

/** t() avec variables : « {n} tables » → « 4 tables ». */
export function useT() {
  const { t, language } = useLanguage();
  const tf = (key: string, vars?: Record<string, string | number>) => {
    let s = t(key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
  return { t: tf, language };
}

export function SecLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 mt-5 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.07em] first:mt-0" style={{ color: INK(0.4) }}>
      <span>{children}</span>
      {right}
    </div>
  );
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[14px] p-3 ${className}`} style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
      {children}
    </div>
  );
}

type Tone = 'default' | 'primary' | 'ghost' | 'danger' | 'dark';

export const Btn = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: 'sm' | 'md'; active?: boolean }>(
  function Btn({ tone = 'default', size = 'md', active = false, className = '', style, children, ...rest }, ref) {
    const base = size === 'sm' ? 'h-8 px-2.5 text-[12.5px] rounded-[10px]' : 'h-10 px-3.5 text-[13.5px] rounded-[12px]';
    const styles: Record<Tone, React.CSSProperties> = {
      default: { background: active ? INK(0.92) : INK(0.05), color: active ? 'var(--sf-0a0a0c)' : INK(0.9), border: `1px solid ${active ? INK(0.92) : INK(0.1)}` },
      primary: { background: RED, color: '#FFFFFF', border: `1px solid ${RED}` },
      ghost: { background: 'transparent', color: INK(0.75), border: `1px solid ${INK(0.1)}` },
      danger: { background: 'transparent', color: 'var(--acc-ff5c63)', border: `1px solid ${INK(0.1)}` },
      // Boutons posés sur l'îlot sombre du plan : toujours sombres.
      dark: { background: active ? '#FFFFFF' : 'rgba(10,10,12,0.88)', color: active ? '#000000' : '#FFFFFF', border: '1px solid rgba(255,255,255,0.12)' },
    };
    return (
      <button ref={ref} type="button" className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${base} ${className}`}
        style={{ ...styles[tone], ...style }} {...rest}>
        {children}
      </button>
    );
  },
);

export function Chip({ on, onClick, children, color, title, disabled }: { on?: boolean; onClick?: () => void; children: ReactNode; color?: string; title?: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} title={title} disabled={disabled} aria-pressed={on}
      className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors disabled:opacity-40"
      style={on
        ? { background: INK(0.95), color: 'var(--sf-0a0a0c)', border: `1px solid ${INK(0.95)}`, fontWeight: 600 }
        : { background: SURFACE, color: INK(0.7), border: `1px solid ${BORDER}` }}>
      {color && <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />}
      {children}
    </button>
  );
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: ReactNode; error?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 mt-3 block text-[12px]" style={{ color: INK(0.6) }}>{label}</span>
      {children}
      {error ? <span className="mt-1 block text-[12px]" style={{ color: 'var(--acc-ff5c63)' }}>{error}</span>
        : hint ? <span className="mt-1 block text-[11.5px]" style={{ color: INK(0.45) }}>{hint}</span> : null}
    </label>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function TextInput({ invalid, className = '', style, ...rest }, ref) {
    return (
      <input ref={ref} className={`h-10 w-full rounded-[10px] px-3 text-[14px] outline-none ${className}`}
        style={{ background: INK(0.04), color: INK(0.95), border: `1px solid ${invalid ? 'var(--acc-ff5c63)' : INK(0.1)}`, ...style }} {...rest} />
    );
  },
);

export function Stepper({ value, onChange, min = 1, max = 60, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <button type="button" aria-label={t('vip.plan.less')} onClick={() => onChange(Math.max(min, value - 1))}
        className="h-9 w-9 rounded-[10px] text-[18px]" style={{ background: INK(0.05), border: `1px solid ${INK(0.1)}`, color: INK(0.9) }}>−</button>
      <input inputMode="numeric" value={value} aria-label={label}
        onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '')); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n || min))); }}
        className="h-9 w-12 rounded-[10px] text-center text-[15px] font-semibold outline-none"
        style={{ background: INK(0.04), color: INK(0.95), border: `1px solid ${INK(0.1)}` }} />
      <button type="button" aria-label={t('vip.plan.more')} onClick={() => onChange(Math.min(max, value + 1))}
        className="h-9 w-9 rounded-[10px] text-[18px]" style={{ background: INK(0.05), border: `1px solid ${INK(0.1)}`, color: INK(0.9) }}>+</button>
    </div>
  );
}

/** Interrupteur (même dessin que la maquette : rouge allumé). */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className="relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors" style={{ background: on ? RED : INK(0.18) }}>
      <span className="absolute top-[3px] h-4 w-4 rounded-full bg-white transition-all" style={{ left: on ? 19 : 3 }} />
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[5px] px-1.5 py-0.5 font-sans text-[11px]" style={{ background: INK(0.07), color: INK(0.7), border: `1px solid ${INK(0.1)}` }}>{children}</kbd>;
}
