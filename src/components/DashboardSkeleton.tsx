import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/* ============================================================
   Squelettes de la Yuno Console (Club, Manager, Organisateur).
   ------------------------------------------------------------
   - UN os animé, `.console-skel` (index.css) : reflet qui balaie, composité,
     dans les deux thèmes pro (variables --skel-bone-a / --skel-sweep-a de
     pro-theme.css), pulsation douce si « réduire les animations ».
   - Pleine largeur, comme les pages : `w-full px-4 sm:px-6 lg:px-8`.
   - Une FORME par famille de page (`variant`) : liste, chiffres,
     formulaire, fiche. Sans variant : la forme générique d'avant, donc les
     pages qui importent `OwnerPageSkeleton` sans prop ne changent pas.
   - En-têtes à la hauteur exacte des vrais (OwnerHeader 57 / 65 px, en-tête
     du layout Organisateur 47 / 51 px) : rien ne saute quand la page arrive.
   ============================================================ */

import type { ConsoleShell, ConsoleSkeletonVariant } from "@/lib/consoleSkeleton";

export type { ConsoleShell, ConsoleSkeletonVariant } from "@/lib/consoleSkeleton";

// Surfaces du design system pro (§2) : jamais un blanc ou un noir en dur.
const CARD: CSSProperties = {
  background:
    "linear-gradient(180deg,rgb(var(--sheen)/.045) 0%,rgb(var(--sheen)/.008) 100%),var(--sf-0a0a0c)",
  border: "1px solid rgb(var(--ink)/0.085)",
  boxShadow: "0 1px 0 rgb(var(--sheen)/.05) inset",
};
const DIVIDER: CSSProperties = { borderColor: "rgb(var(--ink)/0.055)" };

/** Os animé. Toute forme de la Console est faite de ça. */
function Bone({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden className={cn("console-skel rounded-lg", className)} style={style} />;
}

function Card({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <div className={cn("rounded-[18px] overflow-hidden", className)} style={CARD}>
      {children}
    </div>
  );
}

/** Corps de page : même largeur et mêmes marges que les pages de la Console. */
function Body({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("w-full px-4 pb-24 pt-4 sm:px-6 lg:px-8 space-y-4", className)}>{children}</div>;
}

/** Silhouette de OwnerHeader : 56 + 1 px de bordure, 64 + 1 dès sm. */
function OwnerHeaderBones() {
  return (
    <div
      className="console-page-sticky sticky top-0 z-40 border-b bg-background/60 backdrop-blur-xl"
      style={DIVIDER}
    >
      <div className="flex h-14 w-full items-center justify-between px-4 sm:h-16 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <Bone className="h-9 w-9 sm:h-10 sm:w-10" />
          <Bone className="h-5 w-36 rounded-md sm:h-6 sm:w-48" />
        </div>
        <div className="flex items-center gap-2">
          <Bone className="h-9 w-9" />
          <Bone className="hidden h-9 w-9 sm:block" />
          <Bone className="h-9 w-9 rounded-full" />
        </div>
      </div>
    </div>
  );
}

/** Silhouette de l'en-tête du layout Organisateur (OrgAppHeader) : 47 / 51 px, puis 16 px d'air. */
function OrgHeaderBones() {
  return (
    <div
      className="sticky top-0 z-40 mb-4 flex h-[47px] items-center justify-between border-b bg-background/70 px-4 backdrop-blur-xl sm:h-[51px]"
      style={DIVIDER}
    >
      <div className="flex items-center gap-3">
        <Bone className="h-7 w-7 rounded-md" />
        <Bone className="h-4 w-28 rounded-md" />
      </div>
      <div className="flex items-center gap-2">
        <Bone className="h-7 w-7 rounded-md" />
        <Bone className="h-8 w-8 rounded-full" />
      </div>
    </div>
  );
}

/* ---------------- Briques ---------------- */

function KpiRow({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i} className="space-y-3 p-4 sm:p-5">
          <Bone className="h-3 w-20 rounded" />
          <Bone className="h-7 w-24 rounded-md sm:h-8" />
          <Bone className="h-3 w-28 rounded" />
        </Card>
      ))}
    </div>
  );
}

