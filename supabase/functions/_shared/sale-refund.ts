// Remboursement d'une vente (commande de boissons, billet, table VIP) : ce qui
// peut être rendu, ce que devient la vente, et qui a le droit de le faire.
//
// PUR et SANS IMPORT : le front l'importe tel quel (Remboursements, service VIP)
// pour afficher exactement le plafond que le serveur appliquera, et les tests
// vitest le couvrent (src/lib/__tests__/saleRefund.test.ts). Appelé par
// owner-refund, cancel-ticket et stripe-webhook `charge.refunded`.
//
// Tous les montants sont calculés en CENTIMES : `refund_amount` est cumulatif,
// et des additions de flottants successives (5,10 + 4,90 …) finissaient par
// laisser un reste d'un centime qui empêchait la vente de passer « remboursée ».

export type SaleKind = "order" | "ticket" | "table_reservation";

export const SALE_TABLE: Record<SaleKind, "orders" | "tickets" | "table_reservations"> = {
  order: "orders",
  ticket: "tickets",
  table_reservation: "table_reservations",
};

export function isSaleKind(v: unknown): v is SaleKind {
  return v === "order" || v === "ticket" || v === "table_reservation";
}

type Num = number | string | null | undefined;

/** Colonnes de la vente lues pour le plafond (noms de la base). */
export interface SaleAmounts {
  /** orders.total */
  total?: Num;
  /** tickets.total_price / table_reservations.total_price */
  total_price?: Num;
  service_fee?: Num;
  insurance_fee?: Num;
  management_fee?: Num;
  deposit?: Num;
  fee_absorbed?: boolean | null;
  refund_amount?: Num;
  /** table_reservations.charged_total : ce que la session Stripe a prélevé (euros), posé au checkout. */
  charged_total?: Num;
}

export function toCents(v: Num): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function fromCents(c: number): number {
  return Math.round(c) / 100;
}

/**
 * Plafond remboursable CÔTÉ CLUB, en centimes : ce que le client a payé moins
 * les frais Yuno qu'il a payés lui-même. Yuno ne rend jamais ses frais ; s'ils
 * ont été absorbés par le club (`fee_absorbed`), le client ne les a pas payés à
 * part et tout ce qu'il a versé est remboursable.
 *
 * - commande : total − frais de service ;
 * - billet : total − frais de service − assurance annulation (l'assurance est
 *   consommée, et elle revient à Yuno : le club n'a pas à la rendre) ;
 * - table : l'ACOMPTE seul — `total_price` porte le budget complet de la table,
 *   jamais débité au checkout. Repli historique sans acompte : total − frais.
 */
export function refundCapCents(kind: SaleKind, s: SaleAmounts): number {
  const absorbed = s.fee_absorbed === true;
  if (kind === "order") {
    return Math.max(0, toCents(s.total) - (absorbed ? 0 : toCents(s.service_fee)));
  }
  if (kind === "ticket") {
    return Math.max(0, toCents(s.total_price) - (absorbed ? 0 : toCents(s.service_fee)) - toCents(s.insurance_fee));
  }
  const deposit = toCents(s.deposit);
  if (deposit > 0) return deposit;
  return Math.max(0, toCents(s.total_price) - toCents(s.service_fee) - (absorbed ? 0 : toCents(s.management_fee)));
}

/**
 * Plafond d'une table ANNULÉE PAR L'ORGANISATEUR (décision D10) : tout ce que le
 * client a payé en ligne, frais de service compris — seuls les frais Stripe
 * restent au vendeur. `chargeAmountCents` est le montant réellement encaissé,
 * lu chez Stripe (c'est la vérité, y compris quand le client a payé les frais
 * d'un vendeur qui les absorbe) ; sans lui, repli sur l'acompte plus les frais
 * de gestion que le client a payés à part. Une annulation à l'initiative du
 * client garde `refundCapCents` (acompte seul).
 */
export function tableCancelCapCents(s: SaleAmounts, chargeAmountCents?: number | null): number {
  const charged = Math.round(Number(chargeAmountCents));
  if (Number.isFinite(charged) && charged > 0) return charged;
  // Montants posés au checkout (ceux de la session) : la vérité quand Stripe ne répond pas.
  const stored = toCents(s.charged_total);
  if (stored > 0) return stored;
  const deposit = toCents(s.deposit);
  if (deposit <= 0) return 0;
  return deposit + (s.fee_absorbed === true ? 0 : toCents(s.management_fee));
}

