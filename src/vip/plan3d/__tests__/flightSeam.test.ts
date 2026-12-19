import { describe, expect, it } from 'vitest';
import { flightEndRect, seatPitchRange, seatProjection } from '../panorama';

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

  // La dernière image de chaque vol (mesures du rendu du 19/12) : 83° de haut, tangage −4°, 1 080 × 1 662, centre du
  // panorama (200° × 105°, latitude −65° à +40°). La vue assise s'ouvre à 80° et −4° : la vidéo, agrandie de
  // tan 41,5° / tan 40°, montre alors exactement la même chose, tant qu'aucune borne ne déplace le regard.
  it('sur un téléphone, la vue assise s’ouvre sur la caméra de la dernière image, sans qu’aucune borne ne joue', () => {
    const CARD = 324; // hauteur de la carte d'une table, mesurée (848 − 539 + marge)
    for (const [w, h] of [[390, 848], [402, 874], [375, 667], [360, 740], [393, 852], [430, 932], [440, 956]]) {
      const win = h - CARD;
      const { tv, c } = seatProjection(w / h, h, win, 80);
      const { p0, p1 } = seatPitchRange(tv, c, -65, 40);
      expect(-4).toBeGreaterThanOrEqual(p0);
      expect(-4).toBeLessThanOrEqual(p1); // le tangage reste celui de la vidéo
      const end = flightEndRect(w, h, win);
      const vw = end.h * (1080 / 1662);
      expect(end.cx - vw / 2).toBeLessThanOrEqual(0); // la vidéo couvre les côtés
      expect(end.cx + vw / 2).toBeGreaterThanOrEqual(w);
      // … et le haut de l'écran. Limite connue : sur les plus grands téléphones (430 × 932, 440 × 956), la vidéo à 83°
      // n'a pas d'image pour les 1 à 8 px du haut, sous la barre du titre.
      expect(end.cy - end.h / 2).toBeLessThanOrEqual(8);
      expect(end.cy + end.h / 2).toBeGreaterThanOrEqual(win); // jusqu'à la carte
    }
  });
});
