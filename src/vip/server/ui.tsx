/**
 * Primitives d'écran de l'app du serveur VIP (feuilles, pastilles de table, bulles, fenêtre « déjà fait »), dessinées
 * comme la maquette v5 (classes `vs-*` de server.css).
 */
import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { TableState } from '../lib/states';

/** Classe d'état d'une pastille de table (mêmes états et couleurs que le plan de la Console). */
export function stateClass(state: TableState | 'done' | 'none'): string {
  return `c-${state}`;
}

export function TableChip({ label, state, catColor, big = false, className = '' }: { label: string; state: TableState | 'done' | 'none'; catColor?: string | null; big?: boolean; className?: string }) {
  return (
    <span className={`${big ? 'vs-tbig' : 'vs-chip'} ${stateClass(state)} vs-n ${className}`}
      style={state === 'free' && catColor ? ({ ['--cat' as string]: catColor } as React.CSSProperties) : undefined}>
      {label}
    </span>
  );
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** `abv` = posée au-dessus de la barre (menu « + »), `full` = plein écran (flux pas à pas, relecture). */
  variant?: 'default' | 'abv' | 'full';
  footer?: ReactNode;
  label: string;
  grab?: boolean;
}

/** Feuille du bas (ou plein écran). Fermée par le voile, la croix ou Échap. */
export function Sheet({ open, onClose, children, variant = 'default', footer, label, grab = true }: SheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      {variant !== 'full' && <div className="vs-veil" onClick={onClose} aria-hidden />}
      <div role="dialog" aria-modal="true" aria-label={label} className={`vs-sheet ${variant === 'default' ? '' : variant}`}>
        {grab && variant !== 'full' && <div className="vs-grab" />}
        {children}
        {footer && <div className="vs-foot">{footer}</div>}
      </div>
    </>
  );
}

export function CloseButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="vs-x" onClick={onClick} aria-label={label}>
      <X className="h-[18px] w-[18px]" />
    </button>
  );
}

export interface ToastData {
  id: number;
  title: string;
  sub?: string;
  tone?: 'ok' | 'wait' | 'info' | 'bad';
  icon?: ReactNode;
  action?: { label: string; run: () => void };
  /** ms ; 0 = reste jusqu'au geste suivant. */
  ttl?: number;
}

const TONE_BG: Record<NonNullable<ToastData['tone']>, string> = {
  ok: 'var(--vs-green)', wait: 'var(--vs-amber)', info: 'var(--vs-gold)', bad: 'var(--vs-rose)',
};

export function Toast({ toast, onClose }: { toast: ToastData | null; onClose: () => void }) {
  useEffect(() => {
    if (!toast || toast.ttl === 0) return;
    const id = setTimeout(onClose, toast.ttl ?? 4200);
    return () => clearTimeout(id);
  }, [toast, onClose]);
  if (!toast) return null;
  return (
    <div className="vs-toast" role="status" aria-live="polite">
      <span className="vs-ico" style={{ width: 30, height: 30, borderRadius: 15, background: TONE_BG[toast.tone ?? 'ok'], color: '#000' }}>{toast.icon}</span>
      <div className="mid">{toast.title}{toast.sub && <span>{toast.sub}</span>}</div>
      {toast.action
        ? <button type="button" className="vs-pill w" onClick={() => { toast.action!.run(); onClose(); }}>{toast.action.label}</button>
        : <button type="button" className="vs-pill gh" onClick={onClose} aria-label="OK">OK</button>}
    </div>
  );
}

export function InfoModal({ open, title, body, okLabel, onClose, icon }: { open: boolean; title: string; body: string; okLabel: string; onClose: () => void; icon?: ReactNode }) {
  if (!open) return null;
  return (
    <>
      <div className="vs-veil" style={{ zIndex: 61 }} onClick={onClose} aria-hidden />
      <div className="vs-modal" role="alertdialog" aria-label={title}>
        <span className="vs-ico" style={{ width: 52, height: 52, borderRadius: 26, margin: '0 auto', background: 'rgba(231,193,90,.14)', color: 'var(--vs-gold)', border: '1px solid rgba(231,193,90,.4)' }}>{icon}</span>
        <h4>{title}</h4>
        <p>{body}</p>
        <button type="button" className="vs-btn w" onClick={onClose}>{okLabel}</button>
      </div>
    </>
  );
}

/** Jauge du compte d'une table (orange sous le minimum, vert dès qu'il est atteint). */
export function GaugeBar({ ratio }: { ratio: number }) {
  const reached = ratio >= 1;
  return (
    <div className="vs-gt" aria-hidden>
      <i style={{ width: `${Math.round(Math.min(1, ratio) * 100)}%`, background: reached ? 'var(--vs-green)' : 'var(--vs-amber)' }} />
      <u />
    </div>
  );
}
