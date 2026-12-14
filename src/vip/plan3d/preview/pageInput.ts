/** Entrées « page » du calque pour l'aperçu de l'admin : zones et formules lues, aucune table prise. Pur, testé. */
import { NO_SOLD_OUT } from '@/lib/soldOut';
import type { Pack3dInput, PageTablesInput, Zone3dInput } from '../model';

const NONE = new Set<string>();

export interface ZoneRow { id: string; name: string; color: string | null; position: number | null }
export interface PackRow {
  id: string; zone_id: string; name: string; base_price: number | string; base_capacity: number | null; max_extra_persons: number | null;
  deposit: number | string | null; deposit_type: string | null; payment_mode: string | null; tables_count: number | null; limit_tables: boolean | null;
}

/** Les entrées « page » du calque, tirées des zones et formules lues. Pure, testée. */
export function adminPageInput(zones: readonly ZoneRow[], packs: readonly PackRow[]): PageTablesInput {
  const z: Zone3dInput[] = [...zones].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((x) => ({ id: x.id, name: x.name, color: x.color ?? '' }));
  const p: Pack3dInput[] = packs.map((x) => ({
    id: x.id, zoneId: x.zone_id, name: x.name, basePrice: Number(x.base_price), baseCapacity: x.base_capacity ?? 0,
    maxExtraPersons: x.max_extra_persons ?? 0, deposit: x.deposit ? Number(x.deposit) : 0,
    depositType: x.deposit_type === 'percentage' ? 'percentage' : 'fixed', paymentMode: x.payment_mode === 'on_site' ? 'on_site' : 'online',
    tablesCount: x.tables_count || 1, limitTables: !!x.limit_tables,
  }));
  return { zones: z, packs: p, soldOut: NO_SOLD_OUT, reservationsByPack: {}, taken: NONE, blockedTonight: NONE, waitlist: false };
}

