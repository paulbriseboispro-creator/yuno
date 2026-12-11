#!/usr/bin/env node
// QR de table de DÉMONSTRATION (refonte VIP, demande de Paul du 10/12). Périmètre démo seulement : club `womber`.
//
//   node scripts/demo/vip-qr-demo.mjs setup [--port 8130] [--table "Table 22"]
//   node scripts/demo/vip-qr-demo.mjs reset
//
// setup (rejouable) : sur la soirée du club démo en cours (sinon la prochaine de ce soir), une réservation « Paul »
// (4 pers.) posée sur la table choisie, marquée arrivée puis INSTALLÉE (session de table ouverte), avec le code 123
// posé sur la session ; commande par QR allumée pour le club démo. Imprime l'adresse locale et la forme
// yunoapp.eu, le code, et écrit le PNG du QR (vers l'adresse LOCALE) dans
// docs/audit/2026-12-09-tables-vip-refonte/journal/captures-integration/qr-demo-paul.png.
// reset : supprime la réservation « Paul » de démo (sessions, commandes, demandes, fil), remet la commande par QR
// éteinte, ne touche à rien d'autre.
//
// Les gestes passent par les RPC du socle avec la session du propriétaire démo (mintSession) ; seule la valeur du
// code (tirée au hasard par vip_install_table) est remplacée en base par la clé service, sur la session démo.
import path from 'node:path';
import QRCode from 'qrcode';
import { ANON_KEY, ROOT, SUPABASE_URL, mintSession, rest, DEMO_VENUE_ID } from './lib.mjs';

const OWNER = 'owner@womber.fr';
const NAME = 'Paul';
const CODE = '123';
const args = process.argv.slice(2);
const mode = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = opt('--port', '8130');
const TABLE_NAME = opt('--table', 'Table 22');
const PNG = path.join(ROOT, 'docs/audit/2026-12-09-tables-vip-refonte/journal/captures-integration/qr-demo-paul.png');

if (mode !== 'setup' && mode !== 'reset') {
  console.error('usage : vip-qr-demo.mjs setup|reset [--port 8130] [--table "Table 22"]');
  process.exit(2);
}

