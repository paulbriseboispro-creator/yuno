import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildPasswordSetup, staffRoleLabel, type Lang } from '../_shared/email-templates.ts';
import { SUBSCRIPTIONS_ENABLED } from '../_shared/venue-plan.ts';
import { demoPreviewGuard } from "../_shared/demo-guard.ts";
import { isSupportSessionToken, jwtSessionId } from "../_shared/support-session.ts";
import { checkManagerGrant, sanitizeManagerRights, TEAM_RIGHTS_CODES } from "../_shared/team-rights.ts";
import { handleAcceptEventDoor, handleStaffLoginCode } from "../_shared/event-door-staff.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const APP_URL = 'https://yunoapp.eu';

/** Corps JSON d'une requête — lu champ par champ, chaque valeur coercée à l'usage. */
type RequestBody = Record<string, unknown>;

// ─── Onboarding-link roles (shared with create/redeem branches) ──────────────
// This function also hosts the email-free "onboarding link" mechanism (create +
// redeem), folded in here as action branches because the Supabase edge-function
// cap forbids creating brand-new functions — updating an existing one is allowed.
const ALL_LINK_ROLES = ['owner', 'organizer', 'barman', 'bouncer', 'cloakroom', 'vip_host', 'manager', 'dj', 'promoter'];
const STAFF_ROLES = new Set(['barman', 'bouncer', 'cloakroom', 'vip_host', 'manager']);
const VENUE_ONLY_STAFF = new Set(['manager']);
// vip_host : serveur VIP d'un organisateur (org_staff, porte SQL is_event_vip_host), depuis le 08/12.
const ORG_STAFF_ROLES = new Set(['barman', 'bouncer', 'cloakroom', 'vip_host']);
const SUPERADMIN_ROLES = new Set(['owner', 'organizer']);
const REDIRECTS: Record<string, string> = {
  owner: '/owner', organizer: '/organizer-app', dj: '/dj', promoter: '/promoter',
  // Staff de nuit : droit sur son écran (plus de code PIN depuis le 27/10).
  barman: '/barman', bouncer: '/bouncer', cloakroom: '/cloakroom', vip_host: '/vip-host', manager: '/manager',
};

// ─── Demo preview links (folded in — see header note on the edge-fn cap) ─────
// Type de compte démo → email démo. Le mot de passe partagé des comptes démo vit en
// secret edge (DEMO_ACCOUNT_PASSWORD), JAMAIS embarqué côté client de preview.
const DEMO_EMAIL_BY_ACCOUNT: Record<string, string> = {
  owner: 'owner@womber.fr', organizer: 'organizer@womber.fr', bde: 'bde@womber.fr', crm: 'crm@womber.fr',
  promoter: 'promoter@womber.fr', agency: 'agency@womber.fr', dj: 'dj@womber.fr',
  affiliate: 'affiliate@womber.fr', bouncer: 'bouncer@womber.fr', barman: 'barman@womber.fr',
  cloakroom: 'cloakroom@womber.fr', vip_host: 'viphost@womber.fr', manager: 'manager@womber.fr',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function slugify(input: string): string {
  return (input || 'org')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '')
    .slice(0, 40) || 'org';
}

function randomCode(len = 4): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}

async function uniquePromoCode(
  supabase: SupabaseClient, base: string,
  scope: { venue_id?: string | null; organizer_user_id?: string | null },
): Promise<string> {
  const root = slugify(base).replace(/-/g, '').toUpperCase().slice(0, 8) || 'PROMO';
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = `${root}${randomCode(attempt < 4 ? 4 : 6)}`;
    let q = supabase.from('promoters').select('id').eq('promo_code', candidate);
    q = scope.venue_id ? q.eq('venue_id', scope.venue_id) : q.eq('organizer_user_id', scope.organizer_user_id!);
    const { data } = await q.limit(1);
    if (!data || data.length === 0) return candidate;
  }
  return `PROMO${randomCode(8)}`;
}

async function uniqueOrgSlug(supabase: SupabaseClient, display: string): Promise<string> {
  const base = slugify(display);
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = attempt === 0 ? base : `${base}-${randomCode(3).toLowerCase()}`;
    const { data } = await supabase.from('organizer_profiles').select('user_id').eq('slug', candidate).limit(1);
    if (!data || data.length === 0) return candidate;
  }
  return `${base}-${randomCode(4).toLowerCase()}`;
}

// ─── Branch: create an onboarding link (authenticated) ───────────────────────
/**
 * Email → id du compte auth VIVANT, ou null.
 *
 * Ne JAMAIS chercher un destinataire avec `profiles.eq('email').limit(1)` : sur
 * un email en doublon (profils orphelins hérités des suppressions douces, cf.
 * docs/ORPHAN_PROFILES.md) PostgREST rend la ligne en ordre physique, et c'est
 * souvent l'ORPHELIN — un profil sans ligne auth.users. Les upserts qui suivent
 * pointent une FK vers auth.users : ils échouent en 23503 et l'invitation
 * finissait « acceptée » sans qu'aucun rôle ne soit posé.
 */
async function liveAuthUserIdForEmail(supabase: SupabaseClient, email: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('auth_user_id_for_email', { _email: email });
  if (error) {
    console.error('auth_user_id_for_email failed:', error.message);
    return null;
  }
  return (data as string | null) ?? null;
}

