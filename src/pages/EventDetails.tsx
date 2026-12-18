import { dismissSsrHero } from '@/lib/ssrHero';
import { useState, useEffect, useCallback, useRef } from 'react';
import { usePosthogEvent } from '@/hooks/usePosthogEvent';
import { getEventPresenters, followEventHosts, followsAllEventHosts, orgEventsOr, venueEventsOr, type EventPresenter } from '@/lib/coorg';
import { capturePosthog } from '@/lib/posthog';
import { marketProps } from '@/lib/geo';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams, useLocation } from 'react-router-dom';
import { usePreviewNavigate, useOwnerPreview } from '@/contexts/OwnerPreviewContext';
import { ArrowLeft, AlertCircle, MapPin, ChevronDown, ChevronUp, ChevronRight, Music, Ticket, UserCheck, Share2, Bell, Armchair, ArrowUpRight, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useEventScarcity } from '@/hooks/useScarcitySettings';
import { guestListScarcity, scarcityBadgeText, ticketScarcityBadge } from '@/lib/guestListScarcity';
import { areAllPacksSoldOut, isPackSoldOut, isGuestListSoldOut, type SoldOutFlags } from '@/lib/soldOut';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatInTimeZone } from 'date-fns-tz';
import { enUS, es, fr } from 'date-fns/locale';
import { PARIS_TIMEZONE, getEventTimezone } from '@/lib/timezone';
import { TicketRound, TableZone, TablePack, EventWithTicketing, TicketSellingMode, getEventSalesStatus, isCommunityAudience, normalizeTicketAudience } from '@/types/ticketing';
import { normalizeChainVisibility, publicFreeTickets } from '@/lib/freeTicketing';
import { EventSalesStatus } from '@/components/ticketing/EventSalesStatus';
import { useQueryClient } from '@tanstack/react-query';
import { useEventVip3d } from '@/vip/plan3d/api';
import { preloadVip3dPreview } from '@/vip/plan3d/assets';
import { WaitlistSheet } from '@/components/ticketing/WaitlistSheet';
// EventWaitlistForm moved to dedicated page
import { getOptimizedImageUrl } from '@/lib/imageOptimization';
import { shareContent } from '@/lib/share';
import { publicUrl } from '@/lib/native';
import { toast } from 'sonner';
import { useSuppressBottomNav } from '@/components/PersistentBottomNav';
import { FavoriteButton } from '@/components/FavoriteButton';
import { StickyCheckoutFooter } from '@/components/StickyCheckoutFooter';
import { BookNowBar } from '@/components/BookNowBar';
import { SoldOutBar } from '@/components/SoldOutBar';
import { useFavorites } from '@/hooks/useFavorites';
import { EventCountdown } from '@/components/EventCountdown';
import { FadeInView } from '@/components/motion';
import { formatCompactCount } from '@/components/formater';
import { PublicPage } from '@/components/PublicPage';
import { EventHeroStage } from '@/components/event/EventHeroStage';
import { shouldAutoplayHeroVideo } from '@/lib/eventVideo';
import { EventDetailsSkeleton } from '@/components/skeletons/EventDetailsSkeleton';
import { EventDrinksTeaser } from '@/components/upsell/EventDrinksTeaser';
import { usePromoterTracking } from '@/hooks/usePromoterTracking';
import { useResolvePurchaseSource, useResolveTrackedLink } from '@/hooks/usePurchaseSourceTracking';
import { useStore } from '@/store/useStore';
import { useVisitorTracking } from '@/hooks/useVisitorTracking';
import { useEventPillarPaymentsReady } from '@/lib/paymentsReady';
import { demo3dFor } from '@/lib/demo3d';
import { useMetaPixel } from '@/hooks/useMetaPixel';
import { rememberPromoForEvent } from '@/lib/promoCode';
import { trackGuestArtistClick, type GuestArtist } from '@/lib/guestArtists';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { shortAddress } from '@/lib/addressDisplay';
import { useAccountSheet } from '@/contexts/AccountSheetContext';
import { onIntentDone } from '@/lib/accountIntent';

// Trait gris plein qui sépare les offres du bloc billets.
const OFFER_RULE = '1px solid rgb(var(--ink)/0.14)';

type EventDJ = {
  id: string;
  stage_name: string | null;
  first_name: string;
  last_name: string;
  slug: string | null;
  handle: string | null;
  profile_image_url: string | null;
  music_genres: string[] | null;
};

