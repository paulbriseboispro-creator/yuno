/**
 * Le cœur de l'app du serveur VIP : la soirée (vip_tonight + gestes en attente appliqués), les aides de lecture
 * (table, catégorie, état, client), les GESTES (une RPC du socle, un identifiant d'envoi, file hors réseau) et la
 * navigation (onglets, feuilles, flux pas à pas, bulles, fenêtre « déjà fait »).
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock3, Info } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { haptics } from '@/lib/haptics';
import { toPlanV2 } from '../lib/plan';
import { newRequestId, VipRpcError } from '../lib/rpc';
import { reservationAtTable, tableState, type TableState } from '../lib/states';
import type { PlanTable, PlanV2, VipActivity, VipOrder, VipRequest, VipReservation, VipTonight } from '../lib/types';
import { applyOptimistic, applyPending } from './overlay';
import { serverTableLabels } from './labels';
import { isColleagueConflict } from './conflict';
import { waitParts } from './wait';
import { GestureRejected, type FlushReport, type Optimistic, type QueueState } from './queue';
import { useOutbox } from './useOutbox';
import { useServerNight, type ServerEvent, type ServerMenuItem } from './useServerNight';
import type { ServerMoment } from './todo';
import type { ToastData } from './ui';
import type { VipConfirmProps } from '../shared/VipConfirm';

export type ConfirmRequest = Omit<VipConfirmProps, 'open' | 'onOpenChange'>;

export type Tab = 'home' | 'salle' | 'orders' | 'tables';

export type SheetState =
  | { kind: 'table'; reservationId?: string; tableId?: string; seg?: 'orders' | 'consos' | 'guests' | 'client' }
  | { kind: 'review'; orderId: string }
  | { kind: 'addition'; reservationId: string }
  | { kind: 'moment'; reservationId: string }
  | { kind: 'plus' }
  | { kind: 'legend' }
  | { kind: 'avatar' }
  | null;

export type FlowState =
  | { kind: 'walkin'; tableId?: string; guests?: number }
  | { kind: 'order'; reservationId?: string }
  | { kind: 'move'; reservationId?: string; toTableId?: string }
  | { kind: 'install'; reservationId: string }
  | { kind: 'cash'; reservationId?: string }
  | null;

export interface CategoryInfo {
  zoneId: string;
  name: string;
  color: string;
  position: number;
  defaultPackId: string | null;
  minimum: number | null;
  capacity: number | null;
}

export interface GestureSpec {
  fn: string;
  args: Record<string, unknown>;
  /** Phrase courte, déjà traduite (« Livrée à la 25 »). */
  label: string;
  optimistic?: Optimistic[];
  /** Identifiant d'envoi tiré à l'ouverture de la confirmation (rejouable). */
  requestId?: string;
}

export type ActResult<T> = { status: 'done'; result: T } | { status: 'queued' } | { status: 'conflict' };


const SOUND_KEY = 'yuno:vip-server:sound';
const VIBRATE_KEY = 'yuno:vip-server:vibrate';

function readPref(key: string): boolean {
  try { return localStorage.getItem(key) !== '0'; } catch { return true; }
}