async function handleCreateOnboardingLink(req: Request, supabase: SupabaseClient, body: RequestBody): Promise<Response> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Unauthorized' }, 401);
  const { data: { user }, error: authError } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
  if (authError || !user) return json({ error: 'Unauthorized' }, 401);

  const role = String(body.role ?? '');
  const venue_id: string | null = body.venue_id ? String(body.venue_id) : null;
  const organizer_user_id: string | null = body.organizer_user_id ? String(body.organizer_user_id) : null;
  const label: string | null = body.label ? String(body.label).trim().slice(0, 120) : null;
  const config: Record<string, unknown> = (body.config && typeof body.config === 'object') ? body.config as Record<string, unknown> : {};
  let max_uses: number | null =
    body.max_uses === null || body.max_uses === undefined ? null : Math.max(1, parseInt(String(body.max_uses), 10) || 1);
  const expires_in_days = Math.min(365, Math.max(1, parseInt(String(body.expires_in_days ?? 14), 10) || 14));

  if (!ALL_LINK_ROLES.includes(role)) return json({ error: 'Invalid role' }, 400);
  if (venue_id && organizer_user_id) return json({ error: 'A link cannot carry both a venue and an organizer scope' }, 400);

  if (role === 'owner') {
    if (!venue_id) return json({ error: 'Owner links require a venue_id' }, 400);
    max_uses = 1; // ownership transfer must never be reusable.
  } else if (role === 'organizer') {
    if (venue_id || organizer_user_id) return json({ error: 'Organizer links are platform-level (no scope)' }, 400);
  } else {
    if (!venue_id && !organizer_user_id) return json({ error: 'A venue_id or organizer_user_id is required' }, 400);
    if (VENUE_ONLY_STAFF.has(role) && !venue_id) return json({ error: 'This role is only available for clubs' }, 400);
    if (organizer_user_id && STAFF_ROLES.has(role) && !ORG_STAFF_ROLES.has(role)) {
      return json({ error: 'This role is not available for organizers' }, 400);
    }
  }

  // Authorization: super admin (role 'admin' or the demo owner) for owner/organizer;
  // venue owner / staff-manager for venue scope; organizer / org admin for org scope.
  const { data: adminRole } = await supabase
    .from('user_roles').select('user_id').eq('user_id', user.id).eq('role', 'admin').limit(1);
  // Super-admin is the DB 'admin' role ONLY. A hardcoded email backdoor here (the
  // shared demo account) would have let anyone logged into it mint owner links for
  // ANY venue_id — i.e. transfer club ownership. Removed.
  const isSuperAdmin = (adminRole && adminRole.length > 0);

  if (SUPERADMIN_ROLES.has(role)) {
    if (!isSuperAdmin) return json({ error: 'Only administrators can generate this link' }, 403);
  } else if (venue_id) {
    let allowed = isSuperAdmin;
    if (!allowed) {
      const { data: hasOwnerRole } = await supabase.rpc('has_role', { _user_id: user.id, _role: 'owner' });
      if (hasOwnerRole) {
        const { data: ownsVenue } = await supabase.rpc('is_venue_owner', { _user_id: user.id, _venue_id: venue_id });
        allowed = !!ownsVenue;
      }
    }
    if (!allowed) {
      const { data: canManage } = await supabase.rpc('manager_has_permission', {
        _user_id: user.id, _venue_id: venue_id, _permission: 'staff',
      });
      allowed = !!canManage;
    }
    if (!allowed) return json({ error: 'You are not allowed to invite for this club' }, 403);
  } else if (organizer_user_id) {
    let allowed = isSuperAdmin || organizer_user_id === user.id;
    if (!allowed) {
      const { data: isAdmin } = await supabase.rpc('is_org_team_member', {
        _user_id: user.id, _organizer_user_id: organizer_user_id, _min_role: 'admin',
      });
      allowed = !!isAdmin;
    }
    if (!allowed) return json({ error: 'You are not allowed to invite for this organizer' }, 403);
  }

  // Lien de manager : droits `can_…` seulement, jamais créé en accès assisté, et
  // un manager ne donne que les droits qu'il a lui-même sur ce club.
  if (role === 'manager') {
    if (await isSupportSessionToken(supabase, authHeader.replace('Bearer ', ''))) {
      return json({ error: 'Pendant un accès assisté, Yuno ne peut pas inviter un manager.', code: TEAM_RIGHTS_CODES.supportForbidden }, 403);
    }
    const rights = sanitizeManagerRights(config.manager_permissions);
    if (Object.keys(rights).length) config.manager_permissions = rights; else delete config.manager_permissions;
    const check = await checkManagerGrant(supabase, { authorId: user.id, venueId: venue_id!, targetUserId: null, next: rights });
    if (!check.ok) {
      return json({
        error: 'Vous ne pouvez donner que des droits que vous avez vous-même sur ce club.',
        code: check.code, rights: check.keys, reason: check.reason,
      }, 403);
    }
  }

  const expires_at = new Date(Date.now() + expires_in_days * 86400_000).toISOString();
  const { data: link, error: insertError } = await supabase
    .from('onboarding_links')
    .insert({ role, venue_id, organizer_user_id, config, label, created_by: user.id, max_uses, expires_at })
    .select('token, role, max_uses, expires_at, id')
    .single();

  if (insertError || !link) {
    console.error('create onboarding link insert error:', insertError);
    return json({ error: insertError?.message ?? 'Could not create link' }, 400);
  }

  return json({
    success: true, id: link.id, token: link.token,
    url: `${APP_URL}/join?token=${link.token}`,
    role: link.role, max_uses: link.max_uses, expires_at: link.expires_at,
  });
}

// ─── Who may issue which link — re-checked at REDEMPTION ──────────────────────
// Mirror of the create branch (and of SQL onboarding_link_issuer_allowed,
// migration 20260924130000). Until that migration, any logged-in user could
// write onboarding_links straight through PostgREST (e.g. an owner link for
// ANY club, then redeem it = club takeover). Rows written that way may still
// exist: never grant anything from a link its creator had no right to issue.
async function linkIssuerAllowed(
  supabase: SupabaseClient,
  link: { role: string; venue_id: string | null; organizer_user_id: string | null; created_by: string | null },
): Promise<boolean> {
  const issuer = link.created_by;
  if (!issuer) return false;
  const { data: adminRole } = await supabase
    .from('user_roles').select('user_id').eq('user_id', issuer).eq('role', 'admin').limit(1);
  if (adminRole && adminRole.length > 0) return true;
  if (SUPERADMIN_ROLES.has(link.role)) return false;
  if (link.venue_id) {
    const { data: venue } = await supabase.from('venues').select('owner_id').eq('id', link.venue_id).maybeSingle();
    if (venue?.owner_id === issuer) return true;
    const { data: canManage } = await supabase.rpc('manager_has_permission', {
      _user_id: issuer, _venue_id: link.venue_id, _permission: 'staff',
    });
    return !!canManage;
  }
  if (link.organizer_user_id) {
    if (link.organizer_user_id === issuer) return true;
    const { data: isAdmin } = await supabase.rpc('is_org_team_member', {
      _user_id: issuer, _organizer_user_id: link.organizer_user_id, _min_role: 'admin',
    });
    return !!isAdmin;
  }
  return false;
}

// ─── Branch: redeem an onboarding link (public, account created inline) ───────
/** Colonnes d'image qui départagent les profils DJ existants d'un compte. */
interface DjImageRank { cover_image_url?: string | null; profile_image_url?: string | null }

