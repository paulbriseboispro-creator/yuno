/**
 * Types de la réservation de table en 3D : la forme EXACTE de ce que rendent les RPC de la migration
 * 20270110100000 (`vip_3d_*`, `admin_vip_3d_*`, `get_event_vip_3d`) et du fichier de scène d'un paquet (format v1).
 * Une RPC qui change de forme change ici d'abord. Cahier : docs/audit/2026-12-11-reservation-3d/PLAN-CONSTRUCTION.md.
 */

// ── Fichier de scène d'un paquet, format v1 (SPEC.md 5.4) ─────────────────────────────────────────
/** Fraction de la largeur, fraction de la hauteur de l'image. */
export type Uv = [number, number];

/** Vue fixe : `top` (toute la salle) ou `zoom:<secteur>` (vue rapprochée). */
export type ViewKey = string;

export interface Manifest3dView {
  image: string;
  /** Calque des lumières (les tables allumées), même cadre que l'image. */
  light?: string;
  size: [number, number];
}

export interface Manifest3dSector {
  id: string;
  name?: string;
  /** Vue rapprochée du secteur (`zoom:<id>`), facultative. */
  zoom?: ViewKey;
  /** Polygone du secteur, par vue. */
  poly: Record<ViewKey, Uv[]>;
  /** Cadre fin du secteur, par vue. */
  frame?: Record<ViewKey, Uv[]>;
  label_at?: Record<string, Uv>;
}

/** Repère typé : le libellé est traduit par la page. */
export type Manifest3dMarkKind = 'dj' | 'bar' | 'entrance' | 'stage' | 'wc' | 'dancefloor' | 'vip';

export interface Manifest3dSeatMark {
  kind: Manifest3dMarkKind;
  u: number;
  v: number;
}

export interface Manifest3dSeat {
  image: string;
  /** Ouverture horizontale du panorama, en degrés. */
  lon?: number;
  /** Bornes verticales du regard, en degrés. */
  lat?: [number, number];
  /** Regard de départ (fraction de la largeur). */
  look_u?: number;
  marks?: Manifest3dSeatMark[];
  /** Position des AUTRES tables dans ce panorama (étiquettes d'écart de prix). `table` = clé de `tables`. */
  tags?: { table: string; u: number; v: number }[];
}

export interface Manifest3dTable {
  /** Position de la table sur chaque vue fixe : centre et rayon (pixels de l'image). */
  at: Record<ViewKey, { c: Uv; r: number }>;
  /** Vue assise. Absente : la carte s'ouvre « Sur le plan », sans vue assise (contrôle : avertissement). */
  seat?: Manifest3dSeat;
  thumb?: string;
}

export interface Manifest3dFlight {
  from: string;
  /** `zoom:<secteur>` ou `seat:<clé de table>`. */
  to: string;
  video: string;
}

export interface Manifest3d {
  format: 1;
  plan_fingerprint: string;
  views: Record<ViewKey, Manifest3dView>;
  sectors: Manifest3dSector[];
  /**
   * Clés : le NUMÉRO de la table dans l'export de Blender, puis son ID dans le plan 2D une fois livré
   * (`manifestToTableIds`). La base n'enregistre que des ids.
   */
  tables: Record<string, Manifest3dTable>;
  flights: Manifest3dFlight[];
  marks: Record<ViewKey, { kind: Manifest3dMarkKind; at: Uv }[]>;
}

// ── Écart de géométrie (`_vip_plan_geometry_diff`) ────────────────────────────────────────────────
export interface PlanDiffTable {
  id: string;
  /** Numéro affiché de la table (sinon son nom). */
  label: string;
}

export interface PlanGeometryDiff {
  changed: boolean;
  tables: {
    added: PlanDiffTable[];
    removed: PlanDiffTable[];
    moved: PlanDiffTable[];
    rotated: PlanDiffTable[];
    resized: PlanDiffTable[];
  };
  walls: { added: number; removed: number };
  /** Types d'éléments (bar, dj…) ajoutés, retirés, déplacés. */
  elements: { added: string[]; removed: string[]; moved: string[] };
}

