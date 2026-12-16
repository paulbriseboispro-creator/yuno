/**
 * Primitives de la page Équipe (Console club et organisateur, sombre ET clair).
 * Tiroir à droite sur ordinateur, plein écran sur téléphone (Radix Dialog :
 * focus piégé, Échap ferme). Les boutons, cartes et pastilles viennent du kit
 * de la page Commandes, pour une seule forme dans toute la Console.
 */
import type { ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Lock } from 'lucide-react';
import { tint } from '@/lib/proTheme';
import { BORDER, Btn, RED, T1, T2, T3 } from '@/components/orders/unified/ui';

export { ROLE_LABEL_KEY, ROLE_DESC_KEY, ROLE_ACCESS_KEY } from './labels';
export { BORDER, Btn, Card, F_BORDER, INNER_BG, LABEL_STYLE, Note, PillButton, SelectField, T1, T2, T3, AMBER, POS, NEG, RED } from '@/components/orders/unified/ui';

export function Tag({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'manager' | 'wait' | 'ok' }) {
  const color = tone === 'manager' ? 'var(--acc-f2b23c)' : tone === 'ok' ? 'var(--acc-34d399)' : tone === 'wait' ? T2 : T1;
  const bg = tone === 'manager' ? tint('var(--acc-f2b23c)', '24') : tone === 'ok' ? tint('var(--acc-34d399)', '21') : 'rgb(var(--ink)/0.06)';
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[12px] font-semibold" style={{ color, background: bg }}>
      {tone === 'wait' && <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'currentColor' }} />}
      {children}
    </span>
  );
}

/** Une pastille à choisir (rôle, préréglage, droit). */
export function Chip({ on, onClick, children, disabled, locked, title }: {
  on: boolean; onClick?: () => void; children: ReactNode; disabled?: boolean; locked?: ReactNode; title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-[560] whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${on ? 'text-snow' : ''}`}
      style={on ? { background: RED, border: `1px solid ${RED}` } : { border: '1px solid rgb(var(--ink)/0.1)', color: T1 }}
    >
      {children}
      {locked && (
        <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: on ? undefined : RED }}>
          <Lock className="h-2.5 w-2.5" />{locked}
        </span>
      )}
    </button>
  );
}

export function FieldTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <p className="mb-1.5 text-[13px] font-semibold" style={{ color: T1 }}>
      {children}{hint && <span className="ml-1.5 font-normal" style={{ color: T3 }}>{hint}</span>}
    </p>
  );
}

export function TextField({ value, onChange, placeholder, type = 'text', autoFocus, id }: {
  value: string; onChange: (v: string) => void; placeholder?: string; type?: string; autoFocus?: boolean; id?: string;
}) {
  return (
    <input
      id={id}
      type={type}
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded-[12px] px-3 py-2.5 text-[14px]"
      style={{ background: 'rgb(var(--ink)/0.03)', border: '1px solid rgb(var(--ink)/0.1)', color: T1, outline: 'none' }}
    />
  );
}

/** Le tiroir : en-tête (sur-titre, titre, Fermer), corps qui défile, pied collé. */
export function TeamDrawer({ open, onClose, kicker, title, subtitle, children, footer, closeLabel, busy }: {
  open: boolean; onClose: () => void; kicker: string; title: ReactNode; subtitle?: ReactNode;
  children: ReactNode; footer?: ReactNode; closeLabel: string; busy?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          style={{ background: 'rgb(0 0 0/0.55)' }}
        />
        <DialogPrimitive.Content
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col sm:w-[min(560px,100vw)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right data-[state=open]:duration-200"
          style={{ background: 'var(--sf-0a0a0c)', borderLeft: `1px solid ${BORDER}` }}
          aria-describedby={undefined}
        >
          <div className="flex items-start gap-3 px-[22px] py-[18px]" style={{ borderBottom: `1px solid ${BORDER}` }}>
            <div className="min-w-0 flex-1">
              <p style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{kicker}</p>
              <DialogPrimitive.Title className="truncate" style={{ color: T1, fontSize: 18, fontWeight: 650, marginTop: 4 }}>{title}</DialogPrimitive.Title>
              {subtitle && <p className="truncate" style={{ color: T2, fontSize: 13 }}>{subtitle}</p>}
            </div>
            <DialogPrimitive.Close asChild>
              <Btn tone="ghost" disabled={busy}>{closeLabel}</Btn>
            </DialogPrimitive.Close>
          </div>
          <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-[22px] py-[18px]">{children}</div>
          {footer && (
            <div className="flex flex-wrap items-center gap-2.5 px-[22px] py-3.5" style={{ borderTop: `1px solid ${BORDER}` }}>
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
