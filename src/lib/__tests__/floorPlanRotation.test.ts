import { describe, expect, it } from 'vitest';
import { normalizeRotation, rotateBy, rotationTransform } from '../floorPlanRotation';

describe('floorPlanRotation', () => {
  it('lit un ancien plan (champ absent) comme 0', () => {
    expect(normalizeRotation(undefined)).toBe(0);
    expect(normalizeRotation(null)).toBe(0);
    expect(normalizeRotation('x')).toBe(0);
  });
  it('ramène sur un multiple de 45 dans [0, 360[', () => {
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(-45)).toBe(315);
    expect(normalizeRotation(50)).toBe(45);
    expect(normalizeRotation(450)).toBe(90);
  });
  it('tourne par pas de 45 et boucle', () => {
    expect(rotateBy(0)).toBe(45);
    expect(rotateBy(315)).toBe(0);
    expect(rotateBy(0, -1)).toBe(315);
  });
  it('ne produit aucun transform à 0°', () => {
    expect(rotationTransform(0, 0, 0, 10, 10)).toBeUndefined();
    expect(rotationTransform(45, 10, 20, 40, 20)).toBe('rotate(45 30 30)');
  });
});
