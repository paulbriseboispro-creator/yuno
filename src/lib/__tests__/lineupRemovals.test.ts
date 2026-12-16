import { describe, expect, it, vi } from 'vitest';

const deleteResult = vi.hoisted(() => ({ value: { data: [{ id: 'row' }], error: null } as { data: unknown; error: { message: string } | null } }));
vi.mock('@/integrations/supabase/client', () => {
  const chain: Record<string, unknown> = {};
  chain.delete = () => chain;
  chain.eq = () => chain;
  chain.select = () => Promise.resolve(deleteResult.value);
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ error: null }) } };
});

import { planLineupRemovals, saveLineupRemovals } from '@/lib/lineupRemovals';
import type { LineupEntry } from '@/lib/djLineup';

const c = (djId: string): LineupEntry => ({ djId, djUserId: null, name: djId, imageUrl: null, status: 'confirmed' });
const p = (djId: string, requestId: string): LineupEntry => ({
  djId, djUserId: `u-${djId}`, name: djId, imageUrl: null, status: 'pending', requestId,
});

describe('planLineupRemovals', () => {
  it('n’écrit rien quand rien n’a été retiré', () => {
    const initial = [c('a'), c('b'), p('x', 'r1')];
    const plan = planLineupRemovals(initial, [...initial]);
    expect(plan.removeDjIds).toEqual([]);
    expect(plan.cancelRequestIds).toEqual([]);
    expect(plan.keptConfirmedIds).toEqual(['a', 'b']);
  });

  it('ne vise que la ligne retirée', () => {
    const plan = planLineupRemovals([c('a'), c('b')], [c('b')]);
    expect(plan.removeDjIds).toEqual(['a']);
    expect(plan.keptConfirmedIds).toEqual(['b']);
  });

  it('annule seulement la demande retirée', () => {
    const plan = planLineupRemovals([p('x', 'r1'), p('y', 'r2')], [p('y', 'r2')]);
    expect(plan.cancelRequestIds).toEqual(['r1']);
    expect(plan.removeDjIds).toEqual([]);
  });

  it('ignore toute entrée qui n’était pas là à l’ouverture (jamais d’ajout)', () => {
    const extra: LineupEntry = { ...c('z'), status: 'draft_direct' };
    const plan = planLineupRemovals([c('a')], [c('a'), extra, c('new')]);
    expect(plan.removeDjIds).toEqual([]);
    expect(plan.keptConfirmedIds).toEqual(['a']);
  });

  it('formulaire vide à l’ouverture : aucune écriture', () => {
    const plan = planLineupRemovals([], []);
    expect(plan).toEqual({ removeDjIds: [], cancelRequestIds: [], removed: [], keptConfirmedIds: [] });
  });
});

describe('saveLineupRemovals', () => {
  const run = () => saveLineupRemovals({ eventId: 'e', initialEntries: [c('a'), c('b')], entries: [c('b')] });

  it('suppression effective : le DJ n’est plus à l’affiche, aucune erreur', async () => {
    deleteResult.value = { data: [{ id: 'row' }], error: null };
    const r = await run();
    expect(r.errors).toEqual([]);
    expect(r.directIds).toEqual(['b']);
  });

  it('0 ligne supprimée (RLS) = échec, le DJ reste à l’affiche', async () => {
    deleteResult.value = { data: [], error: null };
    const r = await run();
    expect(r.errors).toHaveLength(1);
    expect(r.directIds).toEqual(['b', 'a']);
  });

  it('erreur Supabase = échec, le DJ reste à l’affiche', async () => {
    deleteResult.value = { data: null, error: { message: 'boom' } };
    const r = await run();
    expect(r.errors[0].message).toBe('boom');
    expect(r.directIds).toContain('a');
  });
});
