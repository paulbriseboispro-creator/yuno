/**
 * Lectures et écritures de la page Plan de salle : le plan EXACT de la cible (club ou soirée), les réservations qui
 * tiennent des tables, les plans enregistrés, la photo du plan. Les écritures passent par les RPC du socle
 * (vip_save_floor_plan, vip_save_saved_plan, vip_apply_saved_plan, vip_delete_saved_plan, vip_set_table_block).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { venueEventsOr } from '@/lib/coorg';
import { compressImage } from '@/lib/compressImage';
import { vipRpc, VipRpcError } from '../lib/rpc';
import type { VipScope } from '../lib/types';
import { heldTableFromError, planInvalidReason, type HeldReservation } from './checks';

/** Ce que l'éditeur modifie : le plan du club, ou le plan propre d'une soirée. */
export type PlanTarget = { kind: 'venue'; venueId: string } | { kind: 'event'; eventId: string };

export function targetKey(t: PlanTarget | null): string {
  if (!t) return 'none';
  return t.kind === 'venue' ? `venue:${t.venueId}` : `event:${t.eventId}`;
}

export interface PlanRow {
  id: string;
  layout: unknown;
  background_image_url: string | null;
  updated_at: string;
  event_id: string | null;
}

export interface TargetPlan {
  /** La ligne de la cible elle-même (null = pas encore de plan). */
  row: PlanRow | null;
  /** Soirée sans plan propre : le plan de départ est celui de son club (rien n'est écrit tant que le pro n'enregistre pas). */
  inherited: PlanRow | null;
}

const SELECT = 'id, layout, background_image_url, updated_at, event_id';

/** Tables du socle pas encore dans les types générés : une seule porte typée ici. */
interface UntypedQuery<T> extends PromiseLike<{ data: T | null; error: { message: string } | null }> {
  eq: (column: string, value: string) => UntypedQuery<T>;
  order: (column: string, opts: { ascending: boolean }) => UntypedQuery<T>;
}
function untyped<T>(table: string): { select: (columns: string) => UntypedQuery<T> } {
  return (supabase.from as unknown as (t: string) => { select: (columns: string) => UntypedQuery<T> })(table);
}

export async function fetchTargetPlan(target: PlanTarget): Promise<TargetPlan> {
  if (target.kind === 'venue') {
    const { data, error } = await supabase.from('venue_floor_plans').select(SELECT).eq('venue_id', target.venueId).is('event_id', null).maybeSingle();
    if (error) throw error;
    return { row: (data as PlanRow | null) ?? null, inherited: null };
  }
  const { data, error } = await supabase.from('venue_floor_plans').select(SELECT).eq('event_id', target.eventId).maybeSingle();
  if (error) throw error;
  if (data) return { row: data as PlanRow, inherited: null };
  const { data: ev } = await supabase.from('events').select('venue_id, partner_venue_id').eq('id', target.eventId).maybeSingle();
  const club = ev?.venue_id ?? ev?.partner_venue_id ?? null;
  if (!club) return { row: null, inherited: null };
  const { data: clubPlan } = await supabase.from('venue_floor_plans').select(SELECT).eq('venue_id', club).is('event_id', null).maybeSingle();
  return { row: null, inherited: (clubPlan as PlanRow | null) ?? null };
}

export function useTargetPlan(target: PlanTarget | null) {
  return useQuery({
    queryKey: ['vip', 'plan-editor', targetKey(target)],
    enabled: !!target,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () => fetchTargetPlan(target as PlanTarget),
  });
}

/**
 * Réservations vivantes qui tiennent (ou demandent) une table, pour les soirées que la cible sert encore :
 * club → ses soirées pas terminées qui n'ont pas de plan propre ; soirée → elle seule. Une table tenue ne se supprime
 * pas (la base le refuse aussi : table_has_reservation).
 */
