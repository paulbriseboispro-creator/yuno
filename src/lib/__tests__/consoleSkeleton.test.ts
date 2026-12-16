import { describe, expect, it } from 'vitest';
import { consoleShellFor, consoleSkeletonVariant, isConsoleClubHome } from '../consoleSkeleton';

describe('consoleSkeletonVariant', () => {
  const cases: Array<[string, string]> = [
    ['/owner', 'stats'],
    ['/owner/dashboard', 'stats'],
    ['/organizer-app', 'stats'],
    ['/manager/', 'stats'],
    ['/owner/analyses/traffic', 'stats'],
    ['/organizer-app/accounting', 'stats'],
    ['/owner/orders', 'list'],
    ['/organizer-app/invoices', 'list'],
    ['/owner/clients', 'list'],
    ['/owner/clients/segments', 'list'],
    ['/owner/clients/imports', 'list'],
    ['/owner/campaigns/automations', 'list'],
    ['/owner/events', 'list'],
    ['/owner/venue', 'form'],
    ['/organizer-app/profile', 'form'],
    ['/owner/settings/notifications', 'form'],
    ['/owner/events/new', 'form'],
    ['/owner/events/abc/edit', 'form'],
    ['/owner/events/7f3c', 'detail'],
    ['/organizer-app/coorg/7f3c', 'detail'],
    ['/owner/clients/jane@example.com', 'detail'],
    ['/owner/tables', 'generic'],
    ['/owner/ticketing', 'generic'],
  ];
  it.each(cases)('%s → %s', (path, want) => {
    expect(consoleSkeletonVariant(path)).toBe(want);
  });
});

describe('consoleShellFor', () => {
  it("prend l'en-tête du layout Organisateur / Agence / Affilié", () => {
    expect(consoleShellFor('/organizer-app/orders')).toBe('org');
    expect(consoleShellFor('/agency-app')).toBe('org');
    expect(consoleShellFor('/affiliate/venues')).toBe('org');
    expect(consoleShellFor('/affiliate-event/x')).toBe('owner');
    expect(consoleShellFor('/owner/orders')).toBe('owner');
    expect(consoleShellFor('/manager/orders')).toBe('owner');
  });
});

describe('isConsoleClubHome', () => {
  it("ne vaut que pour l'accueil de la Console Club", () => {
    expect(isConsoleClubHome('/owner')).toBe(true);
    expect(isConsoleClubHome('/owner/dashboard')).toBe(true);
    expect(isConsoleClubHome('/owner/orders')).toBe(false);
    expect(isConsoleClubHome('/organizer-app')).toBe(false);
  });
});
