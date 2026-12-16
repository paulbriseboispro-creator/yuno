import { useRef, useState, type ReactNode } from 'react';
import { Loader2, Pencil, ImagePlus } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { T1, T3, BORDER } from '@/components/org-ui';
import { CLIENT_COVER_RATIO, CLIENT_COVER_GRADIENT, CLIENT_LOGO, coverObjectPosition, type CoverPoint } from './fields';

/**
 * Bannière au format de la page client (4:3), logo à cheval dessus, nom
 * modifiable dessous : la vraie page client en miniature (décision de Paul, R3). Club : la bannière se
 * cadre en glissant (point focal) ; organisateur : chaque image passe par le
 * recadreur avant l'envoi (comportement de chacun gardé).
 */
export function PublicHero({
  coverUrl, coverPosition, onCoverPosition, onPickCover, onPickLogo, logoUrl,
  name, onName, namePlaceholder, nameLabel, nameReadOnly, nameNote, subline, uploadingCover, uploadingLogo,
}: {
  coverUrl: string;
  /** Club seulement : point focal (glisser pour cadrer). */
  coverPosition?: CoverPoint;
  onCoverPosition?: (p: CoverPoint) => void;
  onPickCover: (file: File) => void;
  onPickLogo: (file: File) => void;
  logoUrl: string;
  name: string;
  onName: (v: string) => void;
  namePlaceholder: string;
  nameLabel: string;
  /** Nom affiché sans être modifiable (club : seul le propriétaire le change). */
  nameReadOnly?: boolean;
  /** Phrase sous le nom (pourquoi il n'est pas modifiable). */
  nameNote?: ReactNode;
  subline?: ReactNode;
  uploadingCover?: boolean;
  uploadingLogo?: boolean;
}) {
  const { t } = useLanguage();
  const coverInput = useRef<HTMLInputElement>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const focal = !!onCoverPosition && !!coverUrl;

  const moveTo = (clientX: number, clientY: number, el: HTMLElement) => {
    if (!onCoverPosition) return;
    const r = el.getBoundingClientRect();
    onCoverPosition({
      x: Math.round(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100))),
      y: Math.round(Math.max(0, Math.min(100, ((clientY - r.top) / r.height) * 100))),
    });
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>, cb: (f: File) => void) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) cb(f);
  };

  return (
    <div>
      {/* Bannière AU FORMAT CLIENT : 4:3 plein cadre, même `object-cover`, même
          `object-position` (point focal du club) et même dégradé que la vraie page
          (VenuePage.tsx « Hero image — full-bleed 4:3 », OrganizerPublicProfile.tsx
          idem). Îlot sombre : c'est une photo sous voile, quel que soit le thème. */}
      <div
        data-theme-island="dark"
        className={`relative w-full overflow-hidden ${focal ? 'cursor-crosshair touch-none' : ''}`}
        style={{ aspectRatio: CLIENT_COVER_RATIO, background: 'linear-gradient(160deg, #1a0f12 0%, #3a1020 100%)' }}
        onPointerDown={(e) => { if (!focal) return; setDragging(true); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); moveTo(e.clientX, e.clientY, e.currentTarget); }}
        onPointerMove={(e) => { if (focal && dragging) moveTo(e.clientX, e.clientY, e.currentTarget); }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={t('est.pub.banner')}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover"
            style={{ objectPosition: coverObjectPosition(coverPosition) }}
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center px-6 text-center text-[13px]" style={{ color: 'rgb(255 255 255/.55)' }}>
            {t('est.pub.bannerEmpty')}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0" style={{ background: CLIENT_COVER_GRADIENT }} />
        {focal && coverPosition && (
          <span
            className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
            style={{ left: `${coverPosition.x}%`, top: `${coverPosition.y}%`, background: '#E8192C' }}
          />
        )}
        {focal && (
          <span className="pointer-events-none absolute left-3 top-3 rounded-lg px-2 py-1 text-[11.5px]" style={{ background: 'rgb(0 0 0/.5)', color: 'rgb(255 255 255/.85)' }}>
            {t('est.pub.bannerDrag')}
          </span>
        )}
        {uploadingCover && (
          <div className="absolute inset-0 grid place-items-center" style={{ background: 'rgb(0 0 0/.55)' }}>
            <Loader2 className="h-6 w-6 animate-spin text-snow" />
          </div>
        )}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => coverInput.current?.click()}
          className="absolute bottom-3.5 right-3.5 inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-semibold text-snow"
          style={{ background: 'rgb(0 0 0/.55)', border: '1px solid rgb(255 255 255/.25)' }}
        >
          <ImagePlus className="h-4 w-4" />
          {coverUrl ? t('est.pub.bannerChange') : t('est.pub.bannerAdd')}
        </button>
        <input ref={coverInput} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e, onPickCover)} />
      </div>

      {/* Logo AU FORMAT CLIENT : 92 px, carré arrondi 14 px, bord 3 px, à cheval
          de 62 px sur le bas de la bannière, à 20 px du bord (mêmes valeurs que
          VenuePage.tsx et OrganizerPublicProfile.tsx). */}
      <div className="px-5">
        <button
          type="button"
          onClick={() => logoInput.current?.click()}
          className="relative z-10 block overflow-visible"
          style={{ width: CLIENT_LOGO.size, height: CLIENT_LOGO.size, marginTop: -CLIENT_LOGO.overlap, borderRadius: CLIENT_LOGO.radius, border: '3px solid var(--sf-0a0a0c)', boxShadow: `0 0 0 1px ${BORDER}`, background: 'var(--sf-0a0a0c)' }}
          aria-label={logoUrl ? t('est.pub.logoChange') : t('est.pub.logoAdd')}
        >
          <span className="block h-full w-full overflow-hidden" style={{ borderRadius: CLIENT_LOGO.radius - 3, background: 'rgb(var(--ink)/0.07)' }}>
            {logoUrl
              ? <img src={logoUrl} alt="" className="h-full w-full object-cover" />
              : <span className="grid h-full w-full place-items-center text-[12.5px]" style={{ color: T3 }}>{t('est.pub.logo')}</span>}
          </span>
          {uploadingLogo && (
            <span className="absolute inset-0 grid place-items-center" style={{ borderRadius: CLIENT_LOGO.radius - 3, background: 'rgb(0 0 0/.55)' }}>
              <Loader2 className="h-5 w-5 animate-spin text-snow" />
            </span>
          )}
          <span className="absolute -bottom-1.5 -right-1.5 grid h-7 w-7 place-items-center rounded-full text-snow" style={{ background: '#E8192C' }}>
            <Pencil className="h-3.5 w-3.5" />
          </span>
        </button>
        <input ref={logoInput} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e, onPickLogo)} />
        <div className="mt-3.5 min-w-0">
          <label className="sr-only" htmlFor="est-name">{nameLabel}</label>
          <input
            id="est-name"
            value={name}
            onChange={(e) => onName(e.target.value)}
            readOnly={nameReadOnly}
            aria-readonly={nameReadOnly || undefined}
            placeholder={namePlaceholder}
            maxLength={80}
            className="w-full rounded-xl px-3 py-2 text-[17px] font-semibold sm:text-[19px]"
            style={nameReadOnly
              ? { background: 'transparent', border: '1px solid transparent', color: T1, outline: 'none', paddingLeft: 0 }
              : { background: 'rgb(var(--ink)/0.03)', border: '1px solid rgb(var(--ink)/0.1)', color: T1, outline: 'none' }}
          />
          {nameNote && <p className="mt-1 text-[12px]" style={{ color: T3 }}>{nameNote}</p>}
          {subline && <div className="mt-1.5 truncate text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.58)' }}>{subline}</div>}
        </div>
      </div>
    </div>
  );
}
