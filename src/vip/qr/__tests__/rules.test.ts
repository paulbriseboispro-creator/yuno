import { describe, expect, it } from 'vitest';
import {
  cartCount, cartPayload, clientOrderStage, cooldownLeft, creditLine, endsSession, filterMenu, findSentOrder, formatEuro,
  isClientToken, isCompleteCode, isQrToken, menuCategories, newDeviceKey, parseQrMenu, parseStatus, pollDelay, pruneCart,
  readStoredSession, readVerify, reasonKey, requestOpen, sanitizeCodeInput, sanitizeFirstName, sanitizeNote, scrubQrPath,
  typingFirstName, type QrMenuItem, type QrOrder,
} from '../rules';

const M1 = '11111111-1111-4111-8111-111111111111';
const M2 = '22222222-2222-4222-8222-222222222222';
const menuRaw = [
  { id: M1, name: 'Moët & Chandon', category: 'champagne', brand: 'Moët', price: 180, image_url: 'https://x/y.png', position: 2 },
  { id: M2, name: 'Grey Goose', category: 'vodka', price: 150, image_url: 'http://insecure/y.png', position: 1 },
  { id: 'x', name: 'Rupture de schéma', price: -5, category: 'vodka' },
  'n’importe quoi',
];

describe('jetons et saisies', () => {
  it('reconnaît le jeton du QR et celui du client', () => {
    expect(isQrToken('a'.repeat(24))).toBe(true);
    expect(isQrToken('A'.repeat(24))).toBe(false);
    expect(isQrToken('a'.repeat(23))).toBe(false);
    expect(isClientToken('0'.repeat(48))).toBe(true);
    expect(isClientToken('0'.repeat(24))).toBe(false);
  });
  it('tire une clé d’appareil acceptée par le serveur (16 à 64)', () => {
    const k = newDeviceKey();
    expect(k).toMatch(/^[0-9a-f]{32}$/);
    expect(newDeviceKey()).not.toBe(k);
  });
  it('ne garde que 3 chiffres dans le code', () => {
    expect(sanitizeCodeInput(' 4a2-9 7')).toBe('429');
    expect(sanitizeCodeInput('12')).toBe('12');
    expect(isCompleteCode('429')).toBe(true);
    expect(isCompleteCode('42')).toBe(false);
  });
  it('prénom seul : premier mot, sans chiffres', () => {
    expect(sanitizeFirstName('  Marie Dupont ')).toBe('Marie');
    expect(sanitizeFirstName('Jean-Pierre')).toBe('Jean-Pierre');
    expect(sanitizeFirstName('Zoë2')).toBe('Zoë');
    expect(sanitizeFirstName('')).toBe('');
    expect(sanitizeFirstName('a'.repeat(80))).toHaveLength(40);
    expect(typingFirstName('Jean Pierre9')).toBe('Jean Pierre');
  });
  it('note de 200 caractères au plus', () => {
    expect(sanitizeNote('  sans   glace \n svp ')).toBe('sans glace svp');
    expect(sanitizeNote('x'.repeat(500))).toHaveLength(200);
  });
});

describe('vérification du code', () => {
  it('lit chaque réponse du serveur', () => {
    expect(readVerify({ ok: true, token: 'a'.repeat(48) })).toEqual({ kind: 'ok', token: 'a'.repeat(48) });
    expect(readVerify({ ok: true, token: 'court' })).toEqual({ kind: 'error' });
    expect(readVerify({ ok: false, reason: 'wrong_code', attempts_left: 2 })).toEqual({ kind: 'wrong', attemptsLeft: 2 });
    expect(readVerify({ ok: false, reason: 'wrong_code', attempts_left: 9 })).toEqual({ kind: 'wrong', attemptsLeft: 3 });
    expect(readVerify({ ok: false, reason: 'wrong_code' })).toEqual({ kind: 'wrong', attemptsLeft: 0 });
    expect(readVerify({ ok: false, reason: 'device_blocked' })).toEqual({ kind: 'device_blocked' });
    expect(readVerify({ ok: false, reason: 'code_locked' })).toEqual({ kind: 'code_locked' });
    expect(readVerify({ ok: false, reason: 'no_session' })).toEqual({ kind: 'no_session' });
    expect(readVerify({ ok: false, reason: 'ordering_closed' })).toEqual({ kind: 'ordering_closed' });
    expect(readVerify(null)).toEqual({ kind: 'error' });
  });
  it('traduit les refus en phrases et sait quand la table n’est plus à soi', () => {
    expect(reasonKey('too_many_orders')).toBe('err.too_many_orders');
    expect(reasonKey('too_soon')).toBe('err.too_soon');
    expect(reasonKey('invalid_quantity')).toBe('err.invalid');
    expect(reasonKey('???')).toBe('err.generic');
    expect(endsSession('session_closed')).toBe(true);
    expect(endsSession('table_not_open')).toBe(true);
    expect(endsSession('too_many_orders')).toBe(false);
  });
});

