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
import { lazy, Suspense, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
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
    zones.push({ id: c.zone_id, name: c.name, color: c.color });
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

export interface Vip3dLivePreviewProps {
  vip3d: EventVip3d | null;
  page: PageTablesInput;
  title: string;
  subtitle: string;
  /** Rendu tant que le calque se charge, ou si rien n'est montrable (paquet vide, calque absent). */
  fallback?: ReactNode;
}

/**
 * L'aperçu EN DIRECT de l'onglet 3D (« Ce que voient vos clients ») : le calque client lui-même, intégré dans son cadre
 * (`embed`) — toute la salle cadrée, zoom, zones aux couleurs des catégories, tables prises / bloquées, clic sur une
 * table → vue rapprochée puis vue assise. Rien n'est réservable, rien n'entre dans la mesure du tunnel (la Console est
 * une surface pro). Le parent fixe la taille du cadre.
 */
export function Vip3dLivePreview({ vip3d, page, title, subtitle, fallback = null }: Vip3dLivePreviewProps) {
  const Chooser = useMemo(() => (LOAD
    ? lazy<ComponentType<Vip3dChooserProps>>(async () => {
      const mod = await LOAD().catch(() => null);
      const none: ComponentType<Vip3dChooserProps> = () => null;
      return { default: mod?.default ?? none };
    })
    : null), []);
  const model = useMemo(() => (vip3d ? buildModel(vip3d, page) : null), [vip3d, page]);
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
      />
    </Suspense>
  );
}
