import { describe, expect, it } from 'vitest';
import {
  clubEmailInviteRules, defaultHandles, emailInviteKinds, partnerAsksMoney, simplePrincipalTerms, simpleResponsibilities,
} from '../collabInvite';

describe('parcours v3 : ce que le partenaire gère', () => {
  it('par défaut le club a les Opérations, l’organisateur l’autre ensemble', () => {
    expect(defaultHandles('organizer')).toEqual({ operations: true, design: false });
    expect(defaultHandles('venue')).toEqual({ operations: false, design: true });
  });
  it('coché = les deux, décoché = le créateur seul (il garde la main sur tout)', () => {
    expect(simpleResponsibilities('organizer', { operations: true, design: false })).toEqual({ operations: 'both', design: 'organizer' });
    expect(simpleResponsibilities('venue', { operations: false, design: true })).toEqual({ operations: 'venue', design: 'both' });
    expect(simpleResponsibilities('venue', { operations: false, design: false })).toEqual({ operations: 'venue', design: 'venue' });
  });
});

describe('parcours v3 : qui reçoit l’argent', () => {
  it('le créateur reçoit billets ET tables par défaut, sans contrat', () => {
    const t = simplePrincipalTerms({ lead: 'organizer', moneyTo: 'creator', handles: defaultHandles('organizer') });
    expect(t).toMatchObject({ mode: 'co_event', agreement: 'external', tickets: 'organizer', tables: 'organizer' });
    expect(t.rules).toBeUndefined();
  });
  it('« le partenaire reçoit » donne les deux piliers à l’autre partie, dans les deux sens', () => {
    expect(simplePrincipalTerms({ lead: 'organizer', moneyTo: 'partner', handles: defaultHandles('organizer') }))
      .toMatchObject({ tickets: 'venue', tables: 'venue' });
    expect(simplePrincipalTerms({ lead: 'venue', moneyTo: 'partner', handles: defaultHandles('venue') }))
      .toMatchObject({ tickets: 'organizer', tables: 'organizer' });
    expect(simplePrincipalTerms({ lead: 'venue', moneyTo: 'creator', handles: defaultHandles('venue') }))
      .toMatchObject({ tickets: 'venue', tables: 'venue' });
  });
  it('un club par email reçoit le partage 100/0 et la répartition', () => {
    const rules = clubEmailInviteRules(simplePrincipalTerms({ lead: 'organizer', moneyTo: 'creator', handles: defaultHandles('organizer') }));
    expect(rules).toMatchObject({
      agreement: 'external', event_mode: 'co_event',
      tickets: { organizer_pct: 100, venue_pct: 0 }, tables: { organizer_pct: 100, venue_pct: 0 },
      responsibilities: { operations: 'both', design: 'organizer' },
    });
  });
  it('un espace invité ne pose aucune question d’argent', () => {
    expect(partnerAsksMoney({ role: 'guest' })).toBe(false);
    expect(partnerAsksMoney({ role: 'principal' })).toBe(true);
    expect(partnerAsksMoney(null)).toBe(false);
  });
});

describe('parcours v3 : partenaire hors Yuno', () => {
  it('soirée publique d’organisation : compte complet et espace invité', () => {
    expect(emailInviteKinds('organizer', { lead: 'organizer', principalOpen: true, hostOpen: true })).toEqual({ full: true, guest: true });
  });
  it('soirée de club : l’organisateur hors Yuno a aussi les deux', () => {
    expect(emailInviteKinds('venue', { lead: 'venue', principalOpen: true })).toEqual({ full: true, guest: true });
  });
  it('soirée privée : plus de compte complet', () => {
    expect(emailInviteKinds('organizer', { lead: 'organizer', principalOpen: false, hostOpen: true })).toEqual({ full: false, guest: true });
  });
});
