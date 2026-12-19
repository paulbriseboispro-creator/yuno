import { describe, expect, it } from 'vitest';
import { flightEndRect, seatProjection } from '../panorama';

/**
 * Raccord entre la fin d'une descente (vidéo) et la vue assise. Mesuré en ligne le 19/12 sur un écran de 390 × 848 :
 * la fin du vol était calculée avec la carte de la ZONE (haut à 723 px) alors que la vue assise se cadre sur la carte
 * de la TABLE (haut à 539 px) : 149 px d'écart, que le client voyait comme un saut de perspective.
 */
describe('fin de vol et vue assise', () => {
  const W = 390;
  const H = 848;

  it('la dernière image de la vidéo est centrée sur le centre optique de la vue assise', () => {
    for (const win of [0, 420, 539, 723]) {
      const { c } = seatProjection(W / H, H, win, 80);
      const end = flightEndRect(W, H, win);
      expect(end.cy).toBeCloseTo(((1 - c) / 2) * H, 6);
      expect(end.cx).toBe(W / 2);
    }
  });

  it('la vidéo à 83° est agrandie pour recouvrir la vue à 80°', () => {
    const end = flightEndRect(W, H, 539);
    expect(end.h / H).toBeCloseTo(Math.tan((41.5 * Math.PI) / 180) / Math.tan((40 * Math.PI) / 180), 6);
    // Elle couvre tout l'écran, haut et bas.
    expect(end.cy - end.h / 2).toBeLessThanOrEqual(0);
    expect(end.cy + end.h / 2).toBeGreaterThanOrEqual(H);
  });

  it('mesurer sur la carte de la zone au lieu de celle de la table décale la vidéo de 149 px', () => {
    const wrong = flightEndRect(W, H, 723);
    const right = flightEndRect(W, H, 539);
    expect(Math.round(wrong.cy - right.cy)).toBe(149);
    // Avec la mauvaise carte, une bande de l'écran restait découverte en haut.
    expect(wrong.cy - wrong.h / 2).toBeGreaterThan(100);
  });
});
