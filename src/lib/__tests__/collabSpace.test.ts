import { describe, expect, it } from 'vitest';
import { buildTodo, iHandle, myOpenTodo, nightTurn, partnerOpenTodo, type NightSpaceModel } from '@/components/collab-space/model';

const base: NightSpaceModel = {
  eventId: 'e', title: 'T', startAt: '2026-12-13T22:30:00Z', endAt: '2026-12-14T05:00:00Z', place: 'P', isPublic: true,
  me: { side: 'organizer', name: 'Amoris', access: 'console' },
  partner: { side: 'venue', name: 'Casanova', access: 'console' },
  creator: 'me', holders: { operations: 'partner', promotion: 'me' }, receiver: 'me', phase: 'selling', daysToNight: 13,
  sales: { tickets: { count: 0, revenue: 0, today: 0 }, tables: { count: 0, revenue: 0, today: 0 }, guestlist: { count: 0, today: 0 }, expected: 0 },
  readiness: { ticketsOnSale: 2, ticketsTotal: 2, tablePacks: 0, tableZonesOnPlan: false, doorStaff: 0, pageComplete: true, lineupCount: 1, links: 0, promoCodes: 0, receiverStripeReady: true, tablesOnSite: false },
  advanced: { yunoContract: false, tiered: false, transfers: 0, otherOrgs: [] }, unread: 0,
};

describe('espace de collaboration v3', () => {
  it('le créateur garde la main sur tout, le partenaire seulement sur sa part', () => {
    expect(iHandle(base, 'operations')).toBe(true);
    const club: NightSpaceModel = { ...base, creator: 'partner', holders: { operations: 'me', promotion: 'partner' } };
    expect(iHandle(club, 'operations')).toBe(true);
    expect(iHandle(club, 'promotion')).toBe(false);
  });
  it('chaque chose à faire va à qui tient son ensemble, le compte bancaire à qui reçoit', () => {
    const t = buildTodo({ ...base, receiver: 'partner', readiness: { ...base.readiness, receiverStripeReady: false } });
    expect(t.find((i) => i.key === 'stripe')?.owner).toBe('partner');
    expect(t.find((i) => i.key === 'tables')?.owner).toBe('partner');
    expect(t.find((i) => i.key === 'links')?.owner).toBe('me');
  });
  it('la pastille du hub dit à qui c’est le tour', () => {
    expect(myOpenTodo(base).map((i) => i.key)).toEqual(['links']);
    expect(nightTurn(base)).toBe('me');
    const done = { ...base, readiness: { ...base.readiness, links: 2 } };
    expect(partnerOpenTodo(done).length).toBeGreaterThan(0);
    expect(nightTurn(done)).toBe('partner');
    expect(nightTurn({ ...done, readiness: { ...done.readiness, tablePacks: 2, tableZonesOnPlan: true, doorStaff: 3 } })).toBe('ready');
    expect(nightTurn({ ...base, phase: 'after' })).toBe('done');
  });

  it('« les deux » : une tâche revient à qui la fait d’habitude, jamais aux deux à la fois', () => {
    const both = { ...base, holders: { operations: 'both', promotion: 'both' } } as NightSpaceModel;
    const org = buildTodo(both);
    const club = buildTodo({ ...both, me: base.partner, partner: base.me, creator: 'partner' });
    const owner = (t: ReturnType<typeof buildTodo>, k: string) => t.find((i) => i.key === k)?.owner;
    expect(owner(org, 'tables')).toBe('partner');
    expect(owner(club, 'tables')).toBe('me');
    expect(owner(org, 'links')).toBe('me');
    expect(owner(club, 'links')).toBe('partner');
  });
  it('ce que la base ne dit pas (liens de l’autre, équipe de porte) ne devient pas une tâche', () => {
    const t = buildTodo({ ...base, readiness: { ...base.readiness, links: null, doorStaff: null } });
    expect(t.some((i) => i.key === 'links' || i.key === 'door')).toBe(false);
  });
});
