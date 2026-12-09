/**
 * « Ce que voit le client » : le VRAI composant de carte client (`VipMenuPreview`, lu par `get_table_menu`), dans un îlot
 * sombre comme la page publique. Il se relit à chaque changement de la carte (`version`).
 */
import { useLanguage } from '@/contexts/LanguageContext';
import { VipMenuPreview } from '@/components/vip/VipMenuPreview';
import { VCard, VHeading } from '../rates/ui';

export function ClientPreview({ eventId, version, shown, displayMode, right }: {
  eventId: string | null; version: string; shown: boolean; displayMode: 'text' | 'visual'; right?: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="space-y-3 lg:sticky lg:top-20">
      <VHeading title={t('vip.menu.preview.title')} lead={t('vip.menu.preview.lead')} right={right} />
      <VCard className="p-3">
        <div data-theme-island="dark" className="min-h-[200px] rounded-[14px] p-4" style={{ background: 'var(--sf-0a0a0a, #0a0a0a)' }}>
          {!shown ? (
            <p className="py-10 text-center text-[13px]" style={{ color: 'rgb(255 255 255/0.55)' }}>{t('vip.menu.preview.hidden')}</p>
          ) : !eventId ? (
            <p className="py-10 text-center text-[13px]" style={{ color: 'rgb(255 255 255/0.55)' }}>{t('vip.menu.preview.noEvent')}</p>
          ) : (
            <>
              <VipMenuPreview key={`${eventId}:${version}:${displayMode}`} eventId={eventId} displayMode={displayMode} />
              <p className="mt-3 text-[11.5px]" style={{ color: 'rgb(255 255 255/0.4)' }}>{t('vip.menu.preview.empty')}</p>
            </>
          )}
        </div>
      </VCard>
      <p className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.preview.serverNote')}</p>
    </div>
  );
}