export function useHeldReservations(target: PlanTarget | null) {
  return useQuery({
    queryKey: ['vip', 'plan-held', targetKey(target)],
    enabled: !!target,
    staleTime: 30_000,
    queryFn: async (): Promise<HeldReservation[]> => {
      const t = target as PlanTarget;
      type Ev = { id: string; title: string; start_at: string; end_at: string | null };
      let events: Ev[] = [];
      if (t.kind === 'event') {
        const { data } = await supabase.from('events').select('id, title, start_at, end_at').eq('id', t.eventId);
        events = (data ?? []) as Ev[];
      } else {
        const since = new Date(Date.now() - 12 * 3600_000).toISOString();
        const { data, error } = await supabase.from('events').select('id, title, start_at, end_at')
          .or(venueEventsOr(t.venueId)).gte('start_at', since).order('start_at').limit(200);
        if (error) throw error;
        const all = (data ?? []) as Ev[];
        const ids = all.map((e) => e.id);
        let own = new Set<string>();
        if (ids.length) {
          const { data: plans } = await supabase.from('venue_floor_plans').select('event_id').in('event_id', ids);
          own = new Set((plans ?? []).map((p) => p.event_id as string));
        }
        events = all.filter((e) => !own.has(e.id));
      }
      const now = Date.now();
      events = events.filter((e) => (e.end_at ? new Date(e.end_at).getTime() : new Date(e.start_at).getTime() + 8 * 3600_000) > now);
      if (!events.length) return [];
      const byId = new Map(events.map((e) => [e.id, e]));
      const { data: res, error } = await supabase.from('table_reservations')
        .select('id, full_name, assigned_table_id, requested_table_id, extra_table_ids, placement_status, status, vip_status, event_id')
        .in('event_id', events.map((e) => e.id))
        .in('status', ['paid', 'confirmed', 'pending']);
      if (error) throw error;
      type ResRow = { full_name: string | null; assigned_table_id: string | null; requested_table_id: string | null; extra_table_ids?: string[] | null; placement_status: string | null; vip_status: string | null; event_id: string };
      const out: HeldReservation[] = [];
      for (const r of (res ?? []) as unknown as ResRow[]) {
        if (['finished', 'no_show', 'denied'].includes(r.vip_status ?? '')) continue;
        const ev = byId.get(r.event_id);
        const push = (tableId: string | null) => {
          if (tableId) out.push({ tableId: String(tableId), guestName: r.full_name ?? null, eventTitle: ev?.title ?? null, eventStart: ev?.start_at ?? null });
        };
        push(r.assigned_table_id);
        for (const extra of r.extra_table_ids ?? []) push(extra);
        if (r.requested_table_id && r.requested_table_id !== r.assigned_table_id && ['requested', 'approved'].includes(r.placement_status ?? '')) push(r.requested_table_id);
      }
      return out;
    },
  });
}

export interface SavedPlan {
  id: string;
  name: string;
  layout: unknown;
  background_image_url: string | null;
  updated_at: string;
}

export function useSavedPlans(scope: VipScope) {
  const key = scope.venueId ?? scope.organizerUserId;
  return useQuery({
    queryKey: ['vip', 'saved-plans', key],
    enabled: !scope.loading && !!key,
    staleTime: 30_000,
    queryFn: async (): Promise<SavedPlan[]> => {
      const res = await untyped<SavedPlan[]>('vip_saved_plans').select('id, name, layout, background_image_url, updated_at')
        .eq(scope.venueId ? 'venue_id' : 'organizer_user_id', key as string).order('updated_at', { ascending: false });
      if (res.error) throw new Error(res.error.message);
      return res.data ?? [];
    },
  });
}

/** Tables bloquées pour une soirée (vip_table_blocks). */
export function useEventBlocks(eventId: string | null) {
  return useQuery({
    queryKey: ['vip', 'plan-blocks', eventId],
    enabled: !!eventId,
    staleTime: 15_000,
    queryFn: async () => {
      const res = await untyped<{ table_id: string; reason: string | null }[]>('vip_table_blocks').select('table_id, reason').eq('event_id', eventId as string);
      if (res.error) throw new Error(res.error.message);
      return res.data ?? [];
    },
  });
}

export function useInvalidatePlan() {
  const qc = useQueryClient();
  return useCallback(() => {
    qc.invalidateQueries({ queryKey: ['vip'] });
  }, [qc]);
}

// ── Écritures ─────────────────────────────────────────────────────────────────────────────────────

export function saveFloorPlan(target: PlanTarget, layout: Record<string, unknown>, backgroundUrl: string | null, expectedUpdatedAt: string | null) {
  return wrap(vipRpc<{ id: string; updated_at: string }>('vip_save_floor_plan', {
    p_venue_id: target.kind === 'venue' ? target.venueId : null,
    p_event_id: target.kind === 'event' ? target.eventId : null,
    p_layout: layout,
    p_background_image_url: backgroundUrl,
    p_expected_updated_at: expectedUpdatedAt,
  }));
}

export function checkPlan(layout: Record<string, unknown>) {
  return wrap(vipRpc<null>('vip_plan_check', { p_layout: layout }));
}

