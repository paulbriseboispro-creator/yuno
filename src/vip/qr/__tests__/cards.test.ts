import { describe, expect, it } from 'vitest';
import { chunk, fileSlug, labelFontSize, parseQrCards, uniqueNames } from '../print/cards';

const TOK = 'a'.repeat(24);

describe('QR à imprimer', () => {
  it('lit la réponse de vip_table_qr_ensure et écarte l’illisible', () => {
    const cards = parseQrCards([
      { table_id: 't1', label: ' 12 ', zone_id: 'z1', token: TOK },
      { table_id: 't2', label: '', zone_id: null, token: TOK },
      { table_id: 't3', label: '3', token: 'pas-un-jeton' },
      null,
    ], { z1: 'VIP' });
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ label: '12', category: 'VIP', zoneId: 'z1' });
    expect(cards[1].label).toBe('t2');
    expect(parseQrCards('x')).toEqual([]);
  });
  it('fabrique des noms de fichier sûrs et uniques', () => {
    expect(fileSlug('U1 / Bar')).toBe('u1-bar');
    expect(fileSlug('Étage ✦')).toBe('etage');
    expect(fileSlug('✦')).toBe('table');
    expect(uniqueNames(['12', '12', 'U1'], 'png')).toEqual(['table-12.png', 'table-12-2.png', 'table-u1.png']);
  });
  it('découpe en feuilles de 6', () => {
    expect(chunk([1, 2, 3, 4, 5, 6, 7], 6)).toEqual([[1, 2, 3, 4, 5, 6], [7]]);
    expect(chunk([], 6)).toEqual([]);
  });
  it('un numéro court est grand, un long se réduit sans devenir illisible', () => {
    expect(labelFontSize('12', 100)).toBe(100);
    expect(labelFontSize('U12', 100)).toBe(100);
    expect(labelFontSize('Bar 12', 100)).toBe(72);
    expect(labelFontSize('Terrasse VIP 12', 100)).toBeLessThan(72);
    expect(labelFontSize('x'.repeat(60), 100)).toBe(45);
  });
});
