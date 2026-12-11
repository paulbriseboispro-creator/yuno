/**
 * « Ce que voit le client » : le VRAI composant de carte client (`VipMenuPreview`, lu par `get_table_menu`, le même que
 * sur la réservation et la page du QR de table), dans un CADRE DE TÉLÉPHONE (retour de Paul du 10/12 : l'aperçu
 * s'ouvrait en grand sur toute la page). Dès `lg`, une colonne fixe de 390 px à droite de la carte ; en dessous, un
 * bouton ouvre le même cadre dans un panneau latéral. L'écran du téléphone porte un `transform` : la feuille « Voir la
 * carte » du mode visuel s'y ouvre, sans recouvrir la Console. Il se relit à chaque changement de la carte (`version`).
 */
import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { VipMenuPreview } from '@/components/vip/VipMenuPreview';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { VButton, VHeading } from '../rates/ui';

interface Props {
  eventId: string | null; version: string; shown: boolean; displayMode: 'text' | 'visual'; right?: React.ReactNode;
}

function PhoneFrame({ eventId, version, shown, displayMode }: Omit<Props, 'right'>) {
  const { t } = useLanguage();
  const [screen, setScreen] = useState<HTMLDivElement | null>(null);
  return (
    <div className="mx-auto w-full max-w-[390px] rounded-[46px] p-[10px] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.6)]"
      style={{ background: '#1a1a1c', border: '1px solid rgb(var(--ink)/0.12)' }}>
      <div ref={setScreen} data-theme-island="dark" className="relative h-[min(720px,calc(100vh-300px))] min-h-[480px] overflow-hidden rounded-[36px]"
        style={{ background: '#0A0A0A', transform: 'translateZ(0)' }}>
        <div aria-hidden className="absolute left-1/2 top-2.5 z-10 h-[26px] w-[96px] -translate-x-1/2 rounded-full bg-black" />
        <div className="h-full overflow-y-auto overscroll-contain px-4 pb-6 pt-12">
          {!shown ? (
            <p className="py-16 text-center text-[13px]" style={{ color: 'rgb(255 255 255/0.55)' }}>{t('vip.menu.preview.hidden')}</p>
          ) : !eventId ? (
            <p className="py-16 text-center text-[13px]" style={{ color: 'rgb(255 255 255/0.55)' }}>{t('vip.menu.preview.noEvent')}</p>
          ) : screen ? (
            // Monté une fois l'écran du téléphone connu : la carte s'ouvre DÉPLIÉE, dans le téléphone (jamais sur la
            // Console), y compris la feuille « Voir la carte » du mode visuel.
            <VipMenuPreview key={`${eventId}:${version}:${displayMode}`} eventId={eventId} displayMode={displayMode} sheetContainer={screen} initialOpen />
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ClientPreview({ eventId, version, shown, displayMode, right }: Props) {
  const { t } = useLanguage();
  const [panel, setPanel] = useState(false);
  return (
    <>
      {/* Dès lg : colonne fixe à droite. */}
      <div className="hidden space-y-3 lg:sticky lg:top-20 lg:block lg:self-start">
        <VHeading title={t('vip.menu.preview.title')} lead={t('vip.menu.preview.lead')} right={right} />
        <PhoneFrame eventId={eventId} version={version} shown={shown} displayMode={displayMode} />
        <p className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.preview.serverNote')}</p>
      </div>
      {/* Sous lg : un bouton, et le même cadre dans un panneau latéral. */}
      <div className="order-first lg:hidden">
        <VButton onClick={() => setPanel(true)}><Smartphone className="h-4 w-4" />{t('vip.menu.preview.open')}</VButton>
        <Sheet open={panel} onOpenChange={setPanel}>
          <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-[440px]">
            <SheetTitle>{t('vip.menu.preview.title')}</SheetTitle>
            <SheetDescription className="mb-4">{t('vip.menu.preview.lead')}</SheetDescription>
            {right && <div className="mb-3">{right}</div>}
            <PhoneFrame eventId={eventId} version={version} shown={shown} displayMode={displayMode} />
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
