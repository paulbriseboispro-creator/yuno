/**
 * Point d'entrée UNIQUE de la Console vers le calque client de la 3D (lot A, `src/vip/plan3d/Vip3dChooser.tsx`) :
 * « Voir l'exemple » (onglet 3D jamais demandé) et l'aperçu de l'admin ; la 3D active se montre en direct (`Vip3dLivePreview`).
 *
 * Le calque est chargé à la demande, avec les données de la Console : catégories et formules de la portée
 * (`useVipCategories`), passées par `consolePageInput`. Aucune table n'est prise : c'est un aperçu. Choisir une table
 * ne mène à aucun paiement : le calque se ferme et la Console le dit.
 *
 * Le calque envoie lui-même ses événements de mesure (on ne le modifie pas) : ils portent `preview: 'console'` pour
 * ne jamais se mêler aux chiffres d'une soirée.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { NO_SOLD_OUT } from '@/lib/soldOut';
import type { VipCategory } from '../../lib/types';
import type { Vip3dChooserProps } from '../Vip3dChooser';
import { buildModel, type PageTablesInput, type Zone3dInput, type Pack3dInput } from '../model';
import type { EventVip3d } from '../types';

type ChooserModule = { default?: ComponentType<Vip3dChooserProps> };

const LOADERS = import.meta.glob<ChooserModule>('../Vip3dChooser.tsx');
const LOAD = LOADERS['../Vip3dChooser.tsx'];

/** Le calque client est-il dans ce bundle ? (sinon les boutons qui l'ouvrent ne s'affichent pas). */
export const VIP3D_CHOOSER_AVAILABLE = !!LOAD;

const NONE = new Set<string>();

/** Les entrées « page » du calque, tirées des catégories de la Console. Pure, testée. */
export function consolePageInput(categories: readonly VipCategory[]): PageTablesInput {
  const zones: Zone3dInput[] = [];
  const packs: Pack3dInput[] = [];
  for (const c of categories) {
    if (!c.is_active) continue;
    zones.push({ id: c.zone_id, name: c.name, color: c.color, tablesCount: c.tables_count });
    for (const p of c.packs) {
      if (!p.is_active) continue;
      packs.push({
        id: p.id, zoneId: c.zone_id, name: p.name, basePrice: p.base_price, baseCapacity: p.base_capacity,
        maxExtraPersons: c.max_extra_persons ?? 0, deposit: p.deposit ?? 0, depositType: p.deposit_type,
        paymentMode: p.payment_mode, tablesCount: c.tables_count,
      });
    }
  }
  return { zones, packs, soldOut: NO_SOLD_OUT, reservationsByPack: {}, taken: NONE, blockedTonight: NONE, waitlist: false };
}

export interface Vip3dPreviewLauncherProps {
  /** Le paquet à montrer ; `null` = pas encore prêt, le bouton ne s'affiche pas. */
  vip3d: EventVip3d | null;
  page: PageTablesInput;
  title: string;
  subtitle: string;
  /** Message montré quand on choisit une table dans l'aperçu. */
  choseText: string;
  /** Le bouton, dessiné par l'écran (il reçoit la fonction d'ouverture). */
  children?: (open: () => void) => ReactNode;
  /** Ouvert dès l'affichage (aperçu de l'admin, `preview/AdminPreview.tsx`). */
  autoOpen?: boolean;
  /** Le calque s'est refermé. */
  onClosed?: () => void;
  /** Étiquette de mesure (`preview`), `console` par défaut. */
  source?: string;
}

