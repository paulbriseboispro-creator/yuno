#!/usr/bin/env node
// =============================================================================
// Démo « Campana Club » : reconstruit le club démo à l'identique (lot 1, 17/12/2026)
// =============================================================================
//
//   node scripts/demo/reset.mjs            # reconstruit (≈ 1 min), à relancer avant chaque démo
//   node scripts/demo/reset.mjs --live     # puis met « ce soir » en service (arrivées, tables installées,
//                                          #   bouteilles livrées et à relire, une addition demandée)
//   node scripts/demo/reset.mjs --dry      # répète la reconstruction dans une transaction ANNULÉE
//   node scripts/demo/reset.mjs --assets   # (re)téléverse les visuels du club et des affiches
//   node scripts/demo/reset.mjs --day 2026-12-19   # force le jour de référence (tests)
//
// Ce que fait la commande, toujours dans le périmètre démo (club `womber` et SES soirées) :
//   1. efface TOUTES les soirées du club (venue_id ou partner_venue_id = womber), et tout ce qui en
//      dépend, y compris ce qu'on a cliqué pendant une démo ; les séries récurrentes du club sont
//      éteintes (elles ne régénèrent plus rien) ;
//   2. remet le club au propre : « Campana Club », Paris, visuels, catégories VIP en français ;
//   3. recrée 3 soirées aux ids FIXES, calées sur le jour de référence (bascule à 6 H du matin, Paris : à 2 h du
//      matin, « ce soir » est encore la soirée en cours) :
//        ce soir      « No more Fridays »            service VIP du soir (réservations dans tous les états)
//        demain       « Campana Club w/ Portalis »   complet : billets, tables, guest list
//        dans 2 jours « La Parisienne »              prévente, tables encore libres
//      et les 8 éditions précédentes de chacune (24 soirées terminées : ventes, entrées, tables servies,
//      factures `YUNO-`), achetées par un vivier FIXE de 700 clients (`prenom.nom.c<n>@campana-club.example` (domaine réservé, jamais livrable)).
//   Mêmes clients, mêmes tables, mêmes montants à chaque passage : seuls les horaires suivent le jour.
//
// Écritures : API Management Supabase (SUPABASE_ACCESS_TOKEN de .env.local), SQL borné au club `womber`
// et aux ids qu'il construit ; gestes du service (`--live`) par les RPC du socle VIP avec des sessions
// démo (`mintSession`). Aucun envoi réel : rien n'appelle un fournisseur, published_at a 30 jours, la démo
// est exclue des moteurs d'envoi. Aucune facture par `invoice_numbers`. Pilier boissons en pause : aucune
// commande au bar (les bouteilles de TABLE sont le système VIP).
//
// Prod fragile : lancer seul, jamais pendant une migration ni un autre test SQL lourd.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { ANON_KEY, ENV, PROJECT_REF, ROOT, SUPABASE_URL, mintSession } from './lib.mjs';

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const LIVE = args.includes('--live');
// --free 1,7,9 : réglage d'UN jour (démo du 19/12/2026). Sur les trois soirées à venir, seules ces tables restent
// libres ; toutes les autres sont prises, chacune par une réservation qui porte sa table. Sans ce drapeau (et donc au
// passage automatique de 6 h 05), la répartition normale revient : rien d'autre à défaire.
const FREE = args.includes('--free') ? args[args.indexOf('--free') + 1].split(',').map(Number).filter((n) => n >= 1 && n <= 9) : null;
const ASSETS = args.includes('--assets');
const dayArg = args[args.indexOf('--day') + 1];
const VENUE = 'womber';

const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);

// ------------------------------------------------------------------ SQL (API Management)
async function sql(query, { label = 'sql' } = {}) {
  const token = ENV.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN manquant dans .env.local');
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      });
    } catch (e) {
      // Coupure réseau : chaque requête est une transaction, la rejouer est sans risque.
      if (attempt < 3) { await new Promise((r) => setTimeout(r, 4000)); continue; }
      throw e;
    }
    const text = await res.text();
    if (res.ok) { try { return JSON.parse(text); } catch { return text; } }
    if ((res.status === 429 || res.status >= 502) && attempt < 3) { await new Promise((r) => setTimeout(r, 4000)); continue; }
    throw new Error(`${label} → ${res.status} ${text.slice(0, 800)}`);
  }
}
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

// ------------------------------------------------------------------ jour de référence
/** Date de Paris de (maintenant − 6 h) : la soirée « de ce soir » reste la même jusqu'à 6 h du matin (fin de la
 *  plus longue soirée), puis la suivante prend sa place. Avec une bascule à midi, une démo du matin tombait sur une
 *  soirée déjà terminée (constaté le 17/12 à 11 h 45). */
function referenceDay() {
  if (dayArg && /^\d{4}-\d{2}-\d{2}$/.test(dayArg)) return dayArg;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(Date.now() - 6 * 3600e3));
  return parts; // AAAA-MM-JJ
}
const DAY = referenceDay();

// ------------------------------------------------------------------ visuels
const IMG_DIR = '/Users/paul/Desktop/yuno-landing-drinkscopy.nosync/docs/refonte-accueil/illustrations/images';
const ASSET_FILES = [
  ['venue-assets', 'campana/logo.webp', 'campana-profil-original.webp'],
  ['venue-assets', 'campana/etageres.webp', 'campana-etageres-original.webp'],
  ['venue-assets', 'campana/bandeau.webp', 'campana-bandeau.webp'],
  ['event-images', 'campana/no-more-fridays.webp', 'affiche-jeudi-original.webp'],
  ['event-images', 'campana/portalis.webp', 'affiche-vendredi-original.webp'],
  ['event-images', 'campana/la-parisienne.webp', 'affiche-samedi-original.webp'],
];
const pub = (bucket, p) => `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${p}`;
const ASSET = {
  logo: pub('venue-assets', 'campana/logo.webp'),
  cover: pub('venue-assets', 'campana/etageres.webp'),
  nmf: pub('event-images', 'campana/no-more-fridays.webp'),
  portalis: pub('event-images', 'campana/portalis.webp'),
  parisienne: pub('event-images', 'campana/la-parisienne.webp'),
};

