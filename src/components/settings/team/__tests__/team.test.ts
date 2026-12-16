import { describe, expect, it } from 'vitest';
import {
  MANAGER_RIGHT_KEYS, RIGHT_GROUPS, applyPreset, countGranted, emptyRights, grantableFrom, grantedKeys, matchingPreset,
  presetKeys, rightLabelKey, rightsFromRow, visibleRightKeys,
} from '../managerRights';
import { parseTeamErrorDetail, teamErrorKey, teamErrorText } from '../edge';
import { filterFromParams, filtersFor, formatLastAction, matchesFilter, matchesSearch, rightsCountText, sentAgo, shownRoles } from '../teamFilters';

const PAUSED = { drinks: false, marketing: false };
const ALL_LIVE = { drinks: true, marketing: true };

describe('droits d\'un manager', () => {
  it('range chaque colonne dans un seul groupe, et seulement les colonnes de la table', () => {
    const grouped = RIGHT_GROUPS.flatMap((g) => g.keys);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual([...MANAGER_RIGHT_KEYS].sort());
  });

  it('cache les droits en pause et les droits retirés', () => {
    const v = visibleRightKeys(PAUSED);
    expect(v).toHaveLength(15);
    for (const k of ['can_manage_menu', 'can_manage_crm', 'can_manage_loyalty', 'can_manage_promoters', 'can_manage_djs', 'can_view_hype', 'can_manage_organizations'] as const) {
      expect(v).not.toContain(k);
    }
    expect(v).toContain('can_manage_scarcity');
    expect(v).toContain('can_view_live');
    const all = visibleRightKeys(ALL_LIVE);
    expect(all).toHaveLength(21);
    expect(all).not.toContain('can_view_hype');
  });

  it('a un libellé distinct par droit', () => {
    const labels = MANAGER_RIGHT_KEYS.map(rightLabelKey);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('« Soirées » coche les sept droits du groupe Soirées', () => {
    const r = applyPreset(emptyRights(), 'nights', PAUSED);
    expect(countGranted(r, PAUSED)).toBe(7);
    expect(r.can_view_orders || r.can_view_finance || r.can_manage_staff).toBe(false);
  });

  it('« Tout sauf l\'argent » laisse finances, remboursements et factures décochés', () => {
    const r = applyPreset(emptyRights(), 'allButMoney', PAUSED);
    expect(r.can_view_finance || r.can_manage_refunds || r.can_manage_invoices).toBe(false);
    expect(countGranted(r, PAUSED)).toBe(12);
    expect(r.can_view_orders).toBe(true);
  });

  it('un préréglage ne touche jamais un droit masqué : sa valeur en base est gardée', () => {
    const start = { ...emptyRights(), can_manage_menu: true, can_view_hype: true, can_manage_loyalty: true };
    for (const p of ['nights', 'all'] as const) {
      const r = applyPreset(start, p, PAUSED);
      expect(r.can_manage_menu && r.can_view_hype && r.can_manage_loyalty).toBe(true);
      expect(r.can_manage_upsell || r.can_manage_organizations).toBe(false);
    }
    expect(countGranted(applyPreset(start, 'all', PAUSED), PAUSED)).toBe(15);
  });

  it('reconnaît un préréglage, sinon rend null', () => {
    for (const p of ['nights', 'allButMoney', 'all'] as const) {
      expect(matchingPreset(applyPreset(emptyRights(), p, PAUSED), PAUSED)).toBe(p);
    }
    const custom = { ...applyPreset(emptyRights(), 'nights', PAUSED), can_view_orders: true };
    expect(matchingPreset(custom, PAUSED)).toBeNull();
    expect(presetKeys('all', ALL_LIVE)).toContain('can_manage_upsell');
  });

  it('un manager ne coche que les droits qu\'il a', () => {
    const own = { ...emptyRights(), can_manage_events: true, can_view_orders: true, can_manage_staff: true };
    const g = grantableFrom(own)!;
    const r = applyPreset(emptyRights(), 'all', PAUSED, g);
    expect(grantedKeys(r, PAUSED).sort()).toEqual(['can_manage_events', 'can_manage_staff', 'can_view_orders'].sort());
    expect(matchingPreset(r, PAUSED, g)).toBe('all');
    // Un droit qu'il n'a pas, déjà coché par le propriétaire, reste tel quel.
    const kept = applyPreset({ ...emptyRights(), can_view_finance: true }, 'nights', PAUSED, g);
    expect(kept.can_view_finance).toBe(true);
    expect(grantableFrom(null)).toBeNull();
  });

  it('lit une ligne de la base en booléens francs', () => {
    const r = rightsFromRow({ can_manage_events: true, can_view_finance: null, id: 'x' });
    expect(r.can_manage_events).toBe(true);
    expect(r.can_view_finance).toBe(false);
    expect(rightsFromRow(null)).toEqual(emptyRights());
  });
});

describe('filtres de la page Équipe', () => {
  it('range les rôles par famille', () => {
    expect(matchesFilter(['bouncer'], 'door')).toBe(true);
    expect(matchesFilter(['scanner'], 'door')).toBe(true);
    expect(matchesFilter(['vip_host', 'cloakroom'], 'cloakroom')).toBe(true);
    expect(matchesFilter(['manager'], 'vip')).toBe(false);
    expect(matchesFilter(['editor'], 'team')).toBe(true);
    expect(matchesFilter(['editor'], 'staff')).toBe(false);
    expect(matchesFilter(['bouncer'], 'staff')).toBe(true);
  });

  it('cherche dans le nom et l\'e-mail, sans accents', () => {
    expect(matchesSearch({ name: 'Léa Roussel', email: 'l@x.fr' }, 'lea')).toBe(true);
    expect(matchesSearch({ name: 'Karim', email: 'karim@example.com' }, 'EXAMPLE')).toBe(true);
    expect(matchesSearch({ name: 'Karim', email: 'k@x.fr' }, 'julie')).toBe(false);
  });

  it('lit le filtre dans l\'adresse, anciens onglets organisateur compris', () => {
    expect(filterFromParams({ role: 'manager' }, 'venue')).toBe('manager');
    expect(filterFromParams({ role: 'team' }, 'venue')).toBe('all');
    expect(filterFromParams({ tab: 'team' }, 'venue')).toBe('all');
    expect(filterFromParams({ tab: 'team' }, 'organizer')).toBe('team');
    expect(filterFromParams({ tab: 'staff' }, 'organizer')).toBe('staff');
    expect(filterFromParams({ tab: 'team' }, 'organizer', false)).toBe('all');
    expect(filterFromParams({ role: 'door', tab: 'team' }, 'organizer')).toBe('door');
  });

  it('écrit la dernière action', () => {
    const now = new Date(2026, 11, 16, 15, 0);
    const w = { yesterday: 'hier', never: 'jamais' };
    expect(formatLastAction(null, 'fr-FR', w, now)).toBe('jamais');
    expect(formatLastAction(new Date(2026, 11, 15, 23, 40).toISOString(), 'fr-FR', w, now)).toBe('hier 23:40');
    expect(formatLastAction(new Date(2026, 11, 16, 2, 15).toISOString(), 'fr-FR', w, now)).toBe('02:15');
    expect(formatLastAction(new Date(2026, 10, 1).toISOString(), 'fr-FR', w, now)).toMatch(/1/);
  });
});

describe('corrections après revue', () => {
  const t = (k: string) => ({
    'team.sentToday': 'aujourd\'hui', 'team.sentDay': 'il y a {n} jour', 'team.sentDays': 'il y a {n} jours',
    'team.rights.countOne': '{n} droit sur {total}', 'team.rights.count': '{n} droits sur {total}',
  } as Record<string, string>)[k] ?? k;

  it('accorde les pluriels', () => {
    const now = new Date('2026-12-16T12:00:00Z').getTime();
    expect(sentAgo('2026-12-15T11:00:00Z', t, 'fr', now)).toBe('il y a 1 jour');
    expect(sentAgo('2026-12-13T11:00:00Z', t, 'fr', now)).toBe('il y a 3 jours');
    expect(sentAgo('2026-12-16T11:00:00Z', t, 'fr', now)).toBe('aujourd\'hui');
    expect(rightsCountText(1, 21, t, 'fr')).toBe('1 droit sur 21');
    expect(rightsCountText(8, 21, t, 'fr')).toBe('8 droits sur 21');
  });

  it('un compte Yuno CRM pur ne filtre que les managers', () => {
    expect(filtersFor('venue', true, true)).toEqual(['all', 'manager']);
    expect(filterFromParams({ role: 'door' }, 'venue', true, true)).toBe('all');
    expect(filterFromParams({ role: 'manager' }, 'venue', true, true)).toBe('manager');
    expect(filtersFor('venue')).toContain('door');
  });

  it('cache la pastille Barman tant que le pilier boissons est en pause', () => {
    expect(shownRoles(['barman', 'bouncer'], false)).toEqual(['bouncer']);
    expect(shownRoles(['barman'], false)).toEqual([]);
    expect(shownRoles(['barman'], true)).toEqual(['barman']);
  });
});

describe('refus du serveur', () => {
  const t = (k: string) => k;
  it('lit le pourquoi d\'un refus', () => {
    expect(parseTeamErrorDetail('self')).toEqual({ reason: 'self' });
    expect(parseTeamErrorDetail('rights', ['can_view_finance', 'id'])).toEqual({ rights: ['can_view_finance'] });
    expect(parseTeamErrorDetail('can_view_finance, can_manage_refunds').rights).toEqual(['can_view_finance', 'can_manage_refunds']);
    expect(parseTeamErrorDetail(undefined)).toEqual({});
  });

  it('écrit la phrase du code puis la précision', () => {
    expect(teamErrorKey('manager_cannot_remove')).toBe('team.err.cannotRemove');
    expect(teamErrorKey('ERROR: manager_cannot_grant')).toBe('team.err.cannotGrant');
    expect(teamErrorText(t, { key: 'team.err.cannotRemove', detail: { reason: 'self' } }, 'x')).toBe('team.err.cannotRemove team.err.detail.selfRemove');
    expect(teamErrorText(t, { key: 'team.err.cannotGrant', detail: { reason: 'self' } }, 'x')).toBe('team.err.cannotGrant team.err.detail.selfGrant');
    expect(teamErrorText(t, { message: 'boom' }, 'x')).toBe('boom');
    expect(teamErrorText(t, {}, 'x')).toBe('x');
  });
});