// Hauteurs fixes : un graphique qui charge ne doit pas changer à chaque rendu.
const BARS = [38, 52, 44, 63, 58, 71, 49, 66, 80, 62, 74, 88, 69, 77, 92, 70, 84, 61, 73, 86];

function ChartCard({ className }: { className?: string }) {
  return (
    <Card className={cn("space-y-5 p-4 sm:p-5", className)}>
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <Bone className="h-4 w-36 rounded-md" />
          <Bone className="h-3 w-24 rounded" />
        </div>
        <Bone className="h-8 w-32 rounded-full" />
      </div>
      <div className="flex h-48 items-end gap-1.5 sm:h-56 sm:gap-2">
        {BARS.map((h, i) => (
          <Bone
            key={i}
            className={cn("flex-1 rounded-md rounded-b-none", i >= 12 && "hidden sm:block")}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
    </Card>
  );
}

function ListRows({ rows = 8, avatar = true }: { rows?: number; avatar?: boolean }) {
  return (
    <div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-t px-4 py-3.5 sm:px-5"
          style={DIVIDER}
        >
          {avatar && <Bone className="h-9 w-9 shrink-0 rounded-full" />}
          <div className="min-w-0 flex-1 space-y-2">
            <Bone className="h-3 rounded" style={{ width: `${55 - (i % 3) * 10}%` }} />
            <Bone className="h-2.5 w-1/3 rounded" />
          </div>
          <Bone className="hidden h-3 w-20 rounded md:block" />
          <Bone className="hidden h-3 w-16 rounded lg:block" />
          <Bone className="h-6 w-16 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function TitleRow({ action = true }: { action?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-2">
        <Bone className="h-6 w-44 rounded-md" />
        <Bone className="h-3 w-64 max-w-[70vw] rounded" />
      </div>
      {action && <Bone className="h-10 w-36 rounded-xl" />}
    </div>
  );
}

/* ---------------- Formes ---------------- */

function GenericShape() {
  return (
    <>
      <KpiRow />
      <Card>
        <div className="flex items-center justify-between px-4 py-4 sm:px-5">
          <Bone className="h-5 w-32 rounded-md" />
          <Bone className="h-8 w-24 rounded-lg" />
        </div>
        <ListRows rows={5} />
      </Card>
      <Card className="space-y-3 p-4 sm:p-5">
        <Bone className="h-5 w-40 rounded-md" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Bone key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </Card>
    </>
  );
}

/** Commandes, factures, clients, promoteurs… : filtres puis tableau de lignes. */
function ListShape() {
  return (
    <>
      <TitleRow />
      <div className="flex flex-wrap items-center gap-2">
        <Bone className="h-10 w-full rounded-xl sm:w-72" />
        <Bone className="h-9 w-24 rounded-full" />
        <Bone className="h-9 w-28 rounded-full" />
        <Bone className="hidden h-9 w-20 rounded-full sm:block" />
      </div>
      <Card>
        <div className="hidden items-center gap-3 px-5 py-3 md:flex">
          <Bone className="h-2.5 w-24 rounded" />
          <div className="flex-1" />
          <Bone className="h-2.5 w-16 rounded" />
          <Bone className="h-2.5 w-14 rounded" />
          <Bone className="h-2.5 w-16 rounded" />
        </div>
        <ListRows rows={9} />
      </Card>
    </>
  );
}

/** Analyses, accueil, comptabilité : chiffres, graphique, classements. */
function StatsShape() {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Bone className="h-4 w-72 max-w-full rounded" />
        <div className="flex gap-2">
          <Bone className="h-9 w-24 rounded-full" />
          <Bone className="h-9 w-28 rounded-full" />
        </div>
      </div>
      <KpiRow />
      <ChartCard />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-4 sm:p-5">
          <Bone className="h-4 w-40 rounded-md" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex justify-between">
                <Bone className="h-3 w-28 rounded" />
                <Bone className="h-3 w-12 rounded" />
              </div>
              <Bone className="h-2 rounded-full" style={{ width: `${90 - i * 14}%` }} />
            </div>
          ))}
        </Card>
        <Card>
          <div className="px-4 py-4 sm:px-5">
            <Bone className="h-4 w-36 rounded-md" />
          </div>
          <ListRows rows={5} avatar={false} />
        </Card>
      </div>
    </>
  );
}

