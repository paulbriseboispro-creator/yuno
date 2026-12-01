/**
 * Ce que montrent les volets de lecture (« Voir ») d'une soirée partagée, outil
 * par outil, à la partie qui ne tient pas cet outil.
 */

export type TicketState = 'on_sale' | 'soon' | 'sold_out' | 'hidden' | 'closed';

export interface PeekTicket {
  name: string;
  pack?: string;
  price: number;
  sold: number;
  /** null = sans limite. */
  stock: number | null;
  state: TicketState;
  /** « S'ouvre quand « Early » est complet », « En vente jusqu'au 12 déc. »… */
  when?: string;
  drink?: string;
  entryBefore?: string;
  today: number;
}

export interface PeekGuestList {
  name: string;
  holder: string;
  quota: number | null;
  signed: number;
  entered: number;
  until?: string;
  drink?: string;
  closed?: boolean;
}

export interface PeekFormula {
  name: string;
  zone: string;
  price: number;
  guests: number;
  reserved: number;
  stock: number;
  payment: 'deposit' | 'full' | 'on_site';
  deposit?: number;
}

export interface PeekTable {
  label: string;
  x: number;
  y: number;
  zone: 'carre' | 'mezz' | 'dj';
  status: 'free' | 'reserved' | 'held';
}

export interface PeekVipBooking {
  name: string;
  formula: string;
  guests: number;
  table?: string;
  status: 'paid' | 'placed' | 'arrived' | 'on_site';
  note?: string;
}

export interface PeekDoorMember {
  name: string;
  role: string;
  from: string;
  status: 'accepted' | 'invited';
}

export interface PeekLink {
  owner: string;
  label: string;
  network: string;
  clicks: number;
  sales: number;
  /** null = la partie qui regarde n'a pas le droit de voir les montants. */
  revenue: number | null;
  /** Ligne qui résume tous les liens d'une partie (repli sans la lecture serveur). */
  byParty?: boolean;
}

/** Un partenaire fait à la main (lien + page de stats, sans compte Yuno). */
export interface PeekPartner {
  name: string;
  role: string;
  owner: string;
  clicks: number;
  sales: number;
  revenue: number | null;
  /** null = jamais ouverte ; absent = la base ne le dit pas encore. */
  statsOpened?: string | null;
}

export interface PeekPromo {
  code: string;
  owner: string;
  discount: string;
  applies: string;
  used: number;
  limit: number | null;
  active: boolean;
}

export interface PeekData {
  updatedAt: string;
  ticketing: { mode: string; maxPerPerson: number; tickets: PeekTicket[] };
  guestlists: PeekGuestList[];
  tables: { formulas: PeekFormula[]; plan: PeekTable[]; mode: string };
  vip: { bookings: PeekVipBooking[] };
  door: { team: PeekDoorMember[]; lastNight?: { entered: number; expected: number } };
  page: { description: string; genres: string[]; lineup: string[]; visibility: string; ageMin: number; dress?: string };
  links: PeekLink[];
  partners: PeekPartner[];
  promos: PeekPromo[];
}
