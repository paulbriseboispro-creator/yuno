// Lot E de la réservation de table en 3D : la salle Casanova en 3D sur le club démo `womber`.
// Journal : docs/audit/2026-12-11-reservation-3d/journal/demo.md. Rejouable, borné au périmètre démo.
//
//   npx vite-node scripts/demo/seed-vip-3d-casanova.ts audit      # lecture : plan, catégories, formules, soirée
//   npx vite-node scripts/demo/seed-vip-3d-casanova.ts package    # paquet v1 + pré-contrôle de l'écran admin
//   npx vite-node scripts/demo/seed-vip-3d-casanova.ts deliver    # demande (owner) → fabrication → dépôt → contrôle → activation
//   npx vite-node scripts/demo/seed-vip-3d-casanova.ts example    # exemple de la Console : vip-3d/exemple/casanova/
//   npx vite-node scripts/demo/seed-vip-3d-casanova.ts states     # soirée démo : tables 2, 8, 9 prises, 6 bloquée
//   npx vite-node scripts/demo/seed-vip-3d-casanova.ts all
//
// Chemins :
// - le propriétaire du club démo (owner@womber.fr) agit par SES RPC, avec sa session (mintSession) : demande de 3D,
//   blocage de table, réservations manuelles ;
// - le super admin n'a pas de compte démo : ses RPC (admin_vip_3d_request_set / _register_package / _activate) sont
//   jouées en SQL (API de gestion) sous SES claims, comme le smoke du socle, APRÈS une garde qui vérifie que la ligne
//   visée est du club démo. Motif « démo lot E » au journal d'audit ;
// - les fichiers du seau `vip-3d` partent avec la clé service (l'écran admin, lui, téléverse avec la session du
//   super admin, que la policy « Super admin uploads vip 3d files » autorise) : même dossier, même cache d'un an,
//   jamais réécrit (upsert: false).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ANON_KEY, DEMO_VENUE_ID, ENV, ROOT, SUPABASE_URL, demoScope, mintSession, rest } from './lib.mjs';
import { PACKAGE_CACHE_SECONDS, canUpload, preCheck } from '@/admin/pros/plans3d/model';
import { planGeometryFingerprint } from '@/vip/plan3d/fingerprint';
import { packageStoragePrefix } from '@/vip/plan3d/urls';
import { readExampleSide } from '@/vip/plan3d/console/data';

// ── Constantes du périmètre démo ────────────────────────────────────────────────────────────────────────────────────
const VENUE = DEMO_VENUE_ID; // 'womber'
const OWNER_EMAIL = 'owner@womber.fr';
/** Super admin (Paul) : uniquement pour les claims des RPC admin, sur des lignes du club démo. */
const SUPER_ADMIN = 'fceae0a5-d888-48f2-8c99-7c32c9559476';
const REASON = 'démo lot E';
/** Soirée démo à venir qui vend des tables (« Yuno Reggaeton Party »). */
const EVENT = '4ddd4785-3812-4327-b232-19b5df4e20d8';
const SEED_TAG = 'seed.vip3d.casanova';
const TABLE = (n: number) => `ca5a0000-0000-4000-8000-00000000000${n}`;
const TAKEN = [2, 8, 9];
const BLOCKED = [6];
/** Grille tranchée par Paul le 12/12 (PLAN-DEMO.md). Capacité = total « plan du club » (6+2 = 8, 10+2 = 12). */
const GRID: Record<string, { price: number; deposit: number; tables: number[]; color: string }> = {
  Cabina: { price: 1000, deposit: 500, tables: [1, 2], color: '#F2B23C' },
  Pasillo: { price: 800, deposit: 400, tables: [3, 4], color: '#2E6BFF' },
  Palco: { price: 500, deposit: 250, tables: [5, 6, 7], color: '#B388FF' },
  Pista: { price: 300, deposit: 150, tables: [8, 9], color: '#2FC4C4' },
};
const CAPACITY: Record<number, number> = { 1: 10, 2: 10, 3: 10, 4: 10, 5: 8, 6: 8, 7: 8, 8: 8, 9: 12 };

const MAQUETTE = path.join(ROOT, 'docs/audit/2026-12-11-reservation-3d/maquette/casanova');
const WORK = path.join(os.tmpdir(), 'yuno-vip3d-casanova');
const EXAMPLE_PREFIX = 'exemple/casanova/';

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

