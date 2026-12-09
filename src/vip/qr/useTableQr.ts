/**
 * Le parcours du client sur la page du QR de table : arrivée, code, carte, commande, appel / addition, suivi.
 *
 * Garanties (testées à la main sur la démo, règles pures testées dans `__tests__/rules.test.ts`) :
 *  - rien n'est envoyé deux fois : une commande dont la réponse s'est perdue est RECONNUE (relecture du statut) avant tout
 *    renvoi ; un seul envoi à la fois ;
 *  - la table libérée ou le code renouvelé en cours de route sont dits proprement, le jeton est oublié ;
 *  - la relecture du statut est lente (15 s), s'arrête quand l'onglet est caché et recule après une erreur ;
 *  - seul le strict nécessaire est gardé sur l'appareil : une clé d'appareil (l'anti-abus du serveur compte les essais
 *    par appareil) et le jeton de la session de table, 24 h au plus.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isNetworkError, qrOpen, qrOrder, qrRequest, qrStatus, qrVerify, type QrOpen } from './api';
import {
  OPEN_POLL_MS, STATUS_POLL_MS, STORAGE_PREFIX, cartCount, endsSession, findSentOrder, isDeviceKey, isQrToken,
  newDeviceKey, pollDelay, pruneCart, readStoredSession, reasonKey, sanitizeFirstName, sanitizeNote,
  type Cart, type QrStatus,
} from './rules';

export type QrPhase = 'loading' | 'unknown' | 'error' | 'ready';
export type QrNotice = 'released' | 'code_changed' | null;

export interface CodeState {
  checking: boolean;
  attemptsLeft: number | null;
  blocked: boolean;
  locked: boolean;
  noSession: boolean;
  error: boolean;
}
const CODE_IDLE: CodeState = { checking: false, attemptsLeft: null, blocked: false, locked: false, noSession: false, error: false };

export interface OrderState {
  sending: boolean;
  /** Clé de traduction (sans `vip.qr.`) de la phrase d'erreur, ou null. */
  error: string | null;
  /** Une réponse s'est perdue : le panier est gardé, le renvoi relit d'abord le statut. */
  pending: boolean;
  lastSentAt: number | null;
  justSent: boolean;
}

export interface RequestFlash { kind: 'call' | 'bill'; key: string }

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

let memoryDevice: string | null = null;
function deviceKey(): string {
  const s = storage();
  try {
    const k = s?.getItem(`${STORAGE_PREFIX}device`);
    if (isDeviceKey(k)) return k;
    const fresh = newDeviceKey();
    s?.setItem(`${STORAGE_PREFIX}device`, fresh);
    return fresh;
  } catch {
    memoryDevice = memoryDevice ?? newDeviceKey();
    return memoryDevice;
  }
}

const sessionKey = (token: string) => `${STORAGE_PREFIX}s:${token}`;

