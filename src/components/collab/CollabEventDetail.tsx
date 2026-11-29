import { canSideEdit, type CollabDomain } from '@/utils/collabResponsibilities';
import { CollabOperationsPreview } from './CollabOperationsPreview';
import { CollabPreviewDialog } from './CollabPreviewDialog';
import { GuestListRequestAlert } from '@/components/owner/guest-list/GuestListRequestAlert';
import { OrgEventFormDialog } from '@/components/organizer-app/OrgEventFormDialog';
import { useEffect, useRef, useState, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { fetchMyVenuePrivate } from '@/lib/venuePrivate';
import { useActingOrganizer } from '@/hooks/useActingOrganizer';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { translate } from '@/i18n/orgTranslate';
import {
  ArrowLeft, Copy, ExternalLink, Ticket, BarChart3, ScanLine, AlertCircle, CreditCard,
  Sparkles, Radio, Loader2, Lock, Eye, CalendarClock, Building2, Megaphone, Music, Users,
  LayoutGrid, TrendingUp, Wine, UserPlus, Trophy, UsersRound, Target, Pencil, Check, X,
  ChevronDown, ChevronRight, FileText, MessageSquare, Euro, Settings2,
  Disc3, Armchair, ConciergeBell, ShoppingBag, Percent, UserCheck,
} from 'lucide-react';
import { collabToolHref, collabToolPaths, collabEventHref, type CollabTool } from '@/lib/collabTrail';
import { CollabActionControls } from '@/components/collab/CollabActionControls';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import { toast } from 'sonner';
import { useOrganizerStripe } from '@/hooks/useOrganizerStripe';
import { useEventCollabContract } from '@/hooks/useEventCollabContract';
import { useEventNetGain } from '@/hooks/useEventNetGain';
import { PARIS_TIMEZONE } from '@/lib/timezone';
import { TICKETS_MARKETING_LIVE } from '@/lib/ticketsMarketing';
import { useCollabReadOnly } from '@/hooks/useCollabReadOnly';
import { SplitContractBanner } from '@/components/SplitContractBanner';
import { ExternalAgreementCard } from '@/components/collab/ExternalAgreementCard';
import { useCollabOrgCanAct } from '@/hooks/useCollabOrgCanAct';
import { TiersRecap } from '@/components/collab/TieredRemunerationEditor';
import { CollabMessageThread } from '@/components/collab/CollabMessageThread';
import { PayoutStatusNote } from '@/components/collab/PayoutStatusNote';
import { CollabMoneyPanel, type PillarStat, type TransferInfo } from '@/components/collab/CollabMoneyPanel';
import { CollabTransferStatementCard } from '@/components/collab/CollabTransferStatementCard';
import { getCollabTransferStatement, getEventPresenters, type CollabTransferStatement, type EventPresenter } from '@/lib/coorg';
import { CollabTableSettlementCard } from '@/components/collab/CollabTableSettlementCard';
import { CollabNightClosingCard } from '@/components/collab/CollabNightClosingCard';
import { CollabJourney } from '@/components/collab/CollabJourney';
import { CollabConversionClose } from '@/components/collab/CollabConversionClose';
import { OrgEventTablesPanel } from '@/components/organizer-app/OrgEventTablesPanel';
import { OrgEventDrinksMenu } from '@/components/organizer-app/OrgEventDrinksMenu';
import { OrgBilletterieDialog } from '@/components/organizer-app/OrgBilletterieDialog';
import { EventLiveModule } from '@/components/owner/co-event/EventLiveModule';
import { EventPostAnalysisView } from '@/components/owner/co-event/EventPostAnalysisView';
import { OwnerHeader } from '@/components/OwnerHeader';
import { ticketRevenue, tableRevenue, orderRevenue } from '@/utils/fees';
import { getEffectiveSplit } from '@/utils/coEventSplit';
import { isTieredRules, isExternalAgreement, isTransferSettlement, normalizeSplitRules, readRemuneration } from '@/lib/splitRules';
import { computeNightClosing, type ClosingComputeResult } from '@/lib/collabNightClosing';
import {
  OrgPage, OrgCard, OrgPill, OrgButton,
  RED, T1, T2, T3, BORDER, INNER_BG,
} from '@/components/org-ui';
import type { Tables } from '@/integrations/supabase/types';
import type { LucideIcon } from 'lucide-react';
import { publicUrl } from '@/lib/native';
import { formatMoneyAuto } from '@/lib/money';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';

type ViewerRole = 'venue' | 'organizer';
type Phase = 'before' | 'live' | 'after';

/** Columns actually selected on `events` by this dashboard. */
type CollabEvent = Pick<Tables<'events'>,
  'id' | 'title' | 'description' | 'poster_url' | 'start_at' | 'end_at' | 'is_active'
  | 'visibility' | 'discovery_status' | 'ticketing_enabled' | 'organizer_user_id'
  | 'partner_organizer_id' | 'venue_id' | 'partner_venue_id' | 'event_mode'
  | 'collab_responsibilities' | 'revenue_split_rules' | 'split_locked_at'
  | 'collab_goal_type' | 'collab_goal_value' | 'collab_paused_at'>;

function computePhase(startAt: string, endAt: string): Phase {
  const now = Date.now();
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  if (Number.isFinite(start) && now < start) return 'before';
  if (Number.isFinite(end) && now <= end) return 'live';
  return 'after';
}

interface Stats {
  sold: number;
  ticketsSold: number;
  caSoiree: number;
  myShare: number;
  checkins: number;
  tableGuests: number;
  glEntries: number;
  /** Détail par pilier pour le panneau argent (drinks null = non chargé, côté orga). */
  ticketPillar: PillarStat;
  tablePillar: PillarStat;
  drinkPillar: PillarStat | null;
}

/**
 * Shared collaboration event dashboard rendered for BOTH the club (viewerRole="venue",
 * /owner/collab/event/:id) and the organizer (viewerRole="organizer",
 * /organizer-app/events/:id). The layout follows the organizer design; every
 * transparency surface (revenue, splits, contract, communication, audience, verdict,
 * orders, invoices) is shown to both sides so the two entities see the same information.
 * Money is scoped to the viewer's own share; management actions stay role-specific.
 */
export default function CollabEventDetail({ viewerRole }: { viewerRole: ViewerRole }) {
  const { eventId } = useParams<{ eventId: string }>();
  // Les cartes de OwnerCollaborations pointent ici avec ?tab=tickets|tables|
  // guestlist|invoices : ces tables vivent dans le tiroir replié — on l'ouvre
  // et on défile jusqu'à la bonne carte, sinon le lien est un cul-de-sac.
  const [searchParams] = useSearchParams();
  const focusTab = searchParams.get('tab');
  const { user } = useAuth();
  const { language } = useLanguage();
  const fmt = useNumberFormat();
  const navigate = useNavigate();
  const t = (fr: string, en: string, es?: string) => translate(language, fr, en, es);
  // Anciens liens (`?tab=tickets|tables|guestlist|invoices`, cartes du hub, alertes
  // déjà émises) : ces listes vivent désormais dans la page « Ventes de la soirée ».
  useEffect(() => {
    if (!eventId || !focusTab || !['guestlist', 'tickets', 'tables', 'invoices'].includes(focusTab)) return;
    navigate(`${collabEventHref(viewerRole === 'venue' ? 'venue' : 'organizer', eventId, 'sales')}?tab=${focusTab}`, { replace: true });
  }, [eventId, focusTab, viewerRole, navigate]);

  const isVenue = viewerRole === 'venue';
  const isOrganizer = viewerRole === 'organizer';
  // Côté organisateur, le scope est l'ORGANISATION (fondateur ou équipe),
  // jamais le compte : un membre d'équipe voyait « Soirée introuvable ».
  const { organizerId: actingOrganizerId } = useActingOrganizer({ enabled: isOrganizer });
  const orgScopeId = actingOrganizerId ?? user?.id ?? null;
  // Côté du spectateur pour l'axe RESPONSABILITÉS : la billetterie peut être
  // confiée au club seul sur n'importe quelle co-soirée, pas seulement en
  // org_hosted. On lit le domaine, pas le mode.
  const viewerSide: 'venue' | 'organizer' = isVenue ? 'venue' : 'organizer';
  // Proposer / signer / amender : fondateur ou admin d'équipe côté orga
  // (miroir de collab_org_can_act). Un éditeur lit le contrat, sans bouton.
  const collabCanAct = useCollabOrgCanAct(viewerSide);

  const [event, setEvent] = useState<CollabEvent | null>(null);
  const [clubName, setClubName] = useState('');
  // Co-hôtes (co-organisation) : la soirée est aussi à eux, l'en-tête les nomme.
  const [cohosts, setCohosts] = useState<EventPresenter[]>([]);
  useEffect(() => {
    if (!eventId) return;
    let active = true;
    getEventPresenters(eventId)
      .then((rows) => { if (active) setCohosts((rows ?? []).filter((r) => r.role === 'cohost')); })
      .catch(() => { if (active) setCohosts([]); });
    return () => { active = false; };
  }, [eventId]);
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState<string | null>(null);
  const [myVenue, setMyVenue] = useState<{ id: string; name: string } | null>(null);
  // Club sans Stripe Connect = sa part de chaque vente ne peut pas lui être
  // versée (transfer failed). On l'avertit AVANT la première vente — le prompt
  // d'activation n'existait que côté organisateur.
  const [venueStripeReady, setVenueStripeReady] = useState<boolean | null>(null);
  const [stats, setStats] = useState<Stats>({
    sold: 0, ticketsSold: 0, caSoiree: 0, myShare: 0, checkins: 0, tableGuests: 0, glEntries: 0,
    ticketPillar: { count: 0, ca: 0 }, tablePillar: { count: 0, ca: 0 }, drinkPillar: null,
  });
  const [loading, setLoading] = useState(true);
  const loadedOnceRef = useRef(false);
  useEffect(() => { loadedOnceRef.current = false; }, [eventId]);
  const [notFound, setNotFound] = useState(false);
  const [billetterieOpen, setBilletterieOpen] = useState(false);

  const { canSell, status: stripeStatus, loading: stripeLoading } = useOrganizerStripe(orgScopeId ?? undefined);
  const { isReadOnly } = useCollabReadOnly();
  // Le chargement de la soirée est un effet anonyme : plutôt que de l'extraire,
  // une clé qu'on incrémente le relance après une édition.
  const [refreshKey, setRefreshKey] = useState(0);
  // Édition des infos de la soirée (domaine `design`). Déclaré ici, AVANT les
  // early-returns loading/contrat : un hook conditionnel fait crasher React.
  const [editOpen, setEditOpen] = useState(false);
  // Aperçu lecture seule d'un volet qu'on ne tient pas (design / operations).
  // Verrouiller n'est pas aveugler : on ouvre l'outil, mais en preview.
  const [previewDomain, setPreviewDomain] = useState<CollabDomain | null>(null);
  const { status: contractStatus, isLoading: contractLoading, iSigned, partnerSigned } = useEventCollabContract(eventId, viewerRole);
  // La double signature réécrit events.revenue_split_rules côté serveur : sans
  // recharger la soirée, le panneau Argent continue d'afficher le partage par
  // défaut (50/50 billets) jusqu'au prochain rechargement de page.
  const prevContractStatus = useRef(contractStatus);
  useEffect(() => {
    if (prevContractStatus.current !== contractStatus && contractStatus === 'active') setRefreshKey((k) => k + 1);
    prevContractStatus.current = contractStatus;
  }, [contractStatus]);

  const scopeId = isVenue ? myVenue?.id : orgScopeId;
  const gainScope = isVenue
    ? { kind: 'venue' as const, venueId: myVenue?.id || '' }
    : { kind: 'organizer' as const, organizerUserId: orgScopeId || '' };
  const netGain = useEventNetGain(scopeId ? eventId ?? null : null, gainScope);

  // Contrat à BARÈME : pendant la vente, tout est retenu au nom du club et la
  // jambe organisateur vaut 0 dans revenue_distributions — lire le gain là
  // affichait au club son net entier « déjà versé » et à l'organisateur le
  // net du CLUB comme « mon gain ». Le gain se lit dans la projection du
  // décompte : dû = barème(total) côté organisateur, net Yuno − dû côté club,
  // et rien n'est « versé » avant l'acceptation.
  const tieredContract = isTieredRules(event?.revenue_split_rules);
  const [closingProjection, setClosingProjection] = useState<ClosingComputeResult | null>(null);
  useEffect(() => {
    if (!eventId || !tieredContract || !scopeId) { setClosingProjection(null); return; }
    let active = true;
    computeNightClosing(eventId)
      .then((r) => { if (active) setClosingProjection(r?.eligible ? r : null); })
      .catch(() => { if (active) setClosingProjection(null); });
    return () => { active = false; };
  }, [eventId, tieredContract, scopeId, refreshKey]);
  // Contrat réglé SANS Stripe : une partie encaisse, l'autre est payée par
  // virement. Les jambes Stripe n'existent pas (charge directe) — le gain se lit
  // dans le décompte (vivant avant l'arrêt, figé ensuite).
  const transferContract = !tieredContract && isTransferSettlement(event?.revenue_split_rules);
  const [transferStmt, setTransferStmt] = useState<CollabTransferStatement | null>(null);
  useEffect(() => {
    if (!eventId || !transferContract || !scopeId) { setTransferStmt(null); return; }
    let active = true;
    getCollabTransferStatement(eventId)
      .then((r) => { if (active) setTransferStmt(r?.ok ? r : null); })
      .catch(() => { if (active) setTransferStmt(null); });
    return () => { active = false; };
  }, [eventId, transferContract, scopeId, refreshKey]);
  const transferInfo = useMemo<TransferInfo | null>(() => {
    const f = transferStmt?.figures;
    if (!transferContract || !transferStmt?.ok || !f?.ok || !transferStmt.event) return null;
    const myKey = isVenue ? f.venue_key : f.org_key;
    const tr = f.transfer ?? null;
    const received = (transferStmt.transfers ?? []).filter((x) => x.i_receive && x.status === 'received').reduce((a, x) => a + Number(x.amount), 0);
    return {
      iCollect: f.collector === (isVenue ? 'venue' : 'organizer'),
      collectorName: transferStmt.names?.[f.collector_key ?? ''] || (f.collector === 'organizer' ? t("L'organisateur", 'The organizer', 'El organizador') : t('Le club', 'The club', 'El club')),
      owed: tr && tr.from === myKey ? tr.amount : 0,
      toReceive: tr && tr.to === myKey ? Math.max(0, tr.amount - received) : 0,
      frozen: transferStmt.status !== 'live',
      freezeAt: transferStmt.frozen_at ?? transferStmt.event.auto_freeze_at,
      termsDays: f.payment_terms_days ?? 15,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transferContract, transferStmt, isVenue, language]);
  const displayGain = useMemo(() => {
    const f = transferStmt?.figures;
    if (transferContract && transferInfo && f?.ok) {
      const share = Number((isVenue ? f.venue_total : f.organizer_total) ?? 0);
      const received = (transferStmt?.transfers ?? []).filter((x) => x.i_receive && x.status === 'received').reduce((a, x) => a + Number(x.amount), 0);
      return {
        ...netGain,
        netEuros: share,
        paidEuros: transferInfo.iCollect ? share : received,
        pendingEuros: transferInfo.iCollect ? 0 : transferInfo.toReceive,
        failedEuros: 0,
        releaseAt: null,
        loading: false,
      };
    }
    const p = closingProjection?.projection;
    // Aucune jambe Stripe enregistrée (ventes antérieures au suivi, ou démo aux
    // paiements simulés) : le repli du hook estime le net de TOUTE la soirée et
    // le donne « déjà versé » à chaque partie — « Ma part 1 325 € » au-dessus de
    // piliers à 220 € + 240 €. Sur une co-soirée, on applique le contrat pilier
    // par pilier (même base que le panneau Argent), frais Stripe au prorata, et
    // l'argent reste retenu jusqu'à fin + 48 h comme dans le vrai cycle.
    const collabEvent = !!(event && (event.partner_venue_id || event.partner_organizer_id || event.event_mode === 'co_event'));
    if (!tieredContract && netGain.fallbackUsed && collabEvent && event && !netGain.loading) {
      const shareKey = isVenue ? 'venue_pct' : 'organizer_pct';
      const ticketPct = getEffectiveSplit(event.revenue_split_rules, 'ticket', event.event_mode)[shareKey] / 100;
      const tablePct = getEffectiveSplit(event.revenue_split_rules, 'table', event.event_mode)[shareKey] / 100;
      const grossCA = stats.ticketPillar.ca + stats.tablePillar.ca;
      const afterStripe = grossCA > 0 ? Math.min(1, netGain.netEuros / grossCA) : 1;
      const share = (stats.ticketPillar.ca * ticketPct + stats.tablePillar.ca * tablePct) * afterStripe;
      const endMs = new Date(event.end_at || event.start_at).getTime();
      const released = Date.now() >= endMs + 48 * 3600 * 1000;
      return { ...netGain, netEuros: share, paidEuros: released ? share : 0, pendingEuros: released ? 0 : share, failedEuros: 0, releaseAt: null };
    }
    if (!tieredContract || !p) return netGain;
    const accepted = closingProjection?.closing?.status === 'accepted';
    if (isVenue) {
      if (accepted) return netGain;
      const net = Math.max(0, netGain.netEuros - p.due);
      // Sans lignes de distribution (fallback), le hook suppose « déjà sur votre
      // Stripe » : faux en barème, les fonds sont retenus jusqu'au décompte.
      const paid = netGain.fallbackUsed ? 0 : Math.min(netGain.paidEuros, net);
      return { ...netGain, netEuros: net, paidEuros: paid, pendingEuros: Math.max(0, net - paid - netGain.failedEuros), releaseAt: null };
    }
    const paid = accepted ? netGain.paidEuros : 0;
    return { ...netGain, netEuros: p.due, paidEuros: paid, pendingEuros: Math.max(0, p.due - paid), failedEuros: accepted ? netGain.failedEuros : 0, releaseAt: null };
  }, [tieredContract, closingProjection, netGain, isVenue, transferContract, transferInfo, transferStmt, event, stats.ticketPillar, stats.tablePillar]);

  useEffect(() => {
    if (!user || !eventId) return;
    let cancelled = false;
    (async () => {
      // Un rechargement (signature, avenant, édition) met la page à jour EN PLACE :
      // le spinner plein écran ne sert qu'à la première ouverture. Sinon signer le
      // contrat renvoyait sur un écran vide une dizaine de secondes.
      if (!loadedOnceRef.current) setLoading(true);
      setNotFound(false);

      // Venue viewer: resolve the club this owner runs (for scope + framing).
      // Les drapeaux Stripe du club sont réservés à la RPC privée owner
      // (migration 20260823180003) — un select direct prendrait un 403.
      // Repli : RPC indisponible → statut inconnu (null), la bannière
      // « connectez Stripe » ne s'affiche que sur un false certain.
      let venueRow: { id: string; name: string } | null = null;
      if (isVenue) {
        const { data: v } = await supabase.from('venues').select('id, name').eq('owner_id', user.id).limit(1).maybeSingle();
        if (cancelled) return;
        venueRow = v ?? null;
        setMyVenue(venueRow ? { id: venueRow.id, name: venueRow.name } : null);
        if (venueRow) {
          const priv = await fetchMyVenuePrivate(venueRow.id);
          if (cancelled) return;
          setVenueStripeReady(priv ? Boolean(priv.stripe_account_id && priv.stripe_charges_enabled) : null);
        } else {
          setVenueStripeReady(null);
        }
      }

      // Event row. Organizer must match a night they lead OR a club proposed to them.
      let evQuery = supabase.from('events')
        .select('id, title, description, poster_url, start_at, end_at, is_active, visibility, discovery_status, ticketing_enabled, organizer_user_id, partner_organizer_id, venue_id, partner_venue_id, event_mode, collab_responsibilities, revenue_split_rules, split_locked_at, collab_goal_type, collab_goal_value, collab_paused_at')
        .eq('id', eventId);
      if (isOrganizer) evQuery = evQuery.or(`organizer_user_id.eq.${orgScopeId},partner_organizer_id.eq.${orgScopeId}`);
      const { data: ev } = await evQuery.maybeSingle();
      if (cancelled) return;
      if (!ev) { setNotFound(true); setLoading(false); return; }
      setEvent(ev);

      // Tout ce qui suit ne dépend que de la soirée : une seule vague de lectures
      // en parallèle. Enchaînées, elles faisaient attendre 6 à 15 s la page.
      const clubVenueId = ev.partner_venue_id ?? ev.venue_id;
      const orgId = ev.organizer_user_id ?? ev.partner_organizer_id;
      // Inscrits guest list : par les listes de la soirée, jamais par une jointure
      // `guest_lists!inner(event_id)` — la RLS s'évaluait sur toutes les entrées
      // avant le filtre (8 s sur la démo). Deux comptes : inscrits, et scannés
      // à la porte (ils entrent dans les Entrées).
      const glCounts = async (): Promise<{ total: number; scanned: number }> => {
        const { data: lists } = await supabase.from('guest_lists').select('id').eq('event_id', eventId);
        const ids = (lists ?? []).map((l) => l.id);
        if (ids.length === 0) return { total: 0, scanned: 0 };
        const entriesOf = () => supabase.from('guest_list_entries')
          .select('id', { count: 'exact', head: true })
          .in('guest_list_id', ids)
          .neq('status', 'cancelled');
        const [{ count: total }, { count: scanned }] = await Promise.all([
          entriesOf(),
          entriesOf().eq('entry_scanned', true),
        ]);
        return { total: total ?? 0, scanned: scanned ?? 0 };
      };
      const [clubRow, prof, { data: tickets }, { data: reservations }, gl, { data: drinkOrders }] = await Promise.all([
        // Club name: organizer sees the partner club; venue is the club itself.
        !isVenue && clubVenueId
          ? supabase.from('venues').select('name').eq('id', clubVenueId).maybeSingle().then((r) => r.data)
          : Promise.resolve(null),
        // Partner organizer identity (name + public slug).
        orgId
          ? supabase.from('organizer_profiles').select('display_name, slug').eq('user_id', orgId).maybeSingle().then((r) => r.data)
          : Promise.resolve(null),
        // Revenue stats — shared night revenue + the viewer's own share. Statuts
        // du dictionnaire (metrics.ts / get_sales_overview) : un billet scanné
        // passe en `used` et restait hors du CA.
        supabase.from('tickets').select('total_price, service_fee, insurance_fee, quantity, entry_scanned, used, status').eq('event_id', eventId).in('status', ['paid', 'used']),
        // `guest_count` (sans s) : l'ancien `guests_count` n'existait pas → la requête
        // échouait en 400 et le compteur d'invités tables restait silencieusement à 0.
        supabase.from('table_reservations').select('total_price, service_fee, management_fee, fee_absorbed, guest_count, entry_scanned, checked_in_at').eq('event_id', eventId).in('status', ['paid', 'confirmed']),
        glCounts(),
        // Boissons : lues côté CLUB uniquement (RLS orders = owner du venue ; et le
        // bar est 100 % club par défaut). Sans elles, un club qui vit du bar voyait
        // un « CA de la soirée » qui ignorait sa recette principale.
        isVenue
          ? supabase.from('orders').select('total, service_fee, refund_amount').eq('event_id', eventId).in('status', ['paid', 'served'])
          : Promise.resolve({ data: null as Pick<Tables<'orders'>, 'total' | 'service_fee' | 'refund_amount'>[] | null }),
      ]);
      if (isVenue) setClubName(venueRow?.name ?? '');
      else if (clubRow) setClubName(clubRow.name);
      if (prof) { setOrgName(prof.display_name ?? ''); setOrgSlug(prof.slug ?? null); }
      if (cancelled) return;

      const tk = tickets ?? [];
      const tr = reservations ?? [];
      const dr = drinkOrders ?? [];
      // CA hors frais Yuno (les frais Yuno ne sont jamais du revenu).
      const ticketCA = tk.reduce((s, x) => s + ticketRevenue(x).gross, 0);
      const tableCA = tr.reduce((s, x) => s + tableRevenue(x).gross, 0);
      const drinksCA = dr.reduce((s, x) => s + orderRevenue(x).gross, 0);
      const shareKey = isVenue ? 'venue_pct' : 'organizer_pct';
      const ticketPct = getEffectiveSplit(ev.revenue_split_rules, 'ticket', ev.event_mode)[shareKey] / 100;
      const tablePct = getEffectiveSplit(ev.revenue_split_rules, 'table', ev.event_mode)[shareKey] / 100;
      const drinksPct = getEffectiveSplit(ev.revenue_split_rules, 'order', ev.event_mode)[shareKey] / 100;

      const ticketsSoldQty = tk.reduce((s, x) => s + (x.quantity || 1), 0);
      setStats({
        sold: tk.length,
        ticketsSold: ticketsSoldQty,
        caSoiree: ticketCA + tableCA + drinksCA,
        myShare: ticketCA * ticketPct + tableCA * tablePct + drinksCA * drinksPct,
        // Entrées = la définition du dictionnaire (metrics.ts, Rapport de
        // soirée) : billets scannés EN QUANTITÉ + convives des tables arrivées
        // + guest list scannée.
        checkins:
          tk.filter((x) => x.entry_scanned || x.used || x.status === 'used').reduce((s, x) => s + Math.max(x.quantity || 1, 1), 0)
          + tr.filter((x) => x.entry_scanned || x.checked_in_at).reduce((s, x) => s + Math.max(x.guest_count || 0, 1), 0)
          + gl.scanned,
        tableGuests: tr.reduce((s, x) => s + (x.guest_count || 0), 0),
        glEntries: gl.total,
        ticketPillar: { count: ticketsSoldQty, ca: ticketCA },
        tablePillar: { count: tr.length, ca: tableCA },
        drinkPillar: isVenue ? { count: dr.length, ca: drinksCA } : null,
      });
      loadedOnceRef.current = true;
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [user, eventId, viewerRole, refreshKey, orgScopeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const phase = useMemo<Phase>(() => (event ? computePhase(event.start_at, event.end_at) : 'before'), [event]);

  const venueRole = useMemo<'lead_venue' | 'partner_venue' | 'unknown'>(() => {
    if (!isVenue || !event || !myVenue) return 'unknown';
    if (event.venue_id === myVenue.id) return 'lead_venue';
    if (event.partner_venue_id === myVenue.id) return 'partner_venue';
    return 'unknown';
  }, [isVenue, event, myVenue]);

  const eventLink = event ? publicUrl(`/event/${event.id}`) : '';
  const copyLink = () => { navigator.clipboard.writeText(eventLink); toast.success(t('Lien copié', 'Link copied', 'Enlace copiado')); };
  const scrollToId = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const fmtWhen = (iso: string) => new Date(iso).toLocaleString(
    language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-US',
    // L'heure de la SOIRÉE (Paris), pas celle du navigateur : ouverte depuis un
    // autre fuseau, la page annonçait 21:30 une soirée de 23:30.
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: PARIS_TIMEZONE },
  );

  // ── Loading / not-found, in the right chrome ───────────────────────────────
  if (loading) {
    return (
      <Chrome isVenue={isVenue} title={t('Collaboration', 'Collaboration', 'Colaboración')}>
        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin" style={{ color: T3 }} /></div>
      </Chrome>
    );
  }
  if (notFound || !event) {
    return (
      <Chrome isVenue={isVenue} title={t('Collaboration', 'Collaboration', 'Colaboración')}>
        <OrgCard><div className="p-8 text-center" style={{ color: T3, fontSize: 13 }}>
          {t('Soirée introuvable.', 'Event not found.', 'Evento no encontrado.')}
          <div className="mt-4">
            <OrgButton variant="secondary" onClick={() => navigate(isVenue ? '/owner/collaborations' : '/organizer-app/events')}>
              <ArrowLeft className="h-4 w-4" /> {isVenue ? t('Collaborations', 'Collaborations', 'Colaboraciones') : t('Événements', 'Events', 'Eventos')}
            </OrgButton>
          </div>
        </div></OrgCard>
      </Chrome>
    );
  }

  // ── Access / role derived flags ────────────────────────────────────────────
  const isOwner = isOrganizer && !!orgScopeId && event.organizer_user_id === orgScopeId;
  if (isOrganizer && !isOwner && contractLoading) {
    return (
      <Chrome isVenue={isVenue} title={t('Collaboration', 'Collaboration', 'Colaboración')}>
        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin" style={{ color: T3 }} /></div>
      </Chrome>
    );
  }
  // « Réglé entre vous » : pas de contrat Yuno, la soirée vend tout de suite.
  // Un contrat proposé ensuite reprend la main (en attente, puis signé).
  const externalAgreement = isExternalAgreement(event.revenue_split_rules)
    && (contractStatus === 'no_contract' || contractStatus === 'cancelled' || contractStatus === 'draft');
  const contractAccepted = contractStatus === 'active' || contractStatus === 'locked' || contractStatus === 'closed' || externalAgreement;
  // The club always manages its own surfaces; the organizer unlocks once the
  // contract is signed (otherwise a partner could reshape the deal before agreeing).
  const canManage = isVenue || isOwner || contractAccepted;
  const isCollab = !!(event.partner_venue_id || event.partner_organizer_id || event.event_mode === 'co_event');
  // Back target: clubs always come from the collab hub; organizers come from the
  // hub for co-events but from their events list for their own solo nights.
  const backTo = isVenue ? '/owner/collaborations' : (isCollab ? '/organizer-app/collaborations' : '/organizer-app/events');
  const backLabel = (isVenue || isCollab) ? t('Collaborations', 'Collaborations', 'Colaboraciones') : t('Événements', 'Events', 'Eventos');
  const isPartnerVenue = venueRole === 'partner_venue';
  // Un contrat à deux (club × organisateur) : c'est lui que pause / suppression visent.
  const hasPartner = !!(event.partner_venue_id || event.partner_organizer_id);
  const canEditGoal = isVenue && venueRole === 'lead_venue' && !isReadOnly;
  const ticketingLive = !!event.ticketing_enabled;
  const clubVenueIdForLive = event.venue_id ?? event.partner_venue_id;

  const paths = collabToolPaths(isVenue ? 'venue' : 'organizer', eventId);
  const navTo = {
    live: paths.live!, analytics: paths.analytics!, promoters: paths.promoters!,
    // ?event= : sans lui la page Guest list retombe sur la 1re soirée de la liste
    // (on ouvrait « Amore » et on atterrissait sur une autre).
    guestList: paths.guestlist!, checkin: paths.checkin!, bookDj: paths.bookdj!,
    // ?event= : la billetterie s'ouvre sur CETTE soirée, pas sur la première de la liste.
    ticketing: paths.ticketing!, design: paths.design!, stripe: paths.stripe!, coorg: paths.coorg!,
  };
  // Centre de contrôle : sur une co-soirée, chaque outil s'ouvre dans un NOUVEL
  // onglet avec le fil d'Ariane (`collabToolHref`, `CollabTrailBar`) — cette page
  // reste ouverte, on y revient d'un clic. Une soirée solo navigue comme avant.
  const toolHref = (tool: CollabTool, path: string) => (isCollab
    ? collabToolHref(path, { eventId: event.id, title: event.title, tool })
    : path);
  const openTool = (tool: CollabTool, path: string) => {
    if (isCollab) window.open(toolHref(tool, path), '_blank', 'noopener');
    else navigate(path);
  };
  const openTicketing = () => openTool('ticketing', navTo.ticketing);
  // L'outil « Infos & affiche » correspond au domaine `design`.
  const canEditDesign = canSideEdit(event?.collab_responsibilities, event?.event_mode, 'design', viewerSide);
  // La guest list MAISON suit le domaine `operations` (modèle hybride) : qui tient
  // l'opérationnel la gère, l'autre la prévisualise. Les parts déléguées restent
  // gérées par chacun sur sa page Guest list.
  const holdsOperations = canSideEdit(event?.collab_responsibilities, event?.event_mode, 'operations', viewerSide);

  const phasePill =
    phase === 'before' ? { tone: 'info' as const, label: t('À venir', 'Upcoming', 'Próximo') }
    : phase === 'live' ? { tone: 'success' as const, label: t('En direct', 'Live', 'En directo') }
    : { tone: 'muted' as const, label: t('Terminée', 'Ended', 'Finalizado') };

  const goalParticipants = stats.ticketsSold + stats.tableGuests + stats.glEntries;

  const inner = (
    <>
      <button onClick={() => navigate(backTo)} className="mb-4 inline-flex items-center gap-1 text-[13px]" style={{ color: T3, background: 'transparent', border: 'none' }}>
        <ArrowLeft className="h-4 w-4" /> {backLabel}
      </button>

      <header className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 style={{ color: T1, fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>{event.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <OrgPill tone={phasePill.tone}>{phasePill.label}</OrgPill>
            <OrgPill tone={event.visibility === 'public' ? 'success' : 'muted'}>
              {event.visibility === 'public' ? t('Public', 'Public', 'Público') : event.visibility === 'private' ? t('Privé', 'Private', 'Privado') : t('Non listé', 'Unlisted', 'No listado')}
            </OrgPill>
            {event.collab_paused_at && <OrgPill tone="warn">{t('En pause', 'Paused', 'En pausa')}</OrgPill>}
            {!canManage && <OrgPill tone="warn">{t('Aperçu', 'Preview', 'Vista previa')}</OrgPill>}
          </div>
          {/* Collaborating identities — club ↔ organizer */}
          {isCollab && (
            <div className="mt-3 flex flex-wrap items-center gap-2" style={{ fontSize: 12.5 }}>
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T1 }}>
                <Building2 className="h-3.5 w-3.5" style={{ color: RED }} /> <span className="truncate max-w-[38vw]">{clubName || t('Le club', 'The club', 'El club')}</span>
              </span>
              <span style={{ color: T3 }}>·</span>
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T1 }}>
                <Megaphone className="h-3.5 w-3.5" style={{ color: RED }} />
                {orgSlug ? (
                  <Link to={`/o/${orgSlug}`} className="inline-flex items-center gap-1 truncate max-w-[38vw]" style={{ color: T1, textDecoration: 'none' }}>
                    {orgName || t('Organisateur', 'Organizer', 'Organizador')} <ExternalLink className="h-3 w-3" />
                  </Link>
                ) : <span className="truncate max-w-[38vw]">{orgName || t('Organisateur', 'Organizer', 'Organizador')}</span>}
              </span>
              {cohosts.map((c) => (
                <span key={`${c.kind}:${c.venue_id ?? c.organizer_user_id}`} className="contents">
                  <span style={{ color: T3 }}>·</span>
                  <Link to={toolHref('coorg', navTo.coorg)} target="_blank" rel="noopener"
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T1, textDecoration: 'none' }}>
                    <Users className="h-3.5 w-3.5" style={{ color: RED }} />
                    <span className="truncate max-w-[30vw]">{c.name}</span>
                    <span style={{ color: T3, fontSize: 11 }}>{t('co-hôte', 'co-host', 'coanfitrión')}</span>
                  </Link>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <OrgButton size="sm" variant="secondary" onClick={copyLink}>
              <Copy className="h-4 w-4" /> {t('Copier le lien', 'Copy link', 'Copiar enlace')}
            </OrgButton>
          )}
          <OrgButton size="sm" variant="secondary" href={eventLink}>
            <ExternalLink className="h-4 w-4" /> {t('Voir', 'View', 'Ver')}
          </OrgButton>
        </div>
      </header>

      <div className="space-y-4">
        {/* Read-only preview (organizer not yet signed) */}
        {!canManage && (
          <OrgCard>
            <div className="flex items-start gap-3 p-5">
              <Eye className="mt-0.5 h-5 w-5 shrink-0" style={{ color: RED }} />
              <div>
                <p style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{t('Aperçu de la soirée', 'Event preview', 'Vista previa del evento')}</p>
                <p className="mt-1" style={{ color: T3, fontSize: 12.5, lineHeight: 1.5 }}>
                  {t(
                    `${clubName || 'Un club'} te propose de co-organiser cette soirée. Consulte les détails et le contrat ci-dessous, puis signe-le pour ouvrir la gestion. Tant que tu n'as pas signé, rien n'est modifiable.`,
                    `${clubName || 'A club'} invites you to co-host this event. Review the details and the contract below, then sign it to unlock management. Nothing is editable until you sign.`,
                    `${clubName || 'Un club'} te propone coorganizar este evento. Revisa los detalles y el contrato y fírmalo para gestionar. Nada es editable hasta que firmes.`,
                  )}
                </p>
              </div>
            </div>
          </OrgCard>
        )}

        {/* La feuille de route : où en est la collab, et quoi faire maintenant.
            C'est la première chose qu'on lit — un club qui découvre Yuno ne
            doit pas avoir à deviner l'étape suivante dans quinze cartes. */}
        {isCollab && (
          <CollabJourney
            side={viewerSide}
            partnerName={isVenue ? (orgName || t("l'organisateur", 'the organizer', 'el organizador')) : (clubName || t('le club', 'the club', 'el club'))}
            contractStatus={contractStatus}
            external={externalAgreement}
            iSigned={iSigned}
            partnerSigned={partnerSigned}
            phase={phase}
            participants={goalParticipants}
            tiered={tieredContract}
            closing={closingProjection}
            gain={displayGain}
            venueStripeReady={isVenue ? venueStripeReady : null}
            ticketingLive={ticketingLive}
            onGoContract={() => scrollToId('collab-contract')}
            onShare={copyLink}
            onOpenDoor={() => openTool(isVenue ? 'live' : 'checkin', navTo.checkin)}
            onGoClosing={() => scrollToId('collab-closing')}
            onActivateStripe={() => openTool('stripe', navTo.stripe)}
            onOpenTicketing={() => (isVenue || ticketingLive ? openTicketing() : setBilletterieOpen(true))}
          />
        )}

        {/* Demande de pause / suppression de l'autre partie : elle attend une réponse. */}
        {hasPartner && (
          <div className="empty:hidden">
            <CollabActionControls eventId={event.id} myRole={viewerSide} isPaused={!!event.collab_paused_at} requestsOnly
              onChanged={() => setRefreshKey((k) => k + 1)} />
          </div>
        )}

        {/* Contrat pas encore signé : c'est L'action, il reste en pleine largeur.
            Une fois signé, il descend dans la colonne latérale, replié. */}
        {isCollab && !contractAccepted && (
          <div id="collab-contract"><SplitContractBanner eventId={event.id} side={collabCanAct ? viewerRole : undefined} /></div>
        )}

        {/* Une allocation de guest list attend une réponse : on le dit ici, sur la
            page de la soirée, pas seulement dans l'onglet Guest list. */}
        <GuestListRequestAlert
          eventId={event.id}
          basePath={isVenue ? '/owner/guest-list' : '/organizer-app/guest-list'}
        />

        {/* Club sans Stripe : sa part de chaque vente resterait bloquée chez Yuno
            (versement en échec). Avertir AVANT la première vente, avec le lien
            direct vers l'activation — miroir du prompt organisateur plus bas. */}
        {/* Avant la soirée, contrat signé : la feuille de route porte déjà
            l'action « Activer Stripe » — ne pas la doubler d'une alerte. */}
        {isVenue && venueStripeReady === false && !(isCollab && contractAccepted && phase === 'before') && (
          <div className="rounded-xl p-4 space-y-3" style={{ background: 'rgba(232,25,44,0.06)', border: '1px solid rgba(232,25,44,0.22)' }}>
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" style={{ color: RED }} />
              <div className="flex-1">
                <p style={{ color: T1, fontSize: 13, fontWeight: 560 }}>
                  {t('Connectez Stripe pour recevoir votre part', 'Connect Stripe to receive your share', 'Conecta Stripe para recibir tu parte')}
                </p>
                <p className="mt-1" style={{ color: T3, fontSize: 11.5 }}>
                  {t(
                    'Sans compte Stripe actif, votre part de chaque vente ne peut pas vous être versée après la soirée. L\'activation prend quelques minutes.',
                    'Without an active Stripe account, your share of each sale cannot be paid out to you after the event. Activation takes a few minutes.',
                    'Sin una cuenta de Stripe activa, tu parte de cada venta no puede pagarse después del evento. La activación tarda unos minutos.',
                  )}
                </p>
              </div>
            </div>
            <OrgButton size="sm" variant="primary" onClick={() => navigate('/owner/billing')}>
              <CreditCard className="h-4 w-4" />{t('Activer Stripe', 'Activate Stripe', 'Activar Stripe')}
            </OrgButton>
          </div>
        )}

        {canManage ? (
          <>
            {/* Trois chiffres, pas cinq : ce qui est vendu, ce que la soirée
                rapporte, ce qui me revient. « Ma part du CA » (brut) et « Mon
                gain net » disaient deux montants différents pour la même chose. */}
            <div className={`grid grid-cols-2 gap-4 ${phase === 'before' ? 'sm:grid-cols-3' : 'sm:grid-cols-4'}`}>
              <StatCard icon={Users} label={phase === 'before' ? t('Attendus', 'Expected', 'Previstos') : t('Participants', 'Guests', 'Asistentes')} value={goalParticipants}
                sub={`${stats.ticketsSold} ${t('billets', 'tickets', 'entradas')} · ${stats.tableGuests} ${t('en table', 'at tables', 'en mesa')} · ${stats.glEntries} ${t('guest list', 'guest list', 'guest list')}`} />
              <StatCard icon={BarChart3} label={t('CA de la soirée', 'Night revenue', 'Ingresos de la noche')} value={fmt.eur(stats.caSoiree)}
                sub={isVenue
                  ? t('Billets + tables + bar, hors frais Yuno', 'Tickets + tables + bar, excl. Yuno fees', 'Entradas + mesas + bar, sin comisión Yuno')
                  : t('Billets + tables, hors frais Yuno', 'Tickets + tables, excl. Yuno fees', 'Entradas + mesas, sin comisión Yuno')} />
              {phase !== 'before' && <StatCard icon={ScanLine} label={t('Entrées', 'Check-ins', 'Entradas')} value={stats.checkins} />}
              {/* En barème, le club ne « touche » pas les ventes Yuno : elles sont
                  retenues et la part de l'orga se calcule sur TOUTE la soirée (bar
                  compris) au décompte. Le chiffre juste pour lui est le net Yuno. */}
              <StatCard icon={Sparkles}
                label={tieredContract && isVenue ? t('Ventes Yuno nettes', 'Net Yuno sales', 'Ventas Yuno netas') : t('Ma part', 'My share', 'Mi parte')}
                value={displayGain.loading ? '…' : fmt.eur(displayGain.netEuros)}
                sub={tieredContract
                  ? (isVenue
                    ? t('Retenues jusqu\'au décompte, barème sur toute la soirée', 'Held until the closing; tiers apply to the whole night', 'Retenidas hasta el cierre; la escala se aplica a toda la noche')
                    : t('Estimée au barème, après frais', 'Estimated from the tiers, after fees', 'Estimada según la escala, tras comisiones'))
                  : t('Après frais Stripe & Yuno', 'After Stripe & Yuno fees', 'Tras comisiones Stripe y Yuno')} accent />
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
              {/* Colonne principale : le travail de la phase, dans l'ordre où il se fait. */}
              <div className="min-w-0 space-y-4">
                {/* Après la soirée, le décompte passe devant tout le reste. */}
                {isCollab && phase !== 'before' && (
                  <div id="collab-closing" className="space-y-4">

                {isCollab && (phase === 'live' || phase === 'after') && (
                  <CollabTableSettlementCard eventId={event.id} viewerRole={viewerSide} />
                )}
                {isCollab && (
                  <CollabNightClosingCard eventId={event.id} viewerRole={viewerSide} />
                )}
                {isCollab && transferContract && (
                  <CollabTransferStatementCard eventId={event.id} tiered={tieredContract} />
                )}
                  </div>
                )}

                {isCollab && phase === 'live' && (
                  <Section icon={Radio} title={t('En direct', 'Live now', 'En directo')}
                    sub={t('Ventes, scans et affluence en temps réel.', 'Sales, scans and crowd in real time.', 'Ventas, escaneos y aforo en tiempo real.')}>
                    <EventLiveModule eventId={event.id} venueId={clubVenueIdForLive} />
                  </Section>
                )}
                {/* Le bilan complet (score, présence, public, notes) est lourd — sur
                    mobile il empile ses quatre onglets sur 20 000 px. Replié : le
                    décompte est le travail, le bilan est la lecture d'après. */}
                {isCollab && phase === 'after' && (
                  <Foldable icon={Trophy} title={t('Le verdict', 'The verdict', 'El veredicto')}
                    sub={t('Score de la soirée, présence, revenu, public — avant répartition.', 'Night score, attendance, revenue, crowd — before the split.', 'Puntuación de la noche, asistencia, ingresos, público, antes del reparto.')}>
                    <EventPostAnalysisView key={event.id} eventId={event.id}
                      venueId={isVenue ? (myVenue?.id ?? null) : null}
                      organizerUserId={isOrganizer ? orgScopeId : null} />
                  </Foldable>
                )}


                {/* L'argent de la soirée — ventes par pilier + où est l'argent + cycle
                    de paiement. Le panneau de confiance des co-soirées : le hold 48 h
                    (revenue_distributions) n'existe que sur les splits partagés, donc
                    les soirées solo gardent la note discrète. */}
                {/* Pas de contrat signé = pas de partage à montrer : le panneau
                    retombait sur le défaut 50/50 alors qu'une proposition 40/60
                    attendait une signature juste au-dessus. */}
                {isCollab && !contractAccepted ? null : isCollab ? (
                  <CollabMoneyPanel
                    event={event}
                    tickets={stats.ticketPillar}
                    tables={stats.tablePillar}
                    tableGuests={stats.tableGuests}
                    drinks={DRINKS_PILLAR_LIVE ? stats.drinkPillar : null} // pilier boissons en pause : src/lib/drinksPillar.ts
                    gain={displayGain}
                    isVenue={isVenue}
                    transfer={transferInfo}
                  />
                ) : (
                  <PayoutStatusNote gain={displayGain} className="-mt-1" />
                )}

                {/* Suivre la soirée : deux pages filles, dans CET onglet, avec leur fil
                    d'Ariane. Elles remplacent deux longs déplis (« Détails de
                    gestion », « Analyse de la soirée ») qui étiraient la page. */}
                {isCollab && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FollowCard to={collabEventHref(viewerSide, event.id, 'sales')} icon={FileText}
                      title={t('Ventes de la soirée', 'Night sales', 'Ventas de la noche')}
                      sub={t('Billets, tables, guest list, boissons et factures, liste par liste.', 'Tickets, tables, guest list, drinks and invoices, list by list.', 'Entradas, mesas, guest list, bebidas y facturas, lista por lista.')} />
                    <FollowCard to={collabEventHref(viewerSide, event.id, 'partners')} icon={Trophy}
                      title={t('Qui fait vendre ?', 'Who drives sales?', '¿Quién hace vender?')}
                      sub={t('Ce que chaque partenaire apporte : clics, billets, tables, guest list, entrées.', 'What each partner brings: clicks, tickets, tables, guest list, entries.', 'Lo que aporta cada socio: clics, entradas, mesas, guest list, accesos.')} />
                  </div>
                )}

                {/* Les outils de la soirée — chacun s'ouvre dans un nouvel onglet. */}
                {isCollab && (
                  <OrgCard>
                    <div className="p-5">
                      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                        <h2 className="flex items-center gap-2" style={{ color: T1, fontSize: 15, fontWeight: 600 }}>
                          <LayoutGrid className="h-4 w-4" style={{ color: RED }} />
                          {t('Outils de la soirée', 'Event tools', 'Herramientas de la noche')}
                        </h2>
                        <span style={{ color: T3, fontSize: 11.5 }}>
                          {t('S’ouvrent dans un nouvel onglet — cette page reste ouverte.', 'Open in a new tab — this page stays open.', 'Se abren en una pestaña nueva; esta página sigue abierta.')}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                        {/* Infos & affiche = le domaine `design`. Détenteur → édition ;
                            non-détenteur → aperçu lecture seule. Verrouiller n'est pas
                            aveugler : l'outil s'ouvre quand même, juste sans modif. */}
                        {canEditDesign ? (
                          isOrganizer
                            ? <ToolTile icon={Pencil} label={t('Infos & affiche', 'Info & poster', 'Info y cartel')} onClick={() => setEditOpen(true)} />
                            : <ToolTile icon={Pencil} label={t('Infos & affiche', 'Info & poster', 'Info y cartel')} href={toolHref('design', navTo.design)} />
                        ) : (
                          <ToolTile icon={Pencil} label={t('Infos & affiche', 'Info & poster', 'Info y cartel')}
                            badge={t('Aperçu', 'Preview', 'Vista')} onClick={() => setPreviewDomain('design')} />
                        )}
                        {/* Côté club, Live et Check-in ouvrent la même page : une seule tuile. */}
                        <ToolTile icon={Radio} label={isVenue ? t('Porte & live', 'Door & live', 'Puerta y live') : t('Live', 'Live', 'Live')} href={toolHref('live', navTo.live)} />
                        {/* Billetterie = le domaine `operations`. Même logique d'aperçu. */}
                        {holdsOperations ? (
                          isVenue || ticketingLive
                            ? <ToolTile icon={Ticket} label={t('Billetterie', 'Ticketing', 'Entradas')} href={toolHref('ticketing', navTo.ticketing)} />
                            : <ToolTile icon={Ticket} label={t('Billetterie', 'Ticketing', 'Entradas')} onClick={() => setBilletterieOpen(true)} />
                        ) : (
                          <ToolTile icon={Ticket} label={t('Billetterie', 'Ticketing', 'Entradas')}
                            badge={t('Aperçu', 'Preview', 'Vista')} onClick={() => setPreviewDomain('operations')} />
                        )}
                        <ToolTile icon={Users} label={t('Guest list', 'Guest list', 'Guest list')} href={toolHref('guestlist', navTo.guestList)} />
                        {/* Promoteurs et DJ : retirés des Consoles pendant la pause (ticketsMarketing.ts). */}
                        {TICKETS_MARKETING_LIVE && <ToolTile icon={Megaphone} label={t('Promoteurs', 'Promoters', 'Promotores')} href={toolHref('promoters', navTo.promoters)} />}
                        <ToolTile icon={BarChart3} label={t('Analyse', 'Analytics', 'Análisis')} href={toolHref('analytics', navTo.analytics)} />
                        {!isVenue && <ToolTile icon={ScanLine} label={t('Check-in', 'Check-in', 'Check-in')} href={toolHref('checkin', navTo.checkin)} />}
                        {TICKETS_MARKETING_LIVE && <ToolTile icon={Music} label={t('Booking DJ', 'Book DJ', 'Reservar DJ')} href={toolHref('bookdj', navTo.bookDj)} />}
                        {TICKETS_MARKETING_LIVE && <ToolTile icon={Disc3} label={t('DJs & line-up', 'DJs & line-up', 'DJs y line-up')} href={toolHref('djs', paths.djs!)} />}
                        <ToolTile icon={Armchair} label={t('Tables VIP', 'VIP tables', 'Mesas VIP')} href={toolHref('tables', paths.tables!)} />
                        <ToolTile icon={ConciergeBell} label={t('Service VIP', 'VIP service', 'Servicio VIP')} href={toolHref('vipservice', paths.vipservice!)} />
                        <ToolTile icon={ShoppingBag} label={t('Commandes', 'Orders', 'Pedidos')} href={toolHref('orders', paths.orders!)} />
                        <ToolTile icon={Percent} label={t('Codes promo', 'Promo codes', 'Códigos promo')} href={toolHref('promocodes', paths.promocodes!)} />
                        <ToolTile icon={UserCheck} label={t('Staff', 'Staff', 'Staff')} href={toolHref('staff', paths.staff!)} />
                        {/* Un troisième organisateur ou un autre club sur la soirée : la
                            co-organisation. Sans cette tuile, elle n'était joignable que
                            depuis la liste des soirées. */}
                        <ToolTile icon={UsersRound} label={t('Co-organisateurs', 'Co-organizers', 'Coorganizadores')} href={toolHref('coorg', navTo.coorg)} />
                      </div>
                    </div>
                  </OrgCard>
                )}

                {/* Organizer-only inline management (ticketing activation + tables + drinks) */}
                {isOrganizer && (
                  <>
                    {/* Sur une co-soirée, la tuile Billetterie et la feuille de route
                        portent déjà l'action : la carte ne reste que quand elle DIT
                        quelque chose (le club tient la billetterie, ou Stripe manque).
                        Sur une soirée solo, c'est la porte de la billetterie. */}
                    {(!isCollab || !holdsOperations || (!stripeLoading && !canSell)) && (
                    <OrgCard>
                      <div className="p-6">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                          <h2 style={{ color: T1, fontSize: 16, fontWeight: 600 }}>{t('Billetterie', 'Ticketing', 'Entradas')}</h2>
                          {canSideEdit(event.collab_responsibilities, event.event_mode, 'operations', 'organizer') && (stripeLoading || canSell) && (
                            ticketingLive ? (
                              <OrgButton size="sm" variant="primary" onClick={openTicketing}>
                                <Ticket className="h-4 w-4" />{t('Gérer la billetterie', 'Manage ticketing', 'Gestionar entradas')}
                              </OrgButton>
                            ) : (
                              <OrgButton size="sm" variant="primary" onClick={() => setBilletterieOpen(true)}>
                                <Ticket className="h-4 w-4" />{t('Activer la billetterie', 'Activate ticketing', 'Activar entradas')}
                              </OrgButton>
                            )
                          )}
                        </div>
                        {!canSideEdit(event.collab_responsibilities, event.event_mode, 'operations', 'organizer') ? (
                          <div className="space-y-3">
                            <p className="flex items-start gap-2" style={{ color: T3, fontSize: 13 }}>
                              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                              {t(
                                'Sur cette soirée, le club gère seul la billetterie. Vous vous concentrez sur le marketing et le partage.',
                                'For this event the club alone manages ticketing. You focus on marketing and sharing.',
                                'En esta noche, el club gestiona solo la venta de entradas. Tú te enfocas en el marketing y la difusión.',
                              )}
                            </p>
                            {/* Verrouiller n'est pas aveugler : celui qui porte le design
                                doit savoir a quel prix la soiree se vend pour en parler. */}
                            <CollabOperationsPreview eventId={eventId} kind="ticketing" />
                          </div>
                        ) : !stripeLoading && !canSell ? (
                          <div className="space-y-3 rounded-xl p-4" style={{ background: 'rgba(232,25,44,0.06)', border: '1px solid rgba(232,25,44,0.22)' }}>
                            <div className="flex items-start gap-2">
                              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" style={{ color: RED }} />
                              <div className="flex-1">
                                <p style={{ color: T1, fontSize: 13, fontWeight: 560 }}>{t('Activez Stripe pour vendre des billets', 'Activate Stripe to sell tickets', 'Activa Stripe para vender entradas')}</p>
                                <p className="mt-1" style={{ color: T3, fontSize: 11.5 }}>
                                  {stripeStatus === 'pending'
                                    ? t('Onboarding incomplet — terminez la configuration dans Réglages.', 'Onboarding incomplete — finish configuration in Settings.', 'Onboarding incompleto: termina la configuración en Ajustes.')
                                    : t('Vous devez configurer vos paiements avant de créer des billets.', 'You must configure payments before creating tickets.', 'Debes configurar tus pagos antes de crear entradas.')}
                                </p>
                              </div>
                            </div>
                            <OrgButton size="sm" variant="primary" onClick={() => navigate('/organizer-app/payments')}>
                              <CreditCard className="h-4 w-4" />{t('Configurer les paiements', 'Configure payments', 'Configurar pagos')}
                            </OrgButton>
                          </div>
                        ) : (
                          <p style={{ color: T3, fontSize: 13 }}>
                            {t('Configurez vos tarifs, palliers de prix, présale et liste privée depuis la page Billetterie unifiée.',
                               'Configure your tiers, price rounds, presale and private list from the unified Ticketing page.',
                               'Configura tus tarifas, tramos de precio, preventa y lista privada desde la página de Entradas unificada.')}
                          </p>
                        )}
                      </div>
                    </OrgCard>
                    )}

                    {/* Résumé seulement : l'atelier (zones, packs, plan) vit sur
                        /organizer-app/tables, le service du soir sur /organizer-app/vip-service. */}
                    {user && <OrgEventTablesPanel eventId={event.id} organizerUserId={orgScopeId ?? user.id} variant="summary" onChanged={() => setRefreshKey(k => k + 1)} />}
                    {/* La carte du bar est celle du club, 100 % club : elle se
                        consulte, elle ne se gère pas d'ici. Repliée, sinon dix-sept
                        boissons occupaient la moitié de la page de l'organisateur. */}
                    {/* Pilier boissons en pause : la carte du bar ne se consulte plus (src/lib/drinksPillar.ts). */}
                    {DRINKS_PILLAR_LIVE && (
                    <Foldable icon={Wine} title={t('Carte du bar', 'Drinks menu', 'Carta del bar')}
                      sub={t('Servie par le club — la totalité des ventes boissons lui revient.', 'Served by the club — all drinks revenue goes to the club.', 'Servida por el club: todas las ventas de bebidas van al club.')}>
                      <OrgEventDrinksMenu eventId={event.id} />
                    </Foldable>
                    )}
                  </>
                )}


                {/* Pause / suppression, sous double accord : rangées en bas, repliées —
                    ce sont des gestes rares et lourds, plus des boutons en façade
                    de chaque carte du hub. Une DEMANDE en cours, elle, s'affiche
                    en tête de page (et sur la carte du hub). */}
                {hasPartner && collabCanAct && (
                  <Foldable icon={Settings2} title={t('Gérer la collaboration', 'Manage the collaboration', 'Gestionar la colaboración')}
                    sub={t('Mettre en pause ou supprimer — toujours avec l’accord de l’autre partie.', 'Pause or delete — always with the other party’s approval.', 'Pausar o eliminar, siempre con el acuerdo de la otra parte.')}>
                    <OrgCard><div className="p-4">
                      <CollabActionControls eventId={event.id} myRole={viewerSide} isPaused={!!event.collab_paused_at} buttonsOnly
                        onChanged={() => setRefreshKey((k) => k + 1)} />
                    </div></OrgCard>
                  </Foldable>
                )}

                {/* Conversion close — only clubs on the free collab plan */}
                {isVenue && isCollab && <CollabConversionClose venueName={myVenue?.name} phase={phase} />}
              </div>

              {/* Colonne latérale : ce qui accompagne sans commander — le contrat
                  signé (replié), le fil avec le partenaire, l'objectif commun. */}
              {/* Sur mobile la colonne latérale passe DEVANT : le contrat signé et le fil
                  partenaire se lisent avant les chiffres, pas après vingt écrans. */}
              <aside className="order-first min-w-0 space-y-4 lg:order-none lg:sticky lg:top-[84px]">
                {isCollab && contractAccepted && !externalAgreement && (
                  <div id="collab-contract"><SplitContractBanner eventId={event.id} side={collabCanAct ? viewerRole : undefined} compact /></div>
                )}
                {isCollab && externalAgreement && (
                  <div id="collab-contract">
                    <ExternalAgreementCard
                      eventId={event.id}
                      rules={event.revenue_split_rules}
                      isVenue={isVenue}
                      canAct={collabCanAct && (isVenue ? venueRole === 'lead_venue' : isOwner)}
                      hasSales={!!event.split_locked_at}
                      side={collabCanAct ? viewerRole : undefined}
                      clubName={clubName || t('le club', 'the club', 'el club')}
                      orgName={orgName || t("l'organisateur", 'the organizer', 'el organizador')}
                    />
                  </div>
                )}
                {isCollab && (
                  <CollabMessageThread eventId={event.id} authorRole={viewerRole} venueLabel={clubName} organizerLabel={orgName} compact />
                )}

                {isCollab && (
                  <Section icon={Target} title={t('Objectif commun', 'Shared goal', 'Objetivo común')}
                    sub={t("La cible que vous visez tous les deux.", 'The target you both rally around.', 'El objetivo que ambos perseguís.')}>
                    <CollabGoal
                      eventId={event.id}
                      goalType={event.collab_goal_type}
                      goalValue={event.collab_goal_value}
                      ticketsSold={stats.ticketsSold}
                      revenue={stats.caSoiree}
                      participants={goalParticipants}
                      canEdit={canEditGoal}
                      onSaved={(gt, gv) => setEvent((prev) => (prev ? { ...prev, collab_goal_type: gt, collab_goal_value: gv } : prev))}
                    />
                  </Section>
                )}

              </aside>
            </div>
          </>

        ) : (
          // Organizer preview (not signed): show poster + details only
          <OrgCard>
            <div className="p-6">
              <div className="flex gap-4">
                {event.poster_url ? (
                  <img src={event.poster_url} alt="" className="h-28 w-20 flex-none rounded-lg object-cover" style={{ border: '1px solid rgb(var(--ink)/0.08)' }} />
                ) : (
                  <div className="flex h-28 w-20 flex-none items-center justify-center rounded-lg" style={{ background: 'rgb(var(--ink)/0.04)' }}>
                    <Building2 className="h-6 w-6" style={{ color: T3 }} />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2" style={{ color: T1, fontSize: 13 }}>
                    <CalendarClock className="h-4 w-4 shrink-0" style={{ color: T3 }} />
                    <span className="capitalize">{fmtWhen(event.start_at)}</span>
                  </div>
                  {clubName && (
                    <div className="flex items-center gap-2" style={{ color: T1, fontSize: 13 }}>
                      <Building2 className="h-4 w-4 shrink-0" style={{ color: T3 }} />
                      <span>{clubName}</span>
                    </div>
                  )}
                  {event.description && (
                    <p style={{ color: T3, fontSize: 12.5, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{event.description}</p>
                  )}
                  <div className="pt-1">
                    <OrgButton size="sm" variant="secondary" href={eventLink}>
                      <ExternalLink className="h-4 w-4" /> {t('Voir la page de la soirée', 'View the event page', 'Ver la página del evento')}
                    </OrgButton>
                  </div>
                </div>
              </div>
            </div>
          </OrgCard>
        )}

      </div>

      {isOrganizer && (
        <OrgBilletterieDialog
          eventId={event.id}
          open={billetterieOpen}
          onOpenChange={setBilletterieOpen}
          onCreate={() => { setBilletterieOpen(false); openTicketing(); }}
          onActivated={() => setEvent((e) => (e ? { ...e, ticketing_enabled: true } : e))}
        />
      )}

      {/* Édition des infos de la soirée. Réservée à qui tient le design : le
          serveur refuse de toute façon, autant ne pas ouvrir la porte. */}
      {isOrganizer && canEditDesign && user && (
        <OrgEventFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          organizerUserId={orgScopeId ?? user.id}
          eventId={eventId}
          onSaved={() => { setEditOpen(false); setRefreshKey(k => k + 1); }}
        />
      )}

      {/* Aperçu lecture seule d'un volet tenu par l'autre partie (design / ops).
          Symétrique club ↔ orga : la vue lit les mêmes données que le public. */}
      {eventId && (
        <CollabPreviewDialog
          eventId={eventId}
          domain={previewDomain}
          onClose={() => setPreviewDomain(null)}
          partnerLabel={isVenue ? (orgName || undefined) : (clubName || undefined)}
        />
      )}
    </>
  );

  return <Chrome isVenue={isVenue} title={t('Collaboration', 'Collaboration', 'Colaboración')}>{inner}</Chrome>;
}

/* ── Outer chrome — owner gradient + header for venue, OrgPage for organizer ── */
function Chrome({ isVenue, title, children }: { isVenue: boolean; title: string; children: React.ReactNode }) {
  if (isVenue) {
    return (
      <div className="min-h-screen dashboard-gradient-bg">
        <OwnerHeader title={title} />
        {/* Pleine largeur : un centre de contrôle se lit d'un coup d'œil, pas dans
            une colonne de 1 024 px entourée de vide. */}
        <div className="mx-auto w-full max-w-[1680px] px-3 py-4 sm:px-6 sm:py-6 lg:px-8">{children}</div>
      </div>
    );
  }
  return <OrgPage className="mx-auto w-full max-w-[1680px] sm:px-6 lg:px-8">{children}</OrgPage>;
}

/* ── Section wrapper — chapter header (icon + title + subtitle) ─────────────── */
function Section({ icon: Icon, title, sub, children }: { icon: LucideIcon; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 flex-none items-center justify-center rounded-xl" style={{ background: 'rgb(var(--ink)/0.05)', border: `1px solid ${BORDER}` }}>
          <Icon className="h-4 w-4" style={{ color: RED }} />
        </div>
        <div>
          <h2 style={{ color: T1, fontSize: 15, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h2>
          {sub && <p style={{ color: T3, fontSize: 12, marginTop: 2 }}>{sub}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Accès à une page fille de la soirée (même onglet, fil d'Ariane). */
function FollowCard({ to, icon: Icon, title, sub }: { to: string; icon: LucideIcon; title: string; sub: string }) {
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-2xl p-4 transition-all duration-150 hover:bg-[rgb(var(--ink)/0.04)]"
      style={{ background: INNER_BG, border: `1px solid ${BORDER}`, textDecoration: 'none' }}>
      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl" style={{ background: 'rgba(232,25,44,0.10)', border: '1px solid rgba(232,25,44,0.22)' }}>
        <Icon className="h-4 w-4" style={{ color: RED }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block" style={{ color: T1, fontSize: 14, fontWeight: 650 }}>{title}</span>
        <span className="mt-0.5 block" style={{ color: T3, fontSize: 12, lineHeight: 1.45 }}>{sub}</span>
      </span>
      <ChevronRight className="h-4 w-4 flex-none transition-transform group-hover:translate-x-0.5" style={{ color: T3 }} />
    </Link>
  );
}

function ToolTile({ icon: Icon, label, onClick, href, badge }: { icon: LucideIcon; label: string; onClick?: () => void; href?: string; badge?: string }) {
  const inner = (
    <>
      {badge && (
        <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5"
          style={{ background: 'rgb(var(--ink)/0.06)', border: `1px solid ${BORDER}`, color: T3, fontSize: 9, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
          <Eye className="h-2.5 w-2.5" /> {badge}
        </span>
      )}
      {href && !badge && <ExternalLink className="absolute right-2 top-2 h-3 w-3" style={{ color: T3 }} />}
      <Icon className="h-5 w-5" style={{ color: badge ? T2 : RED }} />
      <span style={{ color: T1, fontSize: 12, fontWeight: 540 }}>{label}</span>
    </>
  );
  const cls = 'relative flex flex-col items-center justify-center gap-2 rounded-xl p-4 text-center transition-colors hover:bg-[rgb(var(--ink)/0.04)]';
  const style = { border: '1px solid rgb(var(--ink)/0.07)', background: 'rgb(var(--ink)/0.015)' } as const;
  return href ? (
    <a href={href} target="_blank" rel="noopener" className={cls} style={style}>{inner}</a>
  ) : (
    <button onClick={onClick} className={cls} style={style}>{inner}</button>
  );
}

function StatCard({ icon: Icon, label, value, sub, accent }: { icon: LucideIcon; label: string; value: number | string; sub?: string; accent?: boolean }) {
  return (
    <OrgCard style={accent ? { boxShadow: `0 0 0 1px rgba(232,25,44,0.2), 0 1px 0 rgb(var(--sheen)/.05) inset` } : undefined}>
      <div className="p-4">
        <div className="mb-1 flex items-center justify-between">
          <span style={{ color: accent ? RED : T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{label}</span>
          <Icon className="h-4 w-4" style={{ color: accent ? RED : T3 }} />
        </div>
        <div style={{ color: accent ? RED : T1, fontSize: 22, fontWeight: 700 }}>{value}</div>
        {sub && <div style={{ color: T3, fontSize: 10, marginTop: 2 }}>{sub}</div>}
      </div>
    </OrgCard>
  );
}

/* ── Shared goal — the objectif commun both parties rally around ────────────── */
function CollabGoal({ eventId, goalType, goalValue, ticketsSold, revenue, participants, canEdit, onSaved }: {
  eventId: string;
  goalType: string | null;
  goalValue: number | null;
  ticketsSold: number;
  revenue: number;
  participants: number;
  canEdit: boolean;
  onSaved: (gt: string | null, gv: number | null) => void;
}) {
  const { language } = useLanguage();
  const tt = (frv: string, en: string, es?: string) => translate(language, frv, en, es);
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState<'tickets' | 'revenue' | 'attendees'>((goalType as 'tickets' | 'revenue' | 'attendees' | null) || 'tickets');
  const [value, setValue] = useState<string>(goalValue ? String(goalValue) : '');
  const [saving, setSaving] = useState(false);

  const hasGoal = !!goalType && !!goalValue && goalValue > 0;
  const current = goalType === 'revenue' ? revenue : goalType === 'attendees' ? participants : ticketsSold;
  const pct = hasGoal ? Math.min(100, Math.round((current / (goalValue as number)) * 100)) : 0;
  const reached = hasGoal && current >= (goalValue as number);

  const typeOptions: { key: 'tickets' | 'revenue' | 'attendees'; label: string }[] = [
    { key: 'tickets', label: tt('Billets', 'Tickets', 'Entradas') },
    { key: 'revenue', label: tt('CA', 'Revenue', 'Ingresos') },
    { key: 'attendees', label: tt('Participants', 'Guests', 'Asistentes') },
  ];
  const unit = (ty: string, n: number) => (ty === 'revenue' ? formatMoneyAuto(n) : n.toLocaleString());

  const save = async () => {
    const v = Number(value);
    if (!v || v <= 0) { toast.error(tt('Entre une cible valide.', 'Enter a valid target.', 'Indica un objetivo válido.')); return; }
    setSaving(true);
    const { error } = await supabase.from('events').update({ collab_goal_type: type, collab_goal_value: v }).eq('id', eventId);
    setSaving(false);
    if (error) { toast.error(tt('Échec de l\'enregistrement.', 'Could not save.', 'No se pudo guardar.')); return; }
    onSaved(type, v);
    setEditing(false);
    toast.success(tt('Objectif commun défini.', 'Shared goal set.', 'Objetivo común definido.'));
  };

  const clear = async () => {
    setSaving(true);
    const { error } = await supabase.from('events').update({ collab_goal_type: null, collab_goal_value: null }).eq('id', eventId);
    setSaving(false);
    if (error) { toast.error(tt('Échec.', 'Failed.', 'Error.')); return; }
    onSaved(null, null);
    setEditing(false);
  };

  if (!hasGoal && !canEdit) {
    return <OrgCard><div className="p-5" style={{ color: T3, fontSize: 12.5 }}>{tt('Aucun objectif commun défini pour le moment.', 'No shared goal set yet.', 'Aún no hay objetivo común.')}</div></OrgCard>;
  }

  if (editing) {
    return (
      <OrgCard>
        <div className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: T1 }}>
            <Target className="h-4 w-4" style={{ color: RED }} /> {tt('Objectif commun', 'Shared goal', 'Objetivo común')}
          </div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {typeOptions.map((o) => (
              <button key={o.key} type="button" onClick={() => setType(o.key)} className="h-8 rounded-full px-3 text-xs font-medium transition-colors"
                style={{ background: type === o.key ? 'rgba(232,25,44,0.14)' : INNER_BG, border: `1px solid ${type === o.key ? 'rgba(232,25,44,0.3)' : BORDER}`, color: type === o.key ? RED : T2 }}>
                {o.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input type="number" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder={type === 'revenue' ? '5000' : '300'}
              className="h-10 min-w-0 flex-1 rounded-xl px-3 text-sm outline-none" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: 'rgb(var(--ink))' }} />
            <span className="flex-none text-xs" style={{ color: T3 }}>{type === 'revenue' ? '€' : ''}</span>
            <OrgButton size="sm" variant="primary" onClick={save} disabled={saving}><Check className="h-4 w-4" /> {tt('Définir', 'Set', 'Definir')}</OrgButton>
            <OrgButton size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={saving}><X className="h-4 w-4" /></OrgButton>
          </div>
          {hasGoal && (
            <button type="button" onClick={clear} disabled={saving} className="mt-2 text-[11px] transition-colors" style={{ color: T3 }}>
              {tt('Retirer l\'objectif', 'Remove goal', 'Quitar objetivo')}
            </button>
          )}
        </div>
      </OrgCard>
    );
  }

  if (!hasGoal && canEdit) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-medium transition-colors"
        style={{ background: 'rgb(var(--ink)/0.03)', border: '1px dashed rgb(var(--ink)/0.14)', color: T2 }}>
        <Target className="h-4 w-4" /> {tt('Définir un objectif commun', 'Set a shared goal', 'Definir un objetivo común')}
      </button>
    );
  }

  const goalTypeLabel = goalType === 'revenue' ? tt('de CA', 'in revenue', 'de ingresos')
    : goalType === 'attendees' ? tt('participants', 'guests', 'asistentes')
    : tt('billets', 'tickets', 'entradas');

  return (
    <OrgCard>
      <div className="p-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide" style={{ color: reached ? 'var(--acc-34d399)' : RED }}>
            <Target className="h-3.5 w-3.5" /> {tt('Objectif commun', 'Shared goal', 'Objetivo común')}
          </div>
          {canEdit && (
            <button type="button" onClick={() => setEditing(true)} style={{ color: T3 }} aria-label={tt('Modifier', 'Edit', 'Editar')}>
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="mb-2 flex items-end justify-between gap-3">
          <div className="text-lg font-bold tabular-nums" style={{ color: T1 }}>
            {unit(goalType as string, current)} <span className="text-sm font-medium" style={{ color: T3 }}>/ {unit(goalType as string, goalValue as number)} {goalTypeLabel}</span>
          </div>
          <div className="text-2xl font-bold tabular-nums" style={{ color: reached ? 'var(--acc-34d399)' : RED }}>{pct}%</div>
        </div>
        <div className="h-2 overflow-hidden rounded-full" style={{ background: 'rgb(var(--ink)/0.06)' }}>
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(pct === 0 ? 0 : 3, pct)}%`, background: reached ? 'var(--acc-34d399)' : RED }} />
        </div>
        {reached && (
          <p className="mt-2 text-xs font-medium" style={{ color: 'var(--acc-34d399)' }}>
            {tt('Objectif atteint. Bravo à vous deux.', 'Goal reached. Nice work, both of you.', 'Objetivo alcanzado. Bien hecho, los dos.')}
          </p>
        )}
      </div>
    </OrgCard>
  );
}

/* ── Foldable — une section repliée derrière son titre (progressive disclosure) ── */
function Foldable({ icon: Icon, title, sub, defaultOpen = false, children }: { icon: LucideIcon; title: string; sub?: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { setOpen(defaultOpen); }, [defaultOpen]);
  return (
    <div className="space-y-4">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-8 w-8 flex-none items-center justify-center rounded-xl" style={{ background: 'rgb(var(--ink)/0.05)', border: `1px solid ${BORDER}` }}>
            <Icon className="h-4 w-4" style={{ color: RED }} />
          </span>
          <span className="min-w-0">
            <span className="block" style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{title}</span>
            {sub && <span className="block truncate" style={{ color: T3, fontSize: 11.5 }}>{sub}</span>}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 flex-none transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: T3 }} />
      </button>
      {open && children}
    </div>
  );
}
