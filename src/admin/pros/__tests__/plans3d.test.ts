/**
 * Règles pures de Pros › Plans 3D (lot D) : filtres et états de la liste, export du plan en .zip, pré-contrôle d'un
 * dossier déposé (numéros → ids, fichiers, vue assise en avertissement, poids, empreinte).
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { planGeometryFingerprint } from '@/vip/plan3d/fingerprint';
import fx from '@/vip/plan3d/__tests__/fixtures/plan-fingerprints.json';
import {
  buildPlanExportFiles, buildPlanZip, canUpload, countByFilter, diffParts, filterRows, mimeOf, onlineState, planZipName,
  preCheck, readFilter, scopeOfKey, shortFingerprint, waitingSince, waitShort, ddmm,
} from '../plans3d/model';
import { diffText } from '../plans3d/words';

const base = (fx.cases.find((c) => c.name === 'base') as { layout: unknown; fingerprint: string });
const layout = base.layout;
const FP = base.fingerprint;
const ID = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;

/** Un fichier de scène v1 rangé par NUMÉROS, comme l'export de Blender. */
function manifest(over: Record<string, unknown> = {}) {
  return {
    format: 1,
    plan_fingerprint: FP,
    views: { top: { image: 'top.webp', size: [1755, 2700] } },
    sectors: [],
    marks: {},
    tables: {
      1: { at: { top: { c: [0.2, 0.2], r: 40 } }, seat: { image: 'seat_1.jpg', tags: [{ table: '2', u: 0.5, v: 0.5 }] } },
      2: { at: { top: { c: [0.3, 0.2], r: 40 } }, seat: { image: 'seat_2.jpg' } },
      3: { at: { top: { c: [0.4, 0.2], r: 40 } } },
    },
    flights: [{ from: 'top', to: 'seat:1', video: 'fly_1.mp4' }],
    ...over,
  };
}
const FILES = [
  { name: 'manifest.json', size: 2000 },
  { name: 'top.webp', size: 108_000 },
  { name: 'seat_1.jpg', size: 400_000 },
  { name: 'seat_2.jpg', size: 610_000 },
  { name: 'fly_1.mp4', size: 500_000 },
];
const lvl = (c: ReturnType<typeof preCheck>, code: string) => c.checks.find((x) => x.code === code)?.level;

describe('liste des demandes', () => {
  const rows = [
    { status: 'to_contact', created_at: '2026-12-20T15:10:00Z' },
    { status: 'to_contact', created_at: '2026-12-15T10:00:00Z' },
    { status: 'in_progress', created_at: '2026-12-18T10:00:00Z' },
    { status: 'delivered', created_at: '2026-12-02T10:00:00Z' },
  ] as const;

  it('compte par état et filtre', () => {
    const c = countByFilter(rows as never);
    expect(c).toMatchObject({ all: 4, to_contact: 2, in_progress: 1, delivered: 1, cancelled: 0, refused: 0 });
    expect(filterRows(rows as never, 'to_contact')).toHaveLength(2);
    expect(filterRows(rows as never, 'all')).toHaveLength(4);
  });

  it('lit le filtre de l’adresse, « tout » par défaut', () => {
    expect(readFilter('in_progress')).toBe('in_progress');
    expect(readFilter('nimporte')).toBe('all');
    expect(readFilter(null)).toBe('all');
  });

  it('une demande close n’attend plus', () => {
    expect(waitingSince(rows[0] as never)).toBe(rows[0].created_at);
    expect(waitingSince(rows[3] as never)).toBeNull();
  });

  it('écrit l’attente et les dates comme la maquette', () => {
    const now = new Date('2026-12-20T18:00:00Z').getTime();
    expect(waitShort('2026-12-20T16:00:00Z', 'fr', now)).toBe('il y a 2 h');
    expect(waitShort('2026-12-17T18:00:00Z', 'fr', now)).toBe('3 j');
    expect(waitShort('2026-12-20T16:00:00Z', 'en', now)).toBe('2 h ago');
    expect(waitShort('2026-12-15T18:00:00Z', 'es', now)).toBe('5 d');
    expect(ddmm(new Date(2026, 11, 20, 16, 2).toISOString(), true)).toBe('20/12 16:02');
    expect(ddmm(null)).toBe('—');
  });

  it('dit ce que voient les clients', () => {
    expect(onlineState('active')).toBe('live');
    expect(onlineState('outdated', 'plan_changed')).toBe('plan_changed');
    expect(onlineState('outdated', 'yuno')).toBe('yuno');
    expect(onlineState('outdated')).toBe('plan_changed');
    expect(onlineState(null)).toBe('none');
    expect(onlineState('checked')).toBe('none');
  });

  it('tire la portée d’une clé de compte', () => {
    expect(scopeOfKey('venue:womber')).toEqual({ venueId: 'womber', organizerUserId: null });
    expect(scopeOfKey('org:9edb87cd-b447-412c-90c7-782d666caecf')).toEqual({ venueId: null, organizerUserId: '9edb87cd-b447-412c-90c7-782d666caecf' });
    expect(scopeOfKey('agency:x')).toEqual({ venueId: null, organizerUserId: null });
    expect(scopeOfKey('venue:')).toEqual({ venueId: null, organizerUserId: null });
  });

  it('raccourcit une empreinte', () => {
    expect(shortFingerprint('sha256:a91f00000000003c2e')).toBe('a91f…3c2e');
    expect(shortFingerprint(null)).toBe('—');
  });
});

