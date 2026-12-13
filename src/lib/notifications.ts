// Shared notification model used by the three inboxes: the owner one
// (venue-scoped `staff_notifications`), the organizer one
// (`organizer_notifications`) and the platform one (`admin_notifications`,
// super admin). The catalogue, priority config and scope-aware feed config all
// live here so the full-page inbox and the header bell popover stay in sync.

import { eventReportHref } from '@/lib/analyticsNav';
import { currentAdminHref } from '@/admin/redirects';
import {
  ShoppingCart, Ticket, Crown, Users, Star,
  Heart, Zap, BarChart3, Mail, Calendar,
  AlertCircle, Info, Radio, TrendingUp,
  UserCheck, AlertTriangle, Receipt, Music, Handshake, MessageSquare,
  Martini, DoorOpen, Gauge, Target, ShieldAlert, Clock,
  KeyRound, CalendarClock, Hourglass, ListChecks, Building2, UserPlus, UserMinus,
  Briefcase, Rocket, CreditCard, Banknote, LifeBuoy, Wrench, Siren, UserX, Bell,
} from 'lucide-react';

export interface AppNotif {
  id: string;
  title: string;
  message: string;
  notification_type: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  created_at: string;
  read_at: string | null;
  event_id: string | null;
  reference_type: string | null;
  reference_id: string | null;
  metadata: Record<string, unknown>;
}

export interface NotifDef {
  icon: React.ElementType;
  category: string;
  label: string;
}

