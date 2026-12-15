/**
 * L'entrée « VIP » vit dans le groupe Événements (Soirées chez l'organisateur), juste après Guest List, avec ses six
 * pages en sous-entrées (décision de Paul du 15/12). Plus de groupe « VIP » à part.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { buildNavGroups, type SidebarNavGroup, type SidebarNavItem } from '@/components/app-shared';
import { buildOrgNavGroups, filterNavGroups } from '@/components/org-sidebar';
import { capabilitiesFor } from '@/hooks/useActingOrganizer';
import { activeNavSubItem, matchesNavPath } from '@/lib/navMatch';
import { VIP_PAGES, vipHref } from '@/vip/lib/routes';
import { buildVipNavItem } from '@/vip/shared/vipNav';

const t = (key: string) => key;
const tt = (fr: string) => fr;
const SUB_KEYS = VIP_PAGES.map((p) => p.navKey);

function vipEntry(groups: SidebarNavGroup[]): { group: SidebarNavGroup; index: number; item: SidebarNavItem } {
  for (const group of groups) {
    const index = group.items.findIndex((i) => i.title === 'sidebar.group.vip');
    if (index >= 0) return { group, index, item: group.items[index] };
  }
  throw new Error('entrée VIP introuvable');
}

function allLeaves(groups: SidebarNavGroup[]): SidebarNavItem[] {
  return groups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.subItems ?? [])]));
}

const CASES = [
  { name: 'club', prefix: '/owner' as const, groups: buildNavGroups(t, true, true, true, true), eventsLabel: 'sidebar.group.events', guestTitle: 'sidebar.guestList' },
  { name: 'organisateur', prefix: '/organizer-app' as const, groups: buildOrgNavGroups(tt, t, true, true, true, true), eventsLabel: 'Soirées', guestTitle: 'Guest List' },
];

describe.each(CASES)('menu VIP — $name', ({ prefix, groups, eventsLabel, guestTitle }) => {
  it("n'a plus de groupe « VIP » à part", () => {
    expect(groups.map((g) => g.label)).not.toContain('sidebar.group.vip');
  });

  it('range VIP dans Événements, juste après Guest List', () => {
    const { group, index } = vipEntry(groups);
    expect(group.label).toBe(eventsLabel);
    expect(group.items[index - 1].title).toBe(guestTitle);
  });

  it('a les six pages en sous-entrées, dans leur ordre, la Vue d\'ensemble par défaut', () => {
    const { item } = vipEntry(groups);
    expect(item.path).toBe(`${prefix}/vip`);
    expect(item.exact).toBeFalsy();
    expect(item.subItems?.map((s) => s.title)).toEqual(SUB_KEYS);
    expect(item.subItems?.map((s) => s.path)).toEqual(VIP_PAGES.map((p) => vipHref(prefix, p.page)));
    expect(item.subItems?.filter((s) => s.isDefault).map((s) => s.title)).toEqual(['sidebar.vip.home']);
    expect(item.subItems?.[0].exact).toBe(true);
  });

  it('chaque route VIP déplie la section et allume SA ligne, et une seule', () => {
    const { item } = vipEntry(groups);
    for (const p of VIP_PAGES) {
      const loc = { pathname: vipHref(prefix, p.page), search: '?event=abc' };
      expect(matchesNavPath(loc, item)).toBe(true); // section ouverte
      expect(activeNavSubItem(loc, item)?.title).toBe(p.navKey);
      // Aucune autre entrée du menu ne s'allume sur cette route.
      const others = allLeaves(groups).filter((i) => i !== item && !item.subItems?.includes(i) && !i.subItems?.length);
      expect(others.filter((i) => matchesNavPath(loc, i)).map((i) => i.title)).toEqual([]);
    }
  });
});

describe('menu VIP — droits organisateur', () => {
  const groups = buildOrgNavGroups(tt, t, true, true, true, true);
  it('un scanneur ne voit pas le VIP', () => {
    const filtered = filterNavGroups(groups, capabilitiesFor('scanner'));
    expect(allLeaves(filtered).some((i) => i.path?.startsWith('/organizer-app/vip'))).toBe(false);
  });
  it('un éditeur voit les six pages', () => {
    const { item } = vipEntry(filterNavGroups(groups, capabilitiesFor('editor')));
    expect(item.subItems).toHaveLength(6);
  });
});

describe('menu VIP — compte sans la refonte', () => {
  it("n'a pas d'entrée VIP", () => {
    expect(allLeaves(buildNavGroups(t, true, true, true, false)).some((i) => i.title === 'sidebar.group.vip')).toBe(false);
  });
  it('la pastille « Nouveau » se pose sur l\'entrée en aperçu', () => {
    expect(buildVipNavItem(t, '/owner', { preview: true }).badge).toBe('sidebar.vip.newBadge');
    expect(buildVipNavItem(t, '/owner').badge).toBeUndefined();
  });
});
