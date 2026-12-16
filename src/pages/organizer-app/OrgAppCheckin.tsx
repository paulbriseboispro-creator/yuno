import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DoorSearchPanel } from '@/components/bouncer/DoorSearchPanel';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useActingOrganizer } from '@/hooks/useActingOrganizer';
import { useLanguage } from '@/contexts/LanguageContext';
import { translate } from '@/i18n/orgTranslate';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  ScanLine, CheckCircle2, XCircle, Clock, Ticket as TicketIcon,
  Wine, Shirt, Ban, AlertTriangle, User, ClipboardList, type LucideIcon,
} from 'lucide-react';
import OrgQRScanner from '@/components/organizer-app/OrgQRScanner';
import { toast } from 'sonner';
import { retrySupabaseAction } from '@/utils/retryAction';
import {
  validateTicketEntry, validateTableReservation, validateGuestListEntry,
  computeLateness, drinkCutoffOf, entryHeadcount, ticketPlaceFromQr, wholeTicketDoorState, wholeTableDoorState, tableDoorProgress,
} from '@/lib/scan/rules';
import {
  enterNextTableGuest, enterTableGuest, findTableGuestByQr, tableGuestsEnteredByMeJustNow, tableGuestsOf,
} from '@/lib/scan/tableDoor';
import { tableGuestDoorName, tableGuestName } from '@/lib/tableGuests';
import type { DoorScope, ScanVerdict } from '@/lib/scan/types';
import { calcStripeFee } from '@/utils/fees';
import { toZonedTime } from 'date-fns-tz';
import { getEventTimezone } from '@/lib/timezone';
import {
  doorRefusalKey, enterNextPlace, fetchDoorRefundPreview, isPlaceRefunded,
  refundAtDoor, ticketPlacesOf, type DoorRefundPreview,
} from '@/lib/scan/doorRefund';
import {
  OrgPage, OrgPageHeader, OrgCard, OrgButton, OrgTabs, OrgEmptyState,
  FieldLabel, DarkSelect, DarkTextarea,
  POS, RED, RED_SOFT, T1, T2, T3, BORDER, INNER_BG,
} from '@/components/org-ui';
import { useTabParam } from '@/hooks/useTabParam';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { orgEventsOr } from '@/lib/coorg';
import { ticketDisplayName } from '@/lib/ticketGroups';

// RPC vestiaire (migration 20260929235000) pas encore dans les types générés.
const untypedClient = supabase as unknown as SupabaseClient;

type ScanTab = 'tickets' | 'drinks' | 'cloakroom';
type TicketMode = 'entry' | 'cancel';

interface ScannedTicket {
  id: string;
  attendeeId?: string;
  fullName: string | null;
  userEmail: string | null;
  totalPrice: number;
  serviceFee: number;
  eventId: string;
  eventTitle: string;
  status: string;
  entryScanned: boolean;
  paymentIntentId: string | null;
}

const REFUND_REASONS: Record<string, { fr: string; en: string; es: string }> = {
  intoxication: { fr: 'Ivresse', en: 'Intoxication', es: 'Embriaguez' },
  behavior: { fr: 'Comportement inapproprié', en: 'Inappropriate behavior', es: 'Comportamiento inadecuado' },
  documents: { fr: 'Documents non valides', en: 'Invalid documents', es: 'Documentos no válidos' },
  minor: { fr: 'Mineur', en: 'Minor', es: 'Menor de edad' },
  dress_code: { fr: 'Dress code non respecté', en: 'Dress code violation', es: 'Incumplimiento del código de vestimenta' },
  capacity: { fr: 'Capacité maximale atteinte', en: 'Max capacity reached', es: 'Aforo máximo alcanzado' },
  other: { fr: 'Autre', en: 'Other', es: 'Otro' },
};

// Big success / error scan result banner
function ScanResult({ ok, title, sub }: { ok: boolean; title: string; sub?: string }) {
  return (
    <OrgCard style={ok
      ? { border: '1px solid rgba(52,211,153,0.4)', background: 'rgba(52,211,153,0.06)' }
      : { border: '1px solid rgba(255,92,99,0.4)', background: 'rgba(255,92,99,0.06)' }}>
      <div className="flex items-center gap-3 p-5">
        {ok ? <CheckCircle2 className="h-8 w-8" style={{ color: POS }} /> : <XCircle className="h-8 w-8" style={{ color: RED_SOFT }} />}
        <div>
          <div style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{title}</div>
          {sub && <div style={{ color: T3, fontSize: 12.5 }}>{sub}</div>}
        </div>
      </div>
    </OrgCard>
  );
}

/** Soirée proposée au scan (select de l'effet de chargement ci-dessous). */
interface CheckinEvent {
  id: string;
  title: string;
  start_at: string;
  venue_id: string | null;
  partner_venue_id: string | null;
  organizer_user_id: string | null;
  partner_organizer_id: string | null;
  timezone: string | null;
}

/** Tarif d'un billet tel que la porte le lit : heure limite d'entrée, boisson offerte. */
interface DoorRound {
  name: string | null;
  group_label?: string | null;
  includes_drink: boolean | null;
  entry_deadline: string | null;
  drink_cutoff_time: string | null;
  drink_deadline_type: string | null;
}

const DOOR_ROUND_SELECT = 'ticket_rounds(name, group_label, includes_drink, entry_deadline, drink_cutoff_time, drink_deadline_type)';

/** PostgREST rend la jointure many-to-one en objet (ou null) ; on la lit une fois. */
function doorRoundOf(row: { ticket_rounds?: unknown }): DoorRound | null {
  const r = row.ticket_rounds as DoorRound | DoorRound[] | null | undefined;
  return (Array.isArray(r) ? r[0] : r) ?? null;
}

/**
 * Ce que la porte montre d'un billet scanné, comme la carte du videur dans
 * Yuno Pro : le tarif, l'heure limite d'entrée, la boisson offerte à remettre.
 */
interface DoorTicket {
  name: string | null;
  roundName: string | null;
  /** Personnes que CE QR fait entrer (1 pour un QR nominatif). */
  headcount: number;
  /** Taille de la commande : distingue un QR de groupe d'un billet seul. */
  orderSize: number;
  /** QR nominatif d'une commande de plusieurs personnes : « Billet k sur N ». */
  placeOf: { index: number; total: number } | null;
  /** Acheteur de la commande, nommé sous la place. */
  buyer: string | null;
  /** Heure limite d'entrée du tarif (HH:MM), quand il en a une. */
  entryDeadline: string | null;
  includesDrink: boolean;
  /** Heure limite de la boisson offerte (HH:MM), en mode « heure fixe ». */
  drinkCutoff: string | null;
  /** Table VIP : ce qu'il reste à régler au club (total − acompte), comme sur l'écran du videur. */
  toPayOnSite?: number;
  /**
   * Billet HORS CRÉNEAU scanné mais PAS consommé : la porte tranche, en deux
   * temps (laisser entrer / refuser ; refusé, rembourser ou non). Même
   * décision que dans l'app Yuno Pro : jamais un « Entrée validée » avant ce choix.
   */
  pendingLate: {
    kind: 'ticket_attendee' | 'ticket';
    /** Place (`ticket_attendees.id`) pour un QR nominatif, sinon le billet. */
    id: string;
    ticketId: string;
    /** QR du billet entier d'un billet à places : accepter fait entrer les places libres. */
    places?: boolean;
    /** QR scanné : la ligne de la liste passe au vert après « Laisser entrer ». */
    qr: string;
  } | null;
}

function doorTicketFor(
  kind: 'ticket_attendee' | 'ticket',
  name: string | null,
  round: DoorRound | null,
  quantity: number | null,
  /** Personnes que fait entrer le QR du billet entier d'un billet à places (ses places libres). */
  headcountOverride?: number,
  /** QR scanné et acheteur : « Billet k sur N · commande de … » pour une place. */
  place?: { qr: string; buyer: string | null },
): DoorTicket {
  return {
    name,
    roundName: round ? ticketDisplayName(round.name, round.group_label) || null : null,
    headcount: headcountOverride ?? entryHeadcount(kind, quantity),
    orderSize: Math.max(1, Math.floor(Number(quantity) || 1)),
    placeOf: kind === 'ticket_attendee' && place ? ticketPlaceFromQr(place.qr, quantity) : null,
    buyer: place?.buyer ?? null,
    entryDeadline: round?.entry_deadline ? round.entry_deadline.substring(0, 5) : null,
    includesDrink: !!round?.includes_drink,
    drinkCutoff: round ? drinkCutoffOf(round) ?? null : null,
    pendingLate: null,
  };
}

