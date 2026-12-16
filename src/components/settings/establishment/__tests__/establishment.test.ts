import { describe, expect, it } from 'vitest';
import {
  descriptionExcerpt, splitVenueRow, venuePublicPayload, venueLegalPayload,
  orgPublicPayload, orgLegalPayload, isValidRna, normalizeRna, isPublicProfileComplete,
  coverObjectPosition, CLIENT_COVER_RATIO, CLIENT_LOGO, descriptionBlocksSave, DESCRIPTION_MAX,
} from '../fields';
import { orphanPaths, storagePathFromPublicUrl } from '../orphanUploads';
import { goLiveState, upcomingTicketedEventIds, featuredEvent, saleSummary, openOnEvent, type GoLiveEventRow, type SaleFacts } from '../goLive';
import { aiConnectionsView, aiSpaceKey } from '../../ai/connections';
import type { McpConnection } from '@/lib/mcp';

describe('descriptionExcerpt', () => {
  it('garde un texte court tel quel', () => {
    expect(descriptionExcerpt('  Trois salles,  une terrasse. ')).toBe('Trois salles, une terrasse.');
  });
  it('coupe au mot et ajoute …', () => {
    const out = descriptionExcerpt('Trois salles une terrasse une programmation house et disco ouvert du jeudi au samedi', 40);
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(41);
    expect(out).toBe('Trois salles une terrasse une…');
  });
  it('vide pour null', () => {
    expect(descriptionExcerpt(null)).toBe('');
  });
});

describe('club : découpage et écritures', () => {
  const row = {
    name: 'Le Casanova', logo_url: 'l', cover_url: 'c', cover_position: { x: 30, y: 140 },
    description: 'd', music_genre: 'House', min_age: 18, instagram_url: '', facebook_url: null,
    tiktok_url: null, twitter_url: null, whatsapp_number: null, address: '12 rue', city: 'Amiens',
    legal_name: 'SAS', siret: '1', vat_number: null, legal_address: null,
  };
  it('range chaque champ dans sa sous-page', () => {
    const { pub, legal } = splitVenueRow(row, null);
    expect(pub.coverPosition).toEqual({ x: 30, y: 100 });
    expect(pub.minAge).toBe(18);
    expect(legal.city).toBe('Amiens');
    expect(legal.invoicePrefix).toBe('FAC');
    expect('city' in pub).toBe(false);
    expect('description' in legal).toBe(false);
  });
  it("n'écrit le nom que s'il a changé, jamais short_description", () => {
    const { pub } = splitVenueRow(row, 'ABC');
    const same = venuePublicPayload(pub, 'Le Casanova');
    expect('name' in same).toBe(false);
    expect('short_description' in same).toBe(false);
    expect(same.instagram_url).toBeNull();
    const renamed = venuePublicPayload({ ...pub, name: ' Casa ' }, 'Le Casanova');
    expect(renamed.name).toBe('Casa');
  });
  it('écrit adresse, coordonnées et préfixe en capitales', () => {
    const { legal } = splitVenueRow(row, 'fac');
    const p = venueLegalPayload({ ...legal, invoicePrefix: 'abc' }, { lat: 1, lng: 2 });
    expect(p).toMatchObject({ address: '12 rue', city: 'Amiens', latitude: 1, longitude: 2, invoice_prefix: 'ABC', vat_number: null });
  });
});

describe('organisateur : écritures', () => {
  it('pose la date d’attestation au premier allumage', () => {
    const base = { displayName: ' Asso ', avatarUrl: '', coverUrl: '', bio: '', instagramUrl: '', websiteUrl: '', isPublic: true, canSellAlcohol: true, canSellAlcoholConfirmedAt: null };
    expect(orgPublicPayload(base, 'NOW').can_sell_alcohol_confirmed_at).toBe('NOW');
    expect(orgPublicPayload({ ...base, canSellAlcohol: false }, 'NOW').can_sell_alcohol_confirmed_at).toBeNull();
    expect(orgPublicPayload(base, 'NOW').display_name).toBe('Asso');
  });
  it("n'écrit pas l'identité légale si elle n'a pas été lue", () => {
    const f = { city: 'Paris', legalName: 'X', legalAddress: '', siret: '', rnaNumber: 'w 801234567', vatNumber: '', vatRegime: '' as const, billingEmail: '' };
    expect(orgLegalPayload(f, true)).toMatchObject({ city: 'Paris', legal_name: 'X', rna_number: 'W801234567', vat_regime: null });
    expect(orgLegalPayload(f, false)).toEqual({ city: 'Paris' });
  });
  it('valide le N° RNA', () => {
    expect(isValidRna('')).toBe(true);
    expect(isValidRna('W801234567')).toBe(true);
    expect(isValidRna('W80123')).toBe(false);
    expect(normalizeRna(' w 801 234 567')).toBe('W801234567');
  });
});