// ── Côté client : `get_event_vip_3d` ──────────────────────────────────────────────────────────────
/** Le strict nécessaire du plan pour relier une table du paquet à sa catégorie et à sa taille. */
export interface Vip3dPlanTable {
  id: string;
  /** Rendu seulement si le client choisit sa table (`client_picks`). */
  number?: string;
  zone_id?: string;
  pack_id?: string;
  capacity?: number;
  max_extra?: number;
  blocked?: true;
}

/** Paquet 3D à montrer pour une soirée. `null` : la page garde le parcours 2D d'aujourd'hui. */
export interface EventVip3d {
  package_id: string;
  scope: 'venue' | 'organizer';
  bucket: 'vip-3d';
  /** Dossier du paquet dans le seau, avec sa barre finale. */
  storage_prefix: string;
  plan_fingerprint: string;
  /** false : le club place lui-même, le client choisit une zone (D10). */
  client_picks: boolean;
  manifest: Manifest3d;
  plan_tables: Vip3dPlanTable[];
}

// ── Côté pro : `vip_3d_state` ─────────────────────────────────────────────────────────────────────
export type Vip3dRequestStatus = 'to_contact' | 'in_progress' | 'delivered' | 'refused' | 'cancelled';
export type Vip3dPackageStatus = 'checked' | 'active' | 'outdated' | 'retired';
export type Vip3dDisabledReason = 'plan_changed' | 'yuno';

export interface Vip3dPlanSummary {
  tables: number;
  categories: number;
}

export interface Vip3dRequest {
  id: string;
  kind: 'new' | 'update';
  status: Vip3dRequestStatus;
  event_id: string | null;
  saved_plan_id: string | null;
  contact_name: string;
  contact_phone: string | null;
  contact_email: string | null;
  message: string | null;
  plan_fingerprint: string;
  plan: Vip3dPlanSummary;
  created_at: string;
  started_at: string | null;
  delivered_at: string | null;
  refused_at: string | null;
  refused_reason: string | null;
  cancelled_at: string | null;
}

export interface Vip3dPackage {
  id: string;
  status: Vip3dPackageStatus;
  owner_visible: boolean;
  request_id: string | null;
  plan_fingerprint: string;
  storage_prefix: string;
  bytes_total: number;
  created_at: string;
  activated_at: string | null;
  disabled_at: string | null;
  disabled_reason: Vip3dDisabledReason | null;
  plan_diff: PlanGeometryDiff | null;
  plan: Vip3dPlanSummary;
  /** Présent quand la RPC rend le paquet en détail (état du pro, fiche admin). */
  manifest?: Manifest3d;
}

export interface Vip3dState {
  scope: 'venue' | 'organizer';
  /** L'interrupteur serveur (`app_settings.vip_3d_enabled`). */
  enabled: boolean;
  /** Le plan visé : celui du club, ou celui de la soirée demandée (organisateur). `null` : pas de plan. */
  plan: (Vip3dPlanSummary & { fingerprint: string; updated_at: string }) | null;
  /** La demande ouverte, sinon la dernière. */
  request: Vip3dRequest | null;
  /** Club : son paquet. Organisateur + soirée : le paquet de cette salle, ou celui d'une coupure. */
  package: Vip3dPackage | null;
  /** Organisateur : tous ses paquets actifs ou à mettre à jour (un par salle). */
  packages: Vip3dPackage[];
  /** Organisateur : la 3D est coupée pour cette soirée (son plan a bougé). */
  event_cut: { event_id: string; package_id: string; cut_at: string; plan_diff: PlanGeometryDiff | null } | null;
  /** Le plan est redevenu celui du paquet : « Réactiver la 3D » (D5). */
  can_reactivate: boolean;
  /** Pré-remplissage de la demande. */
  contact: { name?: string | null; phone?: string | null; email?: string | null };
}

