import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildInvitation, staffRoleLabel, type Lang } from '../_shared/email-templates.ts';
import { SUBSCRIPTIONS_ENABLED } from '../_shared/venue-plan.ts';
import { demoPreviewGuard } from "../_shared/demo-guard.ts";
import { isSupportSessionToken } from "../_shared/support-session.ts";
import { checkManagerGrant, sanitizeManagerRights, TEAM_RIGHTS_CODES } from "../_shared/team-rights.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ROLES = ['barman', 'bouncer', 'cloakroom', 'vip_host', 'manager'] as const;
type StaffRole = (typeof ROLES)[number];

/** Langue de l'e-mail (fr / en / es), ou null si la valeur n'en est pas une. */
const asLang = (v: unknown): Lang | null => (v === 'fr' || v === 'en' || v === 'es' ? v : null);

interface InviteRequest {
  email: string;
  role: StaffRole;
  // Either venue_id (club context) OR organizer_user_id (organizer context)
  venue_id?: string;
  organizer_user_id?: string;
  venue_name?: string;
  display_name?: string;
  manager_permissions?: Record<string, boolean>;
  resend?: boolean;
  /** Langue de l'e-mail choisie dans la Console (fr / en / es). */
  language?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  // Lien démo : lecture seule garantie côté serveur (_shared/demo-guard.ts).
  const demoRefusal = await demoPreviewGuard(req, corsHeaders);
  if (demoRefusal) return demoRefusal;

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body: InviteRequest = await req.json();
    const { role, venue_id, organizer_user_id, venue_name, resend } = body;
    // Seuls des droits `can_…` booléens : un JSON qui porterait venue_id / user_id
    // était étalé tel quel dans manager_permissions à l'acceptation.
    const manager_permissions = role === 'manager' ? sanitizeManagerRights(body.manager_permissions) : null;
    const email = String(body.email ?? '').toLowerCase().trim();
    const displayName = String(body.display_name ?? '').trim() || null;

