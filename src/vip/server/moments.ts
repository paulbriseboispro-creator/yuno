/**
 * Moments prévus (anniversaire, show bouteille, annonce DJ…). Le socle n'a pas de RPC pour eux : ils s'écrivent comme
 * avant (vip_service_moments, policies S1), en ligne seulement, avec un identifiant tiré une fois (une insertion rejouée
 * ne crée jamais un second moment) et un « fait » conditionnel (un collègue passé avant = rien d'écrasé).
 * Demande faite à l'orchestrateur : `vip_schedule_moment` / `vip_complete_moment` dans le socle.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { VipRpcError } from '../lib/rpc';
import type { ServerState } from './ServerContext';

const untyped = supabase as unknown as SupabaseClient;

export async function scheduleMoment(s: ServerState, input: { id: string; reservationId: string; kind: string; label: string | null; scheduledAt: string }) {
  if (!s.online) throw new VipRpcError('network', null);
  const { error } = await untyped.from('vip_service_moments').upsert({
    id: input.id,
    venue_id: s.event?.venueId ?? null,
    event_id: s.event?.id ?? null,
    table_reservation_id: input.reservationId,
    kind: input.kind,
    label: input.label,
    scheduled_at: input.scheduledAt,
    status: 'scheduled',
    created_by: s.night.identity?.userId ?? null,
  }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new VipRpcError(error.message, error.code ?? null);
  void s.night.refresh();
}

export async function completeMoment(s: ServerState, momentId: string) {
  if (!s.online) { s.info(s.t('vip.err.network')); return; }
  const { data, error } = await untyped.from('vip_service_moments').update({ status: 'done', done_at: new Date().toISOString() })
    .eq('id', momentId).eq('status', 'scheduled').select('id');
  if (error) { s.info(s.t('vip.err.generic')); return; }
  if (!data || data.length === 0) s.info(s.t('vip.server.conflict.body'));
  else s.done(s.t('vip.server.done.momentDone'));
  void s.night.refresh();
}
