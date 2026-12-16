import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { uniqueChannel } from '@/lib/realtime';
import type { Tables } from '@/integrations/supabase/types';
import { retrySupabaseAction } from '@/utils/retryAction';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { useLanguage } from '@/contexts/LanguageContext';
import { useStaffIdentity } from '@/hooks/useStaffIdentity';
import { StaffOnboardingGate } from '@/components/staff/StaffOnboardingGate';
import { StaffNightPanel } from '@/components/staff/StaffNightPanel';
import { QrCode, CheckCircle, XCircle, User, Ticket, Wine, Camera, RefreshCw, Users, Ban, AlertTriangle, Clock, Search, ShieldAlert, UserX, X, Crown, ClipboardList, Loader2 } from 'lucide-react';
import { DoorSearchPanel } from '@/components/bouncer/DoorSearchPanel';
import { nowInParis } from '@/lib/timezone';
import { validateTicketEntry, validateTableReservation, validateGuestListEntry, computeLateness, drinkCutoffOf, entryHeadcount, ticketPlaceFromQr, wholeTicketDoorState, wholeTableDoorState, tableDoorProgress } from '@/lib/scan/rules';
import {
  enterNextTableGuest, enterTableGuest, findTableGuestByQr, tableGuestsEnteredByMeJustNow, tableGuestsOf,
  type EnteredTableGuest,
} from '@/lib/scan/tableDoor';
import { tableGuestDoorName } from '@/lib/tableGuests';
import { resolveDoorEventIds } from '@/lib/scan/doorEvents';
import {
  doorRefusalKey, enterNextPlace, type EnteredPlace, fetchDoorRefundPreview,
  refundAtDoor, ticketPlacesOf, type DoorRefundPreview,
} from '@/lib/scan/doorRefund';
import type { DoorScope } from '@/lib/scan/types';
import { useOfflineScanning } from '@/hooks/useOfflineScanning';
import { IncidentQuickReport } from '@/components/bouncer/IncidentQuickReport';
import { OfflinePill } from '@/components/pro/OfflinePill';
import { SyncQueueDrawer } from '@/components/pro/SyncQueueDrawer';
import { isProApp } from '@/lib/native';
import { ArrowRight, CloudOff, Download } from 'lucide-react';
import { PublicPage } from '@/components/PublicPage';
import { StaffHeader } from '@/components/staff/StaffHeader';


import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { format } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';
import { Scanner } from '@/lib/qrScanner';
import { classifyCameraError } from '@/lib/cameraPermission';
import { CameraPermissionNotice } from '@/components/pro/CameraPermissionNotice';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TopClientDialog } from '@/components/bouncer/TopClientDialog';
import { ScanOverlay } from '@/components/bouncer/ScanOverlay';
import { calcStripeFee } from '@/utils/fees';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { ticketDisplayName } from '@/lib/ticketGroups';

interface TopClientInfo {
  rank: number;
  firstName: string | null;
  lastName: string | null;
  totalSpent: number;
  ticketCount: number;
  orderCount: number;
  tableCount: number;
  tier: string;
  firstVisit: string | null;
  lastVisit: string | null;
  favoriteDrinkCategory: string | null;
}

interface ScannedTicket {
  id: string;
  /** QR nominatif (un ami nommé à l'achat) : l'annuler ne rembourse que SA place. */
  attendeeId?: string;
  userEmail: string;
  fullName?: string;
  quantity: number;
  /** Personnes que CE QR fait entrer (1 pour un QR nominatif) : le nombre de boissons offertes à remettre. */
  headcount?: number;
  /** QR nominatif d'une commande de plusieurs personnes : « Billet k sur N ». */
  placeOf?: { index: number; total: number };
  /** QR du billet entier : places encore dehors après la personne qui vient d'entrer. */
  wholeLeft?: number;
  /** Acheteur de la commande (nommé sous la place ou le QR de groupe). */
  buyerName?: string;
  eventTitle: string;
  roundName: string;
  status: string;
  entryScanned: boolean;
  entryScannedAt: string | null;
  includesDrink: boolean;
  drinkRedeemed: boolean;
  drinkName: string | null;
  totalPrice?: number;
  serviceFee?: number;
  userId?: string;
  entryDeadline?: string;
  /** Heure limite de la boisson offerte (HH:MM), quand le tarif en fixe une. */
  drinkCutoff?: string;
}

/**
 * Forme de la jointure `guest_list_entries → guest_lists → events` telle que le
 * scan de porte la demande. PostgREST ne type pas les jointures imbriquées, et
 * le périmètre de la porte (club OU organisateur) se lit ici : autant l'écrire
 * une fois plutôt que de caster à chaque accès.
 */
/** Jointures `table_zones(name)` / `table_packs(name, arrival_deadline)` d'une résa. */
type ZoneJoin = { name?: string | null } | null;
type PackJoin = { name?: string | null; arrival_deadline?: string | null } | null;

/** Colonnes lues dans `venue_customers` pour le cache des meilleurs clients. */
type TopClientRow = Pick<Tables<'venue_customers'>,
  'user_id' | 'first_name' | 'last_name' | 'total_spent' | 'ticket_count' | 'order_count'
  | 'table_count' | 'first_visit_at' | 'last_visit_at' | 'favorite_drink_category'>;

interface GuestListJoin {
  event_id: string;
  free_before_time: string | null;
  entry_deadline: string | null;
  includes_drink: boolean | null;
  venue_id: string | null;
  events: {
    title: string;
    venue_id: string | null;
    partner_venue_id: string | null;
    organizer_user_id: string | null;
    partner_organizer_id: string | null;
    start_at: string;
  };
}

interface ScannedVipReservation {
  id: string;
  userEmail: string;
  fullName: string;
  guestCount: number;
  eventTitle: string;
  zoneName: string;
  packName: string;
  arrivalDeadline: string | null;
  status: string;
  deposit: number;
  totalPrice: number;
  entryScanned: boolean;
  entryScannedAt: string | null;
  /** QR de la réservation : personnes de la table entrées sur le total (une par scan). */
  tableProgress?: { entered: number; total: number; full: boolean };
  /** Ticket d'un invité : à quelle table il appartient (« Table de Thomas · 1 / 5 entrés »). */
  tableOf?: string;
}

// ─── Yuno Design Tokens ───────────────────────────────────────────────────────
const RED      = '#E8192C';
const POS      = '#34D399';
const T1       = 'rgba(255,255,255,0.96)';
const T2       = 'rgba(255,255,255,0.58)';
const T3       = 'rgba(255,255,255,0.36)';
const C_FAINT  = 'rgba(255,255,255,0.06)';
const BORDER   = 'rgba(255,255,255,0.085)';
const F_BORDER = 'rgba(255,255,255,0.055)';
const CARD_BG  = 'linear-gradient(180deg,rgba(255,255,255,.045) 0%,rgba(255,255,255,.008) 100%),#0a0a0c';
const INNER_BG = 'rgba(255,255,255,0.032)';
const CARD_SHADOW = '0 1px 0 rgba(255,255,255,.05) inset,0 18px 40px -28px rgba(0,0,0,.9)';

const mainCard: React.CSSProperties = {
  background: CARD_BG,
  border: `1px solid ${BORDER}`,
  borderRadius: 18,
  boxShadow: CARD_SHADOW,
  padding: 18,
  overflow: 'hidden',
  position: 'relative',
};

const REFUND_REASONS = {
  intoxication: { fr: 'Ivresse', en: 'Intoxication', es: 'Intoxicación' },
  behavior: { fr: 'Comportement inapproprié', en: 'Inappropriate behavior', es: 'Comportamiento inapropiado' },
  documents: { fr: 'Documents non valides', en: 'Invalid documents', es: 'Documentos no válidos' },
  minor: { fr: 'Mineur', en: 'Minor', es: 'Menor de edad' },
  dress_code: { fr: 'Dress code non respecté', en: 'Dress code violation', es: 'Incumplimiento del código de vestimenta' },
  capacity: { fr: 'Capacité maximale atteinte', en: 'Maximum capacity reached', es: 'Capacidad máxima alcanzada' },
  other: { fr: 'Autre', en: 'Other', es: 'Otro' },
};

/**
 * Budget du chemin EN LIGNE d'un scan quand le téléphone peut trancher seul
 * (Yuno Pro, liste de la soirée téléchargée). Un scan en ligne prend 0,2 à
 * 0,6 s depuis le 27/10 (recherches en parallèle, accès aux places en une
 * passe) ; au-delà de 1,5 s, le réseau du club traîne et la liste du téléphone
 * répond — c'est ce que font les scanners de porte pro (Shotgun Scan,
 * CodeREADr) : la porte n'attend jamais le réseau. Mêmes règles, scan mis en
 * file et rejoué au retour du réseau. Une réponse qui arrive quand même côté
 * serveur n'entre pas deux fois : la synchro voit l'entrée et la classe en
 * « déjà scanné » dans la file, jamais une seconde entrée.
 */
const SCAN_ONLINE_BUDGET_MS = 1_500;
/** Après un scan tombé en panne réseau, les suivants partent hors ligne pendant ce délai. */
const WEAK_NETWORK_MS = 45_000;

/** Signal annulé après `ms` (AbortSignal.timeout n'existe pas sur les iOS anciens). */
function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

/** Erreur de RÉSEAU (coupure, délai dépassé), par opposition à un refus de la base. */
function isNetworkError(error: unknown): boolean {
  const e = error as { name?: string; code?: string; message?: string } | null;
  if (!e) return false;
  if (e.name === 'AbortError' || e.name === 'TypeError') return true;
  if (e.code) return false;
  return /fetch|network|abort|timeout|load failed|connection/i.test(e.message ?? '');
}

