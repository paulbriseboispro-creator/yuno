#!/usr/bin/env node
// Rapport d'état des comptes démo : ce qu'un prospect verrait aujourd'hui.
//
//   node scripts/demo/audit.mjs
//
// Lecture seule. Le but n'est pas de compter pour compter : chaque ligne porte
// un verdict, parce qu'une démo se dégrade toute seule (les soirées passent,
// les nouveautés ne sont mises en scène nulle part) et que personne ne le voit
// avant de la montrer à quelqu'un.

import { DEMO_VENUE_ID, demoScope, fmt, rest } from './lib.mjs';

const NOW = new Date().toISOString();
const ok = (b) => (b ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m');
const warn = (s) => `\x1b[33m${s}\x1b[0m`;
const head = (s) => console.log(`\n\x1b[1m${s}\x1b[0m`);

const issues = [];
function check(condition, label, fix) {
  console.log(`  ${ok(condition)} ${label}`);
  if (!condition) issues.push(fix);
}

async function pillarsFor(events) {
  if (!events.length) return { tickets: 0, tables: 0, guests: 0 };
  const ids = events.map((e) => e.id);
  const inList = `(${ids.join(',')})`;
  const [tickets, tables, guests] = await Promise.all([
    rest.count(`tickets?select=id&event_id=in.${inList}`),
    rest.count(`table_reservations?select=id&event_id=in.${inList}`),
    rest.count(`guest_list_entries?select=id,guest_lists!inner(event_id)&guest_lists.event_id=in.${inList}`)
      .catch(() => 0),
  ]);
  return { tickets, tables, guests };
}

async function main() {
  const scope = await demoScope();
  console.log(`\x1b[1mÉTAT DE LA DÉMO — ${fmt.day(NOW)}\x1b[0m`);
  console.log(`club ${DEMO_VENUE_ID} · ${scope.userIds.size} comptes @womber.fr · ${scope.eventIds.size} soirées`);

  // ------------------------------------------------------------------ club
  // Scénario « Campana Club » (scripts/demo/reset.mjs) : 3 soirées aux ids fixes + 24 éditions passées.
  head('CLUB « Campana Club » (owner@womber.fr)');
  const venue = (await rest.get(`venues?select=name,city,logo_url&id=eq.${DEMO_VENUE_ID}`))[0];
  check(venue?.name === 'Campana Club', `nom du club : ${venue?.name}`, 'Club : pas rebrandé — lancer node scripts/demo/reset.mjs.');
  const clubEvents = await rest.get(
    `events?select=id,title,start_at,end_at,status,ticketing_enabled,tables_enabled,tickets_sold_out,tables_sold_out,guest_list_sold_out&or=(venue_id.eq.${DEMO_VENUE_ID},partner_venue_id.eq.${DEMO_VENUE_ID})&order=start_at.asc&limit=500`,
  );
  const { createHash } = await import('node:crypto');
  const fixedId = (key) => { const h = createHash('md5').update(`campana:${key}:0`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
  const SCENARIO = [
    ['nmf', 'No more Fridays', 'ce soir'],
    ['portalis', 'Campana Club w/ Portalis', 'demain'],
    ['parisienne', 'La Parisienne', 'dans 2 jours'],
  ];
  const live = clubEvents.filter((e) => (e.end_at ?? e.start_at) > NOW);
  check(live.length === 3, `${live.length} soirée(s) en cours ou à venir (attendu : 3)`, 'Club : il faut exactement 3 soirées à venir — relancer reset.mjs.');
  const past = clubEvents.filter((e) => (e.end_at ?? e.start_at) <= NOW);
  check(past.length === 24, `${past.length} soirée(s) passée(s) (attendu : 24 éditions)`, 'Club : historique incomplet — relancer reset.mjs.');
  const stray = clubEvents.filter((e) => !/^(No more Fridays|Campana Club w\/ Portalis|La Parisienne)$/.test(e.title));
  check(stray.length === 0, `aucune soirée hors scénario${stray.length ? ` (${stray.map((e) => e.title).join(', ')})` : ''}`, 'Club : des soirées hors scénario — relancer reset.mjs.');
  for (const [key, title, when] of SCENARIO) {
    const ev = clubEvents.find((e) => e.id === fixedId(key));
    if (!ev) { check(false, `${title} (${when}) introuvable`, `Club : « ${title} » manque — relancer reset.mjs.`); continue; }
    const s = await pillarsFor([ev]);
    const paidTables = await rest.count(`table_reservations?select=id&event_id=eq.${ev.id}&status=eq.paid`);
    console.log(`      ${when.padEnd(12)} ${fmt.day(ev.start_at)} ${title} : ${s.tickets} commande(s) de billets, ${paidTables} table(s), ${s.guests} invité(s)`);
    check(ev.ticketing_enabled && ev.tables_enabled, `${title} : billetterie et tables ouvertes`, `Club : « ${title} » a un pilier fermé.`);
    if (key === 'portalis') check(!ev.tickets_sold_out && !ev.tables_sold_out && ev.guest_list_sold_out, 'Portalis : guest list complète, derniers billets et tables ouverts', 'Club : Portalis devrait avoir sa guest list complète, des billets Late et des tables libres.');
    if (key === 'nmf') {
      const states = await rest.get(`table_reservations?select=placement_status,status,vip_status&event_id=eq.${ev.id}`);
      const has = (f) => states.some(f);
      check(has((r) => r.placement_status === 'approved') && has((r) => r.placement_status === 'requested')
        && !has((r) => r.placement_status === 'none' && r.status === 'paid') && has((r) => r.status === 'refunded'),
      `ce soir : réservations placées, une demande de table, une annulée, aucune sans table${has((r) => r.vip_status === 'active') ? ' · service en cours (--live)' : ''}`,
      'Club : états VIP de ce soir incomplets — relancer reset.mjs.');
    }
  }
  const recurring = await rest.count(`owner_recurring_templates?select=id&venue_id=eq.${DEMO_VENUE_ID}&is_active=eq.true`);
  check(recurring === 0, `${recurring} série récurrente active`, 'Club : une série récurrente est rallumée — elle va régénérer des soirées vides.');

  const [zones, packs, plans, drinks] = await Promise.all([
    rest.get(`table_zones?select=name&venue_id=eq.${DEMO_VENUE_ID}&event_id=is.null`),
    rest.count(`table_packs?select=id&venue_id=eq.${DEMO_VENUE_ID}&is_active=eq.true`),
    rest.count(`venue_floor_plans?select=id&venue_id=eq.${DEMO_VENUE_ID}`),
    rest.count(`drinks?select=id&venue_id=eq.${DEMO_VENUE_ID}`).catch(() => 0),
  ]);
  check(zones.length === 3 && packs >= 3, `catalogue VIP : ${zones.map((z) => z.name).join(', ')} · ${packs} formule(s) · ${plans} plan(s)`, 'Club : catalogue VIP incomplet.');
  check(true, `carte du bar : ${drinks} référence(s) (pilier en pause, non montré)`, '');

  // ------------------------------------------------------------------ staff
  head('STAFF DU CLUB (viphost / manager / bouncer / cloakroom / barman @womber.fr)');
  const STAFF = {
    'viphost@womber.fr': 'Léa Marchand', 'manager@womber.fr': 'Maxime Delorme', 'bouncer@womber.fr': 'Mehdi Cissé',
    'cloakroom@womber.fr': 'Océane Lambert', 'barman@womber.fr': 'Antoine Roche',
  };
  const staff = await rest.get(`profiles?select=id,email,first_name,last_name,staff_display_name&email=in.(${Object.keys(STAFF).join(',')})`);
  for (const [email, expected] of Object.entries(STAFF)) {
    const p = staff.find((x) => x.email === email);
    const name = p ? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() : '(absent)';
    const clean = p && !p.staff_display_name && !/d[ée]mo|yuno|bouncer|manager|cloakroom|barman|vip/i.test(name);
    check(name === expected && clean, `${email.split('@')[0].padEnd(9)} : ${name}`, `Staff : ${email} n'a pas son nom propre (${expected}) — relancer reset.mjs.`);
  }
  const nmfId = fixedId('nmf');
  const secs = await rest.get(`vip_host_sections?select=user_id,zone_ids&event_id=eq.${nmfId}`);
  const zoneName = Object.fromEntries(zones.map((z) => [z.id, z.name]));
  const zonesAll = await rest.get(`table_zones?select=id,name&venue_id=eq.${DEMO_VENUE_ID}&event_id=is.null`);
  const zn = Object.fromEntries(zonesAll.map((z) => [z.id, z.name]));
  const secOf = (email) => (secs.find((x) => x.user_id === staff.find((p) => p.email === email)?.id)?.zone_ids ?? []).map((i) => zn[i]).sort().join(' + ');
  check(secOf('viphost@womber.fr') === 'Backstage' && secOf('manager@womber.fr') === 'Patio + Piste',
    `secteurs de ce soir : Léa = ${secOf('viphost@womber.fr') || '—'} · Maxime = ${secOf('manager@womber.fr') || '—'}`, 'Staff : secteurs de ce soir non posés — relancer reset.mjs.');
  void zoneName;
  // 18/12/2026 (décision de Paul) : le rôle vip_host a été retiré à apple-review-pro@ pour qu'il n'apparaisse plus
  // comme serveur sur « Ce soir ». Le testeur Apple garde owner, bouncer, barman, cloakroom ; il n'ouvre plus l'écran
  // du serveur VIP. Pour le lui rendre : insert into user_roles (user_id, role) values ('<id>', 'vip_host').
  const apple = (await rest.get(`profiles?select=id&email=eq.apple-review-pro@womber.fr`))[0];
  const appleHost = apple ? await rest.count(`user_roles?select=role&user_id=eq.${apple.id}&role=eq.vip_host`) : 0;
  check(appleHost === 0, 'le compte du testeur Apple n\'apparaît plus comme serveur VIP', 'Staff : apple-review-pro@ a de nouveau le rôle vip_host (pastille « Apple Review » sur Ce soir).');

  // ----------------------------------------------------------- organisateur
  head('ORGANISATEUR (organizer@womber.fr / bde@womber.fr)');
  const orgIds = ['organizer@womber.fr', 'bde@womber.fr']
    .map((e) => scope.byEmail.get(e)).filter(Boolean);
  const orgEvents = await rest.get(
    `events?select=id,title,start_at,status,venue_id,ticketing_enabled,tables_enabled&or=(organizer_user_id.in.(${orgIds.join(',')}),partner_organizer_id.in.(${orgIds.join(',')}))&order=start_at.asc&limit=500`,
  );
  // Une collab menée par le club porte l'orga en `partner_organizer_id`, pas
  // en `organizer_user_id` : sans cette branche l'audit ne voyait aucune collab.
  const orgFuture = orgEvents.filter((e) => e.start_at > NOW && e.status === 'active');
  check(orgFuture.length >= 3, `${orgFuture.length} soirée(s) à venir`, 'Orga : moins de 3 soirées à venir — le côté organisateur paraît mort.');
  if (orgFuture.length) console.log(`      prochaine : ${fmt.day(orgFuture[0].start_at)} — ${orgFuture[0].title}`);
  check(orgFuture.some((e) => e.venue_id), 'au moins une soirée en collab avec un club', 'Orga : aucune soirée en collab à venir — le contrat club↔orga n\'est pas montrable.');
  check(orgFuture.some((e) => !e.venue_id), 'au moins une soirée sans club (orga seul)', 'Orga : aucune soirée sans club à venir.');
  check(orgFuture.some((e) => e.tables_enabled), 'tables VIP ouvertes côté orga', 'Orga : aucune table VIP ouverte à venir.');

  const orgSales = await pillarsFor(orgFuture);
  check(
    orgSales.tickets + orgSales.tables + orgSales.guests > 0,
    `ventes sur les soirées à venir : ${orgSales.tickets} billet(s), ${orgSales.tables} table(s), ${orgSales.guests} invité(s)`,
    'Orga : aucune vente sur les soirées à venir.',
  );
  const team = await rest.count(`org_members?select=id&organizer_user_id=in.(${orgIds.join(',')})`);
  check(team > 0, `${team} membre(s) d'équipe`, 'Orga : aucune équipe — le partage de scope n\'est pas montrable.');

  // -------------------------------------------------------------- marketing
  head('MARKETING (les deux portées)');
  const scopes = [
    ['club', `venue_id=eq.${DEMO_VENUE_ID}`],
    ['orga', `organizer_user_id=in.(${orgIds.join(',')})`],
  ];
  for (const [label, filter] of scopes) {
    const [contacts, sms, campaigns, autos] = await Promise.all([
      rest.count(`newsletter_subscriptions?select=id&${filter}`),
      rest.count(`venue_sms_contacts?select=id&${filter}`),
      rest.count(`email_campaigns?select=id&${filter}`),
      rest.count(`email_automations?select=id&${filter}&enabled=eq.true`),
    ]);
    console.log(`  ${label} : ${fmt.n(contacts)} contact(s) email · ${fmt.n(sms)} SMS · ${campaigns} campagne(s) · ${autos} automatisation(s) allumée(s)`);
    if (autos === 0) issues.push(`${label} : aucune automatisation email allumée — la plaquette en vend neuf.`);
  }

  // ------------------------------------------------------------------ bilan
  head('VERDICT');
  if (!issues.length) {
    console.log('  Rien à signaler. La démo est montrable en l\'état.');
  } else {
    console.log(`  ${warn(`${issues.length} point(s) à reprendre :`)}`);
    issues.forEach((i, n) => console.log(`   ${n + 1}. ${i}`));
  }
  console.log('');
}

main().catch((e) => { console.error('\x1b[31mKO\x1b[0m', e.message); process.exit(1); });
