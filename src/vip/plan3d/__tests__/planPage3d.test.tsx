/**
 * Non-régression du lot C : interrupteur 3D ÉTEINT pour ce compte (`useVip3dVisible()` faux), la page Plan de salle
 * est exactement celle d'avant : pas d'onglets, pas d'onglet 3D, aucun appel à la 3D, et l'éditeur ne reçoit pas de
 * garde 3D. Allumé : les onglets « 2D » | « 3D » apparaissent et l'éditeur reçoit la garde.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  visible: false,
  editorProps: [] as Record<string, unknown>[],
  stateCalls: 0,
}));

vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: async () => ({ data: null, error: null }) } }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (k: string) => k, language: 'fr' }), useLocaleSection: () => true }));
vi.mock('../../lib/flags', () => ({ useVip3dVisible: () => h.visible }));
vi.mock('../../shared/VipPageShell', () => ({
  VipPageShell: ({ children }: { children: (ctx: unknown) => React.ReactNode }) => (
    <div data-shell>{children({ scope: { mode: 'venue', prefix: '/owner', venueId: 'club-1', organizerUserId: null, loading: false }, events: [], eventId: null, setEventId: () => {} })}</div>
  ),
  VipLoadError: () => <div data-load-error />,
  VipShellSkeleton: () => <div data-skeleton />,
  VipEmptyState: () => <div data-empty />,
}));
vi.mock('../../lib/hooks', () => ({ useVipCategories: () => ({ isLoading: false, isError: false, data: [] }) }));
vi.mock('../../plan/usePlanData', () => ({
  targetKey: (t: { kind: string; venueId?: string; eventId?: string } | null) => (t ? `${t.kind}:${t.venueId ?? t.eventId}` : 'none'),
  useTargetPlan: () => ({ isLoading: false, isError: false, data: { row: null, inherited: null }, refetch: async () => ({}) }),
  useSavedPlans: () => ({ data: [] }),
}));
vi.mock('../../plan/PlanEditor', () => ({
  PlanEditor: (props: Record<string, unknown>) => { h.editorProps.push(props); return <div data-editor />; },
}));
vi.mock('../console/data', () => ({
  useVip3dState: () => { h.stateCalls += 1; return { isLoading: false, isError: false, data: null, refetch: async () => ({}) }; },
  useInvalidateVip3d: () => () => {},
  useVip3dStats: () => ({ data: null }),
  useEventTableSplit: () => ({ data: null }),
  useVip3dExample: () => ({ data: null }),
  packageAsEventVip3d: () => null,
  toVip3dUiError: (e: unknown) => e,
}));

import PlanPage from '../../plan/PlanPage';

function render(url = '/owner/vip/plan') {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[url]}><PlanPage /></MemoryRouter>);
}

describe('Plan de salle et interrupteur 3D', () => {
  beforeEach(() => { h.editorProps = []; h.stateCalls = 0; });

  it('éteint : la page d\'avant, sans onglets, sans appel 3D, éditeur sans garde', () => {
    h.visible = false;
    const html = render('/owner/vip/plan?tab=3d');
    expect(html).toContain('data-editor');
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('hidden');
    expect(h.stateCalls).toBe(0);
    expect(h.editorProps).toHaveLength(1);
    expect(h.editorProps[0].vip3d ?? null).toBeNull();
  });

  it('allumé : onglets 2D | 3D, éditeur monté avec la garde 3D', () => {
    h.visible = true;
    const html = render('/owner/vip/plan');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('data-editor');
    expect(h.stateCalls).toBeGreaterThan(0);
    expect(h.editorProps.at(-1)?.vip3d).toBeTruthy();
  });

  it('allumé, ?tab=3d : l\'onglet 3D est ouvert et l\'éditeur reste monté, caché (rien n\'est perdu)', () => {
    h.visible = true;
    const html = render('/owner/vip/plan?tab=3d');
    expect(html).toMatch(/aria-selected="true"[^>]*>vip\.plan3d\.tab\.3d/);
    expect(html).toContain('data-editor');
    expect(html).toMatch(/<div hidden=""><div data-editor/);
  });
});
