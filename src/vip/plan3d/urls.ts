/**
 * Contrat d'adresse de la réservation en 3D. Pur, testé. Les lots client (3D), « Vos infos » (paiement) et Console ne
 * s'échangent que ces adresses : aucun n'écrit un paramètre à la main.
 *
 *   paiement : <page de la soirée>/table/<formule>?zone=<catégorie>&guests=<groupe>&table=<id de la table>&from=3d
 *              (`zone` et `guests` sont ceux de la page Billets d'aujourd'hui ; `table` et `from` sont nouveaux)
 *   partage  : <page de la soirée>?table=<numéro ou id de la table>   → ouvre la 3D assis à cette table
 *   fichiers : <Supabase>/storage/v1/object/public/vip-3d/<dossier du paquet><fichier>
 */
import type { EventVip3d, Vip3dPlanTable } from './types';

export const VIP_3D_BUCKET = 'vip-3d';
/** Valeur de `from=` quand le client arrive de la 3D. */
export const FROM_3D = '3d';

export interface TableCheckoutTarget {
  /** Formule (`table_packs.id`). */
  packId: string;
  /** Catégorie (`table_zones.id`). */
  zoneId?: string | null;
  guests?: number | null;
  /** Table choisie dans la 3D (id du plan). Absente quand le club place lui-même (D10). */
  tableId?: string | null;
  /** Le client arrive de la 3D : le paiement montre « Vos infos » de la maquette. */
  from3d?: boolean;
}

/**
 * Adresse du paiement d'une table. `basePath` = la page de la soirée, sans barre finale (`/events/<club>/<soirée>`,
 * `/club/<slug>/event/<id>`…), exactement ce que la page Billets utilise déjà.
 */
export function tableCheckoutHref(basePath: string, target: TableCheckoutTarget): string {
  const q = new URLSearchParams();
  if (target.zoneId) q.set('zone', target.zoneId);
  if (target.guests && target.guests > 0) q.set('guests', String(Math.floor(target.guests)));
  if (target.tableId) q.set('table', target.tableId);
  if (target.from3d) q.set('from', FROM_3D);
  const qs = q.toString();
  return `${basePath.replace(/\/+$/, '')}/table/${encodeURIComponent(target.packId)}${qs ? `?${qs}` : ''}`;
}

export interface TableCheckoutParams {
  zoneId: string | null;
  guests: number | null;
  tableId: string | null;
  from3d: boolean;
}

/** Ce que le paiement lit dans son adresse. Un nombre de personnes illisible ou hors de 1-99 est ignoré. */
export function readTableCheckoutParams(search: string | URLSearchParams): TableCheckoutParams {
  const q = typeof search === 'string' ? new URLSearchParams(search) : search;
  const g = Number(q.get('guests'));
  return {
    zoneId: q.get('zone') || null,
    guests: Number.isInteger(g) && g >= 1 && g <= 99 ? g : null,
    tableId: q.get('table') || null,
    from3d: q.get('from') === FROM_3D,
  };
}

/** Lien de partage d'une table : la page de la soirée avec `?table=`. Les autres paramètres de l'adresse sont gardés. */
export function tableShareHref(eventHref: string, table: string): string {
  const hashAt = eventHref.indexOf('#');
  const hash = hashAt === -1 ? '' : eventHref.slice(hashAt);
  const noHash = hashAt === -1 ? eventHref : eventHref.slice(0, hashAt);
  const qAt = noHash.indexOf('?');
  const q = new URLSearchParams(qAt === -1 ? '' : noHash.slice(qAt + 1));
  q.set('table', table);
  return `${qAt === -1 ? noHash : noHash.slice(0, qAt)}?${q.toString()}${hash}`;
}

/** `?table=` d'un lien de partage, ou null. */
export function readSharedTable(search: string | URLSearchParams): string | null {
  const q = typeof search === 'string' ? new URLSearchParams(search) : search;
  const v = (q.get('table') ?? '').trim();
  return v && v.length <= 60 ? v : null;
}

/** Table visée par un lien de partage : son id, sinon son numéro (sans la casse). `null` : table inconnue du plan. */
export function resolveSharedTable(param: string | null, tables: readonly Vip3dPlanTable[]): string | null {
  if (!param) return null;
  const p = param.trim().toLowerCase();
  const byId = tables.find((t) => t.id === p);
  if (byId) return byId.id;
  const byNumber = tables.filter((t) => (t.number ?? '').trim().toLowerCase() === p);
  return byNumber.length === 1 ? byNumber[0].id : null;
}

/** Adresse publique d'un fichier du paquet (image, vidéo). `supabaseUrl` sans barre finale. */
export function packageFileUrl(supabaseUrl: string, vip3d: Pick<EventVip3d, 'storage_prefix'>, file: string): string {
  const prefix = vip3d.storage_prefix.replace(/^\/+/, '').replace(/\/*$/, '/');
  const path = `${prefix}${file}`.split('/').map(encodeURIComponent).join('/');
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${VIP_3D_BUCKET}/${path}`;
}

/** Dossier d'un paquet dans le seau (même règle que la base) : `v-<club>/<paquet>/` ou `o-<organisateur>/<paquet>/`. */
export function packageStoragePrefix(scope: { venueId?: string | null; organizerUserId?: string | null }, packageId: string): string {
  const head = scope.venueId ? `v-${scope.venueId}` : `o-${scope.organizerUserId}`;
  return `${head}/${packageId}/`;
}