export function useTableQr(token: string | undefined) {
  const [phase, setPhase] = useState<QrPhase>('loading');
  const [open, setOpen] = useState<QrOpen | null>(null);
  const [status, setStatus] = useState<QrStatus | null>(null);
  const [client, setClient] = useState<string | null>(null);
  const [firstName, setFirstName] = useState<string | null>(null);
  const [notice, setNotice] = useState<QrNotice>(null);
  const [codeState, setCodeState] = useState<CodeState>(CODE_IDLE);
  const [order, setOrder] = useState<OrderState>({ sending: false, error: null, pending: false, lastSentAt: null, justSent: false });
  const [requestBusy, setRequestBusy] = useState<'call' | 'bill' | null>(null);
  const [requestFlash, setRequestFlash] = useState<RequestFlash | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pruned, setPruned] = useState(false);

  const clientRef = useRef<string | null>(null);
  const openRef = useRef<QrOpen | null>(null);
  const statusRef = useRef<QrStatus | null>(null);
  const nameRef = useRef<string | null>(null);
  const failures = useRef(0);
  const sending = useRef(false);
  const pendingOrder = useRef<{ cart: Cart; note: string; known: Set<string> } | null>(null);
  clientRef.current = client;
  openRef.current = open;
  statusRef.current = status;
  nameRef.current = firstName;

  const validToken = isQrToken(token) ? token : null;

  const forget = useCallback(() => {
    if (validToken) { try { storage()?.removeItem(sessionKey(validToken)); } catch { /* stockage fermé : rien à oublier */ } }
    clientRef.current = null;
    setClient(null);
    setStatus(null);
    statusRef.current = null;
    pendingOrder.current = null;
    setOrder((o) => ({ ...o, pending: false, error: null, sending: false, justSent: false }));
  }, [validToken]);

  const loadOpen = useCallback(async (): Promise<QrOpen | null> => {
    if (!validToken) return null;
    try {
      const o = await qrOpen(validToken);
      failures.current = 0;
      setOpen(o);
      openRef.current = o;
      setPhase(o.ok ? 'ready' : 'unknown');
      return o;
    } catch {
      failures.current += 1;
      if (!openRef.current) setPhase('error');
      return null;
    }
  }, [validToken]);

  /** La session n'existe plus côté serveur : on oublie le jeton, on relit la table et on dit pourquoi. */
  const sessionEnded = useCallback(async () => {
    forget();
    setCodeState(CODE_IDLE);
    const o = await loadOpen();
    setNotice(o?.tableOpen ? 'code_changed' : 'released');
  }, [forget, loadOpen]);

  const refreshStatus = useCallback(async (): Promise<boolean> => {
    const c = clientRef.current;
    if (!c) return false;
    try {
      const r = await qrStatus(c);
      failures.current = 0;
      if (r.ok === false) {
        if (r.reason === 'session_closed') await sessionEnded();
        return false;
      }
      setStatus(r.status);
      statusRef.current = r.status;
      if (!nameRef.current && r.status.firstName) setFirstName(r.status.firstName);
      return true;
    } catch {
      failures.current += 1;
      return false;
    }
  }, [sessionEnded]);

  // ── Arrivée ──────────────────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setOpen(null); setStatus(null); setClient(null); setNotice(null); setCodeState(CODE_IDLE); setPruned(false);
    pendingOrder.current = null;
    clientRef.current = null;
    if (!validToken) { setPhase('unknown'); return; }
    setPhase('loading');
    (async () => {
      const stored = readStoredSession((() => { try { return storage()?.getItem(sessionKey(validToken)) ?? null; } catch { return null; } })(), Date.now());
      const o = await loadOpen();
      if (cancelled || !o) return;
      if (stored) {
        clientRef.current = stored.client;
        setClient(stored.client);
        if (stored.name) { setFirstName(stored.name); nameRef.current = stored.name; }
        await refreshStatus();
      } else {
        try { storage()?.removeItem(sessionKey(validToken)); } catch { /* sans stockage */ }
      }
    })();
    return () => { cancelled = true; };
  }, [validToken, loadOpen, refreshStatus]);

  // ── Relecture : lente, arrêtée onglet caché, recul après erreur ──────────────────────────────────────────────
  const hasEvent = !!open?.event;
  useEffect(() => {
    if (phase !== 'ready' || !hasEvent) return;
    let timer: number | undefined;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (clientRef.current) await refreshStatus();
      else if (!openRef.current?.canOrder || !openRef.current?.tableOpen) await loadOpen();
      schedule();
    };
    const schedule = () => {
      window.clearTimeout(timer);
      const base = clientRef.current ? STATUS_POLL_MS : OPEN_POLL_MS;
      const d = pollDelay(base, failures.current, document.hidden);
      if (d !== null && !stopped) timer = window.setTimeout(tick, d);
    };
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    schedule();
    return () => { stopped = true; window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, [phase, hasEvent, client, refreshStatus, loadOpen]);

  useEffect(() => {
    const on = () => { setOnline(true); void (clientRef.current ? refreshStatus() : loadOpen()); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [refreshStatus, loadOpen]);

  // ── Code ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const verify = useCallback(async (code: string, rawName: string) => {
    if (!validToken) return;
    const name = sanitizeFirstName(rawName);
    setCodeState({ ...CODE_IDLE, checking: true });
    setNotice(null);
    try {
      const r = await qrVerify(validToken, code, deviceKey(), name || null);
      switch (r.kind) {
        case 'ok': {
          clientRef.current = r.token;
          setClient(r.token);
          setFirstName(name || null);
          nameRef.current = name || null;
          try { storage()?.setItem(sessionKey(validToken), JSON.stringify({ client: r.token, name: name || null, at: Date.now() })); } catch { /* sans stockage : la session vit tant que la page */ }
          setCodeState(CODE_IDLE);
          await refreshStatus();
          return;
        }
        case 'wrong': setCodeState({ ...CODE_IDLE, attemptsLeft: r.attemptsLeft, blocked: r.attemptsLeft === 0 }); return;
        case 'device_blocked': setCodeState({ ...CODE_IDLE, blocked: true }); return;
        case 'code_locked': setCodeState({ ...CODE_IDLE, locked: true }); return;
        case 'no_session': setCodeState({ ...CODE_IDLE, noSession: true }); void loadOpen(); return;
        case 'ordering_closed': setCodeState(CODE_IDLE); void loadOpen(); return;
        default: setCodeState({ ...CODE_IDLE, error: true });
      }
    } catch {
      setCodeState({ ...CODE_IDLE, error: true });
    }
  }, [validToken, refreshStatus, loadOpen]);

  // ── Commande ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** Rend true quand la commande est partie (ou reconnue comme partie) : la page vide alors son panier. */
  const sendOrder = useCallback(async (cartIn: Cart, noteIn: string): Promise<boolean> => {
    const c = clientRef.current;
    const o = openRef.current;
    if (!c || !o || sending.current) return false;
    sending.current = true;
    setOrder((s) => ({ ...s, sending: true, error: null, justSent: false }));
    const menu = o.menu.items;
    const pending = pendingOrder.current ?? { cart: pruneCart(cartIn, menu), note: sanitizeNote(noteIn), known: new Set((statusRef.current?.orders ?? []).map((x) => x.id)) };
    const ambiguous = pendingOrder.current !== null;
    pendingOrder.current = pending;
    const done = async () => {
      pendingOrder.current = null;
      setOrder((s) => ({ ...s, sending: false, pending: false, error: null, lastSentAt: Date.now(), justSent: true }));
      await refreshStatus();
      return true;
    };
    try {
      if (cartCount(pending.cart) === 0) { pendingOrder.current = null; setOrder((s) => ({ ...s, sending: false, pending: false })); return false; }
      if (ambiguous) {
        // Une réponse s'est perdue : la commande est peut-être arrivée. On la reconnaît avant de renvoyer.
        const st = await qrStatus(c);
        if (st.ok === false) { if (st.reason === 'session_closed') { await sessionEnded(); return false; } }
        else if (findSentOrder(st.status.orders, pending.known, pending.cart, menu)) return await done();
      }
      const res = await qrOrder(c, pending.cart, menu, nameRef.current, pending.note);
      if (res.ok === true) return await done();
      pendingOrder.current = null;
      if (endsSession(res.reason)) { await sessionEnded(); return false; }
      if (res.reason === 'item_unavailable') void loadOpen();
      setOrder((s) => ({ ...s, sending: false, pending: false, error: reasonKey(res.reason) }));
      return false;
    } catch (e) {
      // Réseau : on ne sait pas si la commande est partie. Le panier est gardé, le renvoi relit d'abord le statut.
      if (isNetworkError(e)) {
        setOrder((s) => ({ ...s, sending: false, pending: true, error: 'cart.network' }));
      } else {
        pendingOrder.current = null;
        setOrder((s) => ({ ...s, sending: false, pending: false, error: 'err.generic' }));
      }
      return false;
    } finally {
      sending.current = false;
    }
  }, [refreshStatus, sessionEnded, loadOpen]);

  /** « Modifier ma commande » après une coupure : on vérifie d'abord qu'elle n'est pas déjà partie. */
  const releasePending = useCallback(async (): Promise<'sent' | 'released' | 'offline'> => {
    const c = clientRef.current;
    const p = pendingOrder.current;
    if (!c || !p) return 'released';
    try {
      const st = await qrStatus(c);
      if (st.ok && findSentOrder(st.status.orders, p.known, p.cart, openRef.current?.menu.items ?? [])) {
        pendingOrder.current = null;
        setOrder((s) => ({ ...s, pending: false, error: null, lastSentAt: Date.now(), justSent: true }));
        await refreshStatus();
        return 'sent';
      }
      if (st.ok === false && st.reason === 'session_closed') { await sessionEnded(); return 'released'; }
      pendingOrder.current = null;
      setOrder((s) => ({ ...s, pending: false, error: null }));
      return 'released';
    } catch {
      return 'offline';
    }
  }, [refreshStatus, sessionEnded]);

  const dismissOrderNotice = useCallback(() => setOrder((s) => ({ ...s, error: s.pending ? s.error : null, justSent: false })), []);

  // « Commande envoyée » est un accusé, pas un état : il s'efface seul (le suivi vit dans « Déjà commandé »).
  useEffect(() => {
    if (!order.justSent) return;
    const id = window.setTimeout(() => setOrder((o) => ({ ...o, justSent: false })), 20_000);
    return () => window.clearTimeout(id);
  }, [order.justSent]);

  // ── Appeler / addition ───────────────────────────────────────────────────────────────────────────────────────
  const request = useCallback(async (kind: 'call' | 'bill') => {
    const c = clientRef.current;
    if (!c || requestBusy) return;
    setRequestBusy(kind);
    setRequestFlash(null);
    try {
      const r = await qrRequest(c, kind);
      if (r.ok === true) {
        setRequestFlash({ kind, key: r.already ? 'req.again' : `req.sent.${kind}` });
        await refreshStatus();
      } else if (endsSession(r.reason)) {
        await sessionEnded();
      } else {
        setRequestFlash({ kind, key: reasonKey(r.reason) });
      }
    } catch {
      setRequestFlash({ kind, key: 'cart.network' });
    } finally {
      setRequestBusy(null);
    }
  }, [requestBusy, refreshStatus, sessionEnded]);

  // Une bouteille retirée de la carte entre deux lectures sort du panier de la page (signalé une fois).
  const prunedOnce = useCallback(() => setPruned(true), []);
  const clearPruned = useCallback(() => setPruned(false), []);

  return {
    phase, open, status, client, firstName, notice, codeState, order, requestBusy, requestFlash, online, pruned,
    reload: loadOpen, verify, sendOrder, releasePending, dismissOrderNotice, request, markPruned: prunedOnce, clearPruned,
    dismissNotice: () => setNotice(null),
  };
}
