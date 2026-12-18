#!/usr/bin/env node
// Preuve que 20270119100000_sales_rls_set_based.sql ne change AUCUN droit de
// lecture, et mesure du gain. Tout se joue sur la prod SANS rien y laisser :
// les lectures « avant » sont de simples SELECT, les lectures « après » se font
// dans une transaction qui finit par RAISE EXCEPTION 'SMOKE_OK' (tout annulé).
//
//   node prove.mjs ids      liste des identités testées (out/ids.json)
//   node prove.mjs before   pour chaque identité : nombre + empreinte des lignes lisibles, temps
//   node prove.mjs fn       fonctions my_* contre leurs originales, TOUS les comptes × toutes les soirées
//   node prove.mjs after    migration appliquée puis annulée : mêmes lectures
//   node prove.mjs compare  avant / après, identité par identité
//   node prove.mjs page     la requête exacte de la page Commandes, avant et après
//
// Une étape à la fois, jamais pendant la migration d'une autre session
// (CLAUDE.md, « Backend Supabase »). `after` et `page` tiennent quelques
// secondes un verrou exclusif sur tickets / table_reservations /
// guest_list_entries : les lancer base calme.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT || join(HERE, 'out');
mkdirSync(OUT, { recursive: true });
const REF = 'fulawxvdlwtdlpkycixe';
const MIGRATION = join(HERE, '..', '..', '..', 'supabase', 'migrations', '20270119100000_sales_rls_set_based.sql');

function envFile() {
  let d = HERE;
  for (let i = 0; i < 10; i++) { const f = join(d, '.env.local'); if (existsSync(f)) return f; d = dirname(d); }
  throw new Error('.env.local introuvable');
}
const token = process.env.SUPABASE_ACCESS_TOKEN
  || (readFileSync(envFile(), 'utf8').match(/^SUPABASE_ACCESS_TOKEN=(.+)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, '');

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { ok: res.ok, body };
}
/** Joue un bloc qui finit par RAISE EXCEPTION 'SMOKE_OK <json>' et rend le json. */
async function smoke(query) {
  const { body } = await sql(query);
  const msg = typeof body === 'string' ? body : (body.message ?? JSON.stringify(body));
  const i = msg.indexOf('SMOKE_OK ');
  if (i < 0) throw new Error(`pas de SMOKE_OK — rien n'est appliqué :\n${msg.slice(0, 2500)}`);
  const rest = msg.slice(i + 9);
  const end = rest.indexOf('\nCONTEXT:');
  return JSON.parse(end < 0 ? rest : rest.slice(0, end));
}
const migration = () => {
  const s = readFileSync(MIGRATION, 'utf8');
  if (/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im.test(s)) throw new Error('BEGIN/COMMIT dans la migration : la répétition ne serait pas annulée');
  return s;
};
const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
const read = (f) => JSON.parse(readFileSync(join(OUT, f), 'utf8'));
const write = (f, v) => writeFileSync(join(OUT, f), JSON.stringify(v, null, 1));

// Lectures faites en tant que chaque identité : TOUTE la table sous RLS.
const snapshot = (ids) => `
DO $smoke$
DECLARE ids jsonb := ${lit(JSON.stringify(ids))}::jsonb; r jsonb; res jsonb := '[]'::jsonb;
  n int; h text; t0 timestamptz; row jsonb; tbl text;
BEGIN
  FOR r IN SELECT * FROM jsonb_array_elements(ids) LOOP
    PERFORM set_config('request.jwt.claims',
      CASE WHEN r->>'sub' IS NULL THEN '{"role":"anon"}'
           ELSE jsonb_build_object('sub', r->>'sub', 'role', 'authenticated', 'email', r->>'email')::text END, true);
    EXECUTE format('SET LOCAL ROLE %I', CASE WHEN r->>'sub' IS NULL THEN 'anon' ELSE 'authenticated' END);
    row := jsonb_build_object('k', r->>'k');
    FOREACH tbl IN ARRAY ARRAY['tickets', 'table_reservations', 'guest_list_entries'] LOOP
      t0 := clock_timestamp();
      EXECUTE format('SELECT count(*), md5(coalesce(string_agg(id::text, '','' ORDER BY id), '''')) FROM public.%I', tbl) INTO n, h;
      row := row || jsonb_build_object(tbl, jsonb_build_object('n', n, 'h', h, 'ms', round(extract(epoch FROM clock_timestamp() - t0) * 1000)));
    END LOOP;
    EXECUTE 'RESET ROLE';
    res := res || row;
  END LOOP;
  RAISE EXCEPTION 'SMOKE_OK %', res;
END $smoke$;`;