describe('profil public rempli', () => {
  it('exige logo, bannière, ville et description', () => {
    expect(isPublicProfileComplete({ logoUrl: 'l', coverUrl: 'c', city: 'A', description: 'd' })).toBe(true);
    expect(isPublicProfileComplete({ logoUrl: 'l', coverUrl: '', city: 'A', description: 'd' })).toBe(false);
    expect(isPublicProfileComplete({ logoUrl: 'l', coverUrl: 'c', city: ' ', description: 'd' })).toBe(false);
  });
});

describe('frise de mise en ligne', () => {
  const all = { loading: false, profileComplete: true, hasEvent: true, saleOpen: true, paymentsReady: true };
  it('disparaît en ligne quand tout est fait', () => {
    expect(goLiveState({ ...all, live: true }).visible).toBe(false);
  });
  it('reste affichée en ligne avec une étape manquante', () => {
    const s = goLiveState({ ...all, live: true, paymentsReady: false });
    expect(s.visible).toBe(true);
    expect(s.remaining).toBe(1);
    expect(s.canSell).toBe(false);
    expect(s.next).toBe('payments');
  });
  it('reste affichée tant que la page est cachée, même tout fait', () => {
    expect(goLiveState({ ...all, live: false }).visible).toBe(true);
  });
  it('ne montre rien pendant le chargement ou pour un club décommissionné', () => {
    expect(goLiveState({ ...all, live: false, loading: true }).visible).toBe(false);
    expect(goLiveState({ ...all, live: false, decommissioned: true }).visible).toBe(false);
  });
  it('ordonne les étapes', () => {
    expect(goLiveState({ ...all, live: false, profileComplete: false, saleOpen: false }).steps.map((s) => s.key))
      .toEqual(['profile', 'event', 'sale', 'payments']);
  });
  it('lecture en échec : « impossible à vérifier », jamais « à faire » ni « fait »', () => {
    const s = goLiveState({ ...all, live: true, hasEvent: null, saleOpen: null });
    expect(s.steps.map((x) => x.status)).toEqual(['done', 'unknown', 'unknown', 'done']);
    expect(s.remaining).toBe(0);
    expect(s.unknown).toBe(2);
    expect(s.next).toBeNull();
    expect(s.visible).toBe(true); // en ligne mais rien ne prouve que tout est fait
    expect(s.canSell).toBe(false);
  });
  it('paiements non vérifiables : la vente ne se dit pas ouverte', () => {
    const s = goLiveState({ ...all, live: false, paymentsReady: null });
    expect(s.steps[3].status).toBe('unknown');
    expect(s.canSell).toBe(false);
    expect(s.remaining).toBe(0);
  });

  const now = Date.parse('2026-12-16T12:00:00Z');
  const ev = (id: string, start: string, extra: Partial<GoLiveEventRow> = {}): GoLiveEventRow => ({
    id, title: id, start_at: start, end_at: null, ticketing_enabled: true, cancelled_at: null, status: 'active', ...extra,
  });
  it('billetterie : soirée à venir, billetterie allumée, non annulée', () => {
    const rows = [
      ev('past', '2026-12-01T22:00:00Z'),
      ev('soon', '2026-12-20T22:00:00Z'),
      ev('off', '2026-12-21T22:00:00Z', { ticketing_enabled: false }),
      ev('cancel', '2026-12-22T22:00:00Z', { cancelled_at: '2026-12-10T00:00:00Z' }),
      ev('tonight', '2026-12-16T05:00:00Z'), // commencée, finit à 13 h (repli + 8 h)
    ];
    expect(upcomingTicketedEventIds(rows, now)).toEqual(['soon', 'tonight']);
  });
  const none: SaleFacts = { ticketEventIds: [], guestListEventIds: [], packEventIds: [], packVenueIds: [] };
  it('vente : billets, guest list ou tables suffisent ; « Complet » ne ferme rien', () => {
    const rows = [
      ev('past', '2026-12-01T22:00:00Z', { tables_enabled: true, venue_id: 'v1' }),
      ev('a', '2026-12-20T22:00:00Z', { ticketing_enabled: false, tables_enabled: true, venue_id: 'v1' }),
      ev('b', '2026-12-27T22:00:00Z', { ticketing_enabled: false }),
    ];
    expect(saleSummary(rows, none, now)).toEqual({ open: [], eventId: 'a' });
    expect(saleSummary(rows, { ...none, guestListEventIds: ['b'] }, now)).toEqual({ open: ['guestList'], eventId: 'b' });
    // Formule du club : sert toutes ses dates où les tables sont allumées.
    expect(saleSummary(rows, { ...none, packVenueIds: ['v1'] }, now)).toEqual({ open: ['tables'], eventId: 'a' });
    // Billet visible mais billetterie éteinte : pas en vente.
    expect(openOnEvent(rows[2], { ...none, ticketEventIds: ['b'] })).toEqual([]);
    expect(openOnEvent(ev('c', '2026-12-28T22:00:00Z'), { ...none, ticketEventIds: ['c'], guestListEventIds: ['c'] })).toEqual(['tickets', 'guestList']);
    // Une soirée passée ne compte pas.
    expect(saleSummary([rows[0]], { ...none, packVenueIds: ['v1'] }, now).open).toEqual([]);
  });
  it('nomme la prochaine soirée, sinon la plus récente', () => {
    expect(featuredEvent([ev('a', '2026-12-01T22:00:00Z'), ev('b', '2026-12-30T22:00:00Z'), ev('c', '2026-12-20T22:00:00Z')], now)?.id).toBe('c');
    expect(featuredEvent([ev('a', '2026-11-01T22:00:00Z'), ev('b', '2026-12-01T22:00:00Z')], now)?.id).toBe('b');
    expect(featuredEvent([], now)).toBeNull();
  });
});

