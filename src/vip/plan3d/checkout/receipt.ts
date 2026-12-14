/**
 * « Vos infos » de la réservation en 3D (lot B) : ce que montre le reçu, et où renvoient « Changer ». Pur, testé.
 *
 * Aucun montant n'est calculé ici : tout vient de `calculatePricing` de `TableCheckout` (miroir de
 * `create-table-checkout`). Le reçu ne fait que RANGER ces montants comme la maquette (écran `c6`) ; le seul chiffre
 * dérivé est le prix par personne, jamais envoyé au serveur (écart E4 du plan).
 */
import { tableShareHref } from '../urls';
import { inPoly } from '../model';
import type { Manifest3d } from '../types';

/** Ce que rend `calculatePricing` (TableCheckout), dans la forme utile au reçu. */
export interface Table3dPricing {
  /** Prix de la table après remise (minimum + supplément − remise). */
  totalPrice: number;
  /** Acompte payé en ligne, après remise (0 pour une formule réglée sur place). */
  deposit: number;
  managementFee: number;
  /** Ce qui part maintenant : acompte + frais. */
  toPay: number;
  /** Ce qui reste à régler au club. */
  remainingBalance: number;
  discount: number;
}

export interface Table3dPackPrice {
  basePrice: number;
  baseCapacity: number;
  extraPersonPrice: number;
  maxExtraPersons: number;
  paymentMode?: 'online' | 'on_site';
}

export interface Table3dReceipt {
  /** Prix de la formule pour sa capacité de base (« Minimum en consommation »). */
  minimum: number;
  /** Personnes au-delà de la capacité de base, et leur montant (écart E5) ; 0 = pas de ligne. */
  extraGuests: number;
  extraAmount: number;
  /** Remise (code promo ou promoteur) ; 0 = pas de ligne. */
  discount: number;
  /** Frais de service (0 = pas de ligne : formule réglée sur place). */
  fee: number;
  /** Tout ce que la table coûte au client, frais compris. */
  total: number;
  guests: number;
  /** Total ÷ personnes, arrondi à l'euro supérieur (affichage seul, E4). */
  perPerson: number;
  /** Payé maintenant en ligne (acompte + frais). */
  online: number;
  /** Réglé au club, le soir même. */
  atClub: number;
  /** Rien en ligne : formule « réglé sur place ». */
  onSite: boolean;
  /** Tout est payé en ligne (pas d'acompte) : la ligne dit « Payé en ligne », pas « Acompte ». */
  fullOnline: boolean;
}

const cents = (v: number) => Math.round(v * 100) / 100;

/** Range les montants du calcul existant dans les lignes du reçu de la maquette. */
export function buildTable3dReceipt(pack: Table3dPackPrice, pricing: Table3dPricing, guestCount: number): Table3dReceipt {
  const guests = Math.min(Math.max(Math.floor(guestCount) || 1, 1), pack.baseCapacity + pack.maxExtraPersons);
  const extraGuests = Math.max(0, Math.min(guests - pack.baseCapacity, pack.maxExtraPersons));
  const onSite = pack.paymentMode === 'on_site';
  const fee = onSite ? 0 : cents(pricing.managementFee);
  const total = cents(pricing.totalPrice + fee);
  const atClub = onSite ? cents(pricing.totalPrice) : cents(Math.max(0, pricing.remainingBalance));
  return {
    minimum: cents(pack.basePrice),
    extraGuests,
    extraAmount: cents(extraGuests * pack.extraPersonPrice),
    discount: cents(pricing.discount),
    fee,
    total,
    guests,
    perPerson: guests > 0 ? Math.ceil(total / guests - 1e-9) : total,
    online: onSite ? 0 : cents(pricing.toPay),
    atClub,
    onSite,
    fullOnline: !onSite && atClub < 0.005,
  };
}

/** Montant à la française de la maquette : « 800 € », « 166,40 € » (deux décimales seulement s'il y a des centimes). */
export function formatReceiptMoney(v: number, locale: string): string {
  const n = cents(v);
  const hasCents = Math.abs(n - Math.round(n)) > 0.004;
  return `${n.toLocaleString(locale, { minimumFractionDigits: hasCents ? 2 : 0, maximumFractionDigits: 2 })} €`;
}

/** Valeur de `guests=` qui demande à la salle de rouvrir sur « Vous serez combien ? ». */
export const ASK_GROUP = 'ask';

/**
 * Retour à la salle depuis « Vos infos » : la page Billets de la soirée, avec `?table=` (la salle rouvre à cette
 * table ; si elle est prise, la vue de haut dit « La table N est déjà prise »). `askGroup` : rouvrir sur la question
 * du nombre de personnes (« Changer »).
 */
export function roomReturnHref(basePath: string, tableId: string, opts: { askGroup?: boolean } = {}): string {
  const href = tableShareHref(`${basePath.replace(/\/+$/, '')}/billets`, tableId);
  return opts.askGroup ? `${href}&guests=${ASK_GROUP}` : href;
}

export type Table3dDecision = 'pending' | 'on' | 'taken' | 'off';

/**
 * Ce que fait le paiement d'une adresse `from=3d` : la page de la maquette (`on`) seulement si la table est encore
 * choisissable ; `taken` = prise ou bloquée entre-temps (retour à la salle) ; `off` = l'écran d'aujourd'hui
 * (table inconnue, autre formule, groupe trop grand, pas de plan). `pending` tant que les données manquent.
 */
export function decideTable3d(input: {
  from3d: boolean;
  tableId: string | null;
  ready: boolean;
  action: 'none' | 'select' | 'upsell' | 'too_small' | null;
}): Table3dDecision {
  if (!input.from3d || !input.tableId) return 'off';
  if (!input.ready) return 'pending';
  if (input.action === 'select') return 'on';
  if (input.action === 'none') return 'taken';
  return 'off';
}

/** « Table 3 » → « 3 » (le message « La table 3 est déjà prise » porte déjà le mot). Un nom libre reste tel quel. */
export function tableNumberLabel(name: string): string {
  const n = name.trim();
  return n.replace(/^(table|mesa)\s+/i, '') || n;
}

/**
 * Ce que le billet écrit sous « TABLE N » : « Backstage · Pasillo » (secteur du paquet 3D · catégorie) quand la table
 * est dans un secteur nommé et que ce nom diffère de la catégorie, sinon la catégorie seule. Le secteur d'une table est
 * celui dont le polygone de la vue de haut contient son centre (même règle que la salle, `buildModel`).
 */
export function ticketZoneLabel(
  manifest: Pick<Manifest3d, 'sectors' | 'tables'> | null | undefined,
  tableId: string,
  categoryName: string | null,
): string | null {
  const c = manifest?.tables?.[tableId]?.at?.top?.c;
  const sector = c ? manifest?.sectors?.find((s) => s.poly?.top && inPoly(c, s.poly.top)) : undefined;
  const sectorName = sector?.name?.trim() || null;
  const cat = categoryName?.trim() || null;
  if (!sectorName) return cat;
  if (!cat) return sectorName;
  return sectorName.toLocaleLowerCase() === cat.toLocaleLowerCase() ? cat : `${sectorName} · ${cat}`;
}
