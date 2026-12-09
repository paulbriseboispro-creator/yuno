import { describe, expect, it } from 'vitest';
import { toPlanV2, planToLayout } from '../../lib/plan';
import {
  alignDeltas, backgroundRect, boxFromCorners, constrainAngle, distanceToPolyline, distributeDeltas, fitBox, nearestPoint,
  normAngle, rescaleBackground, rotatePoint, seriesCenters, snap, zoomView,
} from '../geometry';
import { compareNumbers, duplicateNumbers, nextNumbers, numberKey, sequenceNumbers, sharedPrefix, splitNumber } from '../numbers';
import {
  addElement, addLabel, addTables, addWall, deleteItems, docFromLayout, duplicateItems, insertWallPoint, isNumberTaken,
  itemBox, moveEach, moveItems, recategorizePatch, removeWallPoint, renumberPatch, rotateItem, selectionBox, setBackground,
  setShapePatch, updateTables, type EditorCategory,
} from '../doc';
import { heldTableFromError, heldTables, planDiff, planInvalidReason, planIssues } from '../checks';
import { cancel, commit, initHistory, preview, push, redo, undo } from '../history';

const FLOOR: EditorCategory = { zone_id: '11111111-1111-4111-8111-111111111111', name: 'Floor', color: '#60A5FA', capacity: 5, price: 300 };
const VIP: EditorCategory = { zone_id: '22222222-2222-4222-8222-222222222222', name: 'VIP', color: '#A78BFA', capacity: 6, price: 600 };

// Plan v1 tel qu'en prod (club démo) : rectangles 28 × 15, sans numéro, sans version.
const V1 = {
  tables: [
    { id: '30050954-509d-41d1-8016-30bf1f9c416f', name: 'Table 1', x: 290, y: 53, width: 28, height: 15, shape: 'rectangle', zoneId: FLOOR.zone_id, capacity: 6, maxExtraPersons: 2, extraPersonPrice: 50, fillOpacity: 1, borderRadius: 0, color: null },
    { id: '41343881-eeb7-4319-b1c9-d4ebec406daf', name: 'Table 2', x: 333, y: 53, width: 28, height: 15, shape: 'rectangle', zoneId: FLOOR.zone_id, capacity: 6 },
  ],
  zoneAreas: [], bgOffset: { x: 0, y: 0 }, bgScale: 1,
};

