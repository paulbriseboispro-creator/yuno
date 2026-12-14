/**
 * Onglet 3D de la Console (lot C) : quel écran de la maquette montrer, comment écrire l'écart rendu par la base,
 * quels messages d'erreur, et que chaque clé `vip.plan3d.*` utilisée existe dans les trois langues.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import plan3dDict from '@/i18n/locales/vip/modules/plan3d';
import { canRequestWith, contactReady, diffLines, diffPhrases, firstName, isRequestOpen, vip3dErrorKey, vip3dPill, vip3dView } from '../console/model';
import type { PlanGeometryDiff, Vip3dPackage, Vip3dRequest, Vip3dState } from '../types';

const req = (status: Vip3dRequest['status']): Vip3dRequest => ({
  id: 'r1', kind: 'new', status, event_id: null, saved_plan_id: null, contact_name: 'Álex García', contact_phone: '+34 612 34 56 78',
  contact_email: null, message: null, plan_fingerprint: 'fp', plan: { tables: 9, categories: 4 }, created_at: '2026-12-11T17:04:00Z',
  started_at: null, delivered_at: null, refused_at: null, refused_reason: null, cancelled_at: null,
});
const pkg = (status: Vip3dPackage['status'], reason: Vip3dPackage['disabled_reason'] = null): Vip3dPackage => ({
  id: 'p1', status, owner_visible: true, request_id: 'r1', plan_fingerprint: 'fp', storage_prefix: 'v-x/p1/', bytes_total: 1, created_at: '2026-12-18T10:00:00Z',
  activated_at: '2026-12-18T10:00:00Z', disabled_at: null, disabled_reason: reason, plan_diff: null, plan: { tables: 9, categories: 4 },
});
const st = (patch: Partial<Pick<Vip3dState, 'package' | 'request' | 'event_cut'>>): Pick<Vip3dState, 'package' | 'request' | 'event_cut'> => ({
  package: null, request: null, event_cut: null, ...patch,
});

describe('vip3dView : l\'écran de la maquette (p1 à p4)', () => {
  it('rien → p1 ; demande annulée → p1', () => {
    expect(vip3dView(null)).toBe('none');
    expect(vip3dView(st({}))).toBe('none');
    expect(vip3dView(st({ request: req('cancelled') }))).toBe('none');
  });
  it('demande envoyée → p2 « Demandée » ; en fabrication ou livrée sans 3D en ligne → p2 fabrication', () => {
    expect(vip3dView(st({ request: req('to_contact') }))).toBe('requested');
    expect(vip3dView(st({ request: req('in_progress') }))).toBe('building');
    expect(vip3dView(st({ request: req('delivered') }))).toBe('building');
    expect(vip3dPill('requested')).toBe('requested');
    expect(vip3dPill('building')).toBe('requested');
  });
  it('demande refusée → état à part (mot à valider), sans pastille', () => {
    expect(vip3dView(st({ request: req('refused') }))).toBe('refused');
    expect(vip3dPill('refused')).toBeNull();
    expect(vip3dPill('none')).toBeNull();
  });
  it('paquet actif → p3, même avec une demande de mise à jour ouverte', () => {
    expect(vip3dView(st({ package: pkg('active') }))).toBe('active');
    expect(vip3dView(st({ package: pkg('active'), request: req('to_contact') }))).toBe('active');
    expect(vip3dPill('active')).toBe('active');
  });
  it('paquet coupé : plan changé → p4 ; coupé par Yuno → p4 sans réactivation', () => {
    expect(vip3dView(st({ package: pkg('outdated', 'plan_changed') }))).toBe('cut');
    expect(vip3dView(st({ package: pkg('outdated', 'yuno') }))).toBe('cut_yuno');
    expect(vip3dPill('cut')).toBe('outdated');
    expect(vip3dPill('cut_yuno')).toBe('outdated');
  });
  it('organisateur : une coupure de LA soirée l\'emporte sur un paquet encore actif pour ses autres soirées (plan 2.4)', () => {
    const cut = { event_id: 'e1', package_id: 'p1', cut_at: '2026-12-20T10:00:00Z', plan_diff: null };
    expect(vip3dView(st({ package: pkg('active'), event_cut: cut }))).toBe('cut');
  });
  it('demande ouverte = à contacter ou en fabrication', () => {
    expect(isRequestOpen(req('to_contact'))).toBe(true);
    expect(isRequestOpen(req('in_progress'))).toBe(true);
    expect(isRequestOpen(req('delivered'))).toBe(false);
    expect(isRequestOpen(null)).toBe(false);
  });
});

const diff: PlanGeometryDiff = {
  changed: true,
  tables: { added: [{ id: 't10', label: '10' }], removed: [], moved: [{ id: 't4', label: '4' }], rotated: [], resized: [] },
  walls: { added: 1, removed: 0 },
  elements: { added: [], removed: [], moved: ['bar'] },
};

describe('écart de géométrie (rendu par la base)', () => {
  it('une ligne par changement : tables d\'abord, ajouts en tête (maquette p4)', () => {
    expect(diffLines(diff).map((l) => `${l.subject}:${l.kind}:${l.label}`)).toEqual(['table:added:10', 'table:moved:4', 'walls:added:1', 'element:moved:bar']);
    expect(diffLines(null)).toEqual([]);
  });
  it('la phrase de p5 : « déplacez la table 4 », « ajoutez la table 10 », pluriel au-delà d\'une table', () => {
    expect(diffPhrases(diff).map((p) => p.key)).toEqual(['vip.plan3d.phrase.moved', 'vip.plan3d.phrase.added', 'vip.plan3d.phrase.walls', 'vip.plan3d.phrase.elements']);
    const many: PlanGeometryDiff = { ...diff, tables: { ...diff.tables, moved: ['1', '2', '3', '4', '5'].map((n) => ({ id: n, label: n })) } };
    const moved = diffPhrases(many)[0];
    expect(moved.key).toBe('vip.plan3d.phrase.movedMany');
    expect(moved.items).toEqual(['1', '2', '3', '…']);
  });
});

describe('erreurs des RPC 3D', () => {
  it('accès assisté, aperçu démo, demande déjà ouverte, plan qui diffère', () => {
    expect(vip3dErrorKey('support_session_forbidden')).toBe('vip.plan3d.err.support');
    expect(vip3dErrorKey('generic', 'cannot execute UPDATE in a read-only transaction')).toBe('vip.plan3d.err.preview');
    expect(vip3dErrorKey('generic', 'read_only_preview')).toBe('vip.plan3d.err.preview');
    expect(vip3dErrorKey('vip_3d_request_open')).toBe('vip.plan3d.err.requestOpen');
    expect(vip3dErrorKey('vip_3d_plan_differs')).toBe('vip.plan3d.err.planDiffers');
    expect(vip3dErrorKey('vip_3d_contact_required')).toBe('vip.plan3d.ask.contactMissing');
    expect(vip3dErrorKey('network')).toBe('vip.err.network');
    expect(vip3dErrorKey('generic')).toBe('vip.err.generic');
  });
  it('contact : un nom, et un téléphone OU un e-mail (règle de la base)', () => {
    expect(contactReady({ name: 'Álex', phone: '+34 612 34 56 78' })).toBe(true);
    expect(contactReady({ name: 'Álex', email: 'alex@casanova.es' })).toBe(true);
    expect(contactReady({ name: 'Álex' })).toBe(false);
    expect(contactReady({ name: ' ', phone: '+34 612 34 56 78' })).toBe(false);
    expect(contactReady({ name: 'Álex', phone: '+34' })).toBe(false);
    expect(contactReady(null)).toBe(false);
  });
  it('petits mots', () => {
    expect(firstName('Álex García')).toBe('Álex');
    expect(firstName(null)).toBe('');
    expect(canRequestWith({ tables: 9 })).toBe(true);
    expect(canRequestWith({ tables: 0 })).toBe(false);
    expect(canRequestWith(null)).toBe(false);
  });
});

describe('traductions de l\'onglet 3D', () => {
  const dict = plan3dDict as Record<string, [string, string, string]>;
  const dir = join(__dirname, '..', 'console');
  const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => join(dir, f));
  files.push(join(__dirname, '..', '..', 'plan', 'PlanEditor.tsx'));
  const source = files.map((f) => readFileSync(f, 'utf8')).join('\n');

  it('chaque clé `vip.plan3d.*` écrite en dur existe dans les trois langues', () => {
    const used = new Set([...source.matchAll(/'(vip\.plan3d\.[A-Za-z0-9.]+)'/g)].map((m) => m[1]).filter((k) => !k.endsWith('.')));
    expect(used.size).toBeGreaterThan(40);
    for (const k of used) {
      expect(dict[k], k).toBeDefined();
      for (const v of dict[k]) expect(v.trim().length, k).toBeGreaterThan(0);
    }
  });
  it('les clés construites (pastilles, onglets, étiquettes de l\'écart, phrases) existent', () => {
    const built = [
      ...['requested', 'active', 'outdated'].map((p) => `vip.plan3d.pill.${p}`),
      'vip.plan3d.tab.2d', 'vip.plan3d.tab.3d',
      ...['added', 'removed', 'moved', 'rotated', 'resized'].map((k) => `vip.plan3d.diff.table.${k}`),
      ...['added', 'removed', 'moved'].map((k) => `vip.plan3d.diff.item.${k}`),
      ...['moved', 'added', 'removed', 'rotated', 'resized'].flatMap((k) => [`vip.plan3d.phrase.${k}`, `vip.plan3d.phrase.${k}Many`]),
    ];
    for (const k of built) expect(dict[k], k).toBeDefined();
  });
  it('D8 : aucun prix ni mention d\'offre dans les textes', () => {
    for (const [k, v] of Object.entries(dict)) {
      for (const s of v) expect(/€|\boffert|\boffre\b|gratuit|\bfree\b|gratis|lancement|launch/i.test(s), `${k}: ${s}`).toBe(false);
    }
  });
});
