import { useState, useEffect, useRef, useMemo } from 'react';
import { useSearchParams, useLocation } from 'react-router-dom';
import { usePreviewNavigate } from '@/contexts/OwnerPreviewContext';
import { useEventRoute } from '@/hooks/useEventRoute';
import { TicketSelectionSkeleton } from '@/components/skeletons/TicketSelectionSkeleton';
import { AnimatePresence } from 'framer-motion';
import { ArrowLeft, Users, Crown, Wine, Clock, Lock, Ticket, Check, Music } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { TicketRound, TableZone, TablePack, TicketSellingMode, getEventSalesStatus, customerTransactionFee, isCommunityAudience, normalizeTicketAudience, type TicketAudience } from '@/types/ticketing';
import { useCommunityAccess, CommunityCta, communityStatus, type CommunityAccess, type CommunityStatus } from '@/components/ticketing/CommunityTicketGate';
import { useAbsorbYunoFees } from '@/hooks/useAbsorbYunoFees';
import { EventSalesStatus } from '@/components/ticketing/EventSalesStatus';
import { useEventPillarPaymentsReady } from '@/lib/paymentsReady';
import { EventWaitlistForm } from '@/components/ticketing/EventWaitlistForm';
import { getOptimizedImageUrl } from '@/lib/imageOptimization';
import { tableCapacityLabel } from '@/lib/tableCapacity';
import { toast } from 'sonner';
import { CheckoutSummaryBar } from '@/components/CheckoutSummaryBar';
import { demo3dFor } from '@/lib/demo3d';
import { Demo3dCard, Demo3dOverlay } from '@/components/demo/Demo3dOuiJadore';
import { OfferCard, OfferPrice, OfferStatus, OfferText, QuantitySelector } from '@/components/ticketing/OfferCard';
import { CheckoutSteps } from '@/components/CheckoutSteps';
import { getStoredPromoCodeForVenue, usePromoterTracking } from '@/hooks/usePromoterTracking';
import { ClientFloorPlanPicker } from '@/components/vip/ClientFloorPlanPicker';
import { useTableAvailability } from '@/hooks/useTableAvailability';
import { VenueFloorPlan } from '@/types';
import { useEventScarcity, type ScarcitySettings } from '@/hooks/useScarcitySettings';
import { guestListScarcity, scarcityBadgeText, ticketRemainingCounter } from '@/lib/guestListScarcity';
import { isPackSoldOut, type SoldOutFlags } from '@/lib/soldOut';
import { cn } from '@/lib/utils';
import { PublicPage } from '@/components/PublicPage';
import { tint } from '@/lib/proTheme';
import { usePosthogEvent } from '@/hooks/usePosthogEvent';
import { useVisitorTracking } from '@/hooks/useVisitorTracking';
import { capturePosthog } from '@/lib/posthog';
import { marketProps } from '@/lib/geo';
import { formatTicketDate, normalizeChainVisibility, publicFreeTickets, type ChainVisibility } from '@/lib/freeTicketing';
import { groupTicketsForDisplay, mapTicketGroup, ticketDisplayName, type TicketGroup } from '@/lib/ticketGroups';
import { TicketPackSection } from '@/components/ticketing/TicketPackSection';
import { useEventVip3d } from '@/vip/plan3d/api';
import { Vip3dTables } from '@/vip/plan3d/Vip3dTables';
import { useVip3dSection } from '@/vip/plan3d/useVip3dSection';
import { zoneTablesLeft } from '@/lib/tableZoneCapacity';

type SelectionType = 'ticket' | 'table' | 'guestlist';
type Selection = {
  type: SelectionType;
  id: string;
  quantity: number;
  price: number;
  name: string;
  zoneId?: string;
  deposit?: number;
  depositType?: 'fixed' | 'percentage';
  /** Pack « règlement sur place » : aucun frais, rien à payer en ligne. */
  onSite?: boolean;
  gender?: 'female' | 'male';
};