describe('géométrie', () => {
  it('aimante sur la grille', () => {
    expect(snap(12)).toBe(10);
    expect(snap(13)).toBe(15);
    expect(snap(13, 0)).toBe(13);
  });
  it('normalise les angles', () => {
    expect(normAngle(370)).toBe(10);
    expect(normAngle(-190)).toBe(170);
    expect(normAngle(180)).toBe(180);
  });
  it('tourne un point', () => {
    const p = rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(10);
  });
  it('pose une rangée au clic, une rangée en biais au glisser', () => {
    const row = seriesCenters({ x: 0, y: 0 }, null, 4, 30);
    expect(row.centers.map((c) => c.x)).toEqual([0, 30, 60, 90]);
    expect(row.angle).toBe(0);
    const diag = seriesCenters({ x: 0, y: 0 }, { x: 90, y: 90 }, 4, 30);
    expect(diag.centers[3]).toEqual({ x: 90, y: 90 });
    expect(diag.centers[1]).toEqual({ x: 30, y: 30 });
    expect(diag.angle).toBe(45);
    // Un glisser trop court vaut un clic.
    expect(seriesCenters({ x: 0, y: 0 }, { x: 3, y: 2 }, 3, 30).angle).toBe(0);
  });
  it('rangée de 12 en un geste', () => {
    const r = seriesCenters({ x: 50, y: 40 }, { x: 490, y: 40 }, 12, 32);
    expect(r.centers).toHaveLength(12);
    expect(r.centers[11]).toEqual({ x: 490, y: 40 });
    expect(r.centers[1].x - r.centers[0].x).toBeCloseTo(40);
  });
  it('contraint un mur à 45°', () => {
    const p = constrainAngle({ x: 0, y: 0 }, { x: 10, y: 1 });
    expect(p.y).toBeCloseTo(0);
    expect(p.x).toBeCloseTo(Math.hypot(10, 1));
  });
  it('aimante sur l’extrémité la plus proche', () => {
    expect(nearestPoint([{ x: 0, y: 0 }, { x: 50, y: 50 }], { x: 48, y: 47 }, 6)).toEqual({ x: 50, y: 50 });
    expect(nearestPoint([{ x: 0, y: 0 }], { x: 20, y: 20 }, 6)).toBeNull();
  });
  it('distance à une ligne brisée', () => {
    expect(distanceToPolyline({ x: 5, y: 3 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBeCloseTo(3);
  });
  it('aligne et espace régulièrement', () => {
    const boxes = [{ x: 0, y: 0, width: 10, height: 10 }, { x: 25, y: 7, width: 10, height: 10 }, { x: 100, y: 3, width: 10, height: 10 }];
    expect(alignDeltas(boxes, 'top').map((d) => d.y)).toEqual([0, -7, -3]);
    expect(distributeDeltas(boxes, 'h').map((d) => d.x)).toEqual([0, 25, 0]);
    // En biais : la table du milieu revient au milieu de la droite.
    const tilted = [{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 40, width: 10, height: 10 }, { x: 100, y: 100, width: 10, height: 10 }];
    const d = distributeDeltas(tilted, 'line');
    expect(d[1].x + 25).toBeCloseTo(55);
    expect(d[1].y + 45).toBeCloseTo(55);
  });
  it('boîte au lasso, zoom borné, cadrage aux proportions', () => {
    expect(boxFromCorners({ x: 10, y: 10 }, { x: 0, y: 5 })).toEqual({ x: 0, y: 5, width: 10, height: 5 });
    const z = zoomView({ x: 0, y: 0, w: 600, h: 400 }, 2, 0.5, 0.5);
    expect(z).toEqual({ x: 150, y: 100, w: 300, h: 200 });
    expect(zoomView({ x: 0, y: 0, w: 60, h: 40 }, 10).w).toBe(40);
    const f = fitBox({ x: 0, y: 0, width: 100, height: 100 }, 2, 0);
    expect(f.w / f.h).toBeCloseTo(2);
  });
  it('calque : même rectangle que l’éditeur v1, recadrage qui garde le centre', () => {
    const r = backgroundRect({ width: 600, height: 400 }, { width: 1000, height: 1000 }, 1, { x: 0, y: 0 });
    expect(r).toEqual({ x: 100, y: 0, width: 400, height: 400 });
    const s = rescaleBackground({ width: 600, height: 400 }, { width: 1000, height: 1000 }, { scale: 1, offset: { x: 10, y: 0 } }, 2);
    const after = backgroundRect({ width: 600, height: 400 }, { width: 1000, height: 1000 }, s.scale, s.offset);
    expect(after.x + after.width / 2).toBeCloseTo(310);
  });
});

describe('numéros', () => {
  it('une série continue la lettre de sa catégorie', () => {
    expect(sharedPrefix(['M1', 'm2', 'M4'])).toBe('M');
    expect(sharedPrefix(['1', '2'])).toBe('');
    expect(sharedPrefix(['M1', 'V2'])).toBe('');
    expect(sharedPrefix([])).toBe('');
    expect(nextNumbers(['M1', 'M2', 'M3', 'M4'], 3, sharedPrefix(['M1', 'M2', 'M3', 'M4']))).toEqual(['M5', 'M6', 'M7']);
  });
  it('découpe et compare', () => {
    expect(splitNumber('U12')).toEqual({ prefix: 'U', n: 12 });
    expect(splitNumber('Bar')).toEqual({ prefix: 'Bar', n: null });
    expect(numberKey(' u 1 ')).toBe('U1');
    expect(['10', '2', 'U1', '1'].sort(compareNumbers)).toEqual(['1', '2', '10', 'U1']);
  });
  it('suit les numéros pris sans en réutiliser un', () => {
    const taken = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '12'];
    expect(nextNumbers(taken, 1)).toEqual(['11']);
    expect(nextNumbers(taken, 3)).toEqual(['13', '14', '15']);
    expect(nextNumbers(['U1'], 2, 'U')).toEqual(['U2', 'U3']);
    expect(nextNumbers(['u2'], 1, 'U')).toEqual(['U1']);
    expect(sequenceNumbers(3, 20)).toEqual(['20', '21', '22']);
  });
  it('trouve les doublons', () => {
    expect([...duplicateNumbers(['1', '2', ' 1', 'u3', 'U3'])]).toEqual(['1', 'U3']);
  });
});

describe('document', () => {
  it('ouvre un plan v1 sans rien perdre et le rend lisible tel quel', () => {
    const doc = docFromLayout(V1, 'https://x/bg.png');
    expect(doc.plan.tables).toHaveLength(2);
    expect(doc.plan.tables[0].maxExtraPersons).toBe(2);
    const out = planToLayout(doc.plan) as { tables: { id: string; x: number; zoneId: string }[] };
    expect(out.tables[0]).toMatchObject({ id: V1.tables[0].id, x: 290, zoneId: FLOOR.zone_id });
    expect(toPlanV2(out).tables[1].id).toBe(V1.tables[1].id);
  });
  it('pose des tables dans une catégorie, numéros et noms compris', () => {
    const { doc, refs } = addTables(docFromLayout(null, null), [
      { center: { x: 100, y: 100 }, number: '1', shape: 'round' },
      { center: { x: 140, y: 100 }, number: '2', shape: 'square', rotation: 30 },
    ], FLOOR, 'Table');
    expect(refs).toHaveLength(2);
    const [a, b] = doc.plan.tables;
    expect(a).toMatchObject({ number: '1', name: 'Table 1', zoneId: FLOOR.zone_id, zoneColor: '#60A5FA', capacity: 5, x: 88, shape: 'round', rotation: 0 });
    expect(b.rotation).toBe(30);
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('renumérote : le nom dérivé suit, un nom choisi reste', () => {
    const t = toPlanV2(V1).tables[0];
    expect(renumberPatch(t, '12')).toEqual({ number: '12', name: 'Table 12' });
    expect(renumberPatch({ ...t, number: '1', name: 'Loge du patron' }, '12')).toEqual({ number: '12' });
    expect(renumberPatch({ ...t, name: 'Mesa 1' }, '7', 'Mesa')).toEqual({ number: '7', name: 'Mesa 7' });
  });
  it('change de catégorie sans garder une formule d’une autre zone', () => {
    const t = { ...toPlanV2(V1).tables[0], packId: 'p1', packName: 'Gold Vip' };
    expect(recategorizePatch(t, VIP, () => FLOOR.zone_id)).toMatchObject({ zoneId: VIP.zone_id, capacity: 6, packId: null });
    expect(recategorizePatch(t, VIP, () => VIP.zone_id)).not.toHaveProperty('packId');
  });
  it('une table v1 rectangulaire devient ronde dans sa boîte', () => {
    const t = toPlanV2(V1).tables[0];
    const p = setShapePatch(t, 'round');
    expect(p).toMatchObject({ width: 28, height: 28, x: 290, y: 46.5 });
  });
  it('déplace, aligne, supprime, duplique', () => {
    let { doc } = addTables(docFromLayout(null, null), [{ center: { x: 10, y: 10 }, number: '1', shape: 'round' }], FLOOR);
    const w = addWall(doc, [{ x: 0, y: 0 }, { x: 50, y: 0 }]);
    doc = w.doc;
    const sel = [{ kind: 'table' as const, id: doc.plan.tables[0].id }, w.ref];
    doc = moveItems(doc, sel, 5, 5);
    expect(doc.plan.tables[0].x).toBe(3);
    expect(doc.plan.walls[0].points[1]).toEqual([55, 5]);
    doc = moveEach(doc, sel, [{ x: 1, y: 0 }, { x: 0, y: 0 }]);
    expect(doc.plan.tables[0].x).toBe(4);
    const dup = duplicateItems(doc, sel, { x: 30, y: 0 }, ['2']);
    expect(dup.doc.plan.tables.map((t) => t.number)).toEqual(['1', '2']);
    expect(new Set(dup.doc.plan.tables.map((t) => t.id)).size).toBe(2);
    expect(dup.doc.plan.walls).toHaveLength(2);
    const del = deleteItems(dup.doc, dup.refs);
    expect(del.plan.tables).toHaveLength(1);
    expect(del.plan.walls).toHaveLength(1);
  });
  it('plie et redresse un mur point par point', () => {
    const w0 = addWall(docFromLayout(null, null), [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }]);
    const ref = w0.ref;
    let doc = w0.doc;
    doc = insertWallPoint(doc, ref.id, 0, { x: 50, y: 20 });
    expect(doc.plan.walls[0].points).toHaveLength(4);
    doc = removeWallPoint(doc, ref.id, 1);
    expect(doc.plan.walls[0].points).toEqual([[0, 0], [100, 0], [100, 80]]);
    doc = removeWallPoint(removeWallPoint(doc, ref.id, 0), ref.id, 0);
    expect(doc.plan.walls).toHaveLength(0);
  });
  it('éléments inclinés et étiquettes', () => {
    const e0 = addElement(docFromLayout(null, null), 'dj', { x: 100, y: 100 }, 'DJ');
    const ref = e0.ref;
    let doc = e0.doc;
    doc = rotateItem(doc, ref, -50);
    expect(doc.plan.elements[0].rotation).toBe(-50);
    const box = itemBox(doc.plan, ref)!;
    expect(box.width).toBeGreaterThan(48 * 0.6);
    const lab = addLabel(doc, 'BAR VIP', { x: 20, y: 20 });
    expect(lab.doc.plan.labels[0].text).toBe('BAR VIP');
    expect(selectionBox(lab.doc.plan, [ref, lab.ref])).not.toBeNull();
  });
  it('numéro déjà pris', () => {
    const doc = docFromLayout(V1, null);
    expect(isNumberTaken(doc.plan, '1')).toBe(true);
    expect(isNumberTaken(doc.plan, '1', V1.tables[0].id)).toBe(false);
  });
  it('calque : opacité bornée, visible, échelle', () => {
    const d = setBackground(docFromLayout(V1, null), { url: 'https://x/a.png', opacity: 2, visible: false, scale: 1.5, offset: { x: 3, y: 4 } });
    expect(d.backgroundUrl).toBe('https://x/a.png');
    expect(d.plan.background).toEqual({ opacity: 1, visible: false });
    expect(d.plan.bgScale).toBe(1.5);
  });
});

describe('contrôles avant enregistrement', () => {
  it('numéros en double, vides, tables sans catégorie', () => {
    let doc = docFromLayout(V1, null);
    doc = updateTables(doc, [V1.tables[1].id], () => ({ number: '1' }));
    const extra = addTables(doc, [{ center: { x: 0, y: 0 }, number: '3', shape: 'round' }], null);
    const blank = updateTables(extra.doc, extra.refs.map((r) => r.id), () => ({ number: '', name: '' }));
    const issues = planIssues(blank.plan, [FLOOR.zone_id]);
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('duplicate_number');
    expect(codes).toContain('empty_number');
    expect(codes).toContain('no_category');
    expect(issues.find((i) => i.code === 'duplicate_number')!.numbers).toEqual(['1']);
  });
  it('un plan propre ne lève rien de bloquant', () => {
    expect(planIssues(docFromLayout(V1, null).plan, [FLOOR.zone_id]).filter((i) => i.severity === 'block')).toEqual([]);
  });
  it('signale deux tables posées l’une sur l’autre', () => {
    const doc = addTables(docFromLayout(null, null), [
      { center: { x: 10, y: 10 }, number: '1', shape: 'round' },
      { center: { x: 12, y: 10 }, number: '2', shape: 'round' },
    ], FLOOR).doc;
    expect(planIssues(doc.plan, [FLOOR.zone_id]).find((i) => i.code === 'overlap')?.severity).toBe('warn');
  });
  it('résume ce que l’enregistrement change pour la vente', () => {
    const before = docFromLayout(V1, null).plan;
    let doc = docFromLayout(V1, null);
    doc = updateTables(doc, [V1.tables[0].id], (t) => ({ ...renumberPatch(t, '5'), ...recategorizePatch(t, VIP) }));
    doc = deleteItems(doc, [{ kind: 'table', id: V1.tables[1].id }]);
    doc = addTables(doc, [{ center: { x: 0, y: 0 }, number: '9', shape: 'round' }], FLOOR).doc;
    const d = planDiff(before, doc.plan, (z) => (z === VIP.zone_id ? 'VIP' : z === FLOOR.zone_id ? 'Floor' : null));
    expect(d.added).toEqual(['9']);
    expect(d.removed).toEqual(['2']);
    expect(d.renumbered).toEqual([{ from: '1', to: '5' }]);
    expect(d.recategorized).toEqual([{ id: V1.tables[0].id, number: '5', from: 'Floor', to: 'VIP' }]);
    expect(d.salesNeutral).toBe(false);
    const moved = moveItems(docFromLayout(V1, null), [{ kind: 'table', id: V1.tables[0].id }], 10, 0);
    const dm = planDiff(before, moved.plan);
    expect(dm.salesNeutral).toBe(true);
    expect(dm.moved).toBe(1);
  });
  it('lit les refus de la base', () => {
    expect(heldTableFromError('table_has_reservation:30050954-509d-41d1-8016-30bf1f9c416f')).toBe('30050954-509d-41d1-8016-30bf1f9c416f');
    expect(heldTableFromError('autre')).toBeNull();
    expect(planInvalidReason('vip_plan_invalid:duplicate_table')).toBe('duplicate_table');
    const m = heldTables([{ tableId: 'a', guestName: 'Sarah A.', eventTitle: 'Nuit', eventStart: null }, { tableId: 'a', guestName: 'Léa', eventTitle: 'Nuit 2', eventStart: null }]);
    expect(m.get('a')).toHaveLength(2);
  });
});

describe('historique', () => {
  it('annule, rétablit, fusionne les frappes, un glisser = une entrée', () => {
    let h = initHistory(0);
    h = push(h, 1, null, 0);
    h = push(h, 2, 'num', 1000);
    h = push(h, 3, 'num', 1200);
    expect(h.past).toEqual([0, 1]);
    h = undo(h);
    expect(h.present).toBe(1);
    h = redo(h);
    expect(h.present).toBe(3);
    h = preview(h, 4);
    h = preview(h, 5);
    h = commit(h);
    expect(h.past).toEqual([0, 1, 3]);
    h = preview(h, 9);
    h = cancel(h);
    expect(h.present).toBe(5);
    h = undo(undo(undo(undo(h))));
    expect(h.present).toBe(0);
    expect(undo(h).present).toBe(0);
  });
});
