/* ============================================================
   Forme du squelette de chargement d'une page de la Yuno Console,
   lue dans l'adresse (RouteSkeleton → AppSkeleton). Pure, testée
   (src/lib/__tests__/consoleSkeleton.test.ts). Une page qui change de
   famille (une liste devient un tableau de chiffres) se range ici.
   ============================================================ */

export type ConsoleSkeletonVariant = "generic" | "list" | "stats" | "form" | "detail";

/** Une Console = la forme de ses en-têtes (le layout Organisateur a le sien). */
export type ConsoleShell = "owner" | "org";

// Premier segment après le préfixe de la Console (/owner, /manager, /organizer-app…).
const LIST_PAGES = new Set([
  "events", "orders", "invoices", "clients", "customers", "refunds", "promoters", "djs", "waitlist",
  "guest-list", "guestlist", "managers", "team", "staff", "promo-codes", "campaigns",
  "sms-campaigns", "sms", "push", "notifications", "collaborations", "collabs", "partners",
]);
const STATS_PAGES = new Set([
  "", "dashboard", "analytics", "analyses", "accounting", "finance", "payouts", "live",
  "promoter-finance", "loyalty",
]);
const FORM_PAGES = new Set([
  "venue", "profile", "settings", "account", "billing", "payments", "integrations", "security",
  "support-access", "support", "theme", "legal", "subscription", "organization", "ai-assistants",
]);

/** Forme du squelette pour une adresse de la Console (pure, testée). */
export function consoleSkeletonVariant(pathname: string): ConsoleSkeletonVariant {
  const seg = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  const leaf = seg[1] ?? "";
  if (FORM_PAGES.has(leaf)) return "form";
  if (seg.slice(2).some((s) => s === "new" || s === "edit")) return "form";
  // Une fiche : /owner/events/<id>, /owner/promoters/<id>, /organizer-app/coorg/<id>…
  if (seg.length >= 3 && !["new", "segments", "imports", "automations", "health"].includes(seg[2])) {
    if (STATS_PAGES.has(leaf)) return "stats";
    return "detail";
  }
  if (leaf === "clients" && seg[2]) return "list"; // segments, imports
  if (STATS_PAGES.has(leaf)) return "stats";
  if (LIST_PAGES.has(leaf)) return "list";
  return "generic";
}

/** Accueil de la Console Club (OwnerDashboard, en-tête AppHeader et bannière). */
export function isConsoleClubHome(pathname: string): boolean {
  return /^\/owner(\/dashboard)?\/?$/.test(pathname);
}

/** Quelle Console : Organisateur, Agence et Affilié ont l'en-tête de leur layout. */
export function consoleShellFor(pathname: string): ConsoleShell {
  return /^\/(organizer-app|agency-app|affiliate)(\/|$)/.test(pathname) ? "org" : "owner";
}
