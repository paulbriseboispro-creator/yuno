/**
 * Plan de salle : « Dessiner / corriger la salle. » — l'éditeur 2D (src/vip/plan/PlanEditor.tsx).
 * Club et manager : le plan du club (le même pour la vente en ligne, les réservations et le service) ; une soirée peut
 * avoir son plan propre (sélecteur en pied d'éditeur). Organisateur : le plan de la soirée choisie dans l'en-tête
 * (organisateur sans club = tout est event-scopé).
 * Onglets « 2D » | « 3D » (réservation de table en 3D) seulement quand `useVip3dVisible()` : sinon la page est
 * exactement celle d'avant, sans onglets ni appel à la 3D.
 */
import { useMemo, useState } from 'react';
import { VipPageShell, VipLoadError, VipShellSkeleton } from '../shared/VipPageShell';
import { useVipCategories, type VipEventOption } from '../lib/hooks';
import { useVip3dVisible } from '../lib/flags';
import type { VipScope } from '../lib/types';
import { PlanTabs, usePlanTab } from '../plan3d/console/PlanTabs';
import { Vip3dTab } from '../plan3d/console/Vip3dTab';
import { useVip3dEditorGuard, type Vip3dEditorGuard } from '../plan3d/console/editorGuard';
import { PlanEditor } from './PlanEditor';
import { targetKey, useTargetPlan, type PlanTarget } from './usePlanData';
import { useT } from './format';

function eventLabel(e: VipEventOption, lang: string, t: (k: string, v?: Record<string, string | number>) => string) {
  const d = new Date(e.startAt).toLocaleDateString(lang === 'en' ? 'en-GB' : lang === 'es' ? 'es-ES' : 'fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  return t('vip.plan.target.event', { title: e.title, date: d });
}

function PlanWorkspace({ scope, events, eventId, vip3d = null }: { scope: VipScope; events: VipEventOption[]; eventId: string | null; vip3d?: Vip3dEditorGuard | null }) {
  const { t, language } = useT();
  const [clubTarget, setClubTarget] = useState<PlanTarget | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const target: PlanTarget | null = scope.venueId
    ? clubTarget ?? { kind: 'venue', venueId: scope.venueId }
    : eventId ? { kind: 'event', eventId } : null;

  const targets = useMemo(() => {
    const list: { target: PlanTarget; label: string }[] = [];
    if (scope.venueId) list.push({ target: { kind: 'venue', venueId: scope.venueId }, label: t('vip.plan.target.club') });
    // Appliquer un plan n'a de sens que pour une soirée à venir ou en cours (fin estimée 12 h après le début) ; la soirée
    // ouverte dans l'éditeur reste dans la liste même passée.
    const now = Date.now();
    const upcoming = events
      .filter((e) => e.id === eventId || Date.parse(e.startAt) + 12 * 3600e3 >= now)
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
    for (const e of upcoming) list.push({ target: { kind: 'event', eventId: e.id }, label: eventLabel(e, language, t) });
    return list;
  }, [scope.venueId, events, eventId, language, t]);

  const plan = useTargetPlan(target);
  const catEvent = scope.venueId ? null : eventId;
  const categories = useVipCategories(scope, catEvent);
  const label = targets.find((x) => target && targetKey(x.target) === targetKey(target))?.label ?? t('vip.plan.target.club');

  if (!target) return null;
  if (plan.isLoading || categories.isLoading) return <VipShellSkeleton />;
  if (plan.isError || categories.isError || !plan.data) return <VipLoadError onRetry={() => { plan.refetch(); categories.refetch(); }} />;

  return (
    <PlanEditor
      key={`${targetKey(target)}:${reloadKey}`}
      scope={scope}
      target={target}
      targetLabel={label}
      targets={targets}
      onTarget={scope.venueId ? setClubTarget : undefined}
      initial={plan.data}
      categories={(categories.data ?? []).filter((c) => c.is_active !== false)}
      events={events}
      eventId={eventId}
      onReload={() => { plan.refetch().then(() => setReloadKey((k) => k + 1)); }}
      vip3d={vip3d}
    />
  );
}

/** Onglets 2D / 3D. L'éditeur reste monté (caché) pendant l'onglet 3D : une modification en cours n'est jamais perdue. */
function PlanWithTabs({ scope, events, eventId }: { scope: VipScope; events: VipEventOption[]; eventId: string | null }) {
  const { tab, setTab, ask, clearAsk } = usePlanTab();
  const guard = useVip3dEditorGuard({ scope, eventId, enabled: true, onOpen3d: (a) => setTab('3d', { ask: a }) });
  return (
    <div className="space-y-4">
      <PlanTabs scope={scope} eventId={eventId} tab={tab} onTab={(x) => setTab(x)} />
      <div hidden={tab !== '2d'}>
        <PlanWorkspace scope={scope} events={events} eventId={eventId} vip3d={guard} />
      </div>
      {tab === '3d' && (
        <Vip3dTab scope={scope} events={events} eventId={eventId} onGoTo2d={() => setTab('2d')} askOnOpen={ask} onAskHandled={clearAsk} />
      )}
    </div>
  );
}

function PlanBody({ scope, events, eventId }: { scope: VipScope; events: VipEventOption[]; eventId: string | null }) {
  const show3d = useVip3dVisible();
  if (!show3d) return <PlanWorkspace scope={scope} events={events} eventId={eventId} />;
  return <PlanWithTabs scope={scope} events={events} eventId={eventId} />;
}

export default function PlanPage() {
  return (
    <VipPageShell page="plan" withEvent="organizer">
      {({ scope, events, eventId }) => <PlanBody scope={scope} events={events} eventId={scope.mode === 'organizer' ? eventId : null} />}
    </VipPageShell>
  );
}
