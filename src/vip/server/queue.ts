/**
 * File HORS RÉSEAU des gestes du serveur VIP (constat C4). Un geste = une RPC du socle avec son identifiant d'envoi,
 * tiré UNE fois : renvoyé dix fois, il n'est fait qu'une (journal `vip_gestures`, même id = même réponse).
 *
 *   - Réseau là : le geste part tout de suite. Réponse perdue ou réseau coupé : il est GARDÉ sur le téléphone
 *     (localStorage), l'écran le dit (« part au retour du réseau ») et l'applique déjà (surcouche `optimistic`).
 *   - Réseau revenu : la file part DANS L'ORDRE, un geste à la fois. Un refus définitif (un collègue est passé avant,
 *     la table a été prise…) est retiré de la file et montré ; il n'est jamais renvoyé.
 *   - Tant qu'un geste attend, les suivants passent DERRIÈRE lui (jamais une commande livrée avant d'être acceptée).
 *
 * Ce fichier est pur (aucun React, aucun réseau) : la logique est testée avec un faux envoi et un faux stockage.
 */
import { parseVipError } from '../lib/rpc';
import type { VipOrderStatus, VipReservation } from '../lib/types';

/** Ce que l'écran applique tout de suite, avant que la base ait répondu. */
export type Optimistic =
  | { kind: 'order'; orderId: string; status: VipOrderStatus }
  | { kind: 'reservation'; reservationId: string; patch: Partial<Pick<VipReservation, 'vip_status' | 'assigned_table_id' | 'checked_in_at'>> }
  | { kind: 'request'; requestRowId: string; status: 'ack' | 'done' | 'cancelled' };

export interface PendingGesture {
  /** Identifiant d'envoi (`p_request_id`), tiré une fois. */
  requestId: string;
  /** RPC appelée (une RPC du socle, ou `vip_serve_items`). */
  fn: string;
  /** Arguments SANS `p_request_id` (ajouté à l'envoi). */
  args: Record<string, unknown>;
  eventId: string;
  /** Phrase déjà traduite, montrée dans la file (« 1 Belvedere livré à la 25 »). */
  label: string;
  createdAt: number;
  attempts: number;
  optimistic?: Optimistic[];
}

export interface RejectedGesture {
  requestId: string;
  label: string;
  /** Code stable (`vip.err.<code>`). */
  code: string;
  at: number;
}

export interface QueueState {
  pending: PendingGesture[];
  rejected: RejectedGesture[];
}

export const EMPTY_QUEUE: QueueState = { pending: [], rejected: [] };

/** Au-delà, un geste resté sur un téléphone éteint toute la nuit n'a plus de sens (le journal serveur garde 7 jours). */
export const QUEUE_MAX_AGE_MS = 18 * 3600_000;
/** Une erreur inconnue est retentée ; au bout de tant d'essais, elle devient un refus (jamais une boucle infinie). */
export const GENERIC_MAX_ATTEMPTS = 5;

export type FailureKind = 'retry' | 'definitive';

/**
 * Réseau coupé ou réponse perdue = on garde et on réessaie. Une règle métier (déjà fait, table prise, pas les
 * droits…) = refus définitif : le renvoyer ne changerait rien. Une erreur inconnue est retentée quelques fois.
 */
export function classifyFailure(message: string | null | undefined, attempts: number): { kind: FailureKind; code: string } {
  const { code } = parseVipError(message);
  if (code === 'network') return { kind: 'retry', code };
  if (code === 'generic') {
    // Erreurs de passerelle / délai dépassé : passagères.
    if (/timeout|timed out|504|503|502|fetch|aborted|abort/i.test(message ?? '')) return { kind: 'retry', code: 'network' };
    return attempts + 1 >= GENERIC_MAX_ATTEMPTS ? { kind: 'definitive', code } : { kind: 'retry', code };
  }
  return { kind: 'definitive', code };
}

export function enqueue(state: QueueState, g: PendingGesture): QueueState {
  if (state.pending.some((p) => p.requestId === g.requestId)) return state;
  return { ...state, pending: [...state.pending, g] };
}

export function removePending(state: QueueState, requestId: string): QueueState {
  return { ...state, pending: state.pending.filter((p) => p.requestId !== requestId) };
}

export function reject(state: QueueState, g: PendingGesture, code: string, at: number): QueueState {
  return {
    pending: state.pending.filter((p) => p.requestId !== g.requestId),
    rejected: [...state.rejected.filter((r) => r.requestId !== g.requestId), { requestId: g.requestId, label: g.label, code, at }],
  };
}

export function bumpAttempt(state: QueueState, requestId: string): QueueState {
  return { ...state, pending: state.pending.map((p) => (p.requestId === requestId ? { ...p, attempts: p.attempts + 1 } : p)) };
}

export function dismissRejected(state: QueueState, requestId: string): QueueState {
  return { ...state, rejected: state.rejected.filter((r) => r.requestId !== requestId) };
}

/** Le plus ancien d'abord : l'ordre des gestes est celui où ils ont été faits. */
export function nextToSend(state: QueueState): PendingGesture | null {
  return state.pending[0] ?? null;
}

