#!/usr/bin/env node
// Preuve du direct de la page « Ce soir » (Console VIP) : un compte serveur VIP démo joue les gestes par les RPC du
// socle pendant que la Console (compte club démo) est ouverte. Périmètre démo SEULEMENT (club womber, soirée « Amore Night »
// du 09/12, comptes @womber.fr). Aucun envoi réel.
//
//   node scripts/demo/vip-tonight-live.mjs setup      # soirée « en cours » + 5 réservations placées + secteurs du serveur
//   node scripts/demo/vip-tonight-live.mjs <geste>    # arrive | install | order | qrorder | accept | deliver | call | bill | finish | all
//   node scripts/demo/vip-tonight-live.mjs reset      # remet les horaires d'origine de la soirée
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ANON_KEY, SUPABASE_URL, mintSession, rest } from './lib.mjs';

const EVENT = '89b94a39-b0f8-47a4-a2c6-83a816039bcf';
const ORIGINAL = { start_at: '2026-12-09T22:30:00+00:00', end_at: '2026-12-10T05:00:00+00:00' };
const STATE = path.join(os.tmpdir(), 'vip-tonight-live.json');
const load = () => (fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {});
const save = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(token, fn, args) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  if (!res.ok) throw new Error(`${fn} → ${res.status} ${text.slice(0, 200)}`);
  return body;
}
const uuid = () => crypto.randomUUID();
// Les sessions se gardent 50 min (le projet limite les ouvertures de session : 429 sinon).
const CACHE = path.join(os.tmpdir(), 'vip-tonight-sessions.json');
async function token(email) {
  const c = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
  if (c[email] && c[email].at > Date.now() - 50 * 60e3) return c[email].token;
  const t = (await mintSession(email)).access_token;
  c[email] = { token: t, at: Date.now() };
  fs.writeFileSync(CACHE, JSON.stringify(c));
  return t;
}
const owner = await token('owner@womber.fr');
const host = await token('viphost@womber.fr');
const log = (m) => console.log(new Date().toISOString().slice(11, 19), m);

const cmd = process.argv[2] || 'setup';
const s = load();

