import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OrgButton, RED, T1, T2, T3, BORDER, INNER_BG, CARD_BG, CARD_SHADOW } from '@/components/org-ui';

/**
 * Coquille commune des pages Réglages de la V1 Console (maquette
 * `maquettes/reglages.html`) : club = `OwnerHeader` collant + sous-titre ;
 * organisateur = titre dans la page (le layout a déjà sa barre). Pleine largeur.
 */
export function SettingsShell({
  shell, title, subtitle, actions, tabs, children,
}: {
  shell: 'owner' | 'org';
  title: string;
  subtitle: string;
  actions?: ReactNode;
  tabs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      {shell === 'owner' && <OwnerHeader title={title} rightContent={actions} />}
      <div className="w-full px-4 pb-16 pt-4 sm:px-6 lg:px-8">
        {shell === 'org' ? (
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 style={{ color: T1, fontSize: 18, fontWeight: 650, letterSpacing: '-0.01em', margin: 0 }}>{title}</h1>
              <p style={{ color: T2, fontSize: 13.5, marginTop: 3 }}>{subtitle}</p>
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
        ) : (
          <p className="mb-3" style={{ color: T2, fontSize: 13.5 }}>{subtitle}</p>
        )}
        {tabs}
        {children}
      </div>
    </div>
  );
}

/** Onglets soulignés (maquette) : le nom de la sous-page, un trait rouge sous l'actif. */
export function UnderlineTabs<T extends string>({
  value, onChange, items,
}: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[] }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto" style={{ borderBottom: `1px solid ${BORDER}` }}>
      {items.map((it) => {
        const on = it.value === value;
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(it.value)}
            className="whitespace-nowrap px-3.5 py-2.5 text-[13.5px] font-semibold transition-colors"
            style={{ color: on ? T1 : T2, borderBottom: `2px solid ${on ? RED : 'transparent'}`, marginBottom: -1 }}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

export function Card({ title, aside, children, className = '', pad = true }: {
  title?: string; aside?: ReactNode; children: ReactNode; className?: string; pad?: boolean;
}) {
  return (
    <div className={`overflow-hidden ${className}`} style={{ background: CARD_BG, border: `1px solid ${BORDER}`, borderRadius: 18, boxShadow: CARD_SHADOW }}>
      <div className={pad ? 'p-5 sm:p-[22px]' : ''}>
        {title && (
          <h2 className="mb-3" style={{ color: T1, fontSize: 15.5, fontWeight: 600, letterSpacing: '-0.01em' }}>
            {title}{aside && <span style={{ color: T3, fontWeight: 400, marginLeft: 6, fontSize: 13 }}>{aside}</span>}
          </h2>
        )}
        {children}
      </div>
    </div>
  );
}

export function Field({ label, hint, children, className = '' }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`mt-3 first:mt-0 ${className}`}>
      <p className="mb-1.5" style={{ color: 'rgb(var(--ink)/0.7)', fontSize: 12.5, fontWeight: 600 }}>{label}</p>
      {children}
      {hint && <p className="mt-1" style={{ color: T3, fontSize: 11.5, lineHeight: 1.45 }}>{hint}</p>}
    </div>
  );
}

export function Opt({ children }: { children: ReactNode }) {
  return <span style={{ color: T3, fontWeight: 400 }}> {children}</span>;
}

export function Chips<T extends string | number>({
  options, value, onChange, render,
}: { options: readonly T[]; value: T | ''; onChange: (v: T | '') => void; render?: (v: T) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o === value;
        return (
          <button
            key={String(o)}
            type="button"
            onClick={() => onChange(on ? '' : o)}
            aria-pressed={on}
            className="rounded-full px-3 py-1.5 text-[13px] transition-colors"
            style={{ border: `1px solid ${on ? RED : 'rgb(var(--ink)/0.12)'}`, color: on ? RED : T2, background: on ? 'rgba(232,25,44,0.06)' : 'transparent' }}
          >
            {render ? render(o) : String(o)}
          </button>
        );
      })}
    </div>
  );
}

export function SaveButton({ onClick, saving, label, disabled }: { onClick: () => void; saving: boolean; label: string; disabled?: boolean }) {
  return (
    <OrgButton variant="primary" size="sm" onClick={onClick} disabled={saving || disabled}>
      {saving && <Loader2 className="h-4 w-4 animate-spin" />}
      {label}
    </OrgButton>
  );
}

export function Note({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={className} style={{ color: T2, fontSize: 12.5, lineHeight: 1.5 }}>{children}</p>;
}

export const INNER = { background: INNER_BG, border: `1px solid rgb(var(--ink)/0.06)`, borderRadius: 14 } as const;
