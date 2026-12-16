/**
 * Types du socle de la refonte VIP : la forme EXACTE de ce que rendent les RPC des migrations
 * 20270102100000 → 130000 (vip_categories, vip_tonight, vip_overview, vip_menu_admin, gestes, QR).
 * Une RPC qui change de forme change ici d'abord.
 */

// ── Plan 2D v2 (venue_floor_plans.layout) ─────────────────────────────────────────────────────────
export type PlanPoint = [number, number];

/** Forme d'une table : les valeurs v1 restent lues ; `round` ≡ `circle`, `square` ≡ `rectangle`. */
export type PlanTableShape = 'round' | 'square' | 'circle' | 'rectangle' | 'diamond' | 'star';

export interface PlanTable {
  id: string;
  name: string;
  /** Numéro affiché (« 12 », « U1 »). Défaut : name. */
  number?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  capacity?: number;
  maxExtraPersons?: number;
  extraPersonPrice?: number;
  zoneId?: string;
  zoneName?: string;
  zoneColor?: string;
  packId?: string | null;
  packName?: string | null;
  shape?: PlanTableShape;
  color?: string | null;
  borderRadius?: number;
  fillOpacity?: number;
  /** Degrés, libres en v2 (multiples de 45 en v1). */
  rotation?: number;
  /** Hors service EN PERMANENCE (jamais vendue). Bloquer pour une soirée = vip_table_blocks. */
  blocked?: boolean;
  blockedReason?: string;
}

export interface PlanWall {
  id: string;
  points: PlanPoint[];
  thickness?: number;
}

export type PlanElementKind = 'bar' | 'dj' | 'stage' | 'entrance' | 'wc' | 'stairs' | 'cloakroom' | 'custom';

export interface PlanElement {
  id: string;
  kind: PlanElementKind;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

export interface PlanLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  rotation?: number;
  size?: number;
}

export interface PlanZoneArea {
  id: string;
  zoneId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fillOpacity?: number;
  borderRadius?: number;
  showLabel?: boolean;
  labelOffsetX?: number;
  labelOffsetY?: number;
  labelFontSize?: number;
  labelRotation?: number;
}

/** Plan normalisé (v2). Un plan v1 se convertit par `toPlanV2` sans perdre un champ. */
export interface PlanV2 {
  version: 2;
  canvas: { width: number; height: number };
  walls: PlanWall[];
  elements: PlanElement[];
  labels: PlanLabel[];
  tables: PlanTable[];
  zoneAreas: PlanZoneArea[];
  background?: { opacity?: number; visible?: boolean };
  bgOffset?: { x: number; y: number };
  bgScale?: number;
  showTableLabels?: boolean;
}

// ── Portée ────────────────────────────────────────────────────────────────────────────────────────
export type VipConsoleMode = 'owner' | 'manager' | 'organizer';

export interface VipScope {
  mode: VipConsoleMode;
  /** Préfixe des adresses de la Console : /owner, /manager, /organizer-app. */
  prefix: '/owner' | '/manager' | '/organizer-app';
  venueId: string | null;
  organizerUserId: string | null;
  loading: boolean;
}

// ── Catégories (vip_categories) ───────────────────────────────────────────────────────────────────
export type VipPaymentChoice = 'deposit' | 'full' | 'on_site';

export interface VipCategoryPack {
  id: string;
  name: string;
  base_price: number;
  base_capacity: number;
  deposit: number | null;
  deposit_type: 'fixed' | 'percentage';
  payment_mode: 'online' | 'on_site';
  minimum_spend: number | null;
  is_active: boolean;
  is_default: boolean;
  position: number | null;
}

export interface VipCategory {
  zone_id: string;
  name: string;
  color: string;
  position: number;
  tables_count: number;
  default_pack_id: string | null;
  capacity: number | null;
  price: number | null;
  minimum_spend: number | null;
  deposit: number | null;
  deposit_type: 'fixed' | 'percentage' | null;
  payment_mode: 'online' | 'on_site' | null;
  extra_person_price: number | null;
  max_extra_persons: number | null;
  is_active: boolean;
  /** La formule par défaut est marquée en base (sinon : première formule active de la zone). */
  is_marked: boolean;
  /** Plusieurs formules actives dans la zone : mode avancé de « Tables et tarifs ». */
  advanced: boolean;
  plan_tables: number;
  packs: VipCategoryPack[];
  /**
   * Catégorie du CLUB rendue pour une soirée qui suit le plan du club (20270106100000) : true = l'appelant ne l'écrit
   * pas (seuls le propriétaire du club et un manager aux droits tables écrivent, par la portée club). Absent avant.
   */
  read_only?: boolean;
  scope?: 'venue' | 'event';
}

// ── Une soirée en service (vip_tonight) ───────────────────────────────────────────────────────────
export type VipStatus = 'waiting' | 'placed' | 'active' | 'finished' | 'no_show' | 'denied';