if (cmd === 'setup') {
  const now = Date.now();
  await rest.patch(`events?id=eq.${EVENT}`, { start_at: new Date(now - 40 * 60e3).toISOString(), end_at: new Date(now + 6 * 3600e3).toISOString(), vip_qr_ordering_enabled: true });
  await rpc(owner, 'vip_set_menu_settings', { p_venue_id: 'womber', p_event_id: null, p_qr_ordering: true }); // démo seulement ; remis par `reset`
  // Repart de zéro sur CETTE soirée démo (réservations, fil, sessions : cascade).
  await rest.del(`table_reservations?event_id=eq.${EVENT}`);
  await rest.del(`vip_activity?event_id=eq.${EVENT}`);
  const plan = (await rest.get(`venue_floor_plans?venue_id=eq.womber&event_id=is.null&select=layout`))[0].layout;
  const byName = (n) => plan.tables.find((t) => (t.number ?? t.name) === n || t.name === `Table ${n}`);
  const guests = [['Julia Renard', 6, '20'], ['Thomas Sala', 8, 'U1'], ['Hugo Tavares', 4, '9'], ['Sarah Amar', 4, '2'], ['Inès Morel', 6, '21']];
  s.res = {}; delete s.clientToken;
  for (const [name, n, tn] of guests) {
    const t = byName(tn);
    if (!t) { log(`table ${tn} introuvable`); continue; }
    const r = await rpc(owner, 'vip_add_reservation', { p_event_id: EVENT, p_full_name: name, p_guest_count: n, p_request_id: uuid(), p_zone_id: t.zoneId, p_table_id: t.id, p_total_price: 600, p_minimum_spend: 600 });
    s.res[name.split(' ')[0]] = { id: r.reservation_id, table: t.id };
    log(`réservation ${name} → table ${tn}`);
  }
  const zones = (await rest.get(`table_zones?venue_id=eq.womber&event_id=is.null&select=id,name`));
  const hostId = (await rest.get('profiles?email=eq.viphost@womber.fr&select=id'))[0].id;
  await rpc(owner, 'vip_set_host_sections', { p_event_id: EVENT, p_user_id: hostId, p_zone_ids: zones.filter((z) => ['VIP', 'Ultra VIP'].includes(z.name)).map((z) => z.id) });
  s.menu = (await rest.get('vip_menu_items?venue_id=eq.womber&select=id&limit=2')).map((m) => m.id);
  save(s); log('prêt');
} else if (cmd === 'reset') {
  await rest.patch(`events?id=eq.${EVENT}`, { ...ORIGINAL, vip_qr_ordering_enabled: false });
  await rpc(owner, 'vip_set_menu_settings', { p_venue_id: 'womber', p_event_id: null, p_qr_ordering: false }); log('horaires d’origine remis');
} else {
  const steps = cmd === 'all' ? ['arrive', 'install', 'order', 'qrorder', 'call', 'accept', 'deliver', 'finish'] : [cmd];
  for (const step of steps) {
    const J = s.res.Julia, T = s.res.Thomas, H = s.res.Hugo;
    if (step === 'arrive') { await rpc(host, 'vip_mark_arrived', { p_reservation_id: T.id, p_request_id: uuid() }); await rpc(host, 'vip_mark_arrived', { p_reservation_id: H.id, p_request_id: uuid() }); log('Thomas et Hugo arrivés (serveur)'); }
    if (step === 'install') { const r = await rpc(host, 'vip_install_table', { p_reservation_id: J.id, p_table_id: null, p_adjustment: null, p_adjustment_amount: null, p_request_id: uuid() }); s.code = r.code; log(`Julia installée, code ${r.code}`); }
    if (step === 'order') { const r = await rpc(host, 'vip_take_order', { p_reservation_id: J.id, p_items: [{ menu_item_id: s.menu[0], quantity: 1 }], p_request_id: uuid(), p_note: null }); s.order = r.order_id; log(`commande prise (${r.status})`); }
    const client = async () => {
      if (s.clientToken) return s.clientToken;
      const qr = await rpc(owner, 'vip_table_qr_ensure', { p_venue_id: 'womber', p_event_id: null });
      const list = Array.isArray(qr) ? qr : (qr.tables ?? qr.codes ?? []);
      const tok = list.find((x) => x.table_id === J.table)?.token;
      const v = await rpc(ANON_KEY, 'vip_qr_verify_code', { p_token: tok, p_code: s.code, p_device: 'live-proof-' + uuid(), p_first_name: 'Julia' });
      if (!v.ok) throw new Error('code refusé: ' + JSON.stringify(v)); s.clientToken = v.token; return s.clientToken;
    };
    if (step === 'qrorder') { const r = await rpc(ANON_KEY, 'vip_qr_order', { p_client_token: await client(), p_items: [{ menu_item_id: s.menu[1], quantity: 1 }], p_first_name: 'Julia', p_note: null }); s.qrOrder = r.order_id; log(`commande client par le QR (${r.status})`); }
    if (step === 'accept') { await rpc(host, 'vip_accept_order', { p_order_id: s.qrOrder, p_items: null, p_request_id: uuid() }); log('commande du QR acceptée'); }
    if (step === 'deliver') { await rpc(host, 'vip_deliver_order', { p_order_id: s.order, p_request_id: uuid() }); await rpc(host, 'vip_deliver_order', { p_order_id: s.qrOrder, p_request_id: uuid() }); log('commandes livrées'); }
    if (step === 'call' || step === 'bill') { await rpc(ANON_KEY, 'vip_qr_request', { p_client_token: await client(), p_kind: step }); log(`${step} envoyé par le QR`); }
    if (step === 'finish') { await rpc(owner, 'vip_finish_table', { p_reservation_id: J.id, p_force: true, p_request_id: uuid() }); log('Julia terminée'); }
    save(s);
    if (steps.length > 1) await sleep(5000);
  }
}
