/**
 * Écritures de la carte des bouteilles (vip_menu_items, sans RPC : les policies existantes font la porte — club : le
 * propriétaire ; soirée sans club : qui gère les tables de la soirée). Photos : bouteille recadrée en WebP transparent
 * 3:4 (le ratio de la carte client), rangée dans le bucket du club (`drink-images/<club>/vip-menu/`) ou, pour un
 * organisateur sans club, dans son dossier (`event-images/<son id>/vip-menu/`) — les seuls dossiers que les policies
 * de stockage lui ouvrent.
 */
import { supabase } from '@/integrations/supabase/client';
import type { TablesInsert, TablesUpdate } from '@/integrations/supabase/types';
import { composeBottleBlob, type BottleTransform } from '@/lib/bottleImage';
import { compressImage } from '@/lib/compressImage';
import { VipRpcError } from '../lib/rpc';
import type { VipScope } from '../lib/types';

export interface BottleWrite {
  name: string;
  category: string;
  brand: string | null;
  volume_cl: number | null;
  price: number;
  description: string | null;
  image_url: string | null;
  needs_mixer: boolean;
  max_mixers: number;
  is_active: boolean;
  hidden_from_clients: boolean;
}

/** Une photo PNG / WebP peut être transparente : seul le JPEG (photo de téléphone) est réduit avant le recadrage. */
export async function prepareBottlePhoto(file: File): Promise<File> {
  return /^image\/jpe?g$/i.test(file.type) ? compressImage(file, 1600, 0.88) : file;
}

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('read failed'));
    r.readAsDataURL(file);
  });
}

export async function uploadBottlePhoto(scope: VipScope, userId: string, src: string, transform: BottleTransform): Promise<string> {
  const blob = await composeBottleBlob(src, transform);
  const bucket = scope.venueId ? 'drink-images' : 'event-images';
  const folder = scope.venueId ? scope.venueId : userId;
  const path = `${folder}/vip-menu/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000' });
  if (error) throw new VipRpcError('not_allowed', null);
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

const scopeCols = (scope: VipScope, eventId: string | null) => (scope.venueId ? { venue_id: scope.venueId } : { event_id: eventId as string });

export async function insertBottle(scope: VipScope, eventId: string | null, b: BottleWrite, position: number) {
  const row = { ...scopeCols(scope, eventId), ...b, position } as unknown as TablesInsert<'vip_menu_items'>;
  const { error } = await supabase.from('vip_menu_items').insert(row);
  if (error) throw new VipRpcError(error.code === '42501' ? 'not_allowed' : error.message, error.code ?? null);
}

export async function updateBottle(id: string, patch: Partial<BottleWrite> & { position?: number }) {
  const { data, error } = await supabase.from('vip_menu_items')
    .update({ ...patch, updated_at: new Date().toISOString() } as unknown as TablesUpdate<'vip_menu_items'>).eq('id', id).select('id');
  if (error || !data?.length) throw new VipRpcError('not_allowed', error?.code ?? null);
}

/** Supprime une bouteille ; déjà commandée (clé étrangère), elle est mise en rupture et cachée à la place. Rend `true` si supprimée. */
export async function deleteBottle(id: string): Promise<boolean> {
  const { data, error } = await supabase.from('vip_menu_items').delete().eq('id', id).select('id');
  if (error?.code === '23503') { await updateBottle(id, { is_active: false, hidden_from_clients: true }); return false; }
  if (error || !data?.length) throw new VipRpcError('not_allowed', error?.code ?? null);
  return true;
}
