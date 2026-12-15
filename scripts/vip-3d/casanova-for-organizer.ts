// Lot E2 de la réservation de table en 3D : la salle Casanova en 3D chez UN organisateur.
// Journal : docs/audit/2026-12-11-reservation-3d/journal/orgas.md. Rejouable.
//
//   npx vite-node scripts/vip-3d/casanova-for-organizer.ts plan --org <uuid> --grid <grille.json> [--event <uuid>[,<uuid>…]]
//        [--write] [--confirm "<mots de Paul>"]
//
// Par DÉFAUT : À BLANC. Le script lit, fabrique le paquet dans un dossier temporaire, le passe au pré-contrôle de
// l'écran admin, et dit ce qu'il écrirait. Rien n'est écrit.
// --write : écrit. Sur un organisateur HORS démo, refusé sans --confirm "<mots de Paul>" (recopiés au journal d'audit).
// Une grille dont une catégorie n'a pas de nom (null = « à valider ») n'est jamais écrite.
//
// Ce que --write fait, dans l'ordre, par les MÊMES RPC que la Console et l'écran admin :
//   1. plan enregistré « Casanova » de l'organisateur (vip_save_saved_plan) = la géométrie du plan du club démo `womber`
//      (mêmes ids de tables, donc même empreinte) ;
//   2. paquet v1 : `casanova-to-v1.mjs` avec l'empreinte de CE plan et ses ids de tables, réglages Casanova de Paul
//      (un cadre par catégorie du Backstage dans la vue rapprochée, « Voir le DJ » seul dans la vue assise), fichiers
//      sous vip-3d/o-<organisateur>/<paquet>/, contrôle (admin_vip_3d_register_package, cible = le plan enregistré)
//      puis activation (admin_vip_3d_activate), sous les claims du super admin, comme le lot E ;
//   3. pour chaque soirée : catégories et formules de la grille (vip_save_category, portée soirée), plan de la soirée =
//      même géométrie, tables rangées dans les catégories de CETTE soirée (vip_save_floor_plan), mode « le client
//      choisit sa table » (set_event_tables_mode 'elite'). Ouvrir la vente des tables d'une soirée RÉELLE reste un
//      geste de l'organisateur dans sa Console : le script ne le fait que sur la démo.
// Les RPC du pro tournent en SQL sous les claims de l'organisateur (aucune session ouverte sur son compte).
//
// Démo seulement (organisateur @womber.fr) :
//   demo-events --org <uuid> [--write]                 deux soirées privées sans club, dans 5 et 6 semaines
//   cut --org <uuid> --event <uuid> [--write]          déplace la table 1 de la soirée (+20 en x) : coupure de CETTE soirée
//   restore --org <uuid> --event <uuid> [--write]      remet le plan de la soirée à l'identique (sans réactiver)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENV, ROOT, SUPABASE_URL } from '../demo/lib.mjs';
import { PACKAGE_CACHE_SECONDS, canUpload, preCheck } from '@/admin/pros/plans3d/model';
import { planGeometryFingerprint } from '@/vip/plan3d/fingerprint';
import { packageStoragePrefix } from '@/vip/plan3d/urls';