const cmd = process.argv[2];

if (cmd === 'ids') {
  // Tout compte qui PEUT avoir un droit pro (rôle, équipe, staff, co-hôte,
  // porte, promoteur, manager, propriétaire, organisateur), tous les comptes
  // démo, le super admin, les trois plus gros acheteurs, et un anonyme.
  const { body } = await sql(`
    WITH pro AS (
      SELECT user_id AS id FROM public.user_roles WHERE role::text <> 'client'
      UNION SELECT member_user_id FROM public.org_members WHERE member_user_id IS NOT NULL
      UNION SELECT organizer_user_id FROM public.org_members
      UNION SELECT user_id FROM public.org_staff WHERE user_id IS NOT NULL
      UNION SELECT organizer_user_id FROM public.org_staff
      UNION SELECT organizer_user_id FROM public.event_cohosts WHERE organizer_user_id IS NOT NULL
      UNION SELECT user_id FROM public.event_door_staff WHERE user_id IS NOT NULL
      UNION SELECT user_id FROM public.promoters
      UNION SELECT user_id FROM public.manager_permissions
      UNION SELECT owner_id FROM public.venues WHERE owner_id IS NOT NULL
      UNION SELECT organizer_user_id FROM public.events WHERE organizer_user_id IS NOT NULL
      UNION SELECT partner_organizer_id FROM public.events WHERE partner_organizer_id IS NOT NULL
      UNION SELECT user_id FROM public.djs WHERE user_id IS NOT NULL
      UNION SELECT owner_user_id FROM public.agencies
      UNION SELECT id FROM auth.users WHERE email LIKE '%@womber.fr'
      UNION (SELECT user_id FROM public.tickets WHERE user_id IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 3)
    )
    SELECT u.id AS sub, u.email,
           coalesce((SELECT string_agg(role::text, ',' ORDER BY role::text) FROM public.user_roles r WHERE r.user_id = u.id), '') AS roles
      FROM auth.users u WHERE u.id IN (SELECT id FROM pro) ORDER BY u.email`);
  if (!Array.isArray(body)) throw new Error(JSON.stringify(body).slice(0, 500));
  const ids = [{ k: 'anonyme', sub: null, email: null, roles: '' },
    ...body.map((u) => ({ k: `${u.email} [${u.roles}]`, sub: u.sub, email: u.email, roles: u.roles }))];
  write('ids.json', ids);
  console.log(`${ids.length} identités → ${join(OUT, 'ids.json')}`);
} else if (cmd === 'before' || cmd === 'after') {
  // ONLY=<bout d'e-mail> : une seule identité (essai) ; BATCH=<n> : taille des lots.
  const only = process.env.ONLY;
  const ids = read('ids.json').filter((i) => !only || i.k.includes(only));
  const size = Number(process.env.BATCH) || (cmd === 'before' ? 5 : 6);
  const all = [];
  for (let i = 0; i < ids.length; i += size) {
    const part = ids.slice(i, i + size);
    const t0 = Date.now();
    const rows = await smoke(`${cmd === 'after' ? migration() : ''}\n${snapshot(part)}`);
    all.push(...rows);
    if (!only) write(`${cmd}.json`, all);
    else console.log(JSON.stringify(rows));
    console.log(`${cmd} ${all.length}/${ids.length} (${Date.now() - t0} ms)`);
  }
} else if (cmd === 'compare') {
  const b = read('before.json'), a = new Map(read('after.json').map((r) => [r.k, r]));
  let bad = 0;
  const T = ['tickets', 'table_reservations', 'guest_list_entries'];
  const sum = { tickets: [0, 0], table_reservations: [0, 0], guest_list_entries: [0, 0] };
  console.log('identité | billets | tables | guest list | temps avant → après (ms, les trois tables entières)');
  for (const r of b) {
    const x = a.get(r.k);
    const cells = T.map((t) => {
      const same = x && x[t].n === r[t].n && x[t].h === r[t].h;
      if (!same) bad++;
      sum[t][0] += r[t].ms; sum[t][1] += x ? x[t].ms : 0;
      return same ? String(r[t].n) : `ÉCART ${r[t].n}→${x ? x[t].n : '?'}`;
    });
    const tb = T.reduce((s, t) => s + r[t].ms, 0), ta = x ? T.reduce((s, t) => s + x[t].ms, 0) : 0;
    console.log(`${r.k} | ${cells.join(' | ')} | ${tb} → ${ta}`);
  }
  console.log(`\ntotaux ms avant → après : ${T.map((t) => `${t} ${sum[t][0]} → ${sum[t][1]}`).join(' ; ')}`);
  console.log(bad ? `\n${bad} ÉCART(S) : la migration est fausse.` : `\n0 écart sur ${b.length} identités × 3 tables : mêmes lignes, mêmes identifiants.`);
  process.exit(bad ? 1 : 0);
} else if (cmd === 'fn') {
  // Seulement la partie 1 de la migration (les fonctions) : aucun verrou de table.
  const part1 = migration().split('-- ═══ 2. tickets')[0];
  // `fn synth` : avant de comparer, fabrique dans la transaction (annulée) les
  // cas que les données réelles n'ont pas — éditeur et scanneur d'équipe,
  // organisateur partenaire, club partenaire et son staff, co-hôte club
  // éditeur, staff de porte dans sa fenêtre, manager de club.
  const synth = process.argv[3] === 'synth' ? `
SET LOCAL session_replication_role = replica;
UPDATE public.org_members SET role = CASE WHEN rn % 3 = 0 THEN 'editor' WHEN rn % 3 = 1 THEN 'scanner' ELSE role END
  FROM (SELECT id, row_number() OVER (ORDER BY id) rn FROM public.org_members WHERE invitation_status = 'accepted') x WHERE x.id = org_members.id;
UPDATE public.events e SET partner_organizer_id = (SELECT id FROM auth.users WHERE email = 'bde@womber.fr')
  WHERE e.id IN (SELECT id FROM public.events WHERE organizer_user_id IS NOT NULL ORDER BY id LIMIT 12);
UPDATE public.events e SET organizer_user_id = NULL, partner_organizer_id = (SELECT organizer_user_id FROM public.org_members WHERE invitation_status = 'accepted' ORDER BY id LIMIT 1)
  WHERE e.id IN (SELECT id FROM public.events WHERE organizer_user_id IS NOT NULL AND venue_id IS NOT NULL ORDER BY id DESC LIMIT 6);
UPDATE public.events e SET partner_venue_id = 'womber'
  WHERE e.id IN (SELECT id FROM public.events WHERE venue_id IS DISTINCT FROM 'womber' ORDER BY id LIMIT 15);
UPDATE public.events e SET partner_venue_id = 'zzg'
  WHERE e.id IN (SELECT id FROM public.events WHERE venue_id = 'womber' ORDER BY id LIMIT 8);
UPDATE public.event_cohosts SET access = 'editor' WHERE status = 'accepted';
UPDATE public.manager_permissions SET can_manage_events = true, can_manage_tickets = true;
UPDATE public.events e SET cancelled_at = NULL, start_at = now() - interval '1 hour', end_at = now() + interval '2 hours'
  WHERE e.id IN (SELECT event_id FROM public.event_door_staff);
UPDATE public.event_guest_passes SET door_mode = 'both' WHERE id IN (SELECT guest_pass_id FROM public.event_door_staff ORDER BY id LIMIT 1);
SET LOCAL session_replication_role = origin;` : '';
  const out = await smoke(`${part1}${synth}
DO $smoke$
DECLARE u record; n int; res jsonb := '{}'::jsonb; bad jsonb := '[]'::jsonb; users int := 0;
  hits jsonb := '{"door":0,"porg":0,"pvo":0,"pvs":0,"promo":0,"gl_door":0,"gl_manage":0}'::jsonb; h int;
BEGIN
  FOR u IN SELECT id, (EXISTS (SELECT 1 FROM public.promoters p WHERE p.user_id = au.id)) AS is_promo FROM auth.users au
           UNION ALL SELECT NULL, true LOOP
    users := users + 1;
    PERFORM set_config('request.jwt.claims',
      CASE WHEN u.id IS NULL THEN '{"role":"anon"}' ELSE json_build_object('sub', u.id, 'role', 'authenticated')::text END, true);
    SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b), count(*) FILTER (WHERE a) INTO n, h FROM (
      SELECT public.is_event_door_staff(u.id, e.id) AS a, coalesce(e.id IN (SELECT public.my_door_staff_event_ids()), false) AS b FROM public.events e) x;
    IF n > 0 THEN bad := bad || jsonb_build_object('fn', 'door', 'user', u.id, 'n', n); END IF;
    hits := jsonb_set(hits, '{door}', to_jsonb((hits->>'door')::int + h));
    SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b), count(*) FILTER (WHERE a) INTO n, h FROM (
      SELECT public.is_event_partner_organizer(u.id, e.id) AS a, coalesce(e.id IN (SELECT public.my_partner_organizer_event_ids()), false) AS b FROM public.events e) x;
    IF n > 0 THEN bad := bad || jsonb_build_object('fn', 'porg', 'user', u.id, 'n', n); END IF;
    hits := jsonb_set(hits, '{porg}', to_jsonb((hits->>'porg')::int + h));
    SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b), count(*) FILTER (WHERE a) INTO n, h FROM (
      SELECT public.is_event_partner_venue_owner(u.id, e.id) AS a, coalesce(e.id IN (SELECT public.my_partner_venue_owner_event_ids()), false) AS b FROM public.events e) x;
    IF n > 0 THEN bad := bad || jsonb_build_object('fn', 'pvo', 'user', u.id, 'n', n); END IF;
    hits := jsonb_set(hits, '{pvo}', to_jsonb((hits->>'pvo')::int + h));
    SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b), count(*) FILTER (WHERE a) INTO n, h FROM (
      SELECT public.is_event_partner_venue_staff(u.id, e.id) AS a, coalesce(e.id IN (SELECT public.my_partner_venue_staff_event_ids()), false) AS b FROM public.events e) x;
    IF n > 0 THEN bad := bad || jsonb_build_object('fn', 'pvs', 'user', u.id, 'n', n); END IF;
    hits := jsonb_set(hits, '{pvs}', to_jsonb((hits->>'pvs')::int + h));
    SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b), count(*) FILTER (WHERE a) INTO n, h FROM (
      SELECT public.is_guest_list_door_staff(u.id, gl.id) AS a, coalesce(gl.id IN (SELECT public.my_door_staff_guest_list_ids()), false) AS b FROM public.guest_lists gl) x;
    IF n > 0 THEN bad := bad || jsonb_build_object('fn', 'gl_door', 'user', u.id, 'n', n); END IF;
    hits := jsonb_set(hits, '{gl_door}', to_jsonb((hits->>'gl_door')::int + h));
    SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b), count(*) FILTER (WHERE a) INTO n, h FROM (
      SELECT public.can_manage_guest_list_part(u.id, gl.id) AS a, coalesce(gl.id IN (SELECT public.my_manageable_guest_list_ids()), false) AS b FROM public.guest_lists gl) x;
    IF n > 0 THEN bad := bad || jsonb_build_object('fn', 'gl_manage', 'user', u.id, 'n', n); END IF;
    hits := jsonb_set(hits, '{gl_manage}', to_jsonb((hits->>'gl_manage')::int + h));
    IF u.is_promo THEN
      -- Promoteurs (et l'anonyme) : billet par billet.
      SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b), count(*) FILTER (WHERE a) INTO n, h FROM (
        SELECT public.promoter_owns_ticket(u.id, t.id) AS a, coalesce(t.id IN (SELECT public.my_promoter_ticket_ids()), false) AS b FROM public.tickets t) x;
      hits := jsonb_set(hits, '{promo}', to_jsonb((hits->>'promo')::int + h));
    ELSE
      -- Sans ligne promoters, promoter_owns_ticket est faux partout : l'ensemble doit être vide.
      SELECT count(*) INTO n FROM public.my_promoter_ticket_ids();
    END IF;
    IF n > 0 THEN bad := bad || jsonb_build_object('fn', 'promo', 'user', u.id, 'n', n); END IF;
  END LOOP;
  RAISE EXCEPTION 'SMOKE_OK %', jsonb_build_object('comptes', users, 'soirees', (SELECT count(*) FROM public.events),
    'parts', (SELECT count(*) FROM public.guest_lists), 'vrais', hits, 'ecarts', bad);
END $smoke$;`);
  write(process.argv[3] === 'synth' ? 'fn-synth.json' : 'fn.json', out);
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.ecarts.length ? 1 : 0);
} else if (cmd === 'page') {
  // La requête EXACTE que PostgREST joue pour la page Commandes (lue dans
  // pg_stat_statements), en tant que le propriétaire du club démo.
  const owner = read('ids.json').find((i) => i.email === 'owner@womber.fr');
  const q = (off) => `WITH pgrst_source AS ( SELECT "public"."tickets".*, row_to_json("tickets_events_1".*)::jsonb AS "events", row_to_json("tickets_ticket_rounds_1".*)::jsonb AS "ticket_rounds" FROM "public"."tickets" INNER JOIN LATERAL ( SELECT "events_1"."title", "events_1"."start_at", "events_1"."venue_id", "events_1"."timezone", row_to_json("events_venues_2".*)::jsonb AS "venues", row_to_json("events_partner_venue_2".*)::jsonb AS "partner_venue" FROM "public"."events" AS "events_1" LEFT JOIN LATERAL ( SELECT "venues_2"."name" FROM "public"."venues" AS "venues_2" WHERE "venues_2"."id" = "events_1"."venue_id" LIMIT NULL OFFSET 0 ) AS "events_venues_2" ON true LEFT JOIN LATERAL ( SELECT "venues_2"."name" FROM "public"."venues" AS "venues_2" WHERE "venues_2"."id" = "events_1"."partner_venue_id" LIMIT NULL OFFSET 0 ) AS "events_partner_venue_2" ON true WHERE ( "events_1"."venue_id" = 'womber' OR "events_1"."partner_venue_id" = 'womber') AND "events_1"."id" = "public"."tickets"."event_id" LIMIT NULL OFFSET 0 ) AS "tickets_events_1" ON true INNER JOIN LATERAL ( SELECT "ticket_rounds_1"."name", "ticket_rounds_1"."group_label" FROM "public"."ticket_rounds" AS "ticket_rounds_1" WHERE "ticket_rounds_1"."id" = "public"."tickets"."ticket_round_id" LIMIT NULL OFFSET 0 ) AS "tickets_ticket_rounds_1" ON true WHERE "public"."tickets"."status" = ANY ('{paid,cancelled,refunded}') ORDER BY "public"."tickets"."created_at" DESC , "public"."tickets"."id" DESC LIMIT 1000 OFFSET ${off} ) SELECT pg_catalog.count(_postgrest_t), md5(coalesce(json_agg(_postgrest_t), '[]')::text) FROM ( SELECT * FROM pgrst_source ) _postgrest_t`;
  const gl = `SELECT count(*), md5(coalesce(json_agg(x), '[]')::text) FROM (SELECT id, guest_list_id, full_name, email, status, created_at FROM public.guest_list_entries ORDER BY created_at DESC, id DESC LIMIT 1000) x`;
  const block = `
DO $smoke$
DECLARE res jsonb := '[]'::jsonb; n int; h text; t0 timestamptz; q record;
BEGIN
  PERFORM set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: owner.sub, role: 'authenticated', email: owner.email }))}, true);
  SET LOCAL ROLE authenticated;
  FOR q IN SELECT * FROM (VALUES
    ('billets, page 1 (1 000 lignes)', ${lit(q(0))}),
    ('billets, page 1 (2e passage)', ${lit(q(0))}),
    ('billets, page 3', ${lit(q(2000))}),
    ('billets, page 5 (dernière)', ${lit(q(4000))}),
    ('guest list, 1 000 inscrits', ${lit(gl)})) v(label, query) LOOP
    t0 := clock_timestamp();
    EXECUTE q.query INTO n, h;
    res := res || jsonb_build_object('q', q.label, 'n', n, 'h', h, 'ms', round(extract(epoch FROM clock_timestamp() - t0) * 1000));
  END LOOP;
  RESET ROLE;
  RAISE EXCEPTION 'SMOKE_OK %', res;
END $smoke$;`;
  const before = await smoke(block);
  const after = await smoke(`${migration()}\n${block}`);
  write('page.json', { before, after });
  console.log('requête | lignes | avant (ms) | après (ms) | même contenu');
  before.forEach((b, i) => console.log(`${b.q} | ${b.n} | ${b.ms} | ${after[i].ms} | ${b.h === after[i].h && b.n === after[i].n ? 'oui' : 'NON'}`));
} else {
  console.error('usage: prove.mjs ids | before | fn | after | compare | page');
  process.exit(2);
}