const token = (await mintSession(OWNER)).access_token;
async function rpc(fn, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-yuno-vip-surface': 'console' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const uuid = () => crypto.randomUUID();

// Soirée : en cours (commencée, pas finie), sinon la prochaine qui commence dans les 24 h.
const now = Date.now();
const evs = await rest.get(`events?select=id,title,start_at,end_at&venue_id=eq.${DEMO_VENUE_ID}&tables_enabled=eq.true&order=start_at.asc&start_at=gte.${new Date(now - 36 * 3600e3).toISOString()}&start_at=lte.${new Date(now + 24 * 3600e3).toISOString()}`);
const endOf = (e) => (e.end_at ? Date.parse(e.end_at) : Date.parse(e.start_at) + 8 * 3600e3);
const ev = evs.find((e) => Date.parse(e.start_at) <= now && endOf(e) >= now) ?? evs.find((e) => Date.parse(e.start_at) > now);
if (!ev) { console.error('Aucune soirée du club démo en cours ou dans les 24 h (tables ouvertes).'); process.exit(1); }

const mine = await rest.get(`table_reservations?select=id,assigned_table_id,vip_status&event_id=eq.${ev.id}&full_name=eq.${NAME}&remarks=eq.${encodeURIComponent('démo QR')}`);

if (mode === 'reset') {
  for (const r of mine) {
    for (const t of ['vip_table_requests', 'vip_activity', 'vip_table_sessions']) {
      await rest.del(`${t}?event_id=eq.${ev.id}&reservation_id=eq.${r.id}`).catch((e) => console.log(`${t} : ${String(e.message).slice(0, 120)}`));
    }
    await rest.del(`table_reservations?event_id=eq.${ev.id}&id=eq.${r.id}`);
  }
  await rpc('vip_set_menu_settings', { p_venue_id: DEMO_VENUE_ID, p_event_id: null, p_show_menu: null, p_preorder: null, p_qr_ordering: false });
  console.log(`remis à zéro : ${mine.length} réservation(s) « ${NAME} » supprimée(s), commande par QR éteinte (${ev.title}).`);
  process.exit(0);
}

// Table et QR du club.
const plan = await rest.get(`venue_floor_plans?select=layout&venue_id=eq.${DEMO_VENUE_ID}&event_id=is.null`);
const table = (plan[0]?.layout?.tables ?? []).find((t) => t.name === TABLE_NAME);
if (!table) { console.error(`Table « ${TABLE_NAME} » introuvable sur le plan du club démo.`); process.exit(1); }
const qr = await rest.get(`vip_table_qr_codes?select=token&venue_id=eq.${DEMO_VENUE_ID}&table_id=eq.${table.id}`);
if (!qr.length) { console.error(`Pas de QR imprimé pour ${TABLE_NAME} (Plan de salle → Imprimer les QR).`); process.exit(1); }
const qrToken = qr[0].token;

// Réservation « Paul » : créée une fois, posée sur la table, arrivée, installée.
let resaId = mine[0]?.id;
if (!resaId) {
  const add = await rpc('vip_add_reservation', {
    p_event_id: ev.id, p_full_name: NAME, p_guest_count: 4, p_request_id: uuid(), p_zone_id: null, p_table_id: table.id,
    p_phone: null, p_email: null, p_pack_id: null, p_total_price: 600, p_minimum_spend: 600, p_remarks: 'démo QR',
    p_send_confirmation: false,
  });
  resaId = add.reservation_id;
  console.log(`réservation créée : ${resaId}`);
}
const [r] = await rest.get(`table_reservations?select=id,vip_status,checked_in_at&event_id=eq.${ev.id}&id=eq.${resaId}`);
if (!r.checked_in_at && r.vip_status === 'waiting') await rpc('vip_mark_arrived', { p_reservation_id: resaId, p_request_id: uuid() });
if (r.vip_status !== 'active') {
  await rpc('vip_install_table', { p_reservation_id: resaId, p_request_id: uuid(), p_table_id: table.id, p_adjustment: null, p_adjustment_amount: null });
}

// Code 123 : un autre code ouvert de la soirée ne doit pas déjà être 123.
const clash = await rest.get(`vip_table_sessions?select=id,reservation_id&event_id=eq.${ev.id}&closed_at=is.null&code=eq.${CODE}`);
if (clash.some((s) => s.reservation_id !== resaId)) { console.error(`Le code ${CODE} est déjà pris par une autre table ouverte de la soirée.`); process.exit(1); }
const open = await rest.get(`vip_table_sessions?select=id&event_id=eq.${ev.id}&reservation_id=eq.${resaId}&closed_at=is.null`);
if (!open.length) { console.error('Session de table introuvable après installation.'); process.exit(1); }
await rest.patch(`vip_table_sessions?event_id=eq.${ev.id}&id=eq.${open[0].id}`, { code: CODE, failed_attempts: 0, locked_at: null });

// Commande par QR allumée (club démo : réglage du club).
await rpc('vip_set_menu_settings', { p_venue_id: DEMO_VENUE_ID, p_event_id: null, p_show_menu: true, p_preorder: null, p_qr_ordering: true });

const local = `http://localhost:${PORT}/q/${qrToken}`;
await QRCode.toFile(PNG, local, { width: 720, margin: 2, color: { dark: '#0A0A0A', light: '#FFFFFF' } });
console.log(`\nSoirée     : ${ev.title} (${ev.id})`);
console.log(`Table      : ${TABLE_NAME.replace('Table ', '')} · réservation « ${NAME} » installée`);
console.log(`Adresse    : ${local}`);
console.log(`Plus tard  : https://yunoapp.eu/q/${qrToken}`);
console.log(`Code       : ${CODE}`);
console.log(`QR (PNG)   : ${path.relative(ROOT, PNG)}`);
