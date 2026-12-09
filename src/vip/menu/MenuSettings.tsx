/** Les réglages de la carte (maquette) : montrer aux clients, précommande, commande par le QR de table. */
import { useState } from 'react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/integrations/supabase/client';
import { vipRpc } from '../lib/rpc';
import { useVipInvalidate } from '../lib/hooks';
import type { VipMenuAdmin, VipScope } from '../lib/types';
import { VipConfirm } from '../shared/VipConfirm';
import { VCard, VChips, VToggle } from '../rates/ui';

type Key = 'show_menu' | 'preorder' | 'qr_ordering';

export function MenuSettings({ scope, eventId, settings, displayMode }: {
  scope: VipScope; eventId: string | null; settings: VipMenuAdmin['settings']; displayMode: 'text' | 'visual';
}) {
  const { t } = useLanguage();
  const invalidate = useVipInvalidate();
  const [pending, setPending] = useState<{ key: Key; value: boolean } | null>(null);
  const club = !!scope.venueId;

  const apply = async (key: Key, value: boolean) => {
    await vipRpc('vip_set_menu_settings', {
      p_venue_id: scope.venueId, p_event_id: scope.venueId ? null : eventId,
      p_show_menu: key === 'show_menu' ? value : null, p_preorder: key === 'preorder' ? value : null, p_qr_ordering: key === 'qr_ordering' ? value : null,
    });
    await invalidate();
    toast.success(t('vip.menu.toast.settings'));
  };
  const setMode = async (mode: 'text' | 'visual') => {
    const { data, error } = await supabase.from('venues').update({ vip_menu_display_mode: mode }).eq('id', scope.venueId as string).select('id');
    if (error || !data?.length) { toast.error(t('vip.err.not_allowed')); return; }
    await invalidate();
  };

  const rows: { key: Key; on: boolean; locked?: boolean }[] = [
    { key: 'show_menu', on: club ? settings.show_menu : true, locked: !club },
    { key: 'preorder', on: club ? settings.preorder : true, locked: !club },
    { key: 'qr_ordering', on: settings.qr_ordering },
  ];

  return (
    <VCard className="space-y-4 p-4">
      {rows.map((r) => (
        <div key={r.key} className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-[14.5px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t(`vip.menu.set.${r.key}.title`)}</div>
            <div className="mt-0.5 text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>
              {r.locked ? t('vip.menu.set.alwaysOn') : t(`vip.menu.set.${r.key}.sub`)}
            </div>
          </div>
          <VToggle on={r.on} disabled={r.locked} label={t(`vip.menu.set.${r.key}.title`)} onChange={(v) => setPending({ key: r.key, value: v })} />
        </div>
      ))}
      {club && (
        <div className="space-y-2 pt-1">
          <div className="text-[14.5px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{t('vip.menu.set.display.title')}</div>
          <VChips value={displayMode} onChange={setMode} options={[
            { value: 'text', label: t('vip.menu.set.display.text') }, { value: 'visual', label: t('vip.menu.set.display.visual') }]} />
          <div className="text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{t('vip.menu.set.display.sub')}</div>
        </div>
      )}

      {pending && (
        <VipConfirm open onOpenChange={(o) => !o && setPending(null)} tone={pending.key === 'show_menu' && !pending.value ? 'danger' : 'default'}
          title={t(`vip.menu.confirm.${pending.key}.${pending.value ? 'on' : 'off'}.title`)}
          summary={[{ label: t(`vip.menu.set.${pending.key}.title`), value: pending.value ? t('vip.menu.on') : t('vip.menu.off'), tone: 'strong' }]}
          changes={[t(`vip.menu.confirm.${pending.key}.${pending.value ? 'on' : 'off'}.changes`)]}
          confirmLabel={t('vip.confirm.confirm')} onConfirm={() => apply(pending.key, pending.value)} />
      )}
    </VCard>
  );
}
