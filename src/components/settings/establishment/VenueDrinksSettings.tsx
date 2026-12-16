import { useEffect, useState } from 'react';
import { Wine, Bell, Coins } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { Switch } from '@/components/ui/switch';
import { BarConfigSection } from '@/components/owner/BarConfigSection';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { RED, T1, T3, BORDER, INNER_BG } from '@/components/org-ui';
import { Card } from './ui';

/**
 * Bar & menu du club, DÉPLACÉ TEL QUEL depuis l'ancienne page « Mon
 * établissement » (V1 Console, R3). Pilier boissons en pause : ne se montre
 * que si DRINKS_PILLAR_LIVE (voir src/lib/drinksPillar.ts). Chaque geste
 * s'enregistre tout de suite, comme avant.
 */
export function VenueDrinksSettings({ venueId }: { venueId: string }) {
  const { t } = useLanguage();
  const [menuEnabled, setMenuEnabled] = useState(true);
  const [freeDrinkMode, setFreeDrinkMode] = useState<'credits' | 'bouncer_notify'>(DRINKS_PILLAR_LIVE ? 'credits' : 'bouncer_notify');

  useEffect(() => {
    if (!DRINKS_PILLAR_LIVE || !venueId) return;
    supabase.from('venues').select('menu_enabled, free_drink_mode').eq('id', venueId).maybeSingle().then(({ data }) => {
      if (!data) return;
      setMenuEnabled(data.menu_enabled !== false);
      setFreeDrinkMode((data.free_drink_mode as 'credits' | 'bouncer_notify' | null) || 'credits');
    });
  }, [venueId]);

  if (!DRINKS_PILLAR_LIVE) return null;

  return (
    <div className="mt-4 space-y-4">
      <Card title={t('owner.sectionBarMenu')}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Wine className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: T3 }} />
            <div>
              <p style={{ color: T1, fontSize: 13.5, fontWeight: 500 }}>{t('owner.menuEnabledTitle')}</p>
              <p style={{ color: T3, fontSize: 12, marginTop: 2 }}>{t('owner.menuEnabledDescription')}</p>
            </div>
          </div>
          <Switch checked={menuEnabled} onCheckedChange={async (checked) => {
            setMenuEnabled(checked);
            const { error } = await supabase.from('venues').update({ menu_enabled: checked }).eq('id', venueId);
            if (error) { setMenuEnabled(!checked); toast.error(t('owner.barConfigError')); }
            else { toast.success(checked ? t('owner.menuActivated') : t('owner.menuDeactivated')); }
          }} />
        </div>
      </Card>

      <div style={{ opacity: menuEnabled ? 1 : 0.4, pointerEvents: menuEnabled ? 'auto' : 'none' }}>
        <Card title={t('tickets.freeDrinkMode')}>
          <p className="mb-3" style={{ color: T3, fontSize: 12.5 }}>{t('tickets.freeDrinkModeDesc')}</p>
          <div className="space-y-2">
            {([
              { val: 'credits' as const, Icon: Coins, label: t('tickets.freeDrinkModeCredits'), desc: t('tickets.freeDrinkModeCreditsDesc') },
              { val: 'bouncer_notify' as const, Icon: Bell, label: t('tickets.freeDrinkModeBouncer'), desc: t('tickets.freeDrinkModeBouncerDesc') },
            ]).map(({ val, Icon, label, desc }) => (
              <label key={val}
                className="flex cursor-pointer items-start gap-3 rounded-xl p-3"
                style={{ background: freeDrinkMode === val ? 'rgba(232,25,44,0.06)' : INNER_BG, border: `1px solid ${freeDrinkMode === val ? 'rgba(232,25,44,0.2)' : BORDER}` }}
                onClick={async () => {
                  if (!menuEnabled) return;
                  setFreeDrinkMode(val);
                  await supabase.from('venues').update({ free_drink_mode: val }).eq('id', venueId);
                }}>
                <div className="mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2" style={{ borderColor: freeDrinkMode === val ? RED : T3 }}>
                  {freeDrinkMode === val && <div className="h-2 w-2 rounded-full" style={{ background: RED }} />}
                </div>
                <div className="flex-1">
                  <span className="flex items-center gap-2 text-[13px] font-medium" style={{ color: T1 }}>
                    <Icon className="h-3.5 w-3.5" style={{ color: T3 }} />{label}
                  </span>
                  <p style={{ color: T3, fontSize: 11.5, marginTop: 2 }}>{desc}</p>
                </div>
              </label>
            ))}
          </div>
        </Card>
      </div>

      <div style={{ opacity: menuEnabled ? 1 : 0.4, pointerEvents: menuEnabled ? 'auto' : 'none' }}>
        <Card><BarConfigSection venueId={venueId} /></Card>
      </div>
    </div>
  );
}
