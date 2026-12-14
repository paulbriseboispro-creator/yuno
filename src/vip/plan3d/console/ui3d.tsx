/**
 * Briques de l'onglet 3D, aux couleurs du thème pro (clair ET sombre) : carte 18 px, pastilles d'état, lignes
 * clé / valeur, aperçu de la vue de haut (îlot sombre : c'est une image de la salle), bandeau ambre.
 */
import type { ReactNode } from 'react';
import { BORDER, INK, SURFACE } from '../../plan/format';
import type { Manifest3d } from '../types';
import { fileUrl } from './data';

export const AMBER = '#F2B23C';

export function Card({ children, className = '', muted = false }: { children: ReactNode; className?: string; muted?: boolean }) {
  return (
    <div className={`rounded-[18px] p-5 sm:p-6 ${className}`} style={{ background: muted ? INK(0.025) : SURFACE, border: `1px solid ${BORDER}` }}>
      {children}
    </div>
  );
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <h3 className="text-[16px] font-semibold" style={{ color: INK(0.95) }}>{children}</h3>
      {right}
    </div>
  );
}

export function Sub({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`text-[13px] leading-[1.55] ${className}`} style={{ color: INK(0.58) }}>{children}</p>;
}

export type PillTone = 'blue' | 'green' | 'amber' | 'neutral';

const PILL: Record<PillTone, { bg: string; fg: string }> = {
  blue: { bg: 'rgba(59,130,246,0.16)', fg: 'var(--acc-60a5fa)' },
  green: { bg: 'rgba(34,197,94,0.15)', fg: 'var(--acc-22c55e)' },
  amber: { bg: 'rgba(242,178,60,0.16)', fg: 'var(--acc-f2b23c)' },
  neutral: { bg: INK(0.07), fg: INK(0.7) },
};

export function Pill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  const c = PILL[tone];
  return (
    <span className="inline-flex h-[22px] items-center rounded-full px-2 text-[11.5px] font-semibold" style={{ background: c.bg, color: c.fg }}>
      {children}
    </span>
  );
}

export function KeyValues({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[13.5px]">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt style={{ color: INK(0.55) }}>{r.label}</dt>
          <dd className="font-semibold" style={{ color: INK(0.95) }}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** La vue de haut d'un paquet (image + calque des lumières), avec une étiquette en haut à gauche. */
export function TopPreview({ prefix, manifest, tag, dim = false, className = '' }: { prefix: string; manifest: Manifest3d; tag: string; dim?: boolean; className?: string }) {
  const top = manifest.views.top;
  if (!top) return null;
  const ratio = top.size[0] > 0 && top.size[1] > 0 ? `${top.size[0]} / ${top.size[1]}` : '4 / 5';
  return (
    <div data-theme-island="dark" className={`relative overflow-hidden rounded-[18px] ${className}`} style={{ background: '#000', border: '1px solid rgba(255,255,255,0.08)' }}>
      <div className="relative mx-auto w-full" style={{ aspectRatio: ratio, maxHeight: 640, opacity: dim ? 0.45 : 1, filter: dim ? 'grayscale(0.6)' : undefined }}>
        <img src={fileUrl(prefix, top.image)} alt="" className="absolute inset-0 h-full w-full object-contain" loading="lazy" decoding="async" draggable={false} />
        {top.light && !dim && <img src={fileUrl(prefix, top.light)} alt="" className="absolute inset-0 h-full w-full object-contain mix-blend-screen" loading="lazy" decoding="async" draggable={false} />}
      </div>
      <span className="absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white" style={{ background: 'rgba(10,10,12,0.82)', border: '1px solid rgba(255,255,255,0.12)' }}>
        {tag}
      </span>
    </div>
  );
}

export function AmberBanner({ title, body }: { title: string; body: string }) {
  return (
    <div role="status" className="flex items-start gap-3 rounded-[14px] px-4 py-3.5" style={{ background: 'rgba(242,178,60,0.09)', border: '1px solid rgba(242,178,60,0.4)' }}>
      <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] text-[14px] font-bold" style={{ background: 'rgba(242,178,60,0.18)', color: AMBER }}>!</span>
      <div className="min-w-0">
        <div className="text-[14px] font-semibold" style={{ color: INK(0.95) }}>{title}</div>
        <p className="mt-0.5 text-[13px]" style={{ color: INK(0.62) }}>{body}</p>
      </div>
    </div>
  );
}

/** Bouton ambre de la maquette (« Demander la mise à jour »). */
export function AmberButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[12px] px-3.5 text-[13.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
      style={{ background: AMBER, color: '#111', border: `1px solid ${AMBER}` }}>
      {children}
    </button>
  );
}