/**
 * Part de la commission Yuno (application fee) pas encore rendue, en centimes — jamais négative, jamais au-delà de la
 * commission. En charge directe Stripe ne rend la commission qu'au PRORATA de chaque remboursement : une table annulée par
 * l'organisateur après un remboursement partiel en laisse une part au vendeur, que l'annulation (D10 : tout est rendu,
 * seuls les frais Stripe restent) doit solder.
 */
export function remainingApplicationFeeCents(feeCents: Num, refundedCents: Num): number {
  const fee = Math.round(Number(feeCents));
  if (!Number.isFinite(fee) || fee <= 0) return 0;
  const done = Math.round(Number(refundedCents));
  const rest = fee - (Number.isFinite(done) && done > 0 ? done : 0);
  return Math.min(fee, Math.max(0, rest));
}

/** Déjà rendu au client (cumul), en centimes. */
export function alreadyRefundedCents(s: SaleAmounts): number {
  return Math.max(0, toCents(s.refund_amount));
}

/** Ce qu'il reste à rendre, en centimes. */
export function remainingRefundableCents(kind: SaleKind, s: SaleAmounts): number {
  return Math.max(0, refundCapCents(kind, s) - alreadyRefundedCents(s));
}

/**
 * Frais Stripe estimés d'un paiement (1,5 % + 0,25 €), en centimes. Le vendeur
 * les a payés à l'encaissement et Stripe ne les rend pas : le remboursement de
 * la PORTE (staff-cancel, « remboursement net ») les garde.
 */
export function doorStripeFeeCents(totalCents: number): number {
  return Math.round(Math.max(0, totalCents) * 0.015) + 25;
}

/**
 * Part de la `k`-ième unité (0 = la première) quand `totalCents` se partage en
 * `units` parts : floor(total·(k+1)/n) − floor(total·k/n). Les parts diffèrent
 * d'un centime au plus et leur somme vaut EXACTEMENT le total — rendre les
 * places une à une ne laisse jamais un centime de trop ni de moins. Même calcul
 * en SQL pour les places de la jauge (`door_refund_ticket_place`).
 */
export function unitShareCents(totalCents: number, units: number, k: number): number {
  const n = Math.max(1, Math.floor(units));
  const i = Math.floor(k);
  if (i < 0 || i >= n) return 0;
  const t = Math.max(0, Math.round(totalCents));
  return Math.floor((t * (i + 1)) / n) - Math.floor((t * i) / n);
}

export interface DoorPlaceRefundInput {
  /** `refundCapCents('ticket', billet)` : frais Yuno et assurance jamais rendus. */
  capCents: number;
  /** `doorStripeFeeCents(total du billet)` : frais Stripe du paiement entier. */
  stripeFeeCents: number;
  /** Places nominatives du billet (lignes `ticket_attendees`). */
  places: number;
  /** Places déjà remboursées une à une, avant celle-ci. */
  placesRefunded: number;
  /** `tickets.refund_amount` : tout ce qui a déjà été rendu sur le billet. */
  alreadyRefundedCents: number;
}

/**
 * Remboursement à la porte d'UNE place d'un billet nominatif (un ami nommé à
 * l'achat, refusé à l'entrée) : sa part du remboursement net du billet entier
 * (plafond côté club − frais Stripe), plafonnée par ce qui reste à rendre.
 * Rembourser toutes les places une à une rend exactement ce que rendrait le
 * remboursement du billet entier, au centime près.
 */
export function doorPlaceRefundCents(i: DoorPlaceRefundInput): number {
  const net = Math.max(0, Math.round(i.capCents) - Math.round(i.stripeFeeCents));
  const share = unitShareCents(net, i.places, i.placesRefunded);
  return Math.max(0, Math.min(share, net - Math.max(0, Math.round(i.alreadyRefundedCents))));
}