export default function OrgAppCheckin() {
  const { user } = useAuth();
  const { organizerId } = useActingOrganizer();
  // `tk` lit le dictionnaire : les libellés de porte du videur (bouncer.*) sont
  // repris tels quels, pour que les deux portes disent la même chose.
  const { language, t: tk } = useLanguage();
  const t = (fr: string, en: string, es?: string) => translate(language, fr, en, es);

  const [events, setEvents] = useState<CheckinEvent[]>([]);
  const [eventId, setEventId] = useState<string>('');
  // Pilier boissons en pause : l'onglet n'existe pas, `?tab=drinks` retombe sur les billets.
  const [tab, setTab] = useTabParam<ScanTab>('tickets', DRINKS_PILLAR_LIVE ? ['tickets', 'drinks', 'cloakroom'] : ['tickets', 'cloakroom']);
  const [ticketMode, setTicketMode] = useState<TicketMode>('entry');
  const [processing, setProcessing] = useState(false);
  const [lastScan, setLastScanState] = useState<{ ok: boolean; name?: string; reason?: string } | null>(null);
  /**
   * Miroir synchrone du dernier verdict. L'entrée manuelle (onglet Liste) doit
   * savoir si la personne est passée dès que handleEntryScan a rendu la main,
   * or l'état React n'est pas encore relu à cet instant. Le setter est
   * enveloppé pour que les sites d'appel existants alimentent le ref.
   */
  const lastScanRef = useRef<{ ok: boolean; name?: string; reason?: string } | null>(null);
  const setLastScan = useCallback((v: { ok: boolean; name?: string; reason?: string } | null) => {
    lastScanRef.current = v;
    setLastScanState(v);
  }, []);
  const [recent, setRecent] = useState<{ name: string | null; at: Date }[]>([]);
  const [doorTicket, setDoorTicket] = useState<DoorTicket | null>(null);
  const [lateBusy, setLateBusy] = useState(false);
  /** QR entré APRÈS coup (hors créneau accepté) : la ligne de la liste passe au vert. */
  const [doorEnteredQr, setDoorEnteredQr] = useState<{ qr: string; at: number } | null>(null);
  /** Hors créneau, deuxième temps : l'entrée est refusée, rembourser ou non (montant lu chez staff-cancel). */
  const [lateStep, setLateStep] = useState<'decide' | 'refund'>('decide');
  const [latePreview, setLatePreview] = useState<DoorRefundPreview | null>(null);
  const [latePreviewLoading, setLatePreviewLoading] = useState(false);
  /** Onglet Annuler : le montant exact que staff-cancel rendra (place seule ou commande). */
  const [cancelPreview, setCancelPreview] = useState<DoorRefundPreview | null>(null);
  // Pilier boissons en pause : la boisson offerte se remet toujours à la porte.
  // Relancé, un club en mode « crédits » la fait retirer au bar.
  const [venueDrinkMode, setVenueDrinkMode] = useState<'credits' | 'bouncer_notify'>('bouncer_notify');
  const [scannedTicket, setScannedTicket] = useState<ScannedTicket | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [drinkResult, setDrinkResult] = useState<{ ok: boolean; label?: string; reason?: string } | null>(null);
  const [drinkProcessing, setDrinkProcessing] = useState(false);
  const [cloakResult, setCloakResult] = useState<{ ok: boolean; label?: string; reason?: string; txId?: string } | null>(null);
  const [cloakProcessing, setCloakProcessing] = useState(false);

  const selectedEvent = useMemo(() => events.find(e => e.id === eventId), [events, eventId]);

  /**
   * Périmètre de porte de la soirée sélectionnée — même contrat que l'app Pro
   * (`src/lib/scan/types.ts`) : le club prime quand la soirée en a un, sinon
   * l'organisateur porte la porte. La page ne liste que les soirées dont le
   * viewer est organisateur lead OU partenaire, donc ce périmètre est bien le
   * sien. Sur une co-soirée, club et organisateur tiennent la même porte : le
   * staff du club scanne avec `venueId`, celui de l'organisateur avec
   * `organizerUserId`, et les deux tombent sur la même entrée.
   */
  const doorScope = useMemo<DoorScope>(() => {
    const venueId = selectedEvent?.venue_id ?? selectedEvent?.partner_venue_id ?? null;
    return {
      venueId,
      organizerUserId: venueId
        ? null
        : (selectedEvent?.organizer_user_id ?? selectedEvent?.partner_organizer_id ?? null),
    };
  }, [selectedEvent]);

  /**
   * Heure MURALE de la soirée (fuseau de l'événement) : c'est elle que lisent
   * l'heure limite d'entrée et celle de la boisson, comme le videur.
   */
  const nowAtDoor = useCallback(
    () => toZonedTime(new Date(), getEventTimezone(selectedEvent)),
    [selectedEvent],
  );

  useEffect(() => {
    const venueId = doorScope.venueId;
    if (!DRINKS_PILLAR_LIVE || !venueId) { setVenueDrinkMode('bouncer_notify'); return; }
    let alive = true;
    supabase.from('venues').select('free_drink_mode').eq('id', venueId).maybeSingle().then(({ data }) => {
      if (alive) setVenueDrinkMode(data?.free_drink_mode === 'credits' ? 'credits' : 'bouncer_notify');
    });
    return () => { alive = false; };
  }, [doorScope.venueId]);

  /**
   * Un verdict de règle partagée devient un message de porte. Les libellés
   * restent ceux de cette page ; c'est la DÉCISION qui est désormais commune
   * avec l'app Pro — un invité refusé par le videur ne peut plus être accepté
   * ici, ni l'inverse.
   */
  const denyFromVerdict = (v: ScanVerdict, name?: string | null) => {
    const reason =
      v.status === 'wrong_venue' ? t('Mauvais événement', 'Wrong event')
      : v.status === 'already'
        ? (v.scannedAt
            ? `${t('Déjà scanné à', 'Already scanned at', 'Ya escaneado a las')} ${new Date(v.scannedAt).toLocaleTimeString(language === 'en' ? 'en-GB' : language, { hour: '2-digit', minute: '2-digit', timeZone: getEventTimezone(selectedEvent) })}`
            : t('Déjà scanné', 'Already scanned', 'Ya escaneado'))
      : v.status === 'cancelled' ? t('Réservation annulée', 'Cancelled reservation')
      : v.status === 'not_paid' ? t('Non payé', 'Not paid')
      : v.status === 'deadline_passed'
        ? (v.deadlineSource === 'entry'
            ? t('Heure limite dépassée pour cette invitation', 'Entry deadline passed for this invite')
            : t('Heure limite de la guest list dépassée', 'Guest list deadline passed'))
      : t('Entrée refusée', 'Entry denied');
    setLastScan({ ok: false, name: name ?? undefined, reason });
  };

  useEffect(() => {
    if (!organizerId) return;
    (async () => {
      const { data } = await supabase
        .from('events')
        .select('id, title, start_at, end_at, venue_id, partner_venue_id, organizer_user_id, partner_organizer_id, timezone')
        // Soirées menées, en partenariat OU co-hébergées : un co-hôte ÉDITEUR tient
        // aussi la porte (is_event_door_staff, migration 20260929190000).
        .or(orgEventsOr(organizerId))
        .gte('end_at', new Date(Date.now() - 86_400_000).toISOString())
        .order('start_at', { ascending: true });
      setEvents(data ?? []);
      // Soirée par défaut : celle EN COURS, sinon la prochaine qui n'est pas
      // finie. La première de la liste était souvent celle de la veille (fenêtre
      // de 24 h) : chaque scan de 23 h disait « mauvais événement ».
      const now = Date.now();
      const live = data?.find(e => new Date(e.start_at).getTime() <= now && new Date(e.end_at).getTime() >= now);
      const next = data?.find(e => new Date(e.end_at).getTime() >= now);
      const pick = live ?? next ?? data?.[data.length - 1];
      if (pick) setEventId(pick.id);
    })();
  }, [organizerId]);

  /**
   * Entrée manuelle depuis la recherche par nom : on rejoue le scan d'entrée
   * avec le QR de la personne, donc aucune règle n'est dupliquée (mauvais
   * événement, doublon, statut). Renvoie true quand l'entrée est validée, pour
   * que la ligne bascule en « entré » sous le doigt.
   */
  const handleDoorPick = async (qr: string): Promise<boolean> => {
    lastScanRef.current = null;
    await handleEntryScan(qr);
    return lastScanRef.current?.ok === true;
  };

  const resetTicketScan = () => {
    setLastScan(null); setScannedTicket(null); setRefundReason(''); setCustomReason(''); setShowCancelConfirm(false);
    setDoorTicket(null); setLateStep('decide'); setLatePreview(null); setCancelPreview(null);
  };

  /**
   * L'écriture a rendu 0 ligne : un collègue est passé avant… ou NOTRE premier
   * essai a abouti et sa réponse s'est perdue sur le réseau (le nouvel essai
   * tombe alors sur « déjà scanné »). Scan à nous de moins d'une minute = succès.
   */
  const scannedByMeJustNow = async (table: 'tickets' | 'ticket_attendees', id: string): Promise<boolean> => {
    if (!user?.id) return false;
    const { data } = await supabase.from(table).select('entry_scanned_by, entry_scanned_at').eq('id', id).maybeSingle();
    const row = data as { entry_scanned_by: string | null; entry_scanned_at: string | null } | null;
    return !!row && row.entry_scanned_by === user.id && !!row.entry_scanned_at
      && Date.now() - new Date(row.entry_scanned_at).getTime() < 60_000;
  };

  /** Le billet dépasse-t-il l'heure limite d'entrée de son tarif ? Règle partagée avec le videur. */
  const isLateNow = (deadline: string | null): boolean =>
    !!deadline && computeLateness(deadline, nowAtDoor()).isPast;

  const handleEntryScan = async (qrText: string) => {
    const qrCode = qrText.trim();
    if (!eventId || !qrCode || processing) return;
    setProcessing(true);
    setLastScan(null);
    // Un nouveau scan remplace la carte précédente ; un hors créneau resté sans
    // décision n'a rien consommé, il repassera par la même question.
    setDoorTicket(null);
    setLateStep('decide');
    setLatePreview(null);
    try {
      // Toutes les branches valident via `@/lib/scan/rules` — les MÊMES règles que
      // l'app Pro et que le rejeu hors-ligne. Après le contrôle `event_id ===
      // eventId`, l'entité appartient forcément à la soirée sélectionnée : ses
      // attributs de porte sont donc ceux de cette soirée, d'où `doorScope`.
      const scanCtx = { scope: doorScope, now: new Date(), mode: 'entry' as const };
      const doorAttrs = { venueId: doorScope.venueId, organizerUserId: doorScope.organizerUserId };

      // Une lecture en échec LÈVE : jamais « Billet introuvable » sur une coupure.
      const { data: att, error: attErr } = await supabase
        .from('ticket_attendees')
        .select('id, ticket_id, full_name, entry_scanned, entry_scanned_at')
        .eq('qr_code', qrCode)
        .maybeSingle();
      if (attErr) throw attErr;

      if (att) {
        const { data: parent, error: parentErr } = await supabase
          .from('tickets')
          .select(`id, status, event_id, full_name, quantity, ${DOOR_ROUND_SELECT}`)
          .eq('id', att.ticket_id)
          .maybeSingle();
        if (parentErr) throw parentErr;
        if (!parent || parent.event_id !== eventId) { setLastScan({ ok: false, reason: t('Mauvais événement', 'Wrong event') }); return; }
        // Place remboursée seule à la porte : elle ne passe plus.
        if (await isPlaceRefunded(att.id)) { setLastScan({ ok: false, name: att.full_name ?? undefined, reason: tk('bouncer.placeRefunded') }); return; }

        const verdict = validateTicketEntry(
          { type: 'ticket_attendee', id: att.id, ticketId: parent.id, name: att.full_name,
            status: parent.status, scanned: att.entry_scanned, scannedAt: att.entry_scanned_at ?? null,
            ...doorAttrs },
          scanCtx,
        );
        if (verdict.status !== 'success') { denyFromVerdict(verdict, att.full_name); return; }

        const attCard = doorTicketFor('ticket_attendee', att.full_name ?? parent.full_name ?? null, doorRoundOf(parent), parent.quantity, undefined, { qr: qrCode, buyer: parent.full_name ?? null });
        // Hors créneau : on montre le billet SANS le consommer, la porte tranche.
        if (isLateNow(attCard.entryDeadline)) {
          setDoorTicket({ ...attCard, pendingLate: { kind: 'ticket_attendee', id: att.id, ticketId: parent.id, qr: qrCode } });
          return;
        }

        const { data: updated } = await retrySupabaseAction(async () => {
          const r = await supabase.from('ticket_attendees')
            .update({ entry_scanned: true, entry_scanned_at: new Date().toISOString(), entry_scanned_by: user!.id })
            .eq('id', att.id).eq('entry_scanned', false).select();
          if (r.error) throw r.error; return r;
        });
        // 0 ligne = quelqu'un d'autre a scanné entre la lecture et l'écriture.
        // C'est CE garde, et lui seul, qui rend le double scan impossible quand
        // le club, l'organisateur et son videur scannent en même temps.
        // (Ou NOTRE premier essai a abouti et sa réponse s'est perdue : succès.)
        if ((!updated || updated.length === 0) && !(await scannedByMeJustNow('ticket_attendees', att.id))) { setLastScan({ ok: false, name: att.full_name ?? undefined, reason: t('Déjà scanné', 'Already scanned') }); return; }

        await retrySupabaseAction(async () => {
          const r = await supabase.from('tickets')
            .update({ entry_scanned: true, entry_scanned_at: new Date().toISOString(), entry_scanned_by: user!.id })
            .eq('id', parent.id).eq('entry_scanned', false);
          if (r.error) throw r.error; return r;
        });

        setLastScan({ ok: true, name: att.full_name ?? undefined });
        setDoorTicket(attCard);
        setRecent(r => [{ name: att.full_name, at: new Date() }, ...r].slice(0, 5));
        toast.success(`✓ ${att.full_name ?? t('Entrée validée', 'Entry validated')}`);
        return;
      }

      const { data: ticket, error: ticketErr } = await supabase
        .from('tickets')
        .select(`id, full_name, entry_scanned, entry_scanned_at, status, event_id, quantity, ${DOOR_ROUND_SELECT}`)
        .eq('qr_code', qrCode).maybeSingle();
      if (ticketErr) throw ticketErr;
      if (ticket) {
        if (ticket.event_id !== eventId) { setLastScan({ ok: false, reason: t('Mauvais événement', 'Wrong event') }); return; }

        // Billet à places nominatives : le QR entier fait entrer les places encore
        // libres ; « déjà scanné » quand il n'en reste aucune — un ami entré avant
        // avec SON QR ne bloque plus l'acheteur ni les autres.
        const places = await ticketPlacesOf(ticket.id, ticket.quantity);
        const wholeDoor = wholeTicketDoorState(ticket.entry_scanned, ticket.quantity, places);
        const verdict = validateTicketEntry(
          { type: 'ticket', id: ticket.id, ticketId: ticket.id, name: ticket.full_name,
            status: ticket.status, scanned: wholeDoor.scanned, scannedAt: ticket.entry_scanned_at ?? null,
            ...doorAttrs },
          scanCtx,
        );
        if (verdict.status !== 'success') { denyFromVerdict(verdict, ticket.full_name); return; }

        const ticketCard = doorTicketFor('ticket', ticket.full_name ?? null, doorRoundOf(ticket), ticket.quantity, places ? wholeDoor.headcount : undefined);
        if (isLateNow(ticketCard.entryDeadline)) {
          setDoorTicket({ ...ticketCard, pendingLate: { kind: 'ticket', id: ticket.id, ticketId: ticket.id, qr: qrCode, places: !!places } });
          return;
        }

        let admitted = ticketCard.headcount;
        let enteredName = ticket.full_name ?? null;
        if (places) {
          // Le QR entier fait entrer UNE personne : la première place encore dehors.
          const place = await enterNextPlace(ticket.id, user!.id);
          if (!place) { setLastScan({ ok: false, name: ticket.full_name ?? undefined, reason: t('Déjà scanné', 'Already scanned') }); return; }
          admitted = 1;
          enteredName = place.name || enteredName;
        } else {
          const { data: updated } = await retrySupabaseAction(async () => {
            const r = await supabase.from('tickets')
              .update({ entry_scanned: true, entry_scanned_at: new Date().toISOString(), entry_scanned_by: user!.id })
              .eq('id', ticket.id).eq('entry_scanned', false).select();
            if (r.error) throw r.error; return r;
          });
          if ((!updated || updated.length === 0) && !(await scannedByMeJustNow('tickets', ticket.id))) { setLastScan({ ok: false, name: ticket.full_name ?? undefined, reason: t('Déjà scanné', 'Already scanned') }); return; }
        }

        setLastScan({ ok: true, name: enteredName ?? undefined });
        setDoorTicket({ ...ticketCard, name: enteredName ?? ticketCard.name, headcount: admitted });
        setRecent(r => [{ name: enteredName, at: new Date() }, ...r].slice(0, 5));
        toast.success(`✓ ${enteredName ?? t('Entrée validée', 'Entry validated')}`);
        return;
      }

      // Table VIP : le ticket d'UNE personne (titulaire ou Invité k), sinon le QR
      // de la réservation, qui fait entrer UNE personne par scan (la prochaine
      // encore dehors) : un ticket = une personne (Paul, 16/12).
      const tableGuest = await findTableGuestByQr(qrCode);
      const { data: reservation, error: reservationErr } = await supabase
        .from('table_reservations')
        .select('id, full_name, entry_scanned, entry_scanned_at, status, event_id, guest_count, total_price, deposit')
        .eq(tableGuest ? 'id' : 'qr_code', tableGuest ? tableGuest.reservation_id : qrCode).maybeSingle();
      if (reservationErr) throw reservationErr;
      if (reservation) {
        if (reservation.event_id !== eventId) { setLastScan({ ok: false, reason: t('Mauvais événement', 'Wrong event') }); return; }

        const guestWord = (k: number) => t('Invité {n}', 'Guest {n}', 'Invitado {n}').replace('{n}', String(k));
        const tableGuests = tableGuest ? null : await tableGuestsOf(reservation.id);
        const wholeTable = wholeTableDoorState(reservation.entry_scanned, reservation.guest_count, tableGuests);
        const doorName = tableGuest
          ? tableGuestDoorName(tableGuest, reservation.full_name, guestWord)
          : reservation.full_name;
        const verdict = validateTableReservation(
          { type: tableGuest ? 'table_guest' : 'table_reservation', id: tableGuest?.id ?? reservation.id,
            name: doorName, status: reservation.status,
            scanned: tableGuest ? tableGuest.entry_scanned : wholeTable.scanned,
            scannedAt: (tableGuest ? tableGuest.entry_scanned_at : reservation.entry_scanned_at) ?? null,
            ...doorAttrs },
          scanCtx,
        );
        const tableFull = () => setLastScan({
          ok: false, name: doorName ?? undefined,
          reason: t('Table complète : les {total} personnes sont entrées', 'Table full: all {total} people are in', 'Mesa completa: las {total} personas ya han entrado')
            .replace('{total}', String(tableGuests?.total ?? reservation.guest_count ?? 1)),
        });
        if (verdict.status === 'already' && tableGuests) { tableFull(); return; }
        if (verdict.status !== 'success') { denyFromVerdict(verdict, doorName); return; }

        const alreadyScanned = () => setLastScan({ ok: false, name: doorName ?? undefined, reason: t('Déjà scanné', 'Already scanned') });
        const admitted = tableGuest ? 1 : wholeTable.headcount;
        let enteredName = doorName;
        let progress: string | null = null;
        if (tableGuest) {
          const entered = await retrySupabaseAction(() => enterTableGuest(tableGuest.id));
          if (entered === 0 && (await tableGuestsEnteredByMeJustNow(reservation.id, user!.id, tableGuest.id)) === 0) {
            alreadyScanned(); return;
          }
          // À quelle table il appartient, et combien sont déjà entrés (il peut passer avant le titulaire).
          const after = await tableGuestsOf(reservation.id).catch(() => null);
          if (after && after.total >= 2) {
            const p = tableDoorProgress(after.total, after.remaining);
            enteredName = tableGuestName(tableGuest, reservation.full_name, guestWord);
            progress = t('Table de {holder} · {entered} / {total} entrés', "{holder}'s table · {entered} / {total} in", 'Mesa de {holder} · {entered} / {total} dentro')
              .replace('{holder}', reservation.full_name || '')
              .replace('{entered}', String(p.entered)).replace('{total}', String(p.total));
          }
        } else if (tableGuests) {
          // UNE personne entre : la prochaine encore dehors (titulaire d'abord).
          const guest = await enterNextTableGuest(reservation.id, user!.id);
          if (!guest) { tableFull(); return; }
          enteredName = tableGuestDoorName(guest, reservation.full_name, guestWord);
          const p = tableDoorProgress(guest.total, guest.left);
          progress = p.full
            ? t('{total} / {total} entrés : table au complet', '{total} / {total} in: the whole table is in', '{total} / {total} dentro: mesa completa').replace(/\{total\}/g, String(p.total))
            : t('{entered} / {total} entrés', '{entered} / {total} in', '{entered} / {total} dentro')
              .replace('{entered}', String(p.entered)).replace('{total}', String(p.total));
        } else {
          const checkInTime = new Date().toISOString();
          const { data: updated } = await retrySupabaseAction(async () => {
            const r = await supabase.from('table_reservations')
              .update({ entry_scanned: true, entry_scanned_at: checkInTime, entry_scanned_by: user!.id, checked_in_at: checkInTime })
              .eq('id', reservation.id).eq('entry_scanned', false).select();
            if (r.error) throw r.error; return r;
          });
          if (!updated || updated.length === 0) { alreadyScanned(); return; }
        }

        const label = progress
          ? `${enteredName ?? ''} · ${progress}`.trim()
          : admitted > 1 ? `${doorName ?? ''} · ${admitted} ${t('pers.', 'ppl', 'pers.')}`.trim() : doorName;
        setLastScan({ ok: true, name: label ?? undefined });
        // Reste à régler au club : le videur le lit sur sa carte, la porte web aussi.
        const toPay = Math.max(0, Number(reservation.total_price ?? 0) - Number(reservation.deposit ?? 0));
        setDoorTicket({
          name: enteredName ?? null, roundName: t('Table VIP', 'VIP table', 'Mesa VIP'), headcount: admitted,
          orderSize: 1, placeOf: null, buyer: null,
          entryDeadline: null, includesDrink: false, drinkCutoff: null, pendingLate: null,
          ...(toPay > 0 ? { toPayOnSite: toPay } : {}),
        });
        setRecent(r => [{ name: label, at: new Date() }, ...r].slice(0, 5));
        toast.success(`✓ ${label ?? t('Entrée validée', 'Entry validated')}`);
        return;
      }

      // Guest list. Le scan de porte fait foi : valider l'entrée déclenche la
      // commission du promoteur, l'horodatage du scan servant les règles à
      // fenêtre de temps.
      const { data: gle, error: gleErr } = await supabase
        .from('guest_list_entries')
        .select('id, full_name, status, entry_scanned, entry_scanned_at, entry_deadline, entry_type, promoter_id, guest_list:guest_lists!inner(event_id, entry_deadline, free_before_time, includes_drink)')
        .or(`qr_code.eq.${qrCode},reservation_code.eq.${qrCode}`)
        .maybeSingle();
      if (gleErr) throw gleErr;
      if (gle) {
        const glList = gle.guest_list as unknown as { event_id: string; entry_deadline: string | null; free_before_time: string | null; includes_drink: boolean | null };
        if (glList?.event_id !== eventId) { setLastScan({ ok: false, reason: t('Mauvais événement', 'Wrong event') }); return; }

        const verdict = validateGuestListEntry(
          { type: 'guest_list_entry', id: gle.id, name: gle.full_name, status: gle.status,
            scanned: gle.entry_scanned, scannedAt: gle.entry_scanned_at ?? null,
            entryDeadline: gle.entry_deadline || null,
            glDeadline: glList.entry_deadline || null,
            freeBeforeTime: glList.free_before_time || null,
            eventStartAt: selectedEvent?.start_at ?? new Date().toISOString(),
            ...doorAttrs },
          scanCtx,
        );
        if (verdict.status !== 'success') { denyFromVerdict(verdict, gle.full_name); return; }

        const scanAt = new Date().toISOString();
        const { data: updated } = await retrySupabaseAction(async () => {
          const r = await supabase.from('guest_list_entries')
            .update({ entry_scanned: true, entry_scanned_at: scanAt, entry_scanned_by: user!.id })
            .eq('id', gle.id).eq('entry_scanned', false).select();
          if (r.error) throw r.error; return r;
        });
        if (!updated || updated.length === 0) { setLastScan({ ok: false, name: gle.full_name ?? undefined, reason: t('Déjà scanné', 'Already scanned') }); return; }

        // Commission du promoteur, sans bloquer le flux de la porte.
        if (gle.promoter_id) {
          supabase.rpc('record_promoter_conversion', {
            p_promoter_id: gle.promoter_id,
            p_conversion_type: 'guestlist',
            p_amount: 0,
            p_event_id: glList.event_id,
            p_guest_list_entry_id: gle.id,
            p_scan_at: scanAt,
          }).then(({ error }) => { if (error) console.error('record_promoter_conversion (guestlist)', error); });
        }

        setLastScan({ ok: true, name: gle.full_name ?? undefined });
        // Boisson offerte d'une invitation (entrée « + boisson » ou liste qui l'inclut) : même
        // carte que pour un billet, comme sur l'écran du videur.
        const glDrink = gle.entry_type === 'drink' || !!glList.includes_drink;
        setDoorTicket({
          name: gle.full_name ?? null,
          roundName: glDrink ? t('Guest list + boisson', 'Guest list + drink', 'Guest list + bebida') : t('Guest list', 'Guest list', 'Guest list'),
          headcount: 1, orderSize: 1, placeOf: null, buyer: null,
          entryDeadline: null, includesDrink: glDrink, drinkCutoff: null, pendingLate: null,
        });
        setRecent(r => [{ name: gle.full_name, at: new Date() }, ...r].slice(0, 5));
        toast.success(`✓ ${gle.full_name ?? t('Entrée validée', 'Entry validated')}`);
        return;
      }

      setLastScan({ ok: false, reason: t('Billet introuvable', 'Ticket not found') });
    } catch (e: unknown) {
      setLastScan({ ok: false, reason: (e as { message?: string }).message ?? t('Erreur de scan', 'Scan error') });
      toast.error((e as { message?: string }).message ?? t('Erreur de scan', 'Scan error'));
    } finally {
      setProcessing(false);
    }
  };

  /** Hors créneau accepté : l'entrée est validée MAINTENANT (même verrou « premier scan gagne »). */
  const acceptLateEntry = async () => {
    const card = doorTicket;
    const pending = card?.pendingLate;
    if (!card || !pending || lateBusy) return;
    setLateBusy(true);
    try {
      const table = pending.kind === 'ticket_attendee' ? 'ticket_attendees' : 'tickets';
      const scanAt = new Date().toISOString();
      let admittedCount = card.headcount;
      if (pending.places) {
        // QR entier d'un billet à places : UNE personne entre (la première place dehors).
        const place = await enterNextPlace(pending.id, user!.id);
        admittedCount = place ? 1 : 0;
        if (admittedCount === 0) {
          setDoorTicket(null);
          setLastScan({ ok: false, name: card.name ?? undefined, reason: t('Déjà scanné', 'Already scanned') });
          return;
        }
      } else {
        const { data: updated } = await retrySupabaseAction(async () => {
          const r = await supabase.from(table)
            .update({ entry_scanned: true, entry_scanned_at: scanAt, entry_scanned_by: user!.id })
            .eq('id', pending.id).eq('entry_scanned', false).select('id');
          if (r.error) throw r.error; return r;
        });
        if (!updated || updated.length === 0) {
          setDoorTicket(null);
          setLastScan({ ok: false, name: card.name ?? undefined, reason: t('Déjà scanné', 'Already scanned') });
          return;
        }
      }
      if (pending.kind === 'ticket_attendee') {
        await retrySupabaseAction(async () => {
          const r = await supabase.from('tickets')
            .update({ entry_scanned: true, entry_scanned_at: scanAt, entry_scanned_by: user!.id })
            .eq('id', pending.ticketId).eq('entry_scanned', false);
          if (r.error) throw r.error; return r;
        });
      }
      const late = card.entryDeadline ? computeLateness(card.entryDeadline, nowAtDoor()).lateLabel : '';
      setDoorTicket({ ...card, headcount: admittedCount, pendingLate: null });
      setLateStep('decide');
      setDoorEnteredQr({ qr: pending.qr, at: Date.now() });
      setLastScan({ ok: true, name: card.name ?? undefined });
      setRecent(r => [{ name: card.name, at: new Date() }, ...r].slice(0, 5));
      toast.success(`✓ ${card.name ?? t('Entrée validée', 'Entry validated')}${late ? ` — ${tk('bouncer.despiteLate')} ${late}` : ''}`);
    } catch (e: unknown) {
      toast.error((e as { message?: string }).message ?? t('Erreur de scan', 'Scan error'));
    } finally {
      setLateBusy(false);
    }
  };

  /**
   * Hors créneau, premier temps : « Refuser l'entrée » n'écrit RIEN. Il ouvre le
   * second temps (rembourser ou non), avec le montant exact lu chez staff-cancel.
   */
  const denyLateEntry = async () => {
    const pending = doorTicket?.pendingLate;
    if (!pending || lateBusy) return;
    setLateStep('refund');
    setLatePreview(null);
    setLatePreviewLoading(true);
    const preview = await fetchDoorRefundPreview({ kind: pending.kind, id: pending.id });
    setLatePreview(preview);
    setLatePreviewLoading(false);
  };

  /**
   * Refusé + remboursé : le billet n'a pas été consommé au scan, le
   * remboursement net peut donc passer. Un QR nominatif ne rembourse que SA
   * place (les autres restent valables) ; le QR du billet entier, la commande.
   */
  const refundLateEntry = async () => {
    const card = doorTicket;
    const pending = card?.pendingLate;
    if (!card || !pending || lateBusy) return;
    setLateBusy(true);
    try {
      const late = card.entryDeadline ? computeLateness(card.entryDeadline, nowAtDoor()).lateLabel : '';
      const res = await refundAtDoor(
        { kind: pending.kind, id: pending.id },
        { reason: tk('bouncer.lateRefundReason').replace('{late}', late) },
      );
      setDoorTicket(null);
      setLateStep('decide');
      setLatePreview(null);
      setLastScan({
        ok: false,
        name: card.name ?? undefined,
        reason: res.placeRefund
          ? t('Hors créneau : entrée refusée, place remboursée', 'Out of slot: entry denied, place refunded', 'Fuera de franja: entrada denegada, plaza reembolsada')
          : t('Hors créneau : entrée refusée, billet remboursé', 'Out of slot: entry denied, ticket refunded', 'Fuera de franja: entrada denegada, entrada reembolsada'),
      });
      if (res.refundFailed) toast.error(tk('bouncer.refundFailedDesc'));
      else toast.success(`${tk('bouncer.refundAmount')} ${res.refundAmount.toFixed(2)}€`);
    } catch (e: unknown) {
      const key = doorRefusalKey(e);
      toast.error(`${tk('bouncer.cancelError')} — ${key ? tk(key) : (e as { message?: string }).message ?? ''}`);
    } finally {
      setLateBusy(false);
    }
  };

  /** Refusé sans remboursement : rien n'est écrit, le billet reste valable (un nouveau scan reposera la question). */
  const declineLateRefund = () => {
    const card = doorTicket;
    if (!card || lateBusy) return;
    setDoorTicket(null);
    setLateStep('decide');
    setLatePreview(null);
    setLastScan({
      ok: false,
      name: card.name ?? undefined,
      reason: t('Hors créneau : entrée refusée, billet non remboursé', 'Out of slot: entry denied, ticket not refunded', 'Fuera de franja: entrada denegada, entrada no reembolsada'),
    });
  };

  const handleCancelScan = async (qrText: string) => {
    const qrCode = qrText.trim();
    if (!eventId || !qrCode || processing) return;
    setProcessing(true);
    setLastScan(null);
    setScannedTicket(null);
    try {
      const { data: att } = await supabase
        .from('ticket_attendees')
        .select('id, ticket_id, full_name, entry_scanned')
        .eq('qr_code', qrCode).maybeSingle();

      let parentTicketId: string | null = null;
      let attendeeId: string | undefined;
      if (att) { parentTicketId = att.ticket_id; attendeeId = att.id; }
      else {
        const { data: tk } = await supabase
          .from('tickets').select('id').eq('qr_code', qrCode).maybeSingle();
        if (tk) parentTicketId = tk.id;
      }
      if (!parentTicketId) { setLastScan({ ok: false, reason: t('Billet introuvable', 'Ticket not found') }); return; }

      const { data: full } = await supabase
        .from('tickets')
        .select('id, full_name, user_email, total_price, service_fee, event_id, status, entry_scanned, quantity, stripe_payment_intent_id, events!inner(id, title)')
        .eq('id', parentTicketId).maybeSingle();
      if (!full) { setLastScan({ ok: false, reason: t('Billet introuvable', 'Ticket not found') }); return; }
      if (full.event_id !== eventId) { setLastScan({ ok: false, reason: t('Mauvais événement', 'Wrong event') }); return; }
      if (full.status !== 'paid') { setLastScan({ ok: false, reason: t('Non remboursable (statut)', 'Not refundable (status)') }); return; }
      // QR nominatif : c'est la PLACE qu'on annule — un autre ami déjà entré n'y change rien.
      if (att && await isPlaceRefunded(att.id)) { setLastScan({ ok: false, reason: tk('bouncer.refusal.already_refunded') }); return; }
      // QR du billet entier d'un billet à places : annulable tant qu'une place est libre
      // (staff-cancel ne rend alors que les places pas encore entrées).
      const wholePlaces = att ? null : await ticketPlacesOf(full.id, full.quantity);
      const alreadyIn = att ? !!att.entry_scanned : wholePlaces ? wholePlaces.remaining === 0 : full.entry_scanned;
      if (alreadyIn) { setLastScan({ ok: false, reason: t('Déjà entré : annulation impossible', 'Already entered: cannot cancel') }); return; }

      setScannedTicket({
        id: full.id,
        attendeeId,
        fullName: att?.full_name ?? full.full_name ?? null,
        userEmail: full.user_email ?? null,
        totalPrice: Number(full.total_price ?? 0),
        serviceFee: Number(full.service_fee ?? 0),
        eventId: full.event_id,
        eventTitle: (full as unknown as { events?: { title?: string } | null }).events?.title ?? '',
        status: full.status,
        entryScanned: full.entry_scanned,
        paymentIntentId: full.stripe_payment_intent_id ?? null,
      });
      setCancelPreview(null);
      void fetchDoorRefundPreview(attendeeId ? { kind: 'ticket_attendee', id: attendeeId } : { kind: 'ticket', id: full.id })
        .then(setCancelPreview);
    } catch (e: unknown) {
      setLastScan({ ok: false, reason: (e as { message?: string }).message ?? t('Erreur de scan', 'Scan error') });
    } finally {
      setProcessing(false);
    }
  };

  const getFinalReason = () => {
    if (refundReason === 'other') return customReason || REFUND_REASONS.other[language];
    return REFUND_REASONS[refundReason]?.[language] || '';
  };

  const confirmCancelTicket = async () => {
    if (!scannedTicket) return;
    const finalReason = getFinalReason();
    if (!finalReason) { toast.error(t('Sélectionnez un motif', 'Select a reason')); return; }
    setIsCancelling(true);
    try {
      // QR nominatif : seule la place de cet ami est annulée et remboursée.
      const res = await refundAtDoor(
        scannedTicket.attendeeId
          ? { kind: 'ticket_attendee', id: scannedTicket.attendeeId }
          : { kind: 'ticket', id: scannedTicket.id },
        { reason: finalReason },
      );
      if (res.refundFailed) toast.error(tk('bouncer.refundFailedDesc'));
      else toast.success(`${res.placeRefund ? t('Place annulée', 'Place cancelled', 'Plaza anulada') : t('Billet annulé', 'Ticket cancelled', 'Entrada anulada')} — ${res.refundAmount.toFixed(2)}€ ${t('remboursés', 'refunded', 'reembolsados')}`);
      setShowCancelConfirm(false);
      resetTicketScan();
    } catch (e: unknown) {
      const key = doorRefusalKey(e);
      toast.error(key ? tk(key) : (e as { message?: string }).message ?? t("Erreur lors de l'annulation", 'Cancel error'));
    } finally {
      setIsCancelling(false);
    }
  };

  const refundPreview = useMemo(() => {
    if (!scannedTicket) return null;
    const total = scannedTicket.totalPrice;
    const yunoFee = scannedTicket.serviceFee;
    const stripeFee = calcStripeFee(Math.round(total * 100));
    // Le montant rendu est celui de staff-cancel (aperçu) ; l'estimation locale
    // ne sert qu'en attendant, et jamais pour une place seule.
    const net = cancelPreview?.amount
      ?? (scannedTicket.attendeeId ? null : Math.max(0, Math.round((total - yunoFee - stripeFee) * 100) / 100));
    return { total, yunoFee, stripeFee, net, place: !!scannedTicket.attendeeId, remaining: cancelPreview?.scope === 'remaining' };
  }, [scannedTicket, cancelPreview]);

  const handleDrinkScan = async (qrText: string) => {
    const code = qrText.trim();
    if (!eventId || !code || drinkProcessing) return;
    setDrinkProcessing(true);
    setDrinkResult(null);
    try {
      const { data: order } = await supabase
        .from('orders')
        .select('id, token, status, served_at, token_used, event_id, items')
        .eq('token', code).maybeSingle();
      if (!order) { setDrinkResult({ ok: false, reason: t('Commande introuvable', 'Order not found') }); return; }
      if (order.event_id && order.event_id !== eventId) { setDrinkResult({ ok: false, reason: t('Mauvais événement', 'Wrong event') }); return; }
      if (order.status !== 'paid') { setDrinkResult({ ok: false, reason: t('Non payée', 'Not paid') }); return; }
      if (order.served_at || order.token_used) { setDrinkResult({ ok: false, reason: t('Déjà servie', 'Already served') }); return; }
      const { data: { session } } = await supabase.auth.getSession();
      // Verrou : deux téléphones qui scannent la même commande → un seul « servie ».
      const { data: servedRows, error } = await supabase.from('orders')
        .update({ served_at: new Date().toISOString(), token_used: true, status: 'served', served_by: session?.user?.id })
        .eq('id', order.id).is('served_at', null).eq('token_used', false)
        .select('id');
      if (error) throw error;
      if (!servedRows || servedRows.length === 0) {
        setDrinkResult({ ok: false, reason: t('Déjà servie', 'Already served') });
        return;
      }
      const itemsLabel = Array.isArray(order.items)
        ? (order.items as { qty?: number; quantity?: number; name?: string }[]).map(i => `${i.qty ?? i.quantity ?? 1}× ${i.name ?? '—'}`).join(', ')
        : '';
      setDrinkResult({ ok: true, label: itemsLabel || t('Commande validée', 'Order validated') });
      toast.success(t('Commande servie', 'Order served'));
    } catch (e: unknown) {
      setDrinkResult({ ok: false, reason: (e as { message?: string }).message ?? t('Erreur de scan', 'Scan error') });
    } finally {
      setDrinkProcessing(false);
    }
  };

  // Vestiaire de la soirée — club OU soirée sans club : la base lit le QR
  // (cloakroom_lookup) et rend le vêtement (cloakroom_retrieve), comme l'écran
  // du préposé. Avant, l'onglet exigeait un club et ne pouvait rien lire.
  const handleCloakroomScan = async (qrText: string) => {
    const code = qrText.trim();
    if (!eventId || !code || cloakProcessing) return;
    setCloakProcessing(true);
    setCloakResult(null);
    try {
      const { data, error } = await untypedClient.rpc('cloakroom_lookup', { p_qr: code, p_event: eventId });
      if (error) throw error;
      const found = data as { ok: boolean; reason?: string; mode?: string; tx?: { id: string; cloakroom_number: string; items_count: number } } | null;
      if (!found?.ok) {
        setCloakResult({ ok: false, reason: found?.reason === 'other_night'
          ? t("QR d'une autre soirée", 'QR for another night')
          : t('QR non reconnu', 'Unrecognized QR') });
        return;
      }
      if (found.mode !== 'retrieve' || !found.tx) {
        setCloakResult({ ok: false, reason: t('Aucun dépôt en cours pour ce QR', 'No open deposit for this QR'),
          label: t("Les dépôts se font depuis l'espace Vestiaire (app Yuno Pro).", 'Deposits are made from the Cloakroom space (Yuno Pro app).') });
        return;
      }
      setCloakResult({
        ok: true,
        txId: found.tx.id,
        label: `${t('Vestiaire', 'Cloakroom')} #${found.tx.cloakroom_number} · ${found.tx.items_count ?? 1} ${t('pièce(s)', 'item(s)')}`,
      });
    } catch {
      setCloakResult({ ok: false, reason: t('Erreur de scan', 'Scan error') });
    } finally {
      setCloakProcessing(false);
    }
  };

  const handleCloakroomReturn = async () => {
    const txId = cloakResult?.txId;
    if (!txId || cloakProcessing) return;
    setCloakProcessing(true);
    try {
      const { data, error } = await untypedClient.rpc('cloakroom_retrieve', { p_tx: txId });
      if (error) throw error;
      const res = data as { ok: boolean; reason?: string } | null;
      if (res?.ok) {
        toast.success(t('Vestiaire rendu', 'Item returned'));
        setCloakResult({ ok: true, label: `${cloakResult?.label ?? ''} — ${t('rendu', 'returned')}` });
      } else {
        setCloakResult({ ok: false, reason: res?.reason === 'already_retrieved'
          ? t('Déjà rendu par un collègue', 'Already returned by a teammate')
          : t('Action impossible', 'Not allowed') });
      }
    } catch {
      toast.error(t('Erreur', 'Error'));
    } finally {
      setCloakProcessing(false);
    }
  };

  if (events.length === 0) {
    return (
      <OrgPage className="mx-auto max-w-[1340px]">
        <OrgPageHeader title={t('Check-in', 'Check-in')} subtitle={t('Scannez les QR codes des participants.', "Scan attendees' QR codes.")} />
        <OrgEmptyState icon={ScanLine} title={t('Aucun événement actif.', 'No active events.')} />
      </OrgPage>
    );
  }

  const infoBanner = (icon: LucideIcon, text: string, tone: 'info' | 'danger' = 'info') => {
    const Icon = icon;
    const styles = tone === 'danger'
      ? { background: 'rgba(255,92,99,0.06)', border: '1px solid rgba(255,92,99,0.25)', color: RED_SOFT }
      : { background: 'rgba(232,25,44,0.05)', border: '1px solid rgba(232,25,44,0.2)', color: RED };
    return (
      <div className="flex items-start gap-2 rounded-xl p-3" style={{ background: styles.background, border: styles.border }}>
        <Icon className="mt-0.5 h-5 w-5 shrink-0" style={{ color: styles.color }} />
        <p style={{ color: T3, fontSize: 11.5 }}>{text}</p>
      </div>
    );
  };

  return (
    <OrgPage className="mx-auto max-w-[1340px]">
      <OrgPageHeader
        title={t('Check-in', 'Check-in')}
        subtitle={t('Différenciez les scans par type pour ne rien mélanger.', 'Differentiate scans by type to keep things tidy.')}
      />

      <div className="space-y-4">
        <OrgCard>
          <div className="p-4">
            <FieldLabel>{t('Événement', 'Event')}</FieldLabel>
            <DarkSelect value={eventId} onChange={(v) => { setEventId(v); resetTicketScan(); setDrinkResult(null); setCloakResult(null); }} placeholder={t('Choisir un événement', 'Select event')}>
              {events.map(e => <option key={e.id} value={e.id} style={{ background: 'var(--sf-0a0a0c)' }}>{e.title}</option>)}
            </DarkSelect>
          </div>
        </OrgCard>

        <OrgTabs<ScanTab>
          value={tab}
          onChange={(v) => { setTab(v); resetTicketScan(); setDrinkResult(null); setCloakResult(null); }}
          className="w-full justify-center"
          tabs={[
            { value: 'tickets', label: t('Billets', 'Tickets'), icon: <TicketIcon className="h-4 w-4" /> },
            ...(DRINKS_PILLAR_LIVE ? [{ value: 'drinks' as const, label: t('Boissons', 'Drinks'), icon: <Wine className="h-4 w-4" /> }] : []),
            { value: 'cloakroom', label: t('Vestiaire', 'Cloakroom'), icon: <Shirt className="h-4 w-4" /> },
          ]}
        />

        {/* TICKETS */}
        {tab === 'tickets' && (
          <div className="space-y-4">
            <OrgTabs<TicketMode>
              value={ticketMode}
              onChange={(v) => { setTicketMode(v); resetTicketScan(); }}
              className="w-full justify-center"
              tabs={[
                { value: 'entry', label: t('Accepter', 'Accept'), icon: <CheckCircle2 className="h-4 w-4" /> },
                { value: 'cancel', label: t('Annuler', 'Cancel'), icon: <Ban className="h-4 w-4" /> },
              ]}
            />

            {ticketMode === 'entry' && (
              <div className="grid gap-4 lg:grid-cols-2">
                {/* Left — scanner, puis recherche par nom (téléphone déchargé,
                    invité ajouté à la dernière minute…). Le clic rejoue
                    handleEntryScan : mêmes contrôles, même trace qu'un scan. */}
                <div className="space-y-4">
                  <OrgQRScanner onScan={handleEntryScan} />
                  <OrgCard>
                    <div className="p-4">
                      <h3 className="mb-3 flex items-center gap-2" style={{ color: T1, fontSize: 13, fontWeight: 600 }}>
                        <ClipboardList className="h-4 w-4" style={{ color: T3 }} />
                        {t('Chercher un nom', 'Search a name')}
                      </h3>
                      <DoorSearchPanel eventId={eventId || null} onPick={handleDoorPick} enteredQr={doorEnteredQr} />
                    </div>
                  </OrgCard>
                </div>
                {/* Right — result + recent */}
                <div className="space-y-4">
                  {doorTicket?.pendingLate
                    ? (
                      <LateDecisionCard
                        ticket={doorTicket}
                        lateLabel={doorTicket.entryDeadline ? computeLateness(doorTicket.entryDeadline, nowAtDoor()).lateLabel : ''}
                        busy={lateBusy}
                        step={lateStep}
                        preview={latePreview}
                        previewLoading={latePreviewLoading}
                        onAccept={acceptLateEntry}
                        onDeny={denyLateEntry}
                        onRefund={refundLateEntry}
                        onNoRefund={declineLateRefund}
                        onBack={() => setLateStep('decide')}
                        tk={tk}
                        t={t}
                      />
                    )
                    : lastScan
                    ? (
                      <>
                        <ScanResult ok={lastScan.ok} title={lastScan.ok ? t('Entrée validée', 'Entry validated') : (lastScan.reason ?? t('Refusé', 'Denied'))} sub={lastScan.name} />
                        {/* Le tarif et la boisson offerte ne se lisent que sur une entrée
                            ACCORDÉE : jamais sur un refus ni sur un « déjà scanné ». */}
                        {lastScan.ok && doorTicket && (
                          <DoorTicketDetails
                            ticket={doorTicket}
                            drinkTooLate={!!doorTicket.drinkCutoff && computeLateness(doorTicket.drinkCutoff, nowAtDoor()).isPast}
                            drinkMode={venueDrinkMode}
                            tk={tk}
                            t={t}
                          />
                        )}
                      </>
                    )
                    : <WaitingPanel text={t('Scannez un billet pour valider l\'entrée.', 'Scan a ticket to validate entry.')} />}
                  {recent.length > 0 && (
                    <OrgCard>
                      <div className="p-4">
                        <h3 className="mb-2 flex items-center gap-2" style={{ color: T1, fontSize: 13, fontWeight: 600 }}><Clock className="h-4 w-4" style={{ color: T3 }} />{t('Derniers scans', 'Recent scans')}</h3>
                        <div className="space-y-1">
                          {recent.map((r, i) => (
                            <div key={i} className="flex justify-between py-1" style={{ fontSize: 13 }}>
                              <span style={{ color: T2 }}>{r.name ?? '—'}</span>
                              <span style={{ color: T3, fontSize: 11.5 }}>{r.at.toLocaleTimeString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </OrgCard>
                  )}
                </div>
              </div>
            )}

            {ticketMode === 'cancel' && (
              <div className="grid gap-4 lg:grid-cols-2">
                {/* Left — scanner + policy */}
                <div className="space-y-4">
                  {infoBanner(AlertTriangle, t('Politique Yuno : remboursement = montant payé − frais de service − frais Stripe.', 'Yuno policy: refund = paid − service fee − Stripe fee.'), 'danger')}
                  {!scannedTicket && <OrgQRScanner onScan={handleCancelScan} />}
                </div>
                {/* Right — result / refund panel */}
                <div className="space-y-4">
                  {lastScan && !lastScan.ok && !scannedTicket && <ScanResult ok={false} title={lastScan.reason ?? '—'} />}
                  {!scannedTicket && (!lastScan || lastScan.ok) && <WaitingPanel text={t('Scannez un billet à annuler.', 'Scan a ticket to cancel.')} />}
                  {scannedTicket && refundPreview && (
                    <OrgCard>
                      <div className="space-y-4 p-5">
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4" style={{ color: T3 }} />
                          <div>
                            <div style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{scannedTicket.fullName ?? scannedTicket.userEmail ?? '—'}</div>
                            <div style={{ color: T3, fontSize: 11.5 }}>{scannedTicket.eventTitle}</div>
                          </div>
                        </div>

                        <div className="space-y-1 rounded-xl p-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, fontSize: 13 }}>
                          {refundPreview.place || refundPreview.remaining ? (
                            <p style={{ color: T2, fontSize: 12.5 }}>
                              {refundPreview.place
                                ? tk('bouncer.refundScopePlace')
                                : tk('bouncer.refundScopeRemaining').replace('{n}', String(cancelPreview?.count ?? ''))}
                            </p>
                          ) : (<>
                            <Row label={t('Total payé', 'Total paid')} value={`${refundPreview.total.toFixed(2)}€`} />
                            <Row label={t('Frais Yuno', 'Yuno fee')} value={`−${refundPreview.yunoFee.toFixed(2)}€`} />
                            <Row label={t('Frais Stripe', 'Stripe fee')} value={`−${refundPreview.stripeFee.toFixed(2)}€`} />
                          </>)}
                          <div className="mt-1 flex justify-between border-t pt-2" style={{ borderColor: BORDER }}>
                            <span style={{ color: T1, fontWeight: 600 }}>{t('Remboursement client', 'Customer refund')}</span>
                            <span style={{ color: POS, fontWeight: 700 }}>{refundPreview.net == null ? '…' : `${refundPreview.net.toFixed(2)}€`}</span>
                          </div>
                        </div>

                        <div>
                          <FieldLabel>{t('Motif du refus', 'Refusal reason')} *</FieldLabel>
                          <DarkSelect value={refundReason} onChange={setRefundReason} placeholder={t('Choisir un motif', 'Select a reason')}>
                            {Object.keys(REFUND_REASONS).map(key => (
                              <option key={key} value={key} style={{ background: 'var(--sf-0a0a0c)' }}>{REFUND_REASONS[key][language]}</option>
                            ))}
                          </DarkSelect>
                          {refundReason === 'other' && (
                            <div className="mt-2">
                              <DarkTextarea placeholder={t('Précisez le motif…', 'Specify the reason…')} value={customReason} onChange={setCustomReason} rows={2} />
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <OrgButton variant="secondary" onClick={resetTicketScan} disabled={isCancelling}>{t('Annuler', 'Cancel')}</OrgButton>
                          <OrgButton variant="primary" onClick={() => setShowCancelConfirm(true)} disabled={!refundReason || (refundReason === 'other' && !customReason.trim()) || isCancelling}>
                            <Ban className="h-4 w-4" />{t('Annuler le billet', 'Cancel ticket')}
                          </OrgButton>
                        </div>
                      </div>
                    </OrgCard>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* DRINKS */}
        {tab === 'drinks' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              {infoBanner(Wine, t("Scannez le QR de retrait d'une commande boisson pour la marquer servie.", 'Scan a drink order pickup QR to mark it served.'))}
              <OrgQRScanner onScan={handleDrinkScan} />
            </div>
            <div className="space-y-4">
              {drinkResult
                ? <ScanResult ok={drinkResult.ok} title={drinkResult.ok ? t('Commande servie', 'Order served') : (drinkResult.reason ?? '—')} sub={drinkResult.label} />
                : <WaitingPanel text={t('Scannez une commande boisson.', 'Scan a drink order.')} />}
            </div>
          </div>
        )}

        {/* CLOAKROOM */}
        {tab === 'cloakroom' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              {infoBanner(Shirt, t("Scannez le QR d'un participant pour voir et rendre son dépôt vestiaire.", 'Scan an attendee QR to view and return their cloakroom deposit.'))}
              <OrgQRScanner onScan={handleCloakroomScan} />
            </div>
            <div className="space-y-4">
              {cloakResult
                ? (
                  <>
                    <ScanResult ok={cloakResult.ok} title={cloakResult.ok ? t('Dépôt trouvé', 'Deposit found') : (cloakResult.reason ?? '—')} sub={cloakResult.label} />
                    {cloakResult.ok && cloakResult.txId && (
                      <OrgButton variant="primary" className="w-full" disabled={cloakProcessing} onClick={handleCloakroomReturn}>
                        {t('Rendre le vestiaire', 'Return the item')}
                      </OrgButton>
                    )}
                  </>
                )
                : <WaitingPanel text={t('Scannez le QR d\'un participant.', 'Scan an attendee QR.')} />}
            </div>
          </div>
        )}
      </div>

      <AlertDialog open={showCancelConfirm} onOpenChange={setShowCancelConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Confirmer l'annulation", 'Confirm cancellation')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('Le billet sera annulé et un remboursement sera initié selon la politique Yuno. Le client recevra un e-mail.',
                 'The ticket will be cancelled and a refund initiated per Yuno policy. The customer will receive an email.')}
              {refundPreview?.place && (
                <span className="mt-2 block">{tk('bouncer.refundScopePlace')}</span>
              )}
              {refundPreview && refundPreview.net != null && (
                <span className="mt-2 block font-semibold text-foreground">
                  {t('Remboursement', 'Refund')} : {refundPreview.net.toFixed(2)}€
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isCancelling}>{t('Retour', 'Back')}</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmCancelTicket(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={isCancelling}>
              {isCancelling ? '...' : t('Confirmer & rembourser', 'Confirm & refund')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </OrgPage>
  );
}

type DictT = (key: string) => string;
type InlineT = (fr: string, en: string, es?: string) => string;

const AMBER = 'var(--acc-f59e0b)';

/**
 * Billet hors créneau en attente : les mêmes deux temps que l'app Yuno Pro,
 * avec ses mots. 1) Laisser entrer ou refuser l'entrée. 2) Refusé : rembourser
 * (montant exact lu chez staff-cancel) ou non. Rien n'est écrit avant un choix.
 */
function LateDecisionCard({
  ticket, lateLabel, busy, step, preview, previewLoading, onAccept, onDeny, onRefund, onNoRefund, onBack, tk, t,
}: {
  ticket: DoorTicket;
  lateLabel: string;
  busy: boolean;
  step: 'decide' | 'refund';
  preview: DoorRefundPreview | null;
  previewLoading: boolean;
  onAccept: () => void;
  onDeny: () => void;
  onRefund: () => void;
  onNoRefund: () => void;
  onBack: () => void;
  tk: DictT;
  t: InlineT;
}) {
  const isPlace = ticket.pendingLate?.kind === 'ticket_attendee';
  const who = ticket.name ?? t('ce client', 'this guest', 'este cliente');
  return (
    <OrgCard style={{ border: '1px solid rgba(245,158,11,0.45)', background: 'rgba(245,158,11,0.07)' }}>
      <div className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-8 w-8 shrink-0" style={{ color: AMBER }} />
          <div className="min-w-0">
            <div style={{ color: AMBER, fontSize: 14, fontWeight: 700 }}>{tk('bouncer.outOfSlot')}</div>
            {ticket.name && <div className="truncate" style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{ticket.name}</div>}
            <div style={{ color: T3, fontSize: 12.5 }}>
              {ticket.roundName ? `${ticket.roundName} · ` : ''}{tk('tickets.entryBefore')} {ticket.entryDeadline}
            </div>
            {lateLabel && (
              <div className="mt-1" style={{ color: AMBER, fontSize: 13, fontWeight: 600 }}>+{lateLabel} {tk('bouncer.late')}</div>
            )}
          </div>
        </div>
        {step === 'refund' ? (
          <div className="space-y-3">
            <div className="rounded-xl p-3" style={{ background: 'rgba(232,25,44,0.08)', border: '1px solid rgba(232,25,44,0.3)' }}>
              <div style={{ color: RED, fontSize: 13, fontWeight: 700 }}>{tk('bouncer.entryDenied')}</div>
              <div className="mt-1" style={{ color: T1, fontSize: 13.5 }}>{tk('bouncer.refundQuestion').replace('{name}', who)}</div>
              <div className="mt-1" style={{ color: T2, fontSize: 12 }}>
                {isPlace
                  ? tk('bouncer.refundScopePlace')
                  : preview?.scope === 'remaining'
                    ? tk('bouncer.refundScopeRemaining').replace('{n}', String(ticket.headcount))
                  : ticket.headcount > 1
                    ? tk('bouncer.refundScopeOrder').replace('{n}', String(ticket.headcount))
                    : tk('bouncer.refundScopeTicket')}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <OrgButton variant="danger" onClick={onRefund} disabled={busy || previewLoading}>
                <Ban className="h-4 w-4" />
                {busy ? '…' : preview ? `${tk('bouncer.refundYes')} · ${preview.amount.toFixed(2)}€` : tk('bouncer.refundYes')}
              </OrgButton>
              <OrgButton variant="secondary" onClick={onNoRefund} disabled={busy}>
                {tk('bouncer.refundNo')}
              </OrgButton>
            </div>
            <button
              type="button"
              className="w-full text-center underline underline-offset-2"
              style={{ color: T3, fontSize: 12 }}
              onClick={onBack}
              disabled={busy}
            >
              {tk('bouncer.backToDecision')}
            </button>
          </div>
        ) : (
          <>
            <p style={{ color: T3, fontSize: 12 }}>
              {t("Rien n'est validé tant que vous n'avez pas choisi.", 'Nothing is validated until you decide.', 'No se valida nada hasta que decidas.')}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <OrgButton variant="danger" onClick={onDeny} disabled={busy}>
                <XCircle className="h-4 w-4" />{tk('bouncer.denyEntry')}
              </OrgButton>
              <OrgButton variant="primary" onClick={onAccept} disabled={busy}>
                <CheckCircle2 className="h-4 w-4" />{busy ? '…' : tk('bouncer.letIn')}
              </OrgButton>
            </div>
          </>
        )}
      </div>
    </OrgCard>
  );
}

/** Carte d'une entrée accordée : tarif, heure limite, boisson offerte à remettre (ou plus). */
function DoorTicketDetails({
  ticket, drinkTooLate, drinkMode, tk, t,
}: {
  ticket: DoorTicket;
  drinkTooLate: boolean;
  drinkMode: 'credits' | 'bouncer_notify';
  tk: DictT;
  t: InlineT;
}) {
  return (
    <OrgCard>
      <div className="space-y-3 p-4" style={{ fontSize: 13 }}>
        {ticket.roundName && <Row label={t('Tarif', 'Ticket type', 'Tarifa')} value={ticket.roundName} />}
        {ticket.entryDeadline && <Row label={tk('tickets.entryDeadline')} value={ticket.entryDeadline} />}
        {/* Combien de personnes CE QR fait entrer, en gros : un QR de groupe
            ne doit jamais se lire comme un billet seul (test du 27/10). */}
        <div
          className="rounded-xl px-4 py-3 text-center"
          style={ticket.headcount >= 2
            ? { background: 'rgba(52,211,153,0.14)', border: '1px solid rgba(52,211,153,0.5)', color: POS }
            : { background: 'rgb(var(--ink) / 0.05)', border: '1px solid rgb(var(--ink) / 0.10)', color: T1 }}
        >
          <div className="flex items-baseline justify-center gap-2">
            <span className="tabular-nums" style={{ fontSize: 40, fontWeight: 800, lineHeight: 1 }}>{ticket.headcount}</span>
            <span style={{ fontSize: 16, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {ticket.headcount >= 2 ? tk('bouncer.peopleMany') : tk('bouncer.peopleOne')}
            </span>
          </div>
          {ticket.orderSize >= 2 && !ticket.placeOf && (
            <div className="mt-1 truncate" style={{ color: T2, fontSize: 12, fontWeight: 600 }}>
              {ticket.headcount < ticket.orderSize
                ? tk('bouncer.groupQrPartial').replace('{n}', String(ticket.orderSize - ticket.headcount)).replace('{total}', String(ticket.orderSize))
                : tk('bouncer.groupQr').replace('{total}', String(ticket.orderSize))}
            </div>
          )}
        </div>
        {ticket.toPayOnSite != null && (
          <Row label={t('Reste à régler sur place', 'Left to pay on site', 'Por pagar en el local')} value={`${ticket.toPayOnSite.toFixed(2)} €`} />
        )}
        {ticket.includesDrink && (
          drinkMode === 'credits' ? (
            <div className="flex items-center gap-2" style={{ color: T1, fontWeight: 500 }}>
              <Wine className="h-4 w-4 shrink-0" style={{ color: RED }} />{tk('bouncer.freeDrinkIncluded')}
            </div>
          ) : drinkTooLate ? (
            <div className="flex items-center gap-2 rounded-xl p-3" style={{ background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.4)' }}>
              <Wine className="h-5 w-5 shrink-0" style={{ color: AMBER }} />
              <span style={{ color: AMBER, fontWeight: 600 }}>{tk('bouncer.drinkCutoffPassed').replace('{time}', ticket.drinkCutoff ?? '')}</span>
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-xl p-3" style={{ background: 'rgba(52,211,153,0.10)', border: '1px solid rgba(52,211,153,0.4)' }}>
              <Wine className="h-6 w-6 shrink-0" style={{ color: POS }} />
              <div className="min-w-0">
                <div style={{ color: POS, fontWeight: 700 }}>{tk('bouncer.giveDrink')}</div>
                <div style={{ color: T2, fontSize: 12 }}>
                  {ticket.headcount}x — {tk('bouncer.giveDrinkDesc')}
                  {ticket.drinkCutoff ? ` · ${tk('bouncer.drinkUntil').replace('{time}', ticket.drinkCutoff)}` : ''}
                </div>
              </div>
            </div>
          )
        )}
      </div>
    </OrgCard>
  );
}

function WaitingPanel({ text }: { text: string }) {
  return (
    <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-2xl px-4 py-10 text-center"
      style={{ border: `1px dashed ${BORDER}`, background: 'rgb(var(--ink)/0.012)' }}>
      <ScanLine className="mb-3 h-9 w-9" style={{ color: 'rgb(var(--ink)/0.14)' }} />
      <p style={{ color: T3, fontSize: 12.5 }}>{text}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span style={{ color: T3 }}>{label}</span>
      <span style={{ color: T2 }}>{value}</span>
    </div>
  );
}
