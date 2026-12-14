/**
 * Point d'entrée UNIQUE de la Console vers le calque client de la 3D (lot A, `src/vip/plan3d/Vip3dChooser.tsx`) :
 * « Voir l'exemple » (onglet 3D jamais demandé) et « Voir comme un client » (3D active).
 *
 * Le calque est chargé à la demande. Tant que son fichier n'existe pas dans la branche (lots construits en parallèle),
 * `import.meta.glob` ne trouve rien et le bouton ne s'affiche pas : rien ne casse, rien ne s'affiche à moitié.
 *
 * Contrat attendu du lot A (à respecter à l'assemblage) : le module exporte `Vip3dChooser` (ou par défaut) avec
 *   { vip3d: EventVip3d; preview: true; onClose: () => void }
 * `preview` : aperçu de la Console, rien n'est réservable, aucun événement de mesure du client n'est envoyé.
 */
import { lazy, Suspense, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import type { EventVip3d } from '../types';

export interface Vip3dChooserPreviewProps {
  vip3d: EventVip3d;
  preview: true;
  onClose: () => void;
}

type ChooserModule = { Vip3dChooser?: ComponentType<Vip3dChooserPreviewProps>; default?: ComponentType<Vip3dChooserPreviewProps> };

const LOADERS = import.meta.glob<ChooserModule>('../Vip3dChooser.tsx');
const LOAD = LOADERS['../Vip3dChooser.tsx'];

/** Le calque client est-il dans ce bundle ? (sinon les boutons qui l'ouvrent ne s'affichent pas). */
export const VIP3D_CHOOSER_AVAILABLE = !!LOAD;

export interface Vip3dPreviewLauncherProps {
  /** Le paquet à montrer ; `null` = pas encore prêt, le bouton ne s'affiche pas. */
  vip3d: EventVip3d | null;
  /** Le bouton, dessiné par l'écran (il reçoit la fonction d'ouverture). */
  children: (open: () => void) => ReactNode;
}

export function Vip3dPreviewLauncher({ vip3d, children }: Vip3dPreviewLauncherProps) {
  const [open, setOpen] = useState(false);
  const Chooser = useMemo(() => (LOAD
    ? lazy<ComponentType<Vip3dChooserPreviewProps>>(async () => {
      // Un chargement raté (réseau) ne fait jamais tomber la page : le calque ne s'ouvre pas, c'est tout.
      const mod = await LOAD().catch(() => null);
      const C = mod?.Vip3dChooser ?? mod?.default;
      const none: ComponentType<Vip3dChooserPreviewProps> = () => null;
      return { default: C ?? none };
    })
    : null), []);
  if (!Chooser || !vip3d) return null;
  return (
    <>
      {children(() => setOpen(true))}
      {open && (
        <Suspense fallback={null}>
          <Chooser vip3d={vip3d} preview onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