export function Vip3dPreviewLauncher({ vip3d, page, title, subtitle, choseText, children, autoOpen = false, onClosed, source = 'console' }: Vip3dPreviewLauncherProps) {
  const [open, setOpen] = useState(autoOpen);
  const [group, setGroup] = useState(0);
  const Chooser = useMemo(() => (LOAD
    ? lazy<ComponentType<Vip3dChooserProps>>(async () => {
      // Un chargement raté (réseau) ne fait jamais tomber la page : le calque ne s'ouvre pas, c'est tout.
      const mod = await LOAD().catch(() => null);
      const none: ComponentType<Vip3dChooserProps> = () => null;
      return { default: mod?.default ?? none };
    })
    : null), []);
  const model = useMemo(() => (vip3d ? buildModel(vip3d, page) : null), [vip3d, page]);
  const usable = !!(Chooser && vip3d && model && model.sectors.length);
  // Ouvert d'office mais rien à montrer (paquet vide) : on le dit à l'écran appelant au lieu de rester muet.
  useEffect(() => { if (autoOpen && vip3d && model && !usable) onClosed?.(); }, [autoOpen, vip3d, model, usable, onClosed]);
  const close = () => { setOpen(false); onClosed?.(); };
  if (!Chooser || !vip3d || !model || !model.sectors.length) return null;
  return (
    <>
      {children?.(() => setOpen(true))}
      {open && (
        <Suspense fallback={null}>
          <Chooser
            vip3d={vip3d}
            model={model}
            page={page}
            title={title}
            subtitle={subtitle}
            fromCanvas={null}
            groupDone={group}
            onGroupDone={setGroup}
            market={{ preview: source }}
            eventHref={typeof window !== 'undefined' ? window.location.origin : ''}
            onHidePreview={() => undefined}
            onChoose={() => { close(); toast.info(choseText); }}
            onClose={close}
          />
        </Suspense>
      )}
    </>
  );
}

/** Charge le calque à la demande ; un échec (fichier introuvable après une mise en ligne, réseau) est SIGNALÉ. */
function useChooser(onFail: () => void) {
  const failRef = useRef(onFail);
  failRef.current = onFail;
  return useMemo(() => (LOAD
    ? lazy<ComponentType<Vip3dChooserProps>>(async () => {
      const mod = await LOAD().catch(() => null);
      if (mod?.default) return { default: mod.default };
      const Failed: ComponentType<Vip3dChooserProps> = () => { useEffect(() => { failRef.current(); }, []); return null; };
      return { default: Failed };
    })
    : null), []);
}

export type Vip3dPreviewFailure = 'load' | 'image';

export interface Vip3dLivePreviewProps {
  vip3d: EventVip3d | null;
  page: PageTablesInput;
  title: string;
  subtitle: string;
  /** Rendu tant que le calque se charge, ou si rien n'est montrable (paquet vide, calque absent). */
  fallback?: ReactNode;
  /** Rendu quand le calque ou l'image de la salle n'a pas pu se charger : jamais un cadre noir muet. */
  failed: (why: Vip3dPreviewFailure) => ReactNode;
}

/**
 * L'aperçu EN DIRECT de l'onglet 3D (« Ce que voient vos clients ») : le calque client en mode `embed` — la salle VUE
 * DE HAUT, entière dans son cadre, qu'on zoome (molette, pincement) et fait glisser, zones aux couleurs des catégories,
 * tables prises / bloquées dans leur état. Rien ne s'ouvre au toucher, rien n'est réservable, rien n'entre dans la mesure
 * du tunnel (surface pro). Le parcours entier s'ouvre à part, dans la fenêtre « téléphone » (`Vip3dPhoneWindow`).
 */
export function Vip3dLivePreview({ vip3d, page, title, subtitle, fallback = null, failed }: Vip3dLivePreviewProps) {
  const [failure, setFailure] = useState<Vip3dPreviewFailure | null>(null);
  const Chooser = useChooser(() => setFailure('load'));
  const model = useMemo(() => (vip3d ? buildModel(vip3d, page) : null), [vip3d, page]);
  if (failure) return <>{failed(failure)}</>;
  if (!Chooser || !vip3d || !model || !model.sectors.length) return <>{fallback}</>;
  return (
    <Suspense fallback={fallback}>
      <Chooser
        embed
        vip3d={vip3d}
        model={model}
        page={page}
        title={title}
        subtitle={subtitle}
        fromCanvas={null}
        groupDone={0}
        onGroupDone={() => undefined}
        market={{ preview: 'console_live' }}
        eventHref={typeof window !== 'undefined' ? window.location.origin : ''}
        onHidePreview={() => undefined}
        onChoose={() => undefined}
        onClose={() => undefined}
        onLoadError={() => setFailure('image')}
      />
    </Suspense>
  );
}

