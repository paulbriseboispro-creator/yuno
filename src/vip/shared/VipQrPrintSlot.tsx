/**
 * « Imprimer les QR des tables », action d'en-tête de la page Plan de salle (maquette). Le bouton appartient à la
 * session vip-qr-client (src/vip/qr/print/QrPrintDialog.tsx) : il est chargé par `import.meta.glob`, qui compile que le
 * fichier existe ou non. Avant l'assemblage de sa branche : rien ne s'affiche ; après : le bouton, chargé à la demande.
 */
import { lazy, Suspense, type ComponentType } from 'react';
import type { VipScope } from '../lib/types';

interface PrintProps { scope: VipScope; eventId: string | null }

const loaders = import.meta.glob<{ VipQrPrintButton: ComponentType<PrintProps> }>('../qr/print/QrPrintDialog.tsx');
const loader = loaders['../qr/print/QrPrintDialog.tsx'];
/** Le bouton existe dans ce build (branche vip-qr-client assemblée). */
export const HAS_QR_PRINT = !!loader;
const PrintButton = loader ? lazy(() => loader().then((m) => ({ default: m.VipQrPrintButton }))) : null;

export function VipQrPrintSlot({ scope, eventId }: PrintProps) {
  if (!PrintButton) return null;
  return (
    <Suspense fallback={null}>
      <PrintButton scope={scope} eventId={scope.mode === 'organizer' ? eventId : null} />
    </Suspense>
  );
}
