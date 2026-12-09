/**
 * Règles PURES du service de commande par le QR de table (page publique `/q/<jeton>`). Aucune dépendance au réseau ni à
 * React : tout ce qui se décide ici est testé (`__tests__/rules.test.ts`).
 *
 * Décisions de Paul qui se lisent dans ce fichier : prénom seul ; jamais un montant cumulé (seul « il vous reste X €
 * inclus » tant qu'il reste du crédit) ; chaque commande est relue par un serveur ; rien n'est payé en ligne.
 */
import type { TableMenuItem } from '@/lib/tableBottles';

// ── Jetons ────────────────────────────────────────────────────────────────────────────────────────────────────────
const QR_TOKEN = /^[0-9a-f]{24}$/;
const CLIENT_TOKEN = /^[0-9a-f]{48}$/;

/** Jeton imprimé sur le QR (24 hexadécimaux, `vip_table_qr_ensure`). */
export function isQrToken(v: unknown): v is string {
  return typeof v === 'string' && QR_TOKEN.test(v);
}

/** Jeton rendu par `vip_qr_verify_code` (48 hexadécimaux). */
export function isClientToken(v: unknown): v is string {
  return typeof v === 'string' && CLIENT_TOKEN.test(v);
}

/** Clé d'appareil (le serveur veut 16 à 64 caractères) : 32 hexadécimaux au hasard. */
export function newDeviceKey(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(random(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isDeviceKey(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 16 && v.length <= 64;
}

// ── Saisies ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Le code est à 3 chiffres : tout le reste est retiré (collage, espaces, lettres). */
export function sanitizeCodeInput(raw: string): string {
  return (raw ?? '').replace(/\D/g, '').slice(0, 3);
}

export function isCompleteCode(code: string): boolean {
  return /^[0-9]{3}$/.test(code);
}

/** Prénom seul : le premier mot, lettres / apostrophe / tiret, 40 caractères au plus. « Marie Dupont » → « Marie ». */
export function sanitizeFirstName(raw: string): string {
  const first = (raw ?? '').trim().split(/\s+/)[0] ?? '';
  return first.replace(/[^\p{L}'’-]/gu, '').slice(0, 40);
}

/** Pendant la frappe : on garde les espaces (sinon « Jean Pierre » devient impossible à écrire), on coupe au retour. */
export function typingFirstName(raw: string): string {
  return (raw ?? '').replace(/[^\p{L}'’\- ]/gu, '').slice(0, 40);
}

/** Note pour le serveur : 200 caractères au plus (limite du serveur), espaces de bord retirés. */
export function sanitizeNote(raw: string): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

// ── Vérification du code ──────────────────────────────────────────────────────────────────────────────────────────
export type VerifyOutcome =
  | { kind: 'ok'; token: string }
  | { kind: 'wrong'; attemptsLeft: number }
  | { kind: 'device_blocked' }
  | { kind: 'code_locked' }
  | { kind: 'no_session' }
  | { kind: 'ordering_closed' }
  | { kind: 'error' };

/** Lit la réponse brute de `vip_qr_verify_code`. Une réponse illisible est une erreur, jamais un succès. */
export function readVerify(res: unknown): VerifyOutcome {
  const o = (res && typeof res === 'object' ? res : {}) as Record<string, unknown>;
  if (o.ok === true) return isClientToken(o.token) ? { kind: 'ok', token: o.token } : { kind: 'error' };
  switch (o.reason) {
    case 'wrong_code': {
      const left = Number(o.attempts_left);
      return { kind: 'wrong', attemptsLeft: Number.isFinite(left) ? Math.min(3, Math.max(0, Math.trunc(left))) : 0 };
    }
    case 'device_blocked': return { kind: 'device_blocked' };
    case 'code_locked': return { kind: 'code_locked' };
    case 'no_session': return { kind: 'no_session' };
    case 'ordering_closed': return { kind: 'ordering_closed' };
    default: return { kind: 'error' };
  }
}

// ── Raisons de refus des autres RPC → phrase ──────────────────────────────────────────────────────────────────────
/** Clé de traduction (sans le préfixe `vip.qr.`) de la phrase qui explique un refus de commande ou d'appel. */
export function reasonKey(reason: unknown): string {
  switch (reason) {
    case 'session_closed': return 'err.session_closed';
    case 'ordering_closed': return 'err.ordering_closed';
    case 'table_not_open': return 'err.table_not_open';
    case 'too_many_orders': return 'err.too_many_orders';
    case 'too_soon': return 'err.too_soon';
    case 'item_unavailable': return 'err.item_unavailable';
    case 'invalid_items':
    case 'invalid_quantity':
    case 'invalid_kind': return 'err.invalid';
    default: return 'err.generic';
  }
}

/** Ces refus veulent dire « la table n'est plus à toi » : on oublie le jeton et on revient à la saisie du code. */
export function endsSession(reason: unknown): boolean {
  return reason === 'session_closed' || reason === 'table_not_open';
}

// ── États d'une commande, tels que le client les voit ─────────────────────────────────────────────────────────────
export type ClientOrderStage = 'review' | 'preparing' | 'served' | 'refused' | 'cancelled';

/** `pending` = à relire · `confirmed` / `preparing` = acceptée, en préparation · `served` · `refused` · `cancelled`. */
export function clientOrderStage(status: unknown): ClientOrderStage {
  switch (status) {
    case 'confirmed':
    case 'preparing': return 'preparing';
    case 'served': return 'served';
    case 'refused': return 'refused';
    case 'cancelled': return 'cancelled';
    default: return 'review';
  }
}

export interface QrOrderLine { name: string; quantity: number }
export interface QrOrder { id: string; status: string; created_at: string; items: QrOrderLine[] }
export interface QrRequestState { kind: 'call' | 'bill'; status: string }
export interface QrStatus {
  firstName: string | null;
  tableLabel: string | null;
  tableOpen: boolean;
  /** > 0 ou null : jamais un cumul au-delà du crédit. */
  includedLeft: number | null;
  /** L'équipe a levé le minimum de la table (20270107100000) : ni crédit ni « minimum atteint » à afficher. */
  minimumLifted: boolean;
  orders: QrOrder[];
  requests: QrRequestState[];
}

/** Lecture tolérante de `vip_qr_status` ; `null` si la session n'existe plus (ou réponse inutilisable). */
export function parseStatus(raw: unknown): { ok: true; status: QrStatus } | { ok: false; reason: string } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (o.ok !== true) return { ok: false, reason: typeof o.reason === 'string' ? o.reason : 'generic' };
  const left = Number(o.included_left);
  const orders: QrOrder[] = [];
  if (Array.isArray(o.orders)) {
    for (const r of o.orders) {
      if (!r || typeof r !== 'object') continue;
      const x = r as Record<string, unknown>;
      if (typeof x.id !== 'string') continue;
      const items: QrOrderLine[] = [];
      if (Array.isArray(x.items)) {
        for (const i of x.items) {
          const y = (i && typeof i === 'object' ? i : {}) as Record<string, unknown>;
          const q = Number(y.quantity);
          if (typeof y.name === 'string' && Number.isFinite(q) && q > 0) items.push({ name: y.name, quantity: Math.trunc(q) });
        }
      }
      orders.push({ id: x.id, status: typeof x.status === 'string' ? x.status : 'pending', created_at: typeof x.created_at === 'string' ? x.created_at : '', items });
    }
  }
  const requests: QrRequestState[] = [];
  if (Array.isArray(o.requests)) {
    for (const r of o.requests) {
      const x = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
      if ((x.kind === 'call' || x.kind === 'bill') && typeof x.status === 'string') requests.push({ kind: x.kind, status: x.status });
    }
  }
  return {
    ok: true,
    status: {
      firstName: typeof o.first_name === 'string' && o.first_name ? o.first_name : null,
      tableLabel: typeof o.table_label === 'string' && o.table_label ? o.table_label : null,
      tableOpen: o.table_open !== false,
      includedLeft: Number.isFinite(left) && left > 0 ? left : null,
      minimumLifted: o.minimum_lifted === true,
      orders,
      requests,
    },
  };
}

/** Une demande d'appel / d'addition est « en cours » tant qu'un serveur ne l'a pas close. */
export function requestOpen(requests: QrRequestState[], kind: 'call' | 'bill'): boolean {
  return requests.some((r) => r.kind === kind && (r.status === 'open' || r.status === 'ack'));
}

// ── « Il vous reste X € inclus » ──────────────────────────────────────────────────────────────────────────────────
/**
 * Ce que la page dit du crédit. Tant qu'il reste du crédit : `{ kind: 'left', amount }`. Ensuite : `{ kind: 'none' }` —
 * AUCUN montant, ni cumul, ni addition, ni « minimum atteint » chiffré (décision de Paul : ne jamais faire réaliser la
 * dépense). Le serveur ne rend déjà jamais autre chose que `included_left > 0` ou `null`.
 */
export function creditLine(includedLeft: number | null | undefined): { kind: 'left'; amount: number } | { kind: 'none' } {
  return typeof includedLeft === 'number' && Number.isFinite(includedLeft) && includedLeft > 0
    ? { kind: 'left', amount: Math.round(includedLeft * 100) / 100 }
    : { kind: 'none' };
}

export function formatEuro(amount: number, language: string): string {
  const whole = Math.abs(amount - Math.round(amount)) < 0.005;
  try {
    return new Intl.NumberFormat(language, { style: 'currency', currency: 'EUR', minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(amount);
  } catch {
    return `${whole ? Math.round(amount) : amount.toFixed(2)} €`;
  }
}

// ── La carte ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Un article de la carte du QR : le prix est `null` quand le club ne montre pas ses prix (« sans les prix »). */
export type QrMenuItem = Omit<TableMenuItem, 'price'> & { price: number | null };

export interface QrMenu { items: QrMenuItem[]; pricesHidden: boolean }

/** Lecture tolérante de `menu` (get_table_menu) : une ligne illisible est écartée, un prix nul = prix masqués. */
export function parseQrMenu(raw: unknown): QrMenu {
  if (!Array.isArray(raw)) return { items: [], pricesHidden: false };
  const items: QrMenuItem[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.name !== 'string') continue;
    const price = o.price === null || o.price === undefined ? null : Number(o.price);
    if (price !== null && (!Number.isFinite(price) || price < 0)) continue;
    const vol = Number(o.volume_cl);
    items.push({
      id: o.id,
      name: o.name,
      description: typeof o.description === 'string' && o.description ? o.description : null,
      category: typeof o.category === 'string' && o.category ? o.category : 'other',
      brand: typeof o.brand === 'string' && o.brand ? o.brand : null,
      volume_cl: Number.isFinite(vol) && vol > 0 ? vol : null,
      price,
      image_url: typeof o.image_url === 'string' && /^https:\/\//i.test(o.image_url) ? o.image_url : null,
      needs_mixer: !!o.needs_mixer,
      max_mixers: Number.isFinite(Number(o.max_mixers)) ? Number(o.max_mixers) : null,
      position: Number.isFinite(Number(o.position)) ? Number(o.position) : null,
    });
  }
  return { items, pricesHidden: items.length > 0 && items.every((i) => i.price === null) };
}

export const MENU_CATEGORY_ORDER = ['champagne', 'cognac', 'whisky', 'vodka', 'gin', 'rum', 'tequila', 'wine', 'soft', 'mixer', 'extra', 'other'];

/** Familles présentes, dans l'ordre de la carte de Yuno. */
export function menuCategories(items: QrMenuItem[]): string[] {
  const set = new Set(items.map((i) => i.category));
  return [...set].sort((a, b) => {
    const ia = MENU_CATEGORY_ORDER.indexOf(a);
    const ib = MENU_CATEGORY_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
}

/** Retire les accents et la casse : « Moët » se trouve en tapant « moet ». */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Famille + recherche → les familles et leurs articles, dans l'ordre de la carte. */
export function filterMenu(items: QrMenuItem[], category: string, search: string): { category: string; items: QrMenuItem[] }[] {
  const q = fold(search.trim());
  const cats = menuCategories(items).filter((c) => category === 'all' || c === category);
  const out: { category: string; items: QrMenuItem[] }[] = [];
  for (const c of cats) {
    const list = items
      .filter((i) => i.category === c && (!q || fold(`${i.name} ${i.brand ?? ''}`).includes(q)))
      .sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999));
    if (list.length) out.push({ category: c, items: list });
  }
  return out;
}

// ── Le panier ─────────────────────────────────────────────────────────────────────────────────────────────────────
export type Cart = Record<string, number>;

export function cartCount(cart: Cart): number {
  return Object.values(cart).reduce((a, b) => a + b, 0);
}

/** Ce que le serveur reçoit : `{menu_item_id, quantity}` seulement, prix relus en base, articles absents de la carte retirés. */
export function cartPayload(cart: Cart, menu: QrMenuItem[]): { menu_item_id: string; quantity: number }[] {
  const known = new Set(menu.map((m) => m.id));
  return Object.entries(cart)
    .filter(([id, q]) => known.has(id) && q > 0)
    .map(([id, q]) => ({ menu_item_id: id, quantity: Math.min(20, Math.max(1, Math.trunc(q))) }));
}

/** Retire du panier ce qui a quitté la carte entre deux lectures (bouteille cachée par le club en cours de soirée). */
export function pruneCart(cart: Cart, menu: QrMenuItem[]): Cart {
  const known = new Set(menu.map((m) => m.id));
  const next: Cart = {};
  for (const [id, q] of Object.entries(cart)) if (known.has(id)) next[id] = q;
  return next;
}

// ── Envoi rejouable : reconnaître une commande déjà partie ────────────────────────────────────────────────────────
/**
 * Après une coupure on ne sait pas si la commande est arrivée. Avant de renvoyer, on relit le statut : si une commande
 * NOUVELLE (absente de celles connues avant l'envoi) porte exactement ce panier, c'est la nôtre — on ne renvoie pas.
 * Comparaison par nom et quantité (le statut ne rend pas les identifiants d'articles).
 */
export function findSentOrder(orders: QrOrder[], knownIds: ReadonlySet<string>, cart: Cart, menu: QrMenuItem[]): QrOrder | null {
  const names = new Map(menu.map((m) => [m.id, m.name]));
  const want = new Map<string, number>();
  for (const [id, q] of Object.entries(cart)) {
    const n = names.get(id);
    if (n && q > 0) want.set(n, (want.get(n) ?? 0) + q);
  }
  if (want.size === 0) return null;
  for (const o of orders) {
    if (knownIds.has(o.id)) continue;
    const have = new Map<string, number>();
    for (const i of o.items) have.set(i.name, (have.get(i.name) ?? 0) + i.quantity);
    if (have.size === want.size && [...want].every(([n, q]) => have.get(n) === q)) return o;
  }
  return null;
}

/** Secondes à attendre avant de pouvoir envoyer une autre commande (le serveur en accepte une par minute et par appareil). */
export const ORDER_COOLDOWN_S = 60;

export function cooldownLeft(lastSentAt: number | null, now: number): number {
  if (lastSentAt === null) return 0;
  return Math.max(0, Math.ceil(ORDER_COOLDOWN_S - (now - lastSentAt) / 1000));
}

// ── Relecture à un rythme raisonnable ─────────────────────────────────────────────────────────────────────────────
export const STATUS_POLL_MS = 15_000;
export const OPEN_POLL_MS = 30_000;
const POLL_MAX_MS = 60_000;

/** Délai avant la prochaine relecture ; `null` = onglet caché, on n'interroge pas. Recul doublé à chaque échec, plafonné. */
export function pollDelay(base: number, failures: number, hidden: boolean): number | null {
  if (hidden) return null;
  return Math.min(POLL_MAX_MS, base * 2 ** Math.min(4, Math.max(0, failures)));
}

// ── Stockage de l'appareil (strictement nécessaire : l'anti-abus du serveur compte les essais par appareil) ───────
export const STORAGE_PREFIX = 'yuno:vipqr:';
const SESSION_TTL_MS = 24 * 3600_000;

export interface StoredSession { client: string; name: string | null; at: number }

export function readStoredSession(raw: string | null, now: number): StoredSession | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<StoredSession>;
    if (!isClientToken(o.client) || typeof o.at !== 'number' || now - o.at > SESSION_TTL_MS || o.at > now + 60_000) return null;
    return { client: o.client, name: typeof o.name === 'string' ? sanitizeFirstName(o.name) || null : null, at: o.at };
  } catch {
    return null;
  }
}

/** Adresse envoyée à la mesure : jamais le jeton du QR. */
export function scrubQrPath(pathname: string): string {
  return pathname.replace(/^\/q\/[^/?#]*/i, '/q/:token');
}
