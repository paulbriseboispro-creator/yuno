import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchManifest, getStoredManifest, purgeExpiredManifests } from '@/lib/offline/manifest';
import { getOfflineDb, getDeviceId, type ManifestEntry, type StoredManifest } from '@/lib/offline/db';
import { enqueueScan, pendingCount, replayQueue, type ReplaySummary } from '@/lib/offline/queue';
import {
  computeGuestListDeadline,
  validateTicketEntry,
  validateGuestListEntry,
  validateTableReservation,
} from '@/lib/scan/rules';
import type { DoorScope, ScanEntity, ScanVerdict } from '@/lib/scan/types';
import { useNetworkStatus } from '@/components/pro/OfflinePill';
import { isProApp } from '@/lib/native';

export interface OfflineScanResult {
  verdict: ScanVerdict;
  kind: 'ticket' | 'guest_list' | 'table' | 'not_found';
  name: string | null;
  entry: ManifestEntry | null;
  /** QR du billet entier d'un billet à places : il fait entrer UNE personne (1). */
  headcount?: number;
  /** QR du billet entier : la place qui vient d'entrer et celles encore dehors après elle. */
  wholePlace?: { name: string | null; left: number };
  /** QR de la réservation d'une table : la personne qui vient d'entrer (une par scan). */
  wholeTableGuest?: { entry: ManifestEntry; left: number; total: number };
  /** Ticket d'un invité de table : personnes de sa table encore dehors après ce scan, sur le total. */
  tableGuestProgress?: { left: number; total: number };
  offline: true;
}

interface IndexedEntry {
  entry: ManifestEntry;
  entity: ScanEntity;
  kind: 'ticket' | 'guest_list' | 'table';
  /** Heure limite d'entrée d'un billet « avant HH:MM », ancrée sur la nuit de la soirée. */
  deadlineAt?: Date | null;
}

/** Heure limite d'un billet, même ancrage que la guest list (lendemain si avant le début). */
function ticketDeadlineAt(e: ManifestEntry, eventStartAt: string): Date | null {
  return e.deadline ? computeGuestListDeadline(e.deadline, eventStartAt) : null;
}

function buildIndex(stored: StoredManifest): Map<string, IndexedEntry> {
  const map = new Map<string, IndexedEntry>();
  const { manifest } = stored;
  // Périmètre de la soirée tel que le serveur l'a décrit. Sur une soirée
  // org-led, venue_id est NULL des deux côtés : c'est l'organisateur qui porte
  // le contrôle « bonne porte ». Un manifeste stocké par une version
  // antérieure n'a pas le champ — d'où le `?? null`.
  const venueId = manifest.event.venue_id ?? null;
  const organizerUserId = manifest.event.organizer_user_id ?? null;

  for (const e of manifest.attendees) {
    map.set(e.qr, {
      entry: e,
      kind: 'ticket',
      entity: {
        type: 'ticket_attendee', id: e.id, ticketId: e.ticket_id || e.id,
        name: e.name, status: e.status, scanned: e.scanned, scannedAt: e.scanned_at,
        venueId, organizerUserId,
      },
      deadlineAt: ticketDeadlineAt(e, manifest.event.start_at),
    });
  }
  for (const e of manifest.tickets) {
    if (map.has(e.qr)) continue; // les attendees priment (même ordre qu'online)
    map.set(e.qr, {
      entry: e,
      kind: 'ticket',
      entity: {
        type: 'ticket', id: e.id, ticketId: e.id,
        name: e.name, status: e.status, scanned: e.scanned, scannedAt: e.scanned_at,
        venueId, organizerUserId,
      },
      deadlineAt: ticketDeadlineAt(e, manifest.event.start_at),
    });
  }
  for (const e of manifest.table_guests ?? []) {
    map.set(e.qr, {
      entry: e,
      kind: 'table',
      entity: {
        type: 'table_guest', id: e.id,
        name: e.name, status: e.status, scanned: e.scanned, scannedAt: e.scanned_at,
        venueId, organizerUserId,
      },
    });
  }
  for (const e of manifest.tables) {
    if (map.has(e.qr)) continue; // les tickets d'invités priment (même ordre qu'online)
    map.set(e.qr, {
      entry: e,
      kind: 'table',
      entity: {
        type: 'table_reservation', id: e.id,
        name: e.name, status: e.status, scanned: e.scanned, scannedAt: e.scanned_at,
        venueId, organizerUserId,
      },
    });
  }
  for (const e of manifest.guest_list) {
    map.set(e.qr, {
      entry: e,
      kind: 'guest_list',
      entity: {
        type: 'guest_list_entry', id: e.id,
        name: e.name, status: e.status, scanned: e.scanned, scannedAt: e.scanned_at,
        venueId, organizerUserId,
        entryDeadline: e.entry_deadline || null,
        glDeadline: e.gl_deadline || null,
        freeBeforeTime: e.free_before || null,
        eventStartAt: manifest.event.start_at,
      },
    });
  }
  return map;
}