/** Taille d'un écran d'iPhone 16 Pro, en points. */
export const IPHONE_16_PRO = { w: 402, h: 874 } as const;

/** Échelle de la fenêtre « téléphone » : taille réelle, réduite proportionnellement si l'écran est plus petit. Pure, testée. */
export function phoneScale(viewW: number, viewH: number, margin = 24): number {
  const s = Math.min(1, (viewW - 2 * margin) / IPHONE_16_PRO.w, (viewH - 2 * margin) / IPHONE_16_PRO.h);
  return Math.max(0.3, Number.isFinite(s) ? s : 1);
}

export interface Vip3dPhoneWindowProps {
  vip3d: EventVip3d;
  page: PageTablesInput;
  title: string;
  subtitle: string;
  /** Titre lu par les lecteurs d'écran (mot à valider). */
  label: string;
  closeLabel: string;
  /** Message montré quand on choisit une table : rien n'est réservé. */
  choseText: string;
  failed: (why: Vip3dPreviewFailure) => ReactNode;
  onClose: () => void;
}

/**
 * La simulation client : le VRAI parcours 3D (même composant que le client, `contained`), dans une fenêtre au format
 * d'un iPhone 16 Pro (402 × 874 points), centrée, réduite si l'écran est plus petit, fermable (croix, Échap, clic à
 * côté). Choisir une table ne réserve rien (message) ; rien n'entre dans la mesure du tunnel (surface pro).
 */
export function Vip3dPhoneWindow({ vip3d, page, title, subtitle, label, closeLabel, choseText, failed, onClose }: Vip3dPhoneWindowProps) {
  const [failure, setFailure] = useState<Vip3dPreviewFailure | null>(null);
  const [group, setGroup] = useState(0);
  const [scale, setScale] = useState(() => (typeof window === 'undefined' ? 1 : phoneScale(window.innerWidth, window.innerHeight)));
  const Chooser = useChooser(() => setFailure('load'));
  const model = useMemo(() => buildModel(vip3d, page), [vip3d, page]);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onResize = () => setScale(phoneScale(window.innerWidth, window.innerHeight));
    // Échap ferme la fenêtre quand le focus n'est pas dans le téléphone (dedans, Échap remonte d'une étape).
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(document.activeElement as HTMLElement | null)?.closest('[data-vip3d-phone]')) closeRef.current(); };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('keydown', onKey); root.style.overflow = prev; };
  }, []);
  const { w, h } = IPHONE_16_PRO;
  return createPortal(
    <div data-theme-island="dark" role="dialog" aria-modal="true" aria-label={label}
      className="fixed inset-0 z-[1100] flex items-center justify-center" style={{ background: 'rgba(0,0,0,.72)' }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width: w * scale, height: h * scale, position: 'relative' }}>
        <div data-vip3d-phone style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'absolute', left: 0, top: 0, borderRadius: 48, overflow: 'hidden', background: '#000', boxShadow: '0 0 0 10px #1c1c1e, 0 0 0 11px rgba(255,255,255,.14), 0 30px 80px rgba(0,0,0,.6)' }}>
          {failure ? failed(failure) : Chooser && model.sectors.length ? (
            <Suspense fallback={null}>
              <Chooser
                contained
                vip3d={vip3d}
                model={model}
                page={page}
                title={title}
                subtitle={subtitle}
                fromCanvas={null}
                groupDone={group}
                onGroupDone={setGroup}
                market={{ preview: 'console_phone' }}
                eventHref={typeof window !== 'undefined' ? window.location.origin : ''}
                onHidePreview={() => undefined}
                onChoose={() => toast.info(choseText)}
                onClose={onClose}
                onLoadError={() => setFailure('image')}
              />
            </Suspense>
          ) : failed('image')}
        </div>
        <button type="button" onClick={onClose} aria-label={closeLabel}
          className="fixed right-4 top-4 z-[1101] flex h-10 w-10 items-center justify-center rounded-full"
          style={{ background: 'rgba(255,255,255,.12)', color: '#fff', border: '1px solid rgba(255,255,255,.2)' }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
        </button>
      </div>
    </div>,
    document.body,
  );
}