export default function TicketSelection() {
  // `resolving` : sur une URL propre /events/:host/:slug, l'id de la soirée
  // n'est connu qu'après une résolution serveur. Tant qu'elle court, la page
  // ne sait RIEN — ni que la soirée existe, ni qu'elle manque. Conclure
  // pendant ce temps affichait « Événement introuvable » à qui arrive par un
  // lien d'email ou de partage, avant que la billetterie ne s'affiche.
  const { eventId, basePath, venueSlug: slug, resolving } = useEventRoute();
  const navigate = usePreviewNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { t, language } = useLanguage();

  // Retour vers la fiche event : DÉPILE l'historique quand on vient d'y être
  // (sinon event ↔ billets s'empilent en boucle et le back matériel oscille
  // entre les deux au lieu de remonter vers la page club).
  const goBackToEvent = () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(`${basePath}`, { replace: true, state: { eventId } });
  };

  const [loading, setLoading] = useState(true);
  const [eventData, setEventData] = useState<{
    title: string; posterUrl?: string; startAt: string; endAt?: string;
    ticketingEnabled: boolean; tablesEnabled: boolean; venueId: string | null;
    ticketSellingMode: TicketSellingMode; presaleStartAt?: string; publicSaleStartAt?: string;
    waitlistEnabled?: boolean; maxTickets?: number | null; roundsVisibility?: 'sequential' | 'preview_upcoming' | 'all_open'; freeChainVisibility?: ChainVisibility;
    maxTicketsPerPerson?: number | null; salePasswordEnabled?: boolean;
    isBde?: boolean;
    /** Marché de la soirée (analytics PostHog). */
    timezone?: string | null; city?: string | null; organizerUserId?: string | null;
    /** « Complet » posé à la main sur cette soirée — voir lib/soldOut.ts. */
    soldOut?: SoldOutFlags;
  } | null>(null);
  const [hasPresaleAccess, setHasPresaleAccess] = useState(false);
  // Password-gated sale: unlocked state is per-event, persisted for the session.
  const [saleUnlocked, setSaleUnlocked] = useState(false);
  const [pwInput, setPwInput] = useState('');
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [ticketRounds, setTicketRounds] = useState<TicketRound[]>([]);
  // Packs de billets (billetterie libre) : sections repliables, lib/ticketGroups.
  const [ticketGroups, setTicketGroups] = useState<TicketGroup[]>([]);
  // Billets communauté : hôte + mon statut (abonné profil / newsletter), lu
  // seulement si la soirée en vend. La porte réelle est serveur (checkout).
  const hasCommunityRounds = ticketRounds.some(r => isCommunityAudience(r.audience));
  const community = useCommunityAccess(eventId, hasCommunityRounds);
  const [, setNowTick] = useState(Date.now());
  const [zones, setZones] = useState<TableZone[]>([]);
  const [packs, setPacks] = useState<TablePack[]>([]);
  const [guestList, setGuestList] = useState<{ id: string; quota: number | null; quotaFemale: number | null; quotaMale: number | null; freeBeforeTime: string; includesDrink: boolean; showRemaining: boolean; shareToken: string; count: number; femaleCount: number; maleCount: number; soldOut: boolean } | null>(null);
  // A DJ's personal guest list, surfaced ONLY when the visitor arrives with the
  // DJ's private link (?dj=<share_token>) — invisible to the general public.
  const [djGuestList, setDjGuestList] = useState<{ shareToken: string; freeBeforeTime: string; includesDrink: boolean; djName: string } | null>(null);
  const [floorPlan, setFloorPlan] = useState<VenueFloorPlan | null>(null);

  const [selection, setSelection] = useState<Selection | null>(() => {
    const restored = (location.state as { restoredSelection?: Selection } | null)?.restoredSelection;
    return restored || null;
  });
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  // Tickets ⇄ Tables VIP quick-nav (only rendered when the event sells both).
  const [activeTab, setActiveTab] = useState<'tickets' | 'tables'>('tickets');
  const ticketsRef = useRef<HTMLDivElement>(null);
  const tablesRef = useRef<HTMLDivElement>(null);
  // Démo temporaire de la réservation 3D (lien privé), voir src/lib/demo3d.ts.
  const [demo3dOpen, setDemo3dOpen] = useState(false);

  usePromoterTracking(eventData?.venueId || slug, eventId);
  const scarcitySettings = useEventScarcity(eventId);
  // Porte PAR PILIER : chaque pilier ne dépend que du compte qui l'encaisse.
  // Démo temporaire (lien privé) : les billets s'affichent même sans compte de paiement relié ; le serveur refuse
  // toujours le paiement lui-même.
  const paymentsReadyReal = useEventPillarPaymentsReady(eventId, 'tickets');
  const paymentsReady = demo3dFor(eventId) ? true : paymentsReadyReal;
  const tablesPaymentsReady = useEventPillarPaymentsReady(eventId, 'tables');
  // Occupation réelle des tables (RPC SECURITY DEFINER, lisible en anon).
  // L'ancienne lecture directe de table_reservations rendait 0 ligne pour un
  // visiteur anonyme → toutes les tables semblaient libres toute la nuit.
  const { unavailableTableIds, reservationsByZone, reservationsByPack } = useTableAvailability(eventId);

  useEffect(() => {
    if (eventId) fetchData();
    // Pas d'id ET plus rien à résoudre = lien réellement invalide : on conclut.
    // Tant que la résolution court, on ne conclut pas (voir `resolving`).
    else if (!resolving) setLoading(false);
  }, [eventId, resolving]);

  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // Show VIP tiers cheapest → most expensive for the client. A zone's price is
  // its cheapest pack; zones with no packs fall to the end.
  const sortedZones = useMemo(() => {
    const zonePrice = (zoneId: string) => {
      const zp = packs.filter(p => p.zoneId === zoneId);
      return zp.length ? Math.min(...zp.map(p => p.basePrice)) : Infinity;
    };
    return [...zones].sort((a, b) => zonePrice(a.id) - zonePrice(b.id));
  }, [zones, packs]);

  useEffect(() => {
    if (!loading && sortedZones.length > 0 && !selectedZoneId) {
      setSelectedZoneId(sortedZones[0].id);
    }
  }, [loading, sortedZones, selectedZoneId]);

  const fetchData = async () => {
    try {
      const { data: ev, error } = await supabase
        .from('events')
        .select('title, poster_url, start_at, end_at, ticketing_enabled, tables_enabled, venue_id, partner_venue_id, tables_mode, ticket_selling_mode, presale_start_at, public_sale_start_at, waitlist_enabled, max_tickets, rounds_visibility, free_chain_visibility, is_bde, max_tickets_per_person, sale_password_enabled, tickets_sold_out, tables_sold_out, guest_list_sold_out, sold_out_pack_ids, timezone, location_city, organizer_user_id')
        .eq('id', eventId)
        .single();
      if (error) throw error;

      const effectiveVenueId = ev.venue_id || ev.partner_venue_id || null;
      // Co-soirée org-led en mode « élite » : venue_id est NULL mais le club
      // partenaire porte des zones/packs VENUE-scopés que le mode élite ne clone
      // pas — scoper par event uniquement en mode basic ou sans club rattaché,
      // sinon la page publique listait 0 table.
      const isBasicTables = ev.tables_mode === 'basic' || !effectiveVenueId;

      const evData = {
        title: ev.title, posterUrl: ev.poster_url || undefined,
        startAt: ev.start_at, endAt: ev.end_at as string | undefined,
        ticketingEnabled: ev.ticketing_enabled, tablesEnabled: ev.tables_enabled,
        venueId: effectiveVenueId,
        ticketSellingMode: (ev.ticket_selling_mode as TicketSellingMode) || 'rounds',
        presaleStartAt: ev.presale_start_at || undefined, publicSaleStartAt: ev.public_sale_start_at || undefined,
        waitlistEnabled: ev.waitlist_enabled || false, maxTickets: ev.max_tickets ?? null,
        roundsVisibility: (ev.rounds_visibility as 'sequential' | 'preview_upcoming' | 'all_open') ?? 'sequential',
        freeChainVisibility: normalizeChainVisibility(ev.free_chain_visibility),
        isBde: ev.is_bde ?? false,
        maxTicketsPerPerson: ev.max_tickets_per_person ?? null,
        salePasswordEnabled: ev.sale_password_enabled ?? false,
        timezone: ev.timezone ?? null, city: ev.location_city ?? null, organizerUserId: ev.organizer_user_id ?? null,
        soldOut: {
          ticketsSoldOut: !!ev.tickets_sold_out,
          tablesSoldOut: !!ev.tables_sold_out,
          guestListSoldOut: !!ev.guest_list_sold_out,
          soldOutPackIds: (ev.sold_out_pack_ids as string[] | null) ?? [],
        } as SoldOutFlags,
      };
      setEventData(evData);

      // Restore prior unlock for password-gated sales (session-scoped).
      if (evData.salePasswordEnabled && sessionStorage.getItem(`yuno_sale_unlock_${eventId}`) === '1') {
        setSaleUnlocked(true);
      }

      if (ev.ticketing_enabled) {
        const [{ data: rounds }, { data: groups }] = await Promise.all([
          supabase.from('ticket_rounds').select('*').eq('event_id', eventId).order('position', { ascending: true }),
          // Une panne de lecture des packs ne cache aucun billet : ils s'affichent en liste.
          supabase.from('ticket_groups').select('id, event_id, name, description, position, hidden').eq('event_id', eventId).order('position', { ascending: true }),
        ]);
        setTicketGroups((groups || []).map(mapTicketGroup));
        if (rounds) {
          setTicketRounds(rounds.map(r => ({
            id: r.id, eventId: r.event_id, name: r.name, description: r.description,
            price: Number(r.price), maxTickets: r.max_tickets, ticketsSold: r.tickets_sold,
            position: r.position, isActive: r.is_active, autoActivate: r.auto_activate,
            manuallySoldOut: r.manually_sold_out ?? false,
            lastTicketsThreshold: r.last_tickets_threshold ?? 20, includesDrink: r.includes_drink ?? false,
            drinkDeadlineType: (r.drink_deadline_type as 'hours_after_start' | 'fixed_time') ?? 'hours_after_start',
            drinkDeadlineHours: r.drink_deadline_hours, drinkCutoffTime: r.drink_cutoff_time,
            entryDeadline: r.entry_deadline ? r.entry_deadline.substring(0, 5) : undefined,
            ticketType: (r.ticket_type as 'standard' | 'vip') ?? 'standard',
            audience: normalizeTicketAudience(r.audience),
            hidden: r.hidden ?? false, groupHidden: r.group_hidden ?? false, visibleFrom: r.visible_from, saleStartsAt: r.sale_starts_at, saleEndsAt: r.sale_ends_at,
            opensAfterRoundId: r.opens_after_round_id ?? null,
            groupId: r.group_id ?? null, groupLabel: r.group_label ?? null,
            createdAt: r.created_at, updatedAt: r.updated_at,
          })));
        }
      }

      if (ev.tables_enabled) {
        // Zones + packs viennent TOUJOURS du même périmètre (les packs pointent
        // les zone_id du périmètre choisi). Même logique de repli que le plan de
        // salle plus bas : périmètre primaire, PUIS l'autre s'il est vide —
        // couvre le mode élite org-led (données venue-scopées du club) comme
        // les co-soirées héritées aux zones event-scopées.
        const fetchZonesPacks = async (scope: 'event' | 'venue') => {
          const zoneQuery = scope === 'event'
            ? supabase.from('table_zones').select('*').eq('event_id', eventId).order('position', { ascending: true })
            : supabase.from('table_zones').select('*').eq('venue_id', effectiveVenueId).order('position', { ascending: true });
          const packQuery = scope === 'event'
            ? supabase.from('table_packs').select('*').eq('event_id', eventId).eq('is_active', true).order('position', { ascending: true })
            : supabase.from('table_packs').select('*').eq('venue_id', effectiveVenueId).eq('is_active', true).order('position', { ascending: true });
          const [{ data: z }, { data: p }] = await Promise.all([zoneQuery, packQuery]);
          return { zones: z || [], packs: p || [] };
        };

        const primaryScope: 'event' | 'venue' = isBasicTables ? 'event' : 'venue';
        let scoped = await fetchZonesPacks(primaryScope);
        if (scoped.zones.length === 0) {
          const fallbackScope: 'event' | 'venue' = primaryScope === 'event' ? 'venue' : 'event';
          if (fallbackScope === 'event' || effectiveVenueId) {
            const fb = await fetchZonesPacks(fallbackScope);
            if (fb.zones.length > 0) scoped = fb;
          }
        }

        const zonesData = scoped.zones;
        const packsData = scoped.packs;
        setZones(zonesData.map(z => ({
          id: z.id, venueId: z.venue_id, name: z.name, color: z.color,
          tablesCount: z.tables_count || 1, position: z.position,
          lastTablesThreshold: z.last_tables_threshold ?? 20, createdAt: z.created_at, updatedAt: z.updated_at,
        })));

        const { data: eventSettingsData } = await supabase.from('event_table_settings').select('*').eq('event_id', eventId).maybeSingle();
        const priceOverrides: Record<string, number> = {};
        if (eventSettingsData?.preset_id) {
          const { data: presetData } = await supabase.from('table_pack_presets').select('*').eq('id', eventSettingsData.preset_id).maybeSingle();
          if (presetData?.packs) {
            (presetData.packs as { packId: string; customPrice: number | null }[]).forEach(pp => {
              if (pp.customPrice !== null) priceOverrides[pp.packId] = pp.customPrice;
            });
          }
        } else if (eventSettingsData?.custom_prices) {
          (eventSettingsData.custom_prices as { packId: string; customPrice: number | null }[]).forEach(cp => {
            if (cp.customPrice !== null) priceOverrides[cp.packId] = cp.customPrice;
          });
        }

        setPacks(packsData.map(p => ({
          id: p.id, zoneId: p.zone_id, venueId: p.venue_id, name: p.name, description: p.description,
          basePrice: priceOverrides[p.id] ?? Number(p.base_price), baseCapacity: p.base_capacity,
          paymentMode: (p.payment_mode as 'online' | 'on_site') || 'online',
          extraPersonPrice: p.extra_person_price ? Number(p.extra_person_price) : 0,
          maxExtraPersons: p.max_extra_persons ?? 0, deposit: p.deposit ? Number(p.deposit) : 0,
          depositType: (p.deposit_type as 'fixed' | 'percentage') || 'fixed',
          minimumSpend: Number(p.minimum_spend) || 0, arrivalDeadline: p.arrival_deadline || undefined, tablesCount: p.tables_count || 1, limitTables: !!p.limit_tables,
          position: p.position, isActive: p.is_active, createdAt: p.created_at, updatedAt: p.updated_at,
        })));

        // L'occupation par zone vient du hook useTableAvailability (RPC lisible
        // en anon) — l'ancienne lecture directe `status='paid'` rendait 0 ligne
        // aux visiteurs anonymes et laissait vendre des zones complètes.

        const { data: fpEvent } = await supabase.from('venue_floor_plans').select('*').eq('event_id', eventId!).maybeSingle();
        let fpData = fpEvent;
        if (!fpData && effectiveVenueId) {
          const { data: fpVenue } = await supabase.from('venue_floor_plans').select('*').eq('venue_id', effectiveVenueId).is('event_id', null).maybeSingle();
          fpData = fpVenue;
        }
        if (fpData) {
          setFloorPlan({
            id: fpData.id, venueId: fpData.venue_id,
            layout: fpData.layout as VenueFloorPlan['layout'],
            createdAt: fpData.created_at, updatedAt: fpData.updated_at,
            backgroundImageUrl: fpData.background_image_url || undefined,
          } as VenueFloorPlan & { backgroundImageUrl?: string });
        } else {
          setFloorPlan(null);
        }
      }

      const { data: glRows } = await supabase.from('guest_lists').select('id, quota, quota_female, quota_male, free_before_time, includes_drink, show_remaining, share_token, visible_on_club_page, holder_type, manually_sold_out')
        .eq('event_id', eventId!).eq('is_active', true).eq('visible_on_club_page', true);
      // La liste club est prioritaire ; sinon on affiche la première part marquée
      // « publique » (une part déléguée dont le preset a choisi la visibilité publique).
      // Les parts non visibles restent accessibles seulement via leur lien (RPC token).
      const glData = (glRows || []).find(r => r.holder_type === 'club') ?? (glRows || [])[0] ?? null;
      if (glData) {
        // Fill counts via SECURITY DEFINER RPC. Anon visitors can't read
        // guest_list_entries under RLS (a direct count silently returns 0 → a full
        // list would look wide open on the public ticket page). The RPC returns
        // aggregate counts only (no guest PII) and normalizes gender variants
        // (F/M/female/male/femme/homme) so the Femme/Homme cards fill correctly.
        const { data: fillRaw } = await supabase
          .rpc('get_guest_list_public_fill', { _guest_list_id: glData.id })
          .maybeSingle();
        const fill = fillRaw as { total_count: number; female_count: number; male_count: number } | null;
        setGuestList({ id: glData.id, quota: glData.quota, quotaFemale: glData.quota_female, quotaMale: glData.quota_male, freeBeforeTime: glData.free_before_time?.substring(0, 5) || '02:00', includesDrink: glData.includes_drink, showRemaining: glData.show_remaining ?? true, shareToken: glData.share_token, count: fill?.total_count || 0, femaleCount: fill?.female_count || 0, maleCount: fill?.male_count || 0, soldOut: !!glData.manually_sold_out });
      }

      // DJ guest list via private link (?dj=<share_token>). Resolved by a SECURITY
      // DEFINER token RPC (ignores visible_on_club_page), so it surfaces here only
      // for visitors who hold the DJ's link — never on the bare public ticket page.
      const djToken = (searchParams.get('dj') || '').trim();
      if (djToken) {
        const { data: djGlRaw } = await supabase.rpc('get_guest_list_by_token', { _token: djToken }).maybeSingle();
        const djGl = djGlRaw as { dj_id: string | null; event_id: string; share_token: string; free_before_time: string | null; includes_drink: boolean } | null;
        if (djGl && djGl.dj_id && djGl.event_id === eventId) {
          const { data: djRow } = await supabase.from('djs_public').select('stage_name').eq('id', djGl.dj_id).maybeSingle();
          setDjGuestList({
            shareToken: djGl.share_token,
            freeBeforeTime: djGl.free_before_time?.substring(0, 5) || '02:00',
            includesDrink: djGl.includes_drink,
            djName: djRow?.stage_name || 'DJ',
          });
        }
      }

      const hasPromoRef = !!searchParams.get('ref') || !!getStoredPromoCodeForVenue(effectiveVenueId || undefined);
      if (hasPromoRef) {
        setHasPresaleAccess(true);
      } else {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const filters = [`user_id.eq.${user.id}`];
          const normalizedEmail = user.email?.toLowerCase().trim();
          if (normalizedEmail) filters.push(`email.eq.${normalizedEmail}`);
          const { data: wlEntry } = await supabase.from('event_waitlist').select('id, presale_access').eq('event_id', eventId!).or(filters.join(',')).maybeSingle();
          setHasPresaleAccess(!!wlEntry);
        } else {
          setHasPresaleAccess(false);
        }
      }
    } catch (err) {
      console.error(err);
      toast.error(t('tickets.errorLoading'));
    } finally {
      setLoading(false);
    }
  };

  const standardRounds = ticketRounds.filter(r => r.ticketType === 'standard');
  const vipRounds = ticketRounds.filter(r => r.ticketType === 'vip');
  const isTimedEntry = eventData?.ticketSellingMode === 'timed_entry';
  const isSimple = eventData?.ticketSellingMode === 'simple';
  const isFree = eventData?.ticketSellingMode === 'free';
  const totalSoldAllRounds = ticketRounds.reduce((sum, r) => sum + r.ticketsSold, 0);
  // Jauge de la soirée : obligatoire en mode simple, facultative en mode libre.
  const simpleGlobalSoldOut = (isSimple || isFree) && eventData?.maxTickets ? totalSoldAllRounds >= eventData.maxTickets : false;
  // Un round est épuisé s'il a atteint sa capacité OU s'il a été marqué épuisé manuellement.
  const isRoundSoldOut = (r: TicketRound) => r.manuallySoldOut || r.ticketsSold >= r.maxTickets;
  // « Complet » posé sur TOUTE la billetterie de la soirée : même effet qu'un
  // épuisement organique, sans refermer aucun palier (donc réversible d'un clic).
  const soldOutFlagsEv: SoldOutFlags = eventData?.soldOut ?? { ticketsSoldOut: false, tablesSoldOut: false, guestListSoldOut: false, soldOutPackIds: [] };
  const allRoundsSoldOut = soldOutFlagsEv.ticketsSoldOut || simpleGlobalSoldOut || (ticketRounds.length > 0 && ticketRounds.every(isRoundSoldOut));
  const rawSalesStatus = eventData
    ? getEventSalesStatus({ presaleStartAt: eventData.presaleStartAt, publicSaleStartAt: eventData.publicSaleStartAt, waitlistEnabled: eventData.waitlistEnabled, endAt: eventData.endAt }, allRoundsSoldOut)
    : 'public_sale' as const;
  // ── Porte de paiement, PILIER PAR PILIER ─────────────────────────────────
  // Sans compte Stripe actif, le serveur refuse tout checkout PAYANT : billets,
  // tables et boissons se taisent (jamais un formulaire condamné à un message
  // d'erreur au clic « Payer »). La guest list, elle, est GRATUITE : elle ne
  // touche aucun compte Stripe et reste en ligne. Une soirée qui n'ouvre qu'une
  // liste invités n'a donc besoin d'aucun Stripe pour vivre dans l'app.
  // Comptes démo @womber.fr exclus de la porte (checkout simulé serveur).
  const paidBlocked = !paymentsReady;
  const hasFreeEntry = !!guestList || !!djGuestList;
  // La page ne bascule en « bientôt » que s'il ne reste RIEN à proposer.
  // Un pack « règlement sur place » se réserve sans Stripe : il tient la page
  // ouverte, comme une entrée gratuite.
  const hasOnSitePacks = !!eventData?.tablesEnabled && packs.some(p => p.isActive && p.paymentMode === 'on_site');
  // Tables dont l'encaisseur est prêt : elles tiennent aussi la page ouverte.
  const hasPayableTables = !!eventData?.tablesEnabled && tablesPaymentsReady && packs.some(p => p.isActive);
  const paymentsGateClosed =
    paidBlocked && !hasFreeEntry && !hasOnSitePacks && !hasPayableTables && (rawSalesStatus === 'public_sale' || rawSalesStatus === 'presale');
  const salesStatus = paymentsGateClosed ? 'coming_soon' : rawSalesStatus;

  const visibility = eventData?.roundsVisibility ?? 'sequential';
  type VisibleRound = TicketRound & { _previewOnly?: boolean; _previewLabel?: string; _ended?: boolean };
  const getVisibleRounds = (allRounds: TicketRound[]): VisibleRound[] => {
    // Billetterie libre : chaque billet a son affichage et sa fenêtre de vente
    // (lib/freeTicketing, même règle que le checkout). Cachés = absents.
    if (isFree) {
      const tz = eventData?.timezone || undefined;
      const locale = language === 'en' ? 'en-GB' : language === 'es' ? 'es-ES' : 'fr-FR';
      return publicFreeTickets(allRounds, Date.now(), eventData?.freeChainVisibility ?? 'preview').map(({ ticket, phase }) => {
        // Un round qui attend qu'un autre billet soit complet reste un simple
        // « Bientôt » : la mécanique de la file est l'affaire du pro, pas de
        // l'acheteur (décision de Paul, 16/10). Seule une date de vente se dit.
        return {
          ...ticket,
          // Un billet épuisé est aussi fermé (is_active = false) : il se lit
          // « Complet », jamais « Bientôt » — c'est le cas normal d'un round passé.
          _previewOnly: phase === 'upcoming' && !isRoundSoldOut(ticket),
          _previewLabel: phase === 'upcoming' && ticket.isActive && ticket.saleStartsAt
            ? t('tickets.free.phase.opensAt').replace('{date}', formatTicketDate(ticket.saleStartsAt, tz, locale))
            : undefined,
          _ended: phase === 'ended',
        };
      });
    }
    if (isSimple || isTimedEntry) return allRounds;
    if (visibility === 'all_open') return allRounds;
    // Les tarifs communauté vivent À CÔTÉ de la séquence publique (Early Bird →
    // Regular…) : toujours proposés (actifs), en tête, jamais dans la file. Le
    // serveur applique la même règle (create-ticket-checkout).
    const communityRounds = allRounds.filter(r => isCommunityAudience(r.audience) && r.isActive);
    const rounds = allRounds.filter(r => !isCommunityAudience(r.audience));
    if (visibility === 'sequential') {
      const visible: VisibleRound[] = [...communityRounds];
      let foundAvailable = false;
      for (const r of rounds) {
        const soldOut = isRoundSoldOut(r);
        if (soldOut) { visible.push(r); }
        else if (!foundAvailable) { visible.push(r); foundAvailable = true; }
      }
      return visible;
    }
    const visible: VisibleRound[] = [...communityRounds];
    let foundAvailable = false;
    for (const r of rounds) {
      const soldOut = isRoundSoldOut(r);
      if (soldOut) { visible.push(r); continue; }
      if (!foundAvailable) { visible.push(r); foundAvailable = true; }
      else { visible.push({ ...r, _previewOnly: true }); }
    }
    return visible;
  };

  const heroImage = eventData?.posterUrl;
  const salesIsOpen = salesStatus === 'public_sale' || (salesStatus === 'presale' && hasPresaleAccess);
  // Password-gated sale: hide everything buyable until the buyer unlocks.
  const saleLocked = !!eventData?.salePasswordEnabled && !saleUnlocked;
  // Per-order ticket cap mirrors the owner's per-person limit (server enforces
  // the true cumulative cap). No limit set → keep the historical default of 10.
  const ticketMax = eventData?.maxTicketsPerPerson ?? 10;
  // Props « communauté » d'une carte de tarif : audience + statut de la personne.
  const communityFor = (round: TicketRound): CommunityCardProps | undefined => {
    const audience = round.audience ?? 'everyone';
    if (audience === 'everyone' || !eventId) return undefined;
    return { audience, status: communityStatus(audience, community.access, community.loggedIn), access: community.access, eventId, refresh: community.refresh };
  };

  // Tickets ⇄ Tables VIP quick-nav: only worth showing when the event sells both.
  const ticketsExist = salesIsOpen && !saleLocked && !paidBlocked && (standardRounds.length > 0 || vipRounds.length > 0);
  // Un billet « Épuisé » montré à l'acheteur (Analyses › Trafic › La demande qui
  // reste) : une fois par billet et par onglet ; le serveur dédoublonne aussi.
  const soldOutSeen = useRef<Set<string>>(new Set());
  const soldOutShown = ticketsExist
    ? [...getVisibleRounds(standardRounds), ...getVisibleRounds(vipRounds)].filter((r) => !r._previewOnly && isRoundSoldOut(r)).map((r) => r.id)
    : [];
  const soldOutKey = soldOutShown.join(',');
  useEffect(() => {
    if (!eventId || !soldOutKey) return;
    for (const id of soldOutKey.split(',')) {
      if (soldOutSeen.current.has(id)) continue;
      soldOutSeen.current.add(id);
      capturePosthog('ticket_sold_out_seen', { event_id: eventId, tier_id: id });
    }
  }, [eventId, soldOutKey]);
  // Sans Stripe, seuls les packs « règlement sur place » restent proposés.
  const sellablePacks = (!tablesPaymentsReady ? packs.filter(p => p.paymentMode === 'on_site') : packs);
  const tablesBlocked = !tablesPaymentsReady && sellablePacks.length === 0;
  const tablesExist = salesIsOpen && !saleLocked && !tablesBlocked && zones.length > 0;
  // Réservation en 3D : sans paquet rendu par le serveur (interrupteur éteint, pas de 3D, panne), la section Tables VIP
  // reste EXACTEMENT celle d'aujourd'hui (test vip3dSection.test.ts).
  const { vip3d } = useEventVip3d(eventId, { enabled: !!eventData?.tablesEnabled });
  const vip3dSection = useVip3dSection({ vip3d, eventData, language, basePath, eventId, zones, sellablePacks, soldOut: soldOutFlagsEv, reservationsByPack, reservationsByZone, unavailableTableIds, searchParams });
  const showSectionTabs = ticketsExist && tablesExist;

  const scrollToSection = (ref: React.RefObject<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    // Offset for the sticky tab bar so the heading isn't tucked under it.
    const y = el.getBoundingClientRect().top + window.scrollY - 60;
    window.scrollTo({ top: y, behavior: 'smooth' });
  };

  // Scroll spy: highlight the tab for whichever section is in view.
  useEffect(() => {
    if (!showSectionTabs) return;
    const onScroll = () => {
      const top = tablesRef.current?.getBoundingClientRect().top;
      if (top == null) return;
      setActiveTab(top <= 72 ? 'tables' : 'tickets');
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [showSectionTabs]);

  const handleUnlock = async () => {
    const pw = pwInput.trim();
    if (!pw || !eventId) return;
    setPwSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('unlock_event_sale', { p_event_id: eventId, p_password: pw });
      if (error) throw error;
      if (data === true) {
        setSaleUnlocked(true);
        sessionStorage.setItem(`yuno_sale_unlock_${eventId}`, '1');
        // Remembered so checkout can mint the per-buyer grant once the email is known.
        sessionStorage.setItem(`yuno_sale_pw_${eventId}`, pw);
        setPwInput('');
      } else {
        toast.error(t('tickets.salePasswordWrong'));
      }
    } catch (err) {
      console.error(err);
      toast.error(t('tickets.errorLoading'));
    } finally {
      setPwSubmitting(false);
    }
  };

  const selectItem = (type: SelectionType, id: string, price: number, name: string, zoneId?: string, deposit?: number, depositType?: 'fixed' | 'percentage', onSite?: boolean) => {
    if (selection?.id === id) { setSelection(null); return; }
    setSelection({ type, id, quantity: 1, price, name, zoneId, deposit, depositType, onSite });
    // Le choix compte dès le tap (Analyses › Trafic : billets choisis, même sans achat).
    capturePosthog('offer_picked', { pillar: type === 'ticket' ? 'tickets' : type === 'table' ? 'tables' : 'guest_list', ref_id: id, price, ...selectionMarket });
  };

  const updateQuantity = (delta: number) => {
    if (!selection) return;
    const cap = selection.type === 'ticket' ? ticketMax : 10;
    const newQty = selection.quantity + delta;
    if (newQty <= 0) { setSelection(null); }
    else if (newQty <= cap) { setSelection({ ...selection, quantity: newQty }); }
  };

  // Marché de la soirée, joint à chaque événement PostHog de la page.
  const selectionMarket = marketProps({
    timezone: eventData?.timezone,
    city: eventData?.city,
    eventId,
    venueId: eventData?.venueId,
    organizerUserId: eventData?.organizerUserId,
  });
  usePosthogEvent('table_zone_viewed', selectedZoneId, { zone_id: selectedZoneId, placement: 'selection', ...selectionMarket });
  // Le parcours d'achat CONTINUE la visite de l'onglet : la Vue en direct la
  // garde vivante, et son étape (panier, paiement) vient du tunnel.
  useVisitorTracking(eventData?.venueId || undefined, eventId || undefined, undefined, { keepSession: true });

  const handleContinue = () => {
    if (!selection) return;
    // Choix validé (bouton « Continuer ») : formule / palier + étape du tunnel.
    const pillar = selection.type === 'ticket' ? 'tickets' : selection.type === 'table' ? 'tables' : 'guest_list';
    if (selection.type === 'ticket') {
      capturePosthog('ticket_tier_selected', { tier_id: selection.id, price: selection.price, quantity: selection.quantity, ...selectionMarket });
    } else if (selection.type === 'table') {
      capturePosthog('table_pack_selected', {
        pack_id: selection.id,
        zone_id: selection.zoneId ?? null,
        payment_mode: selection.onSite ? 'on_site' : 'online',
        price: selection.price,
        guests: selection.quantity,
        ...selectionMarket,
      });
    }
    capturePosthog('checkout_step_completed', { pillar, step: 'tier', ...selectionMarket });
    const ref = (searchParams.get('ref') || '').trim();
    const src = (searchParams.get('src') || '').trim();
    if (selection.type === 'guestlist') {
      // Public guest list → stay in the normal Yuno reservation flow, no jump to
      // the standalone share-link page. A gendered selection carries its gender so
      // checkout skips the in-page gender picker entirely.
      const params = new URLSearchParams();
      if (selection.gender) params.set('gender', selection.gender);
      if (ref) params.set('ref', ref);
      if (src) params.set('src', src);
      const suffix = params.toString() ? `?${params.toString()}` : '';
      navigate(`${basePath}/guestlist-checkout${suffix}`, { state: { eventId } });
      return;
    }
    if (selection.type === 'ticket') {
      const params = new URLSearchParams();
      if (selection.quantity > 1) params.set('qty', String(selection.quantity));
      if (ref) params.set('ref', ref);
      if (src) params.set('src', src);
      const suffix = params.toString() ? `?${params.toString()}` : '';
      navigate(`${basePath}/tickets/${selection.id}${suffix}`, { state: { eventId } });
      return;
    }
    const tableParams = new URLSearchParams();
    if (selection.zoneId) tableParams.set('zone', selection.zoneId);
    tableParams.set('guests', String(selection.quantity));
    if (ref) tableParams.set('ref', ref);
    if (src) tableParams.set('src', src);
    navigate(`${basePath}/table/${selection.id}?${tableParams.toString()}`, { state: { eventId } });
  };

  // When the club absorbs the Yuno commission, the fan-facing fee line becomes just the
  // Stripe transaction cost — keep this preview in lockstep with the checkout edge fn.
  const feeAbsorbed = useAbsorbYunoFees(eventData?.venueId ?? null);
  const total = selection ? selection.price * selection.quantity : 0;
  const totalWithFees = (() => {
    if (total <= 0 || !selection) return 0;
    // Règlement sur place : le prix reste informatif, aucun frais Yuno.
    if (selection.type === 'table' && selection.onSite) return total;
    if (selection.type === 'table' && selection.deposit !== undefined && selection.deposit > 0) {
      let depositAmount: number;
      if (selection.depositType === 'percentage') {
        depositAmount = Math.round(total * selection.deposit / 100 * 100) / 100;
      } else {
        depositAmount = selection.deposit;
      }
      return total + customerTransactionFee(depositAmount, 'tables', feeAbsorbed, eventData?.isBde ?? false);
    }
    return total + customerTransactionFee(total, selection.type === 'table' ? 'tables' : 'tickets', feeAbsorbed, eventData?.isBde ?? false);
  })();

  if (loading || resolving) {
    // Skeleton plutôt que spinner : la page garde sa structure (bandeau, étapes,
    // cartes de tarif), donc rien ne saute quand les données arrivent.
    return <TicketSelectionSkeleton />;
  }

  if (!eventData) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4 gap-4">
        <p className="text-muted-foreground text-sm">{t('tickets.eventNotFound')}</p>
        <button onClick={goBackToEvent} className="flex items-center gap-2 text-sm text-white/50 hover:text-white transition-colors">
          <ArrowLeft className="h-4 w-4" /> {t('common.back')}
        </button>
      </div>
    );
  }

  return (
    <div className={cn('min-h-screen bg-background', selection ? 'pb-44' : 'pb-36')}>
      {/* Blurred hero header */}
      <div className="relative overflow-hidden" style={{ height: 'calc(11rem + env(safe-area-inset-top, 0px))' }}>
        {heroImage && (
          <img
            src={getOptimizedImageUrl(heroImage, { width: 800, quality: 60 })}
            alt=""
            className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-50"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-background/40 via-background/50 to-background" />
        <button
          onClick={goBackToEvent}
          className="absolute left-4 z-10 flex items-center justify-center h-9 w-9 text-snow hover:opacity-80 transition-opacity"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 1rem)', borderRadius: '2px', background: 'rgba(0,0,0,0.40)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', border: 'none' }}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="absolute bottom-5 left-4 right-4 z-10">
          <h1 className="text-xl font-bold tracking-tight">{t('ticketSel.title')}</h1>
          <p className="text-xs text-white/50 mt-0.5 font-medium">{eventData.title}</p>
        </div>
      </div>

      <PublicPage variant="flow">
      {/* Progress steps */}
      <div className="px-4 pt-3">
        <CheckoutSteps currentStep={1} />
      </div>

      {/* Status banners. */}
      <div className="px-4 pt-2 space-y-3">
        {(salesStatus === 'coming_soon' || salesStatus === 'presale' || salesStatus === 'sold_out' || salesStatus === 'ended') && (
          <EventSalesStatus
            event={{ presaleStartAt: eventData.presaleStartAt, publicSaleStartAt: eventData.publicSaleStartAt, waitlistEnabled: eventData.waitlistEnabled, endAt: eventData.endAt }}
            allRoundsSoldOut={salesStatus === 'sold_out'}
            hasPresaleAccess={hasPresaleAccess}
            forcedStatus={paymentsGateClosed ? 'coming_soon' : undefined}
          />
        )}
        {salesStatus === 'coming_soon' && eventData?.waitlistEnabled && (
          <EventWaitlistForm eventId={eventId!} />
        )}
        {salesIsOpen && !saleLocked && eventData?.maxTicketsPerPerson && (
          <div className="flex items-center gap-2 rounded-xl px-3 py-2.5"
            style={{ background: 'rgb(var(--ink)/0.04)', border: '1px solid rgb(var(--ink)/0.08)' }}>
            <Users className="h-3.5 w-3.5 text-white/60 shrink-0" />
            <span className="text-xs text-white/55">
              {t('tickets.maxPerPersonNotice').replace('{count}', String(eventData.maxTicketsPerPerson))}
            </span>
          </div>
        )}
      </div>

      {/* Password gate */}
      {salesIsOpen && saleLocked && (
        <div className="px-4 mt-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[var(--sf-141414)] p-5 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full" style={{ background: 'rgba(232,25,44,0.10)' }}>
              <Lock className="h-5 w-5 text-primary" />
            </div>
            <h2 className="text-base font-bold">{t('tickets.salePasswordGateTitle')}</h2>
            <p className="text-xs text-white/60 mt-1.5 mb-4 leading-relaxed">{t('tickets.salePasswordGateDesc')}</p>
            <Input
              type="text"
              autoComplete="off"
              value={pwInput}
              onChange={(e) => setPwInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleUnlock(); }}
              placeholder={t('tickets.salePasswordGatePlaceholder')}
              className="text-center"
            />
            <Button
              onClick={handleUnlock}
              disabled={pwSubmitting || !pwInput.trim()}
              className="w-full mt-3 font-semibold"
              style={{ background: '#E8192C', color: '#fff' }}
            >
              {pwSubmitting ? '…' : t('tickets.salePasswordGateUnlock')}
            </Button>
          </div>
        </div>
      )}

      {/* Tickets ⇄ Tables VIP quick-nav */}
      {showSectionTabs && (
        <div
          className="sticky top-0 z-30 px-4 pt-2.5 pb-2 mt-3"
          style={{ background: 'rgb(var(--glass-10-10-10)/0.92)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}
        >
          <div className="flex gap-1.5 p-1 rounded-lg border border-white/[0.07] bg-white/[0.03] max-w-md mx-auto">
            <button
              onClick={() => { setActiveTab('tickets'); scrollToSection(ticketsRef); }}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 h-9 rounded-md text-xs font-bold uppercase tracking-wide transition-all duration-150',
                activeTab === 'tickets' ? 'bg-white/[0.10] text-white' : 'text-white/55 hover:text-white/65'
              )}
            >
              <Ticket className="h-3.5 w-3.5" />
              {t('tickets.tickets')}
            </button>
            <button
              onClick={() => { setActiveTab('tables'); scrollToSection(tablesRef); }}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 h-9 rounded-md text-xs font-bold uppercase tracking-wide transition-all duration-150',
                activeTab === 'tables' ? 'bg-white/[0.10] text-white' : 'text-white/55 hover:text-white/65'
              )}
            >
              <Users className="h-3.5 w-3.5" />
              {t('tables.vipTables')}
            </button>
          </div>
        </div>
      )}

      {/* All sections stacked */}
      <div ref={ticketsRef} className="px-4 mt-4 space-y-2.5">

        {/* STANDARD TICKETS — rangés en packs repliables quand la billetterie
            libre en a (lib/ticketGroups) : billets hors pack d'abord, puis
            chaque pack, ouvert par défaut. */}
        {salesIsOpen && !saleLocked && !paidBlocked && standardRounds.length > 0 && (() => {
          const visible = getVisibleRounds(standardRounds);
          const renderTicket = (round: VisibleRound, variant: 'card' | 'row') => (
            <TicketCard
              key={round.id}
              round={round}
              variant={variant}
              isSelected={selection?.id === round.id}
              quantity={selection?.id === round.id ? selection.quantity : 0}
              onSelect={() => selectItem('ticket', round.id, round.price, ticketDisplayName(round.name, round.groupLabel))}
              onQuantityChange={updateQuantity}
              t={t}
              scarcity={scarcitySettings}
              isSimple={isSimple}
              globalMaxTickets={eventData?.maxTickets}
              totalSold={totalSoldAllRounds}
              previewOnly={round._previewOnly === true}
              previewLabel={round._previewLabel}
              ended={round._ended === true}
              maxQuantity={ticketMax}
              community={communityFor(round)}
            />
          );
          if (!isFree || ticketGroups.length === 0) {
            return <div className="space-y-2.5">{visible.map(round => renderTicket(round, 'card'))}</div>;
          }
          const { loose, packs } = groupTicketsForDisplay(ticketGroups, visible.map(round => ({
            ...round,
            buyable: !round._previewOnly && !round._ended && !isRoundSoldOut(round) && communityFor(round)?.status !== 'locked',
          })));
          return (
            <div className="space-y-2.5">
              {loose.map(round => renderTicket(round, 'card'))}
              {packs.map(({ group, tickets, fromPrice }) => (
                <TicketPackSection
                  key={group.id}
                  name={group.name}
                  description={group.description}
                  subtitle={fromPrice !== null
                    ? t('ticketSel.packFrom').replace('{price}', `${fromPrice.toFixed(2)} €`)
                    : tickets.every(r => !r._previewOnly && !r._ended && isRoundSoldOut(r))
                      ? (t('tickets.soldOut') || 'Épuisé')
                      : (t('tickets.comingSoon') || 'Bientôt')}
                  collapseLabel={t('ticketSel.packCollapse')}
                  expandLabel={t('ticketSel.packExpand')}
                >
                  {tickets.map(round => renderTicket(round, 'row'))}
                </TicketPackSection>
              ))}
            </div>
          );
        })()}

        {/* VIP TICKETS */}
        {salesIsOpen && !saleLocked && !paidBlocked && vipRounds.length > 0 && (
          <>
            <SectionDivider icon={<Crown className="h-2.5 w-2.5" />} label={t('ticketSel.vipExperience')} />
            <div className="space-y-2.5">
              {getVisibleRounds(vipRounds).map(round => (
                <TicketCard
                  key={round.id}
                  round={round}
                  isSelected={selection?.id === round.id}
                  quantity={selection?.id === round.id ? selection.quantity : 0}
                  onSelect={() => selectItem('ticket', round.id, round.price, round.name)}
                  onQuantityChange={updateQuantity}
                  t={t}
                  isVip
                  scarcity={scarcitySettings}
                  isSimple={isSimple}
                  globalMaxTickets={eventData?.maxTickets}
                  totalSold={totalSoldAllRounds}
                  previewOnly={round._previewOnly === true}
                  previewLabel={round._previewLabel}
                  ended={round._ended === true}
                  maxQuantity={ticketMax}
                  community={communityFor(round)}
                />
              ))}
            </div>
          </>
        )}

        {/* GUEST LIST — under the tickets, above the VIP tables. A gendered list
            publishes as two separate cards (Femme / Homme), no in-page gender picker. */}
        {salesIsOpen && !saleLocked && guestList && (() => {
          const hasSplit = guestList.quotaFemale !== null || guestList.quotaMale !== null;
          // Rareté : même règle que les paliers de billets (badge à un seuil,
          // compteur plafonné), lue dans event_scarcity_settings. Sans réglage,
          // le compteur brut suit `show_remaining` de la part, comme avant.
          const signal = (capKey: string, quota: number | null, count: number) =>
            guestListScarcity(scarcitySettings, { capKey, quota, count, showRemaining: guestList.showRemaining });
          // Liste fermée à la main (toute la soirée, ou cette part) : elle reste
          // affichée, marquée « Complet » — c'est le signal que la soirée marche.
          const glClosed = soldOutFlagsEv.guestListSoldOut || guestList.soldOut;
          const cards: { gender?: 'female' | 'male'; label: string; symbol: string; isFull: boolean; badge: { label: string; emoji: boolean } | null; counter: number | null }[] = hasSplit
            ? [
                ...(guestList.quotaFemale && guestList.quotaFemale > 0
                  ? [{ gender: 'female' as const, label: `${t('guestList.title')} ${t('guestList.female')}`, symbol: '♀', ...signal(`${guestList.id}:female`, guestList.quotaFemale, guestList.femaleCount) }]
                  : []),
                ...(guestList.quotaMale && guestList.quotaMale > 0
                  ? [{ gender: 'male' as const, label: `${t('guestList.title')} ${t('guestList.male')}`, symbol: '♂', ...signal(`${guestList.id}:male`, guestList.quotaMale, guestList.maleCount) }]
                  : []),
              ]
            : [{ label: t('guestList.title'), symbol: '', ...signal(guestList.id, guestList.quota, guestList.count) }];

          // Une liste pleine d'elle-même disparaît (comportement historique) ; une
          // liste FERMÉE À LA MAIN reste et affiche « Complet » : le club a choisi
          // de le dire, pas de faire disparaître son offre.
          if (!glClosed && cards.every(c => c.isFull)) return null;

          return (
            <>
              <SectionDivider icon={<Users className="h-2.5 w-2.5" />} label={t('guestList.title')} />
              {cards.map(c => {
                const isFull = c.isFull || glClosed;
                const selId = c.gender ? `${guestList.id}:${c.gender}` : guestList.id;
                const isSel = selection?.type === 'guestlist' && selection.id === selId;
                return (
                  <button
                    key={c.gender || 'all'}
                    disabled={isFull}
                    onClick={() => {
                      if (isFull) return;
                      setSelection(isSel ? null : { type: 'guestlist', id: selId, quantity: 1, price: 0, name: c.label, gender: c.gender });
                      if (!isSel) capturePosthog('offer_picked', { pillar: 'guest_list', ref_id: null, price: 0, ...selectionMarket });
                    }}
                    className={cn(
                      'relative w-full rounded border p-4 text-left transition-all',
                      isFull
                        ? 'opacity-45 cursor-default border-white/[0.06]'
                        : cn('active:scale-[0.99]', isSel ? 'border-orange-500/50' : 'border-orange-500/20 hover:border-orange-500/35')
                    )}
                    style={{ backgroundColor: isFull ? 'var(--sf-141414)' : isSel ? 'rgba(249,115,22,0.10)' : 'rgba(249,115,22,0.04)' }}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">{c.symbol ? `${c.symbol} ` : ''}{c.label}</span>
                          <span className="text-[10px] font-bold uppercase tracking-wide text-orange-400 bg-orange-500/10 px-2 py-0.5 rounded-sm">{t('guestList.free')}</span>
                          {!isFull && c.badge && (
                            <span className="text-[9px] font-semibold text-red-400 bg-red-400/10 px-1.5 py-0.5 rounded-sm animate-pulse">
                              {scarcityBadgeText(c.badge, t)}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-white/60 flex items-center gap-1.5">
                          <Clock className="h-3 w-3" />
                          {t('guestList.freeBeforeTime')} {guestList.freeBeforeTime}
                        </p>
                        {guestList.includesDrink && (
                          <p className="text-[11px] text-orange-400/80 flex items-center gap-1.5">
                            <Wine className="h-3 w-3" />
                            {t('guestList.drinkIncluded')}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                        {isFull ? (
                          <span className="text-[10px] font-semibold text-white/55 border border-white/10 px-2 py-0.5 rounded-sm">{t('tables.soldOut')}</span>
                        ) : isSel ? (
                          <span className="h-7 w-7 rounded-full bg-orange-500 flex items-center justify-center">
                            <Check className="h-4 w-4 text-black" strokeWidth={3} />
                          </span>
                        ) : (
                          <p className="text-2xl font-bold text-orange-400">0 €</p>
                        )}
                        {!isFull && c.counter !== null && (
                          <span className="inline-flex items-center rounded-full border border-amber-400/35 bg-amber-400/[0.12] px-2.5 py-1 text-[11.5px] font-semibold tabular-nums text-amber-300">
                            {c.counter} {t('guestList.spotsLeft')}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </>
          );
        })()}

        {/* DJ GUEST LIST — only rendered when ?dj=<token> resolved a DJ's personal
            list. Routes straight to the standalone signup (resolves by token). */}
        {salesIsOpen && !saleLocked && djGuestList && !soldOutFlagsEv.guestListSoldOut && (
          <>
            <SectionDivider icon={<Music className="h-2.5 w-2.5" />} label={t('guestList.dj.guestOf').replace('{name}', djGuestList.djName)} />
            <button
              onClick={() => navigate(`${basePath}/guestlist?token=${djGuestList.shareToken}`, { state: { eventId } })}
              className="relative w-full rounded border p-4 text-left transition-all active:scale-[0.99] border-orange-500/20 hover:border-orange-500/35"
              style={{ backgroundColor: 'rgba(249,115,22,0.04)' }}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm">{t('guestList.title')}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-orange-400 bg-orange-500/10 px-2 py-0.5 rounded-sm">{t('guestList.free')}</span>
                  </div>
                  <p className="text-[11px] text-white/60 flex items-center gap-1.5">
                    <Music className="h-3 w-3" />
                    {t('guestList.dj.guestOf').replace('{name}', djGuestList.djName)}
                  </p>
                  <p className="text-[11px] text-white/60 flex items-center gap-1.5">
                    <Clock className="h-3 w-3" />
                    {t('guestList.freeBeforeTime')} {djGuestList.freeBeforeTime}
                  </p>
                  {djGuestList.includesDrink && (
                    <p className="text-[11px] text-orange-400/80 flex items-center gap-1.5">
                      <Wine className="h-3 w-3" />
                      {t('guestList.drinkIncluded')}
                    </p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <p className="text-2xl font-bold text-orange-400">0 €</p>
                </div>
              </div>
            </button>
          </>
        )}

        {/* TABLES */}
        {salesIsOpen && !saleLocked && !tablesBlocked && zones.length > 0 && (vip3dSection.active && vip3d ? (
          <div ref={tablesRef} className="space-y-2.5">
            <SectionDivider icon={<Users className="h-2.5 w-2.5" />} label={t('tables.vipTables')} />
            <Vip3dTables {...vip3dSection.props(vip3d)} neutral={!!selection} navigate={navigate} />
          </div>
        ) : (
          <div ref={tablesRef} className="space-y-2.5">
            <SectionDivider icon={<Users className="h-2.5 w-2.5" />} label={t('tables.vipTables')} />
            <div className="space-y-2.5">
              {/* Zone selector */}
              {zones.length > 1 && (
                <div className="-mx-4 overflow-x-auto scrollbar-hide">
                  <div className="flex gap-1.5 px-4 pb-0.5">
                    {sortedZones.map(zone => {
                      // Même règle que le paiement et la 3D (src/lib/tableZoneCapacity.ts) ; sans nombre de tables annoncé, « Complet » comme avant.
                      const remaining = zoneTablesLeft(zone.tablesCount, reservationsByZone[zone.id]) ?? 0;
                      // Zone complète : plus de table libre, OU toutes ses formules
                      // sont marquées complètes à la main pour cette soirée.
                      const zonePackIds = sellablePacks.filter(p => p.zoneId === zone.id).map(p => p.id);
                      const isSoldOut = remaining <= 0
                        || (zonePackIds.length > 0 && zonePackIds.every(id => isPackSoldOut(soldOutFlagsEv, id)));
                      const isActive = selectedZoneId === zone.id;
                      return (
                        <button
                          key={zone.id}
                          onClick={() => !isSoldOut && setSelectedZoneId(zone.id)}
                          className={cn(
                            'shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-[11px] font-bold border transition-all duration-150',
                            isSoldOut && 'opacity-35 cursor-default',
                            !isActive && !isSoldOut && 'bg-white/[0.04] border-white/[0.07] text-white/55 hover:text-white/60',
                          )}
                          style={isActive && !isSoldOut ? {
                            backgroundColor: `${tint(zone.color, '18')}`,
                            borderColor: `${tint(zone.color, '55')}`,
                            color: zone.color,
                          } : undefined}
                        >
                          <div className="w-1.5 h-1.5 rounded-sm shrink-0" style={{ backgroundColor: zone.color }} />
                          {zone.name}
                          {isSoldOut && <span className="ml-0.5 opacity-60">· {t('tables.soldOut')}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Pack cards */}
              {selectedZoneId && (() => {
                const zone = zones.find(z => z.id === selectedZoneId);
                const zonePacks = sellablePacks
                  .filter(p => p.zoneId === selectedZoneId)
                  .sort((a, b) => a.basePrice - b.basePrice);
                const remaining = zoneTablesLeft(zone?.tablesCount, reservationsByZone[selectedZoneId]) ?? 0;
                const isSoldOut = remaining <= 0;
                return zonePacks.map(pack => {
                  // Formule plafonnée : son propre reste, en plus de celui de la zone.
                  const packUsed = reservationsByPack[pack.id] || 0;
                  const packRemaining = pack.limitTables && pack.tablesCount > 0 ? pack.tablesCount - packUsed : remaining;
                  const packSoldOut = isSoldOut || packRemaining <= 0 || isPackSoldOut(soldOutFlagsEv, pack.id);
                  return (
                  <PackCard
                    key={pack.id}
                    pack={pack}
                    zone={zone!}
                    isSoldOut={packSoldOut}
                    remaining={Math.min(remaining, packRemaining)}
                    isSelected={selection?.id === pack.id}
                    quantity={selection?.id === pack.id ? selection.quantity : 1}
                    onSelectPack={() => !packSoldOut && selectItem('table', pack.id, pack.basePrice, pack.name, selectedZoneId, pack.deposit, pack.depositType, pack.paymentMode === 'on_site')}
                    onDeselectPack={() => setSelection(null)}
                    onQuantityChange={updateQuantity}
                    t={t}
                    scarcity={scarcitySettings}
                  />
                  );
                });
              })()}

              {/* Floor plan (read-only) — les tables vendues / en cours d'achat
                  apparaissent indisponibles, comme au checkout. */}
              {floorPlan && (
                <div className="rounded border border-white/[0.07] bg-[var(--sf-141414)] overflow-hidden p-2 mt-1">
                  <ClientFloorPlanPicker
                    floorPlan={floorPlan}
                    unavailableTableIds={unavailableTableIds}
                    selectedTableId={null}
                    onSelectTable={() => {}}
                    onSkip={() => {}}
                    readOnly
                  />
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Démo provisoire : jamais en même temps que la vraie 3D (retirée avec le lot E2). */}
        {demo3dFor(eventId) && !(vip3dSection.active && vip3d) && (
          <div className="space-y-2.5">
            <SectionDivider icon={<Users className="h-2.5 w-2.5" />} label={t('tables.vipTables')} />
            <Demo3dCard lang={language} onOpen={() => setDemo3dOpen(true)} />
          </div>
        )}
      </div>
      </PublicPage>
      {demo3dOpen && <Demo3dOverlay lang={language} onClose={() => setDemo3dOpen(false)} />}

      {/* Sticky footer */}
      <AnimatePresence>
        {selection && (totalWithFees > 0 || selection.type === 'guestlist') && !saleLocked && (
          <CheckoutSummaryBar
            total={selection.type === 'guestlist' ? 0 : totalWithFees}
            fee={selection.type === 'guestlist' ? 0 : Math.max(0, totalWithFees - total)}
            buttonText={t('ticketSel.continue')}
            onClick={handleContinue}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function SectionDivider({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-3 pt-2 pb-0.5">
      <div className="h-px flex-1 bg-white/[0.07]" />
      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white/55">
        {icon}
        {label}
      </span>
      <div className="h-px flex-1 bg-white/[0.07]" />
    </div>
  );
}

type CommunityCardProps = {
  audience: TicketAudience;
  status: CommunityStatus;
  access: CommunityAccess | null;
  eventId: string;
  refresh: () => Promise<void>;
};

function TicketCard({
  round, isSelected, quantity, onSelect, onQuantityChange, t, isVip, scarcity, isSimple, globalMaxTickets, totalSold, previewOnly, previewLabel, ended, maxQuantity = 10, community, variant = 'card',
}: {
  round: TicketRound; isSelected: boolean; quantity: number;
  /** `row` = ligne d'un pack (TicketPackSection). */
  variant?: 'card' | 'row';
  onSelect: () => void; onQuantityChange: (delta: number) => void;
  t: (key: string) => string; isVip?: boolean; scarcity?: ScarcitySettings | null;
  isSimple?: boolean; globalMaxTickets?: number | null; totalSold?: number; previewOnly?: boolean; maxQuantity?: number;
  /** Billetterie libre : « En vente le 12 oct. 20:00 » à la place de « Bientôt ». */
  previewLabel?: string;
  /** Billetterie libre : fin de vente passée, le billet reste affiché. */
  ended?: boolean;
  community?: CommunityCardProps;
}) {
  const isSoldOut = round.manuallySoldOut || round.ticketsSold >= round.maxTickets;
  // Tarif communauté verrouillé : pas sélectionnable, mais PAS grisé — l'action
  // qui débloque s'affiche dessous, c'est elle qu'on veut voir.
  const communityLocked = community?.status === 'locked' && !previewOnly && !isSoldOut;
  const communityGuest = community?.status === 'guest_email' && !previewOnly && !isSoldOut;

  const effectiveMax = isSimple && round.maxTickets >= 999999 && globalMaxTickets ? globalMaxTickets : round.maxTickets;
  const effectiveSold = isSimple && round.maxTickets >= 999999 && globalMaxTickets ? (totalSold ?? round.ticketsSold) : round.ticketsSold;
  const remaining = effectiveMax - effectiveSold;
  const percentSold = effectiveMax > 0 ? (effectiveSold / effectiveMax) * 100 : 0;
  const showUrgencyBadge = scarcity?.low_stock_enabled && !scarcity?.show_remaining_count && !isSoldOut && percentSold >= (scarcity?.low_stock_percent ?? 80);
  // Compteur (mode Rareté & FOMO) : règle unique, plafond saisi compris. Jamais
  // de nombre sur un billet épuisé, « Bientôt » ou dont la vente est terminée.
  const displayRemaining = ticketRemainingCounter(scarcity, {
    id: round.id, remaining, maxTickets: effectiveMax, soldOut: isSoldOut, previewOnly, ended,
  });
  const showRemainingCount = displayRemaining !== null;
  const hasRealLimit = effectiveMax < 999999;
  const emojiEnabled = scarcity?.emoji_enabled ?? true;

  const getScarcityLabel = () => {
    const label = scarcity?.low_stock_label || 'few_left';
    const map: Record<string, { text: string; emoji: string }> = {
      few_left: { text: t('scarcity.labelFewLeft'), emoji: '🔥' },
      almost_sold_out: { text: t('scarcity.labelAlmostSoldOut'), emoji: '⚡' },
      last_tickets: { text: t('scarcity.labelLastTickets'), emoji: '🎟️' },
    };
    const entry = map[label] || { text: label, emoji: '' };
    return emojiEnabled ? `${entry.emoji} ${entry.text}` : entry.text;
  };

  const isDisabled = previewOnly || isSoldOut || communityLocked || !!ended;
  const descId = round.description ? `ticket-desc-${round.id}` : undefined;
  // La description est écrite par le pro et dit ce que le billet donne ; sans
  // elle, la boisson offerte et l'heure limite d'entrée se lisent en mentions.
  const showFacts = !round.description && (round.includesDrink || !!round.entryDeadline);

  return (
    <OfferCard
      title={round.name}
      variant={variant}
      ariaLabel={`${ticketDisplayName(round.name, round.groupLabel)} ${round.price.toFixed(2)} €`}
      describedBy={descId}
      selected={isSelected}
      tone={isSoldOut ? 'soldOut' : isDisabled ? 'disabled' : 'default'}
      onSelect={communityLocked ? undefined : onSelect}
      badges={(
        <>
          {isSoldOut && !previewOnly && (
            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-primary bg-primary/[0.12] border border-primary/30 px-1.5 py-0.5 rounded-sm">
              {t('tickets.soldOut') || 'Épuisé'}
            </span>
          )}
          {isVip && !previewOnly && !isSoldOut && (
            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded-sm">VIP</span>
          )}
          {community && !previewOnly && (
            <span className="shrink-0 inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded-sm">
              <Users className="h-2.5 w-2.5" />{t('community.badge')}
              {community.status === 'open' && <Check className="h-2.5 w-2.5" />}
            </span>
          )}
          {/* « Bientôt » se lit déjà à droite : la pastille ne sert qu'à dire QUAND. */}
          {previewOnly && previewLabel && (
            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-primary/70 bg-primary/10 px-1.5 py-0.5 rounded-sm">
              {previewLabel}
            </span>
          )}
          {!previewOnly && showUrgencyBadge && hasRealLimit && (
            <span className="shrink-0 text-[9px] font-semibold text-red-400 bg-red-400/10 px-1.5 py-0.5 rounded-sm animate-pulse">
              {getScarcityLabel()}
            </span>
          )}
        </>
      )}
      price={<OfferPrice muted={isSoldOut}>{round.price.toFixed(2)} €</OfferPrice>}
      action={
        previewOnly ? (
          <OfferStatus>{t('tickets.comingSoon') || 'Bientôt'}</OfferStatus>
        ) : ended ? (
          <OfferStatus>{t('tickets.free.phase.ended')}</OfferStatus>
        ) : isSoldOut ? (
          <OfferStatus tone="red">{t('tickets.soldOut') || 'Épuisé'}</OfferStatus>
        ) : communityLocked ? (
          <OfferStatus tone="red"><Lock className="h-2.5 w-2.5" />{t('community.reserved')}</OfferStatus>
        ) : (
          <QuantitySelector
            quantity={quantity}
            max={Math.max(1, Math.min(maxQuantity, remaining > 0 ? remaining : maxQuantity))}
            onQuantityChange={(delta) => {
              if (delta > 0 && !isSelected) { onSelect(); }
              else { onQuantityChange(delta); }
            }}
          />
        )
      }
      footer={communityLocked && community ? (
        // Billet communauté verrouillé : l'action qui débloque, sous le tarif.
        <div className="px-3 pb-3 -mt-1">
          <CommunityCta
            compact
            audience={community.audience}
            access={community.access}
            eventId={community.eventId}
            onChanged={community.refresh}
          />
        </div>
      ) : undefined}
    >
      {(round.description || showFacts || (community?.status === 'open' && !previewOnly && !isSoldOut) || communityGuest || (!previewOnly && showRemainingCount && hasRealLimit)) && (
        <>
          {/* Description du billet (200 caractères au plus) : lue avant de
              choisir, jamais cachée derrière un « Détails ». */}
          {round.description && <OfferText id={descId} muted={isSoldOut}>{round.description}</OfferText>}
          {showFacts && (
            <div className="flex items-center gap-3 flex-wrap">
              {round.includesDrink && (
                <span className={cn('text-[11.5px] flex items-center gap-1 font-medium', isSoldOut ? 'text-white/40' : 'text-primary')}>
                  <Wine className="h-3 w-3" />{t('ticketSel.drink')}
                </span>
              )}
              {round.entryDeadline && (
                <span className="text-[11.5px] text-white/55 flex items-center gap-1">
                  <Clock className="h-3 w-3" />{t('ticketSel.before')} {round.entryDeadline}
                </span>
              )}
            </div>
          )}
          {community?.status === 'open' && !previewOnly && !isSoldOut && (
            <p className="text-[11px] text-primary font-medium">{t('community.yourRate')}</p>
          )}
          {communityGuest && (
            <p className="text-[11px] text-white/55 leading-snug">
              {(community.audience === 'newsletter' ? t('community.lockedNewsletter') : t('community.lockedCommunity')).replace('{name}', community.access?.hostName ?? '')}
              {' '}{t('community.guestEmailHint')}
            </p>
          )}
          {!previewOnly && showRemainingCount && hasRealLimit && (
            <span className="inline-flex items-center rounded-full border border-amber-400/35 bg-amber-400/[0.12] px-2.5 py-1 text-[11.5px] font-semibold tabular-nums text-amber-300">
              {emojiEnabled ? '🎟️ ' : ''}{displayRemaining} {t('scarcity.ticketsLeft')}
            </span>
          )}
        </>
      )}
    </OfferCard>
  );
}

function PackCard({
  pack, zone, isSoldOut, remaining, isSelected, quantity, onSelectPack, onDeselectPack, onQuantityChange, t, scarcity,
}: {
  pack: TablePack; zone: TableZone; isSoldOut: boolean; remaining: number;
  isSelected: boolean; quantity: number;
  onSelectPack: () => void; onDeselectPack: () => void; onQuantityChange: (delta: number) => void;
  t: (key: string) => string; scarcity?: ScarcitySettings | null;
}) {
  const emojiEnabled = scarcity?.emoji_enabled ?? true;
  // Une formule plafonnée s'épuise sur SON stock, pas sur celui de la zone.
  const capTotal = pack.limitTables && pack.tablesCount > 0 ? pack.tablesCount : zone.tablesCount;
  const percentUsed = capTotal > 0 ? ((capTotal - remaining) / capTotal) * 100 : 0;
  const showUrgency = scarcity?.low_stock_enabled && !isSoldOut && percentUsed >= (scarcity?.low_stock_percent ?? 80);

  // Deposit-now vs balance-at-venue, surfaced up front so the split payment is no
  // surprise at checkout. Mirrors the deposit math in TableCheckout.
  const depositAmount = (pack.deposit ?? 0) > 0
    ? (pack.depositType === 'percentage'
        ? Math.round((pack.basePrice * (pack.deposit as number)) / 100)
        : (pack.deposit as number))
    : 0;
  const remainingAtVenue = depositAmount > 0 ? Math.max(0, pack.basePrice - depositAmount) : 0;
  const onSite = pack.paymentMode === 'on_site';
  const descId = pack.description ? `pack-desc-${pack.id}` : undefined;

  return (
    <OfferCard
      title={pack.name}
      ariaLabel={`${pack.name} ${pack.basePrice} €`}
      describedBy={descId}
      selected={isSelected}
      tone={isSoldOut ? 'soldOut' : 'default'}
      onSelect={onSelectPack}
      badges={showUrgency ? (
        <span className="shrink-0 text-[9px] font-semibold text-red-400 bg-red-400/10 px-1.5 py-0.5 rounded-sm animate-pulse">
          {emojiEnabled ? '🔥 ' : ''}{t('scarcity.labelFewLeft')}
        </span>
      ) : undefined}
      price={<OfferPrice muted={isSoldOut}>{pack.basePrice} €</OfferPrice>}
      action={
        isSoldOut ? (
          <OfferStatus>{t('tables.soldOut') || 'Complet'}</OfferStatus>
        ) : isSelected ? (
          <>
            <button
              type="button"
              onClick={onDeselectPack}
              className="text-[10px] text-white/55 hover:text-white/75 transition-colors font-semibold uppercase tracking-wide"
            >
              {t('common.cancel')}
            </button>
            <QuantitySelector quantity={quantity} onQuantityChange={onQuantityChange} min={1} max={Math.min(10, remaining > 0 ? remaining : 10)} />
          </>
        ) : (
          <Button size="sm" onClick={onSelectPack} className="h-8 px-4 rounded-sm text-xs font-bold">
            {t('ticketSel.reserve') || 'Réserver'}
          </Button>
        )
      }
    >
      {pack.description && <OfferText id={descId} muted={isSoldOut}>{pack.description}</OfferText>}
      <div className="space-y-1">
        {/* La capacité d'une formule est un PLAFOND, jamais un minimum : le
            compteur du checkout descend jusqu'à 1 personne. Écrire
            « 8 pers. min » faisait croire qu'il fallait être huit pour
            réserver, et renvoyait un groupe de quatre vers la billetterie. */}
        <p className="text-[12px] text-white/60">
          {tableCapacityLabel(pack, t)}
        </p>
        {pack.description && <p className="text-[12px] text-white/50">{pack.description}</p>}
        {pack.minimumSpend > 0 && (
          <p className="text-[12px] text-amber-400/70 font-medium">{t('ticketSel.minSpend')} {pack.minimumSpend} €</p>
        )}
        {pack.arrivalDeadline && (
          <p className="text-[12px] text-amber-400 font-semibold">{t('ticketSel.arrivalBefore')} {pack.arrivalDeadline}</p>
        )}
        {onSite ? (
          <p className="text-[12px] text-emerald-400 font-semibold">{t('ticketSel.onSitePayment')}</p>
        ) : depositAmount > 0 && remainingAtVenue > 0 && (
          <p className="text-[12px] text-white/60">
            <span className="text-white/75 font-medium">{t('ticketSel.depositNow')} {depositAmount} €</span>
            {' · '}{remainingAtVenue} € {t('ticketSel.atVenue')}
          </p>
        )}
      </div>
      {pack.limitTables && !isSoldOut && remaining > 0 && remaining <= 3 && (
        <span className="inline-flex items-center rounded-full border border-amber-400/35 bg-amber-400/[0.12] px-2.5 py-1 text-[11.5px] font-semibold tabular-nums text-amber-300">
          {remaining} {t(remaining === 1 ? 'ticketSel.tableLeft' : 'ticketSel.tablesLeft')}
        </span>
      )}
    </OfferCard>
  );
}