describe('assistants IA : connexions', () => {
  const c = (over: Partial<McpConnection>): McpConnection => ({
    id: Math.random().toString(36), client_name: 'Claude', level: 'analytics', created_at: '2026-12-01T00:00:00Z',
    last_used_at: null, calls_count: 3, revoked_at: null, revoked_reason: null, mine: true, person: null, spaces: [], ...over,
  });
  it('Claude connecté = une connexion active à moi dont le nom dit Claude', () => {
    const v = aiConnectionsView([c({ client_name: 'Claude', revoked_at: '2026-12-02' }), c({ client_name: 'ChatGPT' })]);
    expect(v.claude).toBeNull();
    expect(v.others.map((x) => x.client_name)).toEqual(['ChatGPT']);
  });
  it('« Connecté » porte sur l’espace ouvert', () => {
    const list = [c({ client_name: 'Claude', spaces: [{ key: 'venue:v1', name: 'Le Casanova' }] })];
    expect(aiSpaceKey({ venueId: 'v1' })).toBe('venue:v1');
    expect(aiSpaceKey({ organizerUserId: 'u1' })).toBe('org:u1');
    expect(aiConnectionsView(list, 'venue:v1').claude?.client_name).toBe('Claude');
    const away = aiConnectionsView(list, 'org:u1');
    expect(away.claude).toBeNull();
    expect(away.claudeElsewhere?.spaces[0].name).toBe('Le Casanova');
  });
  it('sépare mes autres IA et celles de mon équipe, ignore les coupées', () => {
    const v = aiConnectionsView([
      c({ client_name: 'claude.ai' }),
      c({ client_name: 'Claude Code' }),
      c({ client_name: 'Claude', mine: false, person: 'Léa' }),
      c({ client_name: 'Gemini', mine: false, revoked_at: '2026-12-01' }),
    ]);
    expect(v.claude?.client_name).toBe('claude.ai');
    expect(v.others.map((x) => x.client_name)).toEqual(['Claude Code']);
    expect(v.team.map((x) => x.person)).toEqual(['Léa']);
  });
});

describe('bannière au format client', () => {
  it('reprend le 4:3, le logo 92 px / 14 px / -62 px de la page client', () => {
    expect(CLIENT_COVER_RATIO).toBe('4 / 3');
    expect(CLIENT_LOGO).toEqual({ size: 92, radius: 14, overlap: 62 });
  });
  it('même object-position que VenuePage (centre sans point focal)', () => {
    expect(coverObjectPosition({ x: 30, y: 70 })).toBe('30% 70%');
    expect(coverObjectPosition(undefined)).toBe('center');
  });
});

describe('description : jamais coupée', () => {
  const long = 'x'.repeat(DESCRIPTION_MAX + 20);
  it('refuse un texte modifié trop long', () => {
    expect(descriptionBlocksSave(long, 'court')).toBe(true);
    expect(descriptionBlocksSave('x'.repeat(DESCRIPTION_MAX), '')).toBe(false);
  });
  it('laisse passer un texte déjà trop long en base tant qu’on n’y touche pas', () => {
    expect(descriptionBlocksSave(long, long)).toBe(false);
  });
});

describe('fichiers abandonnés au stockage', () => {
  const base = 'https://x.supabase.co/storage/v1/object/public/venue-assets/';
  it('lit le chemin dans l’adresse publique du bon bucket seulement', () => {
    expect(storagePathFromPublicUrl(`${base}logos/logo-1.png?width=200`, 'venue-assets')).toBe('logos/logo-1.png');
    expect(storagePathFromPublicUrl(`${base}logos/a%20b.png`, 'venue-assets')).toBe('logos/a b.png');
    expect(storagePathFromPublicUrl(`${base}logos/x.png`, 'profile-photos')).toBeNull();
    expect(storagePathFromPublicUrl('https://cdn.example.com/x.png', 'venue-assets')).toBeNull();
  });
  it('ne supprime que les essais de la visite qui ne sont pas retenus', () => {
    const a = `${base}logos/a.png`; const b = `${base}covers/b.png`; const c = `${base}covers/c.png`;
    expect(orphanPaths([a, b, c, b], [a, c], 'venue-assets')).toEqual(['covers/b.png']);
    expect(orphanPaths([a], [a], 'venue-assets')).toEqual([]);
  });
});