describe('états de commande', () => {
  it('relu → préparation → servie / refusée', () => {
    expect(clientOrderStage('pending')).toBe('review');
    expect(clientOrderStage('confirmed')).toBe('preparing');
    expect(clientOrderStage('preparing')).toBe('preparing');
    expect(clientOrderStage('served')).toBe('served');
    expect(clientOrderStage('refused')).toBe('refused');
    expect(clientOrderStage('cancelled')).toBe('cancelled');
    expect(clientOrderStage('autre')).toBe('review');
  });
});

describe('statut', () => {
  it('lit le crédit, les commandes et les demandes', () => {
    const r = parseStatus({
      ok: true, first_name: 'Léa', table_label: '22', table_open: true, included_left: 120.5,
      orders: [{ id: 'o1', status: 'pending', created_at: '2026-12-09T22:00:00Z', items: [{ name: 'Moët', quantity: 2 }, { name: '', quantity: 0 }] }, { nope: 1 }],
      requests: [{ kind: 'call', status: 'open' }, { kind: 'bill', status: 'done' }, { kind: 'x', status: 'open' }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.status.includedLeft).toBe(120.5);
      expect(r.status.orders).toHaveLength(1);
      expect(r.status.orders[0].items).toEqual([{ name: 'Moët', quantity: 2 }]);
      expect(requestOpen(r.status.requests, 'call')).toBe(true);
      expect(requestOpen(r.status.requests, 'bill')).toBe(false);
    }
  });
  it('crédit nul ou absent = null, jamais zéro affiché', () => {
    const r = parseStatus({ ok: true, included_left: null, orders: [], requests: [] });
    expect(r.ok && r.status.includedLeft).toBe(null);
    const z = parseStatus({ ok: true, included_left: 0 });
    expect(z.ok && z.status.includedLeft).toBe(null);
  });
  it('minimum levé par l’équipe : lu tel quel, faux par défaut', () => {
    const l = parseStatus({ ok: true, included_left: null, minimum_lifted: true });
    expect(l.ok && l.status.minimumLifted).toBe(true);
    const n = parseStatus({ ok: true, included_left: 100 });
    expect(n.ok && n.status.minimumLifted).toBe(false);
  });
  it('session fermée = refus lisible', () => {
    expect(parseStatus({ ok: false, reason: 'session_closed' })).toEqual({ ok: false, reason: 'session_closed' });
    expect(parseStatus(undefined)).toEqual({ ok: false, reason: 'generic' });
  });
  it('une ligne d’état ne porte jamais un montant', () => {
    const r = parseStatus({ ok: true, included_left: 10, orders: [{ id: 'o', status: 'served', total_amount: 999, items: [{ name: 'A', quantity: 1, unit_price: 80 }] }] });
    expect(JSON.stringify(r)).not.toContain('999');
    expect(JSON.stringify(r)).not.toContain('unit_price');
  });
});

describe('crédit : jamais un cumul', () => {
  it('dit « il vous reste » tant qu’il reste, puis plus rien', () => {
    expect(creditLine(120)).toEqual({ kind: 'left', amount: 120 });
    expect(creditLine(0.004)).toEqual({ kind: 'left', amount: 0 });
    expect(creditLine(0)).toEqual({ kind: 'none' });
    expect(creditLine(null)).toEqual({ kind: 'none' });
    expect(creditLine(-40)).toEqual({ kind: 'none' });
    expect(creditLine(undefined)).toEqual({ kind: 'none' });
  });
  it('formate sans décimales quand le compte est rond', () => {
    expect(formatEuro(120, 'fr')).toMatch(/120\s?€/);
    expect(formatEuro(120.5, 'en')).toContain('120.50');
  });
});

describe('carte', () => {
  it('ignore les lignes illisibles et exige un lien https pour la photo', () => {
    const { items } = parseQrMenu(menuRaw);
    expect(items.map((i) => i.id)).toEqual([M1, M2]);
    expect(items[0].image_url).toBe('https://x/y.png');
    expect(items[1].image_url).toBe(null);
  });
  it('un prix nul partout = prix masqués par le club', () => {
    const m = parseQrMenu([{ id: M1, name: 'A', price: null, category: 'gin' }]);
    expect(m.pricesHidden).toBe(true);
    expect(m.items[0].price).toBe(null);
    expect(parseQrMenu(menuRaw).pricesHidden).toBe(false);
    expect(parseQrMenu('x').items).toEqual([]);
  });
  const { items } = parseQrMenu(menuRaw);
  it('classe les familles dans l’ordre de la carte de Yuno', () => {
    expect(menuCategories(items)).toEqual(['champagne', 'vodka']);
  });
  it('cherche sans accents ni casse, par famille', () => {
    expect(filterMenu(items, 'all', 'MOET').map((g) => g.category)).toEqual(['champagne']);
    expect(filterMenu(items, 'vodka', '').map((g) => g.items.length)).toEqual([1]);
    expect(filterMenu(items, 'all', 'zzz')).toEqual([]);
    expect(filterMenu(items, 'gin', '')).toEqual([]);
  });
});

describe('panier', () => {
  const { items } = parseQrMenu(menuRaw);
  it('envoie seulement identifiant et quantité, et retire l’absent de la carte', () => {
    const p = cartPayload({ [M1]: 2, [M2]: 30, inconnu: 1, [`${M1}x`]: 0 }, items);
    expect(p).toEqual([{ menu_item_id: M1, quantity: 2 }, { menu_item_id: M2, quantity: 20 }]);
    expect(JSON.stringify(p)).not.toContain('price');
  });
  it('compte les bouteilles et élague une bouteille retirée de la carte', () => {
    expect(cartCount({ a: 2, b: 3 })).toBe(5);
    expect(pruneCart({ [M1]: 1, gone: 2 }, items)).toEqual({ [M1]: 1 });
  });
});

describe('envoi rejouable', () => {
  const menu: QrMenuItem[] = parseQrMenu(menuRaw).items;
  const orders: QrOrder[] = [
    { id: 'old', status: 'served', created_at: '', items: [{ name: 'Moët & Chandon', quantity: 2 }] },
    { id: 'new', status: 'pending', created_at: '', items: [{ name: 'Moët & Chandon', quantity: 2 }, { name: 'Grey Goose', quantity: 1 }] },
  ];
  it('reconnaît la commande déjà partie, jamais une ancienne', () => {
    const found = findSentOrder(orders, new Set(['old']), { [M1]: 2, [M2]: 1 }, menu);
    expect(found?.id).toBe('new');
    expect(findSentOrder(orders, new Set(['old', 'new']), { [M1]: 2, [M2]: 1 }, menu)).toBe(null);
  });
  it('un panier différent n’est pas reconnu : on renvoie', () => {
    expect(findSentOrder(orders, new Set(['old']), { [M1]: 3, [M2]: 1 }, menu)).toBe(null);
    expect(findSentOrder(orders, new Set(), {}, menu)).toBe(null);
  });
  it('une minute entre deux commandes', () => {
    expect(cooldownLeft(null, 1000)).toBe(0);
    expect(cooldownLeft(0, 15_000)).toBe(45);
    expect(cooldownLeft(0, 61_000)).toBe(0);
  });
});

describe('relecture', () => {
  it('rien quand l’onglet est caché, recul plafonné sinon', () => {
    expect(pollDelay(15_000, 0, true)).toBe(null);
    expect(pollDelay(15_000, 0, false)).toBe(15_000);
    expect(pollDelay(15_000, 1, false)).toBe(30_000);
    expect(pollDelay(15_000, 9, false)).toBe(60_000);
    expect(pollDelay(15_000, -3, false)).toBe(15_000);
  });
});

describe('stockage et mesure', () => {
  const now = 1_800_000_000_000;
  const client = 'b'.repeat(48);
  it('relit une session du jour, jamais celle d’hier', () => {
    expect(readStoredSession(JSON.stringify({ client, name: 'Léa', at: now - 1000 }), now)).toEqual({ client, name: 'Léa', at: now - 1000 });
    expect(readStoredSession(JSON.stringify({ client, name: 'Léa', at: now - 25 * 3600_000 }), now)).toBe(null);
    expect(readStoredSession(JSON.stringify({ client: 'zz', at: now }), now)).toBe(null);
    expect(readStoredSession('pas du json', now)).toBe(null);
    expect(readStoredSession(null, now)).toBe(null);
  });
  it('le jeton du QR ne part jamais à la mesure', () => {
    expect(scrubQrPath(`/q/${'a'.repeat(24)}`)).toBe('/q/:token');
    expect(scrubQrPath('/explore')).toBe('/explore');
  });
});