/** Réglages, profil du club, compte : cartes de champs. */
function FormShape() {
  const section = (fields: number, key: number) => (
    <Card key={key} className="space-y-5 p-4 sm:p-6">
      <div className="space-y-2">
        <Bone className="h-5 w-40 rounded-md" />
        <Bone className="h-3 w-72 max-w-full rounded" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Bone className="h-3 w-24 rounded" />
            <Bone className="h-11 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </Card>
  );
  return (
    <>
      <TitleRow action={false} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {section(4, 0)}
          {section(2, 1)}
          {section(3, 2)}
        </div>
        <Card className="hidden h-fit space-y-4 p-5 xl:block">
          <Bone className="h-28 w-full rounded-xl" />
          <Bone className="h-3 w-3/4 rounded" />
          <Bone className="h-3 w-1/2 rounded" />
        </Card>
      </div>
      <div className="flex justify-end gap-2">
        <Bone className="h-10 w-28 rounded-xl" />
        <Bone className="h-10 w-36 rounded-xl" />
      </div>
    </>
  );
}

/** Fiche d'une soirée, d'un client, d'un promoteur : en-tête, onglets, deux colonnes. */
function DetailShape() {
  return (
    <>
      <Card className="flex flex-col gap-5 p-4 sm:flex-row sm:items-center sm:p-5">
        <Bone className="h-40 w-full shrink-0 rounded-xl sm:h-28 sm:w-28" />
        <div className="flex-1 space-y-3">
          <Bone className="h-7 w-2/3 max-w-sm rounded-md" />
          <Bone className="h-3 w-1/2 max-w-xs rounded" />
          <div className="flex gap-2">
            <Bone className="h-6 w-20 rounded-full" />
            <Bone className="h-6 w-24 rounded-full" />
          </div>
        </div>
        <div className="flex gap-2">
          <Bone className="h-10 w-28 rounded-xl" />
          <Bone className="h-10 w-10 rounded-xl" />
        </div>
      </Card>
      <div className="flex gap-2 overflow-hidden">
        {[24, 28, 20, 24].map((w, i) => (
          <Bone key={i} className="h-9 shrink-0 rounded-full" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <KpiRow count={4} />
          <Card>
            <div className="px-4 py-4 sm:px-5">
              <Bone className="h-4 w-36 rounded-md" />
            </div>
            <ListRows rows={5} />
          </Card>
        </div>
        <Card className="h-fit space-y-4 p-4 sm:p-5">
          <Bone className="h-4 w-28 rounded-md" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex justify-between gap-3">
              <Bone className="h-3 w-24 rounded" />
              <Bone className="h-3 w-16 rounded" />
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

function Shape({ variant }: { variant: ConsoleSkeletonVariant }) {
  switch (variant) {
    case "list": return <ListShape />;
    case "stats": return <StatsShape />;
    case "form": return <FormShape />;
    case "detail": return <DetailShape />;
    default: return <GenericShape />;
  }
}

/* ---------------- Exports ---------------- */

/** Silhouette de AppHeader (accueil Club) : bouton de barre latérale à gauche, actions à droite. */
function AppHeaderBones() {
  return (
    <div className="mb-6 flex h-9 items-center justify-between px-2">
      <Bone className="h-7 w-7 rounded-md" />
      <div className="flex items-center gap-2 sm:gap-3">
        <Bone className="h-8 w-8 rounded-md" />
        <Bone className="h-8 w-8 rounded-md" />
        <Bone className="h-8 w-14 rounded-full" />
      </div>
    </div>
  );
}

/** Squelette de l'accueil Club (OwnerDashboard, PlanGuard) : AppHeader, bannière, chiffres. */
export function DashboardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("min-h-full w-full p-4 md:p-6", className)} role="status" aria-busy="true">
      <AppHeaderBones />
      <div className="space-y-4">
        {/* Bannière d'accueil : ratio 4,4:1, plancher 256 px (homeBannerHeroSize). */}
        <Bone className="aspect-[4.4/1] min-h-[256px] w-full rounded-[18px]" />
        <KpiRow />
        <ChartCard />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="space-y-4 p-4 sm:p-5">
              <Bone className="h-4 w-32 rounded-md" />
              <Bone className="h-36 w-full rounded-xl" />
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Squelette d'une page de la Console, déjà dans le layout (barre latérale
 * dessinée) : en-tête OwnerHeader + la forme de la page.
 * Sans `variant`, la forme générique (KPI, liste, cartes).
 */
export function OwnerPageSkeleton({ variant = "generic" }: { variant?: ConsoleSkeletonVariant } = {}) {
  return (
    <div className="min-h-screen pb-0" role="status" aria-busy="true">
      <OwnerHeaderBones />
      <Body>
        <Shape variant={variant} />
      </Body>
    </div>
  );
}

/** Silhouette de la barre latérale « floating » de 16 rem (ui/sidebar.tsx), ouverte par défaut. */
function SidebarBones() {
  return (
    <div className="hidden w-64 shrink-0 p-2 md:flex">
      <div className="flex w-full flex-col gap-1 rounded-lg border bg-sidebar p-2 shadow" style={DIVIDER}>
        <div className="flex items-center gap-2 px-1 pb-3 pt-1">
          <Bone className="h-8 w-8 rounded-lg" />
          <Bone className="h-4 w-24 rounded-md" />
        </div>
        {[5, 4, 3, 4].map((n, g) => (
          <div key={g} className="space-y-1.5 pb-3">
            <Bone className="mx-2 mb-2 h-2.5 w-20 rounded" />
            {Array.from({ length: n }).map((_, i) => (
              <div key={i} className="flex items-center gap-2.5 px-2 py-1.5">
                <Bone className="h-4 w-4 rounded" />
                <Bone className="h-3 rounded" style={{ width: `${48 + ((i + g) % 3) * 14}%` }} />
              </div>
            ))}
          </div>
        ))}
        <div className="mt-auto flex items-center gap-2 px-1 pt-2">
          <Bone className="h-8 w-8 rounded-full" />
          <Bone className="h-3 w-24 rounded" />
        </div>
      </div>
    </div>
  );
}

/**
 * Écran entier (chunk JS en vol, garde de route) : barre latérale + page.
 * `variant` / `shell` se déduisent de l'adresse par RouteSkeleton ; sans eux,
 * la page générique de la Console Club.
 */
export function AppSkeleton({
  variant = "generic",
  shell = "owner",
  home = false,
}: { variant?: ConsoleSkeletonVariant; shell?: ConsoleShell; home?: boolean } = {}) {
  return (
    <div className="flex h-screen overflow-hidden bg-background" role="status" aria-busy="true">
      <SidebarBones />
      <div className="min-w-0 flex-1 overflow-y-auto">
        {home && shell === "owner" ? (
          <DashboardSkeleton />
        ) : shell === "org" ? (
          <>
            <OrgHeaderBones />
            <Body className="pt-0">
              {variant === "form" || variant === "detail" || variant === "list" ? null : <TitleRow action={false} />}
              <Shape variant={variant} />
            </Body>
          </>
        ) : (
          <>
            <OwnerHeaderBones />
            <Body>
              <Shape variant={variant} />
            </Body>
          </>
        )}
      </div>
    </div>
  );
}