/**
 * Réponse de `vip_3d_stats` : ce que la 3D a montré, sur la portée du pro, depuis l'activation de son paquet.
 * Tout se compte en VISITES (un onglet = une visite), jamais en montants.
 */
export interface Vip3dStats {
  /** Début de la mesure : l'activation du paquet. `null` : pas de paquet, tout est à zéro. */
  since: string | null;
  /** Visites qui ont ouvert la salle en 3D. */
  opened: number;
  /** Parmi elles, celles qui ont ensuite choisi une table ou une formule. */
  chosen: number;
  /** Réservations de table payées ou confirmées nées d'une de ces visites. */
  reserved: number;
  /** Soirées sur lesquelles la 3D a été ouverte. */
  events: number;
  last_opened_at: string | null;
}

/** Réponse de `vip_3d_plan_impact` (à blanc) : la décision vient de la base, jamais du navigateur. */
export interface Vip3dPlanImpact {
  /** Une 3D montrée aujourd'hui ne le serait plus : fenêtre de double validation. */
  cuts: boolean;
  /** Ce plan est celui d'une 3D coupée : « Réactiver la 3D » sera proposé après l'enregistrement. */
  restores: boolean;
  /** La soirée suivait le plan du club 3D : avec un plan propre, elle n'aura pas la 3D du club. */
  loses_club_3d: boolean;
  /** Une demande est ouverte et ce plan n'est plus celui de la demande. */
  affects_request: boolean;
  changes_geometry: boolean;
  package_id: string | null;
  request_id: string | null;
  fingerprint: string;
  diff: PlanGeometryDiff | null;
}

// ── Côté super admin ──────────────────────────────────────────────────────────────────────────────
export interface Vip3dAccount {
  scope: 'venue' | 'organizer';
  /** `venue:<id>` | `org:<uuid>` : la fiche du pro est `/admin/pros/<key>`. */
  key: string;
  name: string | null;
  city: string | null;
}

export interface AdminVip3dRequestRow extends Vip3dRequest {
  account: Vip3dAccount;
  admin_note: string | null;
  /** État du paquet vivant de la portée (3D en ligne ou non). */
  package_status: Vip3dPackageStatus | null;
}

export interface AdminVip3dPackageRow extends Vip3dPackage {
  account: Vip3dAccount;
  /** Soirées d'organisateur pour lesquelles ce paquet est coupé. */
  event_cuts: number;
}

export interface AdminVip3dList {
  requests: AdminVip3dRequestRow[];
  packages: AdminVip3dPackageRow[];
  enabled: boolean;
}

export type Vip3dCheckCode = 'format' | 'files' | 'tables_placed' | 'tables_unknown' | 'fingerprint' | 'seat_missing' | 'weight';

/** Une ligne du rapport de livraison. `error` bloque ; `warning` laisse activer. */
export interface Vip3dCheck {
  code: Vip3dCheckCode;
  level: 'ok' | 'warning' | 'error';
  missing?: string[];
  tables?: PlanDiffTable[];
  keys?: string[];
  expected?: string;
  got?: string | null;
  changed_since_request?: PlanGeometryDiff | null;
  files?: { name: string; kind: string; bytes: number }[];
  bytes_total?: number;
}

export interface AdminVip3dRequestDetail {
  request: Vip3dRequest & { admin_note: string | null; requested_by: string | null };
  account: Vip3dAccount;
  event: { id: string; title: string; start_at: string } | null;
  /** Plan photographié à la demande : la base de l'export pour Blender. */
  plan_snapshot: unknown;
  plan_background_url: string | null;
  /** Plan visé tel qu'il est aujourd'hui. */
  live_plan: { layout: unknown; background_image_url: string | null; updated_at: string; fingerprint: string } | null;
  changed_since_request: PlanGeometryDiff | null;
  history: Vip3dRequest[];
  packages: (Vip3dPackage & { checks: Vip3dCheck[] })[];
}

export interface AdminVip3dRegisterResult {
  ok: boolean;
  package_id: string;
  status?: 'checked';
  storage_prefix: string;
  bytes_total?: number;
  checks: Vip3dCheck[];
}