/** Lecture tolérante du stockage : un contenu abîmé ou périmé ne bloque jamais l'app. */
export function deserializeQueue(raw: string | null, now: number): QueueState {
  if (!raw) return EMPTY_QUEUE;
  try {
    const v = JSON.parse(raw) as { v?: number; pending?: unknown; rejected?: unknown };
    if (v?.v !== 1 || !Array.isArray(v.pending)) return EMPTY_QUEUE;
    const pending = (v.pending as PendingGesture[]).filter((p) =>
      p && typeof p.requestId === 'string' && typeof p.fn === 'string' && p.args && typeof p.args === 'object'
      && typeof p.createdAt === 'number' && now - p.createdAt < QUEUE_MAX_AGE_MS);
    const rejected = Array.isArray(v.rejected)
      ? (v.rejected as RejectedGesture[]).filter((r) => r && typeof r.requestId === 'string' && now - r.at < QUEUE_MAX_AGE_MS)
      : [];
    return { pending: pending.map((p) => ({ ...p, attempts: Number(p.attempts) || 0 })), rejected };
  } catch {
    return EMPTY_QUEUE;
  }
}

export function serializeQueue(state: QueueState): string {
  return JSON.stringify({ v: 1, pending: state.pending, rejected: state.rejected });
}

// ── Le moteur (sans React) ──────────────────────────────────────────────────────────────────────────

export interface QueueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type SendFn = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export interface OutboxOptions {
  storage: QueueStorage;
  key: string;
  send: SendFn;
  isOnline: () => boolean;
  now?: () => number;
}

export type RunResult<T> = { status: 'done'; result: T } | { status: 'queued' };

/** Erreur d'envoi rendue à l'écran (code stable `vip.err.<code>`). */
export class GestureRejected extends Error {
  readonly code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

export interface FlushReport {
  sent: number;
  rejected: number;
  stillPending: number;
}

/**
 * La file elle-même. `run` envoie (ou garde) un geste, `flush` vide la file dans l'ordre. Un seul flush à la fois.
 */
export class GestureOutbox {
  private state: QueueState;
  private listeners = new Set<(s: QueueState) => void>();
  private flushing: Promise<FlushReport> | null = null;
  private readonly opts: Required<OutboxOptions>;

  constructor(opts: OutboxOptions) {
    this.opts = { now: () => Date.now(), ...opts };
    this.state = deserializeQueue(this.opts.storage.getItem(this.opts.key), this.opts.now());
  }

  get snapshot(): QueueState {
    return this.state;
  }

  subscribe(fn: (s: QueueState) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private set(next: QueueState) {
    this.state = next;
    try { this.opts.storage.setItem(this.opts.key, serializeQueue(next)); } catch { /* stockage plein : la file reste en mémoire */ }
    for (const l of this.listeners) l(next);
  }

  /**
   * Envoie un geste. Rend `done` (la base a répondu), `queued` (gardé, part au retour du réseau) ou lève
   * `GestureRejected` (refus définitif, rien n'est gardé).
   */
  async run<T = unknown>(g: Omit<PendingGesture, 'attempts' | 'createdAt'> & { createdAt?: number }): Promise<RunResult<T>> {
    const gesture: PendingGesture = { ...g, attempts: 0, createdAt: g.createdAt ?? this.opts.now() };
    // Des gestes attendent déjà : celui-ci passe derrière eux, dans l'ordre.
    if (this.state.pending.length > 0 || !this.opts.isOnline()) {
      this.set(enqueue(this.state, gesture));
      if (this.opts.isOnline()) void this.flush();
      return { status: 'queued' };
    }
    try {
      const result = await this.opts.send(gesture.fn, { ...gesture.args, p_request_id: gesture.requestId });
      return { status: 'done', result: result as T };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const code = (e as { code?: string })?.code;
      const f = classifyFailure(code && code !== 'generic' ? code : message, 0);
      if (f.kind === 'retry') {
        this.set(enqueue(this.state, gesture));
        return { status: 'queued' };
      }
      throw new GestureRejected(f.code, message);
    }
  }

  /** Vide la file dans l'ordre. S'arrête au premier envoi qui ne passe pas (réseau) ; un refus est retiré. */
  flush(): Promise<FlushReport> {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      let sent = 0;
      let rejected = 0;
      while (this.opts.isOnline()) {
        const g = nextToSend(this.state);
        if (!g) break;
        try {
          await this.opts.send(g.fn, { ...g.args, p_request_id: g.requestId });
          this.set(removePending(this.state, g.requestId));
          sent++;
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          const code = (e as { code?: string })?.code;
          const f = classifyFailure(code && code !== 'generic' ? code : message, g.attempts);
          if (f.kind === 'retry') {
            this.set(bumpAttempt(this.state, g.requestId));
            break;
          }
          this.set(reject(this.state, g, f.code, this.opts.now()));
          rejected++;
        }
      }
      return { sent, rejected, stillPending: this.state.pending.length };
    })().finally(() => { this.flushing = null; });
    return this.flushing;
  }

  dismiss(requestId: string) {
    this.set(dismissRejected(this.state, requestId));
  }
}
