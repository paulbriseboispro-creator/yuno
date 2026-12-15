/**
 * Briques de l'onglet 3D, recopiées de la feuille de style de la maquette validée (`maquette/reservation-3d.html`,
 * bloc « CONSOLE (DA pro) » : `.pc`, `.pill`, `.pbtn`, `.kv`, `.tog`, `.sw`, `.timeline`, `.banner`, `.difflist`,
 * `.modal`, `.chk`, `.prev3d`, `.steps3`), mesures au pixel près. Les couleurs passent par les variables du thème pro
 * (valeur sombre EXACTE de la maquette, valeur claire pour le thème clair). L'aperçu de la salle reste un îlot sombre.
 */
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { Manifest3d } from '../types';
import { fileUrl } from './data';

export const INK = (a: number) => `rgb(var(--ink)/${a})`;
/** #0a0a0c, #000, #141416, #1c1c20 (≈ #1c1c1e), #0e0e10 (≈ #0d0d10) de la maquette. */
export const SF = { card: 'var(--sf-0a0a0c)', black: 'var(--sf-000000)', field: 'var(--sf-141416)', chip: 'var(--sf-1c1c1e)', modal: 'var(--sf-0d0d10)' } as const;
export const LINE = INK(0.08);
export const RED = '#E8192C';
export const AMBER = '#F2B23C';

/** `.pc` : la carte. `black` = la carte « Pendant ce temps » (fond noir). */
export function Card({ children, className = '', black = false }: { children: ReactNode; className?: string; black?: boolean }) {
  return (
    <div className={`rounded-[18px] p-[22px] ${className}`} style={{ background: black ? SF.black : SF.card, border: `1px solid ${LINE}`, color: INK(1) }}>
      {children}
    </div>
  );
}

/** `.pc h3` */
export function H3({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  // La feuille globale donne aux titres la police d'affichage : la maquette les veut en Inter, comme le texte.
  return <h3 className={`text-[16px] font-[650] ${className}`} style={{ color: INK(1), fontFamily: 'inherit', letterSpacing: 'normal', ...style }}>{children}</h3>;
}

/** `.pc .sub` */
export function Sub({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <p className={`mt-1 text-[13px] leading-[1.5] ${className}`} style={{ color: INK(0.58), ...style }}>{children}</p>;
}

/** `.grid` : 1.05fr / .95fr, 18 px. Une colonne sur téléphone. */
export function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-[18px] lg:grid-cols-[1.05fr_.95fr]">{children}</div>;
}

export type PillTone = 'b' | 'g' | 'a' | 'n';
const PILL: Record<PillTone, { bg: string; fg: string }> = {
  g: { bg: 'rgba(34,197,94,.14)', fg: 'var(--acc-22c55e)' },
  a: { bg: 'rgba(242,178,60,.14)', fg: 'var(--acc-f2b23c)' },
  b: { bg: 'rgba(59,130,246,.14)', fg: 'var(--acc-8fb6ff)' },
  n: { bg: INK(0.08), fg: INK(0.62) },
};

/** `.pill` */
export function Pill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  const c = PILL[tone];
  return <span className="inline-block whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-semibold leading-[1.3]" style={{ background: c.bg, color: c.fg }}>{children}</span>;
}

type BtnTone = 'default' | 'pri' | 'amber' | 'ghost' | 'danger';
/** `.pbtn` (+ `.pri`, `.amber`, `.ghost`, `.ghost.danger`) */
export function PBtn({ tone = 'default', className = '', style, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: BtnTone }) {
  const s: Record<BtnTone, CSSProperties> = {
    default: { background: SF.field, borderColor: INK(0.1), color: INK(1) },
    pri: { background: RED, borderColor: RED, color: '#fff' },
    amber: { background: AMBER, borderColor: AMBER, color: '#1a1200' },
    ghost: { background: 'transparent', borderColor: INK(0.1), color: INK(1) },
    danger: { background: 'transparent', borderColor: INK(0.1), color: 'var(--acc-ff7a80)' },
  };
  return (
    <button type="button" className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border px-4 py-[11px] text-[13.5px] font-semibold leading-[1.2] disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
      style={{ ...s[tone], ...style }} {...rest}>
      {children}
    </button>
  );
}

