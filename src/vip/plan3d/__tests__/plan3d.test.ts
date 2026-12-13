import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import fixtures from './fixtures/plan-fingerprints.json';
import { geometryTables, planGeometryCanonical, planGeometryFingerprint, sameGeometry, sha256Hex } from '../fingerprint';
import { checkManifest, checksPass, manifestFiles, manifestToTableIds, readManifest } from '../manifest';
import { siblingTables, splitAvailability, table3dState, table3dStates, zoneStates, type Table3dContext } from '../tableStates';
import {
  packageFileUrl, packageStoragePrefix, readSharedTable, readTableCheckoutParams, resolveSharedTable, tableCheckoutHref, tableShareHref,
} from '../urls';
import { vip3dErrorCode } from '../errors';
import type { Manifest3d, Vip3dPlanTable } from '../types';

const caseOf = (name: string) => {
  const c = fixtures.cases.find((x) => x.name === name);
  if (!c) throw new Error(`cas inconnu : ${name}`);
  return c;
};

describe('empreinte de géométrie (miroir de vip_plan_geometry_fingerprint)', () => {
  it('sha256 : même résultat que la bibliothèque de Node, accents et longs textes compris', () => {
    for (const s of ['', 'vip-geo-1', 'é€😀', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(1000)]) {
      expect(sha256Hex(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });

  it.each(fixtures.cases.map((c) => [c.name, c] as const))('cas partagé « %s »', (_name, c) => {
    expect(planGeometryCanonical(c.layout)).toBe(c.canonical);
    expect(planGeometryFingerprint(c.layout)).toBe(c.fingerprint);
  });

  it('ce qui ne déplace rien dans la salle ne change pas l\'empreinte (D4)', () => {
    for (const [a, b] of fixtures.same) {
      expect(caseOf(a).fingerprint).toBe(caseOf(b).fingerprint);
      expect(sameGeometry(caseOf(a).layout, caseOf(b).layout)).toBe(true);
    }
  });

  it('table, mur ou élément qui bouge : l\'empreinte change', () => {
    for (const [a, b] of fixtures.different) expect(caseOf(a).fingerprint).not.toBe(caseOf(b).fingerprint);
    expect(new Set(fixtures.different.map(([, b]) => caseOf(b).fingerprint)).size).toBe(fixtures.different.length);
  });

  it('les tables rendues sont triées par id, sans doublon, étiquetées par leur numéro', () => {
    const t = geometryTables(caseOf('junk').layout);
    expect(t.map((x) => x.id)).toEqual(['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002']);
    expect(t[0]).toMatchObject({ x: -3, y: 3, w: 1, h: 1, shape: 'diamond', rot: 269 });
    expect(t[1]).toMatchObject({ x: 1_000_000, y: 0, w: 13, h: 7, rot: 5 });
    expect(geometryTables(caseOf('base').layout).map((x) => x.label)).toEqual(['1', '2', '3']);
  });

  it('le smoke SQL rejoue exactement ces cas (bloc tenu par scripts/vip-3d/sync-fingerprint-fixtures.mjs)', () => {
    const sql = readFileSync('scripts/demo/smoke-vip-3d-socle.sql', 'utf8');
    const m = sql.match(/-- FIXTURES:BEGIN\n\$fx\$([\s\S]*?)\$fx\$::jsonb\n-- FIXTURES:END/);
    expect(m, 'bloc FIXTURES du smoke').not.toBeNull();
    expect(JSON.parse(m![1])).toEqual(fixtures);
  });
});

// ── Fichier de scène ──────────────────────────────────────────────────────────────────────────────
const T1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const T3 = 'aaaaaaaa-0000-4000-8000-000000000003';
const baseLayout = caseOf('base').layout;

const rawManifest = () => ({
  format: 1,
  plan_fingerprint: caseOf('base').fingerprint,
  views: { top: { image: 'top.webp', light: 'top_light.webp', size: [1755, 2700] }, 'zoom:backstage': { image: 'zoom_backstage.webp', size: [1755, 2700] } },
  sectors: [{ id: 'backstage', name: 'Backstage', zoom: 'zoom:backstage', poly: { top: [[0.8, 0.2], [0.8, 0.5], [0.6, 0.5]] } }, { nope: true }],
  tables: {
    '1': { at: { top: { c: [0.7, 0.3], r: 55 } }, seat: { image: 'seat_1.jpg', tags: [{ table: '2', u: 0.4, v: 0.5 }] }, thumb: 'thumb_1.webp' },
    '2': { at: { top: { c: [0.7, 0.4], r: 55 }, 'zoom:backstage': { c: [0.5, 0.4], r: 145 } }, seat: { image: 'seat_2.jpg' } },
    '3': { at: { top: { c: [0.7, 0.5], r: 55 } } },
  },
  flights: [{ from: 'top', to: 'zoom:backstage', video: 'fly_top_backstage.mp4' }, { from: 'zoom:backstage', to: 'seat:2', video: 'fly_backstage_2.mp4' }, { from: 'x' }],
  marks: { top: [{ kind: 'dj', at: [0.5, 0.3] }] },
});

const manifest = (): Manifest3d => {
  const r = readManifest(rawManifest());
  if (!r.ok) throw new Error('fichier de scène de test illisible');
  return r.manifest;
};

describe('fichier de scène v1', () => {
  it('lit un fichier valide et écarte les lignes abîmées', () => {
    const m = manifest();
    expect(Object.keys(m.tables)).toEqual(['1', '2', '3']);
    expect(m.sectors).toHaveLength(1);
    expect(m.flights).toHaveLength(2);
    expect(m.tables['3'].seat).toBeUndefined();
  });

  it('refuse un format inconnu, une vue de haut absente, une table sans position, un nom de fichier à dossier', () => {
    const codes = (raw: unknown) => { const r = readManifest(raw); return r.ok ? [] : r.problems.map((p) => p.code); };
    expect(codes(null)).toEqual(['not_object']);
    expect(codes({ ...rawManifest(), format: 2 })).toContain('format');
    expect(codes({ ...rawManifest(), views: { 'zoom:a': { image: 'a.webp' } } })).toContain('top_view');
    expect(codes({ ...rawManifest(), tables: { '1': { seat: { image: 's.jpg' } } } })).toContain('table_at');
    expect(codes({ ...rawManifest(), views: { top: { image: '../top.webp' } } })).toContain('file_name');
    expect(codes({ format: 1, views: { top: { image: 't.webp' } } })).toContain('tables');
  });

  it('liste les fichiers cités, sans doublon', () => {
    expect(manifestFiles(manifest()).map((f) => `${f.kind}:${f.name}`).sort()).toEqual([
      'flight:fly_backstage_2.mp4', 'flight:fly_top_backstage.mp4', 'seat:seat_1.jpg', 'seat:seat_2.jpg', 'thumb:thumb_1.webp',
      'view:top.webp', 'view:top_light.webp', 'view:zoom_backstage.webp',
    ]);
  });

  it('passe des numéros aux ids du plan, vols et étiquettes compris', () => {
    const c = manifestToTableIds(manifest(), baseLayout);
    expect(c.duplicateNumbers).toEqual([]);
    expect(c.unknownNumbers).toEqual([]);
    expect(c.missingTables).toEqual([]);
    expect(Object.keys(c.manifest.tables).sort()).toEqual([T1, T2, T3]);
    expect(c.manifest.flights[1].to).toBe(`seat:${T2}`);
    expect(c.manifest.tables[T1].seat?.tags?.[0].table).toBe(T2);
    // Rejouer sur un fichier déjà converti ne change rien.
    expect(manifestToTableIds(c.manifest, baseLayout).manifest).toEqual(c.manifest);
  });

  it('rend les numéros en double, inconnus, et les tables oubliées', () => {
    const twin = { ...(baseLayout as object), tables: [...(baseLayout as { tables: object[] }).tables.slice(0, 2), { id: T3, name: 'Table 2', x: 1, y: 1 }] };
    const dup = manifestToTableIds(manifest(), twin);
    expect(dup.duplicateNumbers).toEqual(['2']);
    expect(dup.unknownNumbers).toEqual(['3']);
    const m = manifest();
    delete m.tables['3'];
    m.tables['9'] = m.tables['1'];
    const c = manifestToTableIds(m, baseLayout);
    expect(c.unknownNumbers).toEqual(['9']);
    expect(c.missingTables).toEqual([{ id: T3, label: '3' }]);
  });

  it('contrôle : mêmes codes que la base ; une table sans vue assise n\'est qu\'un avertissement (D9)', () => {
    const m = manifestToTableIds(manifest(), baseLayout).manifest;
    const checks = checkManifest(m, baseLayout);
    expect(checks.map((c) => `${c.code}:${c.level}`)).toEqual(['format:ok', 'tables_placed:ok', 'tables_unknown:ok', 'fingerprint:ok', 'seat_missing:warning']);
    expect(checks[4].tables).toEqual([{ id: T3, label: '3' }]);
    expect(checksPass(checks)).toBe(true);
    // Le plan a bougé depuis l'export : bloquant.
    const moved = checkManifest(m, caseOf('table_moved').layout);
    expect(moved.find((c) => c.code === 'fingerprint')).toMatchObject({ level: 'error', expected: caseOf('table_moved').fingerprint });
    expect(checksPass(moved)).toBe(false);
    // Une table ajoutée au plan n'est pas dans le paquet ; une clé restée en numéro est inconnue.
    expect(checkManifest(m, caseOf('table_added').layout).find((c) => c.code === 'tables_placed')?.level).toBe('error');
    expect(checkManifest(manifest(), baseLayout).find((c) => c.code === 'tables_unknown')).toMatchObject({ level: 'error', keys: ['1', '2', '3'] });
  });
});

// ── États de table ────────────────────────────────────────────────────────────────────────────────
const Z1 = 'zone-or';
const Z2 = 'zone-bleu';
const tables: Vip3dPlanTable[] = [
  { id: 't1', number: '1', zone_id: Z1, capacity: 10 },
  { id: 't2', number: '2', zone_id: Z1, capacity: 10 },
  { id: 't3', number: '3', zone_id: Z1, capacity: 6, max_extra: 1 },
  { id: 't4', number: '4', zone_id: Z2, capacity: 6 },
  { id: 't5', number: '5', zone_id: Z2, capacity: 6, blocked: true },
  { id: 't6', number: '6', zone_id: Z2, capacity: 6, pack_id: 'pack-b' },
];
const ctx = (over: Partial<Table3dContext> = {}): Table3dContext => ({ taken: new Set(), clientPicks: true, ...over });

describe('état d\'une table pour la 3D', () => {
  it('libre : allumée, se choisit, se visite', () => {
    expect(table3dState(tables[0], ctx())).toEqual({ id: 't1', state: 'free', lit: true, selectable: true, visitable: true, seats: 10 });
    expect(table3dState(tables[2], ctx()).seats).toBe(7);
  });

  it('prise : éteinte, sans visite (D12)', () => {
    expect(table3dState(tables[0], ctx({ taken: new Set(['t1']) }))).toMatchObject({ state: 'taken', lit: false, selectable: false, visitable: false });
  });

  it('bloquée, pour toujours ou pour ce soir', () => {
    expect(table3dState(tables[4], ctx()).state).toBe('blocked');
    expect(table3dState(tables[0], ctx({ blockedTonight: new Set(['t1']) }))).toMatchObject({ state: 'blocked', visitable: false });
    // Bloquée passe avant prise.
    expect(table3dState(tables[4], ctx({ taken: new Set(['t5']) })).state).toBe('blocked');
  });

  it('trop petite pour le groupe (personnes en supplément comprises)', () => {
    expect(table3dState(tables[3], ctx({ guestCount: 7 }))).toMatchObject({ state: 'too_small', lit: false, selectable: false });
    expect(table3dState(tables[2], ctx({ guestCount: 7 })).state).toBe('free');
    expect(table3dState(tables[2], ctx({ guestCount: 8 })).state).toBe('too_small');
  });

  it('catégorie complète : toutes ses tables éteintes, avant « trop petite »', () => {
    const c = ctx({ fullZoneIds: new Set([Z2]), guestCount: 8 });
    expect(table3dState(tables[3], c).state).toBe('category_full');
    expect(table3dState(tables[0], c).state).toBe('free');
    expect(table3dState(tables[3], ctx({ fullZoneIds: new Set([Z2]), taken: new Set(['t4']) })).state).toBe('taken');
  });

  it('club qui place lui-même : aucune table ne se choisit, la zone se réserve (D10)', () => {
    const c = ctx({ clientPicks: false });
    expect(table3dState(tables[0], c)).toMatchObject({ state: 'free', lit: true, selectable: false, visitable: true });
    const zones = zoneStates(tables, c);
    expect(zones.map((z) => [z.zoneId, z.state, z.bookable])).toEqual([[Z1, 'free', true], [Z2, 'free', true]]);
    expect(zones[0].viewTableId).toBe('t2');
    expect(zoneStates(tables, ctx())[0].bookable).toBe(false);
  });

  it('zones : complète quand plus rien n\'est libre, « trop petite » quand rien ne convient au groupe', () => {
    const full = zoneStates(tables, ctx({ taken: new Set(['t4', 't6']) }));
    expect(full[1]).toMatchObject({ state: 'full', freeTableIds: [], viewTableId: null, bookable: false });
    const small = zoneStates(tables, ctx({ guestCount: 9 }));
    expect(small.map((z) => z.state)).toEqual(['free', 'too_small']);
    expect(small[0].freeTableIds).toEqual(['t1', 't2']);
  });

  it('flèches de la vue assise : tables libres du même prix, dans l\'ordre du plan', () => {
    expect(siblingTables('t1', tables, ctx())).toEqual(['t1', 't2', 't3']);
    expect(siblingTables('t1', tables, ctx({ taken: new Set(['t2']), guestCount: 8 }))).toEqual(['t1']);
    // Autre formule dans la même catégorie : autre prix, pas de flèche.
    expect(siblingTables('t4', tables, ctx())).toEqual(['t4']);
    expect(siblingTables('t1', tables, ctx({ clientPicks: false }))).toEqual([]);
    expect(siblingTables('inconnue', tables, ctx())).toEqual([]);
  });

  it('toutes les tables d\'un coup', () => {
    const m = table3dStates(tables, ctx({ taken: new Set(['t2']) }));
    expect([...m.values()].map((i) => i.state)).toEqual(['free', 'taken', 'free', 'free', 'blocked', 'free']);
  });

  it('sépare les tables prises des tables bloquées dans la lecture publique', () => {
    const { taken, blocked } = splitAvailability([
      { requested_table_id: 'A', assigned_table_id: null, placement_status: 'requested', status: 'pending' },
      { requested_table_id: 'b', assigned_table_id: null, placement_status: 'assign_on_arrival', status: 'paid' },
      { requested_table_id: null, assigned_table_id: 'c', placement_status: 'assigned', status: 'paid' },
      { requested_table_id: null, assigned_table_id: 'd', placement_status: 'blocked', status: 'blocked' },
    ]);
    expect([...taken].sort()).toEqual(['a', 'c']);
    expect([...blocked]).toEqual(['d']);
  });
});

// ── Adresses ──────────────────────────────────────────────────────────────────────────────────────
describe('contrat d\'adresse', () => {
  it('paiement : …/table/<formule>?zone=&guests=&table=&from=3d', () => {
    const href = tableCheckoutHref('/events/casanova/nuit-blanche/', { packId: 'pack-1', zoneId: 'zone-1', guests: 6, tableId: T3, from3d: true });
    expect(href).toBe(`/events/casanova/nuit-blanche/table/pack-1?zone=zone-1&guests=6&table=${T3}&from=3d`);
    expect(readTableCheckoutParams(href.split('?')[1])).toEqual({ zoneId: 'zone-1', guests: 6, tableId: T3, from3d: true });
  });

  it('paiement d\'aujourd\'hui (sans 3D) : adresse et lecture inchangées', () => {
    expect(tableCheckoutHref('/club/x/event/1', { packId: 'p', zoneId: 'z', guests: 4 })).toBe('/club/x/event/1/table/p?zone=z&guests=4');
    expect(tableCheckoutHref('/club/x/event/1', { packId: 'p' })).toBe('/club/x/event/1/table/p');
    expect(readTableCheckoutParams('zone=z&guests=4')).toEqual({ zoneId: 'z', guests: 4, tableId: null, from3d: false });
    expect(readTableCheckoutParams('?guests=abc&from=2d')).toEqual({ zoneId: null, guests: null, tableId: null, from3d: false });
    expect(readTableCheckoutParams('guests=0').guests).toBeNull();
  });

  it('lien de partage d\'une table', () => {
    expect(tableShareHref('https://yunoapp.eu/events/casanova/nuit', '3')).toBe('https://yunoapp.eu/events/casanova/nuit?table=3');
    expect(tableShareHref('/events/c/n?lang=fr&table=1#haut', '4')).toBe('/events/c/n?lang=fr&table=4#haut');
    expect(readSharedTable('?table=%203%20')).toBe('3');
    expect(readSharedTable('?lang=fr')).toBeNull();
  });

  it('retrouve la table d\'un lien par son id, sinon par son numéro', () => {
    expect(resolveSharedTable('T3', tables)).toBe('t3');
    expect(resolveSharedTable('3', tables)).toBe('t3');
    expect(resolveSharedTable('12', tables)).toBeNull();
    expect(resolveSharedTable(null, tables)).toBeNull();
    expect(resolveSharedTable('1', [{ id: 'a', number: '1' }, { id: 'b', number: '1' }])).toBeNull();
  });

  it('adresse d\'un fichier du paquet et dossier d\'un paquet', () => {
    expect(packageStoragePrefix({ venueId: 'womber' }, 'p1')).toBe('v-womber/p1/');
    expect(packageStoragePrefix({ organizerUserId: 'u1' }, 'p2')).toBe('o-u1/p2/');
    expect(packageFileUrl('https://x.supabase.co/', { storage_prefix: 'v-womber/p1/' }, 'seat 1.jpg'))
      .toBe('https://x.supabase.co/storage/v1/object/public/vip-3d/v-womber/p1/seat%201.jpg');
  });
});

describe('codes d\'erreur des RPC 3D', () => {
  it('tire le code stable du message de la base', () => {
    expect(vip3dErrorCode(new Error('vip_3d_request_open'))).toBe('vip_3d_request_open');
    expect(vip3dErrorCode(new Error('vip_3d_plan_differs: détail'))).toBe('vip_3d_plan_differs');
    expect(vip3dErrorCode('not_allowed')).toBe('not_allowed');
    expect(vip3dErrorCode(new Error('quelque chose d\'autre'))).toBe('generic');
    expect(vip3dErrorCode(undefined)).toBe('generic');
    expect(vip3dErrorCode(new TypeError('Failed to fetch'))).toBe('network');
  });
});