export function saveSavedPlan(args: { id?: string | null; venueId: string | null; organizerUserId: string | null; name: string; layout: Record<string, unknown> | null; backgroundUrl: string | null }) {
  return wrap(vipRpc<string>('vip_save_saved_plan', {
    p_id: args.id ?? null,
    p_venue_id: args.id ? null : args.venueId,
    p_organizer_user_id: args.id ? null : (args.venueId ? null : args.organizerUserId),
    p_name: args.name,
    p_layout: args.layout,
    p_background_image_url: args.backgroundUrl,
  }));
}

export function deleteSavedPlan(id: string) {
  return vipRpc<null>('vip_delete_saved_plan', { p_id: id });
}

export async function applySavedPlan(id: string, target: PlanTarget) {
  const current = await fetchTargetPlan(target);
  return wrap(vipRpc<{ id: string; updated_at: string }>('vip_apply_saved_plan', {
    p_id: id,
    p_venue_id: target.kind === 'venue' ? target.venueId : null,
    p_event_id: target.kind === 'event' ? target.eventId : null,
    p_expected_updated_at: current.row?.updated_at ?? null,
  }));
}

export function setTableBlock(eventId: string, tableId: string, blocked: boolean, reason: string | null) {
  return vipRpc<{ blocked: boolean }>('vip_set_table_block', { p_event_id: eventId, p_table_id: tableId, p_blocked: blocked, p_reason: reason });
}

/** Mise en ligne de la photo du plan (mêmes dossiers que l'éditeur v1 : club = venue-assets, soirée = floor-plans). */
export async function uploadPlanPhoto(file: File, target: PlanTarget): Promise<{ url: string; width: number; height: number }> {
  const compressed = await compressImage(file, 2200, 0.85);
  const ext = (compressed.type.split('/')[1] || file.name.split('.').pop() || 'jpg').replace('jpeg', 'jpg');
  const stamp = Date.now();
  const bucket = target.kind === 'venue' ? 'venue-assets' : 'floor-plans';
  const path = target.kind === 'venue' ? `${target.venueId}/floor-plan-bg-${stamp}.${ext}` : `event-${target.eventId}/floor-plan-bg-${stamp}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, compressed, { upsert: false, contentType: compressed.type || undefined });
  if (error) throw error;
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  const size = await imageSize(data.publicUrl);
  return { url: data.publicUrl, ...size };
}

export function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = url;
  });
}

/**
 * Erreur d'enregistrement d'un plan, traduite : la base parle en codes (table_has_reservation, vip_plan_invalid:…,
 * plafond d'une formule YU001). Une VipRpcError dont la clé i18n est celle de la page (VipConfirm l'affiche telle quelle).
 */
export class PlanSaveError extends VipRpcError {
  readonly key: string;
  readonly tableId: string | null;
  readonly raw: string;
  constructor(key: string, raw: string, tableId: string | null = null) {
    super(raw, null);
    this.key = key;
    this.tableId = tableId;
    this.raw = raw;
  }
  get i18nKey(): string {
    return this.key;
  }
}

export function toPlanSaveError(e: unknown): unknown {
  if (!(e instanceof VipRpcError) || e instanceof PlanSaveError) return e;
  const raw = e.detail ?? e.message;
  if (e.code === 'vip_plan_duplicate_number' || /duplicate_number/.test(e.message)) {
    const n = (e.code === 'vip_plan_duplicate_number' ? e.detail : e.message.split('duplicate_number:')[1]) ?? '';
    return new PlanSaveError('vip.plan.err.duplicate', n.trim());
  }
  const held = heldTableFromError(e.message) ?? heldTableFromError(raw);
  if (held) return new PlanSaveError('vip.plan.err.held', raw, held);
  const reason = planInvalidReason(e.message) ?? planInvalidReason(raw);
  if (reason) return new PlanSaveError(`vip.plan.err.invalid.${['size', 'too_many_tables', 'duplicate_table', 'table_id', 'parts', 'background'].includes(reason) ? reason : 'other'}`, raw);
  if (e.sqlState === 'YU001' || /est limitée à \d+ tables/.test(raw)) return new PlanSaveError('vip.plan.err.packLimit', raw);
  if (/vip_saved_plan_scope/.test(raw)) return new PlanSaveError('vip.plan.err.scope', raw);
  return e;
}

function wrap<T>(p: Promise<T>): Promise<T> {
  return p.catch((e) => { throw toPlanSaveError(e); });
}
