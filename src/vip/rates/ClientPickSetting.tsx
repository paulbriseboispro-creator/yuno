/**
 * « Les clients choisissent leur table sur le plan » (parité avec l'ancienne Console : réglage du Service VIP pour un
 * club, mode « élite » de la soirée pour un organisateur sans club). Club : `venues.vip_placement_enabled`, toutes ses
 * soirées. Organisateur : `set_event_tables_mode` (élite = choix sur le plan ; la base refuse l'élite sans table posée).
 * Le paiement en ligne ne change pas : seul le choix de la table est ouvert ou fermé.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { Switch } from '@/components/ui/switch';
import type { VipScope } from '../lib/types';
import { VCard } from './ui';

const INK = (a: number) => `rgb(var(--ink)/${a})`;

export function ClientPickSetting({ scope, eventId }: { scope: VipScope; eventId: string | null }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const club = !!scope.venueId;
  const key = ['vip', 'client-pick', scope.venueId ?? `event:${eventId}`];
  const q = useQuery({
    queryKey: key,
    enabled: club || !!eventId,
    queryFn: async (): Promise<boolean> => {
      if (club) {
        const { data, error } = await supabase.from('venues').select('vip_placement_enabled').eq('id', scope.venueId as string).maybeSingle();
        if (error) throw error;
        return !!data?.vip_placement_enabled;
      }
      const { data, error } = await supabase.from('events').select('tables_mode').eq('id', eventId as string).maybeSingle();
      if (error) throw error;
      return data?.tables_mode !== 'basic';
    },
  });
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { if (q.data !== undefined) setOn(q.data); }, [q.data]);
  const [busy, setBusy] = useState(false);
  if (!club && !eventId) return null;

  const change = async (next: boolean) => {
    setBusy(true);
    try {
      if (club) {
        const { data, error } = await supabase.from('venues').update({ vip_placement_enabled: next }).eq('id', scope.venueId as string).select('id');
        if (error || !data?.length) throw error ?? new Error('not_allowed');
      } else {
        const { error } = await supabase.rpc('set_event_tables_mode', { p_event_id: eventId as string, p_mode: next ? 'elite' : 'basic' });
        if (error) { toast.error(t(error.code === '23514' ? 'vip.rates.pick.needPlan' : 'vip.err.generic')); return; }
      }
      setOn(next);
      await qc.invalidateQueries({ queryKey: key });
      toast.success(t(next ? 'vip.rates.pick.onDone' : 'vip.rates.pick.offDone'));
    } catch {
      toast.error(t('vip.err.not_allowed'));
    } finally { setBusy(false); }
  };

  return (
    <VCard className="flex items-center gap-4 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold" style={{ color: INK(0.95) }}>{t('vip.rates.pick.title')}</div>
        <p className="mt-0.5 text-[12.5px]" style={{ color: INK(0.55) }}>{t(club ? 'vip.rates.pick.leadClub' : 'vip.rates.pick.leadEvent')}</p>
      </div>
      <Switch checked={!!on} disabled={busy || on === null} onCheckedChange={(v) => void change(v)} aria-label={t('vip.rates.pick.title')} />
    </VCard>
  );
}