describe('écart de plan en mots', () => {
  const d = {
    changed: true,
    tables: { added: [{ id: ID(4), label: '10' }], removed: [], moved: [{ id: ID(1), label: '4' }], rotated: [], resized: [] },
    walls: { added: 1, removed: 1 },
    elements: { added: [], removed: [], moved: [] },
  };
  it('dans l’ordre de la maquette', () => {
    expect(diffParts(d).map((p) => p.kind)).toEqual(['added', 'moved', 'walls']);
    expect(diffText(d, 'fr')).toBe('table 10 ajoutée, table 4 déplacée, mur modifié');
    expect(diffText(d, 'en')).toBe('table 10 added, table 4 moved, wall changed');
    expect(diffText(d, 'es')).toBe('mesa 10 añadida, mesa 4 movida, pared modificada');
  });
  it('rien quand rien n’a bougé', () => {
    expect(diffParts({ ...d, changed: false })).toEqual([]);
    expect(diffText(null, 'fr')).toBe('');
  });
});

describe('export du plan (.zip)', () => {
  const input = {
    layout, fingerprint: FP, account: { key: 'venue:casanova', name: 'Casanova' }, requestId: 'r1',
    planUpdatedAt: '2026-12-20T16:02:00Z', now: new Date('2026-12-20T17:00:00Z'),
    background: { name: 'background.jpg', bytes: new Uint8Array([1, 2, 3]) },
  };
  it('porte le plan v2, les numéros ET les ids, l’empreinte et la photo de fond', () => {
    const files = buildPlanExportFiles(input);
    expect(Object.keys(files).sort()).toEqual(['background.jpg', 'fingerprint.txt', 'plan.json', 'tables.csv']);
    const doc = JSON.parse(strFromU8(files['plan.json']));
    expect(doc).toMatchObject({ format: 'yuno-plan-2d', version: 2, plan_fingerprint: FP, request_id: 'r1' });
    expect(doc.plan.version).toBe(2);
    expect(doc.tables.map((x: { number: string; id: string }) => [x.number, x.id])).toEqual([['1', ID(1)], ['2', ID(2)], ['3', ID(3)]]);
    expect(strFromU8(files['tables.csv']).split('\n')[1]).toBe(`1;${ID(1)};Table 1;Cabina`);
    expect(strFromU8(files['fingerprint.txt']).trim()).toBe(FP);
  });
  it('se dézippe tel quel', () => {
    const out = unzipSync(buildPlanZip({ ...input, background: null }));
    expect(Object.keys(out).sort()).toEqual(['fingerprint.txt', 'plan.json', 'tables.csv']);
  });
  it('nomme le fichier', () => {
    expect(planZipName('Club Sonore — Lyon', new Date('2026-12-20T10:00:00Z'))).toBe('plan-3d-club-sonore-lyon-20261220.zip');
    expect(planZipName(null, new Date('2026-12-20T10:00:00Z'))).toBe('plan-3d-plan-20261220.zip');
  });
});