// ── Arguments ───────────────────────────────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'plan';
const arg = (k: string) => { const i = argv.indexOf(k); return i === -1 ? null : argv[i + 1] ?? null; };
const has = (k: string) => argv.includes(k);
const ORG = (arg('--org') ?? '').toLowerCase();
const WRITE = has('--write');
const CONFIRM = arg('--confirm')?.trim() || null;
const EVENTS = (arg('--event') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
if (!UUID.test(ORG)) fail('--org <uuid> manquant');
for (const e of EVENTS) if (!UUID.test(e)) fail(`--event : ${e} n'est pas un uuid`);

/** Super admin (Paul) : uniquement pour les claims des RPC admin (contrôle et activation du paquet). */
const SUPER_ADMIN = 'fceae0a5-d888-48f2-8c99-7c32c9559476';
const TEMPLATE_VENUE = 'womber';
const SAVED_NAME = 'Casanova';
const MAQUETTE = path.join(ROOT, 'docs/audit/2026-12-11-reservation-3d/maquette/casanova');
const WORK = path.join(os.tmpdir(), `yuno-vip3d-casanova-${ORG}`);
const BACKSTAGE = [1, 2, 3, 4];

function fail(msg: string, code = 2): never { console.error(`REFUS : ${msg}`); process.exit(code); }
const say = (s: string) => console.log(s);

// ── SQL par l'API de gestion ────────────────────────────────────────────────────────────────────────────────────────
const REF = new URL(SUPABASE_URL).hostname.split('.')[0];
const ACCESS = (ENV.SUPABASE_ACCESS_TOKEN as string | undefined) ?? process.env.SUPABASE_ACCESS_TOKEN;
async function sql(query: string): Promise<Record<string, unknown>[]> {
  if (!ACCESS) throw new Error('SUPABASE_ACCESS_TOKEN manquant (.env.local)');
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ACCESS}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL ${res.status} : ${text.slice(0, 1500)}`);
  return JSON.parse(text);
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const jlit = (v: unknown) => `${lit(JSON.stringify(v))}::jsonb`;

/** Une RPC sous les claims de `uid`, après une garde jouée AVANT de prendre le rôle (lève si elle est fausse). */
async function asUser(uid: string, guard: string, call: string): Promise<unknown> {
  const rows = await sql(`
DO $g$ BEGIN IF NOT (${guard}) THEN RAISE EXCEPTION 'HORS_PERIMETRE'; END IF; END $g$;
SELECT set_config('request.jwt.claims', json_build_object('sub', ${lit(uid)}, 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', ${lit(uid)}, true);
SET LOCAL ROLE authenticated;
SELECT to_jsonb(${call}) AS r;`);
  return rows[0]?.r;
}

// ── Grille ──────────────────────────────────────────────────────────────────────────────────────────────────────────
type GridCat = { name: string | null; color: string; price: number; deposit?: number; deposit_pct?: number; capacity: number; tables: number[] };
type Grid = { label: string; demo_only?: boolean; to_confirm?: string; categories: GridCat[] };
function readGrid(): Grid {
  const file = arg('--grid');
  if (!file) fail('--grid <grille.json> manquant');
  const g = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) as Grid;
  const seen = g.categories.flatMap((c) => c.tables).sort((a, b) => a - b);
  if (seen.join(',') !== '1,2,3,4,5,6,7,8,9') fail(`la grille doit ranger les tables 1 à 9 une fois chacune (lu : ${seen.join(',')})`);
  for (const c of g.categories) {
    if (!/^#[0-9A-Fa-f]{6}$/.test(c.color)) fail(`couleur ${c.color}`);
    if (!(c.capacity >= 1 && c.capacity <= 100)) fail(`capacité ${c.capacity}`);
    const dep = depositOf(c);
    if (!(dep > 0 && dep <= c.price)) fail(`acompte de ${c.name ?? '?'} : ${dep}`);
  }
  return g;
}
const depositOf = (c: GridCat) => c.deposit ?? Math.round(c.price * (c.deposit_pct ?? 0) / 100 * 100) / 100;
const catName = (c: GridCat) => c.name ?? '(nom à valider)';
const catOf = (g: Grid, n: number) => g.categories.find((c) => c.tables.includes(n)) as GridCat;

// ── Lectures ────────────────────────────────────────────────────────────────────────────────────────────────────────
type Layout = { tables: Record<string, unknown>[] } & Record<string, unknown>;
type Org = { email: string; demo: boolean; name: string | null; charges: boolean | null };

async function readOrg(): Promise<Org> {
  const [r] = await sql(`SELECT u.email, public.is_demo_email(u.email) demo, op.display_name name, p.stripe_connect_charges_enabled charges
    FROM auth.users u LEFT JOIN public.organizer_profiles op ON op.user_id = u.id LEFT JOIN public.profiles p ON p.id = u.id
   WHERE u.id = ${lit(ORG)}`);
  if (!r) fail(`organisateur ${ORG} introuvable`);
  return r as unknown as Org;
}

/** Géométrie de référence : le plan Casanova du club démo (celui du paquet du lot E). */
async function templateLayout(): Promise<Layout> {
  const [r] = await sql(`SELECT layout FROM public.venue_floor_plans WHERE venue_id = ${lit(TEMPLATE_VENUE)} AND event_id IS NULL`);
  if (!r?.layout) fail('plan Casanova du club démo introuvable');
  return r.layout as Layout;
}
const tableNum = (t: Record<string, unknown>) => Number(String(t.number ?? '').trim());

/** Le plan à la géométrie Casanova, tables rangées par la grille. `zones` : nom → id de catégorie de la soirée. */
function shapeLayout(base: Layout, grid: Grid, zones?: Map<string, string>): Layout {
  const out = structuredClone(base);
  out.tables = out.tables.map((t) => {
    const c = catOf(grid, tableNum(t));
    return { ...t, zoneId: zones?.get(catName(c)) ?? null, zoneName: c.name, zoneColor: c.color, packId: null,
             capacity: c.capacity, maxExtraPersons: 0, extraPersonPrice: 0 };
  });
  out.zoneAreas = [];
  return out;
}

type EventInfo = { id: string; title: string; start_at: string; venue_id: string | null; partner_venue_id: string | null; mine: boolean;
  tables_enabled: boolean; tables_mode: string | null; is_active: boolean; status: string; visibility: string; demo: boolean;
  plan_fp: string | null; plan_updated_at: string | null; plan_layout: Layout | null; zones: { id: string; name: string }[] | null;
  live_res: number; cut: boolean; vip3d: boolean };
async function readEvent(id: string): Promise<EventInfo> {
  const [r] = await sql(`SELECT e.id, e.title, e.start_at, e.venue_id, e.partner_venue_id,
      ${lit(ORG)}::uuid IN (e.organizer_user_id, e.tables_owner_user_id) mine,
      COALESCE(e.tables_enabled, false) tables_enabled, e.tables_mode, e.is_active, e.status, e.visibility,
      e.id = ANY (public.demo_event_ids()) demo,
      CASE WHEN fp.id IS NOT NULL THEN public.vip_plan_geometry_fingerprint(fp.layout) END plan_fp, fp.updated_at plan_updated_at, fp.layout plan_layout,
      (SELECT json_agg(json_build_object('id', z.id, 'name', z.name)) FROM public.table_zones z WHERE z.event_id = e.id) zones,
      (SELECT count(*) FROM public.table_reservations tr WHERE tr.event_id = e.id AND tr.status IN ('paid','confirmed','pending'))::int live_res,
      EXISTS (SELECT 1 FROM public.vip_3d_event_cuts c WHERE c.event_id = e.id) cut,
      public.get_event_vip_3d(e.id) IS NOT NULL vip3d
    FROM public.events e LEFT JOIN public.venue_floor_plans fp ON fp.event_id = e.id WHERE e.id = ${lit(id)}`);
  if (!r) fail(`soirée ${id} introuvable`);
  return r as unknown as EventInfo;
}

// ── Paquet (local, aucune écriture) ─────────────────────────────────────────────────────────────────────────────────
function buildPackage(grid: Grid, layout: Layout, fp: string) {
  const dir = path.join(WORK, 'dossier');
  fs.rmSync(dir, { recursive: true, force: true });
  const zoomLabels = new Set(BACKSTAGE.map((n) => catName(catOf(grid, n)))).size;
  execFileSync('node', [path.join(ROOT, 'scripts/vip-3d/casanova-to-v1.mjs'), '--src', MAQUETTE, '--out', dir, '--copy',
    '--fingerprint', fp, '--zoom-labels', String(Math.min(2, zoomLabels)), '--seat-marks', 'dj'], { stdio: 'pipe' });
  const files = fs.readdirSync(dir).map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size }));
  // Même chemin que l'écran admin : clés = numéros dans le fichier, converties aux ids du plan par le pré-contrôle.
  const local = preCheck(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'), files, layout, fp);
  return { dir, local, zoomLabels };
}

async function upload(prefix: string, dir: string, names: string[]) {
  if (!new RegExp(`^o-${ORG}/[0-9a-f-]{36}/$`).test(prefix)) throw new Error(`dossier inattendu : ${prefix}`);
  const service = ENV.SUPABASE_SERVICE_ROLE_KEY as string;
  const mime = (n: string) => n.endsWith('.webp') ? 'image/webp' : n.endsWith('.jpg') ? 'image/jpeg' : n.endsWith('.mp4') ? 'video/mp4' : 'application/json';
  for (const name of names) {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/vip-3d/${prefix}${name}`, {
      method: 'POST',
      headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': mime(name), 'cache-control': `max-age=${PACKAGE_CACHE_SECONDS}`, 'x-upsert': 'false' },
      body: fs.readFileSync(path.join(dir, name)),
    });
    if (!res.ok) throw new Error(`téléversement ${name} → ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
}

// ── Portes d'écriture ───────────────────────────────────────────────────────────────────────────────────────────────
function gateWrite(org: Org, grid?: Grid) {
  if (!WRITE) return;
  if (!org.demo && !CONFIRM) fail(`${org.name ?? ORG} n'est pas un compte démo : écriture refusée sans --confirm "<mots de Paul>"`, 3);
  if (grid?.demo_only && !org.demo) fail('grille de DÉMO sur un compte réel', 3);
  if (grid && grid.categories.some((c) => !c.name)) fail('noms de catégories à valider (null dans la grille)', 3);
}
/** Garde SQL : l'organisateur est démo, ou Paul a confirmé. */
const orgGuard = () => (CONFIRM ? 'true' : `public.is_demo_email((SELECT email FROM auth.users WHERE id = ${lit(ORG)}))`);
const reasonText = (org: Org) => (org.demo ? 'démo lot E2' : `lot E2 Casanova, confirmé par Paul : ${CONFIRM}`);

// ── plan ────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function plan() {
  const grid = readGrid();
  const org = await readOrg();
  gateWrite(org, grid);
  say(`${WRITE ? 'ÉCRITURE' : 'À BLANC (rien n\'est écrit)'} · organisateur ${org.name ?? '?'} (${org.demo ? 'démo' : 'COMPTE RÉEL'}) ${ORG}`);
  say(`grille : ${grid.label}`);
  for (const c of grid.categories) {
    say(`  · ${catName(c)} ${c.color} : tables ${c.tables.join(', ')}, ${c.price} € la table, acompte ${depositOf(c)} € en ligne, ${c.capacity} pers.`);
  }
  if (grid.categories.some((c) => !c.name)) say('  ! noms des catégories à valider : écriture refusée tant qu\'ils manquent');
  if (org.charges !== true) say('  ! encaissement Stripe NON actif : un acompte en ligne ne se vend pas (seules les formules « réglé sur place » le seraient)');

  const base = await templateLayout();
  const savedLayout = shapeLayout(base, grid);
  const fp = planGeometryFingerprint(savedLayout);
  if (fp !== planGeometryFingerprint(base)) fail('la géométrie a changé en rangeant les tables (empreinte différente)');
  const [dbFp] = await sql(`SELECT public.vip_plan_geometry_fingerprint(${jlit(savedLayout)}) fp`);
  if (dbFp.fp !== fp) fail(`empreinte base ${dbFp.fp} ≠ miroir ${fp}`);
  say(`empreinte de la salle : ${fp} (base = miroir, = plan du club démo)`);

  const [saved] = await sql(`SELECT id, public.vip_plan_geometry_fingerprint(layout) fp FROM public.vip_saved_plans
    WHERE organizer_user_id = ${lit(ORG)} AND name = ${lit(SAVED_NAME)} ORDER BY created_at LIMIT 1`);
  if (saved && saved.fp !== fp) fail(`plan enregistré « ${SAVED_NAME} » déjà présent avec une autre géométrie (${saved.id})`);
  say(saved ? `plan enregistré « ${SAVED_NAME} » : déjà là (${saved.id})` : `plan enregistré « ${SAVED_NAME} » : à créer (9 tables)`);

  const [pkgLive] = await sql(`SELECT id, status FROM public.vip_3d_packages WHERE organizer_user_id = ${lit(ORG)}
    AND plan_fingerprint = ${lit(fp)} AND status IN ('active', 'outdated')`);
  const built = buildPackage(grid, savedLayout, fp);
  say(`paquet : ${pkgLive ? `déjà ${pkgLive.status} (${pkgLive.id})` : 'à déposer et activer'} · pré-contrôle de l'écran admin : ${canUpload(built.local) ? 'OK' : 'REFUSÉ'}`
    + ` (${built.local.upload.length} fichiers, ${built.local.bytesTotal} octets, vue rapprochée : ${built.zoomLabels} étiquette(s), vue assise : DJ seul)`);
  for (const c of built.local.checks) if (c.level !== 'ok') say(`  · ${c.level} ${c.code} ${JSON.stringify(c).slice(0, 160)}`);
  for (const p of built.local.problems) say(`  · problème ${JSON.stringify(p)}`);
  if (!canUpload(built.local)) fail('pré-contrôle en échec');
  if (pkgLive?.status === 'outdated') fail('un paquet de cette salle est « à mettre à jour » : le réactiver depuis la Console, pas ici');

  const evs: EventInfo[] = [];
  for (const id of EVENTS) {
    const ev = await readEvent(id);
    evs.push(ev);
    const lines: string[] = [];
    if (!ev.mine) fail(`la soirée ${ev.title} n'est pas à cet organisateur`);
    if (ev.venue_id || ev.partner_venue_id) fail(`la soirée ${ev.title} a un club (${ev.venue_id ?? ev.partner_venue_id}) : son plan suit celui du club`);
    if (new Date(ev.start_at) < new Date()) fail(`la soirée ${ev.title} est passée`);
    const zones = new Map((ev.zones ?? []).map((z) => [z.name, z.id]));
    for (const c of grid.categories) lines.push(`catégorie ${catName(c)} : ${c.name && zones.has(c.name) ? 'mise à jour' : 'à créer'} (${c.price} €, acompte ${depositOf(c)} €)`);
    const others = (ev.zones ?? []).filter((z) => !grid.categories.some((c) => c.name === z.name));
    if (others.length) lines.push(`autres catégories déjà sur la soirée, laissées telles quelles : ${others.map((z) => z.name).join(', ')}`);
    if (ev.plan_fp && ev.plan_fp !== fp && ev.live_res > 0) fail(`la soirée ${ev.title} a déjà un autre plan et ${ev.live_res} réservation(s) : rien à faire ici`);
    lines.push(!ev.plan_fp ? 'plan de la soirée : à poser (géométrie Casanova)' : ev.plan_fp === fp ? 'plan de la soirée : déjà Casanova (catégories reliées à nouveau)' : `plan de la soirée : REMPLACÉ (ancienne empreinte ${ev.plan_fp})`);
    lines.push(ev.tables_mode === 'elite' ? 'mode : le client choisit déjà sa table' : `mode : ${ev.tables_mode ?? 'défaut'} → elite (le client choisit sa table)`);
    lines.push(ev.tables_enabled ? 'vente des tables : ouverte' : org.demo ? 'vente des tables : fermée → ouverte (démo)' : 'vente des tables : FERMÉE, à ouvrir par l\'organisateur dans sa Console (le script ne le fait pas)');
    if (!ev.demo) lines.push('interrupteur général éteint : la 3D ne se montrera qu\'à l\'allumage (soirée hors démo)');
    if (ev.cut) lines.push('3D coupée pour cette soirée : « Réactiver la 3D » dans la Console après la pose');
    say(`soirée « ${ev.title} » (${ev.start_at}, ${ev.visibility}) ${ev.id}\n${lines.map((l) => `  · ${l}`).join('\n')}`);
  }
  if (!EVENTS.length) say('aucune soirée donnée (--event) : seule la salle serait posée');

  if (!WRITE) { say('\nÀ BLANC : rien n\'a été écrit.'); return; }

  // 1. Plan enregistré.
  const guard = orgGuard();
  const savedId = (saved?.id as string | undefined) ?? (await asUser(ORG, guard,
    `public.vip_save_saved_plan(NULL, NULL, ${lit(ORG)}::uuid, ${lit(SAVED_NAME)}, ${jlit(savedLayout)}, NULL)`)) as string;
  say(`plan enregistré : ${savedId}`);

  // 2. Paquet.
  if (!pkgLive) {
    const packageId = crypto.randomUUID();
    const prefix = packageStoragePrefix({ organizerUserId: ORG }, packageId);
    await upload(prefix, built.dir, built.local.upload.map((f) => f.name));
    say(`${built.local.upload.length} fichiers sous vip-3d/${prefix}`);
    const reg = await asUser(SUPER_ADMIN, guard, `public.admin_vip_3d_register_package(p_package_id => ${lit(packageId)}::uuid,
      p_manifest => ${jlit(built.local.manifest)}, p_organizer_user_id => ${lit(ORG)}::uuid, p_saved_plan_id => ${lit(savedId)}::uuid)`) as { ok: boolean; checks: { code: string; level: string }[] };
    say(`contrôle par la base : ${reg.ok ? 'ok' : 'REFUSÉ'} · ${reg.checks.map((c) => `${c.code}:${c.level}`).join(' ')}`);
    if (!reg.ok) throw new Error('paquet refusé par la base');
    const act = await asUser(SUPER_ADMIN, `${guard} AND (SELECT organizer_user_id FROM public.vip_3d_packages WHERE id = ${lit(packageId)}) = ${lit(ORG)}::uuid`,
      `public.admin_vip_3d_activate(${lit(packageId)}::uuid, ${lit(reasonText(org))})`);
    say(`activation : ${JSON.stringify(act)}`);
  }

  // 3. Soirées.
  for (const ev of evs) {
    const evGuard = `${guard} AND ${lit(ORG)}::uuid IN (SELECT unnest(ARRAY[organizer_user_id, tables_owner_user_id]) FROM public.events WHERE id = ${lit(ev.id)})`;
    const zones = new Map((ev.zones ?? []).map((z) => [z.name, z.id]));
    for (const [i, c] of grid.categories.entries()) {
      const r = await asUser(ORG, evGuard, `public.vip_save_category(NULL, ${lit(ev.id)}::uuid, ${zones.has(c.name as string) ? `${lit(zones.get(c.name as string) as string)}::uuid` : 'NULL'},
        ${lit(c.name as string)}, ${lit(c.color)}, ${c.capacity}, ${c.price}, 'deposit', ${depositOf(c)}, ${i})`) as { zone_id: string };
      zones.set(c.name as string, r.zone_id);
    }
    const layout = shapeLayout(base, grid, zones);
    const cur = await readEvent(ev.id);
    const same = cur.plan_layout && JSON.stringify(cur.plan_layout.tables) === JSON.stringify(layout.tables) && cur.plan_fp === fp;
    if (!same) {
      await asUser(ORG, evGuard, `public.vip_save_floor_plan(NULL, ${lit(ev.id)}::uuid, ${jlit(layout)}, NULL,
        ${cur.plan_updated_at ? `${lit(cur.plan_updated_at)}::timestamptz` : 'NULL'})`);
    }
    if (cur.tables_mode !== 'elite') await asUser(ORG, evGuard, `public.set_event_tables_mode(${lit(ev.id)}::uuid, 'elite')`);
    if (!cur.tables_enabled && org.demo) {
      await sql(`DO $g$ BEGIN IF NOT (${lit(ev.id)}::uuid = ANY (public.demo_event_ids())) THEN RAISE EXCEPTION 'HORS_DEMO'; END IF; END $g$;
        UPDATE public.events SET tables_enabled = true WHERE id = ${lit(ev.id)} AND id = ANY (public.demo_event_ids());`);
    }
    const after = await readEvent(ev.id);
    say(`soirée « ${ev.title} » : plan ${after.plan_fp === fp ? 'Casanova' : after.plan_fp}, mode ${after.tables_mode}, tables ${after.tables_enabled ? 'en vente' : 'fermées'}, 3D servie : ${after.vip3d}`);
  }
}

// ── Démo : soirées, coupure, remise ─────────────────────────────────────────────────────────────────────────────────
async function demoOnly() {
  const org = await readOrg();
  if (!org.demo) fail('commande réservée au périmètre démo', 3);
  return org;
}

async function demoEvents() {
  await demoOnly();
  const base = new Date(); base.setUTCDate(base.getUTCDate() + 35); base.setUTCHours(22, 0, 0, 0);
  const rows = ['A', 'B'].map((k, i) => {
    const start = new Date(base.getTime() + i * 86400000);
    return { title: `Casanova 3D · démo ${k}`, start_at: start.toISOString(), end_at: new Date(start.getTime() + 6 * 3600000).toISOString(),
      organizer_user_id: ORG, location_name: 'Casanova (démo)', location_city: 'Segovia', visibility: 'private', is_active: true,
      status: 'active', tables_enabled: true, ticketing_enabled: false, timezone: 'Europe/Madrid',
      description: 'Soirée de démonstration (lot E2) : la salle Casanova en 3D chez un organisateur. Rien de réel.' };
  });
  const [have] = await sql(`SELECT json_agg(id) ids FROM public.events WHERE organizer_user_id = ${lit(ORG)} AND title LIKE 'Casanova 3D · démo %' AND start_at > now()`);
  if (have?.ids) { say(`déjà là : ${JSON.stringify(have.ids)}`); return; }
  if (!WRITE) { say(`À BLANC : créerait ${rows.map((r) => `${r.title} (${r.start_at})`).join(', ')}`); return; }
  const r = await sql(`DO $g$ BEGIN IF NOT public.is_demo_email((SELECT email FROM auth.users WHERE id = ${lit(ORG)})) THEN RAISE EXCEPTION 'HORS_DEMO'; END IF; END $g$;
    INSERT INTO public.events (title, start_at, end_at, organizer_user_id, location_name, location_city, visibility, is_active, status,
      tables_enabled, ticketing_enabled, timezone, description)
    SELECT r.title, r.start_at, r.end_at, r.organizer_user_id, r.location_name, r.location_city, r.visibility::public.event_visibility, r.is_active, r.status,
      r.tables_enabled, r.ticketing_enabled, r.timezone, r.description
      FROM jsonb_to_recordset(${jlit(rows)}) AS r(title text, start_at timestamptz, end_at timestamptz, organizer_user_id uuid,
        location_name text, location_city text, visibility text, is_active boolean, status text, tables_enabled boolean,
        ticketing_enabled boolean, timezone text, description text)
    RETURNING id, title, start_at;`);
  say(`créées : ${JSON.stringify(r)}`);
}

const ORIGINAL = (ev: string) => path.join(WORK, `plan-origine-${ev}.json`);
async function cut() {
  await demoOnly();
  const ev = EVENTS[0] ?? fail('--event manquant');
  const cur = await readEvent(ev);
  if (!cur.demo || !cur.plan_layout) fail('soirée démo avec un plan attendue');
  const layout = structuredClone(cur.plan_layout);
  const t1 = layout.tables.find((t) => tableNum(t) === 1) as Record<string, unknown>;
  t1.x = Number(t1.x) + 20;
  const impact = await asUser(ORG, orgGuard(), `public.vip_3d_plan_impact(NULL, ${lit(ev)}::uuid, ${jlit(layout)})`);
  say(`impact annoncé à l'organisateur : ${JSON.stringify(impact)}`);
  if (!WRITE) { say('À BLANC : la table 1 serait déplacée de +20'); return; }
  fs.mkdirSync(WORK, { recursive: true });
  if (!fs.existsSync(ORIGINAL(ev))) fs.writeFileSync(ORIGINAL(ev), JSON.stringify(cur.plan_layout));
  await asUser(ORG, orgGuard(), `public.vip_save_floor_plan(NULL, ${lit(ev)}::uuid, ${jlit(layout)}, NULL, ${lit(cur.plan_updated_at as string)}::timestamptz)`);
  const after = await readEvent(ev);
  say(`table 1 déplacée : coupure de la soirée ${after.cut}, 3D servie ${after.vip3d}`);
}
async function restore() {
  await demoOnly();
  const ev = EVENTS[0] ?? fail('--event manquant');
  if (!fs.existsSync(ORIGINAL(ev))) fail(`plan d'origine introuvable (${ORIGINAL(ev)})`);
  const orig = JSON.parse(fs.readFileSync(ORIGINAL(ev), 'utf8'));
  const cur = await readEvent(ev);
  if (!WRITE) { say(`À BLANC : le plan reviendrait à ${planGeometryFingerprint(orig)}`); return; }
  await asUser(ORG, orgGuard(), `public.vip_save_floor_plan(NULL, ${lit(ev)}::uuid, ${jlit(orig)}, NULL, ${lit(cur.plan_updated_at as string)}::timestamptz)`);
  fs.rmSync(ORIGINAL(ev));
  const after = await readEvent(ev);
  say(`plan remis (${after.plan_fp}) : coupure ${after.cut}, 3D servie ${after.vip3d} (« Réactiver la 3D » dans la Console)`);
}

const run: Record<string, () => Promise<unknown>> = { plan, 'demo-events': demoEvents, cut, restore };
if (!run[cmd]) fail(`commande inconnue : ${cmd}`);
await run[cmd]();