/** `.kv` : libellés à gauche, valeurs en gras. */
export function KeyValues({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-[10px] text-[13.5px]">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt style={{ color: INK(0.45) }}>{r.label}</dt>
          <dd className="font-bold" style={{ color: INK(1) }}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** `.sw` : l'interrupteur vert de la maquette (44 × 26). */
export function Sw({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className="relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors disabled:opacity-60"
      style={{ background: checked ? '#22C55E' : 'var(--sf-2a2a2a)' }}>
      <span aria-hidden className="absolute top-[3px] h-5 w-5 rounded-full transition-[left]" style={{ left: checked ? 21 : 3, background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.25)' }} />
    </button>
  );
}

/** `.tog` */
export function Toggle({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className="mt-[18px] flex items-center justify-between gap-[14px] rounded-[14px] p-[14px]" style={{ background: SF.black, border: `1px solid ${LINE}` }}>
      <div className="min-w-0">
        <b className="text-[13.5px] font-semibold" style={{ color: INK(1) }}>{title}</b>
        <small className="mt-0.5 block text-[12px]" style={{ color: INK(0.5) }}>{hint}</small>
      </div>
      {children}
    </div>
  );
}

/** `.prev3d` : la vue de haut d'un paquet (cadre 4:5), étiquette en haut à gauche. Îlot sombre (photo de la salle). */
export function TopPreview({ prefix, manifest, tag, dim = false, fill = false }: { prefix: string; manifest: Manifest3d; tag: string; dim?: boolean; fill?: boolean }) {
  const top = manifest.views.top;
  if (!top) return null;
  // `fill` : remplit le cadre de son parent et montre TOUTE la salle (contain) — l'attente de l'aperçu en direct.
  const fit = fill ? 'object-contain' : 'object-cover';
  return (
    <div data-theme-island="dark" className={`relative overflow-hidden rounded-[14px]${fill ? ' h-full' : ''}`} style={{ aspectRatio: fill ? undefined : '4 / 5', background: '#000', border: fill ? undefined : '1px solid rgba(255,255,255,.08)', opacity: dim ? 0.45 : 1, filter: dim ? 'grayscale(.6)' : undefined }}>
      <img src={fileUrl(prefix, top.image)} alt="" className={`absolute inset-0 h-full w-full ${fit}`} loading="lazy" decoding="async" draggable={false} />
      {top.light && <img src={fileUrl(prefix, top.light)} alt="" className={`absolute inset-0 h-full w-full ${fit} mix-blend-screen`} loading="lazy" decoding="async" draggable={false} />}
      <span className="absolute left-[10px] top-[10px] rounded-full px-[9px] py-[5px] text-[11px] font-semibold text-white" style={{ background: 'rgba(0,0,0,.7)', border: '1px solid rgba(255,255,255,.16)' }}>{tag}</span>
    </div>
  );
}

/** `.banner` */
export function AmberBanner({ title, body }: { title: string; body: string }) {
  return (
    <div role="status" className="mb-[18px] flex items-start gap-3 rounded-[14px] px-4 py-[14px]" style={{ background: 'rgba(242,178,60,.08)', border: '1px solid rgba(242,178,60,.3)' }}>
      <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] font-bold" style={{ background: 'rgba(242,178,60,.18)', color: 'var(--acc-f2b23c)' }}>!</span>
      <div className="min-w-0">
        <b className="text-[14px]" style={{ color: INK(1) }}>{title}</b>
        <p className="mt-[3px] text-[13px] leading-[1.5]" style={{ color: INK(0.7) }}>{body}</p>
      </div>
    </div>
  );
}

// ── `.modal` ──────────────────────────────────────────────────────────────────────────────────────
/** La fenêtre de la maquette (480 px, sans croix), sur Radix pour le clavier et le focus. */
export function Modal({ open, onOpenChange, title, lead, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; lead?: string; children: ReactNode }) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50" style={{ background: 'rgba(0,0,0,.62)' }} />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[480px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[18px] p-[22px] outline-none"
          style={{ background: SF.modal, border: `1px solid ${INK(0.12)}`, color: INK(1) }}>
          <DialogPrimitive.Title className="text-[17px] font-[650]" style={{ color: INK(1), fontFamily: 'inherit', letterSpacing: 'normal' }}>{title}</DialogPrimitive.Title>
          {lead ? <DialogPrimitive.Description className="mt-2 text-[13.5px] leading-[1.55]" style={{ color: INK(0.66) }}>{lead}</DialogPrimitive.Description>
            : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** `.modal .sum` */
export function ModalSum({ rows }: { rows: { label: string; value: ReactNode; warn?: boolean }[] }) {
  return (
    <div className="mt-[14px] rounded-[12px] px-[14px] py-3 text-[13px]" style={{ background: SF.black, border: `1px solid ${LINE}` }}>
      {rows.map((r, i) => (
        <div key={i} className="flex justify-between gap-4 py-1">
          <span style={{ color: INK(0.45) }}>{r.label}</span>
          <b className="text-right" style={{ color: r.warn ? 'var(--acc-f2b23c)' : INK(1) }}>{r.value}</b>
        </div>
      ))}
    </div>
  );
}

/** `.modal label` + champ */
export function ModalField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-[5px] mt-3 block text-[12px]" style={{ color: INK(0.58) }}>{label}</span>
      {children}
    </label>
  );
}

export const fieldStyle: CSSProperties = { background: SF.field, border: `1px solid ${LINE}`, color: INK(1) };
export const fieldClass = 'w-full rounded-[10px] px-3 py-[10px] text-[13.5px] outline-none';

/** `.modal .act` */
export function ModalActions({ children }: { children: ReactNode }) {
  return <div className="mt-[18px] flex justify-end gap-2">{children}</div>;
}

/** `.chk` : la case rouge de la maquette. */
export function Chk({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="mt-[14px] flex cursor-pointer items-center gap-[9px] text-[13px]" style={{ color: INK(0.8) }}>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden className="grid h-[18px] w-[18px] place-items-center rounded-[5px] text-[12px] not-italic text-snow peer-focus-visible:ring-2 peer-focus-visible:ring-white/60"
        style={{ background: checked ? RED : 'transparent', border: checked ? `1px solid ${RED}` : `1px solid ${INK(0.3)}` }}>{checked ? '✓' : ''}</i>
      {children}
    </label>
  );
}