describe('pré-contrôle d’un dossier déposé', () => {
  it('l’empreinte du miroir est celle des cas partagés', () => {
    expect(planGeometryFingerprint(layout)).toBe(FP);
  });

  it('ramène les numéros aux ids ; une table sans vue assise est un AVERTISSEMENT', () => {
    const c = preCheck(JSON.stringify(manifest()), FILES, layout);
    expect(c.problems).toEqual([]);
    expect(Object.keys(c.manifest!.tables).sort()).toEqual([ID(1), ID(2), ID(3)]);
    expect(c.manifest!.flights[0].to).toBe(`seat:${ID(1)}`);
    expect(c.manifest!.tables[ID(1)].seat!.tags![0].table).toBe(ID(2));
    expect(c.checks.map((x) => x.code)).toEqual(['format', 'files', 'tables_placed', 'tables_unknown', 'fingerprint', 'seat_missing', 'weight']);
    expect(lvl(c, 'seat_missing')).toBe('warning');
    expect(c.checks.find((x) => x.code === 'seat_missing')!.tables!.map((x) => x.label)).toEqual(['3']);
    expect(lvl(c, 'files')).toBe('ok');
    expect(canUpload(c)).toBe(true);
    expect(c.upload.map((f) => f.name).sort()).toEqual(['fly_1.mp4', 'seat_1.jpg', 'seat_2.jpg', 'top.webp']);
    expect(c.bytesTotal).toBe(108_000 + 400_000 + 610_000 + 500_000);
    expect(lvl(c, 'weight')).toBe('ok');
  });

  it('un fichier cité absent du dossier bloque', () => {
    const c = preCheck(JSON.stringify(manifest()), FILES.filter((f) => f.name !== 'seat_2.jpg'), layout);
    expect(lvl(c, 'files')).toBe('error');
    expect(c.checks.find((x) => x.code === 'files')!.missing).toEqual(['seat_2.jpg']);
    expect(canUpload(c)).toBe(false);
  });

  it('un poids au-dessus des repères avertit seulement', () => {
    const c = preCheck(JSON.stringify(manifest()), FILES.map((f) => (f.name === 'top.webp' ? { ...f, size: 450_000 } : f)), layout);
    expect(lvl(c, 'weight')).toBe('warning');
    expect(canUpload(c)).toBe(true);
  });

  it('une empreinte d’un autre plan, une table inconnue, une table oubliée bloquent', () => {
    expect(lvl(preCheck(JSON.stringify(manifest({ plan_fingerprint: 'sha256:autre' })), FILES, layout), 'fingerprint')).toBe('error');
    const m = manifest();
    (m.tables as Record<string, unknown>)['99'] = { at: { top: { c: [0.1, 0.1], r: 5 } } };
    expect(lvl(preCheck(JSON.stringify(m), FILES, layout), 'tables_unknown')).toBe('error');
    const m2 = manifest();
    delete (m2.tables as Record<string, unknown>)['3'];
    expect(lvl(preCheck(JSON.stringify(m2), FILES, layout), 'tables_placed')).toBe('error');
  });

  it('sans manifest.json, ou illisible : rien d’autre n’est contrôlé', () => {
    expect(preCheck(null, FILES, layout).problems).toEqual([{ code: 'no_manifest' }]);
    expect(preCheck('{oups', FILES, layout).problems).toEqual([{ code: 'manifest_json' }]);
    const c = preCheck(JSON.stringify(manifest({ format: 2 })), FILES, layout);
    expect(c.problems.map((p) => p.code)).toContain('format');
    expect(canUpload(c)).toBe(false);
  });

  it('deux tables du plan au même numéro : bloquant', () => {
    const l = JSON.parse(JSON.stringify(layout)) as { tables: { number: string }[] };
    l.tables[2].number = '2';
    const c = preCheck(JSON.stringify(manifest()), FILES, l);
    expect(c.problems).toContainEqual({ code: 'duplicate_numbers', at: '2' });
    expect(canUpload(c)).toBe(false);
  });

  it('donne le bon type à chaque fichier', () => {
    expect(mimeOf('top.webp')).toBe('image/webp');
    expect(mimeOf('seat_1.JPG')).toBe('image/jpeg');
    expect(mimeOf('fly.mp4')).toBe('video/mp4');
    expect(mimeOf('manifest.json')).toBe('application/json');
    expect(mimeOf('x.bin', 'application/x')).toBe('application/x');
  });
});
