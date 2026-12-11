/**
 * Ordre des catégories (passe 4 du socle, `vip_reorder_categories`) : l'ordre dans lequel le client et le serveur les
 * voient. Une rangée de pastilles avec deux flèches ; chaque clic enregistre tout de suite (geste sans conséquence
 * d'argent : pas de double validation).
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useVipInvalidate } from '../lib/hooks';
import { vipConsole, VipRpcError } from '../lib/rpc';
import type { VipCategory, VipScope } from '../lib/types';

const INK = (a: number) => `rgb(var(--ink)/${a})`;

export function CategoryOrder({ scope, eventId, categories }: { scope: VipScope; eventId: string | null; categories: VipCategory[] }) {
  const { t } = useLanguage();
  const invalidate = useVipInvalidate();
  const [busy, setBusy] = useState(false);
  if (categories.length < 2) return null;
  const move = async (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= categories.length || busy) return;
    const ids = categories.map((c) => c.zone_id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setBusy(true);
    try {
      await vipConsole.reorderCategories({ venueId: scope.venueId, eventId: scope.venueId ? null : eventId }, ids);
      await invalidate();
    } catch (e) {
      toast.error(t(e instanceof VipRpcError ? e.i18nKey : 'vip.err.generic'));
    } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]" style={{ color: INK(0.55) }}>
      <span>{t('vip.rates.order.label')}</span>
      {categories.map((c, i) => (
        <span key={c.zone_id} className="inline-flex items-center gap-1 rounded-full py-1 pl-1 pr-2.5" style={{ background: INK(0.05), border: `1px solid ${INK(0.08)}` }}>
          <button type="button" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={t('vip.rates.order.left')} className="grid h-5 w-5 place-items-center rounded-full disabled:opacity-25"><ChevronLeft className="h-3.5 w-3.5" /></button>
          <span className="h-2 w-2 rounded-full" style={{ background: c.color ?? INK(0.4) }} />
          <span className="font-medium" style={{ color: INK(0.85) }}>{c.name}</span>
          <button type="button" disabled={busy || i === categories.length - 1} onClick={() => move(i, 1)} aria-label={t('vip.rates.order.right')} className="grid h-5 w-5 place-items-center rounded-full disabled:opacity-25"><ChevronRight className="h-3.5 w-3.5" /></button>
        </span>
      ))}
    </div>
  );
}
