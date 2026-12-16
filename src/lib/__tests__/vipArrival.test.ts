import { describe, expect, it } from 'vitest';
import { vipArrivalCopy } from '@/lib/vipArrival';

const holder = { arrival: 'holder', holder_name: 'Thomas', guest_number: 0, entered: 1, total: 5, zone_name: 'Carré Or' };
const guest = { arrival: 'guest', holder_name: 'Thomas', guest_number: 2, entered: 2, total: 5, zone_name: 'Carré Or' };

describe('vipArrivalCopy (une notification par personne de la table)', () => {
  it('le titulaire arrive', () => {
    expect(vipArrivalCopy(holder, 'fr')).toEqual({ title: '🥂 Thomas est arrivé', body: 'Table de Thomas · 1/5 entrés — Carré Or' });
    expect(vipArrivalCopy(holder, 'en')).toEqual({ title: '🥂 Thomas has arrived', body: "Thomas's table · 1/5 in — Carré Or" });
    expect(vipArrivalCopy(holder, 'es')).toEqual({ title: '🥂 Thomas ha llegado', body: 'Mesa de Thomas · 1/5 dentro — Carré Or' });
  });
  it('un invité arrive (Thomas là ou pas)', () => {
    expect(vipArrivalCopy(guest, 'fr')).toEqual({ title: '🚪 Un invité de Thomas est à la porte', body: 'Invité 2 · Table de Thomas · 2/5 entrés — Carré Or' });
    expect(vipArrivalCopy(guest, 'en')).toEqual({ title: "🚪 One of Thomas's guests is at the door", body: "Guest 2 · Thomas's table · 2/5 in — Carré Or" });
    expect(vipArrivalCopy(guest, 'es')).toEqual({ title: '🚪 Un invitado de Thomas está en la puerta', body: 'Invitado 2 · Mesa de Thomas · 2/5 dentro — Carré Or' });
  });
  it('sans zone ni compte, et sans nom de titulaire', () => {
    expect(vipArrivalCopy({ arrival: 'guest', holder_name: '', guest_number: 1 }, 'fr'))
      .toEqual({ title: '🚪 Un invité de Client VIP est à la porte', body: 'Invité 1 · Table de Client VIP' });
  });
  it('ancienne « Arrivée VIP » (réservation, table d’une personne) : rien, l’appelant garde son texte', () => {
    expect(vipArrivalCopy({ guest_name: 'Marie', guest_count: 4 } as never, 'fr')).toBeNull();
    expect(vipArrivalCopy(null, 'fr')).toBeNull();
  });
});