/**
 * Orchestrateur du scan de porte offline (app Yuno Pro).
 * Manifeste pré-téléchargé (IndexedDB) + validation locale via les MÊMES
 * règles pures que le chemin online (src/lib/scan/rules.ts) + file de rejeu.
 */
export function useOfflineScanning(eventId: string | null, scope: DoorScope) {
  // Déstructuré tout de suite : les effets dépendent de deux chaînes stables,
  // jamais de l'identité de l'objet. Un appelant qui passerait un littéral
  // inline ne ferait pas retomber le cache à chaque rendu.
  const { venueId: scopeVenueId, organizerUserId: scopeOrganizerUserId } = scope;
  // Porte d'UNE soirée : clé stable pour les dépendances (le tableau change d'identité).
  const scopeEventKey = (scope.eventIds ?? []).join(',');
  const online = useNetworkStatus();
  const enabled = isProApp() && !!eventId;

  const [stored, setStored] = useState<StoredManifest | null>(null);
  const [pending, setPending] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSummary, setLastSummary] = useState<ReplaySummary | null>(null);
  const indexRef = useRef<Map<string, IndexedEntry> | null>(null);
  /** Places nominatives par billet : le QR entier et ceux des amis se répondent hors ligne. */
  const placesRef = useRef<Map<string, ManifestEntry[]>>(new Map());
  /** Tickets d'une table par réservation : le QR de la réservation fait entrer une personne par scan. */
  const tableGuestsRef = useRef<Map<string, ManifestEntry[]>>(new Map());

  const index = useMemo(() => {
    if (!stored) return null;
    const map = buildIndex(stored);
    indexRef.current = map;
    const places = new Map<string, ManifestEntry[]>();
    for (const a of stored.manifest.attendees) {
      if (!a.ticket_id) continue;
      places.set(a.ticket_id, [...(places.get(a.ticket_id) ?? []), a]);
    }
    placesRef.current = places;
    const tableGuests = new Map<string, ManifestEntry[]>();
    for (const g of stored.manifest.table_guests ?? []) {
      if (!g.reservation_id) continue;
      tableGuests.set(g.reservation_id, [...(tableGuests.get(g.reservation_id) ?? []), g]);
    }
    tableGuestsRef.current = tableGuests;
    return map;
  }, [stored]);

  /**
   * Places d'un billet encore libres sur CE téléphone : ni entrées au dernier
   * manifeste, ni remboursées, ni scannées ici depuis (avec leur QR, ou par le
   * QR du billet entier). Sans ce calcul, hors ligne, le QR entier refaisait
   * entrer toute la commande après un ami, et l'ami repassait après le QR entier.
   */
  const freePlacesOf = useCallback(async (ticketId: string): Promise<ManifestEntry[] | null> => {
    const places = placesRef.current.get(ticketId);
    if (!places || places.length === 0) return null;
    const db = await getOfflineDb();
    const free: ManifestEntry[] = [];
    for (const p of places) {
      if (p.scanned || p.status !== 'paid') continue;
      if (await db.get('local_scans', p.qr)) continue;
      free.push(p);
    }
    // L'acheteur d'abord (suffixe « -1 »), comme en ligne.
    const rank = (qr: string) => { const m = /-(\d{1,3})$/.exec(qr); return m ? Number(m[1]) : 9999; };
    return free.sort((a, b) => rank(a.qr) - rank(b.qr));
  }, []);

  /**
   * Tickets d'une table encore dehors sur CE téléphone (ni entrés au dernier
   * manifeste, ni scannés ici depuis), titulaire d'abord. Le QR de la réservation
   * en fait entrer UN par scan, comme en ligne (Paul, 16/12).
   */
  const tableGuestsOfOffline = useCallback(async (reservationId: string): Promise<{ free: ManifestEntry[]; total: number } | null> => {
    const guests = tableGuestsRef.current.get(reservationId);
    if (!guests || guests.length === 0) return null;
    const db = await getOfflineDb();
    const free: ManifestEntry[] = [];
    for (const g of guests) {
      if (g.scanned) continue;
      if (await db.get('local_scans', g.qr)) continue;
      free.push(g);
    }
    return { free: free.sort((a, b) => (a.number ?? 0) - (b.number ?? 0)), total: guests.length };
  }, []);

  const refreshPending = useCallback(async () => {
    setPending(await pendingCount(eventId || undefined));
  }, [eventId]);

  const refreshManifest = useCallback(async () => {
    if (!enabled || !eventId) return;
    setRefreshing(true);
    try {
      const fresh = await fetchManifest(eventId);
      setStored(fresh);
    } catch {
      // Offline ou refus : garder le manifeste local existant.
      const local = await getStoredManifest(eventId);
      if (local) setStored(local);
    } finally {
      setRefreshing(false);
    }
  }, [enabled, eventId]);

  const replay = useCallback(async () => {
    const summary = await replayQueue();
    if (summary) {
      setLastSummary(summary);
      await refreshPending();
    }
    return summary;
  }, [refreshPending]);

  // Chargement initial + purge des manifestes expirés.
  useEffect(() => {
    if (!enabled || !eventId) return;
    purgeExpiredManifests();
    getStoredManifest(eventId).then((local) => { if (local) setStored(local); });
    refreshManifest();
    refreshPending();
  }, [enabled, eventId, refreshManifest, refreshPending]);

  // Refresh périodique du manifeste (5 min online) + rejeu de la file.
  useEffect(() => {
    if (!enabled) return;
    const interval = setInterval(() => {
      if (navigator.onLine) {
        refreshManifest();
        replay();
      }
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [enabled, refreshManifest, replay]);

  // Rejeu au retour du réseau + au resume de l'app + toutes les 30 s si file non vide.
  useEffect(() => {
    if (!enabled) return;
    const onOnline = () => replay();
    window.addEventListener('online', onOnline);

    let resumeCleanup: (() => void) | undefined;
    let cancelled = false;
    import('@capacitor/app').then(({ App: CapApp }) => {
      if (cancelled) return; // démonté avant la fin de l'import : pas d'écouteur orphelin
      const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) { replay(); refreshManifest(); }
      });
      resumeCleanup = () => { sub.then((s) => s.remove()); };
    }).catch(() => {});

    const drain = setInterval(async () => {
      if (navigator.onLine && (await pendingCount()) > 0) replay();
    }, 30 * 1000);

    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      resumeCleanup?.();
      clearInterval(drain);
    };
  }, [enabled, replay, refreshManifest]);

  /**
   * Validation locale d'un QR contre le manifeste. Même ordre de règles que
   * le chemin online ; enregistre le scan localement + en file de rejeu.
   */
  const scanOffline = useCallback(async (qr: string): Promise<OfflineScanResult> => {
    const map = indexRef.current;
    const hit = map?.get(qr.trim());
    // Une porte sans périmètre (ni club ni organisateur) ne valide rien.
    const scopeEventIds = scopeEventKey ? scopeEventKey.split(',') : [];
    if (!hit || !eventId || (!scopeVenueId && !scopeOrganizerUserId && scopeEventIds.length === 0)) {
      return { verdict: { status: 'not_found' }, kind: 'not_found', name: null, entry: null, offline: true };
    }

    // Le set local prime sur le manifeste (scans offline précédents non synchronisés).
    const db = await getOfflineDb();
    const local = await db.get('local_scans', qr.trim());
    let entity: ScanEntity = local
      ? ({ ...hit.entity, eventId, scanned: true, scannedAt: local.scannedAt } as ScanEntity)
      : ({ ...hit.entity, eventId } as ScanEntity);
    // QR du billet entier d'un billet à places : il fait entrer UNE personne par
    // scan (la première place libre) ; il n'est « déjà scanné » que quand il n'en
    // reste aucune. Seules les places décident, jamais le billet ni un ancien scan
    // local du QR entier.
    const freePlaces = entity.type === 'ticket' ? await freePlacesOf(entity.id) : null;
    if (freePlaces) {
      entity = freePlaces.length === 0
        ? ({ ...entity, scanned: true, scannedAt: entity.scannedAt ?? null } as ScanEntity)
        : ({ ...entity, scanned: false, scannedAt: null } as ScanEntity);
    }
    const nextPlace = freePlaces && freePlaces.length > 0 ? freePlaces[0] : null;
    // QR de la réservation d'une table à tickets d'invités : même règle, une
    // personne par scan ; « déjà scanné » (table complète) quand tout le monde est entré.
    const tableGuests = entity.type === 'table_reservation' ? await tableGuestsOfOffline(entity.id) : null;
    if (tableGuests) {
      entity = tableGuests.free.length === 0
        ? ({ ...entity, scanned: true, scannedAt: entity.scannedAt ?? null } as ScanEntity)
        : ({ ...entity, scanned: false, scannedAt: null } as ScanEntity);
    }
    const nextGuest = tableGuests && tableGuests.free.length > 0 ? tableGuests.free[0] : null;

    const ctx = {
      scope: { venueId: scopeVenueId, organizerUserId: scopeOrganizerUserId, eventIds: scopeEventIds },
      now: new Date(),
      mode: 'entry' as const,
    };
    const verdictOf = (e: ScanEntity): ScanVerdict => {
      switch (e.type) {
        case 'guest_list_entry': return validateGuestListEntry(e, ctx);
        case 'ticket':
        case 'ticket_attendee': return validateTicketEntry(e, ctx);
        default: return validateTableReservation(e, ctx);
      }
    };
    let verdict = verdictOf(entity);

    // Billet « avant HH:MM » présenté après l'heure : en ligne, le videur tranche
    // (accepter, ou refuser et rembourser). Hors ligne, ni l'un ni l'autre ne
    // peut s'enregistrer : on ne consomme RIEN et on le dit, au lieu d'un vert
    // qui laisserait entrer un tarif d'avant 01:00 à 03:00.
    if (verdict.status === 'success' && hit.kind === 'ticket' && hit.deadlineAt && ctx.now > hit.deadlineAt) {
      verdict = { status: 'deadline_passed', deadlineSource: 'entry' };
    }

    if (verdict.status === 'success') {
      const scannedAt = new Date().toISOString();
      // QR entier : c'est la PLACE qui entre (et se rejoue), pas le billet.
      // QR de la table : c'est la PERSONNE qui entre (et se rejoue), pas la réservation.
      const target = nextPlace
        ? { qr: nextPlace.qr, type: 'ticket_attendee' as const, id: nextPlace.id }
        : nextGuest
          ? { qr: nextGuest.qr, type: 'table_guest' as const, id: nextGuest.id }
          : { qr: qr.trim(), type: entity.type, id: entity.id };
      await db.put('local_scans', {
        qr: target.qr, eventId, entityType: target.type, entityId: target.id, scannedAt, synced: false,
      });
      await enqueueScan({
        client_id: crypto.randomUUID(),
        entity_type: target.type,
        entity_id: target.id,
        qr: target.qr,
        scanned_at: scannedAt,
        device_id: getDeviceId(),
        event_id: eventId,
      });
      await refreshPending();
      // Tentative de rejeu immédiate si le réseau est revenu entre-temps.
      if (navigator.onLine) replay();
    }

    // Ticket d'un invité : où en est l'arrivée de sa table (il peut passer avant le titulaire).
    const ownTable = entity.type === 'table_guest' && hit.entry.reservation_id
      && (verdict.status === 'success' || verdict.status === 'already')
      ? await tableGuestsOfOffline(hit.entry.reservation_id)
      : null;

    return {
      verdict, kind: hit.kind, name: hit.entry.name, entry: hit.entry, offline: true,
      ...(ownTable ? { tableGuestProgress: { left: ownTable.free.length, total: ownTable.total } } : {}),
      ...(nextPlace && verdict.status === 'success'
        ? { headcount: 1, wholePlace: { name: nextPlace.name ?? null, left: (freePlaces?.length ?? 1) - 1 } }
        : {}),
      ...(tableGuests && nextGuest && verdict.status === 'success'
        ? { headcount: 1, wholeTableGuest: { entry: nextGuest, left: tableGuests.free.length - 1, total: tableGuests.total } }
        : {}),
      ...(tableGuests && verdict.status === 'already'
        ? { wholeTableGuest: { entry: hit.entry, left: 0, total: tableGuests.total } }
        : {}),
    };
  }, [eventId, scopeVenueId, scopeOrganizerUserId, scopeEventKey, refreshPending, replay, freePlacesOf, tableGuestsOfOffline]);

  /**
   * Un scan validé EN LIGNE est aussi noté dans le set local : si le réseau
   * tombe juste après, le manifeste (rafraîchi toutes les 5 min) croirait ce
   * QR encore libre et le laisserait repasser sur ce téléphone.
   */
  const markScannedOnline = useCallback(async (qr: string, entityType: ScanEntity['type'], entityId: string) => {
    if (!enabled || !eventId) return;
    try {
      const db = await getOfflineDb();
      const scannedAt = new Date().toISOString();
      await db.put('local_scans', {
        qr: qr.trim(), eventId, entityType, entityId, scannedAt, synced: true,
      });
      // Le QR entier d'un billet à places fait entrer une seule place : l'appelant
      // la note lui-même (type ticket_attendee), jamais toutes les places.
    } catch {
      /* stockage indisponible : le serveur reste la vérité */
    }
  }, [enabled, eventId]);

  const manifestAgeMs = stored ? Date.now() - new Date(stored.fetchedAt).getTime() : null;

  return {
    markScannedOnline,
    manifestEvent: stored?.manifest.event ?? null,
    enabled,
    online,
    manifestReady: !!index,
    manifestAgeMs,
    manifestCount: index?.size ?? 0,
    pending,
    refreshing,
    lastSummary,
    scanOffline,
    refreshManifest,
    replay,
  };
}