export interface VipReservation {
  id: string;
  full_name: string | null;
  short_name: string | null;
  phone: string | null;
  guest_count: number | null;
  zone_id: string | null;
  pack_id: string | null;
  status: string;
  vip_status: VipStatus;
  assigned_table_id: string | null;
  /** Tables VOISINES tenues en plus de la principale (« + Table voisine »). Absent avant 20270103100000. */
  extra_table_ids?: string[];
  requested_table_id: string | null;
  placement_status: string | null;
  placement_adjustment: string | null;
  /** Différence à régler sur place (D3, 'pay_on_site'). Absent avant 20270105100000. */
  placement_adjustment_amount?: number | null;
  /** Engagement = prix de la table + différence à régler sur place (vip_tonight, 20270105100000). NULL sans droit d'argent. */
  commitment?: number | null;
  /** Minimum choisi par l'équipe (0 = levé, NULL = règle normale) et engagement normal, pour qui voit l'argent (20270107100000). */
  minimum_override?: number | null;
  commitment_default?: number | null;
  /** Ce que tout le service voit d'une table, sans le chiffre d'affaires (20270106100000). */
  balance?: VipTableBalance;
  checked_in_at: string | null;
  entry_scanned: boolean;
  entry_scanned_at: string | null;
  finished_at: string | null;
  created_at: string;
  remarks: string | null;
  payment_mode: 'online' | 'on_site' | 'manual' | null;
  purchase_source: string | null;
  attribution_channel: string | null;
  attribution_label: string | null;
  arrival_deadline: string | null;
  /** Montants de la réservation : NULL quand l'appelant ne voit pas l'argent (20270106100000) ; lire `balance`. */
  total_price: number | null;
  minimum_spend: number | null;
  deposit: number | null;
  refund_amount: number | null;
  consumed: number | null;
  guests_total: number;
  guests_in: number;
}

export type VipOrderStatus = 'preorder' | 'pending' | 'confirmed' | 'preparing' | 'served' | 'cancelled' | 'refused';
export type VipOrderSource = 'client_qr' | 'server' | 'preorder' | 'console';

export interface VipOrderItem {
  menu_item_id: string;
  name: string | null;
  quantity: number;
  unit_price: number;
  parent_order_item_id: string | null;
}

export interface VipOrder {
  id: string;
  reservation_id: string;
  status: VipOrderStatus;
  source: VipOrderSource;
  total_amount: number | null;
  notes: string | null;
  client_first_name: string | null;
  created_at: string;
  confirmed_at: string | null;
  served_at: string | null;
  refused_at: string | null;
  cancelled_at: string | null;
  items: VipOrderItem[];
}

export interface VipRequest {
  id: string;
  reservation_id: string;
  table_id: string | null;
  kind: 'call' | 'bill';
  status: 'open' | 'ack';
  source: 'client_qr' | 'server';
  client_first_name: string | null;
  created_at: string;
  ack_at: string | null;
}

export interface VipSession {
  reservation_id: string;
  table_id: string;
  code: string;
  locked: boolean;
  opened_at: string;
}

export type VipActivityKind =
  | 'door_arrived' | 'placed' | 'moved' | 'unplaced' | 'installed' | 'arrived' | 'no_show' | 'finished' | 'reopened'
  | 'walkin' | 'cancelled' | 'code_renewed' | 'code_locked'
  | 'order_taken' | 'order_client' | 'order_accepted' | 'order_refused' | 'order_cancelled' | 'order_delivered'
  | 'call' | 'bill' | 'call_ack' | 'call_done' | 'call_cancelled' | 'bill_ack' | 'bill_done' | 'bill_cancelled';

