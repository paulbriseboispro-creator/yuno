import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { demoPreviewGuard } from "../_shared/demo-guard.ts";
import { isSupportSessionToken } from "../_shared/support-session.ts";
import { TEAM_RIGHTS_CODES } from "../_shared/team-rights.ts";
import { isStaffRole, planRoleRemoval, STAFF_ROLES, type StaffRole } from "../_shared/team-removal.ts";

// Retirer une personne de l'équipe d'UN club (revue V1 Console, 16/12).
//
// - Tout rôle de staff du club est retirable : barman, videur, vestiaire, hôte VIP, manager.
// - `roles` (facultatif, sous-ensemble de STAFF_ROLES) : ne retirer QUE ces rôles pour ce club
//   (« décocher un rôle »). Absent : retrait complet de la personne.
// - Appelant : le propriétaire du club, ou un manager qui a « Gérer le staff » sur ce club.
//   Un manager ne retire ni un autre manager, ni lui-même ; personne ne retire le propriétaire.
// - Retirer = ce club seulement : droits de manager de CE club, rattachement du profil s'il
//   pointe sur CE club (avec son PIN), invitations en attente de CE club. Un rôle global n'est
//   retiré que si plus rien d'autre ne le porte (droits de manager d'un autre club, poste
//   d'organisation, porte de soirée en cours) ; la réponse le dit (`kept_elsewhere`).
//   Le compte n'est jamais supprimé.
// - Jamais en accès assisté, jamais depuis un lien démo.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  // Lien démo : lecture seule garantie côté serveur (_shared/demo-guard.ts).
  const demoRefusal = await demoPreviewGuard(req, corsHeaders);
  if (demoRefusal) return demoRefusal;

  try {
    const body = await req.json().catch(() => ({})) as { employeeId?: unknown; venueId?: unknown; roles?: unknown };
    const employeeId = typeof body.employeeId === "string" ? body.employeeId : "";
    const requestedVenue = typeof body.venueId === "string" && body.venueId ? body.venueId : null;
    if (!employeeId) return json({ error: "Employee ID requis" }, 400);
    // Retrait d'un ou plusieurs rôles seulement (sinon : tout).
    let onlyRoles: StaffRole[] | null = null;
    if (body.roles !== undefined && body.roles !== null) {
      if (!Array.isArray(body.roles) || body.roles.length === 0 || !body.roles.every(isStaffRole)) {
        return json({ error: "roles invalides", code: "invalid_roles" }, 400);
      }
      onlyRoles = [...new Set(body.roles as StaffRole[])];
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Non autorisé" }, 401);
    const token = authHeader.replace("Bearer ", "");

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } },
    );
    const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(token);
    if (userError || !user) return json({ error: "Non autorisé" }, 401);

    // Accès assisté : Yuno ne retire personne de l'équipe d'un pro.
    if (await isSupportSessionToken(supabaseAdmin, token)) {
      return json({
        error: "Pendant un accès assisté, Yuno ne peut pas retirer un membre de l'équipe.",
        code: TEAM_RIGHTS_CODES.supportForbidden,
      }, 403);
    }

    const { data: employeeProfile } = await supabaseAdmin
      .from("profiles").select("venue_id, email").eq("id", employeeId).maybeSingle();
    if (!employeeProfile) return json({ error: "Employé non trouvé" }, 404);

    // Le club : celui demandé, sinon celui du profil, sinon l'unique club de l'appelant.
    let venueId: string | null = requestedVenue ?? employeeProfile.venue_id ?? null;
    if (!venueId) {
      const { data: owned } = await supabaseAdmin.from("venues").select("id").eq("owner_id", user.id).limit(2);
      if (owned && owned.length === 1) venueId = owned[0].id as string;
    }
    if (!venueId) return json({ error: "Club introuvable" }, 404);

    const { data: venue } = await supabaseAdmin.from("venues").select("owner_id").eq("id", venueId).maybeSingle();
    if (!venue) return json({ error: "Club introuvable" }, 404);
    const callerIsOwner = venue.owner_id === user.id;
    if (!callerIsOwner) {
      const { data: canManage } = await supabaseAdmin.rpc("manager_has_permission", {
        _user_id: user.id, _venue_id: venueId, _permission: "staff",
      });
      if (!canManage) return json({ error: "Accès réservé au propriétaire ou à un manager qui gère le staff" }, 403);
    }

    if (employeeId === venue.owner_id) {
      return json({ error: "Le propriétaire du club ne peut pas être retiré.", code: TEAM_RIGHTS_CODES.cannotRemove }, 403);
    }
    if (employeeId === user.id) {
      return json({ error: "Vous ne pouvez pas vous retirer vous-même.", code: TEAM_RIGHTS_CODES.cannotRemove }, 403);
    }

    const boundHere = employeeProfile.venue_id === venueId;
    const { data: mpHere } = await supabaseAdmin
      .from("manager_permissions").select("id").eq("user_id", employeeId).eq("venue_id", venueId).maybeSingle();
    const { data: roleRows } = await supabaseAdmin
      .from("user_roles").select("role").eq("user_id", employeeId).in("role", [...STAFF_ROLES]);
    const heldRoles = (roleRows ?? []).map((r) => r.role as StaffRole);

    if (!boundHere && !mpHere) {
      return json({ error: "Cet employé n'appartient pas à votre établissement" }, 403);
    }
    if (!mpHere && heldRoles.length === 0) {
      return json({ error: "Cet utilisateur n'a pas de rôle staff" }, 403);
    }

    // Manager de CE club = sa ligne de droits ici (un rôle global tenu pour un autre club ne compte pas).
    const isManagerHere = !!mpHere;
    if (!callerIsOwner && (isManagerHere || onlyRoles?.includes("manager"))) {
      return json({
        error: "Seul le propriétaire du club retire un manager ou le rôle de manager.",
        code: TEAM_RIGHTS_CODES.cannotRemove,
      }, 403);
    }

    // Ce que d'autres portées utilisent encore.
    const { count: otherManagerVenues } = await supabaseAdmin
      .from("manager_permissions").select("id", { count: "exact", head: true })
      .eq("user_id", employeeId).neq("venue_id", venueId);
    const { data: orgStaffRows } = await supabaseAdmin
      .from("org_staff").select("role").eq("user_id", employeeId).eq("invitation_status", "accepted");
    const { data: doorRows } = await supabaseAdmin
      .from("event_door_staff").select("events(start_at, end_at)")
      .eq("user_id", employeeId).eq("status", "accepted");
    const now = Date.now();
    const eventDoorActive = (doorRows ?? []).some((r) => {
      const ev = (r as { events?: { start_at?: string | null; end_at?: string | null } | null }).events;
      if (!ev) return false;
      // Fin connue, sinon début + 8 h ; marge de 6 h comme la porte (is_event_door_staff).
      const end = ev.end_at ? Date.parse(ev.end_at) : (ev.start_at ? Date.parse(ev.start_at) + 8 * 3600_000 : NaN);
      return Number.isNaN(end) || end + 6 * 3600_000 > now;
    });

    // Rôles visés pour ce club : ceux demandés, sinon tous ses rôles de staff (+ manager s'il l'est ici).
    const allHere: StaffRole[] = [
      ...(boundHere ? heldRoles.filter((r) => r !== "manager") : []),
      ...(isManagerHere || (boundHere && heldRoles.includes("manager")) ? ["manager" as const] : []),
    ];
    const requested: StaffRole[] = onlyRoles ?? allHere;
    const plan = planRoleRemoval({
      heldRoles,
      requested,
      boundHere,
      otherManagerVenues: otherManagerVenues ?? 0,
      orgStaffRoles: (orgStaffRows ?? []).map((r) => String(r.role)),
      eventDoorActive,
    });
    // Reste-t-il un rôle de ce club après le retrait ? Sinon, la personne quitte le club.
    const remainingHere = allHere.filter((r) => !requested.includes(r));
    const leavesClub = remainingHere.length === 0;

    console.log(`Removing ${requested.join(",")} of ${employeeId} at ${venueId}: global ${plan.remove.join(",") || "-"}`);

    // Ordre : d'abord ce qui accorde un accès au club (droits, rattachement), puis les rôles globaux.
    // 1. Droits de manager de CE club.
    if (requested.includes("manager")) {
      const { error: permError } = await supabaseAdmin
        .from("manager_permissions").delete().eq("user_id", employeeId).eq("venue_id", venueId);
      if (permError) throw permError;
    }

    // 2. Rattachement à CE club : profil, PIN, jetons de réinitialisation du PIN.
    if (boundHere && leavesClub) {
      const { error: profileUpdateError } = await supabaseAdmin
        .from("profiles")
        .update({ venue_id: null, employee_pin: null, is_click_collect_manager: false })
        .eq("id", employeeId);
      if (profileUpdateError) throw profileUpdateError;
      await supabaseAdmin.from("pin_reset_tokens").delete().eq("user_id", employeeId).is("used_at", null);
    }

    // 3. Rôles globaux que plus rien d'autre ne porte.
    if (plan.remove.length) {
      const { error: rolesError } = await supabaseAdmin
        .from("user_roles").delete().eq("user_id", employeeId).in("role", plan.remove);
      if (rolesError) throw rolesError;
    }

    // 4. Invitations encore en attente pour CE club et ces rôles (elles le réinviteraient).
    if (employeeProfile.email) {
      await supabaseAdmin.from("staff_invitations")
        .update({ status: "revoked" })
        .eq("venue_id", venueId).eq("status", "pending").in("role", requested)
        .eq("email", String(employeeProfile.email).toLowerCase().trim());
    }

    return json({
      success: true,
      removed_roles: requested,
      removed_global_roles: plan.remove,
      // Rôle encore porté ailleurs ET profil toujours rattaché ici : il vaut encore
      // dans ce club tant que la personne y garde un autre rôle (user_roles n'a pas de club).
      kept_elsewhere: plan.keptElsewhere,
      left_club: boundHere ? leavesClub : !!mpHere && requested.includes("manager"),
    });
  } catch (error) {
    console.error("Error in delete-employee:", error);
    return json({ error: (error as Error).message || "Erreur serveur" }, 500);
  }
});