async function handleRedeemOnboardingLink(req: Request, supabase: SupabaseClient, body: RequestBody): Promise<Response> {
  const token = String(body.token ?? '');
  const email = String(body.email ?? '').toLowerCase().trim();
  const password = String(body.password ?? '');
  const first_name = body.first_name ? String(body.first_name).trim() : null;
  const last_name = body.last_name ? String(body.last_name).trim() : null;
  const stage_name = body.stage_name ? String(body.stage_name).trim() : null;

  if (!token) return json({ error: 'Token requis' }, 400);

  const { data: link, error: linkError } = await supabase
    .from('onboarding_links').select('*').eq('token', token).single();
  if (linkError || !link) return json({ error: 'Lien introuvable', code: 'not_found' }, 404);
  if (!link.is_active || link.revoked_at) return json({ error: 'Ce lien a été désactivé', code: 'revoked' }, 400);
  if (new Date(link.expires_at) < new Date()) return json({ error: 'Ce lien a expiré', code: 'expired' }, 400);

  // Fail closed: an illegitimate link is revoked on the spot, nothing is granted
  // and no account is created from it.
  if (!(await linkIssuerAllowed(supabase, link))) {
    console.error('onboarding link refused: issuer not allowed', { link_id: link.id, role: link.role, created_by: link.created_by });
    await supabase.from('onboarding_links')
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq('id', link.id);
    return json({ error: 'Ce lien a été désactivé', code: 'revoked' }, 403);
  }

  const cfg: Record<string, unknown> = link.config || {};
  const role: string = link.role;
  const venueId: string | null = link.venue_id;
  const orgId: string | null = link.organizer_user_id;
  const isOrgScope = !!orgId && !venueId;

  // Resolve the user (session, or create a fresh account).
  const authHeader = req.headers.get('Authorization');
  let userId: string | null = null;
  let userEmail = email;
  let accountCreated = false;

  if (authHeader) {
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
    if (user) { userId = user.id; userEmail = (user.email ?? email).toLowerCase(); }
  }

  if (!userId) {
    if (!email) return json({ error: 'Email requis', code: 'need_email' }, 400);
    // The link's email is untrusted, so never auto-grant onto an existing account.
    // Existence se juge sur auth.users : un profil orphelin resté derrière une
    // suppression douce bloquait une inscription légitime sur ce même email.
    if (await liveAuthUserIdForEmail(supabase, email)) {
      return json({ error: 'Un compte existe déjà pour cet email. Connecte-toi puis rouvre le lien.', code: 'account_exists' }, 409);
    }
    // No account at this email yet → the frontend now reveals a password field.
    // (First submit carries email only; second submit carries email + password.)
    if (!password) return json({ success: false, code: 'need_password', account_exists: false }, 200);
    if (password.length < 6) return json({ error: 'Mot de passe trop court (min. 6 caractères)', code: 'weak_password' }, 400);
    const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { first_name: first_name || '', last_name: last_name || '' },
    });
    if (createError || !newUser.user) {
      console.error('redeem onboarding link create user error:', createError);
      if (String(createError?.message ?? '').toLowerCase().includes('already')) {
        return json({ error: 'Un compte existe déjà pour cet email. Connecte-toi puis rouvre le lien.', code: 'account_exists' }, 409);
      }
      return json({ error: 'Erreur lors de la création du compte' }, 500);
    }
    userId = newUser.user.id;
    userEmail = email;
    accountCreated = true;
    if (first_name || last_name) await supabase.from('profiles').update({ first_name, last_name }).eq('id', userId);
  }

  if (!userId) return json({ error: 'Impossible de résoudre le compte' }, 500);

  // Idempotency: already redeemed?
  const { data: priorRedemption } = await supabase
    .from('onboarding_link_redemptions').select('id').eq('link_id', link.id).eq('user_id', userId).limit(1);
  if (priorRedemption && priorRedemption.length > 0) {
    return json({
      success: true, already_redeemed: true, role, account_created: accountCreated,
      redirect: REDIRECTS[role] ?? '/', message: 'Tu as déjà rejoint via ce lien.',
    });
  }

  if (link.max_uses != null && link.used_count >= link.max_uses) {
    return json({ error: 'Ce lien a atteint sa limite', code: 'full' }, 400);
  }

  // Per-role grant (idempotent). Mirrors the accept-* functions.
  if (STAFF_ROLES.has(role)) {
    // Un manager n'existe que dans un club ; ses droits se revérifient contre
    // l'auteur du lien (il peut en avoir perdu, un manager ne s'accorde rien par
    // son propre lien, et au moins un droit). Tout est jugé AVANT d'écrire.
    let rights: Record<string, boolean> | null = null;
    if (role === 'manager') {
      if (!venueId) return json({ error: 'Un manager n\'existe que dans un club.', code: 'manager_requires_club' }, 400);
      rights = sanitizeManagerRights(cfg.manager_permissions);
      const check = await checkManagerGrant(supabase, {
        authorId: String(link.created_by), venueId, targetUserId: userId, next: rights,
      });
      if (!check.ok) return json({ error: 'Ce lien donne des droits que son auteur n\'a plus.', code: check.code }, 403);
    }
    // Ordre : d'abord la portée (poste d'organisation, ou club + droits), le rôle
    // global en DERNIER : un échec en route n'accorde jamais le rôle seul.
    if (isOrgScope) {
      const { error: orgErr } = await supabase.from('org_staff').upsert({
        organizer_user_id: orgId, user_id: userId, email: userEmail,
        display_name: [first_name, last_name].filter(Boolean).join(' ') || null,
        role, invitation_status: 'accepted',
      }, { onConflict: 'organizer_user_id,email,role' });
      if (orgErr) return json({ error: 'Erreur lors de l\'enregistrement', code: 'link_failed' }, 500);
    } else {
      const { error: bindErr } = await supabase.from('profiles').update({ venue_id: venueId }).eq('id', userId);
      if (bindErr) return json({ error: 'Erreur lors de l\'enregistrement', code: 'link_failed' }, 500);
      if (rights) {
        const { error: mpErr } = await supabase.from('manager_permissions').upsert(
          { ...rights, user_id: userId, venue_id: venueId },
          { onConflict: 'user_id,venue_id' },
        );
        if (mpErr) return json({ error: 'Erreur lors de l\'enregistrement', code: 'link_failed' }, 500);
      }
    }
    // Serveur VIP d'un organisateur : le poste org_staff SEUL. Le rôle global `vip_host` ouvrirait le club inscrit sur
    // le profil de la personne (portes club : has_role + profiles.venue_id). Revue S1 bis, I1.
    if (!(isOrgScope && role === 'vip_host')) {
      const { error: roleErr } = await supabase.from('user_roles')
        .upsert({ user_id: userId, role, email: userEmail }, { onConflict: 'user_id,role' });
      if (roleErr) return json({ error: 'Erreur lors de l\'enregistrement', code: 'link_failed' }, 500);
    }
  } else if (role === 'dj') {
    await supabase.from('user_roles').upsert({ user_id: userId, role: 'dj', email: userEmail }, { onConflict: 'user_id,role' });
    let scopeQ = supabase.from('djs').select('id').eq('user_id', userId);
    scopeQ = isOrgScope ? scopeQ.eq('organizer_user_id', orgId) : scopeQ.eq('venue_id', venueId);
    const { data: alreadyLinked } = await scopeQ.limit(1);
    if (!alreadyLinked || alreadyLinked.length === 0) {
      const { data: existing } = await supabase.from('djs').select('*').eq('user_id', userId);
      const src = (existing ?? []).sort((a: DjImageRank, b: DjImageRank) =>
        ((b.cover_image_url ? 2 : 0) + (b.profile_image_url ? 1 : 0)) -
        ((a.cover_image_url ? 2 : 0) + (a.profile_image_url ? 1 : 0)))[0];
      const payload: Record<string, unknown> = src
        ? {
            user_id: userId, first_name: src.first_name, last_name: src.last_name, stage_name: src.stage_name,
            music_genres: src.music_genres || [], bio: src.bio, description: src.description,
            instagram_url: src.instagram_url, tiktok_url: src.tiktok_url, soundcloud_url: src.soundcloud_url,
            spotify_url: src.spotify_url, youtube_url: src.youtube_url, whatsapp_number: src.whatsapp_number,
            city: src.city, country: src.country, profile_image_url: src.profile_image_url,
            cover_image_url: src.cover_image_url, is_verified: src.is_verified, is_active: true,
          }
        : {
            user_id: userId, first_name, last_name,
            stage_name: stage_name || [first_name, last_name].filter(Boolean).join(' ') || 'DJ',
            music_genres: [], is_active: true,
          };
      if (isOrgScope) payload.organizer_user_id = orgId; else payload.venue_id = venueId;
      const { error: djErr } = await supabase.from('djs').insert(payload);
      if (djErr) { console.error('dj insert error', djErr); return json({ error: 'Erreur création profil DJ' }, 500); }
    }
  } else if (role === 'promoter') {
    await supabase.from('user_roles').upsert({ user_id: userId, role: 'promoter', email: userEmail }, { onConflict: 'user_id,role' });
    let scopeQ = supabase.from('promoters').select('id').eq('user_id', userId);
    scopeQ = isOrgScope ? scopeQ.eq('organizer_user_id', orgId) : scopeQ.eq('venue_id', venueId);
    const { data: alreadyPromoter } = await scopeQ.limit(1);
    if (!alreadyPromoter || alreadyPromoter.length === 0) {
      const { data: prof } = await supabase.from('profiles').select('first_name, last_name, phone').eq('id', userId).single();
      const nameForCode = stage_name || prof?.first_name || first_name || 'promo';
      const promo_code = await uniquePromoCode(supabase, nameForCode, { venue_id: venueId, organizer_user_id: orgId });
      const promoterData: Record<string, unknown> = {
        user_id: userId, promo_code,
        first_name: prof?.first_name ?? first_name, last_name: prof?.last_name ?? last_name, phone: prof?.phone ?? null,
        ticket_commission_type: cfg.ticket_commission_type || 'percentage',
        ticket_commission_value: cfg.ticket_commission_value ?? 0,
        table_commission_type: cfg.table_commission_type || 'percentage',
        table_commission_value: cfg.table_commission_value ?? 0,
        is_active: true,
      };
      if (isOrgScope) promoterData.organizer_user_id = orgId; else promoterData.venue_id = venueId;
      const { error: pErr } = await supabase.from('promoters').insert(promoterData);
      if (pErr) { console.error('promoter insert error', pErr); return json({ error: 'Erreur création profil promoteur' }, 500); }
    }
  } else if (role === 'organizer') {
    const orgName = String(cfg.organization_name || [first_name, last_name].filter(Boolean).join(' ') || 'Organisation');
    await supabase.from('profiles').update({ profile_type: 'organizer', organization_name: orgName }).eq('id', userId);
    const { data: existingOrg } = await supabase.from('organizer_profiles').select('user_id').eq('user_id', userId).limit(1);
    if (!existingOrg || existingOrg.length === 0) {
      const slug = await uniqueOrgSlug(supabase, orgName);
      await supabase.from('organizer_profiles').upsert({ user_id: userId, display_name: orgName, slug }, { onConflict: 'user_id' });
    }
    await supabase.from('user_roles').upsert({ user_id: userId, role: 'organizer', email: userEmail }, { onConflict: 'user_id,role' });
  } else if (role === 'owner') {
    await supabase.from('user_roles').upsert({ user_id: userId, role: 'owner', email: userEmail }, { onConflict: 'user_id,role' });
    await supabase.from('venues').update({ owner_id: userId }).eq('id', venueId);
    await supabase.from('profiles').update({ venue_id: venueId }).eq('id', userId);
  } else {
    return json({ error: 'Rôle non pris en charge' }, 400);
  }

  await supabase.from('onboarding_link_redemptions').insert({ link_id: link.id, user_id: userId, role });
  const newCount = (link.used_count ?? 0) + 1;
  const deactivate = role === 'owner' || (link.max_uses != null && newCount >= link.max_uses);
  await supabase.from('onboarding_links')
    .update({ used_count: newCount, ...(deactivate ? { is_active: false } : {}) })
    .eq('id', link.id);

  return json({
    success: true, role, account_created: accountCreated,
    redirect: REDIRECTS[role] ?? '/', email: userEmail,
    message: accountCreated ? 'Compte créé et profil activé !' : 'Profil activé !',
  });
}

