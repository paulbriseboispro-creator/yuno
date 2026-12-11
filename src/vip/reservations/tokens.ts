/**
 * Jetons et formats partagés par Vue d'ensemble et Réservations (DA pro, clair et sombre : uniquement des variables du
 * thème, jamais un blanc en dur pour du texte ou un noir pour un fond).
 */
import { useLanguage } from '@/contexts/LanguageContext';
import type { ReservationStage } from '../lib/states';

export const ink = (a: number) => `rgb(var(--ink)/${a})`;
export const CARD = 'var(--sf-0a0a0c)';
export const ELEV = 'var(--sf-141416)';
export const BORDER = ink(0.085);
export const BORDER_STRONG = ink(0.16);
export const RED = '#E8192C';
export const AMBER = 'var(--acc-f2b23c)';
export const GREEN = 'var(--acc-22c55e)';
export const BLUE = 'var(--acc-5b9cff)';

export function useMoney() {
  const { language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  return (n: number | null | undefined) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2 })
      .format(Number(n) || 0);
}

export function useClock() {
  const { language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  return {
    time: (iso: string, tz?: string | null) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: tz || undefined }).format(new Date(iso)),
    day: (iso: string, tz?: string | null) => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz || undefined }).format(new Date(iso)),
    shortDay: (iso: string, tz?: string | null) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz || undefined }).format(new Date(iso)),
  };
}


export const STAGE_DOT: Record<ReservationStage, string> = {
  to_place: AMBER, placed: ink(0.9), arrived: BLUE, seated: GREEN, done: ink(0.35), cancelled: RED, no_show: ink(0.35),
};