export interface RefundPlan {
  /** Montant de CE remboursement. */
  amountCents: number;
  /** `refund_amount` une fois ce remboursement fait. */
  cumulativeCents: number;
  /** La vente est entièrement rendue : elle passe « remboursée ». */
  isFull: boolean;
}

/**
 * Remboursement demandé depuis Yuno (Console, super admin, assurance). Le montant
 * demandé est ramené à ce qui reste ; `null` = plus rien à rendre ou montant nul.
 */
export function planRefund(capCents: number, alreadyCents: number, requestedCents: number): RefundPlan | null {
  const remaining = Math.max(0, capCents - Math.max(0, alreadyCents));
  const amount = Math.min(Math.max(0, Math.round(requestedCents)), remaining);
  if (amount <= 0) return null;
  const cumulative = Math.max(0, alreadyCents) + amount;
  return { amountCents: amount, cumulativeCents: cumulative, isFull: cumulative >= capCents };
}

export interface ChargeRefundPlan {
  /** `refund_amount` à écrire : le cumul Stripe (`charge.amount_refunded`). */
  cumulativeCents: number;
  /** Ce que Yuno ne connaissait pas encore. 0 = déjà enregistré (rejeu, ou remboursement fait depuis Yuno). */
  deltaCents: number;
  isFull: boolean;
}

/**
 * Remboursement constaté chez Stripe (`charge.refunded`), fait depuis Yuno OU
 * depuis le tableau de bord Stripe du pro (charge directe). `amount_refunded`
 * est CUMULÉ : la base retient le plus grand cumul vu, jamais moins — un
 * événement en retard ou rejoué ne fait rien. Totale dès que le client a
 * récupéré le plafond côté club, ou que toute la charge est rendue.
 */
export function planChargeRefund(
  capCents: number,
  alreadyCents: number,
  chargeAmountCents: number,
  chargeRefundedCents: number,
): ChargeRefundPlan {
  const cumulative = Math.max(0, Math.round(chargeRefundedCents));
  return {
    cumulativeCents: cumulative,
    deltaCents: Math.max(0, cumulative - Math.max(0, alreadyCents)),
    isFull: cumulative > 0 && (cumulative >= capCents || cumulative >= chargeAmountCents),
  };
}

/**
 * Ce qu'on écrit sur la vente quand elle devient entièrement remboursée. Une
 * commande remboursée ne se sert plus : son jeton est consommé et elle sort de
 * l'écran du bar. Les effets d'un billet (places rendues à la jauge, consos
 * annulées) sont portés par le trigger `trg_release_refunded_ticket`.
 */
export function fullRefundPatch(kind: SaleKind): Record<string, unknown> {
  return kind === "order"
    ? { status: "refunded", archived: true, token_used: true }
    : { status: "refunded" };
}

/** Une partie de la soirée qui a pu ENCAISSER une vente. */
export interface SaleParty {
  party: "venue" | "organizer";
  id: string;
  /** Son compte Stripe Connect (`venues.stripe_account_id`, `profiles.stripe_connect_account_id`). */
  accountId: string | null;
}

export type SaleCollector = Pick<SaleParty, "party" | "id">;

/**
 * Les parties d'une soirée, la PRINCIPALE d'abord : le club qui la mène
 * (`venue_id`), sinon l'organisateur qui la mène (`organizer_user_id`), puis
 * les partenaires. C'est l'ordre du checkout (club effectif, puis
 * organisateur effectif).
 */
export function saleParties(
  ev: {
    venue_id?: string | null;
    partner_venue_id?: string | null;
    organizer_user_id?: string | null;
    partner_organizer_id?: string | null;
  },
  accounts: { venues: Record<string, string | null>; organizers: Record<string, string | null> },
): SaleParty[] {
  const out: SaleParty[] = [];
  const add = (party: SaleParty["party"], id: string | null | undefined) => {
    if (!id || out.some((p) => p.party === party && p.id === id)) return;
    out.push({ party, id, accountId: (party === "venue" ? accounts.venues[id] : accounts.organizers[id]) ?? null });
  };
  add("venue", ev.venue_id);
  add("organizer", ev.organizer_user_id);
  add("venue", ev.partner_venue_id);
  add("organizer", ev.partner_organizer_id);
  return out;
}

