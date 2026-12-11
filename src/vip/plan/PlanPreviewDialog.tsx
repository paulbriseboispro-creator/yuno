/**
 * Aperçu du plan tel que le voient le client (vente en ligne) et le serveur (soirée en service), dessiné par le composant
 * partagé VipFloorPlan — jamais un second dessin de lecture. Il montre le document de l'éditeur, enregistré ou non.
 */
import { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useVipTonight } from '../lib/hooks';
import { VipFloorPlan, VipPlanLegend } from '../shared/VipFloorPlan';
import type { VipCategory } from '../lib/types';
import type { EditorDoc } from './doc';
import { Chip } from './ui';
import { cleanLayout, INK, useT } from './format';

export function PlanPreviewDialog({ open, onOpenChange, doc, categories, eventId }: {
  open: boolean; onOpenChange: (o: boolean) => void; doc: EditorDoc; categories: VipCategory[]; eventId: string | null;
}) {
  const { t } = useT();
  const [mode, setMode] = useState<'client' | 'server'>('client');
  const layout = useMemo(() => (open ? cleanLayout(doc) : null), [open, doc]);
  const tonight = useVipTonight(open && mode === 'server' ? eventId : null, { live: false, activityLimit: 1 });
  const cats = categories.map((c) => ({ zone_id: c.zone_id, color: c.color, name: c.name }));
  const night = mode === 'server' ? tonight.data : undefined;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl">
        <DialogTitle className="text-[18px] font-semibold">{t('vip.plan.preview.title')}</DialogTitle>
        <DialogDescription className="text-[13px]">{t(mode === 'client' ? 'vip.plan.preview.clientLead' : 'vip.plan.preview.serverLead')}</DialogDescription>
        <div className="flex flex-wrap gap-1.5">
          <Chip on={mode === 'client'} onClick={() => setMode('client')}>{t('vip.plan.preview.client')}</Chip>
          <Chip on={mode === 'server'} onClick={() => setMode('server')} disabled={!eventId}>{t('vip.plan.preview.server')}</Chip>
        </div>
        {mode === 'server' && night && <p className="text-[12px]" style={{ color: INK(0.55) }}>{t('vip.plan.preview.serverOf', { event: night.event.title })}</p>}
        {layout && (
          <VipFloorPlan layout={layout} categories={cats} height="min(64vh, 620px)"
            reservations={night?.reservations ?? []} orders={night?.orders ?? []} requests={night?.requests ?? []}
            blockedIds={night ? night.blocks.map((b) => b.table_id) : undefined} showNames={mode === 'server'}
            overlay={<VipPlanLegend className="absolute bottom-3 left-3" />} />
        )}
      </DialogContent>
    </Dialog>
  );
}