// ─── Branch: redeem a demo preview link (anonymous, password-gated) ──────────
// Vérifie le mot de passe côté base (RPC SECURITY DEFINER service-role), puis mint
// une session pour le compte démo ciblé et renvoie ses tokens. Le mot de passe démo
// ne quitte jamais le serveur ; la lecture seule est imposée côté client.
/**
 * Décrit une invitation staff à partir de son SEUL token (service_role).
 *
 * La page d'acceptation lisait `staff_invitations` directement avec la clé anon.
 * Or cette table n'a aucune policy anon — et la policy `authenticated` exige que
 * l'email du profil connecté soit celui de l'invitation. Résultat : quelqu'un qui
 * ouvre le lien depuis sa boîte mail sans être connecté (le cas NORMAL), ou
 * connecté sur un autre compte, ne lisait RIEN et tombait sur une page BLANCHE
 * (`return null` en fin de composant). Le token est la pièce d'identité du lien :
 * c'est le serveur qui le lit, pas la RLS de quelqu'un qui n'est pas encore
 * l'employé.
 */
async function handleDescribeInvitation(supabase: SupabaseClient, body: RequestBody): Promise<Response> {
  const token = String(body.token ?? '');
  if (!token) return json({ error: 'Token requis' }, 400);

  const { data: invitation, error } = await supabase
    .from('staff_invitations')
    .select('email, role, status, expires_at, display_name, venue_id, organizer_user_id, venues(name)')
    .eq('token', token)
    .maybeSingle();

  if (error || !invitation) return json({ error: 'Invitation non trouvée', code: 'not_found' }, 404);

  let inviterName: string | null = (invitation.venues as { name?: string } | null)?.name ?? null;
  if (!inviterName && invitation.organizer_user_id) {
    const { data: orgProfile } = await supabase
      .from('organizer_profiles').select('display_name')
      .eq('user_id', invitation.organizer_user_id).maybeSingle();
    inviterName = orgProfile?.display_name ?? null;
  }

  const expired = new Date(invitation.expires_at) < new Date();
  return json({
    email: invitation.email,
    inviter_name: inviterName || 'Yuno',
    role: invitation.role,
    display_name: invitation.display_name ?? null,
    status: expired && invitation.status === 'pending' ? 'expired' : invitation.status,
    // « Faut-il créer un compte ? » se juge sur auth.users, jamais sur profiles :
    // un profil orphelin faisait répondre « compte existant » sur un email qui
    // n'en a plus, et la RLS anon faisait répondre « aucun compte » pour tous.
    requires_account_creation: !(await liveAuthUserIdForEmail(supabase, invitation.email)),
  });
}