async function uploadAssets() {
  for (const [bucket, dest, file] of ASSET_FILES) {
    const body = fs.readFileSync(path.join(IMG_DIR, file));
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${dest}`, {
      method: 'POST',
      headers: { apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'image/webp', 'x-upsert': 'true', 'cache-control': '3600' },
      body,
    });
    if (!res.ok) throw new Error(`upload ${bucket}/${dest} → ${res.status} ${(await res.text()).slice(0, 200)}`);
    log(`visuel ${bucket}/${dest}`);
  }
}
async function assetsPresent() {
  const r = await fetch(ASSET.parisienne, { method: 'HEAD' });
  return r.ok;
}

// ------------------------------------------------------------------ 1. purge des soirées du club
const PURGE_BATCH = (ids) => `
do $p$
declare ids uuid[] := array[${ids.map(lit).join(',')}]::uuid[];
begin
  perform set_config('app.collab_delete_ok', '1', true);
  -- Garde de périmètre : ces soirées sont du club démo, et rien d'autre.
  if exists (select 1 from public.events e where e.id = any (ids)
              and not (e.venue_id = '${VENUE}' or e.partner_venue_id = '${VENUE}')) then
    raise exception 'GARDE DEMO : une soirée hors du club ${VENUE}';
  end if;
  update public.promoters p set pending_amount = greatest(0, p.pending_amount - d.amt)
    from (select promoter_id, sum(coalesce(commission, 0)) amt from public.promoter_conversions
           where event_id = any (ids) and status = 'pending' group by 1) d
   where p.id = d.promoter_id;
  delete from public.promoter_conversions where event_id = any (ids);
  delete from public.promoter_clicks where event_id = any (ids);
  delete from public.invoices where event_id = any (ids);
  delete from public.credit_notes where event_id = any (ids);
  delete from public.visitor_sessions where event_id = any (ids);
  delete from public.visitor_sessions where venue_id = '${VENUE}' and session_id like 'campana-pre-%';
  delete from public.live_visitor_pings where event_id = any (ids);
  delete from public.cart_snapshots where event_id = any (ids);
  delete from public.promo_code_redemptions where event_id = any (ids);
  delete from public.push_campaigns where event_id = any (ids);
  delete from public.discovery_event_notifications where event_id = any (ids);
  delete from public.ticket_round_exchanges where event_id = any (ids);
  delete from public.vip_consumptions where event_id = any (ids)
     or table_reservation_id in (select id from public.table_reservations where event_id = any (ids));
  delete from public.orders where event_id = any (ids);
  delete from public.cloakroom_transactions where event_id = any (ids)
     or ticket_id in (select id from public.tickets where event_id = any (ids));
  delete from public.staff_notifications where event_id = any (ids);
  delete from public.organizer_notifications where event_id = any (ids);
  delete from public.customer_activity_log where event_id = any (ids);
  delete from public.attribution_touchpoints where event_id = any (ids);
  delete from public.revenue_distributions where event_id = any (ids);
  delete from public.night_ops_events where event_id = any (ids);
  delete from public.agency_conversions where event_id = any (ids);
  update public.tickets set upgraded_from_ticket_id = null where event_id = any (ids) and upgraded_from_ticket_id is not null;
  delete from public.events where id = any (ids);
end
$p$;`;

async function purgeClubEvents() {
  const rows = await sql(`select id from public.events where venue_id = '${VENUE}' or partner_venue_id = '${VENUE}' order by start_at`);
  const ids = rows.map((r) => r.id);
  if (DRY) { log(`[dry] ${ids.length} soirée(s) du club seraient effacées`); return ids.length; }
  const size = ids.length > 40 ? 8 : 40;
  for (let i = 0; i < ids.length; i += size) {
    await sql(PURGE_BATCH(ids.slice(i, i + size)), { label: 'purge' });
    if (ids.length > 40) log(`purge ${Math.min(i + size, ids.length)}/${ids.length}`);
  }
  return ids.length;
}

// ------------------------------------------------------------------ 2. le club, son catalogue VIP
// Les trois zones du plan (décision de Paul, 18/12 : Backstage 800 € / 10 pers., Patio 560 € / 8, Piste 360 € / 6).
// Ids de zones existantes ; l'ancienne zone « Salon » (tables 3 et 4) est fondue dans Backstage. La géométrie du
// plan, et donc la visite 3D du club, ne bougent pas : zones, noms, couleurs et prix ne coupent pas la 3D (D4).
const MERGED_ZONE = { from: 'fd9f7ba9-4649-4efc-8aa4-cd65f985171d', into: '66120dd5-b358-4f35-ac52-d5b72fa3b443' };
const ZONES = [
  { id: '66120dd5-b358-4f35-ac52-d5b72fa3b443', name: 'Backstage', color: '#F2B23C', pos: 0, tables: 4, price: 800, cap: 10, deposit: 300, mode: 'online' },
  { id: 'b0476718-7143-4c12-a270-c397925956a4', name: 'Patio', color: '#B388FF', pos: 1, tables: 3, price: 560, cap: 8, deposit: 560, mode: 'online' },
  { id: '21dad245-b463-4d84-ad03-ba5640c97e9d', name: 'Piste', color: '#2FC4C4', pos: 2, tables: 2, price: 360, cap: 6, deposit: 0, mode: 'on_site' },
];

const CATALOG_SQL = `
do $c$
declare v_fp_before text; v_fp_after text;
begin
  -- Séries récurrentes : éteintes (elles régénéraient des soirées vides chaque semaine).
  update public.owner_recurring_templates set is_active = false where venue_id = '${VENUE}' and is_active;

  update public.venues set
    name = 'Campana Club', slug = 'campana-club', city = 'Paris',
    legal_name = 'SAS Campana Club',
    description = 'Club parisien, house et disco jusqu''au petit matin. Billets, guest list et tables VIP.',
    logo_url = ${lit(ASSET.logo)}, cover_url = ${lit(ASSET.cover)}, cover_position = '{"x":50,"y":50}'::jsonb,
    home_banner = jsonb_build_object('url', ${lit(ASSET.cover)}, 'x', 50, 'y', 42, 'zoom', 1, 'dim', 'medium'),
    instagram_url = null, music_genre = 'House', bar_names = array['Bar principal']
   where id = '${VENUE}';

  -- Tables 3 et 4 : rattachées à Backstage (changement de zone seulement, aucune position ne bouge).
  update public.venue_floor_plans f set layout = jsonb_set(f.layout, '{tables}', (
      select coalesce(jsonb_agg(case when t->>'zoneId' = '${MERGED_ZONE.from}' then t || jsonb_build_object('zoneId', '${MERGED_ZONE.into}') else t end order by o), '[]'::jsonb)
        from jsonb_array_elements(f.layout->'tables') with ordinality as x(t, o)))
   where f.venue_id = '${VENUE}' and f.event_id is null;

  -- Catégories : trois. Les anciennes (VIP, Ultra VIP, Floor, Diamond…) partent.
${ZONES.map((z) => `  update public.table_zones set name = ${lit(z.name)}, color = ${lit(z.color)}, position = ${z.pos}, tables_count = ${z.tables}, price = ${z.price} where id = ${lit(z.id)} and venue_id = '${VENUE}';`).join('\n')}
  delete from public.table_packs p where p.venue_id = '${VENUE}' and p.event_id is null
     and p.zone_id not in (${ZONES.map((z) => lit(z.id)).join(',')})
     and not exists (select 1 from public.table_reservations r where r.pack_id = p.id);
  delete from public.table_zones z where z.venue_id = '${VENUE}' and z.event_id is null
     and z.id not in (${ZONES.map((z) => lit(z.id)).join(',')})
     and not exists (select 1 from public.table_reservations r where r.zone_id = z.id)
     and not exists (select 1 from public.table_packs p where p.zone_id = z.id);
${ZONES.map((z) => `  update public.table_packs set name = ${lit(z.name)}, base_price = ${z.price}, base_capacity = ${z.cap}, minimum_spend = ${z.price},
      deposit = ${z.deposit}, deposit_type = 'fixed', payment_mode = '${z.mode}', is_active = true, is_category_default = true,
      arrival_deadline = '01:00', extra_person_price = 0, max_extra_persons = 0, description = null, tables_count = ${z.tables}
   where venue_id = '${VENUE}' and event_id is null and zone_id = ${lit(z.id)};`).join('\n')}

  -- Plan du club : seuls les libellés de catégorie suivent (même géométrie, la 3D reste valable).
  select public.vip_plan_geometry_fingerprint(layout) into v_fp_before from public.venue_floor_plans where venue_id = '${VENUE}' and event_id is null;
  update public.venue_floor_plans f set layout = jsonb_set(f.layout, '{tables}', (
      select coalesce(jsonb_agg(
        case when z.id is null then t
             else t || jsonb_build_object('zoneName', z.name, 'zoneColor', z.color, 'name', 'Table ' || coalesce(t->>'number', t->>'name'),
                                         -- capacité de la table = celle de sa zone (la 3D lit « jusqu'à N pers. » ici)
                                         'capacity', case z.id::text ${ZONES.map((z) => `when '${z.id}' then ${z.cap}`).join(' ')} else (t->>'capacity')::int end) end
        order by o), '[]'::jsonb)
        from jsonb_array_elements(f.layout->'tables') with ordinality as x(t, o)
        left join public.table_zones z on z.id::text = t->>'zoneId'))
   where f.venue_id = '${VENUE}' and f.event_id is null;
  select public.vip_plan_geometry_fingerprint(layout) into v_fp_after from public.venue_floor_plans where venue_id = '${VENUE}' and event_id is null;
  if v_fp_before is distinct from v_fp_after then
    raise exception 'GARDE 3D : la géométrie du plan du club aurait changé';
  end if;

  -- Visite 3D : les secteurs du paquet portaient d'anciens noms (« Alcova », « Pista »).
  -- Seul le NOM affiché change (ids, polygones, vues intacts : rien de la géométrie). Un secteur à une seule
  -- catégorie prend le nom de sa catégorie ; celui des tables 1 à 4 garde « Backstage »
  -- (choix de Paul, 17/12 : le nom reste, même en français).
  update public.vip_3d_packages p set manifest = jsonb_set(p.manifest, '{sectors}', (
      select coalesce(jsonb_agg(
        case s->>'id' when 'backstage' then s || '{"name":"Backstage"}'::jsonb
                      when 'alcova'    then s || '{"name":"Patio"}'::jsonb
                      when 'pista'     then s || '{"name":"Piste"}'::jsonb
                      else s end order by o), '[]'::jsonb)
        from jsonb_array_elements(p.manifest->'sectors') with ordinality as x(s, o)))
   where p.venue_id = '${VENUE}' and jsonb_typeof(p.manifest->'sectors') = 'array';

  -- Restes des anciens semis (adresses @demo.womber.fr, d'avant le domaine fictif du club) : fiches clients et
  -- factures semées (préfixe YUNO-) qui ne tiennent plus à aucune soirée du club.
  delete from public.venue_customers where venue_id = '${VENUE}' and email like '%@demo.womber.fr';
  delete from public.invoices where venue_id = '${VENUE}' and customer_email like '%@demo.womber.fr' and invoice_number like 'YUNO-%';

  -- Contacts semés par les anciens scripts (acheteurs des anciennes soirées) : ils n'ont plus de ventes.
  delete from public.newsletter_subscriptions
   where venue_id = '${VENUE}' and (email like '%@demo.womber.fr' or email like '%@campana-club.example')
     and (email ~ '\\.[pv][0-9]+@demo\\.womber\\.fr$' or email ~ '^seedp?\\.' or source in ('seed.event_funnel', 'seed.campana'));
end
$c$;`;

// ------------------------------------------------------------------ 2 bis. le staff du club (lot 2)
// Noms affichés (prénom, nom, titre) des comptes staff démo : rejoués à chaque reconstruction. E-mails, mots de
// passe et rôles sont gelés / intouchés ; les comptes du testeur Apple ne sont jamais écrits ici.
const STAFF = [
  { email: 'viphost@womber.fr', first: 'Léa', last: 'Marchand', title: 'Serveuse VIP' },
  { email: 'manager@womber.fr', first: 'Maxime', last: 'Delorme', title: 'Responsable de salle' },
  { email: 'bouncer@womber.fr', first: 'Mehdi', last: 'Cissé', title: 'Chef de porte' },
  { email: 'cloakroom@womber.fr', first: 'Océane', last: 'Lambert', title: 'Vestiaire' },
  { email: 'barman@womber.fr', first: 'Antoine', last: 'Roche', title: 'Barman' },
];
const STAFF_SQL = STAFF.map((u) => `update public.profiles set first_name = ${lit(u.first)}, last_name = ${lit(u.last)},
  staff_display_name = null, staff_title = ${lit(u.title)}, preferred_language = 'fr' where email = ${lit(u.email)} and email like '%@womber.fr';`).join('\n');
// Secteurs du service de ce soir : Léa sert le Backstage, Maxime (responsable de salle) le Patio et la Piste.
const SECTIONS = { 'viphost@womber.fr': ['Backstage'], 'manager@womber.fr': ['Patio', 'Piste'] };

// ------------------------------------------------------------------ 3. les soirées
// k = 0 : l'édition à venir (offset 0 / 1 / 2) ; k = 1..8 : les éditions des 8 semaines d'avant.
const NIGHTS = [
  {
    key: 'nmf', title: 'No more Fridays', offset: 0, start: '23:30', end: '05:30', poster: ASSET.nmf, genres: ['House'],
    description: 'Le jeudi qui se prend pour un vendredi. House, disco et edits jusqu\'au matin.',
    rounds: [['Early', 8, 100], ['Regular', 10, 250], ['Late', 12, 50]],
    tickets: 322, gl: 120, quota: 150,
  },
  {
    key: 'portalis', title: 'Campana Club w/ Portalis', offset: 1, start: '23:00', end: '06:00', poster: ASSET.portalis, genres: ['House'],
    description: 'Portalis aux platines, house music all night. Dernières places.',
    rounds: [['Early', 10, 100], ['Regular', 14, 220], ['Late', 18, 80]],
    tickets: 386, gl: 150, quota: 150,   // presque complet : la page reste ouverte (billets Late et tables)
  },
  {
    key: 'parisienne', title: 'La Parisienne', offset: 2, start: '23:30', end: '05:30', poster: ASSET.parisienne, genres: ['House'],
    description: 'Le samedi parisien du Campana : disco, house et tables au bord de la piste.',
    rounds: [['Early', 10, 100], ['Regular', 13, 220], ['Late', 16, 80]],
    tickets: 276, gl: 78, quota: 150,
  },
];

// « Ce soir » : les réservations du service, fixes. table = numéro du plan (null = à placer).
// state : placed | to_place | requested | cancelled. pay : deposit | full | on_site.
const TONIGHT = [
  // Règle du 19/12 (Paul) : côté client, l'état des tables doit se lire pareil sur le plan, les cartes de zone et la
  // fiche. Donc AUCUNE réservation sans table (elle remplirait la zone sans éteindre de table), et au moins une table
  // libre dans chaque zone. Ce soir : prises 1, 2, 3 (demandée), 5, 6 · libres 4, 7, 8, 9.
  { name: 'Julia Renard', guests: 8, zone: 'Backstage', table: 1, state: 'placed', remark: null },
  { name: 'Thomas Sala', guests: 10, zone: 'Backstage', table: 2, state: 'placed', remark: 'Habitué, aime le Dom Pérignon' },
  { name: 'Yanis Haddad', guests: 5, zone: 'Backstage', table: 3, state: 'requested', remark: 'Demande une table en Backstage, près du DJ' },
  { name: 'Inès Morel', guests: 6, zone: 'Patio', table: 5, state: 'placed', remark: 'Anniversaire : bougie sur la bouteille à 1 h' },
  { name: 'Hugo Tavares', guests: 6, zone: 'Patio', table: 6, state: 'placed', remark: null },
  { name: 'Marc Lefèvre', guests: 6, zone: 'Patio', table: null, state: 'cancelled', remark: null },
];
if (FREE) {
  // Ce soir avec --free : les mêmes personnes, déplacées vers les tables à prendre, plus ce qu'il faut pour les remplir.
  const ZONE_OF = (t) => (t <= 4 ? 'Backstage' : t <= 7 ? 'Patio' : 'Piste');
  const extra = [['Camille Durand', 6], ['Sarah Amar', 8], ['Karim Benali', 7], ['Nora Belkacem', 6]];
  const keep = TONIGHT.filter((r) => r.table && !FREE.includes(r.table));
  const moved = TONIGHT.filter((r) => r.table && FREE.includes(r.table));
  const cancelled = TONIGHT.filter((r) => !r.table);
  const todo = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((t) => !FREE.includes(t) && !keep.some((r) => r.table === t));
  const pool = [...moved.map((r) => [r.name, r.guests, r.remark]), ...extra];
  const added = todo.map((t, i) => ({ name: pool[i][0], guests: Math.min(pool[i][1], t <= 4 ? 10 : t <= 7 ? 8 : 6), zone: ZONE_OF(t), table: t, state: 'placed', remark: pool[i][2] ?? null }));
  TONIGHT.splice(0, TONIGHT.length, ...keep, ...added, ...cancelled);
}

function buildSql() {
  const nightRows = [];
  for (const n of NIGHTS) {
    for (let k = 0; k <= 8; k++) {
      nightRows.push(`(${lit(n.key)}, ${k}, ${n.offset - 7 * k}, ${lit(n.title)}, ${lit(n.start)}, ${lit(n.end)}, ${lit(n.poster)}, ${lit(JSON.stringify(n.rounds))}::jsonb, ${n.tickets}, ${n.gl}, ${n.quota}, ${lit(n.description)}, array[${n.genres.map(lit).join(',')}])`);
    }
  }
  const tonightRows = TONIGHT.map((t, i) =>
    `(${i + 1}, ${lit(t.name)}, ${t.guests}, ${lit(t.zone)}, ${t.table ?? 'null'}, ${lit(t.state)}, ${t.remark ? lit(t.remark) : 'null'})`).join(',\n    ');

  return `
create or replace function pg_temp.r(k text) returns double precision language sql immutable as
  $$ select (abs(hashtextextended(k, 1719)) % 1000000) / 1000000.0 $$;
create or replace function pg_temp.uid(k text) returns uuid language sql immutable as
  $$ select md5('campana:' || k)::uuid $$;
create or replace function pg_temp.pname(i int) returns text language sql immutable as $$
  select (array['Léa','Chloé','Inès','Camille','Manon','Sarah','Emma','Zoé','Jade','Lina','Clara','Louise','Alice','Juliette','Mila','Nina','Rose','Anna','Lou','Eva',
                'Hugo','Lucas','Nathan','Enzo','Louis','Jules','Adam','Théo','Noah','Tom','Arthur','Gabriel','Raphaël','Maxime','Victor','Paul','Hugo','Sacha','Ethan','Malo'])[1 + (i * 7) % 40]
         || ' ' ||
         (array['Martin','Bernard','Dubois','Thomas','Robert','Petit','Durand','Leroy','Moreau','Simon','Laurent','Lefebvre','Michel','Garcia','David','Bertrand','Roux','Vincent','Fournier','Morel',
                'Girard','André','Mercier','Dupont','Lambert','Bonnet','François','Martinez','Legrand','Garnier','Faure','Rousseau','Blanc','Guérin','Muller','Henry','Roussel','Nicolas','Perrin','Morin'])[1 + (i * 13 + i / 40) % 40]
$$;
create or replace function pg_temp.pemail(i int) returns text language sql immutable as $$
  select lower(translate(replace(pg_temp.pname(i), ' ', '.'), 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'aaaeeeeiioouuucAAAEEEEIIOOUUUC')) || '.c' || i || '@campana-club.example'
$$;
create or replace function pg_temp.pgender(i int) returns text language sql immutable as
  $$ select case when (i * 7) % 40 < 20 then 'F' else 'M' end $$;

do $b$
declare
  v_day    date := ${lit(DAY)};
  -- Dernière vente semée : le jour de référence à 11 h 45, jamais après maintenant (--day forcé).
  v_noon   timestamptz := least(now() - interval '5 minutes', (${lit(DAY)}::date + time '11:45') at time zone 'Europe/Paris');
  n        record;
  rd       record;
  v_eid    uuid;
  v_start  timestamptz;
  v_end    timestamptz;
  v_cur    boolean;
  v_pool   int;   -- clients déjà connus avant la semaine de cette soirée (800 anciens + 280 nouveaux par semaine)
  v_h      timestamptz;
  v_from   timestamptz;
  v_total  int;
  v_left   int;
  v_take   int;
  v_q      int;
  v_seq    int;
  v_est    numeric;
  v_at     timestamptz;
  v_scan   timestamptz;
  v_b      int;
  v_c      double precision;
  v_link   uuid;
  v_src    text;
  v_sub    numeric;
  v_fee    numeric;
  v_i      int;
  v_n      int;
  v_gl     uuid;
  v_tbl    record;
  v_pack   record;
  v_rid    uuid;
  v_dep    numeric;
  v_mfee   numeric;
  v_m      record;
  v_cnt    int;
  v_pos    int;
  v_other  int;
  v_plist  uuid;
  v_pn     int;
begin
  perform set_config('yuno.silent_publish', 'on', true);

  create temp table cn on commit drop as
    select x.*, pg_temp.uid(x.key || ':' || x.k) as id,
           ((v_day + x.dd) + x.st::time) at time zone 'Europe/Paris' as start_at,
           ((v_day + x.dd + case when x.en::time < x.st::time then 1 else 0 end) + x.en::time) at time zone 'Europe/Paris' as end_at
      from (values
    ${nightRows.join(',\n    ')}
      ) x(key, k, dd, title, st, en, poster, rounds, tickets, gl, quota, descr, genres);

  -- Tables du plan du club, numérotées.
  create temp table ct on commit drop as
    select (t->>'id')::uuid as id, (t->>'number')::int as num, (t->>'zoneId')::uuid as zone_id, coalesce((t->>'capacity')::int, 8) as cap
      from public.venue_floor_plans f, jsonb_array_elements(f.layout->'tables') t
     where f.venue_id = '${VENUE}' and f.event_id is null and (t->>'number') ~ '^[0-9]+$';
  create temp table cp on commit drop as
    select p.id, p.zone_id, z.name as zone, p.base_price as price, p.deposit, p.payment_mode, p.base_capacity
      from public.table_packs p join public.table_zones z on z.id = p.zone_id
     where p.venue_id = '${VENUE}' and p.event_id is null and p.is_category_default and p.is_active;
  if (select count(*) from ct) < 9 or (select count(*) from cp) < ${ZONES.length} then
    raise exception 'catalogue VIP du club incomplet (plan %, formules %)', (select count(*) from ct), (select count(*) from cp);
  end if;

  for n in select * from cn order by start_at loop
    v_eid := n.id; v_start := n.start_at; v_end := n.end_at; v_cur := (n.k = 0);
    v_pool := 800 + (8 - n.k) * 280;
    -- Fin des ventes : pour une soirée à venir, le jour de référence avant midi (jamais dans le futur).
    v_h := case when v_cur then least(v_noon, v_start - interval '1 hour') else v_start - interval '1 hour' end;
    v_from := v_start - interval '24 days';
    -- Billets vendus : l'édition à venir = sa cible ; les éditions passées : 70 à 98 % de la jauge.
    v_total := case when v_cur then n.tickets
                    else least(400, round(400 * (0.60 + 0.035 * (8 - n.k) + 0.08 * pg_temp.r(v_eid::text || ':fill')))::int) end;
    if n.key = 'portalis' and n.k between 1 and 3 then v_total := 400; end if;

    insert into public.events (id, title, description, venue_id, start_at, end_at, timezone, status, is_active,
      event_kind, event_type, event_mode, poster_url, poster_position, music_genres, music_genre, visibility,
      ticketing_enabled, tables_enabled, published_at, created_at, ticket_selling_mode, rounds_visibility,
      reveal_address_in_email, tickets_sold_out, tables_sold_out, guest_list_sold_out, waitlist_enabled)
    values (v_eid, n.title, n.descr, '${VENUE}', v_start, v_end, 'Europe/Paris', 'active', true,
      'club_event', 'club', 'solo_venue', n.poster, '{"x":0,"y":0,"scale":1}'::jsonb, n.genres, n.genres[1], 'public',
      true, true, v_start - interval '30 days', v_start - interval '32 days', 'rounds', 'preview_upcoming',
      true, false, false, n.key = 'portalis' and v_cur, false);

    -- Paliers de billets.
    v_pos := 0;
    for rd in select (e->>0) as name, (e->>1)::numeric as price, (e->>2)::int as cap, o
                from jsonb_array_elements(n.rounds) with ordinality as x(e, o) order by o loop
      -- Une boisson offerte avant 02:00 (heure fixe) + la même description courte pour les trois.
      insert into public.ticket_rounds (id, event_id, name, price, max_tickets, tickets_sold, position, is_active, auto_activate,
                                        includes_drink, drink_deadline_type, drink_cutoff_time, description)
      values (pg_temp.uid(v_eid::text || ':r' || rd.o), v_eid, rd.name, rd.price, rd.cap, 0, v_pos, v_pos = 0, true,
              true, 'fixed_time', '02:00',
              'Entrée au club, avec une consommation incluse avant 02:00.');
      v_pos := v_pos + 1;
    end loop;

    -- Billets, palier après palier.
    v_left := v_total; v_seq := 0; v_est := greatest(1, v_total / 2.1);
    for rd in select id, price, max_tickets as cap from public.ticket_rounds where event_id = v_eid order by position loop
      exit when v_left <= 0;
      v_take := least(v_left, rd.cap); v_left := v_left - v_take;
      while v_take > 0 loop
        v_seq := v_seq + 1;
        v_c := pg_temp.r(v_eid::text || ':q' || v_seq);
        v_q := least(v_take, case when v_c < 0.38 then 1 when v_c < 0.78 then 2 when v_c < 0.94 then 3 else 4 end);
        v_take := v_take - v_q;
        v_at := v_h - (v_h - v_from) * power(greatest(0, 1 - v_seq / v_est), 1.7)
                - interval '5 hours' * pg_temp.r(v_eid::text || ':j' || v_seq);
        v_at := greatest(v_from, least(v_h, v_at));
        -- Qui achète : 22 % de nouveaux de la semaine, sinon un client déjà connu (les anciens reviennent le plus).
        v_b := case when pg_temp.r(v_eid::text || ':bn' || v_seq) < 0.20
                    then v_pool + 1 + floor(pg_temp.r(v_eid::text || ':b' || v_seq) * 280)::int
                    else 1 + floor(power(pg_temp.r(v_eid::text || ':b' || v_seq), 2.0) * v_pool)::int end;
        v_c := pg_temp.r(v_eid::text || ':c' || v_seq);
        v_src := case when v_c < 0.40 then 'direct' when v_c < 0.66 then 'insta' when v_c < 0.75 then 'tiktok'
                      when v_c < 0.83 then 'whatsapp' when v_c < 0.91 then 'instagram'
                      when v_c < 0.96 then 'marketplace' else 'social' end;
        v_link := null;
        if v_src in ('insta', 'tiktok', 'whatsapp', 'newsletter') then
          select l.id into v_link from public.tracked_links l
           where l.event_id = v_eid and l.utm_source = case v_src when 'insta' then 'instagram' else v_src end limit 1;
        end if;
        v_sub := rd.price * v_q;
        v_fee := round(greatest(0.99, v_sub * 0.04), 2);
        v_scan := case when not v_cur and pg_temp.r(v_eid::text || ':s' || v_seq) < 0.83
                       then v_start + interval '20 minutes' + interval '3 hours' * power(pg_temp.r(v_eid::text || ':st' || v_seq), 1.4) end;
        insert into public.tickets (id, event_id, ticket_round_id, user_email, full_name, quantity, unit_price, total_price,
                                    service_fee, insurance_fee, status, paid_at, created_at, entry_scanned, entry_scanned_at,
                                    attribution_source, tracked_link_id, qr_code)
        values (pg_temp.uid(v_eid::text || ':t' || v_seq), v_eid, rd.id, pg_temp.pemail(v_b), pg_temp.pname(v_b), v_q, rd.price,
                v_sub + v_fee, v_fee, 0, 'paid', v_at, v_at, v_scan is not null, v_scan,
                case when v_link is not null then 'link' when v_src = 'insta' then 'instagram' else v_src end, v_link,
                'campana-t-' || left(md5(v_eid::text || ':t' || v_seq), 16));
      end loop;
    end loop;

    -- Guest list maison.
    v_gl := pg_temp.uid(v_eid::text || ':gl');
    insert into public.guest_lists (id, event_id, venue_id, quota, free_before_time, is_active, visible_on_club_page,
                                    holder_type, holder_label, entry_kind, manually_sold_out)
    values (v_gl, v_eid, '${VENUE}', n.quota, '00:30', true, true, 'club', 'Liste maison', 'normal', n.key = 'portalis' and v_cur);
    -- Les listes des promoteurs du club (créées par la base à l'insertion de la soirée) prennent leur part ;
    -- la liste maison garde le reste de la jauge.
    select coalesce(sum(quota), 0), (array_agg(id order by created_at))[1] into v_other, v_plist
      from public.guest_lists where event_id = v_eid and id <> v_gl and is_active;
    update public.guest_lists set quota = greatest(10, n.quota - v_other) where id = v_gl;
    -- Pas de sous-quota par type ni par genre : seule la jauge compte.
    update public.guest_lists set quota_normal = 0, quota_drink = 0, quota_table = 0, quota_female = null, quota_male = null
     where event_id = v_eid;
    v_n := case when v_cur then n.gl else 80 + 6 * (8 - n.k) + floor(15 * pg_temp.r(v_eid::text || ':gln'))::int end;
    v_pn := case when v_plist is null then 0 when n.key = 'portalis' and v_cur then v_other
                 else least(v_other, round(v_n * v_other::numeric / n.quota))::int end;
    for v_i in 1..v_n loop
      v_b := 1 + ((v_i * 263 + floor((v_pool + 280) * pg_temp.r(v_eid::text || ':glo'))::int) % (v_pool + 280));  -- une personne une fois par liste
      v_at := v_h - (v_h - (v_start - interval '12 days')) * power(1 - v_i::numeric / (v_n + 1), 1.5);
      v_scan := case when not v_cur and pg_temp.r(v_eid::text || ':gs' || v_i) < 0.82
                     then v_start + interval '10 minutes' + interval '2 hours' * power(pg_temp.r(v_eid::text || ':gst' || v_i), 1.6) end;
      insert into public.guest_list_entries (id, guest_list_id, full_name, email, phone, qr_code, status, entry_type, gender,
                                             created_at, entry_scanned, entry_scanned_at, attribution_source, tracked_link_id)
      values (pg_temp.uid(v_eid::text || ':g' || v_i), case when v_i <= v_pn then v_plist else v_gl end, pg_temp.pname(v_b), pg_temp.pemail(v_b),
              '+336' || lpad((abs(hashtextextended('ph' || v_b, 7)) % 100000000)::text, 8, '0'),
              'campana-gl-' || left(md5(v_eid::text || ':g' || v_i), 16),
              case when v_scan is not null then 'entered' else 'confirmed' end, 'normal', pg_temp.pgender(v_b),
              v_at, v_scan is not null, v_scan,
              -- Provenance de l'inscription (liste maison) : 6 sur 10 arrivent par un lien suivi de la soirée, sinon « direct ».
              -- La liste d'un promoteur garde sa provenance « promoteur », posée par la base.
              case when v_i > v_pn and pg_temp.r(v_eid::text || ':gc' || v_i) < 0.60 then 'link' else 'direct' end,
              case when v_i > v_pn and pg_temp.r(v_eid::text || ':gc' || v_i) < 0.60 then
                (select l.id from public.tracked_links l where l.event_id = v_eid
                    and l.utm_source = case when pg_temp.r(v_eid::text || ':gc' || v_i) < 0.38 then 'instagram'
                                            when pg_temp.r(v_eid::text || ':gc' || v_i) < 0.50 then 'whatsapp' else 'tiktok' end limit 1) end);
    end loop;

    if n.key = 'portalis' and v_cur then update public.guest_lists set manually_sold_out = true where event_id = v_eid; end if;

    -- Tables VIP.
    if v_cur and n.key = 'nmf' then
      -- Le service de ce soir : réservations fixes, dans des états variés.
      for v_tbl in select * from (values
    ${tonightRows}
          ) x(i, name, guests, zone, tnum, state, remark) loop
        select * into v_pack from cp where cp.zone = v_tbl.zone;
        v_rid := pg_temp.uid(v_eid::text || ':tr' || v_tbl.i);
        v_dep := case when v_pack.payment_mode = 'on_site' then 0 else v_pack.deposit end;
        v_mfee := case when v_dep > 0 then round(least(25, greatest(0.99, v_dep * 0.04)), 2) else 0 end;
        v_at := v_h - interval '1 day' * (2 + 9 * pg_temp.r(v_rid::text));
        insert into public.table_reservations (id, event_id, pack_id, zone_id, user_email, full_name, phone, guest_count,
          total_price, deposit, service_fee, management_fee, payment_mode, status, paid_at, created_at, remarks,
          vip_status, placement_status, assigned_table_id, requested_table_id, placed_at, minimum_spend, qr_code,
          refunded_at, refund_amount, refund_reason, purchase_source, attribution_source)
        values (v_rid, v_eid, v_pack.id, v_pack.zone_id,
          lower(translate(replace(v_tbl.name, ' ', '.'), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc')) || '.vip@campana-club.example',
          v_tbl.name, '+3361' || lpad((abs(hashtextextended(v_tbl.name, 3)) % 10000000)::text, 7, '0'), v_tbl.guests,
          v_pack.price, v_dep, 0, v_mfee, v_pack.payment_mode,
          case when v_tbl.state = 'cancelled' then 'refunded' else 'paid' end,
          v_at, v_at, v_tbl.remark, 'waiting',
          case v_tbl.state when 'placed' then 'approved' when 'requested' then 'requested' else 'none' end,
          case when v_tbl.state = 'placed' then (select id from ct where num = v_tbl.tnum) end,
          case when v_tbl.state = 'requested' then (select id from ct where num = v_tbl.tnum) end,
          case when v_tbl.state = 'placed' then v_at + interval '3 hours' end,
          v_pack.price, 'campana-tr-' || left(md5(v_rid::text), 16),
          case when v_tbl.state = 'cancelled' then v_at + interval '1 day' end,
          case when v_tbl.state = 'cancelled' then v_dep end,
          case when v_tbl.state = 'cancelled' then 'Annulation du client' end,
          'direct', 'direct');
      end loop;
    else
      -- Demain : complet (toutes les tables) ; après-demain : 4 tables ; éditions passées : 3 à 6 tables servies (un club ne remplit pas ses 9 tables chaque soir).
      -- Demain : prises 1, 4, 7, 9 ; après-demain : prises 2, 3, 5, 8 (chaque zone garde une table libre, et sur les trois
      -- soirées à venir chacune des 9 tables est libre au moins une fois).
      v_cnt := case when v_cur then 9
                    else least(9, 3 + (8 - n.k) / 4 + floor(3 * pg_temp.r(v_eid::text || ':tc'))::int) end;
      v_i := 0;
      for v_tbl in select ct.*, row_number() over (order by pg_temp.r(v_eid::text || ':tt' || ct.num)) as rk from ct
                    where not v_cur or ct.num = any (${FREE ? `array[${[1, 2, 3, 4, 5, 6, 7, 8, 9].filter((t) => !FREE.includes(t)).join(', ')}]` : `case n.key when 'portalis' then array[1, 4, 7, 9] else array[2, 3, 5, 8] end`})
                    order by rk limit v_cnt loop
        v_i := v_i + 1;
        select * into v_pack from cp where cp.zone_id = v_tbl.zone_id;
        v_rid := pg_temp.uid(v_eid::text || ':tr' || v_i);
        v_b := 1 + floor(power(pg_temp.r(v_rid::text || ':b'), 1.3) * v_pool)::int;
        v_dep := case when v_pack.payment_mode = 'on_site' then 0 else v_pack.deposit end;
        v_mfee := case when v_dep > 0 then round(least(25, greatest(0.99, v_dep * 0.04)), 2) else 0 end;
        v_at := least(v_h, v_start - interval '1 day' * (1 + 12 * power(pg_temp.r(v_rid::text), 1.5)));
        v_scan := case when not v_cur then v_start + interval '45 minutes' + interval '2 hours' * pg_temp.r(v_rid::text || ':a') end;
        insert into public.table_reservations (id, event_id, pack_id, zone_id, user_email, full_name, phone, guest_count,
          total_price, deposit, service_fee, management_fee, payment_mode, status, paid_at, created_at,
          vip_status, placement_status, assigned_table_id, placed_at, minimum_spend, qr_code,
          checked_in_at, entry_scanned, entry_scanned_at, finished_at, purchase_source, attribution_source)
        values (v_rid, v_eid, v_pack.id, v_pack.zone_id, pg_temp.pemail(v_b), pg_temp.pname(v_b),
          '+336' || lpad((abs(hashtextextended('ph' || v_b, 7)) % 100000000)::text, 8, '0'),
          greatest(4, least(v_tbl.cap, v_pack.base_capacity) - floor(3 * pg_temp.r(v_rid::text || ':g'))::int),
          v_pack.price, v_dep, 0, v_mfee, v_pack.payment_mode, 'paid', v_at, v_at,
          case when v_cur then 'waiting' else 'finished' end, 'approved', v_tbl.id, v_at + interval '2 hours', v_pack.price,
          'campana-tr-' || left(md5(v_rid::text), 16),
          v_scan, v_scan is not null, v_scan, case when v_scan is not null then v_start + interval '5 hours' end,
          -- Provenance : une table sur deux vient d'Instagram (sinon « direct », affiché « Inconnue » dans Commandes).
          'direct', case when pg_temp.r(v_rid::text || ':src') < 0.15 then 'instagram' else 'direct' end);
        -- Bouteilles servies (éditions passées) : de quoi atteindre le minimum, parfois plus.
        if not v_cur then
          v_sub := 0; v_q := 0;
          for v_m in select mi.* from public.vip_menu_items mi
                      where mi.venue_id = '${VENUE}' and mi.event_id is null and mi.price > 0
                      order by pg_temp.r(v_rid::text || ':m' || mi.id::text) loop
            exit when v_sub >= v_pack.price * (1 + 0.4 * pg_temp.r(v_rid::text || ':more')) or v_q >= 5;
            v_q := v_q + 1; v_sub := v_sub + v_m.price;
            insert into public.vip_consumptions (id, table_reservation_id, venue_id, event_id, item_name, item_type, quantity,
              unit_price, total_price, served_at, created_at, category, menu_item_id, brand, source)
            values (pg_temp.uid(v_rid::text || ':cons' || v_q), v_rid, '${VENUE}', v_eid, v_m.name, 'bottle', 1, v_m.price, v_m.price,
              v_scan + interval '20 minutes' * v_q, v_scan + interval '20 minutes' * v_q, v_m.category, v_m.id, v_m.brand, 'staff');
            -- La même bouteille comme COMMANDE servie : c'est ce que lit la Carte des bouteilles (« commandée N fois
            -- ce mois-ci », sinon « jamais »). Statut 'served' : aucune notification (le déclencheur ne suit que 'pending').
            if v_scan is not null then
              insert into public.vip_table_orders (id, table_reservation_id, venue_id, event_id, status, total_amount, source,
                created_at, confirmed_at, served_at)
              values (pg_temp.uid(v_rid::text || ':ord' || v_q), v_rid, '${VENUE}', v_eid, 'served', v_m.price, 'server',
                v_scan + interval '20 minutes' * v_q - interval '6 minutes', v_scan + interval '20 minutes' * v_q - interval '5 minutes',
                v_scan + interval '20 minutes' * v_q);
              insert into public.vip_table_order_items (id, order_id, menu_item_id, quantity, unit_price, is_included)
              values (pg_temp.uid(v_rid::text || ':oi' || v_q), pg_temp.uid(v_rid::text || ':ord' || v_q), v_m.id, 1, v_m.price, false);
            end if;
          end loop;
        end if;
      end loop;
    end if;

    -- Visites de la page de la soirée.
    -- Autant de visites qu'il en faut pour que ~9,7 % finissent par une commande : les commandes du tunnel
    -- (billets, tables, inscriptions guest list) retombent sur les vraies ventes de la soirée.
    v_n := round(((select count(*) from public.tickets t where t.event_id = v_eid)
                + (select count(*) from public.table_reservations r where r.event_id = v_eid)
                + (select count(*) from public.guest_list_entries g join public.guest_lists l on l.id = g.guest_list_id where l.event_id = v_eid)
                 ) / 0.097)::int;
    insert into public.visitor_sessions (id, session_id, visitor_id, venue_id, event_id, entry_page, entry_page_type,
        referrer_category, utm_source, device_type, visited_at, created_at, last_activity_at, added_to_cart,
        proceeded_to_checkout, completed_order, is_returning, pages_viewed, duration_seconds, scroll_depth_max,
        city, region, country, country_code, latitude, longitude, user_agent, language)
    select pg_temp.uid(v_eid::text || ':v' || g), 'campana-' || left(md5(v_eid::text || ':v' || g), 20), case when vp < 0.16 then md5('campana-new' || v_eid::text || g) else md5('campana-visitor' || floor(power((vp - 0.16) / 0.84, 1.4) * 6000)::int) end,
           '${VENUE}', v_eid, '/event/' || v_eid, 'event_page',
           case when c < 0.40 then 'direct' when c < 0.72 then 'social' when c < 0.84 then 'search' else 'internal' end,
           case when c >= 0.40 and c < 0.72 then 'instagram' end,
           case when d < 0.78 then 'mobile' else 'desktop' end,
           at, at, at + interval '2 minutes', rr < 0.32, rr < 0.21, rr < 0.097, vp >= 0.16, 1 + floor(rr * 40)::int % 4,
           (case when du < 0.11 then 3 + du / 0.11 * 6
                 when du < 0.40 then 10 + (du - 0.11) / 0.29 * 50
                 when du < 0.84 then 60 + (du - 0.40) / 0.44 * 106
                 when du < 0.99 then 180 + (du - 0.84) / 0.15 * 400
                 else 600 + (du - 0.99) / 0.01 * 240 end)::int,
           (case when sc < 0.27 then 4 + sc / 0.27 * 20
                 when sc < 0.51 then 25 + (sc - 0.27) / 0.24 * 24
                 when sc < 0.69 then 50 + (sc - 0.51) / 0.18 * 24
                 when sc < 0.83 then 75 + (sc - 0.69) / 0.14 * 24
                 else 100 end)::int, geo.city, geo.region, geo.country, geo.cc, geo.lat, geo.lng,
           case when d >= 0.78 then 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
                when c >= 0.40 and c < 0.72 and sc < 0.85 then 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101'
                else 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' end,
           case when geo.cc in ('GB') then 'en-GB' when geo.cc = 'ES' then 'es-ES' when w > 0.93 then 'en-US' else 'fr-FR' end
      from (select g, pg_temp.r(v_eid::text || ':vc' || g) as c, pg_temp.r(v_eid::text || ':vd' || g) as d,
                   pg_temp.r(v_eid::text || ':vr' || g) as rr, pg_temp.r(v_eid::text || ':vw' || g) as w,
                   pg_temp.r(v_eid::text || ':vp' || g) as vp, pg_temp.r(v_eid::text || ':vu' || g) as du, pg_temp.r(v_eid::text || ':vs' || g) as sc,
                   greatest(v_from, least(v_h, v_h - (v_h - v_from) * power(pg_temp.r(v_eid::text || ':vt' || g), 1.8))) as at
              from generate_series(1, v_n) g) z
      cross join lateral (
        select * from (values
          (0.55, 'Paris', 'Île-de-France', 'France', 'FR', 48.8566, 2.3522),
          (0.63, 'Boulogne-Billancourt', 'Île-de-France', 'France', 'FR', 48.8397, 2.2399),
          (0.70, 'Saint-Denis', 'Île-de-France', 'France', 'FR', 48.9362, 2.3574),
          (0.76, 'Versailles', 'Île-de-France', 'France', 'FR', 48.8049, 2.1204),
          (0.82, 'Lyon', 'Auvergne-Rhône-Alpes', 'France', 'FR', 45.7640, 4.8357),
          (0.87, 'Lille', 'Hauts-de-France', 'France', 'FR', 50.6292, 3.0573),
          (0.92, 'Bruxelles', 'Bruxelles-Capitale', 'Belgique', 'BE', 50.8503, 4.3517),
          (0.96, 'London', 'England', 'United Kingdom', 'GB', 51.5072, -0.1276),
          (1.01, 'Madrid', 'Comunidad de Madrid', 'España', 'ES', 40.4168, -3.7038)
        ) x(upto, city, region, country, cc, lat, lng)
        where z.w < x.upto order by x.upto limit 1) geo;
  end loop;


  -- Base importée du club (« Clients billetterie 2024-2026 », 1 200 contacts fictifs) : c'est l'ANCIENNE billetterie,
  -- d'avant Yuno. Ses 800 premiers contacts sont les 800 premiers clients du vivier (ils reviennent via Yuno : habitués
  -- et occasionnels) ; les 400 autres ne sont jamais revenus (endormis). Historique à l'échelle d'un club : 1 à 9
  -- soirées à ~15 €, dernière venue avant l'arrivée de Yuno. Rejouable : même rang, mêmes adresses.
  delete from public.newsletter_subscriptions where venue_id = '${VENUE}' and source = 'seed.campana';
  create temp table _imp on commit drop as
    select c.id, c.email as old_email, row_number() over (order by c.id) as rn
      from public.imported_contacts c where c.venue_id = '${VENUE}' and c.product is null;
  update public.newsletter_subscriptions ns set email = pg_temp.pemail(i.rn::int)
    from _imp i where ns.venue_id = '${VENUE}' and i.rn <= 800 and lower(ns.email) = lower(i.old_email)
     and lower(ns.email) <> pg_temp.pemail(i.rn::int);
  update public.imported_contacts c set
      email = case when i.rn <= 800 then pg_temp.pemail(i.rn::int) else c.email end,
      first_name = case when i.rn <= 800 then split_part(pg_temp.pname(i.rn::int), ' ', 1) else c.first_name end,
      last_name = case when i.rn <= 800 then split_part(pg_temp.pname(i.rn::int), ' ', 2) else c.last_name end,
      gender = case when i.rn <= 800 then case pg_temp.pgender(i.rn::int) when 'F' then 'female' else 'male' end else c.gender end,
      event_count = h.nights,
      total_spent = round((h.nights * (11 + 7 * pg_temp.r('imp:p' || i.rn)))::numeric, 2),
      added_at = date_trunc('day', now()) - make_interval(days => 200 + floor(420 * pg_temp.r('imp:a' || i.rn))::int),
      last_purchase_at = date_trunc('day', now()) - make_interval(days => case when i.rn <= 800
          then 72 + floor(70 * pg_temp.r('imp:l' || i.rn))::int
          else 135 + floor(330 * pg_temp.r('imp:l' || i.rn))::int end)
    from _imp i
    cross join lateral (select case when i.rn <= 800 then 1 + floor(9 * power(pg_temp.r('imp:n' || i.rn), 1.0 + i.rn / 400.0))::int
                                    else 1 + floor(4 * power(pg_temp.r('imp:n' || i.rn), 1.8))::int end as nights) h
   where c.id = i.id;

  -- Affiches 16:9 téléversées par Paul dans la Console le 18/12 (une par série, toutes éditions) : sans elles la page
  -- publique pose l'affiche carrée au milieu d'un cadre large. Portalis : son affiche carrée est aussi celle de Paul.
  update public.events e set flyer_wide_url = case e.title
      when 'No more Fridays' then 'https://fulawxvdlwtdlpkycixe.supabase.co/storage/v1/object/public/event-images/a810aed8-1b10-4e41-b325-4bf07f657d72/1797610416521-wide.jpg'
      when 'Campana Club w/ Portalis' then 'https://fulawxvdlwtdlpkycixe.supabase.co/storage/v1/object/public/event-images/a810aed8-1b10-4e41-b325-4bf07f657d72/1797610824138-wide.jpg'
      when 'La Parisienne' then 'https://fulawxvdlwtdlpkycixe.supabase.co/storage/v1/object/public/event-images/a810aed8-1b10-4e41-b325-4bf07f657d72/1797612864044-wide.jpg' end,
    poster_url = case when e.title = 'Campana Club w/ Portalis' then 'https://fulawxvdlwtdlpkycixe.supabase.co/storage/v1/object/public/event-images/events/1797610885063-poster.jpg' else e.poster_url end
   where e.venue_id = '${VENUE}' and e.title in ('No more Fridays', 'Campana Club w/ Portalis', 'La Parisienne');

  -- Les soirées du club démo ne sortent dans AUCUNE liste publique (Explore, recherche, pages ville, push découverte) :
  -- elles restent ouvertes par leur lien direct (demande de Paul, 19/12).
  update public.events set is_discoverable = false where venue_id = '${VENUE}' and is_discoverable;

  -- Clics des liens suivis : à l'échelle des ventes de chaque lien (10 à 14 % des clics finissent par un achat),
  -- répartis sur les trois semaines de vente. Un lien sans vente (newsletter : le club n'a rien envoyé) reste à zéro.
  delete from public.tracked_link_clicks k using public.tracked_links l
   where l.id = k.tracked_link_id and l.venue_id = '${VENUE}';
  insert into public.tracked_link_clicks (tracked_link_id, clicked_at, visitor_id, device_type, in_app, referrer, user_agent, country)
  select l.id,
         least(now() - interval '2 minutes', x.t0 + (x.t1 - x.t0) * power(u.a, 0.55)),
         'c:' || md5(l.id::text || ':' || floor(g * 0.86)::int),
         case when u.b < 0.88 then 'mobile' else 'desktop' end,
         case when u.b >= 0.88 then 'none'
              when l.utm_source = 'instagram' and u.c < 0.82 then 'instagram'
              when l.utm_source = 'tiktok' and u.c < 0.75 then 'tiktok' else 'none' end,
         case l.utm_source when 'instagram' then 'https://l.instagram.com/' when 'tiktok' then 'https://www.tiktok.com/' else null end,
         case when u.b >= 0.88 then 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
              when l.utm_source = 'instagram' and u.c < 0.82 then 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101'
              else 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' end,
         'FR'
    from public.tracked_links l
    join public.events e on e.id = l.event_id and e.venue_id = '${VENUE}'
    cross join lateral (
      select (select count(*) from public.tickets t where t.tracked_link_id = l.id)
           + (select count(*) from public.guest_list_entries ge where ge.tracked_link_id = l.id) as sales,
             e.start_at - interval '21 days' as t0, least(now(), e.start_at + interval '1 hour') as t1,
             0.10 + 0.04 * ((abs(hashtextextended(l.id::text, 11)) % 1000) / 1000.0) as rate) x
    cross join lateral generate_series(1, case when x.sales > 0 then round(x.sales / x.rate)::int else 0 end) g
    cross join lateral (select (abs(hashtextextended(l.id::text || ':a' || g, 5)) % 100000) / 100000.0 as a,
                               (abs(hashtextextended(l.id::text || ':b' || g, 5)) % 100000) / 100000.0 as b,
                               (abs(hashtextextended(l.id::text || ':c' || g, 5)) % 100000) / 100000.0 as c) u
   where l.venue_id = '${VENUE}';

  -- Compteurs de paliers, ligne par ligne (un trigger de palier touche le suivant), puis le palier ouvert.
  for rd in select tr.id from public.ticket_rounds tr join cn on cn.id = tr.event_id loop
    update public.ticket_rounds r
       set tickets_sold = coalesce((select sum(t.quantity) from public.tickets t where t.ticket_round_id = r.id and t.status in ('paid', 'used')), 0)
     where r.id = rd.id;
  end loop;
  update public.ticket_rounds r set is_active = (r.id is not distinct from (
      select r2.id from public.ticket_rounds r2 where r2.event_id = r.event_id and r2.tickets_sold < r2.max_tickets order by r2.position limit 1))
    from cn where cn.id = r.event_id;

  -- Les habitués du site sont déjà venus AVANT la période : une visite de la page du club, 65 à 150 jours plus tôt
  -- (sans elle, tout le monde serait « nouveau visiteur » la première semaine de l'historique).
  insert into public.visitor_sessions (id, session_id, visitor_id, venue_id, entry_page, entry_page_type, referrer_category,
      device_type, visited_at, created_at, last_activity_at, added_to_cart, proceeded_to_checkout, completed_order,
      is_returning, pages_viewed, duration_seconds, scroll_depth_max, city, region, country, country_code)
  select pg_temp.uid('pre:' || g), 'campana-pre-' || g, md5('campana-visitor' || g), '${VENUE}', '/club/campana-club', 'venue_page',
         case when pg_temp.r('pre:c' || g) < 0.5 then 'direct' else 'social' end,
         case when pg_temp.r('pre:d' || g) < 0.78 then 'mobile' else 'desktop' end,
         x.at, x.at, x.at + interval '1 minute', false, false, false, false, 1, 20 + floor(90 * pg_temp.r('pre:u' || g))::int,
         floor(100 * pg_temp.r('pre:s' || g))::int, 'Paris', 'Île-de-France', 'France', 'FR'
    from generate_series(0, 5999) g
    cross join lateral (select now() - make_interval(days => 65 + floor(85 * pg_temp.r('pre:t' || g))::int, hours => floor(24 * pg_temp.r('pre:h' || g))::int) as at) x;

  -- Tunnel d'achat des visites. Une visite avance d'étape en étape, jamais à reculons : choix (32 %), « Vos infos »
  -- (21 %), infos validées (14 %), paiement (12 %), commande (9,7 %). Le pilier suit le poids réel des commandes d'un
  -- club, et chaque commande du tunnel est UNE vraie vente de la soirée (billet ou table) : le billet choisi est le sien.
  create temp table _vv on commit drop as
    select v.id, v.event_id, v.device_type, v.referrer_category, v.visited_at, v.added_to_cart, v.proceeded_to_checkout,
           v.completed_order, p.pillar, pg_temp.r(v.id::text || ':d') as rdm, pg_temp.r(v.id::text || ':q') as rq,
           row_number() over (partition by v.event_id, p.pillar, v.completed_order order by v.id) as rn
      from public.visitor_sessions v join cn on cn.id = v.event_id
      cross join lateral (select case when pg_temp.r(v.id::text || ':p') < 0.60 then 'tickets'
                                      when pg_temp.r(v.id::text || ':p') < 0.63 then 'tables' else 'guest_list' end as pillar) p
     where v.session_id like 'campana-%';
  create temp table _tk on commit drop as
    select t.id, t.event_id, t.ticket_round_id, t.quantity, row_number() over (partition by t.event_id order by t.id) as rn,
           count(*) over (partition by t.event_id) as n
      from public.tickets t join cn on cn.id = t.event_id;
  create temp table _rs on commit drop as
    select r.id, r.event_id, r.pack_id, row_number() over (partition by r.event_id order by r.id) as rn,
           count(*) over (partition by r.event_id) as n
      from public.table_reservations r join cn on cn.id = r.event_id;
  create temp table _rd on commit drop as
    select tr.event_id, array_agg(tr.id order by tr.position) as ids from public.ticket_rounds tr join cn on cn.id = tr.event_id group by 1;
  create index on _vv (event_id); create index on _tk (event_id, rn); create index on _rs (event_id, rn);

  insert into public.event_funnel_events (session_id, event_id, step, pillar, ref_id, quantity, amount_cents, reason, device, source, created_at)
  select 'campana.' || v.id, v.event_id, s.step, s.pillar, s.ref, s.qty, null, null, v.device_type, v.referrer_category,
         v.visited_at + make_interval(secs => s.sec)
    from _vv v
    left join _tk tk on v.pillar = 'tickets' and v.completed_order and tk.event_id = v.event_id and tk.rn = 1 + (v.rn - 1) % tk.n
    left join _rs rs on v.pillar = 'tables' and v.completed_order and rs.event_id = v.event_id and rs.rn = 1 + (v.rn - 1) % rs.n
    left join _rd rnd on rnd.event_id = v.event_id
    cross join lateral (
      select case v.pillar
               when 'tickets' then coalesce(tk.ticket_round_id, rnd.ids[case when v.rq < 0.22 then 1 when v.rq < 0.86 then 2 else 3 end])::text
               when 'tables' then coalesce(rs.pack_id, (select cp.id from cp order by pg_temp.r(v.id::text || cp.id::text) limit 1))::text end as pick,
             case v.pillar when 'tickets' then coalesce(tk.quantity, 1 + floor(v.rq * 3)::int) when 'tables' then 1 end as qty) c
    cross join lateral (values
      ('viewed', null::text, null::text, null::int, 0, true),
      ('selected', v.pillar, c.pick, c.qty, 25, v.added_to_cart),
      ('checkout', v.pillar, null, null, 60, v.proceeded_to_checkout),
      ('details', v.pillar, null, null, 120, v.completed_order or (v.proceeded_to_checkout and v.rdm < 0.38)),
      ('payment', v.pillar, null, null, 150, v.completed_order or (v.proceeded_to_checkout and v.rdm < 0.20)),
      ('purchased', v.pillar, case when tk.id is not null then 'ticket:' || tk.id when rs.id is not null then 'table:' || rs.id end, c.qty, 180, v.completed_order),
      ('shared', null, null, null, 40, v.rdm > 0.984)
    ) s(step, pillar, ref, qty, sec, ok)
   where s.ok;

  -- Factures (préfixe YUNO- de la démo, jamais la suite légale du vendeur).
  insert into public.invoices (venue_id, invoice_number, type, amount, total_ht, tva, service_fee, management_fee, insurance_fee,
                               customer_email, customer_name, event_id, event_name, event_date, event_poster, ticket_id,
                               table_reservation_id, items, created_at)
  select '${VENUE}', 'YUNO-' || to_char(s.at at time zone 'Europe/Paris', 'YYMMDD') || '-' || upper(left(md5(s.sid::text), 6)),
         s.type, s.amount, round(s.amount / 1.2, 2), s.amount - round(s.amount / 1.2, 2), s.sf, s.mf, 0,
         s.email, s.name, s.event_id, cn.title, cn.start_at, cn.poster, s.tid, s.rid, s.items, s.at
    from (
      select t.id as sid, t.id as tid, null::uuid as rid, 'ticket'::text as type, t.total_price as amount, t.service_fee as sf, 0::numeric as mf,
             t.user_email as email, t.full_name as name, t.event_id, t.paid_at as at,
             jsonb_build_array(jsonb_build_object('description', 'Billet', 'quantity', t.quantity, 'unitPrice', t.unit_price,
                                                  'total', t.quantity * t.unit_price)) as items
        from public.tickets t join cn on cn.id = t.event_id where t.status = 'paid'
      union all
      select r.id, null, r.id, 'table', r.deposit + r.management_fee, 0, r.management_fee, r.user_email, r.full_name, r.event_id, r.paid_at,
             jsonb_build_array(jsonb_build_object('description', 'Table VIP', 'quantity', 1, 'unitPrice', r.deposit, 'total', r.deposit))
        from public.table_reservations r join cn on cn.id = r.event_id
       where r.status = 'paid' and r.payment_mode = 'online' and r.deposit > 0
    ) s join cn on cn.id = s.event_id;

  -- ~55 % des acheteurs abonnés à l'e-mail du club (case cochée au paiement).
  insert into public.newsletter_subscriptions (venue_id, email, opted_in, source, created_at, updated_at, consent_source, consent_recorded_at)
  select '${VENUE}', p.e, true, 'seed.campana', p.first_at, p.first_at, 'checkout', p.first_at
    from (select lower(t.user_email) as e, min(t.paid_at) as first_at
            from public.tickets t join cn on cn.id = t.event_id group by 1) p
   where pg_temp.r(p.e || ':nl') < 0.55
  on conflict do nothing;

  -- Cache du jour de l'accueil (« À faire aujourd'hui ») : recalculé sur les nouveaux chiffres.
  delete from public.venue_ai_actions where venue_id = '${VENUE}';
  -- Base de contacts du club (page Clients) : reconstruite sur les nouvelles ventes.
  perform public._contact_base_cache_build('v:${VENUE}', '${VENUE}', null, false);
end
$b$;

select cn.title, to_char(cn.start_at at time zone 'Europe/Paris', 'Dy DD/MM HH24:MI') as quand,
       (select coalesce(sum(t.quantity), 0) from public.tickets t where t.event_id = cn.id and t.status = 'paid') as billets,
       (select count(*) from public.table_reservations r where r.event_id = cn.id and r.status = 'paid') as tables,
       (select count(*) from public.guest_list_entries g join public.guest_lists l on l.id = g.guest_list_id where l.event_id = cn.id) as guest_list,
       (select count(*) from public.visitor_sessions v where v.event_id = cn.id) as visites
  from (select id, title, start_at from public.events where venue_id = '${VENUE}' and start_at > now() - interval '1 day') cn
 order by cn.start_at;`;
}

async function setSections(eventId, ownerToken) {
  const zones = Object.fromEntries((await sql(`select id, name from public.table_zones where venue_id = '${VENUE}' and event_id is null`)).map((z) => [z.name, z.id]));
  for (const [email, names] of Object.entries(SECTIONS)) {
    const uid = (await sql(`select id from public.profiles where email = ${lit(email)}`))[0]?.id;
    await rpcAs(ownerToken, 'vip_set_host_sections', { p_event_id: eventId, p_user_id: uid, p_zone_ids: names.map((n) => zones[n]) });
  }
  log(`secteurs : ${Object.entries(SECTIONS).map(([e, n]) => `${e.split('@')[0]} = ${n.join(' + ')}`).join(' · ')}`);
}

// ------------------------------------------------------------------ 4. --live : le service en cours
async function rpcAs(token, fn, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
  if (!res.ok) throw new Error(`${fn} → ${res.status} ${text.slice(0, 300)}`);
  return parsed;
}

async function goLive() {
  const ev = (await sql(`select id, start_at, end_at from public.events where id = md5('campana:nmf:0')::uuid`))[0];
  if (!ev) throw new Error('soirée « No more Fridays » introuvable : lancer la reconstruction d\'abord');
  const now = Date.now();
  // La soirée doit avoir commencé : avant 23 h 30, on avance son début (la prochaine reconstruction le remet).
  if (new Date(ev.start_at).getTime() > now - 100 * 60e3) {
    // Heure ronde (demi-heure) : « commence à 13:30 » se lit mieux à l'écran que « 13:41 ».
    const start = new Date(Math.floor((now - 100 * 60e3) / 1800e3) * 1800e3).toISOString();
    const end = new Date(Math.max(now + 4 * 3600e3, new Date(ev.end_at).getTime())).toISOString();
    await sql(`update public.events set start_at = ${lit(start)}, end_at = ${lit(end)} where id = ${lit(ev.id)} and venue_id = '${VENUE}'`);
    ev.start_at = start;
    log(`début de « No more Fridays » avancé à ${start.slice(11, 16)} UTC pour le service`);
  }
  const startMs = new Date(ev.start_at).getTime();
  const span = Math.max(60e3, now - startMs - 5 * 60e3);

  // Porte : ~60 % des billets et des inscrits sont entrés depuis l'ouverture.
  await sql(`
    update public.tickets t set entry_scanned = true,
           entry_scanned_at = ${lit(ev.start_at)}::timestamptz + ${span / 1000} * interval '1 second' * power(pg_temp_r, 1.3)
      from (select id, (abs(hashtextextended(id::text, 5)) % 1000) / 1000.0 as pg_temp_r from public.tickets where event_id = ${lit(ev.id)}) h
     where t.id = h.id and h.pg_temp_r < 0.62 and not t.entry_scanned;
    update public.guest_list_entries g set entry_scanned = true, status = 'entered',
           entry_scanned_at = ${lit(ev.start_at)}::timestamptz + ${span / 1000} * interval '1 second' * power(h.x, 1.5)
      from (select e.id, (abs(hashtextextended(e.id::text, 6)) % 1000) / 1000.0 as x
              from public.guest_list_entries e join public.guest_lists l on l.id = e.guest_list_id where l.event_id = ${lit(ev.id)}) h
     where g.id = h.id and h.x < 0.58 and not coalesce(g.entry_scanned, false);`, { label: 'porte' });

  const owner = (await mintSession('owner@womber.fr')).access_token;
  await setSections(ev.id, owner);
  let host = owner; let hostLabel = 'Console'; let mgr = owner;
  try {
    host = (await mintSession('viphost@womber.fr')).access_token; hostLabel = 'serveuse VIP';
    mgr = (await mintSession('manager@womber.fr')).access_token;
  } catch (e) { log(`sessions staff indisponibles (${e.message.slice(0, 80)}), gestes faits depuis la Console`); }
  const as = async (fn, body, who = host) => {
    try { return await rpcAs(who, fn, body); } catch (e) { if (who === owner) throw e; return rpcAs(owner, fn, body); }
  };

  const res = await sql(`select r.full_name, r.id from public.table_reservations r where r.event_id = ${lit(ev.id)}`);
  const R = Object.fromEntries(res.map((r) => [r.full_name.split(' ')[0], r.id]));
  const menu = Object.fromEntries((await sql(`select name, id from public.vip_menu_items where venue_id = '${VENUE}' and event_id is null`)).map((m) => [m.name, m.id]));
  const rid = () => crypto.randomUUID();
  const item = (name, quantity = 1) => { if (!menu[name]) throw new Error(`bouteille absente de la carte : ${name}`); return { menu_item_id: menu[name], quantity }; };

  // Arrivées et installations (le serveur VIP).
  const by = (who) => (['Inès', 'Hugo'].includes(who) ? mgr : host);   // Patio : secteur de Maxime
  for (const who of ['Julia', 'Thomas', 'Hugo', 'Inès']) await as('vip_mark_arrived', { p_reservation_id: R[who], p_request_id: rid() }, by(who));
  const codes = {};
  for (const who of ['Thomas', 'Hugo', 'Inès']) {
    const r = await as('vip_install_table', { p_reservation_id: R[who], p_request_id: rid(), p_table_id: null, p_adjustment: null, p_adjustment_amount: null }, by(who));
    codes[who] = r.code;
  }
  log(`arrivées : Julia, Thomas, Hugo, Inès · installées : Thomas, Hugo, Inès · Julia attend à la porte`);
  // Ces tables sont passées à la porte, arrivées au fil de la soirée.
  const ago = { Thomas: 80, Hugo: 60, 'Inès': 45, Julia: 12 };
  await sql(Object.entries(ago).map(([who, min]) => `
    update public.table_reservations set checked_in_at = now() - interval '${min} minutes', entry_scanned = true,
           entry_scanned_at = now() - interval '${min} minutes'
     where id = ${lit(R[who])} and event_id = ${lit(ev.id)};`).join('\n'), { label: 'arrivées' });

  // Bouteilles : livrées, à livrer, et une commande du client à relire (par le QR de sa table).
  const o2 = await as('vip_take_order', { p_reservation_id: R.Thomas, p_items: [item('Moët & Chandon Brut Impérial Magnum'), item('Coca-Cola', 4)], p_request_id: rid(), p_note: null });
  await as('vip_deliver_order', { p_order_id: o2.order_id, p_request_id: rid() });
  await as('vip_take_order', { p_reservation_id: R.Thomas, p_items: [item('Vodka Belvedere Magnum')], p_request_id: rid(), p_note: 'Avec cierges' });
  const o4 = await as('vip_take_order', { p_reservation_id: R.Hugo, p_items: [item('Vodka Belvedere')], p_request_id: rid(), p_note: null }, mgr);
  await as('vip_deliver_order', { p_order_id: o4.order_id, p_request_id: rid() }, mgr);
  const o5 = await as('vip_take_order', { p_reservation_id: R['Inès'], p_items: [item('Veuve Clicquot Brut Vintage')], p_request_id: rid(), p_note: null }, mgr);
  await as('vip_deliver_order', { p_order_id: o5.order_id, p_request_id: rid() }, mgr);
  log('bouteilles : 3 livrées, 1 à livrer (Thomas)');

  // Vestiaire : six dépôts en cours (numéros de cintre), par Océane.
  try {
    const clk = (await mintSession('cloakroom@womber.fr')).access_token;
    const deps = [['Lina Moreau', '101', 1], ['Adam Roussel', '102', 2], ['Chloé Mercier', '103', 1], ['Nathan Girard', '104', 1], ['Manon Faure', '105', 2], ['Théo Lambert', '106', 1]];
    for (const [name, num, items] of deps) {
      const r = await rpcAs(clk, 'cloakroom_deposit', { p_id: crypto.randomUUID(), p_event_id: ev.id, p_attendee_qr: null, p_ticket_id: null, p_customer_name: name, p_number: num, p_items: items });
      if (!r.ok) throw new Error(r.reason);
    }
    log('vestiaire : 6 dépôts en cours (Océane)');
  } catch (e) { log(`vestiaire : ${e.message.slice(0, 120)}`); }

  // Le client de la table de Julia commande et Hugo demande l'addition, par le QR de leur table.
  try {
    const qr = await rpcAs(owner, 'vip_table_qr_ensure', { p_venue_id: VENUE, p_event_id: null });
    const list = Array.isArray(qr) ? qr : (qr.tables ?? qr.codes ?? []);
    const tableOf = Object.fromEntries((await sql(`select id, assigned_table_id from public.table_reservations where event_id = ${lit(ev.id)}`)).map((r) => [r.id, r.assigned_table_id]));
    const client = async (who) => {
      const tok = list.find((x) => x.table_id === tableOf[R[who]])?.token;
      const v = await rpcAs(ANON_KEY, 'vip_qr_verify_code', { p_token: tok, p_code: codes[who], p_device: `campana-demo-appareil-${who}-0001`, p_first_name: who });
      if (!v.ok) throw new Error(`code refusé (${who} : ${v.reason})`);
      return v.token;
    };
    await rpcAs(ANON_KEY, 'vip_qr_order', { p_client_token: await client('Thomas'), p_items: [item('Moët & Chandon Brut Rosé')], p_first_name: 'Thomas', p_note: null });
    await rpcAs(ANON_KEY, 'vip_qr_request', { p_client_token: await client('Hugo'), p_kind: 'bill' });
    log('commande du client à relire (Thomas) · addition demandée (Hugo)');
  } catch (e) { log(`QR client : ${e.message.slice(0, 160)}`); }
}

// ------------------------------------------------------------------ main
async function main() {
  const t0 = Date.now();
  log(`jour de référence : ${DAY} (ce soir = ${DAY})${DRY ? ' · RÉPÉTITION annulée' : ''}`);
  const active = await sql(`select count(*)::int n from pg_stat_activity where state = 'active' and datname = 'postgres' and pid <> pg_backend_pid() and query not like 'START_REPLICATION%' and now() - query_start > interval '20 seconds'`);
  if (active[0].n > 0) log(`attention : ${active[0].n} requête(s) longue(s) en cours sur la base`);

  if (ASSETS || !(await assetsPresent())) { if (DRY) log('[dry] visuels à téléverser'); else await uploadAssets(); }

  const purged = await purgeClubEvents();
  log(`${purged} soirée(s) du club effacée(s)${DRY ? ' (simulé)' : ''}`);

  const body = `${CATALOG_SQL}\n${STAFF_SQL}\n${buildSql()}`;
  const out = await sql(DRY ? `begin;\n${body}\nrollback;` : body, { label: 'reconstruction' });
  console.table(Array.isArray(out) ? out : []);
  if (!DRY) { await setSections(`${(await sql(`select md5('campana:nmf:0')::uuid id`))[0].id}`, (await mintSession('owner@womber.fr')).access_token); }
  if (!DRY && LIVE) await goLive();
  log(`terminé en ${Math.round((Date.now() - t0) / 1000)} s`);
}

main().catch((e) => { console.error('\x1b[31mKO\x1b[0m', e.message); process.exit(1); });