export interface VipActivity {
  id: string;
  kind: VipActivityKind | string;
  actor_role: 'staff' | 'door' | 'console' | 'client' | 'system';
  actor_name: string | null;
  reservation_id: string | null;
  table_id: string | null;
  table_label: string | null;
  guest_name: string | null;
  order_id: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface VipCategoryFigure {
  zone_id: string;
  name: string;
  color: string;
  position: number;
  tables: number;
  taken: number;
}

export interface VipFigures {
  tables_total: number;
  tables_blocked: number;
  tables_taken: number;
  reservations: number;
  to_place: number;
  expected: number;
  entered: number;
  seated: number;
  preorders: number;
  orders_to_review: number;
  orders_to_deliver: number;
  requests_open: number;
  /** NULL quand l'appelant ne voit pas l'argent. */
  paid_online: number | null;
  on_site_due: number | null;
  /** Ventes au comptoir VIP (sans table), NULL sans l'accès à l'argent. Absent avant 20270105100000. */
  counter_sales?: number | null;
  by_category: VipCategoryFigure[];
}

/**
 * Balance d'une table, lisible par tout le service (D-S6) : jamais négatif.
 * included_left = engagement − consommé (NULL sans engagement) ; minimum_reached (NULL sans engagement) ;
 * bill_due = à régler sur place = max(consommé, engagement) − payé en ligne net (acompte − remboursé, 20270107100000).
 * minimum_lifted = l'équipe a levé le minimum (absent avant 20270107100000).
 */
export interface VipTableBalance {
  included_left: number | null;
  minimum_reached: boolean | null;
  bill_due: number;
  minimum_lifted?: boolean;
}

/** Consigne du soir : celle de la soirée, sinon celle du club pour la nuit de la soirée.
 *  Encore rendue par vip_tonight, plus lue par aucun écran (retirée le 16/12). */
export interface VipBrief {
  body: string;
  scope: 'event' | 'venue';
  updated_at: string;
}

/** Un serveur VIP de la soirée (vip_event_hosts). last_action_at NULL = invité qui n'a encore rien fait. */
export interface VipEventHost {
  user_id: string;
  name: string | null;
  sections: string[];
  last_action_at: string | null;
  last_kind: string | null;
}

export interface VipTonightCategory {
  zone_id: string;
  name: string;
  color: string;
  position: number;
  default_pack_id: string | null;
}

export interface VipTonight {
  event: {
    id: string;
    title: string;
    start_at: string;
    end_at: string | null;
    venue_id: string | null;
    organizer_user_id: string | null;
    timezone: string | null;
    tables_enabled: boolean;
    tables_sold_out: boolean;
  };
  money_visible: boolean;
  plan: null | {
    id: string;
    scope: 'venue' | 'event';
    updated_at: string;
    background_image_url: string | null;
    layout: unknown;
  };
  blocks: { table_id: string; reason: string | null; created_at: string }[];
  categories: VipTonightCategory[];
  reservations: VipReservation[];
  orders: VipOrder[];
  requests: VipRequest[];
  sessions: VipSession[];
  /** Consigne du soir (20270106100000). */
  brief?: VipBrief | null;
  /** Moments de service prévus ou faits (20270105100000). */
  moments?: VipMoment[];
  /** Ventes au comptoir VIP, sans table (20270105100000). */
  counter?: VipCounterSale[];
  activity: VipActivity[];
  my_sections: string[] | null;
  figures: VipFigures;
}

// ── Vue d'ensemble (vip_overview) ─────────────────────────────────────────────────────────────────
export interface VipOverviewEvent {
  event_id: string;
  title: string;
  start_at: string;
  end_at: string | null;
  image_url: string | null;
  tables_enabled: boolean;
  tables_sold_out: boolean;
  live: boolean;
  hosts: number;
  money_visible: boolean;
  figures: VipFigures;
}

// ── Carte des bouteilles (vip_menu_admin) ─────────────────────────────────────────────────────────
export interface VipMenuItemAdmin {
  id: string;
  name: string;
  description: string | null;
  category: string;
  brand: string | null;
  volume_cl: number | null;
  price: number;
  image_url: string | null;
  is_active: boolean;
  hidden_from_clients: boolean;
  position: number | null;
  needs_mixer: boolean;
  max_mixers: number;
  ordered_this_month: number;
}

export interface VipMenuAdmin {
  settings: { show_menu: boolean; menu_visibility: string | null; preorder: boolean; qr_ordering: boolean };
  items: VipMenuItemAdmin[];
}

// ── Gestes ────────────────────────────────────────────────────────────────────────────────────────
export interface VipInstallResult {
  reservation_id: string;
  table_id: string;
  table_label: string | null;
  session_id: string;
  code: string;
  preorders_to_deliver?: number;
  replayed?: boolean;
}

/** Réponse de vip_set_extra_table (combiner / séparer une table voisine). */
export interface VipCombineResult {
  reservation_id: string;
  table_id: string;
  table_label: string;
  extra_table_ids: string[];
  extra_tables: { id: string; label: string }[];
  changed: boolean;
  replayed?: boolean;
}

/** Réponse de vip_add_reservation (ajout à l'avance, en attente). */
export interface VipAddResult {
  reservation_id: string;
  table_id: string | null;
  table_label: string | null;
  zone_id: string;
  vip_status: 'waiting';
  placement_status: string;
  reference_code: string | null;
  replayed?: boolean;
}

/** Moment de service (anniversaire, bouteille à 1 h…) : vip_save_moment / vip_set_moment_status. */
export interface VipMoment {
  id: string;
  reservation_id: string;
  event_id: string;
  kind: string;
  label: string | null;
  scheduled_at: string | null;
  status: 'scheduled' | 'done' | 'cancelled';
  created_at: string;
  done_at: string | null;
  replayed?: boolean;
}

export type VipPaymentMethod = 'cash' | 'card' | 'other';

/** Ligne vendue au comptoir VIP (vip_consumptions sans réservation). */
export interface VipCounterSale {
  id: string;
  item_name: string;
  quantity: number;
  /** NULL sans droit d'argent (20270106100000). */
  total_price: number | null;
  payment_method: VipPaymentMethod | null;
  menu_item_id: string | null;
  served_by: string | null;
  served_at: string;
}

/** Réponse de vip_record_sale. */
export interface VipSaleResult {
  reservation_id: string | null;
  counter: boolean;
  lines: number;
  total: number;
  payment_method: VipPaymentMethod | null;
  replayed?: boolean;
}