/**
 * Enregistre la session qu'on s'apprête à remettre au prospect comme session
 * d'APERÇU (migration 20260927160000) : c'est ce qui la rend lecture seule
 * côté serveur. Fail-closed : si l'enregistrement échoue, la session est
 * révoquée et le lien répond une erreur — une session d'aperçu non marquée
 * aurait tous les droits du compte démo.
 */
async function lockPreviewSession(
  supabase: SupabaseClient,
  session: { access_token: string; user: { id: string } },
  token: string,
): Promise<boolean> {
  const sid = jwtSessionId(session.access_token);
  if (sid) {
    const { error } = await supabase.rpc('register_demo_preview_session', {
      p_session_id: sid, p_user_id: session.user.id, p_token: token, p_origin: 'redeem',
    });
    if (!error) return true;
  }
  try { await supabase.auth.admin.signOut(session.access_token, 'local'); } catch { /* best effort */ }
  return false;
}

async function handleRedeemDemoPreviewLink(supabase: SupabaseClient, body: RequestBody): Promise<Response> {
  const token = String(body?.token ?? '').trim();
  const password = String(body?.password ?? '');
  if (!token || !password) return json({ error: 'Missing token or password', code: 'bad_request' }, 400);

  // 1) Vérification serveur (hash bcrypt jamais exposé, compteur anti brute-force).
  const { data: rows, error: verifyError } = await supabase.rpc('verify_demo_preview_password', {
    p_token: token, p_password: password,
  });
  if (verifyError) return json({ error: 'verify_failed', code: 'server_error' }, 500);
  const v = Array.isArray(rows) ? rows[0] : rows;
  // Échecs "métier" (mauvais mdp / lien invalide) → 200 + {success:false, code} pour que
  // supabase-js expose le code côté client (il ne parse pas le body sur un statut non-2xx).
  if (!v?.ok) {
    return json({ success: false, code: String(v?.reason ?? 'invalid') }, 200);
  }

  const targets: string[] = Array.isArray(v.target_accounts) ? v.target_accounts.map(String) : [];
  const language = String(v.language ?? 'en');

  // ─── Lien VITRINE : session lecture seule dans le compte fantôme ───────────
  // Triple verrou (voir migration 20260826100000) : le compte à minter est
  // résolu par le MARQUEUR showcase_shadow_owner_id, jamais par owner_id, et
  // doit encore être le propriétaire. Après réclamation, le lien est mort même
  // s'il avait survécu à la révocation du handoff.
  if (v.venue_id) {
    const { data: venue } = await supabase
      .from('venues')
      .select('id, name, slug, owner_id, showcase_shadow_owner_id')
      .eq('id', String(v.venue_id))
      .maybeSingle();
    if (!venue?.showcase_shadow_owner_id || venue.owner_id !== venue.showcase_shadow_owner_id) {
      return json({ success: false, code: 'claimed' }, 200);
    }

    const { data: shadow, error: shadowError } = await supabase.auth.admin.getUserById(venue.showcase_shadow_owner_id);
    if (shadowError || !shadow?.user?.email) return json({ error: 'shadow_not_found', code: 'server_error' }, 500);

    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const url = Deno.env.get('SUPABASE_URL');
    if (!anonKey || !url) return json({ error: 'not_configured', code: 'server_error' }, 500);

    // Mint sans mot de passe : magiclink admin → hashed_token → verifyOtp côté
    // serveur (même mécanique qu'admin-account-recovery / open-support-session).
    const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
      type: 'magiclink', email: shadow.user.email,
    });
    if (linkError || !linkData?.properties?.hashed_token) return json({ error: 'mint_link_failed', code: 'server_error' }, 500);

    const anonClient = createClient(url, anonKey);
    const { data: verified, error: verifyOtpError } = await anonClient.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token, type: 'magiclink',
    });
    if (verifyOtpError || !verified?.session) return json({ error: 'mint_session_failed', code: 'server_error' }, 500);
    if (!(await lockPreviewSession(supabase, verified.session, token))) {
      return json({ error: 'preview_lock_failed', code: 'server_error' }, 500);
    }

    return json({
      success: true,
      showcase: true,
      target: 'venue',
      venue: { id: venue.id, slug: venue.slug || venue.id, name: venue.name },
      target_accounts: ['owner'],
      language,
      access_token: verified.session.access_token,
      refresh_token: verified.session.refresh_token,
    });
  }

  // ─── Lien VITRINE ORGANISATEUR : même mécanique, marqueur organizer_profiles.
  // Après réclamation, le profil a changé de porteur (handoff) : le fantôme du
  // lien n'a plus de profil vitrine → 'claimed'. Un lien mort ne peut jamais
  // minter la session du vrai client.
  if (v.organizer_user_id) {
    const { data: orgProfile } = await supabase
      .from('organizer_profiles')
      .select('user_id, display_name, slug, is_showcase_shadow')
      .eq('user_id', String(v.organizer_user_id))
      .maybeSingle();
    if (!orgProfile?.is_showcase_shadow) {
      return json({ success: false, code: 'claimed' }, 200);
    }

    const { data: shadow, error: shadowError } = await supabase.auth.admin.getUserById(orgProfile.user_id);
    if (shadowError || !shadow?.user?.email) return json({ error: 'shadow_not_found', code: 'server_error' }, 500);

    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const url = Deno.env.get('SUPABASE_URL');
    if (!anonKey || !url) return json({ error: 'not_configured', code: 'server_error' }, 500);

    const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
      type: 'magiclink', email: shadow.user.email,
    });
    if (linkError || !linkData?.properties?.hashed_token) return json({ error: 'mint_link_failed', code: 'server_error' }, 500);

    const anonClient = createClient(url, anonKey);
    const { data: verified, error: verifyOtpError } = await anonClient.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token, type: 'magiclink',
    });
    if (verifyOtpError || !verified?.session) return json({ error: 'mint_session_failed', code: 'server_error' }, 500);
    if (!(await lockPreviewSession(supabase, verified.session, token))) {
      return json({ error: 'preview_lock_failed', code: 'server_error' }, 500);
    }

    return json({
      success: true,
      showcase: true,
      target: 'organizer',
      organizer: { user_id: orgProfile.user_id, slug: orgProfile.slug ?? '', name: orgProfile.display_name },
      target_accounts: ['organizer'],
      language,
      access_token: verified.session.access_token,
      refresh_token: verified.session.refresh_token,
    });
  }

  const primary = targets[0];
  const email = DEMO_EMAIL_BY_ACCOUNT[primary];
  if (!email) return json({ error: 'unknown_account', code: 'server_error' }, 500);

  // 2) Mint une session pour le compte démo existant. Le mot de passe démo partagé
  //    ne vit plus QUE dans les secrets edge (sorti du bundle ET du code — même
  //    source que demo-login, une rotation = un seul secret à poser).
  const demoPassword = Deno.env.get('DEMO_LOGIN_PASSWORD') ?? Deno.env.get('DEMO_ACCOUNT_PASSWORD');
  if (!demoPassword) return json({ error: 'not_configured', code: 'server_error' }, 500);
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY'); // auto-injecté par Supabase
  const url = Deno.env.get('SUPABASE_URL');
  if (!anonKey || !url) return json({ error: 'not_configured', code: 'server_error' }, 500);

  const authClient = createClient(url, anonKey);
  const { data: signIn, error: signError } = await authClient.auth.signInWithPassword({
    email, password: demoPassword,
  });
  if (signError || !signIn?.session) return json({ error: 'signin_failed', code: 'server_error' }, 500);
  if (!(await lockPreviewSession(supabase, signIn.session, token))) {
    return json({ error: 'preview_lock_failed', code: 'server_error' }, 500);
  }

  // 3) Compte préparé par le super admin (migration 20260926120000) : la démo
  //    porte la barre « Crée le compte de <orga> ». La clé du brouillon et
  //    l'email pré-rempli ne sortent qu'ICI, après le mot de passe du lien.
  //    Une panne de cette lecture ne coûte jamais l'entrée dans la démo.
  let signup: unknown = null;
  try {
    const { data: su } = await supabase.rpc('demo_preview_link_signup', { p_token: token });
    if (su && typeof su === 'object') signup = su;
  } catch { /* démo sans barre de création, jamais sans démo */ }

  // 4) Démo Yuno CRM (migration 20261019420000) : où mène « Créer mon
  //    compte » — l'invitation liée à cet accès si elle vaut encore, sinon
  //    l'inscription. Même règle : une panne ne coûte jamais la démo.
  let cta: unknown = null;
  if (targets.includes('crm')) {
    try {
      const { data: c } = await supabase.rpc('crm_demo_link_cta', { p_token: token });
      if (c && typeof c === 'object') cta = c;
    } catch { /* démo sans bouton d'inscription, jamais sans démo */ }
  }

  return json({
    success: true,
    target_accounts: targets,
    language,
    access_token: signIn.session.access_token,
    refresh_token: signIn.session.refresh_token,
    signup,
    cta,
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const body = await req.json();

    // Lien démo : seul le redeem du lien lui-même passe. Toute autre action
    // (liens d'onboarding, acceptation d'invitation) est une écriture.
    if (body?.action !== 'redeem_demo_preview_link') {
      const demoRefusal = await demoPreviewGuard(req, corsHeaders);
      if (demoRefusal) return demoRefusal;
    }

    // Onboarding-link mechanism (folded in — see header note on the edge-fn cap).
    if (body?.action === 'create_onboarding_link') return await handleCreateOnboardingLink(req, supabase, body);
    if (body?.action === 'redeem_onboarding_link') return await handleRedeemOnboardingLink(req, supabase, body);

    // Demo preview links (folded in — same edge-fn cap reason).
    if (body?.action === 'redeem_demo_preview_link') return await handleRedeemDemoPreviewLink(supabase, body);

    // Lecture seule d'une invitation par son token (la page d'acceptation).
    if (body?.action === 'describe_invitation') return await handleDescribeInvitation(supabase, body);

    // Staff de porte d'UNE soirée (staff du club invité, event_door_staff).
    if (body?.action === 'accept_event_door') return await handleAcceptEventDoor(req, supabase, body, corsHeaders);
    // Code de connexion à Yuno Pro pour le staff de nuit (sans mot de passe).
    if (body?.action === 'staff_login_code') return await handleStaffLoginCode(supabase, body, corsHeaders);

    // ─── Default behavior: accept an email-based staff invitation ────────────
    const { token, first_name, last_name } = body;
    if (!token) {
      return new Response(JSON.stringify({ error: 'Token requis' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Load invitation (venue or organizer scope).
    const { data: invitation, error: inviteError } = await supabase
      .from('staff_invitations')
      .select('*, venues(name)')
      .eq('token', token)
      .single();

    if (inviteError || !invitation) {
      return new Response(JSON.stringify({ error: 'Invitation non trouvée' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const isOrganizerScope = !!invitation.organizer_user_id && !invitation.venue_id;

    if (invitation.status !== 'pending') {
      return new Response(JSON.stringify({ error: 'Cette invitation a déjà été utilisée' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (new Date(invitation.expires_at) < new Date()) {
      await supabase.from('staff_invitations').update({ status: 'expired' }).eq('id', invitation.id);
      return new Response(JSON.stringify({ error: 'Cette invitation a expiré' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Un manager n'existe que dans un club : jamais d'écriture pour une invitation
    // de « manager » d'organisation (elle posait le rôle global avant d'échouer).
    if (invitation.role === 'manager' && (isOrganizerScope || !invitation.venue_id)) {
      await supabase.from('staff_invitations').update({ status: 'revoked' }).eq('id', invitation.id);
      return new Response(JSON.stringify({
        error: "Cette invitation n'est pas valable : un manager n'existe que dans un club.",
        code: 'manager_requires_club',
      }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    let organizerDisplayName: string | null = null;
    if (isOrganizerScope) {
      const { data: orgProfile } = await supabase
        .from('organizer_profiles').select('display_name')
        .eq('user_id', invitation.organizer_user_id).maybeSingle();
      organizerDisplayName = orgProfile?.display_name || 'Organisation';
    }

    // Resolve / create the user.
    const authHeader = req.headers.get('Authorization');
    let userId: string | null = null;
    let userEmail: string = invitation.email;
    let accountCreated = false;
    let passwordResetSent = false;

    if (authHeader) {
      const userToken = authHeader.replace('Bearer ', '');
      const { data: { user } } = await supabase.auth.getUser(userToken);
      if (user) {
        const { data: profile } = await supabase.from('profiles').select('email').eq('id', user.id).single();
        if (profile && profile.email.toLowerCase() === invitation.email.toLowerCase()) {
          userId = user.id;
          userEmail = profile.email;
        } else if (profile) {
          // La personne est connectée sur un AUTRE compte (très courant : le
          // compte client de tous les jours, ou un compte d'admin). Le refus nu
          // arrivait à l'écran en « Edge Function returned a non-2xx status
          // code » et la soirée était perdue. On nomme les deux emails pour que
          // la page propose la déconnexion.
          return new Response(JSON.stringify({
            error: `Vous êtes connecté avec ${profile.email}, mais cette invitation a été envoyée à ${invitation.email}.`,
            code: 'email_mismatch',
            invited_email: invitation.email,
            signed_in_email: profile.email,
          }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
      }
    }

    if (!userId) {
      const liveUserId = await liveAuthUserIdForEmail(supabase, invitation.email);

      if (liveUserId) {
        userId = liveUserId;
      } else {
        const tempPassword = crypto.randomUUID();
        const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
          email: invitation.email.toLowerCase(),
          password: tempPassword,
          email_confirm: true,
          user_metadata: { first_name: first_name || invitation.display_name || '', last_name: last_name || '' },
        });
        if (createError || !newUser.user) {
          console.error('Error creating user:', createError);
          return new Response(JSON.stringify({ error: 'Erreur lors de la création du compte' }), {
            status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        userId = newUser.user.id;
        accountCreated = true;

        if (first_name || last_name || invitation.display_name) {
          await supabase.from('profiles').update({
            first_name: first_name || invitation.display_name || null,
            last_name: last_name || null,
          }).eq('id', userId);
        }

        // Send the "set your password" email.
        const resendApiKey = Deno.env.get('RESEND_API_KEY');
        if (resendApiKey) {
          const appUrl = 'https://yunoapp.eu';
          const { data: resetData } = await supabase.auth.admin.generateLink({
            type: 'recovery',
            email: invitation.email.toLowerCase(),
            options: { redirectTo: `${appUrl}/auth` },
          });
          if (resetData?.properties?.action_link) {
            // Langue de la page d'acceptation (celle du téléphone de la
            // personne invitée), sinon celle de qui l'a invitée, sinon le
            // français. Le poste est traduit, jamais la clé brute « bouncer ».
            const asLang = (v: unknown): Lang | null => (v === 'fr' || v === 'en' || v === 'es' ? v : null);
            let lang: Lang | null = asLang(body.language);
            if (!lang && invitation.invited_by) {
              const { data: inviterPref } = await supabase
                .from('profiles').select('preferred_language').eq('id', invitation.invited_by).maybeSingle();
              lang = asLang(inviterPref?.preferred_language);
            }
            const mailLang: Lang = lang ?? 'fr';
            const mail = buildPasswordSetup({
              lang: mailLang,
              orgName: invitation.venues?.name ?? organizerDisplayName ?? undefined,
              roleLabel: invitation.role ? staffRoleLabel(invitation.role, mailLang) : undefined,
              staffRole: invitation.role ?? undefined,
              setupUrl: resetData.properties.action_link,
            });
            const res = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: { 'Authorization': `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                from: 'Yuno <contact@yunoapp.eu>',
                to: [invitation.email.toLowerCase()],
                subject: mail.subject,
                html: mail.html,
              }),
            });
            if (res.ok) {
              passwordResetSent = true;
            } else {
              const errBody = await res.text().catch(() => '');
              console.error('accept-staff-invitation password email send failed:', res.status, errBody);
            }
          }
        }
      }
    }

    if (!userId) {
      return new Response(JSON.stringify({ error: 'Impossible de créer le compte' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Defensive Core-plan staff cap (club scope). Primary enforcement lives in
    // invite-staff at invitation time; this backstops races where multiple pending
    // invitations outlive a plan that only allows 5 staff. Counts staff already
    // linked to the venue (excluding this accepting user).
    // Abonnement coupé (lancement) : cap levé pour tout le monde.
    if (SUBSCRIPTIONS_ENABLED && !isOrganizerScope && invitation.venue_id) {
      const { data: sub } = await supabase
        .from('venue_subscriptions').select('subscription_plan').eq('venue_id', invitation.venue_id).maybeSingle();
      if ((sub?.subscription_plan ?? 'core') === 'core') {
        const { data: venueProfiles } = await supabase
          .from('profiles').select('id').eq('venue_id', invitation.venue_id);
        const profileIds = (venueProfiles ?? []).map((p) => p.id).filter((id) => id !== userId);
        let activeStaff = 0;
        if (profileIds.length) {
          const { data: staffRoles } = await supabase
            .from('user_roles').select('user_id')
            .in('user_id', profileIds)
            .in('role', ['barman', 'bouncer', 'cloakroom', 'vip_host', 'manager']);
          activeStaff = new Set((staffRoles ?? []).map((r) => r.user_id)).size;
        }
        if (activeStaff >= 5) {
          return new Response(JSON.stringify({
            error: 'Le plan Core de ce club est limité à 5 membres du staff.',
            code: 'core_staff_limit',
          }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
      }
    }

    // ─── L'émetteur a-t-il encore le droit de donner ça ? ───────────────────
    // Comme linkIssuerAllowed pour les liens : une invitation de club se revérifie
    // contre son émetteur AU MOMENT de l'acceptation (il peut avoir perdu le droit
    // de gérer le staff, ou des droits qu'il a donnés), et un manager ne
    // s'accorde rien par sa propre invitation.
    if (!isOrganizerScope && invitation.venue_id) {
      const issuerOk = await linkIssuerAllowed(supabase, {
        role: invitation.role, venue_id: invitation.venue_id, organizer_user_id: null, created_by: invitation.invited_by,
      });
      const grant = issuerOk && invitation.role === 'manager'
        ? await checkManagerGrant(supabase, {
          authorId: invitation.invited_by, venueId: invitation.venue_id, targetUserId: userId,
          next: invitation.manager_permissions,
        })
        : { ok: issuerOk } as const;
      if (!grant.ok) {
        await supabase.from('staff_invitations').update({ status: 'revoked' }).eq('id', invitation.id);
        return new Response(JSON.stringify({
          error: "Cette invitation n'est plus valable : la personne qui l'a envoyée n'a plus ces droits.",
          code: TEAM_RIGHTS_CODES.cannotGrant,
        }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
    }

    // ─── Les écritures qui FONT l'embauche ────────────────────────────────────
    // Chaque `await` ci-dessous était lancé sans lire son erreur : une FK violée
    // (destinataire orphelin) laissait l'invitation passer en « accepted » et
    // renvoyait un écran de succès à quelqu'un qui n'avait AUCUN droit. Un
    // videur ne découvre pas ça à la porte. On échoue fort, et on le dit.
    const linkFailed = (what: string, message: string) => {
      console.error(`accept-staff-invitation: ${what} failed:`, message);
      return new Response(JSON.stringify({
        error: "L'invitation n'a pas pu être enregistrée. Réessayez, ou contactez Yuno.",
        code: 'link_failed',
        detail: `${what}: ${message}`,
      }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    };

    // Ordre : d'abord la portée (poste d'organisation, ou club + droits), le rôle
    // global en DERNIER. Si une étape échoue, ce qui a été posé avant est défait :
    // rien n'est accordé à moitié (le rôle global seul ouvrait des accès par rôle).
    const undo: Array<() => PromiseLike<unknown>> = [];
    const rollback = async () => {
      for (const step of undo.reverse()) await Promise.resolve(step()).catch(() => undefined);
    };

    if (isOrganizerScope) {
      const { data: priorOrgStaff } = await supabase.from('org_staff').select('id')
        .eq('organizer_user_id', invitation.organizer_user_id).eq('email', invitation.email.toLowerCase())
        .eq('role', invitation.role).maybeSingle();
      // Link the org staff membership (no pin_hash).
      const { data: orgStaffRow, error: orgStaffError } = await supabase.from('org_staff').upsert({
        organizer_user_id: invitation.organizer_user_id,
        user_id: userId,
        email: invitation.email.toLowerCase(),
        display_name: invitation.display_name,
        role: invitation.role,
        invitation_status: 'accepted',
      }, { onConflict: 'organizer_user_id,email,role' }).select('id').maybeSingle();
      if (orgStaffError) return linkFailed('org_staff', orgStaffError.message);
      if (!priorOrgStaff && orgStaffRow?.id) {
        undo.push(() => supabase.from('org_staff').delete().eq('id', orgStaffRow.id));
      }
    } else {
      // Club scope: bind the employee to the venue.
      const { data: priorProfile } = await supabase.from('profiles').select('venue_id').eq('id', userId).maybeSingle();
      const { error: venueBindError } = await supabase.from('profiles')
        .update({ venue_id: invitation.venue_id }).eq('id', userId);
      if (venueBindError) return linkFailed('profiles.venue_id', venueBindError.message);
      undo.push(() => supabase.from('profiles').update({ venue_id: priorProfile?.venue_id ?? null }).eq('id', userId));

      if (invitation.role === 'manager') {
        const { data: priorRights } = await supabase.from('manager_permissions').select('*')
          .eq('user_id', userId).eq('venue_id', invitation.venue_id).maybeSingle();
        // Droits `can_…` seulement, posés AVANT user_id / venue_id : jamais un
        // autre club par une clé glissée dans le JSON de l'invitation.
        const { error: mpError } = await supabase.from('manager_permissions').upsert({
          ...sanitizeManagerRights(invitation.manager_permissions),
          user_id: userId,
          venue_id: invitation.venue_id,
        }, { onConflict: 'user_id,venue_id' });
        if (mpError) { await rollback(); return linkFailed('manager_permissions', mpError.message); }
        undo.push(() => priorRights
          ? supabase.from('manager_permissions').upsert(
            { ...sanitizeManagerRights(priorRights), user_id: userId, venue_id: invitation.venue_id },
            { onConflict: 'user_id,venue_id' },
          )
          : supabase.from('manager_permissions').delete().eq('user_id', userId).eq('venue_id', invitation.venue_id));
      }
    }

    // Assign the role (idempotent). NO PIN is set — the employee sets it after login.
    // Serveur VIP d'un organisateur : le poste org_staff SEUL, jamais le rôle global `vip_host`, qui ouvrirait le club
    // inscrit sur le profil de la personne (portes club : has_role + profiles.venue_id). Revue S1 bis, I1.
    if (!(isOrganizerScope && invitation.role === 'vip_host')) {
      const { error: roleError } = await supabase.from('user_roles')
        .upsert({ user_id: userId, role: invitation.role, email: userEmail.toLowerCase() }, { onConflict: 'user_id,role' });
      if (roleError) { await rollback(); return linkFailed('user_roles', roleError.message); }
    }

    await supabase.from('staff_invitations')
      .update({ status: 'accepted', accepted_at: new Date().toISOString() })
      .eq('id', invitation.id);

    return new Response(JSON.stringify({
      success: true,
      role: invitation.role,
      venue_name: invitation.venues?.name ?? null,
      organizer_name: organizerDisplayName,
      account_created: accountCreated,
      password_reset_sent: passwordResetSent,
      warning: accountCreated && !passwordResetSent
        ? "L'email pour définir votre mot de passe n'a pas pu être envoyé. Utilisez « Mot de passe oublié » sur la page de connexion."
        : undefined,
      message: accountCreated
        ? 'Compte créé ! Vérifiez votre email pour définir votre mot de passe, puis votre code PIN.'
        : 'Invitation acceptée ! Connectez-vous et définissez votre code PIN.',
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (error) {
    console.error('accept-staff-invitation error:', error);
    return new Response(JSON.stringify({ error: (error as { message?: string }).message || 'Erreur inconnue' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