export const NOTIF_CATALOGUE: Record<string, NotifDef> = {
  // 💰 Revenue
  new_order:      { icon: ShoppingCart, category: 'revenue',    label: 'notif.type.new_order' },
  ticket_sale:    { icon: Ticket,       category: 'revenue',    label: 'notif.type.ticket_sale' },
  // Un acheteur a saisi une adresse qui n'existe pas : son billet n'est pas arrivé.
  ticket_email_bounced: { icon: AlertTriangle, category: 'revenue', label: 'notif.type.ticket_email_bounced' },
  // Même rebond pour l'e-mail d'une réservation de table ou d'une guest list.
  table_email_bounced: { icon: AlertTriangle, category: 'revenue', label: 'notif.type.table_email_bounced' },
  guest_list_email_bounced: { icon: AlertTriangle, category: 'people', label: 'notif.type.guest_list_email_bounced' },
  table_booked:   { icon: Crown,        category: 'revenue',    label: 'notif.type.table_booked' },
  // Récap de la veille : tables vendues, convives, à placer, précommandes.
  table_eve_recap: { icon: Crown,       category: 'capacity',   label: 'notif.type.table_eve_recap' },
  promoter_sale:  { icon: TrendingUp,   category: 'revenue',    label: 'notif.type.promoter_sale' },
  refund_issued:  { icon: Receipt,      category: 'revenue',    label: 'notif.type.refund_issued' },
  // 🎟️ Capacity
  ticket_round_warning:  { icon: AlertTriangle, category: 'capacity', label: 'notif.type.ticket_round_warning' },
  ticket_round_sold_out: { icon: Ticket,        category: 'capacity', label: 'notif.type.ticket_round_sold_out' },
  tables_warning:        { icon: AlertTriangle, category: 'capacity', label: 'notif.type.tables_warning' },
  tables_sold_out:       { icon: Crown,         category: 'capacity', label: 'notif.type.tables_sold_out' },
  // 🔌 Intégrations
  meta_token_invalid: { icon: AlertTriangle, category: 'system', label: 'notif.type.meta_token_invalid' },
  meta_token_expiring: { icon: AlertTriangle, category: 'system', label: 'notif.type.meta_token_expiring' },
  ticketing_token_invalid: { icon: AlertTriangle, category: 'system', label: 'notif.type.ticketing_token_invalid' },
  ticketing_import_done:   { icon: Ticket,        category: 'system', label: 'notif.type.ticketing_import_done' },
  // 📅 Events
  event_starting:  { icon: Radio,     category: 'events', label: 'notif.type.event_starting' },
  event_ended:     { icon: BarChart3, category: 'events', label: 'notif.type.event_ended' },
  night_recap:     { icon: BarChart3, category: 'events', label: 'notif.type.night_recap' },
  lineup_reminder: { icon: Music,     category: 'events', label: 'notif.type.lineup_reminder' },
  // 🎧 Bookings (organizer-facing)
  dj_booking_accepted: { icon: Music, category: 'bookings', label: 'notif.type.dj_booking_accepted' },
  dj_booking_declined: { icon: Music, category: 'bookings', label: 'notif.type.dj_booking_declined' },
  // 🤝 People
  partner_request:     { icon: Handshake, category: 'people', label: 'notif.type.partner_request' },
  partner_accepted:    { icon: Handshake, category: 'people', label: 'notif.type.partner_accepted' },
  // Lead pro déposé via le formulaire « Ouvrir un club » (Explore faible densité)
  admin_pro_lead:      { icon: Handshake, category: 'people', label: 'notif.type.admin_pro_lead' },
  // Quota email mensuel d'un compte pro (émis par consume_email_send_quota)
  admin_email_quota_80:  { icon: AlertTriangle, category: 'capacity', label: 'notif.type.admin_email_quota_80' },
  admin_email_quota_100: { icon: AlertTriangle, category: 'capacity', label: 'notif.type.admin_email_quota_100' },
  // co-event collaboration (per-night)
  collab_request:          { icon: Handshake,     category: 'people', label: 'notif.type.collab_request' },
  collab_accepted:         { icon: Handshake,     category: 'people', label: 'notif.type.collab_accepted' },
  // Ajouté à une co-soirée « réglée entre vous » (pas de contrat à signer).
  collab_external_added:   { icon: Handshake,     category: 'people', label: 'notif.type.collab_external_added' },
  collab_refund_by_partner: { icon: Receipt,      category: 'revenue', label: 'notif.type.collab_refund_by_partner' },
  collab_refund_request:    { icon: Receipt,      category: 'revenue', label: 'notif.type.collab_refund_request' },
  collab_action_request:   { icon: AlertTriangle, category: 'people', label: 'notif.type.collab_action_request' },
  collab_action_scheduled: { icon: Calendar,      category: 'people', label: 'notif.type.collab_action_scheduled' },
  collab_action_done:      { icon: Calendar,      category: 'people', label: 'notif.type.collab_action_done' },
  collab_action_rejected:  { icon: AlertCircle,   category: 'people', label: 'notif.type.collab_action_rejected' },
  collab_message:          { icon: MessageSquare, category: 'people', label: 'notif.type.collab_message' },
  collab_tables_online:    { icon: Crown,          category: 'people', label: 'notif.type.collab_tables_online' },
  collab_tickets_online:   { icon: Ticket,         category: 'people', label: 'notif.type.collab_tickets_online' },
  // Allocation guest list : l'orga demande, le club tranche.
  guest_list_allocation_request: { icon: Users,      category: 'people', label: 'notif.type.guest_list_allocation_request' },
  guest_list_allocation_granted: { icon: UserCheck,  category: 'people', label: 'notif.type.guest_list_allocation_granted' },
  guest_list_allocation_denied:  { icon: AlertCircle, category: 'people', label: 'notif.type.guest_list_allocation_denied' },
  // Co-organisation (N parties) : invitations, accord, décompte, virements suivis.
  cohost_invited:               { icon: Handshake,     category: 'people',  label: 'notif.type.cohost_invited' },
  cohost_accepted:              { icon: UserCheck,     category: 'people',  label: 'notif.type.cohost_accepted' },
  host_pass_claimed:            { icon: UserCheck,     category: 'people',  label: 'notif.type.host_pass_claimed' },
  cohost_declined:              { icon: AlertCircle,   category: 'people',  label: 'notif.type.cohost_declined' },
  cohost_removed:               { icon: UserX,         category: 'people',  label: 'notif.type.cohost_removed' },
  coorg_deal_to_sign:           { icon: Handshake,     category: 'people',  label: 'notif.type.coorg_deal_to_sign' },
  coorg_deal_active:            { icon: Handshake,     category: 'people',  label: 'notif.type.coorg_deal_active' },
  coorg_settlement_to_approve:  { icon: Receipt,       category: 'revenue', label: 'notif.type.coorg_settlement_to_approve' },
  coorg_transfer_due:           { icon: Banknote,      category: 'revenue', label: 'notif.type.coorg_transfer_due' },
  coorg_transfer_due_soon:      { icon: CalendarClock, category: 'revenue', label: 'notif.type.coorg_transfer_due_soon' },
  coorg_transfer_overdue:       { icon: AlertTriangle, category: 'revenue', label: 'notif.type.coorg_transfer_overdue' },
  coorg_transfer_escalated:     { icon: Siren,         category: 'revenue', label: 'notif.type.coorg_transfer_escalated' },
  coorg_transfer_nudge:         { icon: Clock,         category: 'revenue', label: 'notif.type.coorg_transfer_nudge' },
  coorg_iban_needed:            { icon: Banknote,      category: 'revenue', label: 'notif.type.coorg_iban_needed' },
  coorg_transfer_sent:          { icon: Banknote,      category: 'revenue', label: 'notif.type.coorg_transfer_sent' },
  coorg_confirm_reminder:       { icon: Hourglass,     category: 'revenue', label: 'notif.type.coorg_confirm_reminder' },
  coorg_transfer_received:      { icon: UserCheck,     category: 'revenue', label: 'notif.type.coorg_transfer_received' },
  coorg_transfer_disputed:      { icon: ShieldAlert,   category: 'revenue', label: 'notif.type.coorg_transfer_disputed' },
  coorg_transfer_auto_disputed: { icon: ShieldAlert,   category: 'revenue', label: 'notif.type.coorg_transfer_auto_disputed' },
  coorg_transfer_resolved:      { icon: LifeBuoy,      category: 'revenue', label: 'notif.type.coorg_transfer_resolved' },
  connection_accepted: { icon: UserCheck, category: 'people', label: 'notif.type.connection_accepted' },
  staff_login:         { icon: Users,     category: 'people', label: 'notif.type.staff_login' },
  favorite_added:      { icon: Heart,     category: 'people', label: 'notif.type.favorite_added' },
  // Réservation de table en 3D : paquet en ligne, coupé (le plan 2D a changé), demande refusée.
  vip_3d_live:     { icon: Crown,         category: 'people', label: 'notif.type.vip_3d_live' },
  vip_3d_outdated: { icon: AlertTriangle, category: 'people', label: 'notif.type.vip_3d_outdated' },
  vip_3d_refused:  { icon: Crown,         category: 'people', label: 'notif.type.vip_3d_refused' },
  // 📧 Marketing
  campaign_sent: { icon: Mail, category: 'marketing', label: 'notif.type.campaign_sent' },
  // « Yuno te propose d'allumer… » — une recette éteinte que les faits justifient
  // (email_automation_suggestions_sweep, une fois par recette et par mois).
  automation_suggested: { icon: Zap, category: 'marketing', label: 'notif.type.automation_suggested' },
  // 🔴 Live ops — alertes du centre de commandement (moteur cron 5 min)
  liveops_bar_backlog:    { icon: Martini,       category: 'liveops', label: 'notif.type.liveops_bar_backlog' },
  liveops_order_stuck:    { icon: Clock,         category: 'liveops', label: 'notif.type.liveops_order_stuck' },
  liveops_vip_no_show:    { icon: Crown,         category: 'liveops', label: 'notif.type.liveops_vip_no_show' },
  liveops_min_spend_risk: { icon: Crown,         category: 'liveops', label: 'notif.type.liveops_min_spend_risk' },
  liveops_door_slow:      { icon: DoorOpen,      category: 'liveops', label: 'notif.type.liveops_door_slow' },
  liveops_capacity_80:    { icon: Gauge,         category: 'liveops', label: 'notif.type.liveops_capacity_80' },
  liveops_capacity_95:    { icon: Gauge,         category: 'liveops', label: 'notif.type.liveops_capacity_95' },
  liveops_refund_spike:   { icon: Receipt,       category: 'liveops', label: 'notif.type.liveops_refund_spike' },
  liveops_revenue_goal:   { icon: Target,        category: 'liveops', label: 'notif.type.liveops_revenue_goal' },
  liveops_incident:       { icon: ShieldAlert,   category: 'liveops', label: 'notif.type.liveops_incident' },

  // ── 🤝 Espace affilié (agences ville + promoteurs) ─────────────────────────
  aff_new_assignment:     { icon: Calendar,      category: 'people', label: 'notif.type.aff_new_assignment' },
  aff_url_submitted:      { icon: UserCheck,     category: 'people', label: 'notif.type.aff_url_submitted' },
  aff_linktree_pending:   { icon: ListChecks,    category: 'people', label: 'notif.type.aff_linktree_pending' },
  aff_linktree_approved:  { icon: Rocket,        category: 'people', label: 'notif.type.aff_linktree_approved' },
  aff_linktree_rejected:  { icon: AlertTriangle, category: 'people', label: 'notif.type.aff_linktree_rejected' },
  aff_team_message:       { icon: MessageSquare, category: 'people', label: 'notif.type.aff_team_message' },
  aff_contract_signed:    { icon: Handshake,     category: 'people', label: 'notif.type.aff_contract_signed' },
  aff_contract_status:    { icon: AlertCircle,   category: 'people', label: 'notif.type.aff_contract_status' },
  aff_missing_ticket_url: { icon: AlertTriangle, category: 'events', label: 'notif.type.aff_missing_ticket_url' },

  // ── 🛡️ Super admin (flux plateforme) ───────────────────────────────────────
  // Échéances : les credentials et revues qui expirent tout seuls.
  admin_credential_due:      { icon: CalendarClock, category: 'deadlines', label: 'notif.type.admin_credential_due' },
  admin_credential_urgent:   { icon: Hourglass,     category: 'deadlines', label: 'notif.type.admin_credential_urgent' },
  admin_credential_overdue:  { icon: KeyRound,      category: 'deadlines', label: 'notif.type.admin_credential_overdue' },
  admin_credential_undated:  { icon: ListChecks,    category: 'deadlines', label: 'notif.type.admin_credential_undated' },
  // Croissance : qui arrive sur la plateforme, et qui s'active.
  admin_new_venue:           { icon: Building2,     category: 'growth',    label: 'notif.type.admin_new_venue' },
  admin_new_organizer:       { icon: UserPlus,      category: 'growth',    label: 'notif.type.admin_new_organizer' },
  admin_new_agency:          { icon: Briefcase,     category: 'growth',    label: 'notif.type.admin_new_agency' },
  admin_agency_club_lead:    { icon: Rocket,        category: 'growth',    label: 'notif.type.admin_agency_club_lead' },
  admin_showcase_claim:      { icon: Rocket,        category: 'growth',    label: 'notif.type.admin_showcase_claim' },
  admin_waitlist_signup:     { icon: Users,         category: 'growth',    label: 'notif.type.admin_waitlist_signup' },
  admin_links_pro_lead:      { icon: Rocket,        category: 'growth',    label: 'notif.type.admin_links_pro_lead' },
  // Plan 3D : un pro demande sa 3D ; un plan 2D a changé et a coupé une 3D en ligne.
  admin_vip_3d_request:      { icon: Crown,         category: 'growth',    label: 'notif.type.admin_vip_3d_request' },
  admin_vip_3d_cut:          { icon: AlertTriangle, category: 'growth',    label: 'notif.type.admin_vip_3d_cut' },
  // Inscription pro en libre-service depuis la landing (compte créé / lead).
  admin_pro_signup:          { icon: UserPlus,      category: 'growth',    label: 'notif.type.admin_pro_signup' },
  admin_pro_signup_lead:     { icon: Handshake,     category: 'growth',    label: 'notif.type.admin_pro_signup_lead' },
  admin_host_pass_lead:      { icon: Handshake,     category: 'growth',    label: 'notif.type.admin_host_pass_lead' },
  admin_host_pass_claimed:   { icon: Handshake,     category: 'growth',    label: 'notif.type.admin_host_pass_claimed' },
  // Inscription arrêtée en route, ou pro déjà inscrit qui retente (balayage
  // toutes les 15 min) ; formulaire de contact de la landing ; compte pro
  // supprimé (migration 20261103410000). Relayés au Cockpit de Paul.
  admin_pro_signup_stalled:  { icon: Hourglass,     category: 'growth',    label: 'notif.type.admin_pro_signup_stalled' },
  admin_landing_contact:     { icon: Handshake,     category: 'growth',    label: 'notif.type.admin_landing_contact' },
  admin_pro_account_deleted: { icon: UserMinus,     category: 'growth',    label: 'notif.type.admin_pro_account_deleted' },
  admin_account_product_added: { icon: UserPlus,    category: 'growth',    label: 'notif.type.admin_account_product_added' },
  // Sécurité : lien d'onboarding émis sans droit et déjà utilisé (migration 20260924130000).
  admin_security_onboarding_link: { icon: ShieldAlert, category: 'system', label: 'notif.type.admin_security_onboarding_link' },
  // Sécurité : comptes passés organisateur sans chemin serveur (migration 20260924140000).
  admin_security_self_organizer: { icon: ShieldAlert, category: 'system', label: 'notif.type.admin_security_self_organizer' },
  admin_venue_first_sale:    { icon: Rocket,        category: 'growth',    label: 'notif.type.admin_venue_first_sale' },
  // Un pro demande des crédits de campagnes push (moteur de notifications).
  admin_push_credit_request: { icon: Bell,          category: 'growth',    label: 'notif.type.admin_push_credit_request' },
  // Accuse de fin d'envoi d'une campagne Yuno (portee plateforme).
  admin_platform_campaign_sent: { icon: Mail,      category: 'growth',    label: 'notif.type.admin_platform_campaign_sent' },
  admin_campaign_closed_early: { icon: AlertTriangle, category: 'capacity', label: 'notif.type.admin_campaign_closed_early' },
  // Encaissement : ce qui empêche l'argent d'entrer, ou le fait ressortir.
  admin_stripe_onboarding_stuck: { icon: CreditCard, category: 'billing',  label: 'notif.type.admin_stripe_onboarding_stuck' },
  admin_subscription_changed:    { icon: CreditCard, category: 'billing',  label: 'notif.type.admin_subscription_changed' },
  admin_refund_spike:            { icon: Receipt,    category: 'billing',  label: 'notif.type.admin_refund_spike' },
  // Co-organisation : virement impayé à J+14 ou contesté (à trancher).
  admin_coorg_transfer_overdue:  { icon: Banknote,   category: 'billing',  label: 'notif.type.admin_coorg_transfer_overdue' },
  admin_coorg_transfer_disputed: { icon: ShieldAlert, category: 'billing', label: 'notif.type.admin_coorg_transfer_disputed' },
  admin_transfer_release_failed: { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_transfer_release_failed' },
  admin_stripe_connect_failed: { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_stripe_connect_failed' },
  admin_collab_late_sale:        { icon: Banknote,   category: 'billing',  label: 'notif.type.admin_collab_late_sale' },
  // Argent encaissé que Yuno doit traiter à la main (webhook, porte, litiges).
  admin_paid_sale_unfulfilled:   { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_paid_sale_unfulfilled' },
  admin_ticket_email_bounced:    { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_ticket_email_bounced' },
  admin_table_email_bounced:     { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_table_email_bounced' },
  admin_guest_list_email_bounced: { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_guest_list_email_bounced' },
  admin_refund_failed:           { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_refund_failed' },
  admin_invoice_failed:          { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_invoice_failed' },
  admin_credit_note_failed:      { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_credit_note_failed' },
  // E-mails de vente : quota Resend atteint (rejeu en file), table payée sans e-mail.
  admin_sale_email_quota:        { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_sale_email_quota' },
  admin_table_paid_no_email:     { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_table_paid_no_email' },
  admin_payment_disputed:        { icon: ShieldAlert, category: 'billing',  label: 'notif.type.admin_payment_disputed' },
  admin_indirect_charge_refused: { icon: AlertTriangle, category: 'billing', label: 'notif.type.admin_indirect_charge_refused' },
  // Arbitrage : ce sur quoi Yuno doit trancher.
  admin_payout_disputed:     { icon: Banknote,      category: 'compliance', label: 'notif.type.admin_payout_disputed' },
  admin_feedback_new:        { icon: MessageSquare, category: 'compliance', label: 'notif.type.admin_feedback_new' },
  admin_feedback_critical:   { icon: LifeBuoy,      category: 'compliance', label: 'notif.type.admin_feedback_critical' },
  admin_mfa_reset_requested: { icon: ShieldAlert,   category: 'compliance', label: 'notif.type.admin_mfa_reset_requested' },
  // Système : l'état de la plateforme elle-même.
  admin_maintenance_mode:    { icon: Wrench,        category: 'system',    label: 'notif.type.admin_maintenance_mode' },
  admin_venue_purged:        { icon: Building2,     category: 'system',    label: 'notif.type.admin_venue_purged' },
  admin_venue_purge_failed:  { icon: AlertTriangle, category: 'system',    label: 'notif.type.admin_venue_purge_failed' },
  admin_payments_switch:     { icon: Siren,         category: 'system',    label: 'notif.type.admin_payments_switch' },
  admin_security_burst:      { icon: ShieldAlert,   category: 'system',    label: 'notif.type.admin_security_burst' },
  admin_meta_token_invalid:  { icon: AlertTriangle, category: 'system',    label: 'notif.type.admin_meta_token_invalid' },
  // Délivrabilité e-mail (20261127110000) : envoi froid arrêté, compte à l'écart, Gmail qui range en spam.
  admin_email_cold_halted:      { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_email_cold_halted' },
  admin_email_sender_probation: { icon: ShieldAlert,   category: 'system', label: 'notif.type.admin_email_sender_probation' },
  admin_email_gmail_drop:       { icon: Siren,         category: 'system', label: 'notif.type.admin_email_gmail_drop' },
  admin_email_sender_recidive:  { icon: ShieldAlert,   category: 'system', label: 'notif.type.admin_email_sender_recidive' },
  admin_email_campaign_refocused: { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_email_campaign_refocused' },
  admin_email_daily:            { icon: Siren,         category: 'system', label: 'notif.type.admin_email_daily' },
  admin_email_google_spam:      { icon: Siren,         category: 'system', label: 'notif.type.admin_email_google_spam' },
  admin_gmail_escalation_ready: { icon: ShieldAlert,   category: 'system', label: 'notif.type.admin_gmail_escalation_ready' },
  admin_email_test_watch:       { icon: ShieldAlert,   category: 'system', label: 'notif.type.admin_email_test_watch' },
  admin_ticketing_token_invalid: { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_ticketing_token_invalid' },
  admin_ticketing_sync_failing:  { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_ticketing_sync_failing' },
  // Yuno CRM : le titulaire demande la suppression de son espace (à confirmer
  // avec lui) ; la règle de conservation n'a pas pu s'appliquer.
  admin_crm_deletion_request:    { icon: UserX,      category: 'compliance', label: 'notif.type.admin_crm_deletion_request' },
  admin_crm_retention_failed:    { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_crm_retention_failed' },
  // Yuno CRM : un incident de données approche de l'échéance CNIL (72 h).
  admin_crm_incident_deadline:   { icon: AlertTriangle, category: 'compliance', label: 'notif.type.admin_crm_incident_deadline' },
  // Yuno CRM : le calcul de nuit de l'analyse client a échoué ; « Chances de
  // venir » se décale de la réalité (journal prévu / réel).
  admin_crm_analysis_failed:     { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_crm_analysis_failed' },
  admin_crm_score_drift:         { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_crm_score_drift' },
  // Yuno CRM : le bilan du jour de la plateforme (agents, lot A5) — synchros,
  // délivrabilité, essais qui finissent, audits de prospects prêts.
  admin_crm_daily:               { icon: AlertTriangle, category: 'system', label: 'notif.type.admin_crm_daily' },
  // Yuno CRM : un compte choisi a ouvert son espace avec l'offre fondateurs (5 places).
  admin_crm_offer_claimed:       { icon: UserPlus,   category: 'growth', label: 'notif.type.admin_crm_offer_claimed' },
  admin_crm_invite_claimed:      { icon: UserPlus,   category: 'growth', label: 'notif.type.admin_crm_invite_claimed' },
  // Yuno CRM : un compte demande l'accès au SMS (bêta privée, 20261029100000).
  admin_crm_sms_access_request:  { icon: MessageSquare, category: 'growth', label: 'notif.type.admin_crm_sms_access_request' },
  admin_push_queue_stuck:    { icon: Radio,         category: 'system',    label: 'notif.type.admin_push_queue_stuck' },
  admin_orphan_profiles:     { icon: UserX,         category: 'system',    label: 'notif.type.admin_orphan_profiles' },
  // 🛟 Accès assisté Yuno (support) — flux club + organisateur.
  support_access_requested:  { icon: LifeBuoy,      category: 'people',    label: 'notif.type.support_access_requested' },
  support_access_session:    { icon: ShieldAlert,   category: 'people',    label: 'notif.type.support_access_session' },
  support_access_ended:      { icon: LifeBuoy,      category: 'people',    label: 'notif.type.support_access_ended' },
  // Flux super admin : un pro vient d'ouvrir la porte, la session est ouvrable.
  admin_support_access_ready:{ icon: LifeBuoy,      category: 'growth',    label: 'notif.type.admin_support_access_ready' },
};

export const CATEGORY_META: Record<string, { label: string; color: string }> = {
  revenue:    { label: 'notif.cat.revenue',    color: 'text-emerald-400' },
  capacity:   { label: 'notif.cat.capacity',   color: 'text-orange-400'  },
  events:     { label: 'notif.cat.events',     color: 'text-blue-400'    },
  bookings:   { label: 'notif.cat.bookings',   color: 'text-violet-400'  },
  people:     { label: 'notif.cat.people',     color: 'text-purple-400'  },
  marketing:  { label: 'notif.cat.marketing',  color: 'text-pink-400'    },
  liveops:    { label: 'notif.cat.liveops',    color: 'text-red-400'     },
  // Catégories propres au flux super admin.
  deadlines:  { label: 'notif.cat.deadlines',  color: 'text-amber-400'   },
  growth:     { label: 'notif.cat.growth',     color: 'text-emerald-400' },
  billing:    { label: 'notif.cat.billing',    color: 'text-sky-400'     },
  compliance: { label: 'notif.cat.compliance', color: 'text-rose-400'    },
  system:     { label: 'notif.cat.system',     color: 'text-slate-300'   },
};

export function getNotifDef(type: string): NotifDef {
  return NOTIF_CATALOGUE[type] ?? { icon: Info, category: 'other', label: type };
}

export const PRIORITY_CONFIG = {
  urgent: {
    dot: 'bg-[#E8192C]',
    badge: 'bg-[rgba(232,25,44,0.15)] text-[#E8192C] border-[rgba(232,25,44,0.25)]',
    glow: 'shadow-[0_0_12px_rgba(232,25,44,0.18)]',
    icon: 'text-[#E8192C]',
    label: 'notif.prio.urgent',
  },
  high: {
    dot: 'bg-orange-400',
    badge: 'bg-orange-400/10 text-orange-400 border-orange-400/20',
    glow: 'shadow-[0_0_8px_rgba(251,146,60,0.12)]',
    icon: 'text-orange-400',
    label: 'notif.prio.high',
  },
  normal: {
    dot: 'bg-blue-400',
    badge: 'bg-blue-400/10 text-blue-400 border-blue-400/20',
    glow: '',
    icon: 'text-blue-400',
    label: 'notif.prio.normal',
  },
  low: {
    dot: 'bg-white/20',
    badge: 'bg-white/5 text-white/30 border-white/10',
    glow: '',
    icon: 'text-white/30',
    label: 'notif.prio.low',
  },
} as const;

// ─── Scope-aware feed config ──────────────────────────────────────────────────
// Owner/manager read the venue inbox; organizers read their own; the super
// admin reads the platform one. One config object drives the table name, the
// filter column/value and the realtime channel filter so every consumer
// (page + bell) queries the right place.

export interface FeedConfig {
  table: 'staff_notifications' | 'organizer_notifications' | 'admin_notifications' | 'affiliate_app_notifications';
  filterColumn: 'venue_id' | 'organizer_user_id' | 'scope' | 'feed_key';
  filterValue: string;
  /** Dashboard root this feed belongs to (`/owner`, `/organizer-app`, `/admin`…). */
  basePath: string;
  /** Path to the full notifications inbox for this scope. */
  pagePath: string;
  /** Postgres-changes filter string for the realtime subscription. */
  realtimeFilter: string;
  /** Stable channel suffix. */
  channelKey: string;
  /** Notification types never shown nor counted in this feed. */
  hiddenTypes?: readonly string[];
}

/**
 * The platform inbox. It has no per-user key — there is one super admin feed —
 * so the constant `scope` column stands in as the filter, keeping the shape
 * identical to the two scoped feeds. Its page lives at `/admin/alerts` and not
 * `/admin/notifications`, which is already the automatic-push registry.
 */
export const ADMIN_HIDDEN_TYPES = [
  'admin_credential_due', 'admin_credential_urgent', 'admin_credential_overdue', 'admin_credential_undated',
] as const;

export const ADMIN_FEED_CONFIG: FeedConfig = {
  table: 'admin_notifications',
  filterColumn: 'scope',
  filterValue: 'platform',
  basePath: '/admin',
  pagePath: '/admin/alerts',
  realtimeFilter: 'scope=eq.platform',
  channelKey: 'admin_platform',
  // Registre des échéances retiré de l'admin : ses alertes ne s'affichent plus.
  hiddenTypes: ADMIN_HIDDEN_TYPES,
};

/**
 * Le flux affilié suit le même modèle que les trois autres inboxes, avec une
 * clé de filtre unique `feed_key` : `admin:<affiliate_id>` pour le chef
 * d'agence (lu aussi par les managers), `member:<member_id>` pour le flux
 * personnel d'un promoteur. Une seule colonne = compatible telle quelle avec
 * la cloche partagée (un eq + un filtre realtime).
 */
export function getAffiliateFeedConfig(feedKey: string, pagePath = '/affiliate/inbox'): FeedConfig {
  return {
    table: 'affiliate_app_notifications',
    filterColumn: 'feed_key',
    filterValue: feedKey,
    basePath: '/affiliate',
    // La Console agence passe '/agency-app/inbox' (miroir sans mur MFA) ; les
    // membres/managers gardent l'inbox affiliée par défaut.
    pagePath,
    realtimeFilter: `feed_key=eq.${feedKey}`,
    channelKey: `aff_${feedKey.replace(':', '_')}`,
  };
}

export function getFeedConfig(params: {
  scope: 'venue' | 'organizer' | 'admin';
  venueId: string | null;
  organizerUserId: string | null;
  basePath: string;
}): FeedConfig | null {
  const { scope, venueId, organizerUserId, basePath } = params;
  if (scope === 'admin') return ADMIN_FEED_CONFIG;
  if (scope === 'organizer') {
    if (!organizerUserId) return null;
    return {
      table: 'organizer_notifications',
      filterColumn: 'organizer_user_id',
      filterValue: organizerUserId,
      basePath,
      pagePath: `${basePath}/notifications`,
      realtimeFilter: `organizer_user_id=eq.${organizerUserId}`,
      channelKey: `org_${organizerUserId}`,
    };
  }
  if (!venueId) return null;
  return {
    table: 'staff_notifications',
    filterColumn: 'venue_id',
    filterValue: venueId,
    basePath,
    pagePath: `${basePath}/notifications`,
    realtimeFilter: `venue_id=eq.${venueId}`,
    channelKey: `venue_${venueId}`,
  };
}

// ─── Click-through routing ────────────────────────────────────────────────────
// Maps a notification to the most relevant in-app destination for the scope it
// belongs to. Scope-aware because the same notification type lives behind
// different routes for an owner (`/owner`), a manager (`/manager`) and an
// organizer (`/organizer-app`) — e.g. only owners have a per-event collab
// dashboard. Returns `null` when there is no good destination for this scope,
// in which case a click just marks the notification as read without navigating.

/** Service VIP de la Console du destinataire (club, manager, organisateur). */
export function vipServiceLink(basePath: string, eventId?: string | null): string {
  const base = `${basePath}/vip-service`;
  return eventId ? `${base}?event=${eventId}` : base;
}

/** Plan de salle, onglet 3D, de la Console du destinataire (club, manager, organisateur). */
export function vip3dPlanLink(basePath: string, eventId?: string | null): string {
  const base = `${basePath}/vip/plan?tab=3d`;
  return eventId ? `${base}&event=${eventId}` : base;
}

export function notifLink(n: AppNotif, config: FeedConfig): string | null {
  const basePath = config.basePath;
  const isOrganizer = config.table === 'organizer_notifications';
  const isOwner = basePath === '/owner';
  const isManager = basePath === '/manager';

  // The platform feed shares nothing with the two dashboard feeds — different
  // types, different routes — so it branches out before the shared switch.
  if (config.table === 'admin_notifications') return adminNotifLink(n);
  // Même logique pour le flux affilié : types et routes qui lui sont propres.
  if (config.table === 'affiliate_app_notifications') return affiliateNotifLink(n);
  const metaEventId = typeof n.metadata?.event_id === 'string' ? n.metadata.event_id : null;
  const eventId = n.event_id ?? metaEventId;
  // Sale notifications carry the order/ticket/reservation id in reference_id, so
  // the orders page can auto-open that exact order's detail (the one just placed).
  const orderFocus = n.reference_id ? `&focus=${n.reference_id}` : '';

  switch (n.notification_type) {
    // Co-event collaboration (per-night). Owners get the per-event collab
    // dashboard; organizers only have the collaborations list; managers have
    // no collab surface.
    case 'collab_request':
    case 'collab_accepted':
    case 'collab_action_request':
    case 'collab_action_scheduled':
    case 'collab_action_done':
    case 'collab_action_rejected':
    case 'collab_message':
      if (isOwner) return eventId ? `/owner/collab/event/${eventId}` : '/owner/collaborations';
      if (isOrganizer) return `${basePath}/collaborations`;
      return null;
    case 'collab_external_added':
      if (isOwner) return eventId ? `/owner/collab/event/${eventId}` : '/owner/collaborations';
      if (isOrganizer) return eventId ? `${basePath}/events/${eventId}` : `${basePath}/collaborations`;
      return null;

    // Co-event ops going live (tables / ticketing). Point each party straight at
    // the relevant event surface: owners to the per-event collab dashboard,
    // organizers to their event detail page.
    case 'collab_tables_online':
    case 'collab_tickets_online':
      if (isOwner) return eventId ? `/owner/collab/event/${eventId}` : '/owner/collaborations';
      if (isOrganizer) return eventId ? `${basePath}/events/${eventId}` : `${basePath}/collaborations`;
      return null;

    // Allocation guest list : on ouvre la page Guest list SUR la bonne soirée
    // (sans ?event= elle retombe sur la 1re de la liste). Le manager gère aussi
    // la guest list, il a donc droit au même lien. Même page pour une
    // inscription dont l'e-mail a rebondi : le pro y retrouve la personne.
    case 'guest_list_allocation_request':
    case 'guest_list_allocation_granted':
    case 'guest_list_allocation_denied':
    case 'guest_list_email_bounced':
      if (isOwner || isManager || isOrganizer) {
        return eventId ? `${basePath}/guest-list?event=${eventId}` : `${basePath}/guest-list`;
      }
      return null;

    // Co-organisation : tout mène à la page co-organisation de la soirée.
    case 'cohost_invited':
    case 'host_pass_claimed':
    case 'cohost_accepted':
    case 'cohost_declined':
    case 'cohost_removed':
    case 'coorg_deal_to_sign':
    case 'coorg_deal_active':
    case 'coorg_settlement_to_approve':
    case 'coorg_transfer_due':
    case 'coorg_transfer_due_soon':
    case 'coorg_transfer_overdue':
    case 'coorg_transfer_escalated':
    case 'coorg_transfer_nudge':
    case 'coorg_iban_needed':
    case 'coorg_transfer_sent':
    case 'coorg_confirm_reminder':
    case 'coorg_transfer_received':
    case 'coorg_transfer_disputed':
    case 'coorg_transfer_auto_disputed':
    case 'coorg_transfer_resolved':
      // Même cycle de virement pour un contrat collab réglé SANS Stripe
      // (source 'collab') : on ouvre la page de la co-soirée, où vit sa carte
      // « Règlement par virement », pas la page co-organisation.
      if (n.metadata?.source === 'collab' && eventId) {
        if (isOwner) return `/owner/collab/event/${eventId}`;
        if (isOrganizer) return `${basePath}/events/${eventId}`;
      }
      if (isOwner || isOrganizer) {
        return eventId ? `${basePath}/coorg/${eventId}` : `${basePath}/collaborations?tab=nights`;
      }
      return null;

    // Account-level partnerships.
    case 'partner_request':
    case 'partner_accepted':
    case 'connection_accepted':
      if (isOrganizer) return `${basePath}/partners`;
      if (isOwner) return '/owner/collaborations';
      return null;

    // DJ booking responses (owner + organizer book DJs).
    case 'dj_booking_accepted':
    case 'dj_booking_declined':
      return isManager ? null : `${basePath}/book-dj`;

    // Ticket sale → the orders page, tickets tab, opened on the sale just made.
    case 'ticket_sale':
    case 'ticket_email_bounced':
      return `${basePath}/orders?tab=tickets${orderFocus}`;
    // Ticketing capacity alerts stay on the ticketing management page.
    case 'ticket_round_warning':
    case 'ticket_round_sold_out':
      return `${basePath}/ticketing`;

    // Nouvelle table / récap de la veille → le Service VIP de la soirée : c'est
    // la page que voit tout gestionnaire (Commandes exige l'accès aux finances).
    case 'table_booked':
    case 'table_eve_recap':
      return vipServiceLink(basePath, eventId);
    // E-mail de table non livré : la fiche est dans Commandes › Tables VIP.
    case 'table_email_bounced':
      return `${basePath}/orders?tab=vip${orderFocus}`;
    // VIP capacity alerts (owner has a tables page; organizer has no such surface).
    case 'tables_warning':
    case 'tables_sold_out':
      return isOrganizer ? null : `${basePath}/tables`;

    // Drink order (venue scope only) → the orders page, drinks tab.
    case 'new_order':
      return isOrganizer ? null : `${basePath}/orders?tab=drinks${orderFocus}`;
    case 'refund_issued':
      return `${basePath}/refunds`;
    // Le club qui tient les tables a remboursé (ou demande de rembourser) une table encaissée par l'organisateur.
    case 'collab_refund_by_partner':
    case 'collab_refund_request':
      return `${basePath}/refunds`;

    // Promoter conversions.
    case 'promoter_sale':
      return eventId ? `${basePath}/promoters/event/${eventId}` : `${basePath}/guest-list`;

    // Line-up reminder.
    case 'lineup_reminder':
      if (isOrganizer && eventId) return `${basePath}/events/${eventId}`;
      return `${basePath}/events`;

    // Bilan du lendemain → le Rapport de soirée.
    case 'night_recap':
      if (isManager) return null;
      return eventId ? eventReportHref(`${basePath}/analytics`, eventId) : `${basePath}/analytics`;

    // Event lifecycle.
    case 'event_starting':
    case 'event_ended':
      if (isOrganizer && eventId) return `${basePath}/events/${eventId}`;
      return `${basePath}/analytics`;

    // Marketing.
    case 'campaign_sent':
      return isManager ? null : `${basePath}/campaigns`;
    case 'automation_suggested':
      return isManager ? null : `${basePath}/campaigns/automations`;

    // CRM.
    case 'favorite_added':
      return `${basePath}/clients`;

    // Plan 3D : la page Plan de salle, onglet 3D (sur la soirée pour un organisateur).
    case 'vip_3d_live':
    case 'vip_3d_outdated':
    case 'vip_3d_refused':
      return vip3dPlanLink(basePath, eventId);

    // Staff (owner/manager only).
    case 'staff_login':
      return isOrganizer ? null : `${basePath}/staff`;

    // Live ops (owner/manager). La commande oubliée et la table à risque
    // ouvrent la commande/réservation exacte ; le reste ramène au centre de
    // commandement.
    case 'liveops_order_stuck':
      return isOrganizer ? null : `${basePath}/orders?tab=drinks${orderFocus}`;
    case 'liveops_vip_no_show':
    case 'liveops_min_spend_risk':
      return isOrganizer ? null : `${basePath}/orders?tab=vip${orderFocus}`;
    case 'liveops_bar_backlog':
    case 'liveops_door_slow':
    case 'liveops_capacity_80':
    case 'liveops_capacity_95':
    case 'liveops_refund_spike':
    case 'liveops_revenue_goal':
    case 'liveops_incident':
      return isOrganizer ? null : `${basePath}/live`;

    // Accès assisté Yuno : toujours vers le panneau de consentement, quel que
    // soit le dashboard — c'est là que le pro accepte, révoque et lit le journal.
    case 'support_access_requested':
    case 'support_access_session':
    case 'support_access_ended':
      return isOrganizer ? '/organizer-app/support-access' : `${basePath}/support-access`;

    // Yuno CRM : la billetterie connectée se règle dans Intégrations
    // (propriétaire du club ou organisateur — un manager n'y a pas accès).
    case 'ticketing_token_invalid':
    case 'ticketing_import_done':
      if (isOrganizer) return '/organizer-app/integrations';
      return isOwner ? '/owner/integrations' : null;

    default:
      return null;
  }
}

/**
 * Affiliate-feed routing. Admin-feed types point at the agency surface where
 * the decision gets made; member-feed types point at the promoter's own space.
 */
function affiliateNotifLink(n: AppNotif): string | null {
  switch (n.notification_type) {
    case 'aff_new_assignment':
      return '/affiliate/promoteur';
    case 'aff_url_submitted':
      return '/affiliate/assignments';
    case 'aff_linktree_pending':
      return '/affiliate/members';
    case 'aff_linktree_approved':
    case 'aff_linktree_rejected':
      return '/affiliate/promoteur/linktree';
    case 'aff_contract_signed':
    case 'aff_contract_status':
      return '/agency-app/clubs';
    case 'aff_missing_ticket_url':
      return '/affiliate/events';
    case 'aff_team_message': {
      const actionUrl = typeof n.metadata?.action_url === 'string' ? n.metadata.action_url : null;
      return actionUrl && actionUrl.startsWith('/') ? actionUrl : '/affiliate/inbox';
    }
    default:
      return null;
  }
}

/**
 * Platform-feed routing. Every alert points at the admin surface where the
 * matching decision gets made, so a click is one step from the fix rather than
 * from a search. Deadline alerts land back on the alerts page itself, where the
 * registry and its "renewed today" button live.
 */
/**
 * Lien d'une alerte plateforme. Les règles ci-dessous parlent encore les
 * anciennes adresses ; la refonte de l'admin (16/11) les range à leur
 * nouvelle place en un seul endroit (src/admin/redirects.ts).
 */
function adminNotifLink(n: AppNotif): string | null {
  const link = adminNotifLinkLegacy(n);
  return link ? currentAdminHref(link) : null;
}

/** Fiche unique d'un pro dans l'admin (`/admin/pros/<type>:<id>`). */
function proHref(kind: 'venue' | 'org' | 'agency', id: string): string {
  return `/admin/pros/${kind}:${encodeURIComponent(id)}`;
}

/** Une clé de portée CRM (`venue:…` | `org:…`) → la fiche du pro, sinon null. */
function scopeHref(key: string | null | undefined): string | null {
  if (!key) return null;
  if (key.startsWith('venue:')) return proHref('venue', key.slice(6));
  if (key.startsWith('org:')) return proHref('org', key.slice(4));
  return null;
}

function adminNotifLinkLegacy(n: AppNotif): string | null {
  const ref = n.reference_id;

  switch (n.notification_type) {
    case 'admin_credential_due':
    case 'admin_credential_urgent':
    case 'admin_credential_overdue':
    case 'admin_credential_undated':
      return '/admin/today/alerts';

    case 'admin_new_venue':
    case 'admin_venue_first_sale':
    case 'admin_stripe_onboarding_stuck':
      return ref ? proHref('venue', ref) : '/admin/pros?type=club';

    case 'admin_new_organizer':
      return ref ? proHref('org', ref) : '/admin/pros?type=organizer';

    // Accès assisté prêt : atterrir directement sur la fiche du pro, là où vit
    // le bouton « Ouvrir une session ».
    case 'admin_support_access_ready': {
      // Un compte Yuno CRM : sa page d'Accès assisté dans l'Admin CRM (20261019420000).
      // Une seule page d'accès assisté, Billetterie et CRM (Pros › Accès assisté).
      return '/admin/pros/support';
    }

    case 'admin_new_agency':
      return ref ? proHref('agency', ref) : '/admin/pros?type=agency';

    // Délivrabilité e-mail : la carte « Reprise Gmail » de Santé technique.
    case 'admin_email_cold_halted':
    case 'admin_email_sender_probation':
    case 'admin_email_gmail_drop':
    case 'admin_email_sender_recidive':
    case 'admin_email_campaign_refocused':
    case 'admin_email_daily':
    case 'admin_email_google_spam':
    case 'admin_gmail_escalation_ready':
    case 'admin_email_test_watch':
      return '/admin/comms/deliverability';

    // Quota email : atterrir sur la fiche du compte concerné.
    case 'admin_email_quota_80':
    case 'admin_email_quota_100': {
      const v = typeof n.metadata?.venue_id === 'string' ? n.metadata.venue_id : null;
      const o = typeof n.metadata?.organizer_user_id === 'string' ? n.metadata.organizer_user_id : null;
      return v ? proHref('venue', v) : o ? proHref('org', o) : '/admin/comms/deliverability';
    }

    // Campagne fermée avec des destinataires en attente : la fiche du compte
    // qui l'a envoyée (le rapport n'est lisible que par lui).
    case 'admin_campaign_closed_early': {
      const v = typeof n.metadata?.venue_id === 'string' ? n.metadata.venue_id : null;
      const o = typeof n.metadata?.organizer_user_id === 'string' ? n.metadata.organizer_user_id : null;
      return v ? proHref('venue', v) : o ? proHref('org', o) : '/admin/comms';
    }

    case 'admin_agency_club_lead':
      return '/admin/agencies';

    // Lead pro « Ouvrir un club » : les coordonnées vivent dans le corps de
    // l'alerte elle-même — on reste sur la page des alertes.
    case 'admin_pro_lead':
      return '/admin/alerts';

    // Demande d'activation d'un compte vitrine : la section « Demandes
    // d'activation » et le bouton Inviter vivent sur la page des accès démo.
    case 'admin_showcase_claim':
      return '/admin/demo-access';

    case 'admin_waitlist_signup':
      return '/admin/links?tab=waitlist';

    // Un lead pro de la page bio se traite dans Pros › Prospects (refonte de l'admin).
    case 'admin_links_pro_lead':
      return '/admin/pros/prospects';

    // Virements à trancher : Argent › À régler (refonte de l'admin, lot 4).
    case 'admin_coorg_transfer_overdue':
    case 'admin_coorg_transfer_disputed':
      return '/admin/money/issues#transfers';

    // Exploitation Stripe des co-soirées : jambe qui ne part pas, vente payée
    // après le décompte. On ouvre la soirée dans l'admin.
    case 'admin_transfer_release_failed':
    case 'admin_collab_late_sale':
    case 'admin_indirect_charge_refused':
      return n.event_id ? `/admin/events?q=${n.event_id}` : '/admin/orders';

    // Une vente payée à traiter à la main : la liste des commandes.
    case 'admin_ticket_email_bounced':
    case 'admin_table_email_bounced':
    case 'admin_guest_list_email_bounced':
    case 'admin_sale_email_quota':
      return '/admin/money/orders';

    // Ce qui demande une action d'argent : Argent › À régler (lot 4).
    case 'admin_paid_sale_unfulfilled':
    case 'admin_refund_failed':
    case 'admin_invoice_failed':
    case 'admin_credit_note_failed':
    case 'admin_table_paid_no_email':
    case 'admin_payment_disputed':
      return '/admin/money/issues#alerts';

    // Plans 3D : la demande s'ouvre dans la liste (une coupure porte l'id de sa demande d'origine quand il y en a une).
    case 'admin_vip_3d_request':
      return ref ? `/admin/pros/plans-3d?open=${encodeURIComponent(ref)}` : '/admin/pros/plans-3d';
    case 'admin_vip_3d_cut': {
      const request = typeof n.metadata?.request_id === 'string' ? n.metadata.request_id : null;
      if (request) return `/admin/pros/plans-3d?open=${encodeURIComponent(request)}`;
      return ref ? `/admin/pros/plans-3d?package=${encodeURIComponent(ref)}` : '/admin/pros/plans-3d';
    }

    case 'admin_pro_signup':
    case 'admin_pro_signup_lead':
    case 'admin_pro_signup_stalled':
    case 'admin_pro_account_deleted':
      return '/admin/pros/prospects';

    // Le message vit dans le corps de l'alerte elle-même.
    case 'admin_host_pass_lead':
    case 'admin_host_pass_claimed':
    case 'admin_landing_contact':
      return '/admin/alerts';

    // Un compte a ouvert l'autre produit (Billetterie ⇄ CRM) : sa fiche.
    case 'admin_account_product_added': {
      const ref = n.reference_id ?? '';
      return scopeHref(ref) ?? '/admin/pros';
    }

    // Demande de crédits push : l'onglet Crédits du moteur de notifications,
    // cherché sur le compte demandeur (reference_id = 'venue:…' / 'org:…').
    case 'admin_push_credit_request': {
      const name = typeof n.metadata?.name === 'string' ? n.metadata.name : '';
      return `/admin/notifications?tab=credits${name ? `&q=${encodeURIComponent(name)}` : ''}`;
    }

    // Stripe a refusé d'ouvrir le compte connecté d'un pro : on ouvre sa fiche.
    case 'admin_stripe_connect_failed':
      if (!n.reference_id) return '/admin/alerts';
      return proHref(n.reference_type === 'venue' ? 'venue' : 'org', n.reference_id);

    case 'admin_security_self_organizer':
      return '/admin/pros?type=organizer';

    case 'admin_security_onboarding_link': {
      const v = typeof n.metadata?.venue_id === 'string' ? n.metadata.venue_id : null;
      return v ? proHref('venue', v) : '/admin/today/alerts';
    }

    // Le rapport de la campagne, pas la liste : l'alerte annonce un resultat.
    case 'admin_platform_campaign_sent':
      return n.reference_id ? `/admin/marketing/email/${n.reference_id}/report` : '/admin/marketing';

    case 'admin_subscription_changed':
      return '/admin/money/crm';

    case 'admin_refund_spike':
      return '/admin/money/orders?status=refunded';

    // Pas de page dédiée aux règlements promoteur côté admin : la fiche de
    // l'organisateur ou du club concerné est le point d'atterrissage.
    case 'admin_payout_disputed':
      return ref ? `/admin/people/${ref}` : '/admin/revenue';

    case 'admin_feedback_new':
    case 'admin_feedback_critical':
      return '/admin/today/feedback';

    case 'admin_mfa_reset_requested':
      return ref ? `/admin/people/${ref}` : '/admin/people';

    case 'admin_maintenance_mode':
    case 'admin_payments_switch':
      return '/admin/system/switches';

    // Le club purgé n'existe plus : la liste des clubs est le seul point
    // d'atterrissage qui reste vrai (une purge ratée se relance de la fiche du club).
    case 'admin_venue_purged':
    case 'admin_venue_purge_failed':
      return '/admin/pros?type=club';

    case 'admin_security_burst':
      return '/admin/legal/audit';

    case 'admin_push_queue_stuck':
      return '/admin/push';

    // Un profil sans compte ne s'ouvre nulle part : l'annuaire est le seul
    // endroit d'où on peut comparer les deux lignes d'un même email.
    case 'admin_orphan_profiles':
      return '/admin/people';

    // Connecteur de billetterie (Yuno CRM) : la fiche du club ou de l'orga.
    case 'admin_ticketing_token_invalid':
    case 'admin_ticketing_sync_failing': {
      const scopeKey = typeof n.metadata?.scope === 'string' ? n.metadata.scope : '';
      return scopeHref(scopeKey) ?? '/admin/today/alerts';
    }

    case 'admin_crm_incident_deadline':
      return '/admin/legal/incidents';

    case 'admin_crm_daily':
      return '/admin/system/connectors?tab=day';

    // Invitations Yuno CRM (offre fondateurs comprise) : Admin CRM › Inviter.
    case 'admin_crm_offer_claimed':
    case 'admin_crm_invite_claimed':
      return '/admin/pros/invite';

    // Analyse client d'un espace Yuno CRM et demande d'accès SMS (carte « SMS ·
    // bêta privée ») : le tiroir du compte dans l'Admin CRM (référence = clé de
    // portée, qui est l'identifiant du compte).
    case 'admin_crm_analysis_failed':
    case 'admin_crm_score_drift':
    case 'admin_crm_sms_access_request':
      return scopeHref(n.reference_id) ?? '/admin/pros?product=crm';

    // Réglages d'un espace Yuno CRM (référence = clé de portée).
    // Une demande de suppression : le registre RGPD (échéance d'un mois).
    case 'admin_crm_deletion_request':
      return '/admin/legal/requests';

    case 'admin_crm_retention_failed':
      return scopeHref(n.reference_id) ?? '/admin/today/alerts';

    default:
      return null;
  }
}