/**
 * Qui a ENCAISSÉ la vente — et donc qui la rembourse. En charge directe,
 * l'argent arrive sur le compte Stripe d'une partie et c'est de ce compte
 * qu'il repart : seule cette partie décide de le rendre (décision de Paul,
 * 30/09 : « c'est l'organisateur principal qui les gère, c'est sur son compte
 * que tout l'argent est viré »). Un partenaire de collab ou un co-hôte ne
 * rembourse jamais avec l'argent d'un autre.
 *
 * Le compte de la vente (`stripe_connected_account_id`) désigne la partie ;
 * sans compte (ancienne charge plateforme) ou sans correspondance, c'est la
 * partie PRINCIPALE. Une commande de boissons revient toujours au club du bar.
 */
export function saleCollector(
  kind: SaleKind,
  connectedAccountId: string | null | undefined,
  parties: SaleParty[],
): SaleCollector | null {
  const pick = (p: SaleParty | undefined): SaleCollector | null => (p ? { party: p.party, id: p.id } : null);
  if (kind === "order") return pick(parties.find((p) => p.party === "venue"));
  if (connectedAccountId) {
    const match = parties.find((p) => p.accountId && p.accountId === connectedAccountId);
    if (match) return pick(match);
  }
  return pick(parties[0]);
}

/** Les droits de l'appelant sur l'ENCAISSEUR de la vente, vérifiés côté serveur. */
export interface CollectorRights {
  /** Super admin (support plateforme). */
  isAdmin: boolean;
  /** Propriétaire du club encaisseur, ou manager avec le droit « Remboursements » (`can_manage_refunds`). */
  clubRefunder: boolean;
  /** L'organisateur encaisseur lui-même, ou un membre de son équipe autorisé à rembourser (admin, ou `can_refund`). */
  orgRefunder: boolean;
}

/**
 * Qui peut rembourser une vente : son encaisseur (et ceux à qui il a délégué ce
 * droit), et le super admin. Miroir exact de ce que la Console propose.
 */
export function refundAllowed(collector: SaleCollector | null, r: CollectorRights): boolean {
  if (r.isAdmin) return true;
  if (!collector) return false;
  return collector.party === "venue" ? r.clubRefunder : r.orgRefunder;
}

/**
 * Qui tient les OPÉRATIONS (billets, tables, porte) d'une soirée en collab.
 * Miroir exact de `collab_domain_holder(resp, mode, 'operations')` (SQL) :
 * la clé `operations`, sinon l'ancien vocabulaire (`ticketing` / `operations`
 * concordants), sinon le préréglage du mode (« le club pilote » = le club,
 * sinon les deux).
 */
export function operationsHolder(resp: unknown, mode: string | null | undefined): "venue" | "organizer" | "both" {
  const ok = (v: unknown): v is "venue" | "organizer" | "both" => v === "venue" || v === "organizer" || v === "both";
  const r = resp && typeof resp === "object" ? (resp as Record<string, unknown>) : null;
  if (r && ok(r.operations)) return r.operations;
  if (r && ok(r.ticketing) && (r.operations === undefined || r.operations === r.ticketing)) return r.ticketing;
  return mode === "org_hosted" ? "venue" : "both";
}

/**
 * Le club qui tient les tables d'une soirée peut rembourser (ou annuler) une
 * TABLE encaissée par l'organisateur (décision de Paul, 30/11) : l'argent part
 * du compte Stripe de l'organisateur, qui est toujours prévenu, et une demande
 * de remboursement lui est envoyée si Stripe refuse. Seulement une table, et
 * seulement si le club a les Opérations et le droit de rembourser chez lui
 * (propriétaire ou manager « Remboursements »).
 */
export function partnerOpsRefundAllowed(p: {
  kind: SaleKind;
  collector: SaleCollector | null;
  /** L'appelant peut rembourser pour le club de la soirée (lead ou partenaire). */
  callerClubRefunder: boolean;
  opsHolder: "venue" | "organizer" | "both";
}): boolean {
  return p.kind === "table_reservation"
    && p.collector?.party === "organizer"
    && p.callerClubRefunder
    && (p.opsHolder === "venue" || p.opsHolder === "both");
}