/** Appel d'une RPC du super admin, après la garde « ligne du club démo » (jouée avant de prendre le rôle). */
async function asSuperAdmin(guard: string, call: string): Promise<unknown> {
  const rows = await sql(`
DO $g$ BEGIN IF NOT (${guard}) THEN RAISE EXCEPTION 'HORS_PERIMETRE_DEMO'; END IF; END $g$;
SELECT set_config('request.jwt.claims', json_build_object('sub', ${lit(SUPER_ADMIN)}, 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', ${lit(SUPER_ADMIN)}, true);
SET LOCAL ROLE authenticated;
SELECT (${call})::jsonb AS r;`);
  return rows[0]?.r;
}

// ── Session du propriétaire démo ────────────────────────────────────────────────────────────────────────────────────
let ownerJwt: string | null = null;
async function ownerRpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  ownerJwt ??= (await mintSession(OWNER_EMAIL)).access_token;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} → ${res.status} ${text.slice(0, 400)}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function livePlan(): Promise<{ layout: unknown; fp: string; updated_at: string }> {
  const [row] = await rest.get(`venue_floor_plans?venue_id=eq.${VENUE}&event_id=is.null&select=layout,updated_at`);
  if (!row) throw new Error('plan du club démo absent');
  return { layout: row.layout, fp: planGeometryFingerprint(row.layout), updated_at: row.updated_at };
}

// ── 1. État des lieux ───────────────────────────────────────────────────────────────────────────────────────────────
async function audit() {
  const out: string[] = [];
  const ecart = (s: string) => out.push(`ÉCART  ${s}`);
  const ok = (s: string) => out.push(`ok     ${s}`);
  const [venue] = await rest.get(`venues?id=eq.${VENUE}&select=id,name,vip_placement_enabled,is_hidden`);
  (venue.vip_placement_enabled ? ok : ecart)(`le client choisit sa table (vip_placement_enabled = ${venue.vip_placement_enabled})`);
  const { layout, fp } = await livePlan();
  const [dbFp] = await sql(`SELECT vip_plan_geometry_fingerprint(layout) fp FROM venue_floor_plans WHERE venue_id = 'womber' AND event_id IS NULL`);
  (dbFp.fp === fp ? ok : ecart)(`empreinte du plan : base ${dbFp.fp} / miroir TS ${fp}`);
  const tables = ((layout as { tables?: Record<string, unknown>[] }).tables ?? []);
  (tables.length === 9 ? ok : ecart)(`${tables.length} tables sur le plan`);
  const zones = await rest.get(`table_zones?venue_id=eq.${VENUE}&event_id=is.null&select=id,name,price,color,tables_count`);
  const packs = await rest.get(`table_packs?venue_id=eq.${VENUE}&event_id=is.null&select=id,name,zone_id,base_price,base_capacity,max_extra_persons,deposit,deposit_type,minimum_spend,is_active,payment_mode`);
  for (const [name, g] of Object.entries(GRID)) {
    const z = zones.find((x: { name: string }) => x.name === name);
    if (!z) { ecart(`catégorie ${name} absente`); continue; }
    (Number(z.price) === g.price && z.color === g.color ? ok : ecart)(`catégorie ${name} : ${z.price} € ${z.color}`);
    const p = packs.filter((x: { zone_id: string; is_active: boolean }) => x.zone_id === z.id && x.is_active);
    if (p.length !== 1) { ecart(`catégorie ${name} : ${p.length} formule(s) active(s)`); continue; }
    const dep = p[0].deposit_type === 'percentage' ? Number(p[0].base_price) * Number(p[0].deposit) / 100 : Number(p[0].deposit);
    (Number(p[0].base_price) === g.price && dep === g.deposit && p[0].payment_mode === 'online' ? ok : ecart)(
      `formule ${p[0].name} : ${p[0].base_price} €, acompte ${dep} € (${p[0].deposit_type}), ${p[0].base_capacity}+${p[0].max_extra_persons} pers., ${p[0].payment_mode}`);
    for (const n of g.tables) {
      const t = tables.find((x) => x.id === TABLE(n));
      if (!t) { ecart(`table ${n} absente`); continue; }
      const cap = Number(t.capacity) + Number(t.maxExtraPersons ?? 0);
      (t.zoneId === z.id && cap === CAPACITY[n] && String(t.number) === String(n) ? ok : ecart)(
        `table ${n} : ${t.zoneName}, ${t.capacity}+${t.maxExtraPersons ?? 0} pers. (attendu ${CAPACITY[n]})`);
      if (cap > Number(p[0].base_capacity) + Number(p[0].max_extra_persons)) {
        ecart(`table ${n} (${cap} pers.) plus grande que sa formule ${p[0].name} (${p[0].base_capacity}+${p[0].max_extra_persons})`);
      }
    }
  }
  const others = zones.filter((z: { name: string }) => !GRID[z.name]);
  const activeOthers = packs.filter((p: { zone_id: string; is_active: boolean }) => p.is_active && others.some((z: { id: string }) => z.id === p.zone_id));
  (activeOthers.length === 0 ? ok : ecart)(`anciennes catégories (${others.map((z: { name: string }) => z.name).join(', ')}) : ${activeOthers.length} formule(s) active(s), aucune table du plan`);
  const [ev] = await rest.get(`events?id=eq.${EVENT}&select=title,start_at,venue_id,tables_enabled,tables_mode,tables_sold_out,is_active,status,sold_out_pack_ids,cancelled_at`);
  const evOk = ev.venue_id === VENUE && ev.tables_enabled && ev.tables_mode !== 'basic' && !ev.tables_sold_out && ev.is_active && ev.status === 'active' && !ev.cancelled_at;
  (evOk ? ok : ecart)(`soirée ${ev.title} (${ev.start_at}) : tables ${ev.tables_enabled}, mode ${ev.tables_mode ?? 'défaut'}, complet ${ev.tables_sold_out}`);
  const ownPlan = await rest.get(`venue_floor_plans?event_id=eq.${EVENT}&select=id`);
  (ownPlan.length === 0 ? ok : ecart)(`la soirée lit le plan du club (plan propre : ${ownPlan.length})`);
  const [state] = await sql(`SELECT (SELECT vip_3d_enabled FROM app_settings WHERE id = 'global') sw, '${EVENT}'::uuid = ANY (demo_event_ids()) demo,
    (SELECT json_agg(json_build_object('id', id, 'status', status)) FROM vip_3d_packages WHERE venue_id = 'womber') pkgs,
    (SELECT json_agg(json_build_object('id', id, 'status', status)) FROM vip_3d_requests WHERE venue_id = 'womber') reqs`);
  out.push(`info   interrupteur serveur ${state.sw}, soirée du périmètre démo ${state.demo}, paquets ${JSON.stringify(state.pkgs)}, demandes ${JSON.stringify(state.reqs)}`);
  console.log(out.join('\n'));
}