export default function EventDetails() {
  const params = useParams();
  const eventIdParam = params.eventId;   // ancienne route /event/:eventId ou /club/:slug/event/:eventId
  const slug = params.slug;              // venue slug (ancienne route club)
  const host = params.host;              // URL propre /events/:host/:eventSlug
  const eventSlug = params.eventSlug;
  const { isPreview } = useOwnerPreview();
  const navigate = usePreviewNavigate();
  // eventId effectif : issu du param UUID, ou résolu depuis le slug propre (voir effet ci-dessous).
  const [eventId, setEventId] = useState<string | undefined>(eventIdParam);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  // Aperçu du pro (bouton « Aperçu » de la carte soirée de la Console) :
  // `?preview=1` garde l'adresse par id (un brouillon n'a pas d'adresse propre,
  // `resolve_event_path` ne connaît que les soirées en ligne) et ne compte pas
  // la visite du pro comme celle d'un client (mesure, pixel Meta, PostHog).
  // Ce drapeau n'ouvre RIEN : la lecture d'un brouillon reste décidée par la
  // RLS d'`events` (organisateur, son équipe, owner du club).
  const proPreview = isPreview || searchParams.get('preview') === '1';
  const { t, language, ensureSection: ensureLocaleSection } = useLanguage();
  const { isFavorite, toggleFavorite, refetch: refetchFavorites } = useFavorites();
  usePromoterTracking(undefined, eventId); // Capture promoter ref + bind tracking to this event
  useResolvePurchaseSource(eventId); // Capture purchase source for collab analytics
  useResolveTrackedLink(eventId); // Capture ?tl= tracked-link attribution (backup after redirect)

  const [event, setEvent] = useState<(EventWithTicketing & { eventType?: string; musicGenres?: string[]; locationIsSecret?: boolean; locationName?: string; visibility?: string; hideYunoNavigation?: boolean }) | null>(null);
  const [showLeavePrivate, setShowLeavePrivate] = useState(false);
  const [venue, setVenue] = useState<{ id: string; name: string; city: string; address?: string; floorPlanUrl?: string; latitude?: number; longitude?: number; logoUrl?: string } | null>(null);
  // Primary entity: 'organizer' for organizer-led events, 'venue' otherwise
  const [primaryEntity, setPrimaryEntity] = useState<'organizer' | 'venue'>('venue');

  // Base propre du tunnel de réservation (billets / table / waitlist / guest list).
  // URL propre /events/:host/:slug quand on y est, sinon l'ancienne forme /club/:slug/event/:id
  // (préservée pour la preview owner, réécrite en /owner/preview/... par usePreviewNavigate).
  const checkoutBase = host && eventSlug
    ? `/events/${host}/${eventSlug}`
    : `/club/${slug || venue?.id}/event/${eventId}`;
  const [primaryOrganizer, setPrimaryOrganizer] = useState<{ user_id: string; display_name: string; slug: string | null; avatar_url: string | null } | null>(null);
  const [ticketRounds, setTicketRounds] = useState<TicketRound[]>([]);
  const [zones, setZones] = useState<TableZone[]>([]);
  const [packs, setPacks] = useState<TablePack[]>([]);
  const [loading, setLoading] = useState(true);
  // Hero server-rendered (SERP → fiche) : congédier l'overlay du Worker dès
  // que la page est prête à être vue (données chargées OU erreur/introuvable).
  useEffect(() => {
    if (!loading) dismissSsrHero();
  }, [loading]);

  const [hasPresaleAccess, setHasPresaleAccess] = useState(false);
  // Déjà inscrit à la liste d'attente de CETTE soirée. À distinguer de
  // `hasPresaleAccess`, qu'un simple `?ref=` promoteur suffit à ouvrir : sans
  // cette distinction, un lien promoteur annonçait « tu es sur la liste » à
  // quelqu'un qui n'y est pas, et une inscription réelle restait invisible.
  const [isOnWaitlist, setIsOnWaitlist] = useState(false);
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const queryClient = useQueryClient();
  // Soirée à la salle en 3D : le paquet et l'aperçu (~113 Ko) se préchargent ici, la page Billets les trouve en mémoire
  // (même clé de requête, mêmes images). Rien sans paquet, rien en « économie de données ».
  const { vip3d: vip3dPreload } = useEventVip3d(event?.id, { enabled: !!event?.tablesEnabled });
  useEffect(() => {
    if (!vip3dPreload) return;
    preloadVip3dPreview(vip3dPreload);
    void ensureLocaleSection('vip').catch(() => undefined);
  }, [vip3dPreload, ensureLocaleSection]);
  // Anciens liens (e-mails, partages) /…/waitlist : redirigés ici avec ?waitlist=1.
  useEffect(() => {
    if (searchParams.get('waitlist') === '1') setWaitlistOpen(true);
  }, [searchParams]);
  // Lien d'une table (`?table=`, partage de la réservation en 3D) : la page Billets l'ouvre assise à cette table
  // (sans 3D : la section Tables VIP d'aujourd'hui). La page de la soirée reste dessous dans l'historique.
  const sharedTableHandled = useRef(false);
  useEffect(() => {
    const table = searchParams.get('table');
    if (!table || sharedTableHandled.current || !((host && eventSlug) || venue?.id)) return;
    sharedTableHandled.current = true;
    navigate(`${checkoutBase}/billets?table=${encodeURIComponent(table)}`, { state: { eventId } });
  }, [searchParams, host, eventSlug, venue?.id, checkoutBase, eventId, navigate]);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [djs, setDjs] = useState<EventDJ[]>([]);
  const [djFollowers, setDjFollowers] = useState<Record<string, number>>({});
  // Line-up invité : artistes sans compte Yuno, affichés à la suite des DJ.
  const [guestArtists, setGuestArtists] = useState<GuestArtist[]>([]);
  const [eventOrganizers, setEventOrganizers] = useState<{ id: string; name: string; slug: string | null; logo_url: string | null }[]>([]);
  const [mapboxToken, setMapboxToken] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [translatedDescription, setTranslatedDescription] = useState<string | null>(null);
  const [translatingDesc, setTranslatingDesc] = useState(false);

  // Stats for organizer/venue
  const [venueFollowers, setVenueFollowers] = useState(0);
  const [venueEventsCount, setVenueEventsCount] = useState(0);
  const [orgFollowers, setOrgFollowers] = useState<Record<string, number>>({});
  const [orgEventsCount, setOrgEventsCount] = useState<Record<string, number>>({});
  const [orgFollowing, setOrgFollowing] = useState<Record<string, boolean>>({});
  // Co-organisation : clubs co-hôtes et nombre total d'hôtes (« tout suivre »).
  const [cohostVenues, setCohostVenues] = useState<{ id: string; name: string; logo_url: string | null; slug: string | null }[]>([]);
  const [hostCount, setHostCount] = useState(0);
  const [followingAllHosts, setFollowingAllHosts] = useState(false);
  const { requireAccount } = useAccountSheet();
  // Un invité a suivi depuis la fenêtre de compte : la page le montre aussitôt.
  useEffect(() => onIntentDone((it) => {
    if (it.kind === 'follow_organizer') {
      setOrgFollowing((prev) => (prev[it.organizerUserId] ? prev : { ...prev, [it.organizerUserId]: true }));
    }
    if (it.kind === 'follow_event_hosts' && it.eventId === event?.id) setFollowingAllHosts(true);
  }), [event?.id]);
  // Le bouton « Suivre tous les hôtes » dit la vérité dès l'ouverture.
  useEffect(() => {
    if (hostCount < 2 || !eventId) return;
    let cancelled = false;
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user || cancelled) return;
      followsAllEventHosts(eventId as string)
        .then((v) => { if (!cancelled) setFollowingAllHosts(!!v); })
        .catch(() => {});
    });
    return () => { cancelled = true; };
  }, [hostCount, eventId]);
  const [interestedCount, setInterestedCount] = useState(0);

  // Pas de carte « RP » sur une soirée Yuno : l'événement est géré en direct par
  // le club ou l'organisateur, pas par l'agence RP. Un RP peut toujours la
  // promouvoir (liens trackés dans l'app) mais n'a aucune présence affichée ici.
  // La carte « RP » ne vit que sur AffiliateEventPage (soirées externes des agences).

  // (Partner venue drinks intentionally not loaded on event page — surfaced only on venue + organizer pages)
  const addToCart = useStore((state) => state.addToCart);
  // Live visitor tracking — scope to venue (drinks bar), event, and organizer when present
  // Champs snake_case éventuels (jamais posés par setEvent) lus par le tracking : typés en option.
  const trackingEvent = event as (typeof event & { partner_venue_id?: string | null; organizer_user_id?: string | null; partner_organizer_id?: string | null }) | null;
  const venueIdForTracking = trackingEvent?.venueId || trackingEvent?.partner_venue_id || null;
  const organizerIdForTracking = trackingEvent?.organizer_user_id || trackingEvent?.partner_organizer_id || null;
  const { trackAddToCart } = useVisitorTracking(
    proPreview ? undefined : venueIdForTracking || undefined,
    proPreview ? undefined : eventId || undefined,
    proPreview ? undefined : organizerIdForTracking || undefined,
  );
  // Pixel Meta du club / de l'organisateur / de Yuno (après consentement
  // publicité seulement) : ViewContent sur la soirée, une fois par chargement.
  const metaPixel = useMetaPixel({ eventId: eventId || null, enabled: !!eventId && !proPreview });
  // Marché de la soirée (analytics) : fuseau + ville du lieu, et les ids.
  const eventMarket = marketProps({
    timezone: event?.timezone,
    city: venue?.city,
    eventId,
    venueId: venueIdForTracking,
    organizerUserId: organizerIdForTracking,
  });
  usePosthogEvent('event_viewed', event && !proPreview ? eventId : null, eventMarket);
  // Lien « …?promo=CODE » (lot F) : le code suit l'acheteur jusqu'au paiement
  // (sessionStorage par soirée), où il est revérifié puis appliqué.
  const promoParam = searchParams.get('promo');
  useEffect(() => {
    if (promoParam && event?.id) rememberPromoForEvent(event.id, promoParam);
  }, [promoParam, event?.id]);
  useEffect(() => {
    if (!eventId || !event || !metaPixel.active) return;
    metaPixel.track('ViewContent', {
      content_ids: [eventId],
      content_type: 'product',
      content_name: (event as { title?: string }).title ?? undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, event?.id, metaPixel.active]);

  const getLocale = () => {
    switch (language) {
      case 'es': return es;
      case 'fr': return fr;
      default: return enUS;
    }
  };

  // Résout l'URL propre /events/:host/:eventSlug -> id de l'event (via RPC anon-safe).
  // Un slug historique redirige vers le slug canonique courant.
  useEffect(() => {
    if (eventIdParam) { setEventId(eventIdParam); return; }
    if (!host || !eventSlug) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.rpc('resolve_event_path', { p_host: host, p_slug: eventSlug } as never);
      const row = Array.isArray(data) ? (data[0] as { event_id: string; host: string; slug: string } | undefined) : undefined;
      if (cancelled) return;
      if (row?.event_id) {
        setEventId(row.event_id);
        if (!isPreview && row.host && row.slug && (row.host !== host || row.slug !== eventSlug)) {
          // La query string SUIT la redirection : un lien d'email ou de
          // promoteur arrive sur un ancien slug avec ?ref= (code promo), ?tl=
          // (lien tracké) ou ?yc= (campagne). Les jeter ici, c'est perdre
          // l'attribution — donc la commission — sans que personne le voie.
          navigate(`/events/${row.host}/${row.slug}${location.search}${location.hash}`, { replace: true });
        }
      } else {
        setLoading(false); // slug introuvable -> rendu "event not found"
      }
    })();
    return () => { cancelled = true; };
  }, [host, eventSlug, eventIdParam, isPreview, navigate, location.search, location.hash]);

  useEffect(() => {
    if (eventId) {
      // Les données de l'event sont chargées par eventDetailsQuery (react-query) ;
      // ici on ne déclenche que le token Mapbox (hors chemin critique).
      fetchMapboxToken();
    } else if (!host || !eventSlug) {
      // No eventId in the URL (malformed link): fall through to the
      // "event not found" render instead of an infinite skeleton.
      setLoading(false);
    }
    // sinon : résolution du slug propre en cours -> on garde le skeleton.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const fetchMapboxToken = async () => {
    let token = import.meta.env.VITE_MAPBOX_TOKEN;
    if (!token) {
      try {
        const { data, error } = await supabase.functions.invoke('get-mapbox-token');
        if (error || !data?.token) {
          setMapError('Failed to load map');
          return;
        }
        token = data.token;
      } catch (e) {
        console.error('Failed to fetch mapbox token', e);
        setMapError('Failed to load map');
        return;
      }
    }
    setMapboxToken(token);
  };

  // Build static map URL
  const getStaticMapUrl = () => {
    if (!mapboxToken || !venue?.latitude || !venue?.longitude) return null;
    return `https://api.mapbox.com/styles/v1/mapbox/dark-v11/static/pin-s+ef4444(${venue.longitude},${venue.latitude})/${venue.longitude},${venue.latitude},16,0/600x300@2x?access_token=${mapboxToken}`;
  };

  // Compteurs de preuve sociale (abonnés du club, nb de soirées, « intéressés »,
  // abonnés par organisateur). Volontairement NON bloquants : appelés sans await
  // après le premier rendu, ils se posent sur la page déjà affichée. Un compteur
  // d'abonnés n'a jamais mérité de retarder l'affiche et le bouton d'achat.
  //
  // Tout part en une seule salve : avant, chaque `count` attendait le précédent
  // et la boucle par organisateur faisait 3 requêtes séquentielles CHACUN.
  const fetchStats = useCallback(async (venueId: string | null, organizerIds: string[], user: { id: string } | null) => {
    const headCount = (q: PromiseLike<{ count: number | null }>) => q.then((r) => r.count || 0);
    // Les compteurs d'abonnés sont PUBLICS mais la RLS de `favorites` est owner-only
    // (auth.uid() = user_id) : un `.count` client direct ne verrait que la ligne du
    // viewer et renverrait 0/1. On passe donc par le RPC DEFINER dédié.
    const rpcCount = (q: PromiseLike<{ data: number | null }>) => q.then((r) => r.data || 0);

    const [venueStats, orgStats] = await Promise.all([
      venueId
        ? Promise.all([
            rpcCount(supabase.rpc('get_public_favorite_count', { _favorite_type: 'club', _venue_id: venueId })),
            // « N soirées » = celles que la page publique du club liste : actives,
            // publiques, et jamais une soirée miroir de la billetterie externe
            // (Yuno CRM) — le CRM et la Billetterie ne se comptent pas entre eux.
            headCount(supabase.from('events').select('*', { count: 'exact', head: true }).or(venueEventsOr(venueId)).eq('is_active', true).eq('visibility', 'public')),
          ])
        : Promise.resolve([0, 0] as [number, number]),
      Promise.all(organizerIds.map(async (orgUserId) => {
        const [followers, events, following] = await Promise.all([
          // Count public via RPC DEFINER : la RLS d'organizer_profile_followers est
          // verrouillée à sa propre ligne (anti-fuite du graphe), un count direct
          // renverrait 0. RPC pas encore dans types.ts (regen en follow-up).
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          rpcCount((supabase.rpc as any)('get_organizer_follower_count', { p_organizer_user_id: orgUserId })),
          // Même liste que le profil public /o/… : soirées actives et publiques de
          // l'organisateur, soirées miroirs Shotgun du CRM exclues (Amoris en
          // portait 282 sur 285).
          headCount(supabase.from('events').select('*', { count: 'exact', head: true }).or(orgEventsOr(orgUserId)).eq('is_active', true).eq('visibility', 'public')),
          user
            ? supabase.from('organizer_profile_followers').select('id').eq('organizer_user_id', orgUserId).eq('user_id', user.id).maybeSingle().then(r => !!r.data)
            : Promise.resolve(false),
        ]);
        return { orgUserId, followers, events, following };
      })),
    ]);

    // Le compteur « intéressés » vaut pour toute soirée, avec club ou non.
    if (eventId) {
      const intCount = await rpcCount(
        supabase.rpc('get_public_favorite_count', { _favorite_type: 'event', _event_id: eventId }),
      );
      setInterestedCount(intCount);
    }

    if (venueId) {
      setVenueFollowers(venueStats[0]);
      setVenueEventsCount(venueStats[1]);
    }

    setOrgFollowers(Object.fromEntries(orgStats.map(o => [o.orgUserId, o.followers])));
    setOrgEventsCount(Object.fromEntries(orgStats.map(o => [o.orgUserId, o.events])));
    setOrgFollowing(Object.fromEntries(orgStats.map(o => [o.orgUserId, o.following])));
  }, [eventId]);

  // queryFn : ne fait QUE les deux salves de requêtes et renvoie le bundle brut.
  // Le traitement + les setState vivent dans l'effet `processEventData` plus bas
  // (mêmes noms de variables → logique inchangée). Migré sur react-query pour que
  // le retour de navigation serve le cache (staleTime 5 min) au lieu de tout
  // re-télécharger. Les erreurs remontent à react-query → toast via l'effet isError.
  async function fetchEventDetailsRaw() {
      /* ══ VAGUE 1 ══════════════════════════════════════════════════════════
         Tout ce qui ne dépend que de l'eventId part ensemble. Avant, cette page
         empilait ~12 allers-retours EN FILE INDIENNE (event → orga → salle → DJs
         → compteurs → rounds → zones → packs → réglages → preset), chacun
         attendant le précédent sans en avoir besoin. C'est ça qui la rendait
         lente : ~12 × la latence réseau avant le premier pixel utile.

         Les billets/tables sont chargés sans attendre de savoir s'ils sont
         activés : le rendu les filtre déjà (`hasTickets = event.ticketingEnabled
         && ...`), donc une liste inutile ne coûte rien à l'écran — alors qu'un
         aller-retour de plus dans le chemin critique, si. ══ */
      const [eventRes, eventDjsRes, guestArtistsRes, roundsRes, tableSettingsRes, userRes] = await Promise.all([
        supabase.from('events').select('*').eq('id', eventId).single(),
        supabase.from('event_djs').select('dj_id').eq('event_id', eventId!),
        // Line-up invité : une requête à plat dans la même salve. Elle ne
        // dépend que de l'eventId, elle n'a aucune raison d'attendre.
        supabase.from('event_guest_artists')
          .select('id, name, photo_url, instagram_url, instagram_handle')
          .eq('event_id', eventId!)
          .order('position', { ascending: true })
          .order('created_at', { ascending: true }),
        supabase.from('ticket_rounds').select('*').eq('event_id', eventId).order('position', { ascending: true }),
        supabase.from('event_table_settings').select('*').eq('event_id', eventId).maybeSingle(),
        supabase.auth.getUser(),
      ]);

      const { data: eventData, error: eventError } = eventRes;
      if (eventError) throw eventError;

      const user = userRes.data?.user ?? null;
      const eventSettingsData = tableSettingsRes.data;
      const djIds = (eventDjsRes.data ?? []).map((ed) => ed.dj_id).filter(Boolean);

      setGuestArtists((guestArtistsRes.data ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        photoUrl: g.photo_url,
        instagram: g.instagram_url,
        instagramUrl: g.instagram_url,
        instagramHandle: g.instagram_handle,
      })));

      const isOrganizerLed = !!eventData.organizer_user_id;
      // Host venue: main venue_id (club event) OR partner_venue_id (organizer-led co-event)
      const hostVenueId = eventData.venue_id || (isOrganizerLed ? eventData.partner_venue_id : null);
      const partnerOrgId = eventData.partner_organizer_id;

      // Tables : mode « basic » (soirée hébergée / tables à l'event) → périmètre
      // event_id. Mode club/Elite → périmètre venue_id.
      // Même règle que TableCheckout et create-table-checkout : le club EFFECTIF
      // (venue_id, sinon le club partenaire d'une soirée d'organisateur). Lire
      // `venue_id` seul cherchait par soirée les formules d'un club partenaire,
      // que le paiement, lui, lit chez le club : la page ne montrait aucune table.
      const tablesVenueId = eventData.venue_id ?? eventData.partner_venue_id ?? null;
      const isBasicTables = eventData.tables_mode === 'basic' || !tablesVenueId;
      const tableScope = isBasicTables
        ? { col: 'event_id' as const, val: eventId as string }
        : { col: 'venue_id' as const, val: tablesVenueId as string };

      /* ══ VAGUE 2 ══ Dépend de la ligne event (salle hôte, organisateurs,
         périmètre des tables) et des ids de DJs. Une seule salve. ══ */
      const [
        venueRes, orgProfileRes, legacyProfileRes, coOrgRes, djRowsRes, zonesRes, packsRes, presetRes, waitlistRes,
        presentersRes,
      ] = await Promise.all([
        hostVenueId
          ? supabase.from('venues').select('id, name, city, address, floor_plan_url, latitude, longitude, logo_url').eq('id', hostVenueId).maybeSingle()
          : Promise.resolve({ data: null }),
        isOrganizerLed
          ? supabase.from('organizer_profiles').select('user_id, display_name, slug, avatar_url').eq('user_id', eventData.organizer_user_id).maybeSingle()
          : Promise.resolve({ data: null }),
        // Repli hérité (profiles) tiré en parallèle plutôt qu'en second temps :
        // il ne sert que si organizer_profiles est vide, mais l'attendre APRÈS
        // coûterait un aller-retour de plus à toutes les soirées d'orga.
        isOrganizerLed
          ? supabase.from('profiles').select('id, organization_name, organization_logo_url').eq('id', eventData.organizer_user_id).maybeSingle()
          : Promise.resolve({ data: null }),
        // Co-organisateur : sur une co-soirée menée par le club (organizer_user_id
        // NULL), l'orga partenaire vit dans partner_organizer_id.
        partnerOrgId && partnerOrgId !== eventData.organizer_user_id
          ? supabase.from('organizer_profiles').select('user_id, display_name, slug, avatar_url').eq('user_id', partnerOrgId).eq('is_public', true).maybeSingle()
          : Promise.resolve({ data: null }),
        // DJs via la vue djs_public, PAS la table djs : la table n'a aucune policy
        // RLS SELECT pour l'anon, donc un embed djs(...) renvoyait null aux visiteurs
        // déconnectés et toute la section LINE-UP disparaissait en silence.
        djIds.length > 0
          ? supabase.from('djs_public').select('id, stage_name, first_name, last_name, slug, handle, profile_image_url, music_genres').in('id', djIds)
          : Promise.resolve({ data: [] }),
        supabase.from('table_zones').select('*').eq(tableScope.col, tableScope.val).order('position', { ascending: true }),
        supabase.from('table_packs').select('*').eq(tableScope.col, tableScope.val).eq('is_active', true).order('position', { ascending: true }),
        eventSettingsData?.preset_id
          ? supabase.from('table_pack_presets').select('*').eq('id', eventSettingsData.preset_id).maybeSingle()
          : Promise.resolve({ data: null }),
        // Inscription waitlist (compte ou email). Elle est lue MÊME avec un
        // `?ref=` dans l'URL : le ref ouvre la prévente, il ne dit pas si la
        // personne est déjà inscrite — et c'est cette réponse-là que la barre
        // du bas doit donner. `limit(1)` parce qu'une même personne peut
        // porter deux lignes (inscription invitée par email, puis compte) :
        // `maybeSingle()` seul renvoyait alors une erreur, donc « pas inscrit ».
        user
          ? supabase.from('event_waitlist').select('id').eq('event_id', eventId!)
              .or([`user_id.eq.${user.id}`, ...(user.email ? [`email.eq.${user.email.toLowerCase().trim()}`] : [])].join(','))
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        // Co-organisation : tous les hôtes publics (principaux + co-hôtes).
        // Une panne ne coûte que la liste des co-hôtes, jamais la page.
        getEventPresenters(eventId as string).then((data) => ({ data })).catch(() => ({ data: [] as EventPresenter[] })),
      ]);

      return {
        eventData, user, eventSettingsData, djIds, isOrganizerLed, hostVenueId, partnerOrgId,
        venueRes, orgProfileRes, legacyProfileRes, coOrgRes, djRowsRes, zonesRes, packsRes,
        presetRes, waitlistRes, roundsRes, presentersRes,
      };
  }

  const eventDetailsQuery = useQuery({
    queryKey: ['event-details', eventId],
    queryFn: fetchEventDetailsRaw,
    enabled: !!eventId,
  });

  // Traitement du bundle brut → state. Logique reprise verbatim de l'ancien
  // fetchEventDetails (mêmes noms via destructuration). Sur montage avec cache,
  // s'exécute sans requête réseau ; sur refetch, avec les données fraîches.
  useEffect(() => {
    if (!eventDetailsQuery.data) return;
    const {
      eventData, user, eventSettingsData, djIds, isOrganizerLed, hostVenueId, partnerOrgId,
      venueRes, orgProfileRes, legacyProfileRes, coOrgRes, djRowsRes, zonesRes, packsRes,
      presetRes, waitlistRes, roundsRes, presentersRes,
    } = eventDetailsQuery.data;

      // ── Organisateurs (primaire + co-orga) ──
      const orgIds: string[] = [];
      const organizers: { id: string; name: string; slug: string | null; logo_url: string | null }[] = [];
      let loadedOrganizer: { user_id: string; display_name: string; slug: string | null; avatar_url: string | null } | null = null;

      const orgProfile = orgProfileRes.data as typeof loadedOrganizer;
      const legacyProfile = legacyProfileRes.data as { id: string; organization_name: string | null; organization_logo_url: string | null } | null;
      if (orgProfile) {
        loadedOrganizer = orgProfile;
      } else if (legacyProfile?.organization_name) {
        loadedOrganizer = {
          user_id: legacyProfile.id,
          display_name: legacyProfile.organization_name,
          slug: null,
          avatar_url: legacyProfile.organization_logo_url || null,
        };
      }
      if (loadedOrganizer) {
        organizers.push({ id: loadedOrganizer.user_id, name: loadedOrganizer.display_name, slug: loadedOrganizer.slug, logo_url: loadedOrganizer.avatar_url });
        // Seul un profil organizer_profiles (pas le repli hérité) compte pour les
        // stats d'abonnés — c'est la table qui porte les followers.
        if (orgProfile) orgIds.push(orgProfile.user_id);
      }

      const coOrg = coOrgRes.data as typeof loadedOrganizer;
      if (coOrg && !organizers.some(o => o.id === coOrg.user_id)) {
        if (!loadedOrganizer) loadedOrganizer = coOrg;
        organizers.push({ id: coOrg.user_id, name: coOrg.display_name, slug: coOrg.slug, logo_url: coOrg.avatar_url });
        orgIds.push(coOrg.user_id);
      }

      // Co-hôtes (co-organisation) : organisateurs à suivre comme les autres,
      // clubs affichés à part. L'ordre vient du serveur (principal d'abord).
      const presenters = ((presentersRes?.data ?? []) as EventPresenter[]);
      for (const p of presenters) {
        if (p.kind === 'org' && p.organizer_user_id && !organizers.some(o => o.id === p.organizer_user_id)) {
          organizers.push({ id: p.organizer_user_id, name: p.name, slug: p.slug, logo_url: p.avatar_url });
          orgIds.push(p.organizer_user_id);
        }
      }
      setCohostVenues(presenters.filter(p => p.kind === 'venue' && p.role === 'cohost' && p.venue_id)
        .map(p => ({ id: p.venue_id as string, name: p.name, logo_url: p.avatar_url, slug: p.slug })));
      setHostCount(presenters.length);

      setPrimaryOrganizer(loadedOrganizer);
      setEventOrganizers(organizers);
      setPrimaryEntity(isOrganizerLed && loadedOrganizer ? 'organizer' : 'venue');

      // Canonicalisation : les vieilles URLs UUID (/event/:id, /club/:slug/event/:id)
      // redirigent vers l'URL propre /events/:host/:slug (hors preview owner).
      // Les paramètres suivent (UTM, `tl`, `promo`, `ref`) : sans eux, la source
      // de la visite et l'attribution du lien se perdaient à la redirection.
      // Jamais pour un brouillon ni un aperçu du pro : l'adresse propre ne se
      // résout que pour une soirée en ligne, la page finirait « introuvable ».
      if (!eventSlug && !proPreview && eventData.is_active) {
        const hostSlug = isOrganizerLed ? (loadedOrganizer?.slug ?? null) : eventData.venue_id;
        const cleanSlug = (eventData as { slug?: string | null }).slug;
        if (hostSlug && cleanSlug) {
          navigate(`/events/${hostSlug}/${cleanSlug}${window.location.search}${window.location.hash}`, { replace: true });
        }
      }

      // ── Salle hôte (adresse, carte) ──
      const venueData = venueRes.data;
      if (venueData) {
        setVenue({
          id: venueData.id,
          name: venueData.name,
          city: venueData.city,
          address: venueData.address || undefined,
          floorPlanUrl: venueData.floor_plan_url || undefined,
          latitude: venueData.latitude || undefined,
          longitude: venueData.longitude || undefined,
          logoUrl: venueData.logo_url || undefined,
        });
      } else if (isOrganizerLed && loadedOrganizer) {
        // Soirée d'orga sans aucune salle → l'organisateur tient lieu de « lieu ».
        setVenue({
          id: loadedOrganizer.user_id,
          name: loadedOrganizer.display_name,
          city: eventData.location_city || '',
          address: eventData.location_address || undefined,
          logoUrl: loadedOrganizer.avatar_url || undefined,
        });
      }

      // ── Line-up ── .in() ne garantit pas l'ordre : on rejoue celui d'event_djs
      // (tête d'affiche en premier).
      if (djIds.length > 0) {
        // Colonnes de la vue djs_public toutes nullables dans les types générés ; les lignes réelles portent les champs d'EventDJ.
        const byId = new Map((djRowsRes.data ?? []).map((d) => [d.id, d as unknown as EventDJ] as const));
        setDjs(djIds.map((id) => byId.get(id)).filter(Boolean) as EventDJ[]);

        // Abonnés par DJ (preuve sociale du line-up) : même agrégat que le module
        // « Top DJs » d'Explore. Hors chemin critique — cette RPC compte les
        // favoris de TOUS les DJs de la plateforme, elle n'a rien à faire dans
        // l'attente du premier rendu.
        void supabase.rpc('get_public_favorite_counts', { _favorite_type: 'dj' }).then(({ data: counts }) => {
          const followerMap: Record<string, number> = {};
          (counts ?? []).forEach((c) => { if (c.target_id) followerMap[c.target_id] = c.total_count; });
          setDjFollowers(followerMap);
        });
      }

      setIsOnWaitlist(!!waitlistRes.data);
      setHasPresaleAccess(!!searchParams.get('ref') || !!waitlistRes.data);

      // ── Billets ──
      setTicketRounds((roundsRes.data ?? []).map(r => ({
        id: r.id,
        eventId: r.event_id,
        name: r.name,
        description: r.description,
        price: Number(r.price),
        maxTickets: r.max_tickets,
        ticketsSold: r.tickets_sold,
        position: r.position,
        isActive: r.is_active,
        autoActivate: r.auto_activate,
        manuallySoldOut: r.manually_sold_out ?? false,
        audience: normalizeTicketAudience(r.audience),
        lastTicketsThreshold: r.last_tickets_threshold ?? 20,
        includesDrink: r.includes_drink ?? false,
        drinkDeadlineType: (r.drink_deadline_type as 'hours_after_start' | 'fixed_time') ?? 'hours_after_start',
        drinkDeadlineHours: r.drink_deadline_hours,
        drinkCutoffTime: r.drink_cutoff_time,
        ticketType: (r.ticket_type as 'standard' | 'vip') ?? 'standard',
        hidden: r.hidden ?? false,
        groupHidden: r.group_hidden ?? false,
        visibleFrom: r.visible_from,
        saleStartsAt: r.sale_starts_at,
        saleEndsAt: r.sale_ends_at,
        opensAfterRoundId: r.opens_after_round_id ?? null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })));

      // ── Tables ── Les prix peuvent être écrasés par un preset OU par les prix
      // custom de la soirée.
      const priceOverrides: Record<string, number> = {};
      const presetPacks = presetRes.data?.packs as { packId: string; customPrice: number | null }[] | undefined;
      const customPrices = eventSettingsData?.custom_prices as { packId: string; customPrice: number | null }[] | undefined;
      (presetPacks ?? customPrices ?? []).forEach(p => {
        if (p.customPrice !== null) priceOverrides[p.packId] = p.customPrice;
      });

      setZones((zonesRes.data ?? []).map(z => ({
        id: z.id,
        venueId: z.venue_id,
        name: z.name,
        color: z.color,
        tablesCount: z.tables_count || 1,
        position: z.position,
        lastTablesThreshold: z.last_tables_threshold ?? 20,
        createdAt: z.created_at,
        updatedAt: z.updated_at,
      })));

      setPacks((packsRes.data ?? []).map(p => ({
        id: p.id,
        zoneId: p.zone_id,
        venueId: p.venue_id,
        name: p.name,
        description: p.description,
        basePrice: priceOverrides[p.id] ?? Number(p.base_price),
        baseCapacity: p.base_capacity,
        extraPersonPrice: p.extra_person_price ? Number(p.extra_person_price) : 0,
        maxExtraPersons: p.max_extra_persons ?? 0,
        deposit: p.deposit ? Number(p.deposit) : 0,
        depositType: (p.deposit_type as 'fixed' | 'percentage') || 'fixed',
        minimumSpend: Number(p.minimum_spend) || 0,
        paymentMode: (p.payment_mode as 'online' | 'on_site') || 'online',
        tablesCount: p.tables_count || 1,
        limitTables: !!p.limit_tables,
        position: p.position,
        isActive: p.is_active,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
      })));

      // Note: previously we fetched the partner club drinks here for organizer-led events.
      // Drinks are intentionally NOT shown on event pages anymore — they live on the venue page
      // and on the organizer public profile.

      setEvent({
        id: eventData.id,
        venueId: eventData.venue_id,
        title: eventData.title,
        description: eventData.description,
        posterUrl: eventData.poster_url,
        videoUrl: eventData.video_url || undefined,
        flyerWideUrl: eventData.flyer_wide_url || undefined,
        posterPosition: eventData.poster_position as { x: number; y: number; scale: number } | undefined,
        startAt: eventData.start_at,
        endAt: eventData.end_at,
        timezone: eventData.timezone,
        isActive: eventData.is_active,
        ticketingEnabled: eventData.ticketing_enabled,
        maxTickets: eventData.max_tickets,
        tablesEnabled: eventData.tables_enabled,
        // « Complet » posé à la main, pilier par pilier (lib/soldOut.ts) : la
        // soirée reste en ligne, c'est la vente qui ferme.
        ticketsSoldOut: !!eventData.tickets_sold_out,
        tablesSoldOut: !!eventData.tables_sold_out,
        guestListSoldOut: !!eventData.guest_list_sold_out,
        soldOutPackIds: (eventData.sold_out_pack_ids as string[] | null) ?? [],
        ticketSellingMode: (eventData.ticket_selling_mode as TicketSellingMode | null) || 'rounds',
        presaleStartAt: eventData.presale_start_at || undefined,
        publicSaleStartAt: eventData.public_sale_start_at || undefined,
        waitlistEnabled: eventData.waitlist_enabled || false,
        roundsVisibility: (eventData.rounds_visibility as 'sequential' | 'preview_upcoming' | 'all_open' | null) ?? 'sequential',
        freeChainVisibility: normalizeChainVisibility(eventData.free_chain_visibility),
        locationIsSecret: !!eventData.location_is_secret,
        locationName: eventData.location_name || undefined,
        createdAt: eventData.created_at,
        updatedAt: eventData.updated_at,
        eventType: eventData.event_type,
        musicGenres: (eventData.music_genres?.length
          ? eventData.music_genres
          : eventData.music_genre ? [eventData.music_genre] : []),
        visibility: eventData.visibility as string | undefined,
        hideYunoNavigation: !!eventData.hide_yuno_navigation,
      });

      // Compteurs de preuve sociale : lancés SANS await. La page est déjà
      // complète (affiche, line-up, billets, tables) — on ne retarde pas le
      // premier pixel pour un nombre d'abonnés qui se posera 200 ms plus tard.
      void fetchStats(hostVenueId || null, orgIds, user);
      setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDetailsQuery.data]);

  // Erreur de chargement (event introuvable, réseau) : toast + fin du skeleton.
  useEffect(() => {
    if (!eventDetailsQuery.isError) return;
    console.error('Error fetching event:', eventDetailsQuery.error);
    toast.error(t('tickets.errorLoading'));
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDetailsQuery.isError]);

  // Auto-translate description when language changes
  useEffect(() => {
    if (!event?.description || language === 'fr') {
      setTranslatedDescription(null);
      return;
    }
    let cancelled = false;
    const translate = async () => {
      // La fonction exige un utilisateur connecté (elle coûte un appel OpenAI
      // par vue) : un visiteur anonyme lit la description d'origine, sans
      // requête vouée à l'échec ni spinner.
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || cancelled) return;
      setTranslatingDesc(true);
      try {
        const { data, error } = await supabase.functions.invoke('translate-text', {
          body: { text: event.description, targetLanguage: language },
        });
        if (!cancelled && data?.translatedText) {
          setTranslatedDescription(data.translatedText);
        }
      } catch (e) {
        console.error('Translation failed:', e);
      } finally {
        if (!cancelled) setTranslatingDesc(false);
      }
    };
    translate();
    return () => { cancelled = true; };
  }, [event?.description, language]);

  const handleShare = async () => {
    const url = publicUrl();
    const shareData = { title: event?.title || '', url };
    const outcome = await shareContent(shareData);
    if (outcome === 'shared' || outcome === 'copied') {
      capturePosthog('event_shared', { channel: outcome === 'copied' ? 'copy_link' : 'native_share', ...eventMarket });
    }
    if (outcome === 'copied') toast.success(t('share.copied'));
  };

  // Default back destination when there's no in-app history to return to
  // (deep link / shared URL): club → organizer → home.
  const navigateBack = () => {
    if (slug) navigate(`/club/${slug}`);
    else if (primaryEntity === 'venue' && venue?.id) navigate(`/club/${venue.id}`);
    else if (primaryOrganizer?.slug) navigate(`/o/${primaryOrganizer.slug}`);
    else navigate('/');
  };

  // Private events aren't publicly accessible — warn before leaving the page.
  const handleBack = () => {
    if (event?.visibility === 'private') {
      setShowLeavePrivate(true);
      return;
    }
    // Arrived here from within the app (location.key is only 'default' on a
    // fresh load / deep link)? Step back through real history so the user
    // returns to wherever they came from — e.g. an open ticket QR in
    // /my-orders — instead of a hard jump to the club page.
    if (location.key !== 'default') {
      navigate(-1);
      return;
    }
    navigateBack();
  };

  // ── Dérivés de vente ──────────────────────────────────────────────────────
  // Calculés AVANT les early-returns : la barre d'onglets globale se masque via
  // useSuppressBottomNav (un hook), et un hook ne peut pas vivre sous un retour
  // anticipé. Tant que `event` est null (chargement / introuvable), tout est à
  // zéro — donc rien à vendre, donc la barre reste affichée sous le skeleton.
  //
  // Availability logic — respects rounds_visibility:
  //   sequential       → only the first active not-sold-out round shows as buyable
  //   preview_upcoming → all rounds visible; only first not-sold-out is buyable, others "Bientôt"
  //   all_open         → every active round is buyable in parallel
  //
  // ── Porte de paiement, PILIER PAR PILIER ─────────────────────────────────
  // Sans compte Stripe actif, le serveur refuse tout checkout PAYANT (billets,
  // tables, boissons) : on ne laisse pas l'acheteur remplir un formulaire
  // condamné à un message d'erreur au clic « Payer ». La guest list est
  // GRATUITE — elle ne touche aucun compte Stripe et reste en ligne : une
  // soirée qui n'ouvre qu'une liste invités s'affiche normalement, jamais en
  // « bientôt disponible ».
  // Les comptes démo @womber.fr passent (checkout simulé côté serveur).
  // Billets : seul le compte qui ENCAISSE les billets compte. La porte globale exigeait aussi celui des tables :
  // organisateur prêt + club partenaire sans Stripe cachait les billets que le serveur vendait.
  // Démo temporaire (lien privé ?demo3d=1) : le bouton vers les billets s'affiche même sans compte de paiement relié.
  const paymentsReadyReal = useEventPillarPaymentsReady(eventId, 'tickets');
  const paymentsReady = demo3dFor(eventId) ? true : paymentsReadyReal;
  const tablesPaymentsReady = useEventPillarPaymentsReady(eventId, 'tables');
  const paidBlocked = !paymentsReady;
  // Liste invités publique de la soirée : requête légère, hors du gros bundle
  // (elle n'est jamais dans le chemin critique du premier pixel). Même filtre
  // que la page billetterie — seules les parts marquées « visible sur la page
  // club » comptent ; les parts déléguées ne vivent que derrière leur lien.
  const soldOut: SoldOutFlags = {
    ticketsSoldOut: !!event?.ticketsSoldOut,
    tablesSoldOut: !!event?.tablesSoldOut,
    guestListSoldOut: !!event?.guestListSoldOut,
    soldOutPackIds: event?.soldOutPackIds ?? [],
  };
  const publicGuestListQuery = useQuery({
    queryKey: ['event-public-guest-list', eventId],
    queryFn: async () => {
      const { data } = await supabase
        .from('guest_lists')
        .select('id, free_before_time, includes_drink, quota, show_remaining, manually_sold_out')
        .eq('event_id', eventId as string)
        .eq('is_active', true)
        .eq('visible_on_club_page', true)
        .limit(1);
      const row = data?.[0] ?? null;
      if (!row) return null;
      // Remplissage agrégé (RPC SECURITY DEFINER, pas de PII) pour le signal
      // de rareté ; un échec laisse simplement la carte sans signal.
      const { data: fillRaw } = await supabase.rpc('get_guest_list_public_fill', { _guest_list_id: row.id }).maybeSingle();
      const fill = fillRaw as { total_count: number } | null;
      return { ...row, count: fill?.total_count ?? 0 };
    },
    enabled: !!eventId,
    staleTime: 5 * 60 * 1000,
  });
  const publicGuestList = publicGuestListQuery.data ?? null;
  // Liste fermée à la main (toute la soirée, ou cette part seule) : elle reste en
  // base et côté pro, elle n'est simplement plus proposée à l'inscription.
  const guestListSoldOut = isGuestListSoldOut(soldOut, publicGuestList);
  const hasPublicGuestList = !!publicGuestList && !guestListSoldOut;
  // Rareté de la guest list : même règle que les billets (lib/guestListScarcity).
  const eventScarcity = useEventScarcity(eventId);
  const glSignal = publicGuestList
    ? guestListScarcity(eventScarcity, { capKey: publicGuestList.id, quota: publicGuestList.quota, count: publicGuestList.count, showRemaining: publicGuestList.show_remaining ?? true })
    : null;
  const glScarcityLine = glSignal && !glSignal.isFull && (glSignal.badge || glSignal.counter !== null) ? (
    <p className={glSignal.badge ? 'font-mono uppercase animate-pulse' : 'font-mono uppercase'} style={{ fontSize: '9.5px', letterSpacing: '0.12em', color: glSignal.badge ? 'var(--acc-f87171)' : 'var(--acc-f59e0b)', marginTop: 6 }}>
      {glSignal.badge ? scarcityBadgeText(glSignal.badge, t) : `${glSignal.counter} ${t('guestList.spotsLeft')}`}
    </p>
  ) : null;

  const visibility = event?.roundsVisibility ?? 'sequential';
  // Billetterie libre : chaque billet a son affichage et sa fenêtre de vente
  // (lib/freeTicketing, même règle que le checkout). Tous ceux en vente se
  // vendent en parallèle ; un billet « Bientôt » garde la soirée ouverte.
  const isFreeMode = event?.ticketSellingMode === 'free';
  const roundSoldOut = (r: TicketRound) => r.manuallySoldOut || r.ticketsSold >= r.maxTickets;
  const freeListed = isFreeMode ? publicFreeTickets(ticketRounds, Date.now(), event?.freeChainVisibility ?? 'preview') : [];
  const allBuyableRounds = isFreeMode
    ? freeListed.filter(x => x.phase === 'on_sale' && !roundSoldOut(x.ticket)).map(x => x.ticket)
    : ticketRounds.filter(r => r.isActive && !r.manuallySoldOut && r.ticketsSold < r.maxTickets);
  const freeStillComing = freeListed.some(x => x.phase === 'upcoming' && !roundSoldOut(x.ticket));
  // Les tarifs communauté (abonnés) vivent à côté de la séquence publique : ils
  // ne sont ni le « premier tour » ni le prix « à partir de » de tout le monde.
  const communityRounds = allBuyableRounds.filter(r => isCommunityAudience(r.audience));
  const buyableRounds = allBuyableRounds.filter(r => !isCommunityAudience(r.audience));
  const activeRounds = visibility === 'all_open' || isFreeMode
    ? buyableRounds
    : buyableRounds.slice(0, 1);
  const upcomingPreviewRounds = visibility === 'preview_upcoming'
    ? buyableRounds.slice(1)
    : [];
  const breakdownRounds = [...activeRounds, ...communityRounds];
  // Packs « règlement sur place » : rien n'est encaissé en ligne, ils restent
  // proposés même sans compte Stripe (soirée d'organisateur qui règle au club).
  // « Complet » posé à la main sur cette soirée : l'inventaire continue d'exister,
  // il ne se vend plus. Une formule marquée complète quitte donc `activePacks`
  // (rien à proposer) sans disparaître de l'offre (`offeredPacks` la porte encore).
  const offeredPacks = packs.filter(p => p.isActive && (tablesPaymentsReady || p.paymentMode === 'on_site'));
  const activePacks = offeredPacks.filter(p => !isPackSoldOut(soldOut, p.id));
  const tablesSoldOutLabel = !!event?.tablesEnabled && offeredPacks.length > 0 && areAllPacksSoldOut(soldOut, offeredPacks.map(p => p.id));
  const hasTickets = !!event?.ticketingEnabled && activeRounds.length > 0 && paymentsReady && !soldOut.ticketsSoldOut;
  const hasTables = !!event?.tablesEnabled && activePacks.length > 0;
  const hasTicketsOrTables = hasTickets || hasTables;

  // Rareté d'un billet sur la fiche : la mention choisie par le pro dans
  // Rareté & FOMO (« 🔥 Dernières places »), jamais un nombre de places.
  const roundScarcityText = (r: TicketRound): string | null => {
    const badge = ticketScarcityBadge(eventScarcity, { ticketsSold: r.ticketsSold, maxTickets: r.maxTickets, soldOut: r.manuallySoldOut });
    return badge ? scarcityBadgeText(badge, t) : null;
  };
  const isSoldOut = !!event?.ticketingEnabled && (soldOut.ticketsSoldOut || (allBuyableRounds.length === 0 && !freeStillComing && (isFreeMode ? freeListed.length > 0 : ticketRounds.length > 0)));
  const rawSalesStatus = getEventSalesStatus(
    {
      presaleStartAt: event?.presaleStartAt,
      publicSaleStartAt: event?.publicSaleStartAt,
      waitlistEnabled: event?.waitlistEnabled ?? false,
      endAt: event?.endAt,
    },
    isSoldOut,
  );
  // La page ne bascule en « bientôt » que s'il ne reste RIEN à proposer :
  // paiements fermés ET aucune liste invités gratuite ouverte.
  // Un pack « règlement sur place » est vendable sans Stripe : il tient la
  // page ouverte au même titre qu'une guest list gratuite.
  const hasOnSitePacks = !!event?.tablesEnabled && packs.some(p => p.isActive && p.paymentMode === 'on_site' && !isPackSoldOut(soldOut, p.id));
  // Tables dont le compte qui les encaisse est prêt (porte par pilier) : elles tiennent aussi la page ouverte.
  const hasPayableTables = !!event?.tablesEnabled && tablesPaymentsReady && packs.some(p => p.isActive && !isPackSoldOut(soldOut, p.id));
  const paymentsGateClosed =
    paidBlocked && !hasPublicGuestList && !hasOnSitePacks && !hasPayableTables && (rawSalesStatus === 'public_sale' || rawSalesStatus === 'presale');
  const eventSalesStatus = paymentsGateClosed ? 'coming_soon' : rawSalesStatus;

  // Cette page pose son propre CTA d'achat collant en bas d'écran dès qu'il y a
  // quelque chose à vendre (ou que la vente n'est pas encore publique : bloc
  // waitlist / bientôt). Dans ce cas seulement, elle prend la place de la barre
  // d'onglets — sinon la barre globale reste, y compris pendant le chargement.
  // Soirée terminée : plus rien à vendre ni à annoncer → la barre d'onglets
  // globale reste affichée (pas de CTA collant qui la remplacerait).
  useSuppressBottomNav(!!event && eventSalesStatus !== 'ended' && (hasTicketsOrTables || hasPublicGuestList || eventSalesStatus !== 'public_sale'));

  if (loading) {
    return <EventDetailsSkeleton />;
  }

  if (!event || !venue) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <AlertCircle className="h-16 w-16 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('tickets.eventNotFound')}</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate(slug ? `/club/${slug}` : '/')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          {t('common.back')}
        </Button>
      </div>
    );
  }

  const heroImage = event.posterUrl;
  // La vidéo 16:9 ne prend le haut de la page QUE sur cette page, et seulement
  // si la personne n'a pas demandé moins d'animations / moins de données.
  const heroVideo = event.videoUrl && shouldAutoplayHeroVideo() ? event.videoUrl : undefined;

  // Min price
  const allPrices: number[] = [];
  if (hasTickets) activeRounds.forEach(r => allPrices.push(r.price));
  if (hasTables) activePacks.forEach(p => allPrices.push(p.basePrice));
  const minPrice = allPrices.length > 0 ? Math.min(...allPrices) : 0;
  // Sans billet, le prix affiché est celui d'une TABLE : on le dit, sinon
  // « À partir de 300 € » passe pour le prix d'entrée.
  const tablesOnlyOffer = !hasTickets && hasTables;
  // L'ancre de prix designe UNE table : la moins chere. Le chiffre de convives
  // qui l'accompagne doit donc etre le plafond de CETTE table, pas la plus
  // petite capacite du lieu — et c'est un plafond, jamais un minimum (le
  // compteur du tunnel part de 1 convive).
  const cheapestPack = hasTables
    ? activePacks.reduce((best, p) => (p.basePrice < best.basePrice ? p : best), activePacks[0])
    : undefined;
  const minTableCapacity = cheapestPack
    ? Math.max(1, cheapestPack.baseCapacity || 1) + Math.max(0, cheapestPack.maxExtraPersons ?? 0)
    : 0;
  const fmtPrice = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));


  // Availability text
  const getAvailabilityInfo = () => {
    // « Complet » : soit les billets le sont et il n'y a pas de table à vendre,
    // soit c'est le pilier tables qui est marqué complet et il n'y a pas de billet.
    if ((isSoldOut && !hasTables) || (tablesSoldOutLabel && !hasTickets)) {
      return { text: t('event.soldOut'), color: 'text-destructive', urgent: true };
    }
    if (hasTickets && hasTables) {
      return { text: t('event.ticketsAndTables'), color: 'text-primary', urgent: false };
    }
    if (hasTickets) {
      return { text: t('event.ticketsAvailable'), color: 'text-primary', urgent: false };
    }
    if (hasTables) {
      return { text: t('event.tablesAvailable'), color: 'text-primary', urgent: false };
    }
    return null;
  };

  const canUserAccessSales = eventSalesStatus === 'public_sale' || (eventSalesStatus === 'presale' && hasPresaleAccess);
  // ── Echelle d'entree ──────────────────────────────────────────────────────
  // Gratuit et payant ne se disputent pas la page : ils forment une echelle.
  // « Gratuit avant 01:00 » est le crochet qui fait rester ; le billet et la
  // table sont la marche d'apres (entrer apres l'heure limite, la boisson, le
  // carre). Avant, des qu'un billet etait en vente la guest list DISPARAISSAIT
  // de la fiche — l'argument le plus fort de la soiree, invisible.
  //
  // Deux mises en page, parce que la hierarchie de l'information change :
  //   • seule offre  -> bloc d'affiche (le gratuit EST le titre)
  //   • avec du payant -> ligne compacte, premiere marche de l'echelle
  const showPaidCallout = canUserAccessSales && hasTicketsOrTables && minPrice > 0;
  const guestListOnly = canUserAccessSales && hasPublicGuestList && !hasTicketsOrTables;
  const guestListWithPaid = canUserAccessSales && hasPublicGuestList && hasTicketsOrTables;
  const freeBeforeLabel = publicGuestList?.free_before_time
    ? `${t('guestList.freeBefore')} ${publicGuestList.free_before_time.substring(0, 5)}`
    : null;
  const availability = canUserAccessSales ? getAvailabilityInfo() : null;
  // « SOLD OUT » : il ne s'affiche que s'il ne reste vraiment rien à prendre, et
  // il vit dans la barre collante du bas (`SoldOutBar`), visible tout au long du
  // scroll — plus sur l'affiche ni dans la page. Une soirée dont les billets sont
  // épuisés mais dont les tables restent ouvertes n'est pas complète.
  const showSoldOutBadge = (isSoldOut && !hasTables) || (tablesSoldOutLabel && !hasTickets);

  // ── Héros ─────────────────────────────────────────────────────────────────
  // Une seule mise en page, vidéo ou affiche : contrôles en haut, puis une
  // SCÈNE 16:9 détachée des bords et posée sur un halo aux couleurs de
  // l'affiche (EventHeroStage), puis le titre, qui présente, la date et le lieu
  // — toujours SOUS l'image, jamais dessus : le texte gâchait le flyer et
  // dansait sur le film. Tout tient dans la colonne de lecture de 768 px, à
  // 20 px des bords de l'écran. (Les soirées partenaires `affiliate_events`
  // ont leur propre page et gardent leur héros.)
  const HERO_GUTTER = '20px';
  const tz = getEventTimezone(event);
  const startDate = new Date(event.startAt);
  // Ligne « Quand » de la fiche : « mer. 28 oct. », l'année seulement si la
  // soirée n'est pas de l'année en cours.
  const infoDatePattern = formatInTimeZone(startDate, tz, 'yyyy') === formatInTimeZone(new Date(), tz, 'yyyy')
    ? 'EEE d MMM'
    : 'EEE d MMM yyyy';
  const addressLine = event.locationIsSecret ? t('event.secretValue') : shortAddress(venue.address, venue.city);

  const heroChip: React.CSSProperties = {
    width: 40, height: 40, borderRadius: '4px', background: 'rgb(var(--ink)/0.045)', color: 'var(--tx-e5e5e5)', border: '1px solid rgb(var(--ink)/0.12)', cursor: 'pointer',
  };

  const heroControls = (
    <>
      {/* Back button — hidden when the organizer locks visitors to the event page */}
      {event.hideYunoNavigation ? (
        <div aria-hidden="true" />
      ) : (
        <button
          onClick={handleBack}
          aria-label={t('common.back')}
          className="flex items-center justify-center hover:opacity-80 transition-opacity"
          style={heroChip}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={handleShare}
          aria-label={t('share.shareEvent')}
          className="flex items-center justify-center hover:opacity-80 transition-opacity"
          style={heroChip}
        >
          <Share2 className="h-4 w-4" />
        </button>
        <FavoriteButton
          type="event"
          id={event.id}
          variant="ghost"
          size="icon"
          className="text-white shadow-none ring-0 outline-none focus:ring-0 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 hover:opacity-80"
          style={heroChip as React.CSSProperties}
        />
      </div>
    </>
  );

  const heroBadges = (
    // Posées SUR le halo de l'affiche (qui déborde sous la scène) : fonds
    // pleins, au-dessus de lui, sinon une pastille translucide disparaît dans
    // l'orange ou le rouge de l'image.
    <div className="relative z-10 flex flex-wrap items-center gap-2 mb-4 animate-hero-label">
      {event.eventType && (
        <span style={{ display: 'inline-flex', alignItems: 'center', height: '22px', padding: '0 9px', borderRadius: '10px', fontSize: '10px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', background: '#141414', border: '1px solid rgba(255,255,255,0.18)', color: '#F2F2F2', boxShadow: '0 2px 10px rgba(0,0,0,0.45)' }}>
          {event.eventType}
        </span>
      )}
      {/* Genre musical de la soirée — pilule rouge à côté du type */}
      {event.musicGenres?.slice(0, 2).map((genre) => (
        <span key={genre} style={{ display: 'inline-flex', alignItems: 'center', height: '22px', padding: '0 9px', borderRadius: '10px', fontSize: '10px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', background: '#E8192C', border: '1px solid #E8192C', color: '#fff', boxShadow: '0 2px 10px rgba(0,0,0,0.45)' }}>
          {genre}
        </span>
      ))}
    </div>
  );

  const coOrganizerNames = primaryOrganizer
    ? eventOrganizers.filter((o) => o.id !== primaryOrganizer.user_id && o.name).map((o) => o.name)
    : [];

  // « AMORIS présente » : l'organisateur qui mène (et ses co-organisateurs),
  // sinon le club. Le lieu a sa propre ligne plus bas.
  const presenterName = primaryOrganizer?.display_name ?? venue.name;
  const presenterLogo = primaryOrganizer ? primaryOrganizer.avatar_url : venue.logoUrl;
  const presenterCount = 1 + Math.min(coOrganizerNames.length, 2) + (coOrganizerNames.length > 2 ? 1 : 0);

  const heroPresenter = (
    <div className="flex items-center justify-between gap-3 flex-wrap animate-hero-body">
      <div className="flex items-center gap-2 min-w-0 flex-wrap">
        {presenterLogo && (
          <img
            src={getOptimizedImageUrl(presenterLogo, { width: 64, height: 64, resize: 'contain' })}
            alt={presenterName}
            className="rounded-full object-contain shrink-0"
            style={{ width: 22, height: 22, background: 'var(--sf-191919)' }}
          />
        )}
        <span className="font-mono text-white font-semibold tracking-[0.08em]" style={{ fontSize: '12px' }}>
          {presenterName.toUpperCase()}
        </span>
        {/* Co-organisateurs : la soirée est à eux aussi, l'en-tête le dit dès le
            premier écran (« Presented by » les détaille plus bas). Au-delà de
            deux, un compteur garde la ligne courte. */}
        {coOrganizerNames.slice(0, 2).map((name) => (
          <span key={name} className="contents">
            <span className="text-[#3A3A3E]" style={{ fontSize: '11px' }}>×</span>
            <span className="font-mono text-white font-semibold tracking-[0.08em]" style={{ fontSize: '12px' }}>{name.toUpperCase()}</span>
          </span>
        ))}
        {coOrganizerNames.length > 2 && (
          <span className="font-mono text-[var(--tx-9a9a9a)] tracking-[0.08em]" style={{ fontSize: '11px' }}>+{coOrganizerNames.length - 2}</span>
        )}
        <span className="font-mono uppercase text-[var(--tx-5a5a5e)] tracking-[0.12em]" style={{ fontSize: '10px' }}>
          {presenterCount > 1 ? t('event.presentPlural') : t('event.presents')}
        </span>
      </div>
      <EventCountdown startAt={event.startAt} compact />
    </div>
  );

  // Date et horaires en grand, deux colonnes — le premier renseignement après
  // le titre, celui qu'on vient chercher.
  const heroLabel: React.CSSProperties = { fontSize: '10px', color: 'var(--tx-5a5a5e)', letterSpacing: '0.14em' };
  const heroBig: React.CSSProperties = { fontSize: 'clamp(44px, 12vw, 64px)', letterSpacing: '-0.04em', lineHeight: 0.85 };
  const heroWhen = (
    <div className="flex items-stretch animate-hero-body" style={{ padding: '22px 0', borderTop: '1px solid rgb(var(--ink)/0.08)', borderBottom: '1px solid rgb(var(--ink)/0.08)' }}>
      <div className="flex-1 min-w-0">
        <p className="font-mono uppercase mb-2.5" style={heroLabel}>
          {formatInTimeZone(startDate, tz, 'EEEE', { locale: getLocale() })}
        </p>
        <p className="font-display font-bold text-white" style={heroBig}>
          {formatInTimeZone(startDate, tz, 'd', { locale: getLocale() })}
        </p>
        <p className="font-mono uppercase" style={{ fontSize: '11px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.1em', marginTop: 10 }}>
          {formatInTimeZone(startDate, tz, 'MMM yyyy', { locale: getLocale() }).replace('.', '')}
        </p>
      </div>
      <div className="shrink-0" style={{ width: 1, background: 'rgb(var(--ink)/0.08)', margin: '0 clamp(18px, 5vw, 32px)' }} />
      <div className="flex-1 min-w-0">
        <p className="font-mono uppercase mb-2.5" style={heroLabel}>{t('event.doorsOpen')}</p>
        <p className="font-display font-bold text-white" style={heroBig}>
          {formatInTimeZone(startDate, tz, 'HH:mm')}
        </p>
        <p className="font-mono uppercase" style={{ fontSize: '11px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.1em', marginTop: 10 }}>
          {t('event.until')} {formatInTimeZone(new Date(event.endAt), tz, 'HH:mm')}
        </p>
      </div>
    </div>
  );

  // « À TIA FELISA · SEGOVIA ↗ » — le lieu : club partenaire, lieu saisi par
  // l'organisateur, ou « lieu secret ». La flèche ouvre l'itinéraire quand
  // l'adresse est publique.
  const isOrganizerPlace = venue.id === primaryOrganizer?.user_id;
  const placeName = event.locationIsSecret
    ? t('event.secretValue')
    : isOrganizerPlace ? (event.locationName || null) : venue.name;
  const placeParts = [placeName, venue.city || null].filter(Boolean) as string[];
  const mapsHref = !event.locationIsSecret && venue.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.address)}`
    : null;
  const placeInner = (
    <>
      <span className="min-w-0 truncate font-mono uppercase" style={{ fontSize: '12px', letterSpacing: '0.1em' }}>
        <span style={{ color: 'var(--tx-5a5a5e)' }}>{t('event.atPlace')}</span>
        <span style={{ marginLeft: 10, color: 'rgb(var(--ink))', fontWeight: 600 }}>{placeParts[0]}</span>
        {placeParts[1] && <span style={{ color: 'var(--tx-5a5a5e)' }}>{' · '}{placeParts[1]}</span>}
      </span>
      {mapsHref && <ArrowUpRight className="h-4 w-4 shrink-0" style={{ color: 'var(--tx-9a9a9a)' }} />}
    </>
  );
  const heroPlace = placeParts.length === 0 ? null : mapsHref ? (
    <a
      href={mapsHref}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center justify-between gap-3 animate-hero-body transition-opacity hover:opacity-80"
      style={{ padding: '16px 0', borderBottom: '1px solid rgb(var(--ink)/0.08)' }}
    >
      {placeInner}
    </a>
  ) : (
    <div className="flex items-center justify-between gap-3 animate-hero-body" style={{ padding: '16px 0', borderBottom: '1px solid rgb(var(--ink)/0.08)' }}>
      {placeInner}
    </div>
  );

  return (
    <div className="min-h-screen pb-28" style={{ background: 'var(--sf-0a0a0a)' }}>
      {(proPreview || !event.isActive) && <ProPreviewStrip draft={!event.isActive} t={t} />}
      <PublicPage variant="immersive">

      {/* ── HÉROS ──────────────────────────────────────────────── */}
      {/* overflow-x clip : le halo déborde du cadre sans jamais élargir la page. */}
      <header className="relative" style={{ overflowX: 'clip' }}>
        <div style={{ maxWidth: '768px', margin: '0 auto', padding: `calc(env(safe-area-inset-top, 0px) + 10px) ${HERO_GUTTER} 0` }}>
          <div className="relative z-10 flex items-start justify-between" style={{ marginBottom: 18 }}>
            {heroControls}
          </div>

          <EventHeroStage key={event.flyerWideUrl || heroImage || event.id} posterUrl={heroImage} wideUrl={event.flyerWideUrl} videoUrl={heroVideo} title={event.title} onVideoPlay={() => capturePosthog('event_video_played', { event_id: event.id })} />

          <div style={{ paddingTop: 'clamp(24px, 6vw, 34px)' }}>
            {heroBadges}
            <h1
              className="font-display text-white uppercase animate-hero-h1"
              style={{ fontSize: 'clamp(34px, 9.5vw, 64px)', fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 0.92, marginBottom: '18px' }}
            >
              {event.title}
            </h1>
            {heroPresenter}
          </div>

          <div style={{ marginTop: 22 }}>
            {heroWhen}
            {heroPlace}
          </div>
        </div>
      </header>

      {/* ── CONTENT ─────────────────────────────────────────────── */}
      <div style={{ maxWidth: '768px', margin: '0 auto' }}>

        {/* ── Actions row ── deux boutons de même largeur, sous le lieu. */}
        <div
          className="animate-hero-cta"
          style={{ padding: '18px 20px clamp(20px, 4vw, 28px)', borderBottom: '1px solid rgb(var(--ink)/0.07)' }}
        >
          <div className="grid grid-cols-2 gap-2.5">
            <FavoriteButton
              type="event"
              id={event.id}
              variant="outline"
              size="sm"
              showLabel
              label={t('event.interestedLabel')}
              className="w-full font-mono font-semibold tracking-[0.08em] uppercase ring-0 focus-visible:ring-0 focus-visible:ring-offset-0 border-[var(--sf-2a2a2a)] text-[var(--tx-9a9a9a)] hover:border-[var(--sf-3a3a3a)] hover:text-white"
              style={{ fontSize: '11px', height: '42px', padding: '0 14px', borderRadius: '4px', background: 'transparent' } as React.CSSProperties}
            />
            <button
              onClick={handleShare}
              className="w-full inline-flex items-center justify-center gap-2 font-mono font-semibold tracking-[0.08em] uppercase transition-colors hover:border-[var(--sf-3a3a3a)] hover:text-white"
              style={{ fontSize: '11px', height: '42px', padding: '0 14px', background: 'transparent', border: '1px solid var(--sf-2a2a2a)', color: 'var(--tx-9a9a9a)', borderRadius: '4px', cursor: 'pointer' }}
            >
              <Share2 className="h-3 w-3" />
              {t('share.shareEvent')}
            </button>
          </div>
          {interestedCount > 0 && (
            <p className="font-mono text-[var(--tx-5a5a5e)]" style={{ fontSize: '11px', letterSpacing: '0.04em', marginTop: 12 }}>
              {interestedCount >= 1000 ? `${(interestedCount / 1000).toFixed(1)}k` : interestedCount} {t('event.areInterested')}
            </p>
          )}
        </div>

        {/* ── Sales status (coming soon / presale / sold out) ── */}
        {/* Generic availability lives in the ticket callout kicker below; only special
            states surface here to avoid repeating "tickets and tables available". */}
        {(eventSalesStatus === 'coming_soon' || eventSalesStatus === 'presale' || (eventSalesStatus === 'sold_out' && !showSoldOutBadge) || eventSalesStatus === 'ended') && (
          <div style={{ padding: '16px 20px 0' }}>
            <EventSalesStatus
              event={{
                presaleStartAt: event.presaleStartAt,
                publicSaleStartAt: event.publicSaleStartAt,
                waitlistEnabled: event.waitlistEnabled,
                endAt: event.endAt,
              }}
              allRoundsSoldOut={isSoldOut}
              hasPresaleAccess={hasPresaleAccess}
              forcedStatus={paymentsGateClosed ? 'coming_soon' : undefined}
            />
          </div>
        )}

        {/* ── OFFRES D'ENTREE : le gratuit puis le payant, dans cet ordre ── */}
        {(showPaidCallout || guestListWithPaid) && (
          <section style={{ padding: '20px 20px 0' }}>
            <p className="section-label-ruled mb-3">
              {guestListWithPaid
                ? t('event.howToEnter')
                : hasTickets && hasTables ? t('event.ticketsAndTables') : hasTickets ? t('event.ticketsAvailable') : t('event.tablesAvailable')}
            </p>

            {/* Premiere marche : l'entree gratuite. Ligne entierement tapable —
                une cible de 44px de haut minimum, valeur alignee a droite pour
                que l'oeil compare « GRATUIT » et « des 12,00 € » sur la meme
                colonne, comme deux lignes d'un meme tarif. */}
            {guestListWithPaid && (
              <button
                onClick={() => navigate(`${checkoutBase}/billets`, { state: { eventId } })}
                className="w-full text-left mb-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400/70"
                style={{ border: '1px solid rgba(249,115,22,0.28)', borderRadius: 4, padding: '13px 16px', background: 'rgba(249,115,22,0.05)', minHeight: 60, transition: 'background 160ms ease, border-color 160ms ease' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(249,115,22,0.09)'; e.currentTarget.style.borderColor = 'rgba(249,115,22,0.45)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(249,115,22,0.05)'; e.currentTarget.style.borderColor = 'rgba(249,115,22,0.28)'; }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono uppercase" style={{ fontSize: '9px', color: 'var(--acc-f97316)', letterSpacing: '0.14em' }}>
                      {t('guestList.title')}
                    </p>
                    {/* Jamais `truncate` ici : « Gratis antes de las … » coupe
                        precisement l'heure, qui est la seule information de la
                        ligne. On laisse replier sur deux lignes. */}
                    <p className="font-mono mt-1" style={{ fontSize: '11px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.04em', lineHeight: 1.35 }}>
                      {freeBeforeLabel ?? t('guestList.listOpen')}
                    </p>
                    {glScarcityLine}
                  </div>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="font-display font-bold text-white" style={{ fontSize: '19px', letterSpacing: '-0.02em' }}>
                      {t('guestList.free')}
                    </span>
                    <ChevronRight className="h-4 w-4" style={{ color: 'var(--acc-f97316)' }} />
                  </span>
                </div>
              </button>
            )}

            {showPaidCallout && (
            <div style={{ border: '1px solid rgba(232,25,44,0.28)', borderRadius: 4, padding: '16px 20px', background: 'rgba(232,25,44,0.04)' }}>
              {/* flex-wrap + prix insecable : sur un petit telephone le bouton
                  descend sous le prix au lieu d'ecraser « Desde 12.00€ » sur
                  deux lignes en plein milieu du montant. */}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <div className="min-w-0">
                  {tablesOnlyOffer && (
                    <p className="font-mono uppercase mb-2" style={{ fontSize: '10px', color: '#E8192C', letterSpacing: '0.12em' }}>
                      {t('event.tablesKicker')}
                    </p>
                  )}
                  <p className="font-display font-bold text-white whitespace-nowrap" style={{ fontSize: 'clamp(21px, 5vw, 32px)', letterSpacing: '-0.025em', lineHeight: 1 }}>
                    {t('event.startingFrom')} {fmtPrice(minPrice)} €
                  </p>
                  {tablesOnlyOffer && (
                    <p className="font-mono mt-1.5" style={{ fontSize: '11px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.04em' }}>
                      {t('event.perTableMin').replace('{n}', String(minTableCapacity))}
                    </p>
                  )}
                  {/* Poser les deux offres cote a cote soulevait une question a
                      laquelle rien ne repondait : pourquoi payer si c'est
                      gratuit ? Parce que la liste n'est gratuite qu'AVANT une
                      heure, et qu'elle a un quota. On le dit, sinon le payant
                      passe pour une arnaque a cote du gratuit. */}
                  {guestListWithPaid && (
                    <p className="font-mono mt-1.5" style={{ fontSize: '11px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.04em' }}>
                      {publicGuestList?.free_before_time
                        ? `${t('event.paidGuaranteedAfter')} ${publicGuestList.free_before_time.substring(0, 5)}`
                        : t('event.paidGuaranteed')}
                    </p>
                  )}
                  {availability?.urgent && (
                    <p className={`font-mono mt-1.5 ${availability.color}`} style={{ fontSize: '11px', letterSpacing: '0.04em' }}>
                      <span className="inline-block h-1.5 w-1.5 rounded-full bg-current mr-1.5 animate-pulse" style={{ verticalAlign: 'middle' }} />
                      {availability.text}
                    </p>
                  )}
                  {/* Un seul billet affiché : pas de liste, la mention de rareté
                      se pose sous le prix d'appel. */}
                  {breakdownRounds.length === 1 && roundScarcityText(breakdownRounds[0]) && (
                    <p className="font-mono uppercase mt-2" style={{ fontSize: '9.5px', letterSpacing: '0.12em', color: 'var(--acc-f87171)' }}>
                      {roundScarcityText(breakdownRounds[0])}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => navigate(`${checkoutBase}/billets`, { state: { eventId } })}
                  className="shrink-0 grow sm:grow-0 font-mono font-bold uppercase focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  style={{ minHeight: 44, padding: '0 22px', background: '#E8192C', color: '#fff', border: 'none', borderRadius: 3, fontSize: '11px', cursor: 'pointer', letterSpacing: '0.10em', transition: 'transform 160ms cubic-bezier(0.23, 1, 0.32, 1)', WebkitTapHighlightColor: 'transparent' } as React.CSSProperties}
                  onMouseDown={(e) => (e.currentTarget.style.transform = 'scale(0.97)')}
                  onMouseUp={(e) => (e.currentTarget.style.transform = '')}
                  onMouseLeave={(e) => (e.currentTarget.style.transform = '')}
                  onTouchStart={(e) => (e.currentTarget.style.transform = 'scale(0.97)')}
                  onTouchEnd={(e) => (e.currentTarget.style.transform = '')}
                >
                  {tablesOnlyOffer ? t('event.bookTable') : t('event.bookNow')}
                </button>
              </div>
              {/* Les offres en vente, l'une sous l'autre, séparées par un simple
                  trait gris. Jamais de jauge de ventes ni de nombre de places :
                  la fiche ne dit la rareté que par la mention choisie dans
                  Rareté & FOMO (`ticketScarcityBadge`). */}
              {breakdownRounds.length > 1 && (
                <div className="mt-4" style={{ borderTop: OFFER_RULE }}>
                  {breakdownRounds.map((r, i) => {
                    const scarcity = roundScarcityText(r);
                    return (
                      <div key={r.id} style={{ padding: `12px 0 ${i === breakdownRounds.length - 1 ? 0 : 12}px`, borderTop: i > 0 ? OFFER_RULE : 'none' }}>
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono" style={{ fontSize: '11px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.04em' }}>
                            {r.name}
                            {isCommunityAudience(r.audience) && <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wider text-primary">{t('community.badge')}</span>}
                          </span>
                          <span className="font-mono font-bold shrink-0" style={{ fontSize: '12px', color: 'rgb(var(--ink))' }}>{r.price.toFixed(2)}€</span>
                        </div>
                        {/* Ce que le billet donne, en une ou deux lignes (200 caractères au plus). */}
                        {r.description && (
                          <p className="whitespace-pre-line [overflow-wrap:anywhere]" style={{ fontSize: '11.5px', lineHeight: 1.45, color: 'var(--tx-7a7a7e)', margin: '6px 0 0' }}>
                            {r.description}
                          </p>
                        )}
                        {scarcity && (
                          <p className="font-mono uppercase" style={{ fontSize: '9.5px', letterSpacing: '0.12em', color: 'var(--acc-f87171)', marginTop: 8 }}>
                            {scarcity}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}
          </section>
        )}

        {/* ── GUEST LIST GRATUITE ──
            Seule offre de la soirée (aucun billet ni table en vente) : sans ce
            bloc, une soirée qui n'ouvre qu'une liste invités n'aurait AUCUN
            point d'entrée sur sa page. C'est le cas d'un organisateur qui n'a
            pas encore branché Stripe — et il n'en a pas besoin : l'inscription
            est gratuite. Quand des billets sont en vente, le CTA « Réserver »
            mène déjà à la page billetterie, où la liste est proposée. */}
        {guestListOnly && (
          <section style={{ padding: '20px 20px 0' }}>
            <p className="section-label-ruled mb-3">{t('guestList.title')}</p>
            <div style={{ border: '1px solid rgba(249,115,22,0.28)', borderRadius: 4, padding: '18px 20px 20px', background: 'rgba(249,115,22,0.04)' }}>
              {/* Le « gratuit » est la valeur d'affiche de la soirée : il se lit
                  au barème de la date géante du bloc Infos, pas au barème d'un
                  sous-titre. Le badge boisson prend la place que le mot laisse
                  libre, et se replie tout seul sous lui quand la langue est
                  longue (« GRATUIT » + « BOISSON OFFERTE » ne tiennent pas sur
                  une ligne de téléphone) — d'où flex-wrap + un mot insécable. */}
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                <p className="font-display font-bold text-white shrink-0 whitespace-nowrap" style={{ fontSize: 'clamp(27px, 7.4vw, 38px)', letterSpacing: '-0.035em', lineHeight: 0.9 }}>
                  {t('guestList.free')}
                </p>
                {publicGuestList?.includes_drink && (
                  <span className="font-mono font-bold uppercase shrink-0" style={{ fontSize: '9.5px', color: 'var(--acc-f97316)', letterSpacing: '0.10em', border: '1px solid rgba(249,115,22,0.45)', borderRadius: 999, padding: '4px 10px', marginTop: 3, whiteSpace: 'nowrap' }}>
                    {t('guestList.drinkIncluded')}
                  </span>
                )}
              </div>

              {/* L'heure limite est une donnée, pas une fin de phrase : couple
                  label mono / valeur, alignés aux deux bords comme le tableau
                  d'infos juste en dessous. Avant, « Free entry before 01:00 »
                  se cassait n'importe où dans une colonne étranglée. */}
              {publicGuestList?.free_before_time && (
                <div className="flex items-baseline justify-between gap-4 mt-4 pt-3.5" style={{ borderTop: '1px solid rgba(249,115,22,0.16)' }}>
                  <span className="font-mono uppercase" style={{ fontSize: '10px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.12em', lineHeight: 1.5 }}>
                    {t('guestList.freeBefore')}
                  </span>
                  <span className="font-mono font-bold text-white shrink-0" style={{ fontSize: '16px', letterSpacing: '0.01em' }}>
                    {publicGuestList.free_before_time.substring(0, 5)}
                  </span>
                </div>
              )}

              {glScarcityLine && <div className="mt-3">{glScarcityLine}</div>}

              {/* CTA pleine largeur : « S'inscrire gratuitement » ne tient pas
                  dans la colonne résiduelle d'une ligne à deux colonnes — le
                  libellé se repliait dans une boîte de 44px de haut. minHeight
                  plutôt que height : si une traduction débordait un jour, le
                  bouton grandit au lieu de rogner son texte. */}
              <button
                onClick={() => navigate(`${checkoutBase}/billets`, { state: { eventId } })}
                className="w-full mt-5 flex items-center justify-center gap-2 font-mono font-bold uppercase focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                style={{ minHeight: 46, padding: '0 14px', background: 'var(--acc-f97316)', color: '#140A03', border: 'none', borderRadius: 3, fontSize: '11px', cursor: 'pointer', letterSpacing: '0.08em', lineHeight: 1.3, transition: 'transform 160ms cubic-bezier(0.23, 1, 0.32, 1)', WebkitTapHighlightColor: 'transparent' } as React.CSSProperties}
                onMouseDown={(e) => (e.currentTarget.style.transform = 'scale(0.98)')}
                onMouseUp={(e) => (e.currentTarget.style.transform = '')}
                onMouseLeave={(e) => (e.currentTarget.style.transform = '')}
                onTouchStart={(e) => (e.currentTarget.style.transform = 'scale(0.98)')}
                onTouchEnd={(e) => (e.currentTarget.style.transform = '')}
              >
                <UserCheck className="h-4 w-4 shrink-0" />
                <span>{t('guestList.register')}</span>
              </button>
            </div>
          </section>
        )}

        {/* Waitlist / coming-soon inline callout */}
        {(eventSalesStatus === 'coming_soon' || (eventSalesStatus === 'presale' && !hasPresaleAccess)) && event.waitlistEnabled && (
          <section style={{ padding: '20px 20px 0' }}>
            <div style={{ border: '1px solid rgb(var(--ink)/0.10)', borderRadius: 4, padding: '16px 20px', background: 'rgb(var(--ink)/0.02)' }}>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-mono uppercase mb-1" style={{ fontSize: '9px', color: 'var(--tx-5a5a5e)', letterSpacing: '0.14em' }}>
                    {eventSalesStatus === 'presale' ? t('event.presale') : t('event.ticketing')}
                  </p>
                  <p className="font-display font-bold text-white" style={{ fontSize: 'clamp(17px, 4vw, 22px)', letterSpacing: '-0.02em', lineHeight: 1.1 }}>
                    {eventSalesStatus === 'presale' ? t('event.privateSaleOpen') : t('event.comingSoon')}
                  </p>
                  {event.publicSaleStartAt && (
                    <p className="font-mono mt-1" style={{ fontSize: '11px', color: 'var(--tx-5a5a5e)', letterSpacing: '0.04em' }}>
                      {t('event.opensAt')} {formatInTimeZone(new Date(event.publicSaleStartAt), PARIS_TIMEZONE, 'dd MMM · HH:mm', { locale: getLocale() })}
                    </p>
                  )}
                </div>
                {/* Déjà inscrit : la carte le dit à la place de reproposer
                    l'inscription. Le bouton reste un lien vers la page liste
                    d'attente, il ne promet plus une action déjà faite. */}
                <button
                  onClick={() => setWaitlistOpen(true)}
                  className="shrink-0 font-mono font-semibold uppercase inline-flex items-center gap-2"
                  style={{ height: 40, padding: '0 16px', background: 'transparent', color: isOnWaitlist ? 'rgb(var(--ink))' : 'var(--tx-9a9a9a)', border: `1px solid ${isOnWaitlist ? 'rgb(var(--ink)/var(--ink-a28,0.28))' : 'rgb(var(--ink)/0.12)'}`, borderRadius: 3, fontSize: '10px', cursor: 'pointer', letterSpacing: '0.10em', transition: 'transform 160ms cubic-bezier(0.23, 1, 0.32, 1), border-color 160ms', WebkitTapHighlightColor: 'transparent' } as React.CSSProperties}
                  onMouseDown={(e) => (e.currentTarget.style.transform = 'scale(0.97)')}
                  onMouseUp={(e) => (e.currentTarget.style.transform = '')}
                  onMouseLeave={(e) => (e.currentTarget.style.transform = '')}
                  onTouchStart={(e) => (e.currentTarget.style.transform = 'scale(0.97)')}
                  onTouchEnd={(e) => (e.currentTarget.style.transform = '')}
                >
                  {isOnWaitlist ? (
                    <>
                      <UserCheck className="h-3 w-3 shrink-0" />
                      {t('waitlist.youAreOnWaitlist')}
                    </>
                  ) : (
                    t('waitlist.joinButton')
                  )}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ── INFO TABLE ── */}
        <FadeInView as="section" style={{ padding: 'clamp(32px, 5vw, 44px) 20px', borderBottom: '1px solid rgb(var(--ink)/0.07)' }}>
          <p className="section-label-ruled mb-6">{t('event.date') || 'Infos'}</p>

          {/* Compact details */}
          <div style={{ border: '1px solid rgb(var(--ink)/0.08)', borderRadius: '4px', padding: '0 16px' }}>
            {([
              // La date et les horaires sont en grand dans le héros ; ici, une
              // ligne courte pour qui lit la fiche d'un bout à l'autre. L'année
              // n'y figure que si la soirée n'est pas de l'année en cours.
              [t('event.whenLabel'), `${formatInTimeZone(startDate, tz, infoDatePattern, { locale: getLocale() })} · ${formatInTimeZone(startDate, tz, 'HH:mm')} → ${formatInTimeZone(new Date(event.endAt), tz, 'HH:mm')}`],
              // Lieu hors Yuno (soirée d'organisateur sans club) : son nom d'abord.
              !event.locationIsSecret && event.locationName && venue.id === primaryOrganizer?.user_id
                ? [t('event.venueName'), event.locationName]
                : null,
              // Une ligne d'adresse courte (rue, numéro, ville) : code postal et
              // pays restent dans l'itinéraire du bouton Maps. Une soirée secrète
              // montre une valeur sobre à la place de l'adresse.
              addressLine ? [t('event.address'), addressLine] : null,
              // La ville ne se répète pas quand l'adresse la porte déjà ; elle
              // reste seule pour un lieu secret ou sans adresse, afin que
              // l'invité sache où se rendre et que la soirée reste filtrable.
              venue.city && (event.locationIsSecret || !addressLine) ? [t('event.city'), venue.city] : null,
            ].filter(Boolean) as [string, string][]).map(([k, v], i, arr) => (
              <div
                key={k}
                className="flex items-start justify-between gap-3"
                style={{ padding: '11px 0', borderBottom: i < arr.length - 1 ? '1px solid rgb(var(--ink)/0.07)' : 'none' }}
              >
                <span className="font-mono flex-shrink-0" style={{ fontSize: '12px', color: 'var(--tx-5a5a5e)' }}>{k}</span>
                <span className="font-mono text-right" style={{ fontSize: '12px', color: 'rgb(var(--ink))', letterSpacing: '0.02em' }}>{v}</span>
              </div>
            ))}
            {!event.locationIsSecret && venue.address && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.address)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1 w-full my-4 font-mono text-[var(--tx-5a5a5e)] hover:text-white transition-colors"
                style={{ height: '38px', borderRadius: '4px', fontSize: '11px', letterSpacing: '0.08em', border: '1px solid rgb(var(--ink)/0.08)', background: 'transparent' }}
              >
                {t('affiliate.openInMaps')} →
              </a>
            )}
          </div>
        </FadeInView>

        {/* ── DJ LINE-UP ── (right below the event info — the line-up is the headline of a night) */}
        {(djs.length > 0 || guestArtists.length > 0) && (
          <FadeInView as="section" style={{ padding: 'clamp(32px, 5vw, 44px) 20px', borderBottom: '1px solid rgb(var(--ink)/0.07)' }}>
            <p className="section-label-ruled mb-6">Line-up</p>
            <div className="flex gap-6 overflow-x-auto pb-2 scrollbar-hide" style={{ margin: '0 -20px', padding: '0 20px' }}>
              {djs.map((dj) => {
                const djName = dj.stage_name || `${dj.first_name} ${dj.last_name}`;
                const genre = (dj.music_genres ?? [])[0];
                const followers = djFollowers[dj.id] ?? 0;
                // Social proof: genre + follower count under the name. Both optional —
                // a brand-new DJ shows just the name, no empty "0 followers" noise.
                const meta = [
                  genre || null,
                  followers > 0 ? `${formatCompactCount(followers, language)} ${t('djPublic.followers')}` : null,
                ].filter(Boolean).join(' · ');
                return (
                  <button
                    key={dj.id}
                    onClick={() => {
                      if (!(dj.handle || dj.slug)) return;
                      capturePosthog('event_lineup_opened', { event_id: event.id, target: 'dj' });
                      navigate(`/dj/${dj.handle || dj.slug}`);
                    }}
                    className="flex flex-col items-center gap-2 flex-shrink-0 active:opacity-70 transition-opacity"
                    style={{ width: 116 }}
                  >
                    <div className="overflow-hidden" style={{ width: 108, height: 108, borderRadius: 14, border: '1px solid rgb(var(--ink)/0.12)', background: 'var(--sf-191919)' }}>
                      {dj.profile_image_url
                        ? <img src={getOptimizedImageUrl(dj.profile_image_url, { width: 240 })} alt={djName} loading="lazy" className="w-full h-full object-cover object-top" />
                        : <div className="w-full h-full flex items-center justify-center"><Music className="h-9 w-9" style={{ color: 'var(--tx-5a5a5e)' }} /></div>
                      }
                    </div>
                    <p className="font-mono text-center leading-tight mt-1" style={{ fontSize: '13px', color: 'var(--tx-e5e5e5)', letterSpacing: '0.05em', textTransform: 'uppercase', maxWidth: 116 }}>
                      {djName}
                    </p>
                    {meta && (
                      <p className="font-mono text-center leading-tight" style={{ fontSize: '10px', color: 'var(--tx-7a7a7e)', letterSpacing: '0.04em', maxWidth: 116 }}>
                        {meta}
                      </p>
                    )}
                  </button>
                );
              })}

              {/* Artistes invités : mêmes vignettes, dans la même bande — pour
                  le public, un line-up est un line-up. La différence tient au
                  geste : un DJ Yuno ouvre sa page Yuno, un invité ouvre son
                  Instagram (nouvel onglet, lien non suivi par les moteurs). */}
              {guestArtists.map((artist) => {
                const inner = (
                  <>
                    {/* La note de musique est posée AU FOND et la photo par-dessus :
                        si l'URL ne charge pas, l'image s'efface et le repli est
                        déjà là. Sans ça, une photo morte affiche son texte
                        alternatif en travers de la vignette — et une photo
                        d'invité, saisie à la main, casse plus facilement que
                        celle d'un DJ qui tient son propre profil. */}
                    <div className="overflow-hidden relative flex items-center justify-center" style={{ width: 108, height: 108, borderRadius: 14, border: '1px solid rgb(var(--ink)/0.12)', background: 'var(--sf-191919)' }}>
                      <Music className="h-9 w-9" style={{ color: 'var(--tx-5a5a5e)' }} />
                      {artist.photoUrl && (
                        <img
                          src={getOptimizedImageUrl(artist.photoUrl, { width: 240 })}
                          alt={artist.name}
                          loading="lazy"
                          className="absolute inset-0 w-full h-full object-cover object-top"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      )}
                    </div>
                    <p className="font-mono text-center leading-tight mt-1" style={{ fontSize: '13px', color: 'var(--tx-e5e5e5)', letterSpacing: '0.05em', textTransform: 'uppercase', maxWidth: 116 }}>
                      {artist.name}
                    </p>
                    {artist.instagramHandle && (
                      <p className="font-mono text-center leading-tight" style={{ fontSize: '10px', color: 'var(--tx-7a7a7e)', letterSpacing: '0.04em', maxWidth: 116 }}>
                        @{artist.instagramHandle}
                      </p>
                    )}
                  </>
                );
                const box = 'flex flex-col items-center gap-2 flex-shrink-0';
                // Un artiste sans Instagram reste à l'affiche : il s'affiche,
                // il ne clique pas. Pas de lien mort, pas de vignette manquante.
                return artist.instagramUrl ? (
                  <a
                    key={artist.id}
                    href={artist.instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    onClick={() => { trackGuestArtistClick(artist.id); capturePosthog('event_lineup_opened', { event_id: event.id, target: 'artist' }); }}
                    className={`${box} active:opacity-70 transition-opacity`}
                    style={{ width: 116 }}
                  >
                    {inner}
                  </a>
                ) : (
                  <div key={artist.id} className={box} style={{ width: 116 }}>
                    {inner}
                  </div>
                );
              })}
            </div>
          </FadeInView>
        )}

        {/* ── ORGANIZER + VENUE ── */}
        {(eventOrganizers.length > 0 || venue) && (
          <FadeInView as="section" style={{ padding: 'clamp(32px, 5vw, 44px) 20px', borderBottom: '1px solid rgb(var(--ink)/0.07)' }}>
            <p className="section-label-ruled mb-6">
              {hostCount > 1 ? t('event.presentedBy') : primaryEntity === 'organizer' ? t('event.organizedBy') : t('event.venueLabel')}
            </p>
            {hostCount > 1 && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="font-mono" style={{ fontSize: '11px', color: 'var(--tx-9a9a9a)', letterSpacing: '0.04em' }}>
                  {t('event.coorgHint')}
                </p>
                <button
                  onClick={async () => {
                    const { data: { user } } = await supabase.auth.getUser();
                    if (!user) { requireAccount({ kind: 'follow_event_hosts', eventId: event!.id }); return; }
                    try {
                      await followEventHosts(event!.id);
                      setFollowingAllHosts(true);
                      void refetchFavorites?.();
                      setOrgFollowing(prev => Object.fromEntries([...Object.keys(prev), ...eventOrganizers.map(o => o.id)].map(k => [k, true])));
                      capturePosthog('event_hosts_followed', { event_id: event!.id, hosts: hostCount });
                      toast.success(t('event.followedAllHosts'));
                    } catch {
                      toast.error(t('common.error'));
                    }
                  }}
                  disabled={followingAllHosts}
                  className="inline-flex items-center gap-1.5 font-mono font-semibold tracking-[0.08em] uppercase"
                  style={{ fontSize: '10px', height: '30px', padding: '0 14px', borderRadius: '2px', border: '1px solid', borderColor: followingAllHosts ? 'rgba(232,25,44,0.4)' : 'var(--sf-2a2a2a)', background: followingAllHosts ? 'rgba(232,25,44,0.08)' : 'transparent', color: followingAllHosts ? '#E8192C' : 'var(--tx-e5e5e5)', cursor: followingAllHosts ? 'default' : 'pointer' }}
                >
                  <Bell className="h-3 w-3" strokeWidth={2} style={{ fill: followingAllHosts ? '#E8192C' : 'transparent' }} />
                  {followingAllHosts ? t('subscribe.active') : t('event.followAllHosts')}
                </button>
              </div>
            )}
            <div className="space-y-2">
              {/* Organizer cards */}
              {eventOrganizers.map((org) => {
                const isFollowingOrg = orgFollowing[org.id] || false;
                const toggleOrgFollow = async () => {
                  const { data: { user } } = await supabase.auth.getUser();
                  if (!user) { requireAccount({ kind: 'follow_organizer', organizerUserId: org.id, source: 'event_page' }); return; }
                  if (isFollowingOrg) {
                    await supabase.from('organizer_profile_followers').delete().eq('organizer_user_id', org.id).eq('user_id', user.id);
                  } else {
                    await supabase.from('organizer_profile_followers').insert({ organizer_user_id: org.id, user_id: user.id });
                  }
                  setOrgFollowing(prev => ({ ...prev, [org.id]: !isFollowingOrg }));
                  capturePosthog('follow_toggled', { target_type: 'organizer', following: !isFollowingOrg, source: 'event_page', ...marketProps({ organizerUserId: org.id }) });
                  setOrgFollowers(prev => ({ ...prev, [org.id]: (prev[org.id] || 0) + (isFollowingOrg ? -1 : 1) }));
                };
                return (
                  <div
                    key={org.id}
                    className="flex items-center justify-between"
                    style={{ border: '1px solid rgb(var(--ink)/0.12)', borderRadius: '4px', padding: '18px 20px', background: 'rgb(var(--ink)/0.02)' }}
                  >
                    <button onClick={() => org.slug && navigate(`/o/${org.slug}`)} className="flex items-center gap-3 min-w-0 flex-1 text-left hover:opacity-80 transition-opacity">
                      <div className="shrink-0 overflow-hidden" style={{ width: 52, height: 52, borderRadius: '12px', border: '1px solid rgb(var(--ink)/0.08)', background: 'var(--sf-191919)' }}>
                        {org.logo_url
                          ? <img src={getOptimizedImageUrl(org.logo_url, { width: 128, height: 128, resize: 'contain' })} alt={org.name} loading="lazy" className="w-full h-full object-contain" />
                          : <div className="w-full h-full flex items-center justify-center font-mono font-bold" style={{ fontSize: '11px', color: 'var(--tx-5a5a5e)' }}>{org.name.slice(0, 2).toUpperCase()}</div>
                        }
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-bold uppercase truncate" style={{ fontSize: 'clamp(14px, 2vw, 18px)', color: 'rgb(var(--ink))', letterSpacing: '-0.005em' }}>{org.name}</p>
                        <p className="font-mono mt-0.5" style={{ fontSize: '10px', color: 'var(--tx-5a5a5e)', letterSpacing: '0.06em' }}>
                          {orgFollowers[org.id] || 0} {t('event.followers')} · {orgEventsCount[org.id] || 0} {t('event.events')}
                        </p>
                      </div>
                      <span className="text-[var(--tx-5a5a5e)] text-sm shrink-0 ml-2">→</span>
                    </button>
                    <button
                      onClick={toggleOrgFollow}
                      className="shrink-0 inline-flex items-center gap-1.5 font-mono font-semibold tracking-[0.08em] uppercase transition-colors ml-3"
                      style={{ fontSize: '10px', height: '28px', padding: '0 12px', borderRadius: '2px', border: '1px solid', borderColor: isFollowingOrg ? 'rgba(232,25,44,0.4)' : 'var(--sf-2a2a2a)', background: isFollowingOrg ? 'rgba(232,25,44,0.08)' : 'transparent', color: isFollowingOrg ? '#E8192C' : 'var(--tx-9a9a9a)', cursor: 'pointer' }}
                    >
                      <Bell className="h-3 w-3" strokeWidth={2} style={{ fill: isFollowingOrg ? '#E8192C' : 'transparent' }} />
                      {isFollowingOrg ? t('subscribe.active') : t('subscribe.action')}
                    </button>
                  </div>
                );
              })}

              {/* Clubs co-hôtes (co-organisation) : carte compacte, suivi par favori. */}
              {cohostVenues.filter(cv => cv.id !== venue?.id).map((cv) => (
                <div key={cv.id} className="flex items-center" style={{ border: '1px solid rgb(var(--ink)/0.06)', borderRadius: '4px', padding: '12px 16px' }}>
                  <button onClick={() => navigate(`/club/${cv.slug || cv.id}`)} className="flex items-center gap-3 min-w-0 flex-1 hover:opacity-80 transition-opacity text-left">
                    <div className="shrink-0 overflow-hidden" style={{ width: 40, height: 40, borderRadius: '4px', border: '1px solid rgb(var(--ink)/0.08)', background: 'var(--sf-191919)' }}>
                      {cv.logo_url
                        ? <img src={getOptimizedImageUrl(cv.logo_url, { width: 96, height: 96, resize: 'contain' })} alt={cv.name} loading="lazy" className="w-full h-full object-contain" />
                        : <div className="w-full h-full flex items-center justify-center font-mono font-bold" style={{ fontSize: '11px', color: 'var(--tx-5a5a5e)' }}>{cv.name.slice(0, 2).toUpperCase()}</div>}
                    </div>
                    <p className="font-mono truncate" style={{ fontSize: '12.5px', color: 'var(--tx-e5e5e5)', letterSpacing: '0.06em', textTransform: 'uppercase', fontWeight: 600 }}>{cv.name}</p>
                  </button>
                  <button
                    onClick={() => toggleFavorite('club', cv.id, 'event_page')}
                    className="shrink-0 inline-flex items-center gap-1.5 font-mono font-semibold tracking-[0.08em] uppercase transition-colors ml-3"
                    style={{ fontSize: '10px', height: '28px', padding: '0 12px', borderRadius: '2px', border: '1px solid', borderColor: isFavorite('club', cv.id) ? 'rgba(232,25,44,0.4)' : 'var(--sf-2a2a2a)', background: isFavorite('club', cv.id) ? 'rgba(232,25,44,0.08)' : 'transparent', color: isFavorite('club', cv.id) ? '#E8192C' : 'var(--tx-9a9a9a)', cursor: 'pointer' }}
                  >
                    <Bell className="h-3 w-3" strokeWidth={2} style={{ fill: isFavorite('club', cv.id) ? '#E8192C' : 'transparent' }} />
                    {isFavorite('club', cv.id) ? t('subscribe.active') : t('subscribe.action')}
                  </button>
                </div>
              ))}

              {/* Venue card — secondary. Hidden when `venue` is just the organizer placeholder
                  (pure org event), otherwise it duplicates the organizer card above and links
                  to a non-existent /club/{organizerUserId}. Only real clubs render here. */}
              {venue.id !== primaryOrganizer?.user_id && (
              <div
                className="flex items-center"
                style={{ border: '1px solid rgb(var(--ink)/0.06)', borderRadius: '4px', padding: '12px 16px' }}
              >
                <button onClick={() => navigate(`/club/${venue.id}`)} className="flex items-center gap-3 min-w-0 flex-1 hover:opacity-80 transition-opacity text-left">
                  <div className="shrink-0 overflow-hidden" style={{ width: 48, height: 48, borderRadius: '4px', border: '1px solid rgb(var(--ink)/0.08)', background: 'var(--sf-191919)' }}>
                    {venue.logoUrl
                      ? <img src={getOptimizedImageUrl(venue.logoUrl, { width: 128, height: 128, resize: 'contain' })} alt={venue.name} loading="lazy" className="w-full h-full object-contain" />
                      : <div className="w-full h-full flex items-center justify-center font-mono font-bold" style={{ fontSize: '12px', color: 'var(--tx-5a5a5e)' }}>{venue.name.slice(0, 2).toUpperCase()}</div>
                    }
                  </div>
                  <div className="min-w-0 flex flex-col items-start">
                    <p className="font-mono truncate" style={{ fontSize: '13px', color: 'var(--tx-e5e5e5)', letterSpacing: '0.06em', textTransform: 'uppercase', fontWeight: 600 }}>{venue.name}</p>
                    <p className="font-mono mt-1" style={{ fontSize: '11px', color: 'var(--tx-5a5a5e)', letterSpacing: '0.04em' }}>{venueFollowers} {t('event.followers')}</p>
                    <p className="font-mono" style={{ fontSize: '11px', color: 'var(--tx-5a5a5e)', letterSpacing: '0.04em' }}>{venueEventsCount} {t('event.events')}</p>
                  </div>
                  <span className="text-[#3A3A3E] text-xs shrink-0 ml-2">→</span>
                </button>
                <button
                  onClick={() => toggleFavorite('club', venue.id, 'event_page')}
                  className="shrink-0 inline-flex items-center gap-1.5 font-mono font-semibold tracking-[0.08em] uppercase transition-colors ml-3"
                  style={{ fontSize: '10px', height: '28px', padding: '0 12px', borderRadius: '2px', border: '1px solid', borderColor: isFavorite('club', venue.id) ? 'rgba(232,25,44,0.4)' : 'var(--sf-2a2a2a)', background: isFavorite('club', venue.id) ? 'rgba(232,25,44,0.08)' : 'transparent', color: isFavorite('club', venue.id) ? '#E8192C' : 'var(--tx-9a9a9a)', cursor: 'pointer' }}
                >
                  <Bell className="h-3 w-3" strokeWidth={2} style={{ fill: isFavorite('club', venue.id) ? '#E8192C' : 'transparent' }} />
                  {isFavorite('club', venue.id) ? t('subscribe.active') : t('subscribe.action')}
                </button>
              </div>
              )}
            </div>
          </FadeInView>
        )}

        {/* Pas de section « RP » ici : une soirée Yuno est gérée en direct par le
            club / l'organisateur. Les agences RP la promeuvent via des liens trackés
            mais n'ont pas de présence affichée sur la page. */}

        {/* Boissons : pas de carte complète ici — un teaser éducatif suffit
            (commande dans l'app, presale après le billet, retrait sans file).
            L'achat vit sur /order/upsell et en Mode Live. */}
        {DRINKS_PILLAR_LIVE && venue && venue.id !== primaryOrganizer?.user_id && (
          <EventDrinksTeaser venueId={venue.id} />
        )}

        {/* ── DESCRIPTION ── */}
        {event.description && (
          <FadeInView as="section" style={{ padding: 'clamp(32px, 5vw, 44px) 20px', borderBottom: '1px solid rgb(var(--ink)/0.07)' }}>
            <p className="section-label-ruled mb-5">{t('event.about') || 'À propos'}</p>
            <div className="relative">
              {translatingDesc && (
                <div className="text-xs text-muted-foreground mb-2 animate-pulse">{t('event.translating')}</div>
              )}
              <p
                className={`whitespace-pre-line ${!showFullDescription ? 'line-clamp-6' : ''}`}
                style={{ fontSize: '14px', color: 'var(--tx-9a9a9a)', lineHeight: 1.65 }}
              >
                {translatedDescription || event.description}
              </p>
              {!showFullDescription && event.description.length > 200 && (
                <div className="absolute bottom-0 inset-x-0 h-14 pointer-events-none" style={{ background: 'linear-gradient(to top, var(--sf-0a0a0a), transparent)' }} />
              )}
            </div>
            {event.description.length > 200 && (
              <div className="flex justify-center pt-3">
                <button
                  onClick={() => setShowFullDescription(!showFullDescription)}
                  className="flex items-center gap-1.5 font-mono font-semibold tracking-[0.08em] uppercase transition-colors hover:text-white"
                  style={{ fontSize: '10px', color: 'var(--tx-5a5a5e)', background: 'transparent', border: 'none', cursor: 'pointer', padding: '6px 12px' }}
                >
                  {showFullDescription
                    ? <><ChevronUp className="h-3.5 w-3.5" />{t('event.showLess')}</>
                    : <>{t('event.showMore')}<ChevronDown className="h-3.5 w-3.5" /></>
                  }
                </button>
              </div>
            )}
          </FadeInView>
        )}

        {/* ── STATIC MAP ── */}
        {!event.locationIsSecret && venue.latitude && venue.longitude && venue.address && (
          <FadeInView as="section" style={{ padding: 'clamp(32px, 5vw, 44px) 20px' }}>
            <p className="section-label-ruled mb-5">{t('event.location')}</p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full overflow-hidden"
              style={{ border: '1px solid rgb(var(--ink)/0.08)', borderRadius: '4px' }}
            >
              {(() => {
                const staticUrl = getStaticMapUrl();
                return staticUrl ? (
                  <img src={staticUrl} alt={venue.address} className="w-full aspect-video object-cover" loading="lazy" />
                ) : (
                  <div className="w-full aspect-video flex items-center justify-center" style={{ background: 'rgb(var(--ink)/0.03)' }}>
                    <MapPin className="h-8 w-8" style={{ color: 'var(--tx-5a5a5e)' }} />
                  </div>
                );
              })()}
            </a>
          </FadeInView>
        )}

      </div>{/* end content */}
      </PublicPage>

      {/* ── STICKY CHECKOUT FOOTER (système actuel conservé) ── */}
      {(() => {
        if (eventSalesStatus === 'coming_soon' || (eventSalesStatus === 'presale' && !hasPresaleAccess)) {
          if (isOnWaitlist) {
            return (
              <StickyCheckoutFooter
                amount={0}
                label=""
                buttonText={t('waitlist.youAreOnWaitlist')}
                icon={<UserCheck className="h-4 w-4" />}
                // Barre d'état, pas d'appel à l'action : surface neutre, jamais
                // le rouge d'un achat. Elle reste tapable et mène à la page
                // liste d'attente (rang, désinscription) — une barre morte
                // laisse croire que l'écran a gelé.
                accentColor="#1F1F22"
                onClick={() => setWaitlistOpen(true)}
              />
            );
          }
          return (
            <StickyCheckoutFooter
              amount={0}
              label=""
              buttonText={eventSalesStatus === 'presale' ? t('waitlist.joinWaitlist') : t('waitlist.signUpForRelease')}
              icon={<Bell className="h-4 w-4" />}
              onClick={() => setWaitlistOpen(true)}
            />
          );
        }

        // Complet (billets ET tables) : la barre dit « SOLD OUT » au lieu du CTA.
        if (showSoldOutBadge && eventSalesStatus !== 'ended') return <SoldOutBar />;
        if (eventSalesStatus === 'sold_out') return null;

        if (canUserAccessSales && hasTicketsOrTables && minPrice > 0) {
          return (
            <BookNowBar
              label={tablesOnlyOffer ? t('event.bookTable') : t('event.bookNow')}
              fromAmount={minPrice}
              // La barre ancre le prix (c'est la ou est le revenu du club), mais
              // elle dit aussi qu'une entree gratuite existe : sans ce mot, un
              // visiteur qui ne fait que lire le bas de l'ecran croit que la
              // soiree est payante et repart. Sans billet, elle dit « table ».
              caption={guestListWithPaid
                ? t('event.freeEntryAlso')
                : tablesOnlyOffer ? t('event.minGuestsShort').replace('{n}', String(minTableCapacity)) : undefined}
              onClick={() => navigate(`${checkoutBase}/billets`, { state: { eventId } })}
            />
          );
        }

        // Rien de payant, mais une liste invités ouverte : elle mérite le même
        // CTA collant. C'est le seul chemin d'entrée d'une soirée en guest list
        // seule — celle d'un organisateur qui n'a pas branché Stripe, entre autres.
        if (canUserAccessSales && !hasTicketsOrTables && hasPublicGuestList) {
          return (
            <BookNowBar
              label={t('guestList.register')}
              icon={<UserCheck className="h-4 w-4" />}
              accentColor="#F97316"
              onClick={() => navigate(`${checkoutBase}/billets`, { state: { eventId } })}
            />
          );
        }
        return null;
      })()}

      {/* Private event — confirm before leaving (page isn't publicly accessible) */}
      {showLeavePrivate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-private-title"
          className="fixed inset-0 z-[100] flex items-center justify-center"
          style={{ padding: '24px', background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}
          onClick={() => setShowLeavePrivate(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 380,
              background: 'var(--sf-141414)',
              border: '1px solid rgb(var(--ink)/0.10)',
              borderRadius: '4px',
              padding: '28px 24px 24px',
              boxShadow: '0 24px 60px rgba(0,0,0,0.6)',
            }}
          >
            <div
              className="flex items-center justify-center mb-4"
              style={{ width: 44, height: 44, borderRadius: '50%', background: 'rgba(232,25,44,0.12)' }}
            >
              <AlertCircle className="h-5 w-5" style={{ color: '#E8192C' }} />
            </div>
            <h2
              id="leave-private-title"
              className="font-display text-white uppercase"
              style={{ fontSize: '22px', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1, marginBottom: '10px' }}
            >
              {t('event.leavePrivate.title')}
            </h2>
            <p style={{ fontSize: '14px', lineHeight: 1.5, color: 'rgb(var(--ink)/var(--ink-a65,0.65))', marginBottom: '22px' }}>
              {t('event.leavePrivate.body')}
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => { setShowLeavePrivate(false); navigate('/'); }}
                className="hover:opacity-90 transition-opacity"
                style={{ width: '100%', height: 46, borderRadius: '2px', background: '#E8192C', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '14px', fontWeight: 600 }}
              >
                {t('event.leavePrivate.confirm')}
              </button>
              <button
                onClick={() => setShowLeavePrivate(false)}
                className="hover:opacity-80 transition-opacity"
                style={{ width: '100%', height: 46, borderRadius: '2px', background: 'transparent', color: 'rgb(var(--ink))', border: '1px solid rgb(var(--ink)/0.15)', cursor: 'pointer', fontSize: '14px', fontWeight: 600 }}
              >
                {t('event.leavePrivate.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {eventId && event && (
        <WaitlistSheet
          eventId={eventId}
          eventTitle={event.title}
          open={waitlistOpen}
          onOpenChange={setWaitlistOpen}
          alreadyJoined={isOnWaitlist}
          onJoined={() => {
            setIsOnWaitlist(true);
            queryClient.invalidateQueries({ queryKey: ['event-details', eventId] });
          }}
        />
      )}
    </div>
  );
}

/** Bande d'aperçu du pro, en tête de la page publique d'une soirée. Un client
 *  ne la voit jamais : un brouillon ne lui est pas lisible (RLS), et `?preview=1`
 *  ne sort que du bouton « Aperçu » de la Console. */
function ProPreviewStrip({ draft, t }: { draft: boolean; t: (k: string) => string }) {
  return (
    <div
      className="flex items-center justify-center gap-2 px-4 text-center"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 9px)',
        paddingBottom: 9,
        background: 'rgba(232,25,44,0.10)',
        borderBottom: '1px solid rgba(232,25,44,0.30)',
        fontSize: 12,
        lineHeight: 1.35,
        color: 'rgba(255,255,255,0.72)',
      }}
    >
      <Eye className="h-3.5 w-3.5 flex-shrink-0" style={{ color: '#E8192C' }} />
      <span>
        <span style={{ color: '#E8192C', fontWeight: 600 }}>{t('event.proPreview.label')}</span>
        {' · '}
        {t(draft ? 'event.proPreview.draft' : 'event.proPreview.live')}
      </span>
    </div>
  );
}
