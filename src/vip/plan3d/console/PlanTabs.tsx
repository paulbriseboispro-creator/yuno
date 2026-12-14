/**
 * Onglets « 2D » | « 3D » de Plan de salle (maquette : soulignés en rouge, pastille d'état sur « 3D »). Montés
 * seulement quand `useVip3dVisible()` : sinon la page reste exactement celle d'aujourd'hui, sans onglets.
 * Adresse : `?tab=2d|3d` (`useTabParam`), pour qu'un lien (notification, mode d'emploi) ouvre le bon onglet.
 */
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTabParam } from '@/hooks/useTabParam';
import { INK, RED, BORDER } from '../../plan/format';
import type { VipScope } from '../../lib/types';
import { useVip3dState } from './data';
import { usePlan3dT } from './i18n';
import { vip3dPill, vip3dView } from './model';
import { Pill, type PillTone } from './ui3d';

export const PLAN_TABS = ['2d', '3d'] as const;
export type PlanTab = (typeof PLAN_TABS)[number];

/** L'onglet courant, lu et écrit dans l'adresse (`?tab=`), plus `?ask=update` (fenêtre de demande à l'ouverture). */
export function usePlanTab(): { tab: PlanTab; setTab: (t: PlanTab, opts?: { ask?: boolean }) => void; ask: boolean; clearAsk: () => void } {
  const [tab, setTabState] = useTabParam<PlanTab>('2d', PLAN_TABS);
  const [params, setParams] = useSearchParams();
  const setTab = useCallback((next: PlanTab, opts?: { ask?: boolean }) => {
    setTabState(next);
    setParams((prev) => {
      const q = new URLSearchParams(prev);
      q.set('tab', next);
      if (opts?.ask) q.set('ask', 'update'); else q.delete('ask');
      return q;
    }, { replace: true });
  }, [setTabState, setParams]);
  const clearAsk = useCallback(() => {
    setParams((prev) => { const q = new URLSearchParams(prev); q.delete('ask'); return q; }, { replace: true });
  }, [setParams]);
  return { tab, setTab, ask: params.get('ask') === 'update', clearAsk };
}

const PILL_TONE: Record<'requested' | 'active' | 'outdated', PillTone> = { requested: 'blue', active: 'green', outdated: 'amber' };

export function PlanTabs({ scope, eventId, tab, onTab }: { scope: VipScope; eventId: string | null; tab: PlanTab; onTab: (t: PlanTab) => void }) {
  const { t } = usePlan3dT();
  const isOrg = !scope.venueId;
  const state = useVip3dState({ venueId: scope.venueId, organizerUserId: scope.organizerUserId }, isOrg ? eventId : null, true);
  const pill = vip3dPill(vip3dView(state.data));
  return (
    <div role="tablist" aria-label={t('vip.plan3d.tabs.label')} className="flex gap-1" style={{ borderBottom: `1px solid ${BORDER}` }}>
      {PLAN_TABS.map((key) => {
        const on = tab === key;
        return (
          <button key={key} type="button" role="tab" aria-selected={on} onClick={() => onTab(key)}
            className="-mb-px inline-flex h-11 items-center gap-2 px-3.5 text-[14px] font-semibold transition-colors"
            style={{ color: on ? INK(0.95) : INK(0.5), borderBottom: `2px solid ${on ? RED : 'transparent'}` }}>
            {t(`vip.plan3d.tab.${key}`)}
            {key === '3d' && pill && <Pill tone={PILL_TONE[pill]}>{t(`vip.plan3d.pill.${pill}`)}</Pill>}
          </button>
        );
      })}
    </div>
  );
}
