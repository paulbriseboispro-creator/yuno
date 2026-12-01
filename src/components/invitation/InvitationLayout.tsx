import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Wordmark } from '@/components/brand/Wordmark';

/**
 * La page qu'ouvre un partenaire invité sur une soirée (club par e-mail,
 * espace invité). DA PUBLIQUE (`docs/DESIGN_SYSTEM_PUBLIC.md`) : la personne
 * sort de sa boîte mail, elle n'est pas dans une Console. Une affiche, un titre
 * Space Grotesk géant, des métadonnées en mono, un filet rouge, un bouton
 * d'affiche. Une seule colonne, pensée téléphone d'abord.
 */
export interface InvitationRow { label: string; value: ReactNode }

export function InvitationLayout({
  badge, kicker, title, meta, posterUrl, rows, stepsLabel, steps, extra, primary, secondary, note, footnote, lang,
}: {
  /** Petit mot en haut à droite (« Invitation privée »). */
  badge: string;
  /** Au-dessus du titre, avec le filet rouge (« Amoris vous invite »). */
  kicker: string;
  title: string;
  /** Date · lieu, en mono. */
  meta?: string | null;
  posterUrl?: string | null;
  rows: InvitationRow[];
  stepsLabel?: string;
  steps?: string[];
  /** Juste au-dessus du bouton (choix « au nom de », message d'erreur). */
  extra?: ReactNode;
  primary: { label: string; onClick: () => void; loading?: boolean; disabled?: boolean };
  secondary?: { label: string; onClick: () => void; disabled?: boolean };
  note?: ReactNode;
  footnote?: string | null;
  lang?: string;
}) {
  return (
    <div className="min-h-screen text-white" style={{ background: '#0A0A0A' }} lang={lang}>
      <div className="mx-auto w-full max-w-[560px] px-5 pb-16 pt-6">
        <header className="flex items-center justify-between">
          <Wordmark height={18} tone="white" alt="Yuno" />
          <span className="font-mono uppercase" style={{ fontSize: 10, letterSpacing: '0.16em', color: '#5A5A5E' }}>{badge}</span>
        </header>

        {/* L'affiche entière (un flyer porte son propre texte : rien ne s'écrit dessus), puis le titre.
            Sans affiche : une scène sombre au halo rouge. */}
        <section className="relative mt-7 overflow-hidden" style={{
          borderRadius: 4, border: '1px solid rgba(255,255,255,0.08)',
          background: posterUrl ? '#0E0E10' : 'radial-gradient(120% 90% at 88% 0%, rgba(232,25,44,0.42) 0%, rgba(232,25,44,0.08) 38%, transparent 62%), linear-gradient(180deg, #121214 0%, #0A0A0A 100%)',
        }}>
          {posterUrl && (
            <img src={posterUrl} alt="" className="block w-full object-cover" style={{ aspectRatio: '4 / 5' }} />
          )}
          <div className={posterUrl ? 'px-6 pb-7 pt-6' : 'px-6 pb-8 pt-24'}>
            <p className="section-label-ruled animate-hero-label">{kicker}</p>
            <h1 className="font-display uppercase animate-hero-h1" style={{
              marginTop: 14, fontSize: 'clamp(40px, 11vw, 68px)', fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 0.92, wordBreak: 'break-word',
            }}>
              {title}
            </h1>
            {meta && (
              <p className="font-mono uppercase" style={{ marginTop: 14, fontSize: 11, letterSpacing: '0.08em', color: '#9A9A9A' }}>{meta}</p>
            )}
          </div>
        </section>

        {/* Ce que ça veut dire, en deux ou trois lignes. */}
        <section className="mt-8">
          {rows.map((r) => (
            <div key={r.label} className="flex gap-5 py-4" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <span className="w-[104px] flex-none font-mono uppercase" style={{ fontSize: 10.5, letterSpacing: '0.14em', color: '#9A9A9A', paddingTop: 3 }}>{r.label}</span>
              <div className="min-w-0 flex-1" style={{ fontSize: 15, lineHeight: 1.5, color: '#E5E5E5' }}>{r.value}</div>
            </div>
          ))}
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }} />
        </section>

        {steps && steps.length > 0 && (
          <section className="mt-8">
            {stepsLabel && <p className="section-label-ruled">{stepsLabel}</p>}
            <ol className="mt-4 space-y-3">
              {steps.map((s, i) => (
                <li key={i} className="flex items-baseline gap-4">
                  <span className="font-mono font-bold" style={{ fontSize: 11, letterSpacing: '0.08em', color: '#E8192C' }}>{String(i + 1).padStart(2, '0')}</span>
                  <span style={{ fontSize: 14.5, lineHeight: 1.5, color: '#E5E5E5' }}>{s}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {extra && <div className="mt-8">{extra}</div>}

        <div className="mt-9">
          <button type="button" onClick={primary.onClick} disabled={primary.disabled || primary.loading}
            className="flex w-full items-center justify-center gap-2 font-mono font-bold uppercase transition-transform active:scale-[0.97] disabled:opacity-60"
            style={{ height: 54, background: '#E8192C', color: '#fff', borderRadius: 3, fontSize: 12, letterSpacing: '0.14em', boxShadow: '0 10px 28px rgba(232,25,44,0.32)' }}>
            {primary.loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {primary.label}
          </button>
          {secondary && (
            <button type="button" onClick={secondary.onClick} disabled={secondary.disabled}
              className="mt-2 flex h-12 w-full items-center justify-center font-mono uppercase transition-colors hover:text-white disabled:opacity-50"
              style={{ fontSize: 11, letterSpacing: '0.14em', color: '#9A9A9A' }}>
              {secondary.label}
            </button>
          )}
        </div>

        {note && <div className="mt-6" style={{ fontSize: 13, lineHeight: 1.55, color: '#9A9A9A' }}>{note}</div>}
        {footnote && (
          <p className="mt-6 font-mono uppercase" style={{ fontSize: 10, letterSpacing: '0.12em', color: '#5A5A5E' }}>{footnote}</p>
        )}
      </div>
    </div>
  );
}
