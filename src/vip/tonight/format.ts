import type { VipOrder } from '../lib/types';
/** Petits formats de la page Ce soir : texte à trous, heure dans le fuseau de la soirée. Purs. */

/** « Il y a {n} min » : remplace chaque `{clé}` par sa valeur. */
export function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export function localeOf(language: string): string {
  return language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
}

/** Heure « 23:58 » dans le fuseau de la soirée (Europe/Paris par défaut). */
export function fmtClock(iso: string | null | undefined, language: string, timeZone?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(localeOf(language), { hour: '2-digit', minute: '2-digit', timeZone: timeZone || 'Europe/Paris' }).format(d);
  } catch {
    return new Intl.DateTimeFormat(localeOf(language), { hour: '2-digit', minute: '2-digit' }).format(d);
  }
}

export function fmtDay(iso: string, language: string, timeZone?: string | null): string {
  try {
    return new Intl.DateTimeFormat(localeOf(language), { weekday: 'long', day: 'numeric', month: 'long', timeZone: timeZone || 'Europe/Paris' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** « 4 min », « 1 h 05 » : une durée courte, sans phrase autour. */
export function fmtDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

export function orderSummary(o: VipOrder): string {
  return o.items.filter((i) => !i.parent_order_item_id).map((i) => `${i.quantity} × ${i.name ?? '?'}`).join(', ') || '—';
}