// ── 2. Paquet ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Dossier tel que Paul le glisse dans l'écran admin : manifest.json aux NUMÉROS de tables + les fichiers. */
function buildFolder(fp: string, dir: string, layoutFile?: string) {
  fs.rmSync(dir, { recursive: true, force: true });
  execFileSync('node', [path.join(ROOT, 'scripts/vip-3d/casanova-to-v1.mjs'), '--src', MAQUETTE, '--out', dir, '--copy',
    '--fingerprint', fp, ...(layoutFile ? ['--layout', layoutFile] : [])], { stdio: 'inherit' });
}

async function pkg() {
  const { layout, fp } = await livePlan();
  const dir = path.join(WORK, 'dossier');
  buildFolder(fp, dir);
  const files = fs.readdirSync(dir).map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size }));
  const local = preCheck(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'), files, layout, fp);
  // Même conversion que le script avec --layout : les deux chemins (écran admin / script) donnent le même fichier.
  const layoutFile = path.join(WORK, 'layout.json');
  fs.writeFileSync(layoutFile, JSON.stringify(layout));
  const byIds = path.join(WORK, 'ids');
  buildFolder(fp, byIds, layoutFile);
  const scriptIds = JSON.parse(fs.readFileSync(path.join(byIds, 'manifest.json'), 'utf8'));
  const same = JSON.stringify(scriptIds) === JSON.stringify(local.manifest);
  console.log(JSON.stringify({
    plan_fingerprint: fp,
    can_upload: canUpload(local),
    problems: local.problems,
    checks: local.checks,
    upload: local.upload.length,
    bytes_total: local.bytesTotal,
    keys: Object.keys(local.manifest?.tables ?? {}),
    same_as_script_layout: same,
  }, null, 1));
  if (!canUpload(local)) throw new Error('pré-contrôle en échec');
  return { local, dir, fp, layout };
}

