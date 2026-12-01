import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { restrictedCorsHeaders } from "../_shared/cors.ts";
import { demoPreviewGuard } from "../_shared/demo-guard.ts";

/**
 * Accept a club-collab invitation.
 * Two modes:
 *  - GET ?token=...  -> returns invitation details (public, by token)
 *  - POST { token, action: 'accept' | 'decline' }
 *      - accept: requires auth. Creates the venue, links it to the auth user as owner,
 *                creates a venue_organizer_partnership (active) with the inviting organizer,
 *                attaches event partner_venue_id if event_id provided, marks invitation accepted.
 *      - decline: marks invitation declined (no auth required)
 */

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60);
}

const handler = async (req: Request): Promise<Response> => {
  const corsHeaders = restrictedCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  // Lien démo : lecture seule garantie côté serveur (_shared/demo-guard.ts).
  const demoRefusal = await demoPreviewGuard(req, corsHeaders);
  if (demoRefusal) return demoRefusal;

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  try {
    if (req.method === "GET") {
      const url = new URL(req.url);
      const token = url.searchParams.get("token");
      if (!token) {
        return new Response(JSON.stringify({ error: "Missing token" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: inv, error } = await admin
        .from("venue_claim_invitations")
        .select(`
          id, club_name, club_email, club_city, club_address,
          contact_first_name, contact_last_name,
          invitation_message, status, expires_at, accepted_at,
          event_id, organizer_user_id,
          default_split_rules
        `)
        .eq("token", token)
        .maybeSingle();
      if (error) throw error;
      if (!inv) {
        return new Response(JSON.stringify({ error: "Invitation introuvable" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Fetch organizer label & event title (best effort)
      const { data: org } = await admin
        .from("profiles")
        .select("first_name, last_name, organization_name, avatar_url")
        .eq("id", inv.organizer_user_id)
        .maybeSingle();

      let event: { id: string; title: string; start_at: string; poster_url: string | null } | null = null;
      if (inv.event_id) {
        const { data: ev } = await admin
          .from("events")
          .select("id, title, start_at, poster_url")
          .eq("id", inv.event_id)
          .maybeSingle();
        event = ev;
      }

      const expired = inv.expires_at && new Date(inv.expires_at) < new Date();
      return new Response(
        JSON.stringify({ invitation: inv, organizer: org, event, expired }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { token, action } = (await req.json()) as { token: string; action: "accept" | "decline" };
    if (!token || !action) {
      return new Response(JSON.stringify({ error: "Missing token or action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: inv, error: invErr } = await admin
      .from("venue_claim_invitations")
      .select("*")
      .eq("token", token)
      .maybeSingle();
    if (invErr) throw invErr;
    if (!inv) {
      return new Response(JSON.stringify({ error: "Invitation introuvable" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (inv.status !== "pending") {
      return new Response(JSON.stringify({ error: `Invitation déjà ${inv.status}` }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (inv.expires_at && new Date(inv.expires_at) < new Date()) {
      await admin
        .from("venue_claim_invitations")
        .update({ status: "expired" })
        .eq("id", inv.id);
      return new Response(JSON.stringify({ error: "Invitation expirée" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "decline") {
      await admin
        .from("venue_claim_invitations")
        .update({ status: "declined" })
        .eq("id", inv.id);
      return new Response(JSON.stringify({ success: true, status: "declined" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // === ACCEPT === requires authenticated user
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Connecte-toi pour accepter l'invitation" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // The invitation was addressed to a specific club email. The accepting account
    // MUST own that email — otherwise anyone holding a (leakable / enumerable) token
    // could accept it and be auto-granted a brand-new venue + the 'owner' role.
    if ((user.email ?? "").toLowerCase() !== (inv.club_email ?? "").toLowerCase()) {
      return new Response(
        JSON.stringify({ error: "Cette invitation est adressée à une autre adresse email." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Atomically CLAIM the invitation before provisioning anything. Two
    // near-simultaneous accepts both pass the earlier pending check; without
    // this claim the loser would create a second venue + duplicate owner role.
    const { data: claimed, error: claimErr } = await admin
      .from("venue_claim_invitations")
      .update({
        status: "accepted",
        accepted_at: new Date().toISOString(),
        created_owner_user_id: user.id,
      })
      .eq("id", inv.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (claimErr) throw claimErr;
    if (!claimed) {
      return new Response(JSON.stringify({ error: "Invitation déjà traitée" }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let slug = "";
    try {
      // Generate a unique venue slug
      const baseSlug = slugify(inv.club_name) || `club-${inv.id.slice(0, 6)}`;
      slug = baseSlug;
      let suffix = 0;
      // Try until unique
      while (true) {
        const { data: clash } = await admin
          .from("venues")
          .select("id")
          .eq("id", slug)
          .maybeSingle();
        if (!clash) break;
        suffix += 1;
        slug = `${baseSlug}-${suffix}`;
        if (suffix > 50) {
          slug = `${baseSlug}-${Date.now()}`;
          break;
        }
      }

      // Create venue
      const { error: venueErr } = await admin.from("venues").insert({
        id: slug,
        name: inv.club_name,
        city: inv.club_city,
        address: inv.club_address,
        owner_id: user.id,
        menu_enabled: false,
        vip_placement_enabled: false,
        is_hidden: false,
      });
      if (venueErr) {
        console.error("venue insert error:", venueErr);
        throw venueErr;
      }

      // Ensure profile_type is owner so they can use the owner dashboard
      await admin
        .from("profiles")
        .update({ profile_type: "owner", venue_id: slug })
        .eq("id", user.id);

      // Grant the 'owner' role so the dashboard card appears on /profile
      await admin
        .from("user_roles")
        .insert({ user_id: user.id, role: "owner", email: user.email })
        .select()
        .maybeSingle();

      // Create active partnership
      const { data: partnership, error: partErr } = await admin
        .from("venue_organizer_partnerships")
        .insert({
          venue_id: slug,
          organizer_user_id: inv.organizer_user_id,
          status: "active",
          initiated_by: "organizer",
          invitation_message: inv.invitation_message,
          default_split_rules: inv.default_split_rules,
          accepted_at: new Date().toISOString(),
        })
        .select("id")
        .maybeSingle();
      if (partErr) {
        console.error("partnership insert error:", partErr);
        // Non-fatal — the trigger activate_collab_plan_on_partnership will still set up subscription if active
      }

      // If invitation referenced an event, link partner_venue_id AND open the
      // contract the organizer proposed with the invitation, pre-signed by him.
      // Sans ça le club arrivait sur une co-soirée « sans contrat » et devait
      // attendre que l'organisateur revienne proposer le même deal une 2e fois.
      // Le mode choisi par l'organisateur voyage dans les conditions de
      // l'invitation (`event_mode`) ; il n'appartient pas au partage lui-même.
      const invRules = (inv.default_split_rules ?? null) as Record<string, unknown> | null;
      const invMode = ["co_event", "venue_rental", "org_hosted"].includes(String(invRules?.event_mode))
        ? String(invRules!.event_mode) : "co_event";
      // Ce que le club gère (parcours v3 : Opérations / Promotion), miroir de
      // `_collab_principal_terms` : valeurs contrôlées, sinon le préréglage du mode (NULL).
      const holders = ["venue", "organizer", "both"];
      const invResp = invRules?.responsibilities as Record<string, unknown> | undefined;
      const responsibilities = invResp && holders.includes(String(invResp.design)) && holders.includes(String(invResp.operations))
        ? { design: String(invResp.design), operations: String(invResp.operations) }
        : null;
      // « Réglé entre vous » : pas de contrat, un partage 100/0 par pilier
      // (miroir de set_event_collab_external_agreement), la vente reste ouverte.
      // Écrit DANS la même mise à jour que le rattachement : un club rattaché sans
      // son partage verrait toute vente refusée (« contrat manquant »).
      let externalRules: Record<string, unknown> | null = null;
      if (invRules?.agreement === "external") {
        const orgPct = (k: "tickets" | "tables") => Number((invRules[k] as Record<string, unknown> | undefined)?.organizer_pct);
        const tickets = orgPct("tickets") === 0 ? "venue" : "organizer";
        const tables = orgPct("tables") === 100 || (Number.isNaN(orgPct("tables")) && invMode === "org_hosted") ? "organizer" : "venue";
        externalRules = {
          agreement: "external",
          tickets: { organizer_pct: tickets === "organizer" ? 100 : 0, venue_pct: tickets === "organizer" ? 0 : 100 },
          tables: { organizer_pct: tables === "organizer" ? 100 : 0, venue_pct: tables === "organizer" ? 0 : 100 },
          drinks: { organizer_pct: 0, venue_pct: 100 },
        };
      }
      if (inv.event_id) {
        const { data: ev, error: evErr } = await admin
          .from("events")
          .update({
            partner_venue_id: slug, event_mode: invMode,
            ...(responsibilities ? { collab_responsibilities: responsibilities } : {}),
            ...(externalRules ? { revenue_split_rules: externalRules } : {}),
          })
          .eq("id", inv.event_id)
          .eq("organizer_user_id", inv.organizer_user_id)
          // Soirée encore LIBRE seulement : le service role passe outre le garde
          // « partenaire sous contrat », et une soirée rattachée entre-temps à un
          // autre club (contrat actif) lui serait retirée en silence.
          .is("partner_venue_id", null)
          .select("id, title, start_at, end_at")
          .maybeSingle();
        if (evErr) console.error("event link error:", evErr);
        // « Réglé entre vous » : le partage est déjà écrit avec le rattachement.
        if (ev && !externalRules && inv.default_split_rules) {
          // Boissons : 100 % club sauf attestation alcool de l'organisateur
          // (même règle que enforce_drinks_alcohol_gate côté SQL).
          const { data: orgProf } = await admin
            .from("organizer_profiles").select("can_sell_alcohol, display_name").eq("user_id", inv.organizer_user_id).maybeSingle();
          const rules = { ...(inv.default_split_rules as Record<string, unknown>) };
          delete rules.event_mode;
          delete rules.responsibilities;
          if (!orgProf?.can_sell_alcohol) rules.drinks = { ...((rules.drinks as Record<string, unknown>) ?? {}), organizer_pct: 0, venue_pct: 100 };
          const now = new Date().toISOString();
          const endAt = new Date(ev.end_at ?? ev.start_at);
          const { data: contract, error: cErr } = await admin
            .from("event_collab_contracts")
            .insert({
              event_id: ev.id,
              partnership_id: partnership?.id ?? null,
              venue_id: slug,
              organizer_user_id: inv.organizer_user_id,
              created_by: inv.organizer_user_id,
              status: "pending_signatures",
              split_rules: rules,
              cancellation_policy: "pro_rata_refund",
              auto_release_at: new Date(endAt.getTime() + 2 * 24 * 3600 * 1000).toISOString(),
              org_signed_at: now,
              org_signed_by: inv.organizer_user_id,
            })
            .select("id")
            .maybeSingle();
          if (cErr) console.error("contract insert error:", cErr);
          else {
            await admin
              .from("events")
              .update({
                revenue_split_proposal: rules,
                split_proposed_by: inv.organizer_user_id,
                split_proposed_at: now,
                split_approved_by_organizer: true,
                split_approved_by_venue: false,
              })
              .eq("id", ev.id);
            // La notification « Nouvelle proposition de soirée » part du trigger
            // sur event_collab_contracts : ne pas la doubler ici.
          }
        }
      }

      // Record the venue created by this acceptance
      await admin
        .from("venue_claim_invitations")
        .update({ created_venue_id: slug })
        .eq("id", inv.id);
    } catch (provisionErr) {
      // Compensation: release the claim so the invitee can retry.
      await admin
        .from("venue_claim_invitations")
        .update({ status: "pending", accepted_at: null, created_owner_user_id: null })
        .eq("id", inv.id);
      throw provisionErr;
    }

    return new Response(
      JSON.stringify({ success: true, venue_id: slug }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("accept-club-collab-invitation error:", error);
    return new Response(JSON.stringify({ error: (error as { message?: string }).message ?? "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
};

serve(handler);
