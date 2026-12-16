import { describe, expect, it } from 'vitest';
import {
  forbiddenGrants,
  hasAnyRight,
  newlyGrantedRights,
  sanitizeManagerRights,
} from '../../../supabase/functions/_shared/team-rights';
import { planRoleRemoval, rolesToRemove, type StaffRole } from '../../../supabase/functions/_shared/team-removal';

describe('sanitizeManagerRights', () => {
  it('ne garde que les droits can_… booléens', () => {
    expect(sanitizeManagerRights({
      can_view_finance: true, can_manage_events: false, venue_id: 'autre-club', user_id: 'x', id: 'y',
      can_manage_staff: 'true', CAN_X: true,
    })).toEqual({ can_view_finance: true, can_manage_events: false });
  });
  it('rend un objet vide pour tout ce qui n’est pas un objet', () => {
    expect(sanitizeManagerRights(null)).toEqual({});
    expect(sanitizeManagerRights([true])).toEqual({});
    expect(sanitizeManagerRights('can_view_finance')).toEqual({});
  });
});

describe('newlyGrantedRights', () => {
  it('ne compte que ce qui passe à vrai', () => {
    expect(newlyGrantedRights(
      { can_view_finance: true, can_manage_events: true, can_manage_tables: false },
      { can_manage_events: true },
    )).toEqual(['can_view_finance']);
  });
  it('sans « avant », tout droit vrai est nouveau', () => {
    expect(newlyGrantedRights({ can_b: true, can_a: true })).toEqual(['can_a', 'can_b']);
  });
});

describe('forbiddenGrants', () => {
  const author = { can_manage_staff: true, can_manage_events: true, can_view_finance: false };
  it('refuse un droit que l’auteur n’a pas', () => {
    expect(forbiddenGrants({ can_view_finance: true, can_manage_events: true }, {}, author))
      .toEqual(['can_view_finance']);
  });
  it('accepte un droit que l’auteur a', () => {
    expect(forbiddenGrants({ can_manage_events: true, can_manage_staff: true }, null, author)).toEqual([]);
  });
  it('une réécriture identique d’un droit déjà tenu passe (UPSERT)', () => {
    expect(forbiddenGrants({ can_view_finance: true }, { can_view_finance: true }, author)).toEqual([]);
  });
  it('retirer un droit passe toujours', () => {
    expect(forbiddenGrants({ can_view_finance: false }, { can_view_finance: true }, author)).toEqual([]);
  });
  it('une clé hors droits ne compte pas', () => {
    expect(forbiddenGrants({ venue_id: 'autre', can_manage_events: true }, {}, author)).toEqual([]);
  });
});

describe('hasAnyRight', () => {
  it('vrai seulement avec au moins un droit vrai', () => {
    expect(hasAnyRight({ can_manage_events: true })).toBe(true);
    expect(hasAnyRight({ can_manage_events: false, venue_id: 'x' })).toBe(false);
    expect(hasAnyRight(null)).toBe(false);
  });
});

describe('planRoleRemoval', () => {
  const base = {
    heldRoles: [] as StaffRole[], requested: [] as StaffRole[], boundHere: true,
    otherManagerVenues: 0, orgStaffRoles: [] as string[], eventDoorActive: false,
  };
  it('retire tout rôle de staff du club, hôte VIP et vestiaire compris', () => {
    const all: StaffRole[] = ['vip_host', 'cloakroom', 'bouncer', 'barman'];
    expect(rolesToRemove({ ...base, heldRoles: all, requested: all }))
      .toEqual(['barman', 'bouncer', 'cloakroom', 'vip_host']);
  });
  it('garde le rôle manager seulement s’il a des droits dans un autre club', () => {
    const m: StaffRole[] = ['manager'];
    expect(planRoleRemoval({ ...base, heldRoles: m, requested: m, otherManagerVenues: 1 }))
      .toEqual({ remove: [], keptElsewhere: ['manager'] });
    expect(rolesToRemove({ ...base, heldRoles: m, requested: m })).toEqual(['manager']);
    // profil rattaché ailleurs sans droits ailleurs : le rôle part (M1)
    expect(rolesToRemove({ ...base, heldRoles: m, requested: m, boundHere: false })).toEqual(['manager']);
  });
  it('garde un rôle de porte encore porté par une organisation', () => {
    const r: StaffRole[] = ['bouncer', 'vip_host'];
    expect(planRoleRemoval({ ...base, heldRoles: r, requested: r, orgStaffRoles: ['bouncer', 'vip_host'] }))
      .toEqual({ remove: ['vip_host'], keptElsewhere: ['bouncer'] });
  });
  it('garde le rôle videur d’une porte de soirée en cours (I4)', () => {
    const r: StaffRole[] = ['bouncer'];
    expect(rolesToRemove({ ...base, heldRoles: r, requested: r, eventDoorActive: true })).toEqual([]);
    expect(rolesToRemove({ ...base, heldRoles: r, requested: r, eventDoorActive: false })).toEqual(['bouncer']);
  });
  it('rôle par rôle : ne touche que les rôles demandés', () => {
    expect(rolesToRemove({ ...base, heldRoles: ['bouncer', 'barman'], requested: ['barman'] })).toEqual(['barman']);
  });
  it('profil non rattaché ici : aucun rôle de porte touché', () => {
    expect(rolesToRemove({ ...base, heldRoles: ['bouncer', 'manager'], requested: ['bouncer', 'manager'], boundHere: false }))
      .toEqual(['manager']);
  });
  it('un rôle demandé mais pas tenu ne fait rien', () => {
    expect(rolesToRemove({ ...base, heldRoles: ['bouncer'], requested: ['barman'] })).toEqual([]);
  });
});