// ── 3. Demande, fabrication, dépôt, contrôle, activation ────────────────────────────────────────────────────────────
async function upload(prefix: string, dir: string, names: string[], { skipExisting = false } = {}) {
  const service = ENV.SUPABASE_SERVICE_ROLE_KEY as string;
  if (!/^(v-womber\/[0-9a-f-]{36}\/|exemple\/casanova\/)$/.test(prefix)) throw new Error(`dossier hors démo : ${prefix}`);
  const mime = (n: string) => n.endsWith('.webp') ? 'image/webp' : n.endsWith('.jpg') ? 'image/jpeg' : n.endsWith('.mp4') ? 'video/mp4' : 'application/json';
  let sent = 0;
  for (const name of names) {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/vip-3d/${prefix}${name}`, {
      method: 'POST',
      headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': mime(name), 'cache-control': `max-age=${PACKAGE_CACHE_SECONDS}`, 'x-upsert': 'false' },
      body: fs.readFileSync(path.join(dir, name)),
    });
    if (!res.ok) {
      const text = await res.text();
      if (skipExisting && /exists|Duplicate/i.test(text)) continue;
      throw new Error(`téléversement ${name} → ${res.status} ${text.slice(0, 200)}`);
    }
    sent += 1;
  }
  return sent;
}

async function deliver() {
  const scope = await demoScope();
  if (!scope.byEmail.has(OWNER_EMAIL)) throw new Error('owner démo introuvable');
  const { local, dir, fp } = await pkg();
  const [active] = await sql(`SELECT id FROM vip_3d_packages WHERE venue_id = 'womber' AND status = 'active' AND plan_fingerprint = ${lit(fp)}`);
  if (active) { console.log(`paquet déjà actif pour ce plan : ${active.id} (rien à refaire)`); return; }

  // a. Demande du club (session du propriétaire démo), sauf si une demande est déjà ouverte.
  let [req] = await sql(`SELECT id, status FROM vip_3d_requests WHERE venue_id = 'womber' AND status IN ('to_contact', 'in_progress')`);
  if (!req) {
    const r = await ownerRpc<{ request_id: string }>('vip_3d_request', {
      p_venue_id: VENUE, p_contact_name: 'Club démo Yuno', p_contact_email: OWNER_EMAIL,
      p_message: 'Démo : salle Casanova en 3D (lot E).',
    });
    req = { id: r.request_id, status: 'to_contact' };
    console.log(`demande ${req.id} (owner@womber.fr)`);
  }
  const reqGuard = `(SELECT venue_id FROM vip_3d_requests WHERE id = ${lit(String(req.id))}) = 'womber'`;
  // b. Passage en fabrication.
  if (req.status === 'to_contact') {
    await asSuperAdmin(reqGuard, `public.admin_vip_3d_request_set(${lit(String(req.id))}, 'start', ${lit(REASON)}, ${lit(REASON)})`);
    console.log('demande passée en fabrication');
  }
  // c. Dossier de paquet NEUF, fichiers cités seulement (comme l'écran), cache d'un an, jamais réécrit.
  const packageId = crypto.randomUUID();
  const prefix = packageStoragePrefix({ venueId: VENUE }, packageId);
  const n = await upload(prefix, dir, local.upload.map((f) => f.name));
  console.log(`${n} fichiers téléversés sous vip-3d/${prefix}`);
  // d. Contrôle par la base.
  const reg = await asSuperAdmin(reqGuard,
    `public.admin_vip_3d_register_package(${lit(packageId)}, ${lit(JSON.stringify(local.manifest))}::jsonb, ${lit(String(req.id))})`) as { ok: boolean; checks: unknown[] };
  console.log('contrôle :', JSON.stringify(reg, null, 1));
  if (!reg.ok) throw new Error('paquet refusé par la base');
  // e. Activation.
  const pkgGuard = `(SELECT venue_id FROM vip_3d_packages WHERE id = ${lit(packageId)}) = 'womber'`;
  const act = await asSuperAdmin(pkgGuard, `public.admin_vip_3d_activate(${lit(packageId)}, ${lit(REASON)})`);
  console.log('activation :', JSON.stringify(act));
}

// ── 4. Exemple de la Console ────────────────────────────────────────────────────────────────────────────────────────
async function example() {
  const { fp } = await livePlan();
  const dir = path.join(WORK, 'exemple');
  buildFolder(fp, dir);
  fs.renameSync(path.join(dir, 'manifest.json'), path.join(dir, 'scene.json'));
  // example.json : ce que la page Billets d'un club fournirait (catégories, formules, tables), tiré de GRID (grille de
  // Paul, PLAN-DEMO.md). Aucun prix inventé ; contrôlé par le lecteur de la Console avant l'envoi.
  const side = exampleSide();
  if (!readExampleSide(side)) throw new Error('example.json illisible par la Console');
  fs.writeFileSync(path.join(dir, 'example.json'), JSON.stringify(side, null, 1));
  const names = fs.readdirSync(dir);
  const n = await upload(EXAMPLE_PREFIX, dir, names, { skipExisting: true });
  console.log(`exemple : ${n} fichier(s) envoyé(s), ${names.length - n} déjà présent(s) → vip-3d/${EXAMPLE_PREFIX}`);
}

function exampleSide() {
  const zones = Object.entries(GRID).map(([name, g]) => ({ id: `ex-${name.toLowerCase()}`, name, color: g.color }));
  const packs = Object.entries(GRID).map(([name, g]) => ({
    id: `ex-${name.toLowerCase()}-pack`, zoneId: `ex-${name.toLowerCase()}`, name, basePrice: g.price,
    baseCapacity: Math.max(...g.tables.map((n) => CAPACITY[n])), maxExtraPersons: 0,
    deposit: g.deposit, depositType: 'fixed' as const, paymentMode: 'online' as const, tablesCount: g.tables.length,
  }));
  const tables = Object.fromEntries(Object.entries(GRID).flatMap(([name, g]) =>
    g.tables.map((n) => [String(n), { zone_id: `ex-${name.toLowerCase()}`, number: String(n) }])));
  return { zones, packs, tables };
}

// ── 5. États de la maquette sur la soirée démo ──────────────────────────────────────────────────────────────────────
async function states() {
  const scope = await demoScope();
  if (!scope.eventIds.has(EVENT)) throw new Error('soirée hors périmètre démo');
  const holds = (r: { requested_table_id: string | null; assigned_table_id: string | null }) =>
    r.assigned_table_id ?? r.requested_table_id;
  const live = await rest.get(`table_reservations?event_id=eq.${EVENT}&status=in.(paid,confirmed,pending)&select=id,status,requested_table_id,assigned_table_id,remarks`);
  // Toute réservation qui tient une autre table que 2, 8, 9 (le paiement simulé du point 6, par exemple) est annulée.
  for (const r of live) {
    const t = holds(r);
    if (t && !TAKEN.map(TABLE).includes(t)) {
      await rest.patch(`table_reservations?event_id=eq.${EVENT}&id=eq.${r.id}`, { status: 'cancelled' });
      console.log(`réservation ${r.id} (table ${t.slice(-1)}) annulée`);
    }
  }
  const [pista] = await rest.get(`table_zones?venue_id=eq.${VENUE}&event_id=is.null&name=eq.Pista&select=id`);
  const [cabina] = await rest.get(`table_zones?venue_id=eq.${VENUE}&event_id=is.null&name=eq.Cabina&select=id`);
  const zoneOf: Record<number, string> = { 2: cabina.id, 8: pista.id, 9: pista.id };
  const priceOf: Record<number, number> = { 2: 1000, 8: 300, 9: 300 };
  const still = await rest.get(`table_reservations?event_id=eq.${EVENT}&status=in.(paid,confirmed,pending)&select=requested_table_id,assigned_table_id`);
  for (const n of TAKEN) {
    if (still.some((r: { requested_table_id: string | null; assigned_table_id: string | null }) => holds(r) === TABLE(n))) continue;
    const id = await ownerRpc('create_manual_table_reservation', {
      p_event_id: EVENT, p_zone_id: zoneOf[n], p_full_name: `Table ${n} démo`, p_guest_count: 6,
      p_total_price: priceOf[n], p_minimum_spend: priceOf[n], p_assigned_table_id: TABLE(n), p_remarks: SEED_TAG,
      p_send_confirmation: false,
    });
    console.log(`table ${n} prise (réservation manuelle ${id})`);
  }
  for (const n of [1, 3, 4, 5, 6, 7, 8, 9, 2]) {
    const want = BLOCKED.includes(n);
    const [b] = await rest.get(`vip_table_blocks?event_id=eq.${EVENT}&table_id=eq.${TABLE(n)}&select=table_id`);
    if (!!b !== want) {
      await ownerRpc('vip_set_table_block', { p_event_id: EVENT, p_table_id: TABLE(n), p_blocked: want, p_reason: want ? 'Démo 3D : bloquée ce soir' : null });
      console.log(`table ${n} ${want ? 'bloquée' : 'débloquée'} ce soir-là`);
    }
  }
  const av = await sql(`SELECT right(coalesce(assigned_table_id, requested_table_id), 1) t, status FROM get_event_table_availability(${lit(EVENT)}) ORDER BY 1`);
  console.log('disponibilité :', av.map((r) => `${r.t}:${r.status}`).join(' '));
}

// ── 7. Coupure et réactivation (en tant que le club démo) ───────────────────────────────────────────────────────────
// `cut` : déplace la table 1 de 20 unités par vip_save_floor_plan. `restore` : remet le plan d'origine (géométrie
// identique) puis vip_3d_reactivate. `cutcheck` : les deux, avec les vérifications entre.
const ORIGINAL = path.join(WORK, 'plan-origine.json');

async function check3d(label: string) {
  const [r] = await sql(`SELECT (SELECT json_agg(json_build_object('id', id, 'status', status, 'reason', disabled_reason)) FROM vip_3d_packages WHERE venue_id = 'womber' AND status <> 'retired') pkgs,
    get_event_vip_3d(${lit(EVENT)}) IS NOT NULL AS on_event,
    (SELECT count(*) FROM admin_notifications WHERE notification_type = 'admin_vip_3d_cut' AND created_at > now() - interval '30 minutes') cut_alerts,
    (SELECT count(*) FROM staff_notifications WHERE venue_id = 'womber' AND notification_type = 'vip_3d_outdated' AND created_at > now() - interval '30 minutes') club_notifs`);
  console.log(`${label} : 3D sur la soirée ${r.on_event} · paquets ${JSON.stringify(r.pkgs)} · alertes admin « coupé » (30 min) ${r.cut_alerts} · notifications club ${r.club_notifs}`);
  return r;
}

async function cut() {
  const [row] = await rest.get(`venue_floor_plans?venue_id=eq.${VENUE}&event_id=is.null&select=layout,background_image_url,updated_at`);
  fs.mkdirSync(WORK, { recursive: true });
  if (!fs.existsSync(ORIGINAL)) fs.writeFileSync(ORIGINAL, JSON.stringify({ layout: row.layout, bg: row.background_image_url }));
  const layout = structuredClone(row.layout) as { tables: { id: string; x: number }[] };
  const t1 = layout.tables.find((t) => t.id === TABLE(1));
  if (!t1) throw new Error('table 1 absente');
  t1.x = Number(t1.x) + 20;
  const impact = await ownerRpc('vip_3d_plan_impact', { p_venue_id: VENUE, p_event_id: null, p_layout: layout });
  console.log('impact annoncé au club :', JSON.stringify(impact));
  await ownerRpc('vip_save_floor_plan', { p_venue_id: VENUE, p_event_id: null, p_layout: layout, p_background_image_url: row.background_image_url, p_expected_updated_at: row.updated_at });
  console.log('table 1 déplacée (+20 en x)');
  return check3d('après déplacement');
}

async function restore() {
  if (!fs.existsSync(ORIGINAL)) throw new Error(`plan d'origine introuvable (${ORIGINAL})`);
  const orig = JSON.parse(fs.readFileSync(ORIGINAL, 'utf8'));
  const [row] = await rest.get(`venue_floor_plans?venue_id=eq.${VENUE}&event_id=is.null&select=updated_at`);
  await ownerRpc('vip_save_floor_plan', { p_venue_id: VENUE, p_event_id: null, p_layout: orig.layout, p_background_image_url: orig.bg, p_expected_updated_at: row.updated_at });
  console.log(`plan remis à l'identique : empreinte ${planGeometryFingerprint(orig.layout)}`);
  await check3d('plan remis, avant réactivation');
  const r = await ownerRpc('vip_3d_reactivate', { p_venue_id: VENUE });
  console.log('vip_3d_reactivate :', JSON.stringify(r));
  fs.rmSync(ORIGINAL);
  return check3d('après réactivation');
}

const cmd = process.argv[2] ?? 'audit';
const run: Record<string, () => Promise<unknown>> = {
  audit, package: pkg, deliver, example, states, cut, restore,
  cutcheck: async () => { await check3d('avant'); await cut(); await restore(); },
  all: async () => { await audit(); await deliver(); await example(); await states(); },
};
if (!run[cmd]) { console.error(`commande inconnue : ${cmd}`); process.exit(2); }
await run[cmd]();