function useServerState() {
  const { t, language } = useLanguage();
  const qc = useQueryClient();
  const night = useServerNight();
  const userId = night.identity?.userId ?? null;

  const tx = useCallback((key: string, vars: Record<string, string | number | null | undefined> = {}) => {
    let s = t(key);
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v === null || v === undefined ? '' : String(v));
    return s;
  }, [t]);

  // ── Navigation ──
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<SheetState>(null);
  const [flow, setFlow] = useState<FlowState>(null);
  const [overlay, setOverlay] = useState<'search' | 'scan' | null>(null);
  const [toast, setToastState] = useState<ToastData | null>(null);
  const [modal, setModal] = useState<{ title: string; body: string } | null>(null);
  const [netBack, setNetBack] = useState<FlushReport | null>(null);
  /** La double validation ouverte (une à la fois). */
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [sound, setSoundState] = useState(() => readPref(SOUND_KEY));
  const [vibrate, setVibrateState] = useState(() => readPref(VIBRATE_KEY));
  const setSound = (v: boolean) => { setSoundState(v); try { localStorage.setItem(SOUND_KEY, v ? '1' : '0'); } catch { /* */ } };
  const setVibrate = (v: boolean) => { setVibrateState(v); try { localStorage.setItem(VIBRATE_KEY, v ? '1' : '0'); } catch { /* */ } };
  const showToast = useCallback((d: Omit<ToastData, 'id'>) => setToastState({ ...d, id: Date.now() }), []);
  const buzz = useCallback((kind: 'success' | 'light' | 'error' = 'success') => { if (vibrate) haptics[kind](); }, [vibrate]);

  // ── File hors réseau ──
  const tonightKey = useMemo(() => ['vip', 'server', 'tonight', night.eventId] as const, [night.eventId]);
  const onFlushed = useCallback((r: FlushReport) => {
    setNetBack(r);
    void night.refresh();
    setTimeout(() => setNetBack(null), 8000);
  }, [night]);
  const { box, state: queue, online } = useOutbox(userId, onFlushed);

  // ── La soirée, avec les gestes en attente déjà appliqués ──
  const tonight = useMemo<VipTonight | null>(() => applyPending(night.tonight, queue.pending), [night.tonight, queue.pending]);

  const plan = useMemo<PlanV2>(() => toPlanV2(tonight?.plan?.layout ?? null), [tonight?.plan?.layout]);
  const tableById = useMemo(() => new Map(plan.tables.map((tb) => [tb.id, tb])), [plan]);
  const blockedIds = useMemo(() => new Set((tonight?.blocks ?? []).map((b) => b.table_id)), [tonight?.blocks]);

  // Prix de la catégorie (minimum) : la formule par défaut de chaque zone, lue en public (comme la page de réservation).
  const packIds = useMemo(() => (tonight?.categories ?? []).map((c) => c.default_pack_id).filter((x): x is string => !!x), [tonight?.categories]);
  const packsQ = useQuery({
    queryKey: ['vip', 'server', 'packs', packIds.join(',')],
    enabled: packIds.length > 0,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('table_packs').select('id, base_price, minimum_spend, base_capacity').in('id', packIds);
      if (error) throw error;
      return data ?? [];
    },
  });
  const categories = useMemo<CategoryInfo[]>(() => {
    const packs = new Map((packsQ.data ?? []).map((p) => [p.id, p]));
    return [...(tonight?.categories ?? [])].sort((a, b) => a.position - b.position).map((c) => {
      const p = c.default_pack_id ? packs.get(c.default_pack_id) : undefined;
      const min = p ? (Number(p.minimum_spend) || Number(p.base_price) || 0) : null;
      return { zoneId: c.zone_id, name: c.name, color: c.color, position: c.position, defaultPackId: c.default_pack_id, minimum: min, capacity: p?.base_capacity ?? null };
    });
  }, [tonight?.categories, packsQ.data]);
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.zoneId, c])), [categories]);

  const ctx = useMemo(() => ({ reservations: tonight?.reservations ?? [], blockedIds }), [tonight?.reservations, blockedIds]);
  const labels = useMemo(() => serverTableLabels(plan.tables, (z) => (z ? categoryById.get(z)?.name : null)), [plan.tables, categoryById]);
  const tableLabel = useCallback((tableId: string | null | undefined) => {
    if (!tableId) return '—';
    return labels.get(tableId) ?? '—';
  }, [labels]);
  const tableStateOf = useCallback((tb: PlanTable): TableState => tableState(tb, ctx), [ctx]);
  const reservationAt = useCallback((tableId: string) => reservationAtTable(tableId, ctx.reservations), [ctx.reservations]);
  const resById = useMemo(() => new Map((tonight?.reservations ?? []).map((r) => [r.id, r])), [tonight?.reservations]);
  const ordersOf = useCallback((resId: string): VipOrder[] => (tonight?.orders ?? []).filter((o) => o.reservation_id === resId), [tonight?.orders]);
  const requestsOf = useCallback((resId: string): VipRequest[] => (tonight?.requests ?? []).filter((q) => q.reservation_id === resId), [tonight?.requests]);
  const codeOf = useCallback((resId: string) => (tonight?.sessions ?? []).find((s) => s.reservation_id === resId) ?? null, [tonight?.sessions]);
  const momentsOf = useCallback((resId: string): ServerMoment[] => night.moments.filter((m) => m.reservationId === resId && m.status === 'scheduled'), [night.moments]);
  const catOfRes = useCallback((r: Pick<VipReservation, 'zone_id' | 'assigned_table_id'>) => {
    const tb = r.assigned_table_id ? tableById.get(r.assigned_table_id) : undefined;
    return categoryById.get(tb?.zoneId ?? r.zone_id ?? '') ?? null;
  }, [tableById, categoryById]);
  const name = useCallback((r: Pick<VipReservation, 'short_name' | 'full_name'> | null | undefined) => r?.short_name || r?.full_name || t('vip.server.guest'), [t]);
  /** « 5/8 entrés » quand la réservation a un billet par personne ; sinon le nombre de personnes (un sans-réservation n'a
   * pas de billets : « 0/4 entrés » serait faux). */
  const entered = useCallback((r: Pick<VipReservation, 'guests_in' | 'guests_total' | 'guest_count'>, short = false) => (r.guests_total > 0
    ? tx(short ? 'vip.server.guestsInShort' : 'vip.server.guestsIn', { in: r.guests_in, total: r.guests_total, n: `${r.guests_in}/${r.guests_total}` })
    : tx('vip.server.pers', { n: r.guest_count ?? 1 })), [tx]);
  /** « il y a 3 min », « à l'instant » sous une minute. */
  /** Une durée lisible : « 7 min », « 2 h 10 », « plus de 12 h » (règle `wait.ts`). */
  const dur = useCallback((mins: number) => {
    const w = waitParts(mins);
    if (w.kind === 'long') return t('vip.server.dur.long');
    if (w.kind === 'h') return w.m ? tx('vip.server.dur.hm', { h: w.h, m: String(w.m).padStart(2, '0') }) : tx('vip.server.dur.h', { h: w.h });
    return tx('vip.server.dur.min', { n: w.n });
  }, [t, tx]);
  const ago = useCallback((mins: number) => (mins < 1 ? t('vip.server.justNow') : tx('vip.server.minAgo', { d: dur(mins) })), [t, tx, dur]);
  /** « Mes tables » : catégories réglées pour ce serveur ce soir (null = toute la salle). */
  const mySections = useMemo(() => (tonight?.my_sections && tonight.my_sections.length ? new Set(tonight.my_sections) : null), [tonight?.my_sections]);

  // ── Gestes ──
  const explainConflict = useCallback(async (spec: GestureSpec) => {
    await night.refresh();
    const fresh = qc.getQueryData<VipTonight>(tonightKey);
    const orderId = (spec.args.p_order_id as string | undefined) ?? null;
    const resId = (spec.args.p_reservation_id as string | undefined) ?? null;
    const recent: VipActivity | undefined = (fresh?.activity ?? []).find((a) => (orderId && a.order_id === orderId) || (resId && a.reservation_id === resId));
    const who = recent?.actor_name;
    const ago = recent ? Math.max(1, Math.round((Date.now() - new Date(recent.created_at).getTime()) / 1000)) : null;
    setModal({
      title: t('vip.server.conflict.title'),
      body: who && ago !== null && ago < 3600
        ? tx('vip.server.conflict.bodyWho', { who, what: t(`vip.server.activity.${recent!.kind}`) === `vip.server.activity.${recent!.kind}` ? t('vip.server.activity.generic') : t(`vip.server.activity.${recent!.kind}`), ago: ago < 60 ? tx('vip.server.ago.s', { n: ago }) : tx('vip.server.ago.min', { n: Math.round(ago / 60) }) })
        : t('vip.server.conflict.body'),
    });
  }, [night, qc, tonightKey, t, tx]);

  /**
   * Un geste : il part (ou est gardé hors réseau). La confirmation (VipConfirm) appelle `act` ; un refus métier y
   * remonte en VipRpcError (message traduit dans la feuille), un collègue passé avant ferme la feuille et l'explique.
   */
  const act = useCallback(async <T = Record<string, unknown>,>(spec: GestureSpec): Promise<ActResult<T>> => {
    if (!box || !night.eventId) throw new VipRpcError('not_allowed', null);
    try {
      const r = await box.run<T>({ requestId: spec.requestId ?? newRequestId(), fn: spec.fn, args: spec.args, eventId: night.eventId, label: spec.label, optimistic: spec.optimistic });
      if (r.status === 'queued') {
        buzz('light');
        showToast({ title: spec.label, sub: t('vip.server.net.queuedSub'), tone: 'wait', icon: <Clock3 className="h-4 w-4" /> });
        return r;
      }
      if (spec.optimistic?.length) {
        const cur = qc.getQueryData<VipTonight>(tonightKey);
        if (cur) qc.setQueryData(tonightKey, applyOptimistic(cur, spec.optimistic));
      }
      setTimeout(() => { void night.refresh(); }, 500);
      buzz('success');
      return r;
    } catch (e) {
      if (e instanceof GestureRejected) {
        if (isColleagueConflict(e.code)) {
          buzz('error');
          await explainConflict(spec);
          return { status: 'conflict' };
        }
        throw new VipRpcError(e.code, null);
      }
      throw e;
    }
  }, [box, night, buzz, showToast, t, qc, tonightKey, explainConflict]);

  /** Bulle de confirmation d'un geste réussi. */
  const done = useCallback((title: string, sub?: string) => showToast({ title, sub, tone: 'ok', icon: <CheckCircle2 className="h-4 w-4" /> }), [showToast]);
  const info = useCallback((title: string, sub?: string, action?: ToastData['action']) => showToast({ title, sub, tone: 'info', icon: <Info className="h-4 w-4" />, action, ttl: action ? 8000 : undefined }), [showToast]);

  const openTable = useCallback((target: { reservationId?: string; tableId?: string; seg?: 'orders' | 'consos' | 'guests' | 'client' }) => {
    setOverlay(null);
    setSheet({ kind: 'table', ...target });
  }, []);

  return {
    t, tx, language, night, tonight, events: night.events as ServerEvent[], event: night.event, menu: night.menu as ServerMenuItem[], moments: night.moments,
    online, queue: queue as QueueState, box, netBack, dismissRejected: (id: string) => box?.dismiss(id),
    plan, tableById, blockedIds, categories, categoryById, tableLabel, tableStateOf, reservationAt, resById, ordersOf, requestsOf,
    codeOf, momentsOf, catOfRes, name, mySections, entered, ago, dur,
    tab, setTab, sheet, setSheet, flow, setFlow, overlay, setOverlay, toast, setToast: setToastState, showToast, done, info, modal, setModal,
    act, openTable, buzz, confirm, ask: setConfirm, sound, setSound, vibrate, setVibrate,
  };
}

export type ServerState = ReturnType<typeof useServerState>;

const Ctx = createContext<ServerState | null>(null);

export function ServerProvider({ children }: { children: ReactNode }) {
  const value = useServerState();
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useServer(): ServerState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useServer hors de ServerProvider');
  return v;
}