    if (!email || !ROLES.includes(role) || (!venue_id && !organizer_user_id)) {
      return new Response(JSON.stringify({ error: 'email, valid role and venue_id or organizer_user_id required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const isOrganizerScope = !!organizer_user_id && !venue_id;

    // manager only exists in the club (venue) context. vip_host is open to an
    // organizer since 08/12 (S1 app hôte VIP) : the VIP app serves an EVENT, and
    // the only real seller of tables is an organizer in a club without a Yuno
    // account. Gate: is_event_vip_host (SQL).
    if (isOrganizerScope && role === 'manager') {
      return new Response(JSON.stringify({ error: 'Ce rôle n\'est disponible que pour les clubs.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Authorization based on scope.
    if (isOrganizerScope) {
      if (organizer_user_id !== user.id) {
        const { data: isAdmin } = await supabase.rpc('is_org_team_member', {
          _user_id: user.id, _organizer_user_id: organizer_user_id, _min_role: 'admin',
        });
        if (!isAdmin) {
          return new Response(JSON.stringify({ error: 'Only organizer admins can invite staff' }), {
            status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }
    } else {
      // Must own THIS venue — not just hold the 'owner' role somewhere. A global
      // has_role('owner') check let any club owner invite staff (with arbitrary
      // manager_permissions) into another owner's club.
      const { data: ownsVenue } = await supabase.rpc('is_venue_owner', { _user_id: user.id, _venue_id: venue_id });
      let allowed = !!ownsVenue;
      if (!allowed) {
        const { data: canManage } = await supabase.rpc('manager_has_permission', {
          _user_id: user.id, _venue_id: venue_id, _permission: 'staff',
        });
        allowed = !!canManage;
      }
      if (!allowed) {
        return new Response(JSON.stringify({ error: 'Only owners or staff managers can invite staff' }), {
          status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Accès assisté : Yuno peut inviter le staff de porte, jamais créer ni
    // renvoyer une invitation de manager (droits d'un manager = décision du pro).
    if (role === 'manager' && await isSupportSessionToken(supabase, token)) {
      return new Response(JSON.stringify({
        error: 'Pendant un accès assisté, Yuno ne peut pas inviter un manager.',
        code: TEAM_RIGHTS_CODES.supportForbidden,
      }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const scope = isOrganizerScope
      ? { col: 'organizer_user_id' as const, val: organizer_user_id! }
      : { col: 'venue_id' as const, val: venue_id! };

    // Already a Yuno account?
    const { data: existingProfiles } = await supabase
      .from('profiles').select('id, venue_id').eq('email', email).limit(1);
    const userId = existingProfiles?.[0]?.id ?? null;
    const hasYunoAccount = !!userId;

    // Un manager ne donne jamais un droit qu'il n'a pas lui-même sur ce club, ni
    // ne s'invite lui-même (miroir de la garde SQL guard_manager_rights_grant).
    // Le propriétaire et le super admin ne sont pas bornés.
    if (role === 'manager' && !isOrganizerScope) {
      const selfInvite = email === String(user.email ?? '').toLowerCase().trim();
      const check = await checkManagerGrant(supabase, {
        authorId: user.id, venueId: venue_id!, targetUserId: selfInvite ? user.id : userId, next: manager_permissions,
      });
      if (!check.ok) {
        return new Response(JSON.stringify({
          error: 'Vous ne pouvez donner que des droits que vous avez vous-même sur ce club.',
          code: check.code, rights: check.keys, reason: check.reason,
        }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
    }

    // Already linked in this scope for this role?
    if (userId) {
      const { data: existingRole } = await supabase
        .from('user_roles').select('user_id').eq('user_id', userId).eq('role', role).limit(1);
      // Serveur VIP d'un organisateur : pas de rôle global (poste org_staff seul), on regarde le poste directement.
      const hasRole = (!!existingRole && existingRole.length > 0) || (isOrganizerScope && role === 'vip_host');
      let linkedInScope = false;
      if (hasRole) {
        if (isOrganizerScope) {
          const { data: staffRow } = await supabase
            .from('org_staff').select('id')
            .eq('organizer_user_id', organizer_user_id).eq('user_id', userId).eq('role', role)
            .eq('invitation_status', 'accepted').limit(1);
          linkedInScope = !!staffRow && staffRow.length > 0;
        } else {
          linkedInScope = existingProfiles?.[0]?.venue_id === venue_id;
        }
      }
      if (linkedInScope) {
        return new Response(JSON.stringify({
          success: true, already_linked: true, message: 'Cet employé fait déjà partie de l\'équipe pour ce rôle.',
        }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
    }

    // Pending invitation for this (email, scope, role)?
    const { data: existingInvitation } = await supabase
      .from('staff_invitations')
      .select('id, status, token')
      .eq('email', email).eq('role', role).eq('status', 'pending')
      .eq(scope.col, scope.val)
      .limit(1);

    let invitationToken: string;

    if (existingInvitation && existingInvitation.length > 0) {
      if (resend) {
        const newExpiry = new Date(); newExpiry.setDate(newExpiry.getDate() + 7);
        const { data: updated } = await supabase
          .from('staff_invitations')
          .update({ expires_at: newExpiry.toISOString() })
          .eq('id', existingInvitation[0].id)
          .select('token').single();
        invitationToken = updated?.token ?? existingInvitation[0].token;
      } else {
        return new Response(JSON.stringify({
          error: 'Une invitation est déjà en attente pour ce rôle.', code: 'invitation_pending',
        }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
    } else {
      // Core-plan staff cap (club scope only): max 5 staff. Essential+ / collab are
      // unlimited. Counts active staff (profiles linked to the venue holding a staff
      // role) + pending invitations. Only gates NEW invitations — resends and
      // already-linked members returned earlier, so they never hit this.
      // Abonnement coupé (lancement) : cap levé pour tout le monde.
      if (SUBSCRIPTIONS_ENABLED && !isOrganizerScope) {
        const { data: sub } = await supabase
          .from('venue_subscriptions').select('subscription_plan').eq('venue_id', venue_id!).maybeSingle();
        const planCode = sub?.subscription_plan ?? 'core';
        if (planCode === 'core') {
          const { data: venueProfiles } = await supabase
            .from('profiles').select('id').eq('venue_id', venue_id!);
          const profileIds = (venueProfiles ?? []).map((p) => p.id);
          let activeStaff = 0;
          if (profileIds.length) {
            const { data: staffRoles } = await supabase
              .from('user_roles').select('user_id').in('user_id', profileIds).in('role', [...ROLES]);
            activeStaff = new Set((staffRoles ?? []).map((r) => r.user_id)).size;
          }
          const { count: pendingCount } = await supabase
            .from('staff_invitations').select('id', { count: 'exact', head: true })
            .eq('venue_id', venue_id!).eq('status', 'pending');
          if (activeStaff + (pendingCount ?? 0) >= 5) {
            return new Response(JSON.stringify({
              error: 'Le plan Core est limité à 5 membres du staff. Passe à Essential pour un staff illimité.',
              code: 'core_staff_limit',
            }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
          }
        }
      }

      const insertPayload: Record<string, unknown> = {
        email,
        role,
        display_name: displayName,
        invited_by: user.id,
      };
      if (isOrganizerScope) insertPayload.organizer_user_id = organizer_user_id;
      else insertPayload.venue_id = venue_id;
      if (role === 'manager' && manager_permissions && Object.keys(manager_permissions).length) {
        insertPayload.manager_permissions = manager_permissions;
      }

      // Une invitation déjà close (révoquée, expirée, acceptée par une personne
      // retirée depuis) pour le même (email, portée, rôle) occupe l'index unique :
      // on la REMET en attente avec un jeton neuf au lieu d'insérer — sinon
      // « annuler puis réinviter » échouait sur l'index.
      const { data: closedInvitation } = await supabase
        .from('staff_invitations').select('id')
        .eq('email', email).eq('role', role).neq('status', 'pending')
        .eq(scope.col, scope.val)
        .limit(1);
      const expiresAt = new Date(); expiresAt.setDate(expiresAt.getDate() + 7);
      const { data: invitation, error: inviteError } = closedInvitation && closedInvitation.length > 0
        ? await supabase
          .from('staff_invitations')
          .update({
            ...insertPayload,
            // Jamais les droits d'une ancienne invitation : seulement ceux d'aujourd'hui.
            manager_permissions: insertPayload.manager_permissions ?? null,
            status: 'pending',
            token: crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, ''),
            expires_at: expiresAt.toISOString(),
            accepted_at: null,
          })
          .eq('id', closedInvitation[0].id)
          .select('token').single()
        : await supabase
          .from('staff_invitations').insert(insertPayload).select('token').single();
      if (inviteError) {
        return new Response(JSON.stringify({ error: inviteError.message }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      invitationToken = invitation.token;
    }

    // Langue de l'e-mail : celle choisie dans la Console, sinon celle du compte
    // Yuno de la personne invitée, sinon celle de qui invite, sinon le français.
    // (Un videur de Ségovie invité depuis une Console en français doit pouvoir
    // recevoir son invitation en espagnol.)
    let mailLang: Lang | null = asLang(body.language);
    for (const id of [userId, user.id]) {
      if (mailLang || !id) continue;
      const { data: pref } = await supabase.from('profiles').select('preferred_language').eq('id', id).maybeSingle();
      mailLang = asLang(pref?.preferred_language);
    }
    const lang: Lang = mailLang ?? 'fr';

    // Resolve the inviter display name.
    let inviterDisplayName = venue_name || 'Yuno';
    if (isOrganizerScope) {
      const { data: orgProfile } = await supabase
        .from('organizer_profiles').select('display_name').eq('user_id', organizer_user_id!).maybeSingle();
      inviterDisplayName = orgProfile?.display_name
        || { fr: 'Une organisation', en: 'An organization', es: 'Una organización' }[lang];
    } else if (!venue_name) {
      const { data: venue } = await supabase.from('venues').select('name').eq('id', venue_id!).maybeSingle();
      inviterDisplayName = venue?.name || { fr: 'Votre club', en: 'Your club', es: 'Tu club' }[lang];
    }

    const roleLabel = staffRoleLabel(role, lang);
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    const appUrl = 'https://yunoapp.eu';

    if (resendApiKey) {
      const acceptUrl = `${appUrl}/accept-staff-invitation?token=${invitationToken}`;
      const mail = buildInvitation({
        lang,
        orgName: inviterDisplayName,
        roleLabel,
        staffRole: role,
        acceptUrl,
      });

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'Yuno <contact@yunoapp.eu>',
          to: [email],
          subject: mail.subject,
          html: mail.html,
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        console.error('invite-staff email send failed:', res.status, body);
        return new Response(JSON.stringify({ error: "Échec de l'envoi de l'invitation par email" }), {
          status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response(JSON.stringify({
      success: true, invitation_sent: true, has_yuno_account: hasYunoAccount,
      message: hasYunoAccount ? 'Invitation envoyée par email.' : 'Invitation envoyée. Un compte sera créé à l\'acceptation.',
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (error) {
    console.error('invite-staff error:', error);
    return new Response(JSON.stringify({ error: (error as Error).message || 'Unknown error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