export default function Bouncer() {
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const { venueId, organizerUserId, doorEventIds: namedDoorEventIds, loading: venueLoading } = useStaffIdentity();
  /**
   * Périmètre de cette porte, ses DEUX faces à la fois : le club qui l'emploie
   * et l'organisateur qui l'a recrutée. Écraser la seconde dès qu'un club
   * existait faisait refuser toute une soirée org-led à un videur qui portait
   * encore le `venue_id` d'un ancien poste — alors que la base lui donnait bien
   * les droits de porte (`is_event_door_staff`).
   */
  const doorScope = useMemo<DoorScope>(
    () => ({ venueId: venueId ?? null, organizerUserId: organizerUserId ?? null, eventIds: namedDoorEventIds }),
    [venueId, organizerUserId, namedDoorEventIds],
  );
  const hasDoorScope = !!doorScope.venueId || !!doorScope.organizerUserId || namedDoorEventIds.length > 0;
  
  const [activeTab, setActiveTab] = useState<'entry' | 'search' | 'cancel' | 'client'>('entry');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  /**
   * Onglets de la porte. « Client » (avertir / bannir) est une surface de CLUB :
   * elle interroge `venue_customers` et n'écrit que dans le périmètre d'un
   * lieu. Sur une soirée d'organisateur sans club, sa recherche sortait en
   * silence dès la première ligne (`if (!venueId) return`) — un champ qui ne
   * répond jamais, sans message, à la porte. On ne montre pas un outil qui ne
   * peut pas fonctionner.
   */
  const TABS = useMemo(() => {
    const base = [
      { key: 'entry', icon: CheckCircle, label: t('bouncer.entry') },
      { key: 'search', icon: ClipboardList, label: t('bouncer.listTab') },
      { key: 'cancel', icon: Ban, label: t('bouncer.cancelTab') },
    ] as const;
    return venueId
      ? [...base, { key: 'client', icon: Search, label: t('bouncer.clientTab') } as const]
      : base;
  }, [venueId, t]);

  // Un onglet qui disparaît (perte du périmètre club) ne doit pas laisser la
  // page sur un contenu mort.
  useEffect(() => {
    if (!TABS.some((tab) => tab.key === activeTab)) setActiveTab('entry');
  }, [TABS, activeTab]);
  const [scanning, setScanning] = useState(false);
  const [scannedTicket, setScannedTicketState] = useState<ScannedTicket | null>(null);
  /**
   * Miroir synchrone de `scannedTicket`, comme `scanResultRef` : l'entrée par
   * la liste lit la carte du billet (boisson offerte) dès que
   * `onScanSuccess` a rendu la main, avant de l'effacer. L'état React, lui,
   * est encore périmé dans la closure de `handleDoorPick`.
   */
  const scannedTicketRef = useRef<ScannedTicket | null>(null);
  const setScannedTicket = useCallback(
    (v: ScannedTicket | null | ((prev: ScannedTicket | null) => ScannedTicket | null)) => {
      const next = typeof v === 'function' ? v(scannedTicketRef.current) : v;
      scannedTicketRef.current = next;
      setScannedTicketState(next);
    },
    [],
  );
  /**
   * Ce que la porte doit encore faire pour une personne entrée PAR LA LISTE :
   * la carte de verdict s'efface (la ligne passe au vert), mais la boisson
   * offerte à remettre (ou plus après son heure) reste
   * affichée au-dessus de la liste jusqu'au nom suivant.
   */
  const [doorPickNotice, setDoorPickNotice] = useState<{
    name: string | null;
    headcount: number;
    includesDrink: boolean;
    drinkCutoff?: string;
    drinkTooLate: boolean;
  } | null>(null);
  /** QR entré APRÈS coup (hors créneau accepté) : la ligne de la liste passe au vert. */
  const [doorEnteredQr, setDoorEnteredQr] = useState<{ qr: string; at: number } | null>(null);
  // Le rappel ne survit pas à un changement d'onglet : revenir sur la liste
  // plus tard ne doit pas montrer la boisson d'une personne déjà loin.
  useEffect(() => {
    if (activeTab !== 'search') setDoorPickNotice(null);
  }, [activeTab]);
  const [scannedVipReservation, setScannedVipReservation] = useState<ScannedVipReservation | null>(null);
  type ScanOutcome = 'success' | 'error' | 'already' | 'vip_success' | 'cancel_ready' | null;
  const [scanResult, setScanResultState] = useState<ScanOutcome>(null);
  /**
   * Miroir synchrone de `scanResult`. L'entrée manuelle (recherche par nom) doit
   * connaître le verdict dès que `onScanSuccess` a rendu la main, or l'état
   * React n'est pas encore relu à cet instant. Le setter est enveloppé pour que
   * les ~22 sites d'appel existants alimentent le ref sans être touchés.
   */
  const scanResultRef = useRef<ScanOutcome>(null);
  const setScanResult = useCallback((v: ScanOutcome) => {
    scanResultRef.current = v;
    setScanResultState(v);
  }, []);
  const [errorMessage, setErrorMessage] = useState('');
  const [stats, setStats] = useState({ scanned: 0, total: 0 });
  const [isRequestingCamera, setIsRequestingCamera] = useState(false);
  const [cameraIssue, setCameraIssue] = useState<'denied' | 'unavailable' | null>(null);
  const [scannerKey, setScannerKey] = useState(0);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  
  // New states for refund reason and ban
  const [refundReason, setRefundReason] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [banCustomer, setBanCustomer] = useState(false);
  
  // Top client detection
  const [showTopClientDialog, setShowTopClientDialog] = useState(false);
  const [topClientInfo, setTopClientInfo] = useState<TopClientInfo | null>(null);
  const [pendingTicketHolderName, setPendingTicketHolderName] = useState<string | undefined>(undefined);
  
  // Scan overlay
  const [overlayResult, setOverlayResult] = useState<'success' | 'error' | 'already' | 'vip_success' | null>(null);
  const [overlayName, setOverlayName] = useState<string | undefined>(undefined);
  const [overlayOffline, setOverlayOffline] = useState(false);

  // ── Mode scan rapide (onglet Entrée) : plein écran, caméra jamais démontée ──
  const [rapidMode, setRapidMode] = useState(false);
  /** Miroir de `rapidMode` lisible depuis les closures (onScanSuccess, onScan) — toujours mis à jour AVANT le setState. */
  const rapidModeRef = useRef(false);
  /** Porte de frame : tant qu'un scan est en cours de traitement, les frames suivantes sont ignorées. */
  const processingRef = useRef(false);
  /**
   * QR lu, verdict pas encore arrivé (lecture en base, 0,5 à 2 s sur le réseau
   * d'un club) : l'écran le DIT tout de suite. Sans ça, le bip partait et le
   * viseur restait figé jusqu'à la carte — le videur croyait que rien n'était lu.
   */
  const [rapidChecking, setRapidChecking] = useState(false);

  /**
   * Contexte affiché sous un refus, pour que le videur puisse l'expliquer au
   * client au lieu de lire un motif nu. Volontairement distinct de
   * `scannedTicket` : ce dernier déclenche les actions (annuler, rembourser,
   * avertir, accepter hors délai), qui n'ont aucun sens sur une entrée refusée.
   */
  type DeniedContext = { name?: string | null; eventTitle?: string | null };
  const [deniedContext, setDeniedContext] = useState<DeniedContext | null>(null);

  // Scan offline (app Yuno Pro) : manifeste local + file de rejeu.
  const [offlineEventId, setOfflineEventId] = useState<string | null>(null);
  // Soirées que CETTE porte tient en ce moment (en cours, sinon celle du jour).
  // Un QR d'une autre soirée — jeudi dernier, samedi prochain — est refusé en
  // ligne comme il l'est déjà hors ligne par le manifeste.
  const [doorEventIds, setDoorEventIds] = useState<string[]>([]);
  const doorEventIdsRef = useRef<string[]>([]);
  // Lectures du compteur qui se croisent : seule la plus récente écrit.
  const statsSeqRef = useRef(0);
  // Flux classique : les frames suivantes du même QR arrivent avant que la
  // caméra ne soit démontée — un seul traitement à la fois.
  const classicLockRef = useRef(false);
  /**
   * Billet HORS CRÉNEAU scanné mais PAS encore consommé : le videur décide
   * (Accepter = l'entrée est validée maintenant ; Refuser = remboursement).
   * Avant, le billet était consommé dès le scan, et « Refuser + rembourser »
   * échouait toujours (staff-cancel refuse un billet déjà scanné).
   */
  /** `places` : QR du billet entier d'un billet à places nominatives — accepter fait entrer les places libres. */
  const pendingLateRef = useRef<{ kind: 'ticket_attendee' | 'ticket'; id: string; qr: string; places?: boolean } | null>(null);
  const [lateDecisionBusy, setLateDecisionBusy] = useState(false);
  /**
   * Hors créneau, en DEUX temps (décision de Paul, 19/10) : d'abord « laisser
   * entrer » ou « refuser » ; refusé, ensuite « rembourser » ou « ne pas
   * rembourser ». Le montant affiché vient de staff-cancel (aperçu).
   */
  const [lateStep, setLateStep] = useState<'decide' | 'refund'>('decide');
  const [refundPreview, setRefundPreview] = useState<DoorRefundPreview | null>(null);
  const [refundPreviewLoading, setRefundPreviewLoading] = useState(false);
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const offline = useOfflineScanning(offlineEventId, doorScope);
  /** Jusqu'à quand les scans partent directement hors ligne (réseau qui vient de lâcher). */
  const weakNetworkUntilRef = useRef(0);
  
  // Cached top clients
  const [topClientsCache, setTopClientsCache] = useState<TopClientRow[] | null>(null);
  const [topClientsCacheTime, setTopClientsCacheTime] = useState(0);

  // Free drink mode
  // Pilier boissons en pause (src/lib/drinksPillar.ts) : le videur voit TOUJOURS la
  // boisson offerte au scan, plus jamais le chemin « crédit à montrer au bar ».
  const [freeDrinkMode, setFreeDrinkMode] = useState<'credits' | 'bouncer_notify'>(DRINKS_PILLAR_LIVE ? 'credits' : 'bouncer_notify');

  // Warn / flag a customer (warning incident, no ticket cancel)
  type FlagTarget = { userId?: string | null; email: string; name?: string };
  const [warnDialogOpen, setWarnDialogOpen] = useState(false);
  const [warnTarget, setWarnTarget] = useState<FlagTarget | null>(null);
  const [warnReason, setWarnReason] = useState('');
  const [warnCustom, setWarnCustom] = useState('');
  const [warnProcessing, setWarnProcessing] = useState(false);

  // Ban a customer by account/email from the client search panel
  const [banDialogOpen, setBanDialogOpen] = useState(false);
  const [banTarget, setBanTarget] = useState<FlagTarget | null>(null);
  const [banReasonClient, setBanReasonClient] = useState('');
  const [banCustomReason, setBanCustomReason] = useState('');
  const [banProcessing, setBanProcessing] = useState(false);

  // Client search (warn/ban without scanning a ticket — walk-ins, known troublemakers)
  const [clientQuery, setClientQuery] = useState('');
  const [clientResults, setClientResults] = useState<Array<{ id: string; user_id: string | null; email: string; first_name: string | null; last_name: string | null; is_banned: boolean }>>([]);
  const [clientSearching, setClientSearching] = useState(false);
  const [clientSearched, setClientSearched] = useState(false);

  const dateLocale = language === 'fr' ? fr : language === 'es' ? es : enUS;

  // Préférence système « réduire les animations » : pilule et défilement s'y plient.
  const reducedMotion = useReducedMotion();

  /**
   * À l'arrivée d'un résultat, le bloc caméra se démonte et le contenu se
   * replie : le videur, resté scrollé au niveau de l'ancien viseur, verrait la
   * carte résultat sous la ligne de flottaison (critique pour le flux Annuler,
   * dont les actions vivent dans cette carte). On ramène la carte dans le
   * viewport dès que `scanResult` passe non-null.
   */
  const resultCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // `rapidMode` dans les deps : à la sortie du mode rapide vers le flux
    // classique (« Gérer le retard »), scanResult est déjà non-null — c'est le
    // basculement de rapidMode qui doit déclencher le défilement.
    if (!scanResult || rapidMode) return;
    // Onglet Liste : on enchaîne les invités depuis le champ de recherche.
    // Faire défiler vers la carte de résultat à chaque nom obligerait à
    // remonter entre chaque personne, au milieu d'une file.
    if (activeTabRef.current === 'search') return;
    resultCardRef.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [scanResult, rapidMode, reducedMotion]);

  /**
   * Scan suivant en mode rapide : on efface le résultat affiché, la caméra
   * n'a jamais cessé de tourner (`scanning` reste true tout du long).
   */
  const advanceRapid = useCallback(() => {
    setRapidChecking(false);
    setScannedTicket(null);
    setScannedVipReservation(null);
    setScanResult(null);
    setErrorMessage('');
    setDeniedContext(null);
    setOverlayResult(null);
    // Statut top client : consommé par la carte rapide, à purger entre deux
    // scans sinon le bandeau or s'affiche pour le client suivant.
    setTopClientInfo(null);
    setPendingTicketHolderName(undefined);
    // Hors créneau non tranché : passer au client suivant n'écrit rien.
    pendingLateRef.current = null;
    setLateStep('decide');
    processingRef.current = false;
  }, [setScannedTicket, setScanResult]);

  /** Sortie du mode rapide : caméra coupée, tout l'état de scan remis à zéro. */
  const closeRapid = () => {
    rapidModeRef.current = false;
    setRapidMode(false);
    setScannedTicket(null);
    setScannedVipReservation(null);
    setScanResult(null);
    setErrorMessage('');
    setDeniedContext(null);
    setRefundReason('');
    setCustomReason('');
    setBanCustomer(false);
    setTopClientInfo(null);
    setPendingTicketHolderName(undefined);
    setOverlayResult(null);
    setScanning(false);
    setCameraIssue(null);
    processingRef.current = false;
    setRapidChecking(false);
  };

  // Filet : une vérification ne dure jamais 20 s (le réseau a 7 s, puis la
  // liste hors ligne répond). Si un chemin oubliait de rendre un verdict, la
  // porte se réarme seule au lieu de rester bloquée sur « Vérification ».
  useEffect(() => {
    if (!rapidMode || !rapidChecking || scanResult) return;
    const timer = setTimeout(advanceRapid, 20000);
    return () => clearTimeout(timer);
  }, [rapidMode, rapidChecking, scanResult, advanceRapid]);

  // Verrou du scroll du body tant que la couche plein écran est montée.
  useEffect(() => {
    if (!rapidMode) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [rapidMode]);

  // Vibration du feedback en mode rapide (le ScanOverlay classique n'y est
  // pas monté) : mêmes motifs que lui.
  useEffect(() => {
    if (!rapidMode || !scanResult) return;
    if (!('vibrate' in navigator)) return;
    if (scanResult === 'success' || scanResult === 'vip_success') {
      navigator.vibrate([100, 50, 100]);
    } else if (scanResult === 'error') {
      navigator.vibrate([300, 100, 300]);
    } else if (scanResult === 'already') {
      navigator.vibrate([500]);
    }
  }, [rapidMode, scanResult]);

  // Auto-avance 10 s : TOUT verdict non touché finit par s'effacer (un videur
  // occupé ne doit jamais retrouver un écran figé qui bloque la file). Le
  // bouton « Client suivant » avance immédiatement (cleanup = timer coupé). Seule
  // exception : le hors créneau — « Gérer le retard » est une décision
  // (laisser entrer, ou refuser puis rembourser ou non), elle attend un humain.
  useEffect(() => {
    if (!rapidMode || !scanResult) return;
    const isLateCase = scanResult === 'success' &&
      !!scannedTicket?.entryDeadline &&
      computeLateness(scannedTicket.entryDeadline, nowInParis()).isPast;
    if (isLateCase) return;
    const timer = setTimeout(advanceRapid, 10000);
    return () => clearTimeout(timer);
  }, [rapidMode, scanResult, scannedTicket, advanceRapid]);

  // Onglet Annuler : le montant EXACT rendu (place seule ou commande), lu chez
  // staff-cancel avant le clic — jamais recalculé ici.
  const cancelTargetKey = scanResult === 'cancel_ready' && scannedTicket
    ? (scannedTicket.attendeeId ? `ticket_attendee:${scannedTicket.attendeeId}` : `ticket:${scannedTicket.id}`)
    : null;
  useEffect(() => {
    if (!cancelTargetKey) return;
    const [kind, id] = cancelTargetKey.split(':') as ['ticket_attendee' | 'ticket', string];
    let alive = true;
    setRefundPreview(null);
    setRefundPreviewLoading(true);
    void fetchDoorRefundPreview({ kind, id }).then(preview => {
      if (!alive) return;
      setRefundPreview(preview);
      setRefundPreviewLoading(false);
    });
    return () => { alive = false; };
  }, [cancelTargetKey]);

  useEffect(() => {
    if (hasDoorScope) {
      fetchStats();
      // La prise de poste vit dans StaffNightPanel (rituel d'ouverture la nuit,
      // silencieuse en journée).
    }
    // La conso offerte est un réglage de CLUB : une soirée org-led n'en a pas.
    if (venueId) {
      supabase.from('venues').select('free_drink_mode').eq('id', venueId).single().then(({ data }) => {
        if (data && DRINKS_PILLAR_LIVE) setFreeDrinkMode((data.free_drink_mode as 'credits' | 'bouncer_notify' | null) || 'credits');
      });
    }

    return () => {
      stopScanning();
    };
  }, [venueId, hasDoorScope, doorScope.organizerUserId]);

  // Compteur partagé entre toutes les portes : chaque entrée validée sur un
  // AUTRE téléphone (billet, guest list, table) le fait avancer ici. Filtré
  // sur les soirées de la porte, valable pour un club comme pour un
  // organisateur. Rythme borné (1 lecture / 1,5 s au plus) : un debounce se
  // faisait repousser sans fin au rush, le compteur restait figé.
  const fetchStatsRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (doorEventIds.length === 0) return;
    const inFilter = `event_id=in.(${doorEventIds.join(',')})`;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = 0;
    const bump = (payload: { new: Record<string, unknown> }) => {
      if (!payload.new?.entry_scanned) return;
      const wait = Math.max(0, 1500 - (Date.now() - last));
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        fetchStatsRef.current();
      }, wait);
    };
    const channel = supabase
      .channel(uniqueChannel('door-entries'))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tickets', filter: inFilter }, bump)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'table_reservations', filter: inFilter }, bump)
      // Pas de colonne soirée sur les entrées : la RLS borne déjà aux listes de la porte.
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'guest_list_entries' }, bump)
      .subscribe(status => {
        // (Re)connexion après écran verrouillé / sous-sol : on rattrape.
        if (status === 'SUBSCRIBED') fetchStatsRef.current();
      });

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [doorEventIds]);

  /** Id du videur connecté, lu dans la session locale (aucun aller-retour réseau). */
  const myUserId = async (): Promise<string | null> => {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  };

  /** Le QR appartient-il à une soirée que cette porte ne tient pas ce soir ? */
  const isOtherNight = (eventId: string | null | undefined): boolean => {
    const ids = doorEventIdsRef.current;
    return ids.length > 0 && !!eventId && !ids.includes(eventId);
  };

  /**
   * L'écriture a rendu 0 ligne : un collègue est passé avant… ou c'est NOTRE
   * premier essai qui a abouti et dont la réponse s'est perdue sur le réseau
   * du club (le renvoi tombe alors sur « déjà scanné »). On relit : si le scan
   * est à nous et a moins d'une minute, c'est un succès, pas un refus.
   */
  const scannedByMeJustNow = async (
    table: 'tickets' | 'ticket_attendees' | 'table_reservations' | 'guest_list_entries',
    id: string,
  ): Promise<boolean> => {
    const me = await myUserId();
    if (!me) return false;
    const { data } = await supabase.from(table).select('entry_scanned_by, entry_scanned_at').eq('id', id).maybeSingle();
    const row = data as { entry_scanned_by: string | null; entry_scanned_at: string | null } | null;
    return !!row && row.entry_scanned_by === me && !!row.entry_scanned_at
      && Date.now() - new Date(row.entry_scanned_at).getTime() < 60_000;
  };

  /** Consomme un billet hors créneau accepté par le videur. */
  const commitLateEntry = async (): Promise<'ok' | 'already' | 'none'> => {
    const pending = pendingLateRef.current;
    if (!pending) return 'none';
    const me = await myUserId();
    // Billet à places : le QR entier fait entrer UNE personne (la première place dehors).
    if (pending.places) {
      const place = await enterNextPlace(pending.id, me);
      pendingLateRef.current = null;
      if (!place) return 'already';
      setDoorEnteredQr({ qr: pending.qr, at: Date.now() });
      void offline.markScannedOnline(place.qr, 'ticket_attendee', place.id);
      setScannedTicket(prev => prev ? { ...prev, fullName: place.name || prev.fullName, headcount: 1, wholeLeft: place.left } : prev);
      fetchStats();
      return 'ok';
    }
    const table = pending.kind === 'ticket_attendee' ? 'ticket_attendees' : 'tickets';
    const { data: rows } = await retrySupabaseAction(async () => {
      const res = await supabase
        .from(table)
        .update({ entry_scanned: true, entry_scanned_at: new Date().toISOString(), entry_scanned_by: me })
        .eq('id', pending.id)
        .eq('entry_scanned', false)
        .select('id');
      if (res.error) throw res.error;
      return res;
    });
    pendingLateRef.current = null;
    if ((!rows || rows.length === 0) && !(await scannedByMeJustNow(table, pending.id))) return 'already';
    // Entré depuis la liste ? Sa ligne passe au vert sans attendre « Actualiser ».
    setDoorEnteredQr({ qr: pending.qr, at: Date.now() });
    void offline.markScannedOnline(pending.qr, pending.kind, pending.id);
    fetchStats();
    return 'ok';
  };

  /**
   * Les trois gestes d'un billet hors créneau, communs à la carte du scan
   * rapide et au flux classique : laisser entrer, refuser (puis rembourser ou
   * non). Chaque écran décide ensuite où il va (client suivant, viseur…).
   */
  const letLateIn = async (who: string, lateLabel: string): Promise<boolean> => {
    setLateDecisionBusy(true);
    try {
      const res = await commitLateEntry();
      if (res === 'already') {
        setScanResult('already');
        setOverlayResult('already');
        toast({ title: t('bouncer.alreadyScanned'), variant: 'destructive' });
        return false;
      }
      setScannedTicket(prev => prev ? { ...prev, entryScanned: true, entryScannedAt: new Date().toISOString() } : prev);
      toast({ title: t('bouncer.entryApproved'), description: `${who} — ${t('bouncer.despiteLate')} ${lateLabel}` });
      return true;
    } catch (err: unknown) {
      toast({ title: t('bouncer.cancelError'), description: (err as { message?: string }).message, variant: 'destructive' });
      return false;
    } finally {
      setLateDecisionBusy(false);
    }
  };

  /** Refuser n'écrit rien : la question suivante décide de l'argent. */
  const startLateRefusal = async () => {
    setLateStep('refund');
    setRefundPreview(null);
    const pending = pendingLateRef.current;
    if (!pending) return;
    setRefundPreviewLoading(true);
    const preview = await fetchDoorRefundPreview({ kind: pending.kind, id: pending.id });
    setRefundPreview(preview);
    setRefundPreviewLoading(false);
  };

  /** Refusé ET remboursé (QR nominatif : seule la place de cet ami ; sinon la commande). */
  const refundLate = async (who: string, lateLabel: string): Promise<boolean> => {
    const pending = pendingLateRef.current;
    if (!pending) return false;
    setIsCancelling(true);
    try {
      const res = await refundAtDoor(
        { kind: pending.kind, id: pending.id },
        { reason: t('bouncer.lateRefundReason').replace('{late}', lateLabel) },
      );
      pendingLateRef.current = null;
      toast({
        title: t('bouncer.entryDenied'),
        description: res.refundFailed
          ? `${who} — ${t('bouncer.refundFailedDesc')}`
          : `${who} — ${t('bouncer.refundAmount')} ${res.refundAmount.toFixed(2)}€`,
        variant: 'destructive',
      });
      return true;
    } catch (err: unknown) {
      const key = doorRefusalKey(err);
      toast({ title: t('bouncer.cancelError'), description: key ? t(key) : (err as { message?: string }).message, variant: 'destructive' });
      return false;
    } finally {
      setIsCancelling(false);
    }
  };

  /** Refusé sans remboursement : rien n'est écrit, le billet reste valable (un nouveau scan reposera la question). */
  const refuseLateNoRefund = (who: string) => {
    pendingLateRef.current = null;
    toast({ title: t('bouncer.entryDenied'), description: `${who} — ${t('bouncer.notRefunded')}`, variant: 'destructive' });
  };

  /** Le billet dépasse-t-il l'heure limite d'entrée de son tarif ? */
  const isLateNow = (deadline: string | null | undefined): boolean =>
    !!deadline && computeLateness(deadline.substring(0, 5), nowInParis()).isPast;

  const fetchStats = async () => {
    if (!hasDoorScope) return;
    const seq = ++statsSeqRef.current;

    try {
      // Soirées de CETTE porte (en cours, sinon celle du jour), résolues par
      // la porte unique partagée avec le pré-chargement du manifeste : deux
      // implémentations du même choix, c'est un téléphone qui télécharge la
      // liste d'une soirée et en valide une autre. Une coupure LÈVE : on garde
      // alors la soirée connue (mode hors ligne et liste des noms restent
      // allumés) au lieu de tout éteindre.
      const eventIds = await resolveDoorEventIds(doorScope);
      if (seq !== statsSeqRef.current) return;
      doorEventIdsRef.current = eventIds;
      setDoorEventIds(prev => (prev.join(',') === eventIds.join(',') ? prev : eventIds));

      if (eventIds.length === 0) {
        setStats({ scanned: 0, total: 0 });
        setOfflineEventId(null);
        return;
      }

      // Event de référence du manifeste offline : la soirée la plus récemment
      // ouverte du périmètre (cf. le tri ci-dessus), jamais la première ligne
      // que la base a bien voulu rendre.
      setOfflineEventId(eventIds[0] ?? null);

      // Une seule définition des entrées, en PERSONNES, calculée en base et
      // partagée avec le panneau « Ce soir » (_door_headcount) : billets,
      // nominatifs, convives des tables, invités guest list. Plus de plafond
      // de lignes PostgREST ni de deux compteurs qui se contredisent.
      const { data: counters, error: countersError } = await (supabase as unknown as SupabaseClient)
        .rpc('get_door_counters', { p_event_ids: eventIds });
      if (countersError) throw countersError;
      const scanned = Number((counters as { entered?: number } | null)?.entered ?? 0);
      const total = Number((counters as { expected?: number } | null)?.expected ?? 0);

      if (seq !== statsSeqRef.current) return;
      setStats({ scanned, total });
    } catch (error) {
      console.error('Error fetching stats:', error);
    }
  };

  fetchStatsRef.current = fetchStats;

  // Refresh top clients cache every 5 minutes
  const refreshTopClientsCache = async () => {
    if (!venueId) return;
    const now = Date.now();
    if (topClientsCache && now - topClientsCacheTime < 5 * 60 * 1000) return;
    
    const { data } = await supabase
      .from('venue_customers')
      .select('user_id, first_name, last_name, total_spent, ticket_count, order_count, table_count, first_visit_at, last_visit_at, favorite_drink_category')
      .eq('venue_id', venueId)
      .order('total_spent', { ascending: false })
      .limit(100);
    
    if (data) {
      setTopClientsCache(data);
      setTopClientsCacheTime(now);
    }
  };

  useEffect(() => {
    if (venueId) refreshTopClientsCache();
  }, [venueId]);

  // Check if a user is in the top 100 customers (using cache)
  const checkTopClient = async (userId: string | null | undefined): Promise<TopClientInfo | null> => {
    if (!userId || !venueId) return null;
    
    try {
      await refreshTopClientsCache();
      const topCustomers = topClientsCache;
      if (!topCustomers) return null;
      
      // Find if this user is in the top 100
      const customerIndex = topCustomers.findIndex(c => c.user_id === userId);
      if (customerIndex === -1) return null;
      
      const customer = topCustomers[customerIndex];
      const totalSpent = Number(customer.total_spent || 0);
      
      // Calculate tier
      let tier = 'bronze';
      if (totalSpent >= 1000) tier = 'platinum';
      else if (totalSpent >= 500) tier = 'gold';
      else if (totalSpent >= 200) tier = 'silver';
      
      return {
        rank: customerIndex + 1,
        firstName: customer.first_name,
        lastName: customer.last_name,
        totalSpent,
        ticketCount: customer.ticket_count || 0,
        orderCount: customer.order_count || 0,
        tableCount: customer.table_count || 0,
        tier,
        firstVisit: customer.first_visit_at,
        lastVisit: customer.last_visit_at,
        favoriteDrinkCategory: customer.favorite_drink_category,
      };
    } catch (error) {
      console.error('Error checking top client:', error);
      return null;
    }
  };

  const startScanning = async () => {
    setScanResult(null);
    setErrorMessage('');
    setDeniedContext(null);
    setCameraIssue(null);
    setIsRequestingCamera(true);
    setScanning(true);
    setIsRequestingCamera(false);
  };

  /**
   * Entrée manuelle depuis la recherche par nom. On ne duplique aucune règle :
   * on rejoue `onScanSuccess` avec le QR de la personne, exactement comme si la
   * caméra l'avait lu. Heure limite, doublon, mauvais club, conversion
   * promoteur, file offline : tout passe par le même chemin, donc une entrée
   * manuelle laisse la même trace qu'un scan.
   *
   * `scanResult` est mis à jour de façon asynchrone par onScanSuccess ; on le
   * lit dans un ref pour savoir quoi renvoyer au panneau de recherche.
   */
  const handleDoorPick = async (qr: string): Promise<boolean> => {
    scanResultRef.current = null;
    scannedTicketRef.current = null;
    setDoorPickNotice(null);
    await onScanSuccess(qr);
    const outcome = scanResultRef.current;
    // Un retard en attente de décision n'est PAS une entrée : la carte reste.
    const ok = (outcome === 'success' && !pendingLateRef.current) || outcome === 'vip_success';
    // Une entrée acceptée se voit sur la ligne elle-même (elle passe au vert) :
    // on efface la carte de verdict pour que la liste reste lisible. Un REFUS
    // reste affiché — c'est la seule façon pour le videur de savoir pourquoi.
    // Ce que la carte disait encore à faire (boisson offerte) reste
    // visible au-dessus de la liste : chaque billet Amoris inclut une boisson.
    const entered = scannedTicketRef.current;
    if (ok && entered && entered.includesDrink) {
      setDoorPickNotice({
        name: entered.fullName ?? null,
        headcount: entered.headcount ?? entered.quantity,
        includesDrink: entered.includesDrink,
        drinkCutoff: entered.drinkCutoff,
        drinkTooLate: !!entered.drinkCutoff && computeLateness(entered.drinkCutoff, nowInParis()).isPast,
      });
    }
    if (ok) {
      setScanResult(null);
      setOverlayResult(null);
      setScannedTicket(null);
      setScannedVipReservation(null);
      setDeniedContext(null);
    }
    // « Déjà entré » (un collègue l'a fait passer) : la ligne passe aussi au
    // vert — sinon elle continue d'afficher « Laisser entrer » sur ce téléphone.
    return ok || outcome === 'already';
  };

  // Re-monte le flux caméra après que l'agent a réactivé l'accès dans les
  // Réglages : un getUserMedia refusé ne se ré-arme pas tout seul, il faut
  // remonter le <Scanner/> (clé) pour relancer la demande.
  const retryCamera = () => {
    setCameraIssue(null);
    setScannerKey((k) => k + 1);
  };

  const stopScanning = async () => {
    // Mode rapide : ne JAMAIS couper la caméra. `onScanSuccess` appelle
    // stopScanning() en tout premier ; en scan rapide on ignore cet arrêt
    // pour garder le flux caméra chaud (zéro ré-initialisation entre deux
    // scans — la ré-init coûte 1-2 s de noir à chaque billet). On lit le ref
    // et pas l'état : onScanSuccess tourne dans une closure qui aurait
    // capturé un `rapidMode` périmé.
    if (rapidModeRef.current) return;
    setScanning(false);
  };

  /**
   * Point d'entrée unique de tout refus d'entrée : carte inline, flash plein
   * écran rouge et vibration d'erreur partent toujours ensemble.
   *
   * Passer par ici plutôt que par un `setScanResult('error')` isolé n'est pas
   * cosmétique : sans flash ni vibration, un refus ne produit qu'une petite
   * carte sous le viseur, invisible dans un sas sombre et bruyant. Tout nouveau
   * motif de refus doit appeler cette fonction.
   */
  /**
   * QR de la réservation d'une table : une personne par scan. La porte dit
   * combien sont entrées sur combien, et « table complète » quand c'est fini.
   */
  const tableProgressText = (
    p: { entered: number; total: number; full: boolean } | undefined,
    already: boolean,
    tableOf?: string,
  ) => {
    if (!p || p.total < 2) return null;
    // Ticket d'une personne : la table à laquelle elle appartient, et où en est son arrivée.
    if (tableOf !== undefined) {
      return t('bouncer.tableGuestIn')
        .replace('{holder}', tableOf)
        .replace('{entered}', String(p.entered))
        .replace(/\{total\}/g, String(p.total));
    }
    if (already) return t('bouncer.tableQrFull').replace(/\{total\}/g, String(p.total));
    if (p.full) return t('bouncer.tableQrLast').replace(/\{total\}/g, String(p.total));
    return t('bouncer.tableQrLeft')
      .replace('{entered}', String(p.entered))
      .replace(/\{total\}/g, String(p.total))
      .replace('{n}', String(p.total - p.entered));
  };

  const denyScan = (message: string, context?: DeniedContext) => {
    setScanResult('error');
    setErrorMessage(message);
    setDeniedContext(context ?? null);
    setOverlayResult('error');
  };

  /**
   * Chemin OFFLINE (app Yuno Pro) : validation locale contre le manifeste
   * pré-téléchargé, via les mêmes règles pures que le chemin online.
   * Mappe le verdict sur les mêmes états d'UI que le flux réseau.
   */
  const handleOfflineScan = async (qrCode: string): Promise<void> => {
    setOverlayOffline(true);

    if (activeTab === 'cancel') {
      // L'annulation/remboursement exige l'edge function staff-cancel.
      denyScan(t('offline.cancelUnavailable'));
      return;
    }

    const result = await offline.scanOffline(qrCode);
    const { verdict, kind, entry } = result;
    // Ticket d'une personne d'une table : « Invité k · <titulaire> », comme en ligne.
    const isTableGuest = kind === 'table' && entry?.reservation_id != null;
    // QR de la réservation : la personne qui vient d'entrer (une par scan).
    const enteredGuest = verdict.status === 'success' ? result.wholeTableGuest?.entry : undefined;
    const guestWord = (k: number) => t('tableGuest.label').replace('{n}', String(k));
    const name = isTableGuest && entry
      ? tableGuestDoorName({ guest_number: entry.number ?? 0, full_name: entry.name }, entry.holder ?? null, guestWord)
      : enteredGuest
        ? tableGuestDoorName({ guest_number: enteredGuest.number ?? 0, full_name: enteredGuest.name }, entry?.name ?? null, guestWord)
        : (result.wholePlace?.name || result.name);

    // VIP hors-ligne : reconstruire la même carte de détail qu'en online depuis
    // le manifeste local — le videur voit zone, pack, personnes, reste à payer et
    // surtout l'heure d'arrivée limite sans réseau. L'email et le titre de soirée
    // ne sont pas mis en cache offline (PII / redondant) → leurs lignes sont masquées.
    if (kind === 'table' && entry && (verdict.status === 'success' || verdict.status === 'already')) {
      setScannedVipReservation({
        id: entry.reservation_id || entry.id,
        userEmail: '',
        fullName: name || '',
        guestCount: isTableGuest || enteredGuest ? 1 : entry.guests || 1,
        eventTitle: '',
        zoneName: entry.zone || '',
        packName: entry.pack || '',
        arrivalDeadline: entry.arrival || null,
        status: entry.status,
        deposit: Number(entry.deposit || 0),
        totalPrice: Number(entry.total || 0),
        entryScanned: true,
        entryScannedAt: entry.scanned_at,
        ...(result.wholeTableGuest
          ? { tableProgress: tableDoorProgress(result.wholeTableGuest.total, result.wholeTableGuest.left) }
          : {}),
        ...(isTableGuest && result.tableGuestProgress
          ? {
              tableProgress: tableDoorProgress(result.tableGuestProgress.total, result.tableGuestProgress.left),
              tableOf: entry.holder || '',
            }
          : {}),
      });
    }

    // Billet hors ligne : même carte qu'en ligne depuis le manifeste — tarif,
    // nombre de personnes et surtout la boisson offerte à donner (ou pas).
    if (kind === 'ticket' && entry && (verdict.status === 'success' || verdict.status === 'already')) {
      setScannedTicket({
        id: entry.ticket_id || entry.id,
        userEmail: '',
        fullName: result.wholePlace?.name || entry.name || undefined,
        wholeLeft: result.wholePlace?.left,
        quantity: entry.qty || 1,
        // Une entrée du manifeste avec `ticket_id` est un QR nominatif (un ami) ; le
        // QR entier d'un billet à places fait entrer ses places encore libres ici.
        headcount: result.headcount ?? entryHeadcount(entry.ticket_id ? 'ticket_attendee' : 'ticket', entry.qty),
        placeOf: entry.ticket_id ? ticketPlaceFromQr(qrCode, entry.qty) ?? undefined : undefined,
        eventTitle: offline.manifestEvent?.title || '',
        roundName: entry.round || '',
        status: entry.status,
        entryScanned: true,
        entryScannedAt: verdict.status === 'already' ? (verdict.scannedAt ?? entry.scanned_at) : new Date().toISOString(),
        includesDrink: !!entry.drink,
        drinkCutoff: entry.drink_cutoff ? entry.drink_cutoff.substring(0, 5) : undefined,
        drinkRedeemed: false,
        drinkName: null,
        entryDeadline: entry.deadline ? entry.deadline.substring(0, 5) : undefined,
      });
    }

    switch (verdict.status) {
      case 'success': {
        const isTable = kind === 'table';
        setScanResult(isTable ? 'vip_success' : 'success');
        setOverlayResult(isTable ? 'vip_success' : 'success');
        setOverlayName(name || undefined);
        break;
      }
      case 'already':
        setScanResult('already');
        setOverlayResult('already');
        setOverlayName(name || undefined);
        break;
      case 'not_paid':
        denyScan(t('bouncer.ticketNotPaid'), { name });
        break;
      case 'cancelled':
        denyScan(t('guestList.cancelled'), { name });
        break;
      case 'deadline_passed':
        denyScan(
          kind === 'ticket' && entry?.deadline
            ? t('offline.ticketLateNeedsNetwork').replace('{time}', entry.deadline.substring(0, 5))
            : verdict.deadlineSource === 'entry' ? t('bouncer.entryDeadlineGeneric') : t('guestList.timeExpired'),
          { name },
        );
        break;
      case 'wrong_venue':
        denyScan(t('bouncer.wrongVenue'), { name });
        break;
      default:
        // Introuvable dans le manifeste : peut-être un billet acheté après la
        // dernière synchro — message dédié avec invitation à re-synchroniser.
        denyScan(t('offline.notFound'));
    }
  };

  const onScanSuccess = async (decodedText: string) => {
    await stopScanning();

    const qrCode = decodedText.trim();
    setOverlayOffline(false);

    // Le téléphone peut-il trancher seul ? (Yuno Pro, liste de la soirée téléchargée)
    const canDecideOffline = offline.enabled && offline.manifestReady;
    // Coupure réseau, ou réseau qui vient de lâcher en plein scan → validation offline.
    if (canDecideOffline && (!navigator.onLine || Date.now() < weakNetworkUntilRef.current)) {
      await handleOfflineScan(qrCode);
      return;
    }

    // Réseau du club (wifi sans internet, 4G saturée au sous-sol) : le téléphone
    // se croit en ligne et chaque requête attendait jusqu'à 20 s, plusieurs fois
    // de suite — une minute par client à la porte. Quand le manifeste permet de
    // trancher seul, le chemin en ligne a un budget court ; au-delà, on bascule
    // hors ligne (mêmes règles, scan mis en file et rejoué au retour du réseau).
    const signal = canDecideOffline ? timeoutSignal(SCAN_ONLINE_BUDGET_MS) : undefined;
    const sig = <Q extends { abortSignal: (s: AbortSignal) => Q }>(q: Q): Q => (signal ? q.abortSignal(signal) : q);
    // Avec repli possible, un seul nouvel essai : l'attente des quatre essais se
    // payait devant la porte, alors que le hors ligne sait répondre tout de suite.
    const retries = canDecideOffline ? 1 : 3;

    // Toutes les recherches partent EN MÊME TEMPS (place nominative, billet,
    // ticket de table, réservation) : en file, un QR de groupe ou de table
    // payait 3 à 4 allers-retours avant sa carte, et un QR inconnu 4 échecs de
    // suite. Un QR de guest list (GL-) ne peut être aucun des autres : il va
    // droit à sa recherche. On attend ensuite dans l'ordre d'origine : la
    // première trouvée décide, comme avant.
    const isGuestListQr = qrCode.startsWith('GL-');
    const none = Promise.resolve({ data: null, error: null });
    const startQuery = <T,>(q: PromiseLike<T>): Promise<T> => Promise.resolve(q);
    try {
      const attendeeP = isGuestListQr ? none : startQuery(sig(supabase
        .from('ticket_attendees')
        .select(`
          id, full_name, qr_code, entry_scanned, entry_scanned_at, ticket_id, refunded_at,
          tickets!inner(
            id, event_id, user_email, full_name, quantity, status, user_id, total_price, service_fee,
            drink_redeemed, drink_name, entry_scanned,
            events!inner(title, venue_id, partner_venue_id, organizer_user_id, partner_organizer_id),
            ticket_rounds!inner(name, group_label, includes_drink, entry_deadline, drink_cutoff_time, drink_deadline_type)
          )
        `)
        .eq('qr_code', qrCode))
        .maybeSingle());
      const ticketP = isGuestListQr ? none : startQuery(sig(supabase
        .from('tickets')
        .select(`
          *,
          events!inner(title, venue_id, partner_venue_id, organizer_user_id, partner_organizer_id),
          ticket_rounds!inner(name, group_label, includes_drink, entry_deadline, drink_cutoff_time, drink_deadline_type)
        `)
        .eq('qr_code', qrCode))
        .maybeSingle());
      // La recherche du ticket de table LÈVE sur une panne : son erreur est
      // tenue jusqu'au moment où on l'attend (jamais une promesse rejetée orpheline).
      const tableGuestP = isGuestListQr
        ? Promise.resolve({ value: null as Awaited<ReturnType<typeof findTableGuestByQr>>, error: null as unknown })
        : findTableGuestByQr(qrCode, signal).then(
          (value) => ({ value, error: null as unknown }),
          (error: unknown) => ({ value: null, error }),
        );
      const reservationByQrP = isGuestListQr ? none : startQuery(sig(supabase
        .from('table_reservations')
        .select(`
          *,
          events!inner(title, venue_id, partner_venue_id, organizer_user_id, partner_organizer_id),
          table_zones(name),
          table_packs(name, arrival_deadline)
        `)
        .eq('qr_code', qrCode))
        .maybeSingle());

      const { data: attendee, error: attendeeError } = await attendeeP;
      // Une lecture en échec n'est JAMAIS « pas un billet » : sans ce throw, une
      // coupure finissait en « Entrée non trouvée » sur un billet valable.
      if (attendeeError) throw attendeeError;

      if (attendee) {
        const ticket = attendee.tickets;

        // Verdict via les règles pures partagées online/offline (src/lib/scan/rules.ts).
        const verdict = validateTicketEntry(
          {
            type: 'ticket_attendee',
            id: attendee.id,
            ticketId: ticket.id,
            name: attendee.full_name || ticket.full_name,
            status: ticket.status,
            scanned: attendee.entry_scanned,
            scannedAt: attendee.entry_scanned_at,
            // Co-soirée org-led : le club physique est partner_venue_id.
            venueId: ticket.events.venue_id ?? ticket.events.partner_venue_id ?? null,
            // Soirée sans club : l'organisateur porte le périmètre.
            organizerUserId: ticket.events.organizer_user_id ?? ticket.events.partner_organizer_id ?? null,
            eventId: ticket.event_id ?? null,
          },
          { scope: doorScope, now: new Date(), mode: activeTab === 'cancel' ? 'cancel' : 'entry' },
        );

        // Contexte de refus : porteur + soirée, de quoi expliquer au client.
        const attendeeContext: DeniedContext = {
          name: attendee.full_name || ticket.full_name,
          eventTitle: ticket.events.title,
        };

        if (verdict.status === 'wrong_venue') {
          denyScan(t('bouncer.wrongVenue'), attendeeContext);
          return;
        }
        if (activeTab !== 'cancel' && isOtherNight(ticket.event_id)) {
          denyScan(t('bouncer.otherNight'), attendeeContext);
          return;
        }
        // Place remboursée seule à la porte : elle ne passe plus, ni ne se rembourse deux fois.
        // Lue dans la même requête que la place (une lecture de moins à chaque scan).
        if (attendee.refunded_at) {
          denyScan(t('bouncer.placeRefunded'), attendeeContext);
          return;
        }

        // Cancel mode
        if (activeTab === 'cancel') {
          if (verdict.status === 'not_paid') {
            denyScan(t('bouncer.notPaidOrCancelled'), attendeeContext);
            return;
          }
          if (verdict.status === 'cannot_cancel_scanned') {
            denyScan(t('bouncer.cannotCancelScanned'), attendeeContext);
            return;
          }
          setRefundReason('');
          setCustomReason('');
          setBanCustomer(false);

          setScannedTicket({
            id: ticket.id,
            attendeeId: attendee.id,
            userEmail: ticket.user_email,
            fullName: attendee.full_name || ticket.full_name,
            quantity: ticket.quantity,
            headcount: entryHeadcount('ticket_attendee', ticket.quantity),
            placeOf: ticketPlaceFromQr(qrCode, ticket.quantity) ?? undefined,
            buyerName: ticket.full_name || undefined,
            eventTitle: ticket.events.title,
            roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
            status: ticket.status,
            entryScanned: false,
            entryScannedAt: null,
            includesDrink: ticket.ticket_rounds.includes_drink,
            drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
            drinkRedeemed: ticket.drink_redeemed,
            drinkName: ticket.drink_name,
            totalPrice: ticket.total_price,
            serviceFee: Number(ticket.service_fee) || 0,
            userId: ticket.user_id,
            entryDeadline: ticket.ticket_rounds.entry_deadline ? ticket.ticket_rounds.entry_deadline.substring(0, 5) : undefined,
          });
          setScanResult('cancel_ready');
          return;
        }

        // Normal entry mode - check attendee-level scan
        if (verdict.status === 'already') {
          setScanResult('already');
          setScannedTicket({
            id: ticket.id,
            userEmail: ticket.user_email,
            fullName: attendee.full_name || ticket.full_name,
            quantity: ticket.quantity,
            headcount: entryHeadcount('ticket_attendee', ticket.quantity),
            placeOf: ticketPlaceFromQr(qrCode, ticket.quantity) ?? undefined,
            buyerName: ticket.full_name || undefined,
            eventTitle: ticket.events.title,
            roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
            status: ticket.status,
            entryScanned: true,
            entryScannedAt: attendee.entry_scanned_at,
            includesDrink: ticket.ticket_rounds.includes_drink,
            drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
            drinkRedeemed: ticket.drink_redeemed,
            drinkName: ticket.drink_name,
            entryDeadline: ticket.ticket_rounds.entry_deadline ? ticket.ticket_rounds.entry_deadline.substring(0, 5) : undefined,
          });
          return;
        }

        if (verdict.status === 'not_paid') {
          denyScan(t('bouncer.ticketNotPaid'), attendeeContext);
          return;
        }

        // Hors créneau : on montre le billet SANS le consommer, le videur tranche.
        if (isLateNow(ticket.ticket_rounds.entry_deadline)) {
          pendingLateRef.current = { kind: 'ticket_attendee', id: attendee.id, qr: qrCode };
          setScanResult('success');
          setOverlayResult(null);
          setOverlayName(attendee.full_name || ticket.full_name || undefined);
          setScannedTicket({
            id: ticket.id,
            userEmail: ticket.user_email,
            fullName: attendee.full_name || ticket.full_name,
            quantity: ticket.quantity,
            headcount: entryHeadcount('ticket_attendee', ticket.quantity),
            placeOf: ticketPlaceFromQr(qrCode, ticket.quantity) ?? undefined,
            buyerName: ticket.full_name || undefined,
            eventTitle: ticket.events.title,
            roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
            status: ticket.status,
            entryScanned: false,
            entryScannedAt: null,
            includesDrink: ticket.ticket_rounds.includes_drink,
            drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
            drinkRedeemed: ticket.drink_redeemed,
            drinkName: ticket.drink_name,
            totalPrice: ticket.total_price,
            serviceFee: Number(ticket.service_fee) || 0,
            userId: ticket.user_id,
            entryDeadline: ticket.ticket_rounds.entry_deadline.substring(0, 5),
          });
          return;
        }

        const user = { id: await myUserId() };

        // Mark the attendee as scanned (optimistic lock: only if not already scanned)
        const { data: updatedAttendee, error: updateAttendeeError } = await retrySupabaseAction(async () => {
          const res = await sig(supabase
            .from('ticket_attendees')
            .update({
              entry_scanned: true,
              entry_scanned_at: new Date().toISOString(),
              entry_scanned_by: user?.id,
            })
            .eq('id', attendee.id)
            .eq('entry_scanned', false)
            .select());
          if (res.error) throw res.error;
          return res;
        }, retries);

        if (updateAttendeeError) {
          console.error('Failed to update attendee:', updateAttendeeError);
          throw updateAttendeeError;
        }
        if ((!updatedAttendee || updatedAttendee.length === 0) && !(await scannedByMeJustNow('ticket_attendees', attendee.id))) {
          setScanResult('already');
          setOverlayResult('already');
          setOverlayName(attendee.full_name || ticket.full_name || undefined);
          return;
        }

        // Le billet parent est marqué par la base (trigger
        // door_attendee_scan_marks_ticket) : une écriture de moins à la porte, et
        // plus de second aller-retour qui pouvait échouer après l'entrée validée.
        void offline.markScannedOnline(qrCode, 'ticket_attendee', attendee.id);
        setScanResult('success');
        setOverlayResult('success');
        setOverlayName(attendee.full_name || ticket.full_name || undefined);
        setScannedTicket({
          id: ticket.id,
          userEmail: ticket.user_email,
          fullName: attendee.full_name || ticket.full_name,
          quantity: ticket.quantity,
          headcount: entryHeadcount('ticket_attendee', ticket.quantity),
            placeOf: ticketPlaceFromQr(qrCode, ticket.quantity) ?? undefined,
            buyerName: ticket.full_name || undefined,
          eventTitle: ticket.events.title,
          roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
          status: ticket.status,
          entryScanned: true,
          entryScannedAt: new Date().toISOString(),
          includesDrink: ticket.ticket_rounds.includes_drink,
          drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
          drinkRedeemed: ticket.drink_redeemed,
          drinkName: ticket.drink_name,
          entryDeadline: ticket.ticket_rounds.entry_deadline ? ticket.ticket_rounds.entry_deadline.substring(0, 5) : undefined,
        });

        // Check if this is a top 100 client
        const topClient = await checkTopClient(ticket.user_id);
        if (topClient) {
          setTopClientInfo(topClient);
          setPendingTicketHolderName(attendee.full_name || ticket.full_name);
          // En mode rapide la carte affiche le statut top client elle-même,
          // le dialog ne s'ouvre que dans le flux classique.
          if (!rapidModeRef.current) setShowTopClientDialog(true);
        }

        fetchStats();
        return;
      }

      // Fallback: try to find a ticket with this qr_code (legacy / single tickets)
      const { data: ticket, error: ticketError } = await ticketP;
      if (ticketError) throw ticketError;

      if (ticket) {
        // Billet à places nominatives : le QR entier fait entrer les places encore
        // libres (ni entrées avec leur QR, ni remboursées) ; « déjà scanné » quand
        // il n'en reste aucune — un ami entré avant ne bloque plus les autres.
        const places = await ticketPlacesOf(ticket.id, ticket.quantity, signal);
        const wholeDoor = wholeTicketDoorState(ticket.entry_scanned, ticket.quantity, places);
        const ticketVerdict = validateTicketEntry(
          {
            type: 'ticket',
            id: ticket.id,
            ticketId: ticket.id,
            name: ticket.full_name,
            status: ticket.status,
            scanned: wholeDoor.scanned,
            scannedAt: ticket.entry_scanned_at,
            // Co-soirée org-led : le club physique est partner_venue_id.
            venueId: ticket.events.venue_id ?? ticket.events.partner_venue_id ?? null,
            // Soirée sans club : l'organisateur porte le périmètre.
            organizerUserId: ticket.events.organizer_user_id ?? ticket.events.partner_organizer_id ?? null,
            eventId: ticket.event_id ?? null,
          },
          { scope: doorScope, now: new Date(), mode: activeTab === 'cancel' ? 'cancel' : 'entry' },
        );

        // Contexte de refus : porteur + soirée, de quoi expliquer au client.
        const ticketContext: DeniedContext = {
          name: ticket.full_name,
          eventTitle: ticket.events.title,
        };

        if (ticketVerdict.status === 'wrong_venue') {
          denyScan(t('bouncer.wrongVenue'), ticketContext);
          return;
        }
        if (activeTab !== 'cancel' && isOtherNight(ticket.event_id)) {
          denyScan(t('bouncer.otherNight'), ticketContext);
          return;
        }

        // Cancel mode
        if (activeTab === 'cancel') {
          if (ticketVerdict.status === 'not_paid') {
            denyScan(t('bouncer.notPaidOrCancelled'), ticketContext);
            return;
          }
          if (ticketVerdict.status === 'cannot_cancel_scanned') {
            denyScan(t('bouncer.cannotCancelScanned'), ticketContext);
            return;
          }
          // Reset refund form
          setRefundReason('');
          setCustomReason('');
          setBanCustomer(false);
          
          setScannedTicket({
            id: ticket.id,
            userEmail: ticket.user_email,
            fullName: ticket.full_name,
            quantity: ticket.quantity,
            headcount: wholeDoor.headcount,
            buyerName: ticket.full_name || undefined,
            eventTitle: ticket.events.title,
            roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
            status: ticket.status,
            entryScanned: false,
            entryScannedAt: null,
            includesDrink: ticket.ticket_rounds.includes_drink,
            drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
            drinkRedeemed: ticket.drink_redeemed,
            drinkName: ticket.drink_name,
            totalPrice: ticket.total_price,
            serviceFee: Number(ticket.service_fee) || 0,
            userId: ticket.user_id,
            entryDeadline: ticket.ticket_rounds.entry_deadline ? ticket.ticket_rounds.entry_deadline.substring(0, 5) : undefined,
          });
          setScanResult('cancel_ready');
          return;
        }

        // Normal entry mode
        if (ticketVerdict.status === 'already') {
          setScanResult('already');
          setScannedTicket({
            id: ticket.id,
            userEmail: ticket.user_email,
            fullName: ticket.full_name,
            quantity: ticket.quantity,
            eventTitle: ticket.events.title,
            roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
            status: ticket.status,
            entryScanned: true,
            entryScannedAt: ticket.entry_scanned_at,
            includesDrink: ticket.ticket_rounds.includes_drink,
            drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
            drinkRedeemed: ticket.drink_redeemed,
            drinkName: ticket.drink_name,
            entryDeadline: ticket.ticket_rounds.entry_deadline ? ticket.ticket_rounds.entry_deadline.substring(0, 5) : undefined,
          });
          return;
        }

        if (ticketVerdict.status === 'not_paid') {
          denyScan(t('bouncer.ticketNotPaid'), ticketContext);
          return;
        }

        if (isLateNow(ticket.ticket_rounds.entry_deadline)) {
          pendingLateRef.current = { kind: 'ticket', id: ticket.id, qr: qrCode, places: !!places };
          setScanResult('success');
          setOverlayResult(null);
          setOverlayName(ticket.full_name || undefined);
          setScannedTicket({
            id: ticket.id,
            userEmail: ticket.user_email,
            fullName: ticket.full_name,
            quantity: ticket.quantity,
            headcount: wholeDoor.headcount,
            buyerName: ticket.full_name || undefined,
            eventTitle: ticket.events.title,
            roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
            status: ticket.status,
            entryScanned: false,
            entryScannedAt: null,
            includesDrink: ticket.ticket_rounds.includes_drink,
            drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
            drinkRedeemed: ticket.drink_redeemed,
            drinkName: ticket.drink_name,
            totalPrice: ticket.total_price,
            serviceFee: Number(ticket.service_fee) || 0,
            userId: ticket.user_id,
            entryDeadline: ticket.ticket_rounds.entry_deadline.substring(0, 5),
          });
          return;
        }

        const user = { id: await myUserId() };
        let admitted = wholeDoor.headcount;
        let enteredPlace: EnteredPlace | null = null;

        if (places) {
          // Le QR entier fait entrer UNE personne : la première place encore dehors.
          enteredPlace = await enterNextPlace(ticket.id, user.id, signal, retries + 1);
          if (!enteredPlace) {
            setScanResult('already');
            setOverlayResult('already');
            setOverlayName(ticket.full_name || undefined);
            return;
          }
          admitted = 1;
        } else {
          const { data: updatedData, error: updateError } = await retrySupabaseAction(async () => {
            const res = await sig(supabase
              .from('tickets')
              .update({
                entry_scanned: true,
                entry_scanned_at: new Date().toISOString(),
                entry_scanned_by: user?.id,
              })
              .eq('id', ticket.id)
              .eq('entry_scanned', false)
              .select());
            if (res.error) throw res.error;
            return res;
          }, retries);

          if (updateError) {
            console.error('Failed to update ticket:', updateError);
            throw updateError;
          }
          if ((!updatedData || updatedData.length === 0) && !(await scannedByMeJustNow('tickets', ticket.id))) {
            setScanResult('already');
            setOverlayResult('already');
            setOverlayName(ticket.full_name || undefined);
            return;
          }
        }

        if (enteredPlace) void offline.markScannedOnline(enteredPlace.qr, 'ticket_attendee', enteredPlace.id);
        else void offline.markScannedOnline(qrCode, 'ticket', ticket.id);
        const enteredName = enteredPlace?.name || ticket.full_name;
        setScanResult('success');
        setOverlayResult('success');
        setOverlayName(enteredName || undefined);
        setScannedTicket({
          id: ticket.id,
          userEmail: ticket.user_email,
          fullName: enteredName,
          quantity: ticket.quantity,
          headcount: admitted,
          wholeLeft: enteredPlace ? enteredPlace.left : undefined,
            buyerName: ticket.full_name || undefined,
          eventTitle: ticket.events.title,
          roundName: ticketDisplayName(ticket.ticket_rounds.name, ticket.ticket_rounds.group_label),
          status: ticket.status,
          entryScanned: true,
          entryScannedAt: new Date().toISOString(),
          includesDrink: ticket.ticket_rounds.includes_drink,
          drinkCutoff: drinkCutoffOf(ticket.ticket_rounds),
          drinkRedeemed: ticket.drink_redeemed,
          drinkName: ticket.drink_name,
          entryDeadline: ticket.ticket_rounds.entry_deadline ? ticket.ticket_rounds.entry_deadline.substring(0, 5) : undefined,
        });

        // Check if this is a top 100 client
        const topClient = await checkTopClient(ticket.user_id);
        if (topClient) {
          setTopClientInfo(topClient);
          setPendingTicketHolderName(ticket.full_name);
          // En mode rapide la carte affiche le statut top client elle-même,
          // le dialog ne s'ouvre que dans le flux classique.
          if (!rapidModeRef.current) setShowTopClientDialog(true);
        }

        fetchStats();
        return;
      }

      // Table VIP : le ticket d'UNE personne (titulaire ou Invité k), sinon le QR
      // de la réservation entière.
      const tableGuestRes = await tableGuestP;
      if (tableGuestRes.error) throw tableGuestRes.error;
      const tableGuest = tableGuestRes.value;
      // Ticket d'UN invité : sa réservation se lit par son id (seul cas qui
      // attend une seconde recherche) ; sinon, celle lancée sur le QR.
      const { data: reservation, error: reservationError } = tableGuest
        ? await sig(supabase
          .from('table_reservations')
          .select(`
            *,
            events!inner(title, venue_id, partner_venue_id, organizer_user_id, partner_organizer_id),
            table_zones(name),
            table_packs(name, arrival_deadline)
          `)
          .eq('id', tableGuest.reservation_id))
          .maybeSingle()
        : await reservationByQrP;
      if (reservationError) throw reservationError;

      if (reservation) {
        const guestWord = (k: number) => t('tableGuest.label').replace('{n}', String(k));
        // Table à tickets d'invités : le QR de la réservation fait entrer UNE
        // personne par scan ; « déjà scanné » (table complète) quand il n'en
        // reste aucune.
        const tableGuests = tableGuest ? null : await tableGuestsOf(reservation.id, signal);
        const wholeTable = wholeTableDoorState(reservation.entry_scanned, reservation.guest_count, tableGuests);
        const doorName = tableGuest
          ? tableGuestDoorName(tableGuest, reservation.full_name, guestWord)
          : reservation.full_name;
        const tableVerdict = validateTableReservation(
          {
            type: tableGuest ? 'table_guest' : 'table_reservation',
            id: tableGuest?.id ?? reservation.id,
            name: doorName,
            status: reservation.status,
            scanned: tableGuest ? tableGuest.entry_scanned : wholeTable.scanned,
            scannedAt: tableGuest ? tableGuest.entry_scanned_at : reservation.entry_scanned_at,
            // Co-soirée org-led : le club physique est partner_venue_id.
            venueId: reservation.events.venue_id ?? reservation.events.partner_venue_id ?? null,
            // Soirée sans club : l'organisateur porte le périmètre.
            organizerUserId: reservation.events.organizer_user_id ?? reservation.events.partner_organizer_id ?? null,
            eventId: reservation.event_id ?? null,
          },
          { scope: doorScope, now: new Date(), mode: 'entry' },
        );

        // Contexte de refus : porteur + soirée, de quoi expliquer au client.
        const tableContext: DeniedContext = {
          name: doorName,
          eventTitle: reservation.events.title,
        };
        const vipCard = (guestCount: number, scannedAt: string | null) => ({
          id: reservation.id,
          userEmail: reservation.user_email,
          fullName: doorName || '',
          guestCount,
          eventTitle: reservation.events.title,
          zoneName: (reservation.table_zones as ZoneJoin)?.name || '',
          packName: (reservation.table_packs as PackJoin)?.name || '',
          arrivalDeadline: (reservation.table_packs as PackJoin)?.arrival_deadline || null,
          status: reservation.status,
          deposit: Number(reservation.deposit || 0),
          totalPrice: Number(reservation.total_price),
          entryScanned: true,
          entryScannedAt: scannedAt,
        });

        if (tableVerdict.status === 'wrong_venue') {
          denyScan(t('bouncer.wrongVenue'), tableContext);
          return;
        }
        // L'onglet Annuler ne rembourse que des billets : scanner une table
        // pour la refuser ne doit JAMAIS la faire entrer (ni prévenir l'hôte VIP).
        if (activeTab === 'cancel') {
          denyScan(t('bouncer.cancelTicketsOnly'), tableContext);
          return;
        }
        if (isOtherNight(reservation.event_id)) {
          denyScan(t('bouncer.otherNight'), tableContext);
          return;
        }

        if (tableVerdict.status === 'not_paid') {
          denyScan(t('bouncer.ticketNotPaid'), tableContext);
          return;
        }

        if (tableVerdict.status === 'already') {
          setScanResult('already');
          setScannedVipReservation({
            ...vipCard(
              tableGuest ? 1 : reservation.guest_count || 1,
              tableGuest ? tableGuest.entry_scanned_at : reservation.entry_scanned_at,
            ),
            // QR de la réservation d'une table dont tout le monde est entré : « table complète ».
            ...(tableGuests ? { tableProgress: tableDoorProgress(tableGuests.total, 0) } : {}),
          });
          return;
        }

        const currentUser = { id: await myUserId() };
        const admitted = tableGuest ? 1 : wholeTable.headcount;
        let enteredGuest: EnteredTableGuest | null = null;
        let guestProgress: { entered: number; total: number; full: boolean } | null = null;

        if (tableGuest) {
          // Une personne entre ; la base marque la table arrivée (et prévient
          // l'hôte VIP) au premier ticket entré.
          const entered = await retrySupabaseAction(() => enterTableGuest(tableGuest.id, signal), retries);
          if (entered === 0
            && (await tableGuestsEnteredByMeJustNow(reservation.id, currentUser.id, tableGuest.id)) === 0) {
            setScanResult('already');
            return;
          }
          // À quelle table il appartient, et combien sont déjà entrés (un invité peut passer avant le titulaire).
          const after = await tableGuestsOf(reservation.id, signal).catch(() => null);
          if (after) guestProgress = tableDoorProgress(after.total, after.remaining);
        } else if (tableGuests) {
          // UNE personne entre : la prochaine encore dehors (titulaire d'abord).
          enteredGuest = await enterNextTableGuest(reservation.id, currentUser.id, signal, retries + 1);
          if (!enteredGuest) {
            setScanResult('already');
            setScannedVipReservation({
              ...vipCard(reservation.guest_count || 1, reservation.entry_scanned_at),
              tableProgress: tableDoorProgress(tableGuests.total, 0),
            });
            return;
          }
        } else {
          const checkInTime = new Date().toISOString();
          const { data: updatedRes, error: updateError } = await retrySupabaseAction(async () => {
            const res = await sig(supabase
              .from('table_reservations')
              .update({
                entry_scanned: true,
                entry_scanned_at: checkInTime,
                entry_scanned_by: currentUser?.id,
                checked_in_at: checkInTime,
              })
              .eq('id', reservation.id)
              .eq('entry_scanned', false)
              .select());
            if (res.error) throw res.error;
            return res;
          }, retries);

          if (updateError) {
            console.error('Failed to update VIP reservation:', updateError);
            throw updateError;
          }
          if ((!updatedRes || updatedRes.length === 0) && !(await scannedByMeJustNow('table_reservations', reservation.id))) {
            setScanResult('already');
            return;
          }
        }
        // L'hôte VIP est prévenu par la base (trigger notify_vip_host_on_arrival,
        // club de la ZONE, une seule fois — hors ligne compris).
        // QR de la réservation : c'est la PERSONNE qui entre qui se note (jamais
        // la réservation, qui resterait « déjà scannée » hors ligne).
        if (enteredGuest) void offline.markScannedOnline(enteredGuest.qr, 'table_guest', enteredGuest.id);
        else void offline.markScannedOnline(qrCode, tableGuest ? 'table_guest' : 'table_reservation', tableGuest?.id ?? reservation.id);
        const enteredName = enteredGuest
          ? tableGuestDoorName(enteredGuest, reservation.full_name, guestWord)
          : doorName;

        setScannedVipReservation({
          ...vipCard(admitted, new Date().toISOString()),
          fullName: enteredName || '',
          ...(enteredGuest ? { tableProgress: tableDoorProgress(enteredGuest.total, enteredGuest.left) } : {}),
          ...(guestProgress ? { tableProgress: guestProgress, tableOf: reservation.full_name || '' } : {}),
        });
        setScanResult('vip_success');
        setOverlayResult('vip_success');
        setOverlayName(enteredName || undefined);
        
        // Check if this is a top 100 client for VIP reservations too
        const topClient = await checkTopClient(reservation.user_id);
        if (topClient) {
          setTopClientInfo(topClient);
          setPendingTicketHolderName(reservation.full_name);
          // En mode rapide la carte affiche le statut top client elle-même,
          // le dialog ne s'ouvre que dans le flux classique.
          if (!rapidModeRef.current) setShowTopClientDialog(true);
        }
        
        fetchStats();
        return;
      }

      // Check for Guest List entry (GL- prefix)
      if (qrCode.startsWith('GL-')) {
        const { data: glEntry, error: glError } = await sig(supabase
          .from('guest_list_entries')
          .select(`
            *,
            guest_lists!inner(event_id, free_before_time, entry_deadline, includes_drink, venue_id, events!inner(title, venue_id, partner_venue_id, organizer_user_id, partner_organizer_id, start_at))
          `)
          .eq('qr_code', qrCode))
          .maybeSingle();
        if (glError) throw glError;

        if (glEntry) {
          // La part et sa soirée, nommées une fois : le reste du bloc les relit
          // une dizaine de fois et PostgREST ne type pas les jointures imbriquées.
          const glList = glEntry.guest_lists as GuestListJoin;
          const glEvent = glList.events;
          const glVerdict = validateGuestListEntry(
            {
              type: 'guest_list_entry',
              id: glEntry.id,
              name: glEntry.full_name,
              status: glEntry.status,
              scanned: glEntry.entry_scanned,
              scannedAt: glEntry.entry_scanned_at,
              // Liste org-scopée ou co-soirée org-led : retomber sur le club de
              // l'event (venue_id puis partner_venue_id).
              venueId: glList.venue_id ?? glEvent.venue_id ?? glEvent.partner_venue_id ?? null,
              // Soirée sans club : l'organisateur porte le périmètre.
              organizerUserId: glEvent.organizer_user_id ?? glEvent.partner_organizer_id ?? null,
              eventId: glList.event_id ?? null,
              entryDeadline: glEntry.entry_deadline || null,
              glDeadline: glList.entry_deadline || null,
              freeBeforeTime: glList.free_before_time || null,
              eventStartAt: glEvent.start_at,
            },
            { scope: doorScope, now: new Date(), mode: 'entry' },
          );

          // Contexte de refus : porteur + soirée, de quoi expliquer au client.
          const glContext: DeniedContext = {
            name: glEntry.full_name,
            eventTitle: (glEntry.guest_lists as { events: { title: string } }).events.title,
          };

          if (glVerdict.status === 'wrong_venue') {
            denyScan(t('bouncer.wrongVenue'), glContext);
            return;
          }
          if (activeTab === 'cancel') {
            denyScan(t('bouncer.cancelTicketsOnly'), glContext);
            return;
          }
          if (isOtherNight(glList.event_id)) {
            denyScan(t('bouncer.otherNight'), glContext);
            return;
          }

          if (glVerdict.status === 'already') {
            setScanResult('already');
            setScannedTicket({
              id: glEntry.id,
              userEmail: glEntry.email,
              fullName: glEntry.full_name,
              quantity: 1,
              eventTitle: (glEntry.guest_lists as GuestListJoin).events.title,
              roundName: t('bouncer.guestListLabel'),
              status: 'paid',
              entryScanned: true,
              entryScannedAt: glEntry.entry_scanned_at,
              includesDrink: (glEntry.guest_lists as GuestListJoin).includes_drink,
              drinkRedeemed: false,
              drinkName: null,
            });
            return;
          }

          if (glVerdict.status === 'cancelled') {
            denyScan(t('guestList.cancelled'), glContext);
            return;
          }

          // Deadline (entrée > guest list > free_before_time) — règle partagée
          // avec le chemin offline, voir computeGuestListDeadline dans rules.ts.
          if (glVerdict.status === 'deadline_passed') {
            denyScan(
              glVerdict.deadlineSource === 'entry' ? t('bouncer.entryDeadlineGeneric') : t('guestList.timeExpired'),
              glContext,
            );
            return;
          }

          // Mark as entered — verrou optimiste « premier scan gagne » : sans le
          // .eq('entry_scanned', false), deux devices qui scannent le même QR à
          // la même seconde comptent l'entrée deux fois (les billets/tables et
          // le chemin offline ont déjà ce garde).
          const glUser = { id: await myUserId() };
          const { data: glUpdated, error: glUpdateError } = await retrySupabaseAction(async () => {
            const res = await sig(supabase
              .from('guest_list_entries')
              .update({
                entry_scanned: true,
                entry_scanned_at: new Date().toISOString(),
                entry_scanned_by: glUser?.id,
                status: 'entered',
              })
              .eq('id', glEntry.id)
              .eq('entry_scanned', false)
              .select('id'));
            if (res.error) throw res.error;
            return res;
          }, retries);
          // Erreur réseau / serveur : on la lève pour que le repli hors ligne
          // (ou le message d'erreur) s'applique — jamais un faux « déjà scanné ».
          if (glUpdateError) throw glUpdateError;

          if ((!glUpdated || glUpdated.length === 0) && !(await scannedByMeJustNow('guest_list_entries', glEntry.id))) {
            // Un autre device vient de scanner cette entrée.
            setScanResult('already');
            setScannedTicket({
              id: glEntry.id,
              userEmail: glEntry.email,
              fullName: glEntry.full_name,
              quantity: 1,
              eventTitle: (glEntry.guest_lists as GuestListJoin).events.title,
              roundName: t('bouncer.guestListLabel'),
              status: 'paid',
              entryScanned: true,
              entryScannedAt: glEntry.entry_scanned_at,
              includesDrink: (glEntry.guest_lists as GuestListJoin).includes_drink,
              drinkRedeemed: false,
              drinkName: null,
            });
            return;
          }

          // La commission « à la tête » du promoteur qui a placé cet invité est
          // enregistrée par la base au moment du scan (trigger
          // record_guest_entry_promoter_conversion), quel que soit le
          // téléphone qui scanne, hors ligne compris.
          void offline.markScannedOnline(qrCode, 'guest_list_entry', glEntry.id);

          // Bouncer view: show entry type info
          const entryType = glEntry.entry_type || 'normal';
          const entryTypeLabel = entryType === 'table' ? t('bouncer.entryTypeTable') : entryType === 'drink' ? t('bouncer.entryTypeDrink') : t('bouncer.entryTypeGuest');
          const includesDrinkFromEntry = entryType === 'drink' || (glEntry.guest_lists as GuestListJoin).includes_drink;

        setScanResult('success');
        setOverlayResult('success');
        setOverlayName(glEntry.full_name || undefined);
        setScannedTicket({
            id: glEntry.id,
            userEmail: glEntry.email,
            fullName: glEntry.full_name,
            quantity: 1,
            eventTitle: (glEntry.guest_lists as GuestListJoin).events.title,
            roundName: entryTypeLabel,
            status: 'paid',
            entryScanned: true,
            entryScannedAt: new Date().toISOString(),
            includesDrink: includesDrinkFromEntry,
            drinkRedeemed: false,
            drinkName: null,
          });
          fetchStats();
          return;
        }
      }

      // No ticket or reservation found
      denyScan(t('bouncer.ticketNotFound'));
    } catch (error) {
      console.error('Error processing scan:', error);
      // Filet : échec réseau en plein scan (connexion tombée entre deux, budget
      // dépassé) → validation offline si le manifeste est disponible. Les scans
      // des WEAK_NETWORK_MS suivants partent directement hors ligne : sans ça,
      // chaque client de la file repayait l'attente du budget avant le repli.
      if (canDecideOffline) {
        if (isNetworkError(error)) weakNetworkUntilRef.current = Date.now() + WEAK_NETWORK_MS;
        await handleOfflineScan(qrCode);
        return;
      }
      denyScan(t('bouncer.scanError'));
    }
  };

  const resetScan = () => {
    // Retard non tranché : rien n'a été consommé, le billet reste valable.
    pendingLateRef.current = null;
    setLateStep('decide');
    setRefundPreview(null);
    setRefundPreviewLoading(false);
    setScannedTicket(null);
    setScannedVipReservation(null);
    setScanResult(null);
    setErrorMessage('');
    setDeniedContext(null);
    setRefundReason('');
    setCustomReason('');
    setBanCustomer(false);
    setTopClientInfo(null);
    setPendingTicketHolderName(undefined);
    // « Scanner le suivant » relance la caméra — sauf depuis l'onglet Liste, où
    // le geste est de taper un nom : y ouvrir le viseur (et redemander
    // l'autorisation caméra) serait exactement ce que cet onglet évite.
    if (activeTab !== 'search') setScanning(true);
  };

  const getRefundReasonLabel = (key: keyof typeof REFUND_REASONS) => {
    return REFUND_REASONS[key]?.[language] || REFUND_REASONS[key]?.en || key;
  };

  const getFinalReason = () => {
    if (refundReason === 'other') {
      return customReason || t('bouncer.otherReason');
    }
    return REFUND_REASONS[refundReason as keyof typeof REFUND_REASONS]?.[language] || refundReason;
  };

  const handleCancelTicket = async () => {
    if (!scannedTicket) return;
    
    const finalReason = getFinalReason();
    if (!finalReason) {
      toast({
        title: t('bouncer.reasonRequired'),
        description: t('bouncer.selectReasonDesc'),
        variant: 'destructive',
      });
      return;
    }
    
    setIsCancelling(true);
    try {
      // QR nominatif : seule la place de cet ami est annulée et remboursée.
      const res = await refundAtDoor(
        scannedTicket.attendeeId
          ? { kind: 'ticket_attendee', id: scannedTicket.attendeeId }
          : { kind: 'ticket', id: scannedTicket.id },
        { reason: finalReason, banCustomer },
      );

      let message = res.refundFailed
        ? t('bouncer.refundFailedDesc')
        : `${t('bouncer.refundAmount')} ${res.refundAmount.toFixed(2)}€`;
      if (banCustomer) {
        message += ` - ${t('bouncer.customerBanned')}`;
      }

      toast({
        title: res.placeRefund ? t('bouncer.placeCancelledToast') : t('bouncer.cancelledToast'),
        description: message,
        variant: res.refundFailed ? 'destructive' : undefined,
      });
      
      setShowCancelConfirm(false);
      resetScan();
    } catch (error: unknown) {
      console.error('Error cancelling ticket:', error);
      const key = doorRefusalKey(error);
      toast({
        title: t('bouncer.cancelError'),
        description: key ? t(key) : (error as { message?: string }).message || t('bouncer.cancelError'),
        variant: 'destructive',
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const reasonLabel = (key: string, custom: string) =>
    key === 'other'
      ? (custom.trim() || t('bouncer.otherReason'))
      : (REFUND_REASONS[key as keyof typeof REFUND_REASONS]?.[language] || REFUND_REASONS[key as keyof typeof REFUND_REASONS]?.en || key);

  const openWarn = (target: FlagTarget) => {
    setWarnTarget(target); setWarnReason(''); setWarnCustom(''); setWarnDialogOpen(true);
  };

  const submitWarn = async () => {
    if (!warnTarget || !venueId || !warnReason) return;
    setWarnProcessing(true);
    try {
      const { error } = await supabase.rpc('staff_warn_customer', {
        p_venue_id: venueId,
        p_user_id: warnTarget.userId ?? null,
        p_email: warnTarget.email,
        p_reason: reasonLabel(warnReason, warnCustom),
        p_details: null,
        p_first_name: null,
        p_last_name: null,
      });
      if (error) throw error;
      toast({ title: t('bouncer.warnIssued'), description: warnTarget.name || warnTarget.email });
      setWarnDialogOpen(false); setWarnTarget(null);
    } catch (err: unknown) {
      toast({ title: t('bouncer.warnError'), description: (err as { message?: string }).message, variant: 'destructive' });
    } finally {
      setWarnProcessing(false);
    }
  };

  const openBan = (target: FlagTarget) => {
    setBanTarget(target); setBanReasonClient(''); setBanCustomReason(''); setBanDialogOpen(true);
  };

  const submitBanClient = async () => {
    if (!banTarget || !venueId || !banReasonClient) return;
    setBanProcessing(true);
    try {
      const { error } = await supabase.rpc('staff_ban_customer', {
        p_venue_id: venueId,
        p_user_id: banTarget.userId ?? null,
        p_email: banTarget.email,
        p_reason: reasonLabel(banReasonClient, banCustomReason),
        p_first_name: null,
        p_last_name: null,
      });
      if (error) throw error;
      toast({ title: t('bouncer.banIssued'), description: banTarget.name || banTarget.email });
      setBanDialogOpen(false); setBanTarget(null);
      if (clientSearched) searchClients();
    } catch (err: unknown) {
      toast({ title: t('bouncer.banError'), description: (err as { message?: string }).message, variant: 'destructive' });
    } finally {
      setBanProcessing(false);
    }
  };

  const searchClients = async () => {
    if (!venueId || !clientQuery.trim()) return;
    setClientSearching(true); setClientSearched(false);
    try {
      const q = clientQuery.trim().toLowerCase().replace(/[%,]/g, '');
      const { data } = await supabase
        .from('venue_customers')
        .select('id, user_id, email, first_name, last_name, is_banned')
        .eq('venue_id', venueId)
        .or(`email.ilike.%${q}%,first_name.ilike.%${q}%,last_name.ilike.%${q}%`)
        .order('last_visit_at', { ascending: false })
        .limit(20);
      setClientResults(data || []);
    } catch {
      setClientResults([]);
    } finally {
      setClientSearching(false); setClientSearched(true);
    }
  };

  const queryLooksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientQuery.trim());

  /**
   * L'UNIQUE instance de Scanner de la page — rendue soit dans le bloc caméra
   * inline (flux classique), soit dans la couche plein écran (mode rapide),
   * jamais les deux. Une seule implémentation du wrapper onScan : la porte du
   * mode rapide (frame gate + cooldown même-code) vit ici.
   * Ne JAMAIS utiliser la prop `paused` : elle démonte le flux caméra.
   */
  const scannerElement = (
    <Scanner
      key={scannerKey}
      onScan={(result) => {
        if (!result) return;

        let value: string | undefined;
        if (typeof result === 'string') {
          value = result;
        } else if (Array.isArray(result) && result[0]) {
          value = (result[0] as { rawValue?: string }).rawValue ?? String(result[0]);
        } else if (typeof (result as unknown as { rawValue?: unknown }).rawValue === 'string') {
          value = (result as unknown as { rawValue: string }).rawValue;
        }

        if (value) {
          if (rapidModeRef.current) {
            // Un scan en cours (ou son verdict encore affiché) : le code n'est
            // pas pris. Le scanner le reproposera sans bip une fois l'écran
            // réarmé — le client suivant passe dès le tap. Le billet qu'on
            // vient de traiter, lui, reste « déjà vu » tant qu'il reste sous la
            // caméra (règle de présence, src/lib/scan/qrPresence.ts) : retiré
            // puis re-présenté, il est relu et affiche « déjà scanné ».
            if (processingRef.current) return false;
            processingRef.current = true;
            setRapidChecking(true);
            onScanSuccess(value);
          } else {
            // Flux classique : les 2-3 frames qui suivent la lecture arrivent
            // avant que la caméra ne soit démontée. Sans ce verrou, le même QR
            // part deux fois : « succès » puis « déjà scanné » qui écrase la carte.
            if (classicLockRef.current) return false;
            classicLockRef.current = true;
            Promise.resolve(onScanSuccess(value)).finally(() => {
              classicLockRef.current = false;
            });
          }
        }
      }}
      onError={(error: unknown) => {
        setCameraIssue(classifyCameraError(error) === 'denied' ? 'denied' : 'unavailable');
      }}
      formats={['qr_code']}
      scanDelay={50}
      styles={{
        container: { width: '100%', height: '100%' },
        video: { width: '100%', height: '100%', objectFit: 'cover' },
      }}
      components={{
        // finder: false — le viseur rouge pointillé de la lib doublonne (et
        // jure) avec notre cadre blanc ; on ne garde que le nôtre.
        finder: false,
      }}
      constraints={{
        facingMode: 'environment',
        width: { ideal: 1280 },
        height: { ideal: 720 },
      }}
    />
  );

  // Panneau « caméra bloquée / indisponible » posé par-dessus le flux (inline
  // ET plein écran). L'agent tape « Ouvrir les Réglages » sur un refus, revient,
  // puis « Réessayer » re-monte le scanner. La saisie manuelle reste dispo à côté.
  const cameraNotice = cameraIssue ? (
    <CameraPermissionNotice
      className="absolute inset-0 z-20"
      denied={cameraIssue === 'denied'}
      onRetry={retryCamera}
      title={t(cameraIssue === 'denied' ? 'camera.blockedTitle' : 'camera.unavailableTitle')}
      body={t(cameraIssue === 'denied' ? 'camera.blockedBody' : 'camera.unavailableBody')}
      openSettingsLabel={t('camera.openSettings')}
      retryLabel={t('camera.retry')}
      webHint={t('camera.webHint')}
    />
  ) : null;

  if (venueLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#000' }}>
        <div
          className="h-12 w-12 animate-spin rounded-full border-2"
          style={{ borderColor: `${BORDER} ${BORDER} ${BORDER} ${RED}` }}
        />
      </div>
    );
  }

  // Un billet hors créneau n'est validé qu'au tap « Accepter » : tant qu'il
  // attend, rien n'est accordé — ni l'entrée affichée en vert, ni la boisson.
  const latePending = scanResult === 'success' && !!scannedTicket?.entryDeadline
    && !scannedTicket.entryScanned
    && computeLateness(scannedTicket.entryDeadline, nowInParis()).isPast;
  // La boisson offerte se donne sur une entrée accordée, jamais sur un
  // « déjà scanné » (deuxième verre) ni sur une carte d'annulation.
  const drinkGrantable = (scanResult === 'success' || scanResult === 'vip_success') && !latePending;
  const drinkTooLate = !!scannedTicket?.drinkCutoff
    && computeLateness(scannedTicket.drinkCutoff, nowInParis()).isPast;

  return (
    // pb : marge basse + indicateur d'accueil iPhone (app Yuno Pro)
    <div className="min-h-screen" style={{ background: '#000', paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 96px)' }}>
      <StaffOnboardingGate />
      {/* Vignette ambiante */}
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{ background: 'radial-gradient(120% 60% at 50% -10%,rgba(255,255,255,.025),transparent 55%)' }}
      />

      {/* Cible tactile ≥44px sur mobile (une main, dans le noir) */}
      <StaffHeader role="bouncer" backButtonClassName="h-11 w-11 flex-none md:h-8 md:w-8" />

      {/* PublicPage n'enveloppe QUE le contenu défilant : le header sticky et les
          éléments `fixed` restent en sibling (un ancêtre transformé casserait
          leur positionnement). */}
      <PublicPage variant="flow">
      <div className="relative z-10 container mx-auto px-3 py-4 space-y-4">
        {/* Statut offline (app Yuno Pro) : réseau + fraîcheur manifeste + file de scans */}
        {isProApp() && offline.enabled && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <OfflinePill label={offline.online ? t('proapp.chrome.online') : t('proapp.chrome.offline')} />
              {offline.manifestReady && offline.manifestAgeMs !== null && (
                <span
                  className="truncate text-[10px] uppercase tracking-wide"
                  style={{ color: !offline.online && offline.manifestAgeMs > 15 * 60 * 1000 ? RED : T3 }}
                >
                  {t('offline.syncedAgo').replace('{min}', String(Math.max(0, Math.round(offline.manifestAgeMs / 60000))))}
                </span>
              )}
            </div>
            {/* Deux chiffres, deux sens — ils ne doivent JAMAIS se confondre :
                « 29 QR » = ce que la porte peut valider sans réseau,
                « 3 en attente » = ce qui reste à remonter au serveur.
                Le badge n'affichait que le second : la porte lisait « 0 » et
                croyait n'avoir rien chargé alors que la soirée entière était
                dans le téléphone. */}
            <button
              onClick={() => {
                // Le geste dit « mets-moi ça à jour » : on ouvre le tiroir ET
                // on relance le téléchargement de la liste dans la foulée.
                setSyncDrawerOpen(true);
                if (navigator.onLine) void offline.refreshManifest();
              }}
              className="inline-flex flex-none min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold tabular-nums"
              style={{
                background: offline.pending > 0 ? 'rgba(251,191,36,0.10)' : INNER_BG,
                border: `1px solid ${offline.pending > 0 ? 'rgba(251,191,36,0.30)' : BORDER}`,
                color: offline.pending > 0 ? '#FBBF24' : T3,
              }}
            >
              <Download className="h-3 w-3 flex-none" />
              <span>{t('offline.qrLoaded').replace('{n}', String(offline.manifestCount))}</span>
              {offline.pending > 0 && (
                <>
                  <span aria-hidden style={{ opacity: 0.5 }}>·</span>
                  <CloudOff className="h-3 w-3 flex-none" />
                  <span>{offline.pending}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Ce soir : consigne, pouls de la porte, équipe, appels */}
        <StaffNightPanel role="bouncer" />

        {/* Stats */}
        <div
          className="flex items-center justify-between gap-3"
          style={{ background: INNER_BG, border: `1px solid ${BORDER}`, borderRadius: 14, padding: '14px 16px' }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Users className="h-5 w-5 flex-none" style={{ color: RED }} />
            <span className="truncate" style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase' }}>{t('bouncer.scannedToday')}</span>
          </div>
          <div className="flex-none tabular-nums" style={{ color: T1, fontSize: 26, fontWeight: 640, letterSpacing: '-0.025em' }}>
            {/* Compte approximatif quand des scans offline attendent la synchro */}
            {offline.pending > 0 ? `≈ ${stats.scanned + offline.pending}` : stats.scanned}
            {/* Attendus : billets, convives des tables, invités — même base que
                le panneau « Ce soir ». */}
            {stats.total > 0 && (
              <span style={{ color: T3, fontSize: 14, fontWeight: 500 }}> / {stats.total}</span>
            )}
          </div>
        </div>

        {/* Signalement d'incident 1-tap → centre de commandement owner */}
        {venueId && <IncidentQuickReport venueId={venueId} eventId={offlineEventId} />}

        {/* Scanner with Tabs */}
        <div style={mainCard}>
          <h3 className="flex items-center gap-2 mb-3" style={{ color: T1, fontSize: 15.5, fontWeight: 600, letterSpacing: '-0.01em' }}>
            <QrCode className="h-4 w-4" style={{ color: RED }} />
            Scanner
          </h3>
            {/* Sélecteur de mode : segmented control custom avec pilule glissante
                (layoutId partagé → la pilule glisse d'un segment à l'autre).
                min-w-0 + truncate sur les libellés : sans ça un libellé long (ES)
                déborde du segment. */}
            <div
              className={`mb-4 grid gap-1 ${TABS.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}
              style={{ padding: 4, borderRadius: 14, background: INNER_BG, border: `1px solid ${BORDER}` }}
            >
              {TABS.map(({ key, icon: Icon, label }) => {
                const isActive = activeTab === key;
                const isDestructive = key === 'cancel';
                const segColor = isActive ? (isDestructive ? RED : T1) : T3;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      if (activeTab === key) return;
                      setActiveTab(key);
                      resetScan();
                      setScanning(false);
                    }}
                    className="relative flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-[10px] px-2"
                    style={{ touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="bouncer-mode-pill"
                        transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 38 }}
                        className="absolute inset-0 rounded-[10px]"
                        style={
                          isDestructive
                            ? {
                                background: 'rgba(232,25,44,0.14)',
                                border: '1px solid rgba(232,25,44,0.38)',
                                boxShadow: '0 1px 0 rgba(255,255,255,.05) inset',
                              }
                            : {
                                background: 'rgba(255,255,255,0.09)',
                                border: '1px solid rgba(255,255,255,0.13)',
                                boxShadow: '0 1px 0 rgba(255,255,255,.07) inset',
                              }
                        }
                      />
                    )}
                    <Icon className="relative h-4 w-4 flex-none" style={{ color: segColor }} />
                    <span className="relative min-w-0 truncate" style={{ color: segColor, fontSize: 12.5, fontWeight: 600 }}>
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Recherche par nom : le filet quand le QR ne passe pas. Le clic
                rejoue le pipeline de scan normal — mêmes règles, même trace. */}
            {activeTab === 'search' && doorPickNotice && (
              <div className="space-y-2" style={{ ...mainCard, padding: 14 }}>
                {doorPickNotice.name && (
                  <p className="truncate" style={{ color: T1, fontSize: 14, fontWeight: 600 }}>
                    <CheckCircle className="mr-1.5 inline h-4 w-4 align-[-3px] text-green-500" />{doorPickNotice.name}
                  </p>
                )}
                {doorPickNotice.includesDrink && (
                  freeDrinkMode !== 'bouncer_notify' ? (
                    <div className="flex items-center gap-2">
                      <Wine className="h-4 w-4 flex-none" style={{ color: RED }} />
                      <span style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{t('bouncer.freeDrinkIncluded')}</span>
                    </div>
                  ) : doorPickNotice.drinkTooLate ? (
                    <div className="p-3 rounded-lg flex items-center gap-3 bg-orange-500/10 border border-orange-500/40">
                      <Wine className="h-5 w-5 flex-none text-orange-500" />
                      <p className="text-sm font-semibold text-orange-500">
                        {t('bouncer.drinkCutoffPassed').replace('{time}', doorPickNotice.drinkCutoff ?? '')}
                      </p>
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg flex items-center gap-3 bg-green-500/15 border-2 border-green-500/50">
                      <Wine className="h-6 w-6 flex-none text-green-500" />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-green-500 text-base">{t('bouncer.giveDrink')}</p>
                        <p className="text-xs text-green-400 mt-0.5">
                          {doorPickNotice.headcount}x — {t('bouncer.giveDrinkDesc')}
                          {doorPickNotice.drinkCutoff ? ` · ${t('bouncer.drinkUntil').replace('{time}', doorPickNotice.drinkCutoff)}` : ''}
                        </p>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
            {activeTab === 'client' && (
              <div className="space-y-4">
                <div className="flex items-start gap-2" style={{ background: 'rgba(96,165,250,0.08)', border: '1px solid rgba(96,165,250,0.25)', borderRadius: 12, padding: 12 }}>
                  <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" style={{ color: '#60A5FA' }} />
                  <div className="min-w-0">
                    <p style={{ color: '#93C5FD', fontSize: 14, fontWeight: 500 }}>{t('bouncer.clientMode')}</p>
                    <p style={{ color: T3, fontSize: 13 }}>{t('bouncer.clientModeDesc')}</p>
                  </div>
                </div>

                <div className="flex gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 pointer-events-none" style={{ color: T3 }} />
                    <input
                      type="text"
                      value={clientQuery}
                      onChange={(e) => setClientQuery(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') searchClients(); }}
                      placeholder={t('bouncer.clientSearchPlaceholder')}
                      className="h-11 w-full pl-9 pr-3 rounded-xl text-[16px] md:h-auto md:py-2.5 md:text-[13px]"
                      style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T1, outline: 'none' }}
                    />
                  </div>
                  <Button className="h-11 flex-none md:h-10" onClick={searchClients} disabled={clientSearching || !clientQuery.trim()}>
                    {clientSearching ? '...' : t('bouncer.search')}
                  </Button>
                </div>

                {clientSearched && clientResults.length === 0 && (
                  <div className="text-center py-8 space-y-3">
                    <p style={{ color: T3, fontSize: 13 }}>{t('bouncer.clientNoResults')}</p>
                    {queryLooksLikeEmail && (
                      <Button
                        variant="destructive"
                        onClick={() => openBan({ email: clientQuery.trim().toLowerCase() })}
                      >
                        <UserX className="h-4 w-4 mr-2" />
                        {t('bouncer.banThisEmail')}
                      </Button>
                    )}
                  </div>
                )}

                {clientResults.map((c) => {
                  const cName = [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;
                  return (
                    <div key={c.id} className="flex items-center gap-2 p-3 rounded-xl sm:gap-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate" style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{cName}</span>
                          {c.is_banned && (
                            <span className="flex-none whitespace-nowrap" style={{ background: 'rgba(232,25,44,0.12)', color: RED, fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 999 }}>
                              {t('bouncer.bannedBadge')}
                            </span>
                          )}
                        </div>
                        <p className="truncate" style={{ color: T3, fontSize: 12 }}>{c.email}</p>
                      </div>
                      {/* Actions : bloc non compressible, cibles ≥44px sur mobile */}
                      <div className="flex flex-none items-center gap-2">
                        <Button variant="outline" size="sm" className="h-11 shrink-0 px-2.5 md:h-9 md:px-3"
                          onClick={() => openWarn({ userId: c.user_id, email: c.email, name: cName })}>
                          <AlertTriangle className="h-3.5 w-3.5 mr-1.5" />{t('bouncer.warn')}
                        </Button>
                        {!c.is_banned && (
                          <Button variant="destructive" size="sm" className="h-11 shrink-0 px-2.5 md:h-9 md:px-3"
                            onClick={() => openBan({ userId: c.user_id, email: c.email, name: cName })}>
                            <Ban className="h-3.5 w-3.5 mr-1.5" />{t('bouncer.ban')}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeTab === 'cancel' && !scanResult && (
              <div className="mb-4" style={{ background: 'rgba(232,25,44,0.1)', border: '1px solid rgba(232,25,44,0.3)', borderRadius: 12, padding: 12 }}>
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" style={{ color: RED }} />
                  <div className="min-w-0">
                    <p style={{ color: RED, fontSize: 14, fontWeight: 500 }}>{t('bouncer.cancelMode')}</p>
                    <p style={{ color: T3, fontSize: 13 }}>
                      {t('bouncer.cancelModeDesc')}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* QR Scanner — hidden in client search mode.
                En recherche par nom, la caméra et le bouton « Scanner » sont
                masqués plus bas (le geste est de taper un nom), mais le panneau
                de verdict reste rendu : un refus (heure limite dépassée, déjà
                entré, mauvais club) doit s'afficher aussi pour une entrée
                manuelle, sinon le videur ne saurait pas pourquoi ça a bloqué. */}
            {activeTab !== 'client' && (<>
            <div className="mb-4 space-y-4">
              {scanning && !rapidMode && (
                /* Hauteur définie : sans elle le height:100% du Scanner ne résout pas et
                   la caméra retombe sur son ratio natif (bandes noires, viseur riquiqui). */
                <div
                  className={`relative rounded-lg overflow-hidden border-2 bg-black ${activeTab === 'cancel' ? 'border-destructive/50' : 'border-primary/50'}`}
                  style={{ height: 'clamp(300px, 46vh, 440px)' }}
                >
                  {scannerElement}
                  {cameraNotice}

                  {/* Viseur : cadre centré pour aligner le QR dans le noir */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div
                      className="rounded-2xl"
                      style={{
                        width: 'min(62%, 220px)',
                        aspectRatio: '1 / 1',
                        border: `2px solid ${activeTab === 'cancel' ? 'rgba(232,25,44,0.85)' : 'rgba(255,255,255,0.85)'}`,
                        boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)',
                      }}
                    />
                  </div>
                </div>
              )}

              {!scanResult && !rapidMode && activeTab !== 'search' && (
                scanning ? (
                  <Button onClick={stopScanning} variant="outline" size="lg" className="w-full">
                    {t('bouncer.stopScanning')}
                  </Button>
                ) : (
                  <Button
                    onClick={() => {
                      // Onglet Entrée : le scan démarre en mode rapide plein
                      // écran. L'onglet Annuler garde le flux inline classique.
                      if (activeTab === 'entry') {
                        rapidModeRef.current = true;
                        setRapidMode(true);
                      }
                      startScanning();
                    }}
                    className="w-full"
                    size="lg"
                    disabled={isRequestingCamera}
                    variant={activeTab === 'cancel' ? 'destructive' : 'default'}
                  >
                    {isRequestingCamera ? (
                      <>
                        <div className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        {t('bouncer.requestingCamera')}
                      </>
                    ) : (
                      <>
                        <Camera className="mr-2 h-5 w-5" />
                        {activeTab === 'cancel' ? t('bouncer.scanToCancel') : t('bouncer.startScanning')}
                      </>
                    )}
                  </Button>
                )
              )}
            </div>

            <AnimatePresence mode="wait">
              {!rapidMode && scanResult && (
                <motion.div
                  ref={resultCardRef}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="space-y-4"
                >
                  {/* Result Banner */}
                  <div className={`p-5 md:p-6 rounded-lg text-center ${
                    latePending
                      ? 'bg-orange-500/20 border border-orange-500'
                      : scanResult === 'success' || scanResult === 'vip_success'
                      ? 'bg-green-500/20 border border-green-500' 
                      : scanResult === 'already'
                      ? 'bg-yellow-500/20 border border-yellow-500'
                      : scanResult === 'cancel_ready'
                      ? 'bg-orange-500/20 border border-orange-500'
                      : 'bg-red-500/20 border border-red-500'
                  }`}>
                    {/* Hors créneau pas encore tranché : rien n'est validé tant que le
                        videur n'a pas tapé « Accepter » — jamais un vert trompeur. */}
                    {scanResult === 'success' && latePending && (
                      <>
                        <AlertTriangle className="h-16 w-16 text-orange-500 mx-auto mb-3" />
                        <h3 className="text-xl font-bold text-orange-500">{t('bouncer.outOfSlot')}</h3>
                      </>
                    )}
                    {scanResult === 'success' && !latePending && (
                      <>
                        <CheckCircle className="h-16 w-16 text-green-500 mx-auto mb-3" />
                        <h3 className="text-xl font-bold text-green-500">{t('bouncer.entryApproved')}</h3>
                      </>
                    )}
                    {scanResult === 'vip_success' && (
                      <>
                        <CheckCircle className="h-16 w-16 text-amber-500 mx-auto mb-3" />
                        <h3 className="text-xl font-bold text-amber-500">VIP - {t('bouncer.entryApproved')}</h3>
                        {tableProgressText(scannedVipReservation?.tableProgress, false, scannedVipReservation?.tableOf) && (
                          <p className="text-sm font-semibold text-amber-400 mt-2">{tableProgressText(scannedVipReservation?.tableProgress, false, scannedVipReservation?.tableOf)}</p>
                        )}
                      </>
                    )}
                    {scanResult === 'already' && (
                      <>
                        <XCircle className="h-16 w-16 text-yellow-500 mx-auto mb-3" />
                        <h3 className="text-xl font-bold text-yellow-500">{t('bouncer.alreadyScanned')}</h3>
                        {tableProgressText(scannedVipReservation?.tableProgress, true, scannedVipReservation?.tableOf) && (
                          <p className="text-sm font-semibold text-yellow-400 mt-2">{tableProgressText(scannedVipReservation?.tableProgress, true, scannedVipReservation?.tableOf)}</p>
                        )}
                      </>
                    )}
                    {scanResult === 'cancel_ready' && (
                      <>
                        <Ban className="h-16 w-16 text-orange-500 mx-auto mb-3" />
                        <h3 className="text-xl font-bold text-orange-500">{t('bouncer.readyToCancel')}</h3>
                        <p className="text-sm text-orange-400 mt-2">
                          {t('bouncer.refund90')}
                        </p>
                      </>
                    )}
                    {scanResult === 'error' && (
                      <>
                        <XCircle className="h-16 w-16 text-red-500 mx-auto mb-3" />
                        <h3 className="text-xl font-bold text-red-500">{t('bouncer.entryDenied')}</h3>
                        <p className="text-sm text-red-400 mt-2">{errorMessage}</p>
                        {(deniedContext?.name || deniedContext?.eventTitle) && (
                          /* Qui est devant la porte et pour quelle soirée : sans
                             ça le videur lit un motif nu et ne peut rien
                             expliquer au client. */
                          <div className="mt-3 pt-3 border-t border-red-500/30">
                            {deniedContext.name && (
                              <p className="text-sm font-semibold text-white/90 truncate">{deniedContext.name}</p>
                            )}
                            {deniedContext.eventTitle && (
                              <p className="text-xs text-white/50 truncate mt-0.5">{deniedContext.eventTitle}</p>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Ticket Details */}
                  {scannedTicket && (
                    <div style={mainCard} className="space-y-3">
                        {/* Entry deadline alert */}
                        {scannedTicket.entryDeadline && (() => {
                          // Arithmétique du retard partagée avec le feedback du mode rapide.
                          const { isPast: isPastDeadline, lateLabel } = computeLateness(scannedTicket.entryDeadline!, nowInParis());

                          return isPastDeadline ? (
                            <div className="space-y-3">
                              <div className="p-4 rounded-lg bg-orange-500/15 border border-orange-500/40">
                                <div className="flex items-center gap-3">
                                  <AlertTriangle className="h-7 w-7 text-orange-500 shrink-0" />
                                  <div className="min-w-0 flex-1">
                                    <p className="font-bold text-orange-500">{t('bouncer.outOfSlot')}</p>
                                    <p className="text-xs text-orange-400">
                                      {t('tickets.entryBefore')} {scannedTicket.entryDeadline}
                                    </p>
                                    <p className="text-sm font-semibold text-orange-500 mt-1">
                                      +{lateLabel} {t('bouncer.late')}
                                    </p>
                                  </div>
                                </div>
                                  </div>
                              {scanResult === 'success' && !scannedTicket.entryScanned && (() => {
                                // Deux temps : laisser entrer ou refuser ; refusé,
                                // rembourser ou non. Rien n'est écrit avant un choix.
                                const pending = pendingLateRef.current;
                                const who = scannedTicket.fullName || scannedTicket.userEmail;
                                const isPlace = pending?.kind === 'ticket_attendee';
                                const orderQty = scannedTicket.headcount ?? scannedTicket.quantity;

                                if (lateStep === 'decide') return (
                                  /* Empilé sur mobile : deux libellés longs ne tiennent pas en demi-colonne à 390px */
                                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <Button
                                      variant="destructive"
                                      className="h-auto min-h-[48px] whitespace-normal py-3 leading-tight"
                                      disabled={lateDecisionBusy || isCancelling}
                                      onClick={() => void startLateRefusal()}
                                    >
                                      <XCircle className="h-4 w-4 mr-2 flex-none" />
                                      {t('bouncer.denyEntry')}
                                    </Button>
                                    <Button
                                      className="h-auto min-h-[48px] whitespace-normal bg-green-600 py-3 leading-tight text-snow hover:bg-green-700"
                                      disabled={lateDecisionBusy || isCancelling || scannedTicket.entryScanned}
                                      // Laisser entrer = l'entrée est validée MAINTENANT (même
                                      // verrou « premier scan gagne » que le scan normal).
                                      onClick={() => void letLateIn(who, lateLabel)}
                                    >
                                      <CheckCircle className="h-4 w-4 mr-2 flex-none" />
                                      {t('bouncer.letIn')}
                                    </Button>
                                  </div>
                                );

                                return (
                                  <div className="space-y-3">
                                    <div className="rounded-lg p-3" style={{ background: 'rgba(232,25,44,0.1)', border: '1px solid rgba(232,25,44,0.3)' }}>
                                      <p className="text-sm font-bold" style={{ color: RED }}>{t('bouncer.entryDenied')}</p>
                                      <p className="mt-1 text-sm" style={{ color: T1 }}>{t('bouncer.refundQuestion').replace('{name}', who)}</p>
                                      <p className="mt-1 text-xs" style={{ color: T2 }}>
                                        {isPlace
                                          ? t('bouncer.refundScopePlace')
                                          : refundPreview?.scope === 'remaining'
                                            ? t('bouncer.refundScopeRemaining').replace('{n}', String(orderQty))
                                          : orderQty > 1
                                            ? t('bouncer.refundScopeOrder').replace('{n}', String(orderQty))
                                            : t('bouncer.refundScopeTicket')}
                                      </p>
                                    </div>
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                      <Button
                                        variant="destructive"
                                        className="h-auto min-h-[48px] whitespace-normal py-3 leading-tight"
                                        disabled={isCancelling || refundPreviewLoading || !pending}
                                        onClick={async () => {
                                          if (await refundLate(who, lateLabel)) { resetScan(); setScanning(false); }
                                        }}
                                      >
                                        {isCancelling
                                          ? '...'
                                          : refundPreview
                                            ? `${t('bouncer.refundYes')} · ${refundPreview.amount.toFixed(2)}€`
                                            : t('bouncer.refundYes')}
                                      </Button>
                                      <Button
                                        variant="secondary"
                                        className="h-auto min-h-[48px] whitespace-normal py-3 leading-tight"
                                        disabled={isCancelling}
                                        onClick={() => { refuseLateNoRefund(who); resetScan(); setScanning(false); }}
                                      >
                                        {t('bouncer.refundNo')}
                                      </Button>
                                    </div>
                                    <button
                                      type="button"
                                      className="w-full text-center text-xs underline underline-offset-2"
                                      style={{ color: T3 }}
                                      disabled={isCancelling}
                                      onClick={() => setLateStep('decide')}
                                    >
                                      {t('bouncer.backToDecision')}
                                    </button>
                                  </div>
                                );
                              })()}
                            </div>
                          ) : (
                            <div className="p-3 rounded-lg flex items-center gap-3" style={{ background: 'rgba(52,211,153,0.1)', border: '1px solid rgba(52,211,153,0.25)' }}>
                              <Clock className="h-5 w-5 shrink-0" style={{ color: POS }} />
                              <p className="text-sm flex items-center gap-1" style={{ color: POS }}>
                                {t('tickets.entryBefore')} {scannedTicket.entryDeadline}
                                <CheckCircle className="h-3.5 w-3.5" />
                              </p>
                            </div>
                          );
                        })()}

                        {/* Nom + email : min-w-0 + truncate, sinon un nom long casse la ligne en min-content */}
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 flex-none" style={{ color: T3 }} />
                          <div className="min-w-0 flex-1">
                            {scannedTicket.fullName && (
                              <span className="block truncate" style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{scannedTicket.fullName}</span>
                            )}
                            <span className="block truncate" style={{ color: T3, fontSize: 13 }}>{scannedTicket.userEmail}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <span className="flex-none" style={{ color: T3, fontSize: 13 }}>{t('bouncer.event')}</span>
                          <span className="min-w-0 truncate text-right" style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{scannedTicket.eventTitle}</span>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <span className="flex-none" style={{ color: T3, fontSize: 13 }}>{t('bouncer.ticketType')}</span>
                          <span className="min-w-0 truncate" style={{ background: C_FAINT, border: `1px solid ${BORDER}`, color: T1, fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 999 }}>{scannedTicket.roundName}</span>
                        </div>

                        {scannedTicket.entryDeadline && (
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-1.5" style={{ color: T3, fontSize: 13 }}>
                              <Clock className="h-3.5 w-3.5 flex-none" />
                              <span className="truncate">{t('tickets.entryDeadline')}</span>
                            </span>
                            <span className="flex-none tabular-nums" style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{scannedTicket.entryDeadline}</span>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate" style={{ color: T3, fontSize: 13 }}>{t('bouncer.quantity')}</span>
                          <span className="flex-none tabular-nums" style={{ color: T1, fontSize: 18, fontWeight: 700 }}>{scannedTicket.headcount ?? scannedTicket.quantity}x</span>
                        </div>

                        {scannedTicket.entryScannedAt && scanResult === 'already' && (
                          <div className="flex items-center justify-between gap-3" style={{ color: '#FCD34D' }}>
                            <span className="min-w-0 truncate" style={{ fontSize: 13 }}>{t('bouncer.scannedAt')}</span>
                            <span className="flex-none tabular-nums" style={{ fontSize: 13 }}>
                              {format(new Date(scannedTicket.entryScannedAt), 'HH:mm', { locale: dateLocale })}
                            </span>
                          </div>
                        )}

                        {scannedTicket.includesDrink && drinkGrantable && (
                          <div className="pt-3" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                            {freeDrinkMode === 'bouncer_notify' && drinkTooLate ? (
                              <div className="p-3 rounded-lg flex items-center gap-3 bg-orange-500/10 border border-orange-500/40">
                                <Wine className="h-5 w-5 flex-none text-orange-500" />
                                <p className="text-sm font-semibold text-orange-500">
                                  {t('bouncer.drinkCutoffPassed').replace('{time}', scannedTicket.drinkCutoff ?? '')}
                                </p>
                              </div>
                            ) : freeDrinkMode === 'bouncer_notify' ? (
                              <div className="p-4 rounded-lg bg-green-500/15 border-2 border-green-500/50">
                                <div className="flex items-center gap-3">
                                  <div className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-green-500/20">
                                    <Wine className="h-6 w-6 text-green-500" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="font-bold text-green-500 text-base">{t('bouncer.giveDrink')}</p>
                                    <p className="text-xs text-green-400 mt-0.5">
                                      {scannedTicket.headcount ?? scannedTicket.quantity}x — {t('bouncer.giveDrinkDesc')}
                                      {scannedTicket.drinkCutoff ? ` · ${t('bouncer.drinkUntil').replace('{time}', scannedTicket.drinkCutoff)}` : ''}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 flex-wrap">
                                <Wine className="h-4 w-4 flex-none" style={{ color: RED }} />
                                <span style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{t('bouncer.freeDrinkIncluded')}</span>
                                {scannedTicket.drinkRedeemed ? (
                                  <span className="flex-none whitespace-nowrap" style={{ background: C_FAINT, border: `1px solid ${BORDER}`, color: T2, fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 999 }}>
                                    {t('bouncer.drinkRedeemed')}
                                  </span>
                                ) : (
                                  <span className="flex-none whitespace-nowrap" style={{ background: 'rgba(52,211,153,0.12)', border: '1px solid rgba(52,211,153,0.25)', color: POS, fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 999 }}>
                                    {t('bouncer.drinkPending')}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Warn this customer (no ticket cancel) — entry context only.
                            Registre du CLUB : masqué sur une soirée sans club, où il ne ferait rien. */}
                        {(scanResult === 'success' || scanResult === 'already') && venueId && (
                          <button
                            onClick={() => openWarn({ userId: scannedTicket.userId, email: scannedTicket.userEmail, name: scannedTicket.fullName })}
                            className="w-full mt-1 min-h-[44px] py-2.5 px-3 rounded-xl text-[13px] font-medium flex items-center justify-center gap-2"
                            style={{ background: 'rgba(252,211,77,0.08)', border: '1px solid rgba(252,211,77,0.25)', color: '#FCD34D' }}
                          >
                            <AlertTriangle className="h-4 w-4 flex-none" />
                            {t('bouncer.warnThisCustomer')}
                          </button>
                        )}
                    </div>
                  )}

                  {/* VIP Reservation Details */}
                  {scannedVipReservation && (
                    <div style={{ ...mainCard, borderLeft: '4px solid #FCD34D' }} className="space-y-3">
                        <span className="inline-block" style={{ background: 'rgba(234,179,8,0.12)', border: '1px solid rgba(234,179,8,0.3)', color: '#FCD34D', fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999 }}>VIP</span>

                        {/* Nom / zone / pack : contenu client → truncate + colonne droite non compressible */}
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 flex-none" style={{ color: T3 }} />
                          <span className="min-w-0 truncate" style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{scannedVipReservation.fullName}</span>
                        </div>

                        {scannedVipReservation.userEmail && (
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 truncate" style={{ color: T3, fontSize: 12 }}>{scannedVipReservation.userEmail}</span>
                          </div>
                        )}

                        {scannedVipReservation.eventTitle && (
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex-none" style={{ color: T3, fontSize: 13 }}>{t('bouncer.event')}</span>
                            <span className="min-w-0 truncate text-right" style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{scannedVipReservation.eventTitle}</span>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3">
                          <span className="flex-none" style={{ color: T3, fontSize: 13 }}>Zone</span>
                          <span className="min-w-0 truncate" style={{ background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.25)', color: '#FCD34D', fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 999 }}>{scannedVipReservation.zoneName}</span>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <span className="flex-none" style={{ color: T3, fontSize: 13 }}>Pack</span>
                          <span className="min-w-0 truncate" style={{ background: C_FAINT, border: `1px solid ${BORDER}`, color: T1, fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 999 }}>{scannedVipReservation.packName}</span>
                        </div>

                        {scannedVipReservation.arrivalDeadline && (
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex-none flex items-center gap-1.5" style={{ color: T3, fontSize: 13 }}><Clock className="h-3.5 w-3.5" />{t('bouncer.arrivalDeadline')}</span>
                            <span className="flex-none tabular-nums" style={{ background: 'rgba(234,179,8,0.15)', border: '1px solid rgba(234,179,8,0.35)', color: '#FCD34D', fontSize: 13, fontWeight: 700, padding: '3px 10px', borderRadius: 999 }}>{scannedVipReservation.arrivalDeadline}</span>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate" style={{ color: T3, fontSize: 13 }}>{t('vipTable.guests')}</span>
                          <div className="flex flex-none items-center gap-1 tabular-nums" style={{ color: T1, fontSize: 18, fontWeight: 700 }}>
                            <Users className="h-4 w-4" />
                            {scannedVipReservation.guestCount}
                          </div>
                        </div>

                        <div className="pt-3" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                          <div className="flex items-center justify-between gap-3">
                            <span className="min-w-0 truncate" style={{ color: T3, fontSize: 13 }}>{t('tickets.remainingOnSite')}</span>
                            <span className="flex-none tabular-nums" style={{ color: '#FCD34D', fontSize: 18, fontWeight: 700 }}>
                              {(scannedVipReservation.totalPrice - scannedVipReservation.deposit).toFixed(2)}€
                            </span>
                          </div>
                        </div>
                    </div>
                  )}

                  {/* Cancellation Action Buttons */}
                  {scanResult === 'cancel_ready' && scannedTicket ? (
                    <div className="space-y-4">
                      {/* Price breakdown */}
                       {(() => {
                        const total = scannedTicket.totalPrice || 0;
                        const yunoFee = scannedTicket.serviceFee || 0;
                        const stripeFee = calcStripeFee(total);
                        // Le montant rendu est celui de staff-cancel (aperçu) ; l'estimation
                        // locale ne sert qu'en attendant, et jamais pour une place seule.
                        const someEntered = refundPreview?.scope === 'remaining';
                        const netRefund = refundPreview?.amount
                          ?? (scannedTicket.attendeeId ? null : Math.max(0, Math.round((total - yunoFee - stripeFee) * 100) / 100));
                        return (
                          <div style={{ background: INNER_BG, border: `1px solid ${BORDER}`, borderRadius: 12, padding: 12 }}>
                            {scannedTicket.attendeeId || someEntered ? (
                              <p className="mb-2" style={{ color: T2, fontSize: 13 }}>
                                {scannedTicket.attendeeId
                                  ? t('bouncer.refundScopePlace')
                                  : t('bouncer.refundScopeRemaining').replace('{n}', String(scannedTicket.headcount ?? scannedTicket.quantity))}
                              </p>
                            ) : (<>
                            <div className="flex items-center justify-between gap-3 mb-2">
                              <span className="min-w-0 truncate" style={{ color: T3, fontSize: 13 }}>{t('bouncer.originalPrice')}</span>
                              <span className="flex-none tabular-nums" style={{ color: T1, fontSize: 14, fontWeight: 500 }}>{total.toFixed(2)}€</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 mb-2">
                              <span className="min-w-0 truncate" style={{ color: T3, fontSize: 13 }}>{t('bouncer.feeYuno')}</span>
                              <span className="flex-none tabular-nums" style={{ color: RED, fontSize: 14, fontWeight: 500 }}>-{yunoFee.toFixed(2)}€</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 mb-2">
                              <span className="min-w-0 truncate" style={{ color: T3, fontSize: 13 }}>{t('bouncer.feeStripe')}</span>
                              <span className="flex-none tabular-nums" style={{ color: RED, fontSize: 14, fontWeight: 500 }}>-{stripeFee.toFixed(2)}€</span>
                            </div>
                            </>)}
                            <div className="flex items-center justify-between gap-3 pt-2" style={{ borderTop: `1px solid ${F_BORDER}` }}>
                              <span className="min-w-0 truncate" style={{ color: T1, fontSize: 13, fontWeight: 500 }}>{t('bouncer.customerRefund')}</span>
                              <span className="flex-none tabular-nums" style={{ color: POS, fontSize: 14, fontWeight: 700 }}>
                                {netRefund == null ? (refundPreviewLoading ? '…' : '—') : `${netRefund.toFixed(2)}€`}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Reason selection */}
                      <div className="space-y-3">
                        <Label style={{ color: T1, fontSize: 13, fontWeight: 500 }}>
                          {t('bouncer.refusalReason')} *
                        </Label>
                        <Select value={refundReason} onValueChange={setRefundReason}>
                          <SelectTrigger>
                            <SelectValue placeholder={t('bouncer.selectReason')} />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(REFUND_REASONS).map(([key, labels]) => (
                              <SelectItem key={key} value={key}>
                                {labels[language] || labels.en}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        
                        {refundReason === 'other' && (
                          <Textarea
                            placeholder={t('bouncer.specifyReason')}
                            value={customReason}
                            onChange={(e) => setCustomReason(e.target.value)}
                            className="mt-2"
                          />
                        )}
                      </div>

                      {/* Ban checkbox */}
                      <div className="flex items-start gap-3" style={{ background: 'rgba(232,25,44,0.1)', border: '1px solid rgba(232,25,44,0.3)', borderRadius: 12, padding: 12 }}>
                        <Checkbox
                          id="ban-customer"
                          className="mt-0.5 shrink-0"
                          checked={banCustomer}
                          onCheckedChange={(checked) => setBanCustomer(checked as boolean)}
                        />
                        <div className="min-w-0 space-y-1">
                          <Label htmlFor="ban-customer" className="cursor-pointer" style={{ color: RED, fontSize: 13, fontWeight: 500 }}>
                            {t('bouncer.banCustomer')}
                          </Label>
                          <p style={{ color: T3, fontSize: 12 }}>
                            {t('bouncer.banDesc')}
                          </p>
                        </div>
                      </div>

                      <Button 
                        variant="destructive" 
                        className="w-full" 
                        size="lg"
                        onClick={() => setShowCancelConfirm(true)}
                        disabled={!refundReason || (refundReason === 'other' && !customReason)}
                      >
                        <Ban className="mr-2 h-5 w-5" />
                        {banCustomer ? t('bouncer.cancelAndBan') : t('bouncer.confirmCancellation')}
                      </Button>
                      <Button onClick={resetScan} variant="outline" className="w-full">
                        {t('bouncer.back')}
                      </Button>
                    </div>
                  ) : (
                    <Button onClick={resetScan} className="w-full" size="lg">
                      <RefreshCw className="mr-2 h-5 w-5" />
                      {t('bouncer.scanNext')}
                    </Button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
            {/* La liste vient APRÈS la carte de verdict : un hors créneau ou un
                refus choisi dans la liste s'affiche au-dessus d'elle, là où le
                videur regarde. Sous 27 noms, il ne le voyait jamais (27/10). */}
            {activeTab === 'search' && (
              <div className={scanResult && !rapidMode ? 'mt-4' : undefined}>
                <DoorSearchPanel eventId={offlineEventId} onPick={handleDoorPick} enteredQr={doorEnteredQr} />
              </div>
            )}
            </>)}
        </div>
      </div>
      </PublicPage>

      {/* ── Mode scan rapide plein écran (onglet Entrée) ─────────────────────
          z-[45] : au-dessus du header sticky (z-40), SOUS les dialogs (z-50)
          pour que TopClientDialog et « Avertir » restent utilisables par-dessus. */}
      {rapidMode && (
        <div className="fixed inset-0 z-[45] bg-black" style={{ touchAction: 'manipulation' }}>
          {/* Caméra plein écran : l'unique instance de Scanner vit ici tant que le mode rapide est actif */}
          <div className="absolute inset-0">
            {scannerElement}
            {cameraNotice}
          </div>

          {/* Viseur centré */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className="rounded-2xl"
              style={{
                width: 'min(70%, 280px)',
                aspectRatio: '1 / 1',
                border: '2px solid rgba(255,255,255,0.85)',
                boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)',
              }}
            />
          </div>

          {/* Barre du haut : quitter + compteur d'entrées, sur un dégradé.
              z-30 : reste au-dessus du panneau caméra bloquée (z-20) pour que
              l'agent puisse toujours sortir du mode rapide même caméra refusée. */}
          <div
            className="absolute inset-x-0 top-0 z-30 flex items-center justify-between px-4 pb-6"
            style={{
              paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)',
              background: 'linear-gradient(180deg, rgba(0,0,0,0.6) 0%, transparent 100%)',
            }}
          >
            <button
              type="button"
              aria-label={t('bouncer.exitScan')}
              onClick={closeRapid}
              className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-white/10 border border-white/15"
              style={{ touchAction: 'manipulation' }}
            >
              <X className="h-5 w-5 text-white" />
            </button>
            {/* Compteur live : fetchStats() tourne déjà après chaque scan */}
            <div className="flex flex-none items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1.5">
              <Users className="h-4 w-4 text-white/70" />
              <span className="tabular-nums text-sm font-semibold text-white">{stats.scanned}</span>
            </div>
          </div>

          {/* QR lu, verdict en route : retour immédiat, au centre du viseur. */}
          {rapidChecking && !scanResult && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <span
                role="status"
                className="flex items-center gap-2.5 rounded-full px-5 py-3 text-[15px] font-semibold text-white"
                style={{ background: 'rgba(0,0,0,0.78)', border: '1px solid rgba(255,255,255,0.18)' }}
              >
                <Loader2 className="h-5 w-5 animate-spin" />
                {t('bouncer.rapidChecking')}
              </span>
            </div>
          )}

          {/* Consigne bas d'écran pendant la visée */}
          {!scanResult && !rapidChecking && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 px-6 text-center"
              style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)', color: T2, fontSize: 14 }}
            >
              {t('bouncer.rapidHint')}
            </div>
          )}

          {/* Feedback : carte centrée OPAQUE par-dessus la caméra assombrie.
              Le lavis translucide plein écran était illisible sur le flux
              caméra (retour terrain) — le verdict vit sur un aplat solide.
              Un tap n'importe où avance ; les boutons internes stoppent la
              propagation. */}
          <AnimatePresence>
            {scanResult && scanResult !== 'cancel_ready' && (() => {
              const late = scanResult === 'success' && scannedTicket?.entryDeadline && !scannedTicket.entryScanned
                ? computeLateness(scannedTicket.entryDeadline, nowInParis())
                : null;
              // Une fois « Laisser entrer » touché, la carte redevient une entrée validée.
              const isLate = !!late?.isPast && !scannedTicket?.entryScanned;
              /* Ambre/jaune : texte sombre, sinon le verdict est illisible */
              const dark = scanResult === 'vip_success' || scanResult === 'already';
              const cardBg = scanResult === 'success' ? (isLate ? '#C2410C' : '#16A34A')
                : scanResult === 'vip_success' ? '#F59E0B'
                : scanResult === 'already' ? '#EAB308'
                : '#DC2626';
              const fg = dark ? '#1a1a1a' : '#ffffff';
              const fgSoft = dark ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.78)';
              const innerBg = dark ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.15)';
              const pillBg = dark ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.16)';
              const pillBorder = dark ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.28)';
              /* Repli overlayName : le chemin offline ne peuple pas scannedTicket
                 pour un billet simple, seul le nom du manifeste est connu. */
              const holder = scannedTicket
                ? (scannedTicket.fullName || scannedTicket.userEmail)
                : (scannedVipReservation?.fullName || overlayName);
              const scannedAtRaw = scannedTicket?.entryScannedAt || scannedVipReservation?.entryScannedAt;
              /* Combien de personnes CE QR fait entrer, en très gros : la carte
                 d'un billet seul et celle d'un QR de groupe se ressemblaient
                 (« 1x » / « 2x » en petit), le videur ne voyait pas qu'il
                 devait laisser passer tout le groupe (test du 27/10). */
              const people = scannedTicket ? (scannedTicket.headcount ?? scannedTicket.quantity ?? 1) : 1;
              const orderSize = scannedTicket?.quantity ?? 1;
              const isGroupQr = !!scannedTicket && !scannedTicket.placeOf && orderSize >= 2;
              // Une personne = un billet : le rang dans la commande (« Billet 2
              // sur 3 ») n'aidait pas le videur (Paul, 27/10). Seul l'ancien QR de
              // groupe (commandes d'avant le 21/10) garde sa ligne.
              const peopleSub = !scannedTicket ? null
                : scannedTicket.wholeLeft !== undefined
                    // QR de la commande : une personne par scan, on dit combien restent.
                    ? (scannedTicket.wholeLeft > 0
                        ? t('bouncer.wholeQrLeft').replace('{n}', String(scannedTicket.wholeLeft)).replace('{total}', String(orderSize))
                        : t('bouncer.wholeQrLast').replace('{total}', String(orderSize)))
                : isGroupQr
                    ? (people < orderSize
                        ? t('bouncer.groupQrPartial')
                            .replace('{n}', String(orderSize - people))
                            .replace('{total}', String(orderSize))
                        : t('bouncer.groupQr').replace('{total}', String(orderSize)))
                    : null;
              return (
                <motion.div
                  key={scanResult}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  transition={{ duration: 0.12 }}
                  className="absolute inset-0 flex items-center justify-center bg-black/60"
                  style={{ willChange: 'opacity', touchAction: 'manipulation' }}
                >
                  <motion.div
                    initial={reducedMotion ? { opacity: 0 } : { scale: 0.92, opacity: 0 }}
                    animate={reducedMotion ? { opacity: 1 } : { scale: 1, opacity: 1 }}
                    transition={reducedMotion ? { duration: 0.12 } : { type: 'spring', stiffness: 420, damping: 26 }}
                    className="mx-6 w-full max-w-[340px] rounded-[28px] p-6 text-center"
                    style={{ background: cardBg, boxShadow: '0 24px 60px -12px rgba(0,0,0,0.7)', willChange: 'transform, opacity' }}
                  >
                    {/* Hors créneau pas encore tranché : RIEN n'est validé (le billet
                        n'est pas consommé). Une coche et « Entrée validée » faisaient
                        entrer la personne sans trace, et son QR restait réutilisable. */}
                    {isLate ? (
                      <AlertTriangle className="mx-auto h-14 w-14" style={{ color: fg }} strokeWidth={2.5} />
                    ) : (scanResult === 'success' || scanResult === 'vip_success') ? (
                      <CheckCircle className="mx-auto h-14 w-14" style={{ color: fg }} strokeWidth={2.5} />
                    ) : (
                      <XCircle className="mx-auto h-14 w-14" style={{ color: fg }} strokeWidth={2.5} />
                    )}
                    <p className="mt-2 max-w-full truncate text-2xl font-black uppercase tracking-wider" style={{ color: fg }}>
                      {scanResult === 'success' && (isLate ? t('bouncer.outOfSlot') : t('bouncer.entryApproved'))}
                      {scanResult === 'vip_success' && 'VIP'}
                      {scanResult === 'already' && t('bouncer.alreadyScanned')}
                      {scanResult === 'error' && t('bouncer.entryDenied')}
                    </p>
                    {holder && scanResult !== 'error' && (
                      <p className="mt-1 truncate text-lg font-semibold" style={{ color: fg }}>{holder}</p>
                    )}
                    {/* QR de la table : une personne par scan, « 2 / 4 entrés » ou « table complète ». */}
                    {(scanResult === 'vip_success' || scanResult === 'already')
                      && tableProgressText(scannedVipReservation?.tableProgress, scanResult === 'already', scannedVipReservation?.tableOf) && (
                      <p className="mt-2 line-clamp-2 text-sm font-bold" style={{ color: fg }}>
                        {tableProgressText(scannedVipReservation?.tableProgress, scanResult === 'already', scannedVipReservation?.tableOf)}
                      </p>
                    )}
                    {/* Email sous le nom : contrôle d'identité à la porte (pièce
                        vs billet). Masqué quand le nom affiché EST déjà l'email. */}
                    {scanResult === 'success' && scannedTicket?.fullName && scannedTicket.userEmail && (
                      <p className="mt-0.5 truncate text-sm" style={{ color: fgSoft }}>{scannedTicket.userEmail}</p>
                    )}
                    {scanResult === 'vip_success' && scannedVipReservation?.userEmail && (
                      <p className="mt-0.5 truncate text-sm" style={{ color: fgSoft }}>{scannedVipReservation.userEmail}</p>
                    )}

                    {/* Bandeau TOP CLIENT : aplat sombre + or, volontairement
                        distinct des deux cartes — le videur doit voir en un
                        coup d'œil qu'il tient un gros client du club. */}
                    {scanResult === 'success' && scannedTicket && (
                      <div
                        className="mt-4 rounded-2xl px-4 py-3"
                        style={people >= 2 ? { background: '#ffffff', color: cardBg } : { background: innerBg, color: fg }}
                      >
                        <div className="flex items-baseline justify-center gap-2">
                          <span className="text-5xl font-black leading-none tabular-nums">{people}</span>
                          <span className="text-xl font-black uppercase tracking-wide">
                            {people >= 2 ? t('bouncer.peopleMany') : t('bouncer.peopleOne')}
                          </span>
                        </div>
                        {peopleSub && (
                          <p className="mt-1.5 line-clamp-2 text-sm font-semibold" style={{ opacity: 0.85 }}>{peopleSub}</p>
                        )}
                      </div>
                    )}

                    {/* Boisson offerte à remettre : en gros, impossible à rater. */}
                    {scanResult === 'success' && scannedTicket?.includesDrink && drinkGrantable
                      && freeDrinkMode === 'bouncer_notify' && !drinkTooLate && (
                      <div className="mt-2.5 flex items-center justify-center gap-3 rounded-2xl px-4 py-3" style={{ background: '#FCD34D', color: '#1a1a1a' }}>
                        <Wine className="h-7 w-7 flex-none" strokeWidth={2.5} />
                        <span className="text-xl font-black uppercase leading-tight tracking-wide">
                          {people >= 2 ? t('bouncer.giveDrinkMany').replace('{n}', String(people)) : t('bouncer.giveDrinkOne')}
                        </span>
                      </div>
                    )}

                    {(scanResult === 'success' || scanResult === 'vip_success') && topClientInfo && (
                      <div className="mt-4 rounded-xl px-3 py-2.5 text-left" style={{ background: '#141416', border: '1px solid rgba(212,160,23,0.55)' }}>
                        <div className="flex items-center gap-2.5">
                          <Crown className="h-5 w-5 flex-none" style={{ color: '#FCD34D' }} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold" style={{ color: '#FCD34D' }}>
                              TOP #{topClientInfo.rank} · {topClientInfo.tier === 'platinum' ? 'PLATINUM' : topClientInfo.tier === 'gold' ? 'GOLD' : topClientInfo.tier === 'silver' ? 'SILVER' : 'BRONZE'}
                            </p>
                            <p className="truncate text-xs" style={{ color: 'rgba(255,255,255,0.75)' }}>
                              {t('bouncer.totalSpent')}: {topClientInfo.totalSpent.toFixed(0)}€
                              {topClientInfo.favoriteDrinkCategory ? ` · ${t('bouncer.favoriteDrink')}: ${topClientInfo.favoriteDrinkCategory}` : ''}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {scanResult === 'success' && scannedTicket && (
                      <div className="mt-4 space-y-2 rounded-xl p-3 text-left" style={{ background: innerBg }}>
                        {/* Rangée événement : le videur vérifie que le billet est pour CETTE soirée */}
                        <div className="flex items-center justify-between gap-3">
                          <span className="flex-none text-sm" style={{ color: fgSoft }}>{t('bouncer.event')}</span>
                          <span className="min-w-0 truncate text-right text-sm font-semibold" style={{ color: fg }}>{scannedTicket.eventTitle}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="min-w-0 truncate rounded-full px-2.5 py-0.5 text-xs font-semibold"
                            style={{ background: pillBg, border: `1px solid ${pillBorder}`, color: fg }}
                          >
                            {scannedTicket.roundName}
                          </span>
                        </div>
                        {/* Heure limite : seulement quand elle est respectée — le
                            cas hors créneau a déjà son bloc orange dédié. */}
                        {scannedTicket.entryDeadline && !isLate && (
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex-none text-sm" style={{ color: fgSoft }}>{t('tickets.entryBefore')}</span>
                            <span className="flex-none tabular-nums text-sm font-semibold" style={{ color: fg }}>{scannedTicket.entryDeadline}</span>
                          </div>
                        )}
                        {scannedTicket.includesDrink && drinkGrantable && (
                          freeDrinkMode === 'bouncer_notify' ? (
                            // La boisson à remettre a son propre bandeau, en gros, sous
                            // le nombre de personnes ; ici ne reste que l'heure passée.
                            drinkTooLate ? (
                              <div className="flex items-center gap-2">
                                <Wine className="h-5 w-5 flex-none" style={{ color: fg }} />
                                <p className="min-w-0 truncate text-sm font-bold" style={{ color: fg }}>
                                  {t('bouncer.drinkCutoffPassed').replace('{time}', scannedTicket.drinkCutoff ?? '')}
                                </p>
                              </div>
                            ) : null
                          ) : (
                            <div className="flex items-center gap-2">
                              <Wine className="h-4 w-4 flex-none" style={{ color: fgSoft }} />
                              <span className="min-w-0 truncate text-sm" style={{ color: fgSoft }}>{t('bouncer.freeDrinkIncluded')}</span>
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {scanResult === 'success' && isLate && late && scannedTicket && (() => {
                      // Hors créneau : le videur tranche SUR la carte (Paul, 27/10),
                      // en deux temps comme le flux classique : laisser entrer ou
                      // refuser ; refusé, rembourser ou non. Rien n'est écrit avant.
                      const pending = pendingLateRef.current;
                      const who = scannedTicket.fullName || scannedTicket.userEmail;
                      const stop = (e: React.MouseEvent) => e.stopPropagation();
                      return (
                        <div className="mt-2.5 space-y-2.5" onClick={stop}>
                          <div className="rounded-xl px-3 py-2.5 text-left" style={{ background: 'rgba(0,0,0,0.18)' }}>
                            <div className="flex items-center gap-2.5">
                              <AlertTriangle className="h-5 w-5 flex-none text-snow" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold text-snow">
                                  {t('tickets.entryBefore')} {scannedTicket.entryDeadline}
                                </p>
                                <p className="tabular-nums text-xs text-orange-100">+{late.lateLabel} {t('bouncer.late')}</p>
                              </div>
                            </div>
                          </div>
                          {lateStep === 'decide' ? (
                            <div className="grid grid-cols-2 gap-2.5">
                              <button
                                type="button"
                                className="flex min-h-[56px] items-center justify-center gap-2 rounded-2xl px-2 text-base font-bold text-snow disabled:opacity-60"
                                style={{ background: '#1a1a1a' }}
                                disabled={lateDecisionBusy || isCancelling}
                                onClick={() => void startLateRefusal()}
                              >
                                <XCircle className="h-5 w-5 flex-none" />{t('bouncer.denyEntry')}
                              </button>
                              <button
                                type="button"
                                className="flex min-h-[56px] items-center justify-center gap-2 rounded-2xl px-2 text-base font-bold text-snow disabled:opacity-60"
                                style={{ background: '#16A34A' }}
                                disabled={lateDecisionBusy || isCancelling}
                                onClick={() => void letLateIn(who, late.lateLabel)}
                              >
                                {lateDecisionBusy ? <Loader2 className="h-5 w-5 flex-none animate-spin" /> : <CheckCircle className="h-5 w-5 flex-none" />}
                                {t('bouncer.letIn')}
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              <p className="text-left text-sm font-semibold text-snow">{t('bouncer.refundQuestion').replace('{name}', who)}</p>
                              <div className="grid grid-cols-2 gap-2.5">
                                <button
                                  type="button"
                                  className="flex min-h-[56px] items-center justify-center rounded-2xl px-2 text-sm font-bold text-snow disabled:opacity-60"
                                  style={{ background: '#DC2626' }}
                                  disabled={isCancelling || refundPreviewLoading || !pending}
                                  onClick={async () => { if (await refundLate(who, late.lateLabel)) advanceRapid(); }}
                                >
                                  {isCancelling ? '…' : refundPreview ? `${t('bouncer.refundYes')} · ${refundPreview.amount.toFixed(2)}€` : t('bouncer.refundYes')}
                                </button>
                                <button
                                  type="button"
                                  className="flex min-h-[56px] items-center justify-center rounded-2xl px-2 text-sm font-bold text-snow disabled:opacity-60"
                                  style={{ background: '#1a1a1a' }}
                                  disabled={isCancelling}
                                  onClick={() => { refuseLateNoRefund(who); advanceRapid(); }}
                                >
                                  {t('bouncer.refundNo')}
                                </button>
                              </div>
                              <button type="button" className="w-full text-center text-xs text-snow underline underline-offset-2 opacity-80"
                                disabled={isCancelling} onClick={() => setLateStep('decide')}>
                                {t('bouncer.backToDecision')}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {scanResult === 'vip_success' && scannedVipReservation && (
                      <div className="mt-4 space-y-2 rounded-xl p-3 text-left" style={{ background: innerBg }}>
                        {/* Rangée événement : garde non-vide, l'offline ne met pas
                            le titre en cache (manifeste local). */}
                        {scannedVipReservation.eventTitle && (
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex-none text-sm" style={{ color: fgSoft }}>{t('bouncer.event')}</span>
                            <span className="min-w-0 truncate text-right text-sm font-semibold" style={{ color: fg }}>{scannedVipReservation.eventTitle}</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="min-w-0 truncate rounded-full px-2.5 py-0.5 text-xs font-semibold"
                            style={{ background: pillBg, border: `1px solid ${pillBorder}`, color: fg }}
                          >
                            {scannedVipReservation.zoneName}
                          </span>
                          <span
                            className="min-w-0 truncate rounded-full px-2.5 py-0.5 text-xs font-semibold"
                            style={{ background: pillBg, border: `1px solid ${pillBorder}`, color: fg }}
                          >
                            {scannedVipReservation.packName}
                          </span>
                          <span className="flex flex-none items-center gap-1 tabular-nums text-base font-bold" style={{ color: fg }}>
                            <Users className="h-4 w-4" />
                            {scannedVipReservation.guestCount}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate text-sm" style={{ color: fgSoft }}>{t('tickets.remainingOnSite')}</span>
                          <span className="flex-none tabular-nums text-lg font-bold" style={{ color: fg }}>
                            {(scannedVipReservation.totalPrice - scannedVipReservation.deposit).toFixed(2)}€
                          </span>
                        </div>
                        {scannedVipReservation.arrivalDeadline && (
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-1.5 truncate text-sm" style={{ color: fgSoft }}>
                              <Clock className="h-3.5 w-3.5 flex-none" />
                              {t('bouncer.arrivalDeadline')}
                            </span>
                            <span className="flex-none tabular-nums text-sm font-semibold" style={{ color: fg }}>{scannedVipReservation.arrivalDeadline}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {scanResult === 'already' && (
                      <>
                        {scannedAtRaw && (
                          <div className="mt-4 rounded-xl p-3 text-left" style={{ background: innerBg }}>
                            <div className="flex items-center justify-between gap-3">
                              <span className="min-w-0 truncate text-sm" style={{ color: fgSoft }}>{t('bouncer.scannedAt')}</span>
                              <span className="flex-none tabular-nums text-sm font-bold" style={{ color: fg }}>
                                {format(new Date(scannedAtRaw), 'HH:mm', { locale: dateLocale })}
                              </span>
                            </div>
                          </div>
                        )}
                        {/* Avertir = registre du CLUB : rien à écrire sur une soirée sans club. */}
                        {scannedTicket && venueId && (
                          <Button
                            variant="outline"
                            className="mt-2.5 min-h-[44px] w-full"
                            onClick={(e) => {
                              e.stopPropagation();
                              openWarn({ userId: scannedTicket.userId, email: scannedTicket.userEmail, name: scannedTicket.fullName });
                            }}
                          >
                            <AlertTriangle className="mr-2 h-4 w-4 flex-none" />
                            {t('bouncer.warn')}
                          </Button>
                        )}
                      </>
                    )}

                    {scanResult === 'error' && (
                      <>
                        {(errorMessage || deniedContext?.name || deniedContext?.eventTitle) && (
                          <div className="mt-4 space-y-1.5 rounded-xl p-3 text-left" style={{ background: innerBg }}>
                            {errorMessage && (
                              /* Motif du refus : libre de passer à la ligne, c'est ce que le videur doit lire */
                              <p className="text-balance text-sm leading-snug" style={{ color: fg }}>{errorMessage}</p>
                            )}
                            {deniedContext?.name && (
                              <p className="truncate text-sm font-semibold" style={{ color: fg }}>{deniedContext.name}</p>
                            )}
                            {deniedContext?.eventTitle && (
                              <p className="truncate text-xs" style={{ color: fgSoft }}>{deniedContext.eventTitle}</p>
                            )}
                          </div>
                        )}
                        {/* Avertir = registre du CLUB : rien à écrire sur une soirée sans club. */}
                        {scannedTicket && venueId && (
                          <Button
                            variant="outline"
                            className="mt-2.5 min-h-[44px] w-full"
                            onClick={(e) => {
                              e.stopPropagation();
                              openWarn({ userId: scannedTicket.userId, email: scannedTicket.userEmail, name: scannedTicket.fullName });
                            }}
                          >
                            <AlertTriangle className="mr-2 h-4 w-4 flex-none" />
                            {t('bouncer.warn')}
                          </Button>
                        )}
                      </>
                    )}

                    {overlayOffline && (scanResult === 'success' || scanResult === 'vip_success') && (
                      /* Badge « validé hors ligne » : même signal que le ScanOverlay classique */
                      <span
                        className="mt-3 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide"
                        style={{ background: pillBg, border: `1px solid ${pillBorder}`, color: fg }}
                      >
                        {t('offline.validatedOffline')}
                      </span>
                    )}

                    {/* La carte se ferme par CE bouton, jamais par un tap n'importe où
                        (Paul, 27/10) : un videur qui touche l'écran sans le vouloir ne
                        saute plus un client. Un hors créneau pas encore tranché n'en a
                        pas : seuls ses deux choix le ferment. */}
                    {!(scanResult === 'success' && isLate) && (
                      <button
                        type="button"
                        onClick={advanceRapid}
                        className="mt-4 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold"
                        style={{ background: dark ? 'rgba(0,0,0,0.85)' : 'rgba(0,0,0,0.28)', color: '#fff' }}
                      >
                        {t('bouncer.rapidNext')}
                        <ArrowRight className="h-5 w-5" />
                      </button>
                    )}
                  </motion.div>
                </motion.div>
              );
            })()}
          </AnimatePresence>
        </div>
      )}

      {/* Cancel Confirmation Dialog */}
      <AlertDialog open={showCancelConfirm} onOpenChange={setShowCancelConfirm}>
        <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 flex-none text-destructive" />
              <span className="min-w-0">{banCustomer ? t('bouncer.confirmCancelBanTitle') : t('bouncer.confirmCancelTitle')}</span>
            </AlertDialogTitle>
            {/* <span className="block"> et pas <p> : AlertDialogDescription rend déjà un <p>,
                imbriquer des <p> les fait sortir du conteneur (espacement cassé). */}
            <AlertDialogDescription className="space-y-2">
              <span className="block break-words">
                {t('bouncer.confirmCancelDesc')}
              </span>
              {scannedTicket?.attendeeId && (
                <span className="block break-words">{t('bouncer.refundScopePlace')}</span>
              )}
              <span className="block break-words font-medium">
                {t('bouncer.reason')}: {getFinalReason()}
              </span>
              {banCustomer && (
                <span className="block text-destructive font-medium">
                  {t('bouncer.banWarning')}
                </span>
              )}
              <span className="block text-sm text-muted-foreground">{t('bouncer.irreversible')}</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isCancelling}>{t('bouncer.back')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleCancelTicket}
              disabled={isCancelling}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isCancelling ? (
                <>
                  <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  {t('bouncer.cancelling')}
                </>
              ) : (
                banCustomer ? t('bouncer.cancelAndBan') : t('bouncer.confirmCancellation')
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Warn Customer Dialog */}
      <AlertDialog open={warnDialogOpen} onOpenChange={setWarnDialogOpen}>
        <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 flex-none" style={{ color: '#FCD34D' }} />
              <span className="min-w-0">{t('bouncer.warnCustomer')}</span>
            </AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {warnTarget?.name || warnTarget?.email} — {t('bouncer.warnDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3">
            <Select value={warnReason} onValueChange={setWarnReason}>
              <SelectTrigger><SelectValue placeholder={t('bouncer.selectReason')} /></SelectTrigger>
              <SelectContent>
                {Object.entries(REFUND_REASONS).filter(([k]) => k !== 'capacity').map(([key, labels]) => (
                  <SelectItem key={key} value={key}>{labels[language] || labels.en}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {warnReason === 'other' && (
              <Textarea placeholder={t('bouncer.specifyReason')} value={warnCustom} onChange={(e) => setWarnCustom(e.target.value)} />
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={warnProcessing}>{t('bouncer.back')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); submitWarn(); }}
              disabled={warnProcessing || !warnReason || (warnReason === 'other' && !warnCustom.trim())}
              style={{ background: '#D4A017', color: '#000' }}
            >
              {warnProcessing ? '...' : t('bouncer.confirmWarn')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Ban Customer Dialog (from client search) */}
      <AlertDialog open={banDialogOpen} onOpenChange={setBanDialogOpen}>
        <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Ban className="h-5 w-5 flex-none text-destructive" />
              <span className="min-w-0">{t('bouncer.banCustomerTitle')}</span>
            </AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {banTarget?.name || banTarget?.email} — {t('bouncer.banDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3">
            <Select value={banReasonClient} onValueChange={setBanReasonClient}>
              <SelectTrigger><SelectValue placeholder={t('bouncer.selectReason')} /></SelectTrigger>
              <SelectContent>
                {Object.entries(REFUND_REASONS).filter(([k]) => k !== 'capacity').map(([key, labels]) => (
                  <SelectItem key={key} value={key}>{labels[language] || labels.en}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {banReasonClient === 'other' && (
              <Textarea placeholder={t('bouncer.specifyReason')} value={banCustomReason} onChange={(e) => setBanCustomReason(e.target.value)} />
            )}
            <p className="text-destructive text-sm">{t('bouncer.banWarning')}</p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={banProcessing}>{t('bouncer.back')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); submitBanClient(); }}
              disabled={banProcessing || !banReasonClient || (banReasonClient === 'other' && !banCustomReason.trim())}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {banProcessing ? '...' : t('bouncer.confirmBan')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Top Client Dialog */}
      <TopClientDialog
        open={showTopClientDialog}
        onClose={() => setShowTopClientDialog(false)}
        clientInfo={topClientInfo}
        ticketHolderName={pendingTicketHolderName}
      />

      {/* Full-screen scan overlay — le mode rapide a son propre feedback */}
      {!rapidMode && (
        <ScanOverlay
          result={overlayResult}
          onDismiss={() => setOverlayResult(null)}
          holderName={overlayName}
          reason={overlayResult === 'error' ? errorMessage : undefined}
          offlineBadge={overlayOffline ? t('offline.validatedOffline') : undefined}
        />
      )}

      {/* File de synchronisation des scans offline (app Yuno Pro) */}
      {offline.enabled && (
        <SyncQueueDrawer
          open={syncDrawerOpen}
          onOpenChange={setSyncDrawerOpen}
          eventId={offlineEventId}
          pending={offline.pending}
          lastSummary={offline.lastSummary}
          onSync={offline.replay}
          online={offline.online}
          manifestCount={offline.manifestCount}
          manifestAgeMs={offline.manifestAgeMs}
          refreshing={offline.refreshing}
          onRefreshManifest={offline.refreshManifest}
        />
      )}
    </div>
  );
}
