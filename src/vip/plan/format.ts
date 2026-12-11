/**
 * Couleurs, traductions et petits calculs partagés de la page Plan de salle (sans composant : rechargement à chaud).
 */
import { useLanguage } from '@/contexts/LanguageContext';
import { planToLayout } from '../lib/plan';
import type { VipCategory } from '../lib/types';
import type { EditorDoc } from './doc';

export const INK = (a: number) => `rgb(var(--ink)/${a})`;
export const SURFACE = 'var(--sf-0a0a0c)';
export const BORDER = INK(0.085);
export const RED = '#E8192C';

/** t() avec variables : « {n} tables » → « 4 tables ». */
export function useT() {
  const { t, language } = useLanguage();
  const tf = (key: string, vars?: Record<string, string | number>) => {
    let s = t(key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
  return { t: tf, language };
}

export function categoryLine(c: VipCategory, t: (k: string, v?: Record<string, string | number>) => string, money: (n: number) => string): string {
  const parts: string[] = [];
  if (c.capacity) parts.push(t('vip.plan.side.pers', { n: c.capacity }));
  if (c.price != null) parts.push(money(c.price));
  if (c.payment_mode === 'on_site') parts.push(t('vip.plan.side.onSite'));
  else if (c.deposit != null && c.deposit > 0 && c.deposit_type === 'percentage' && c.deposit < 100) parts.push(t('vip.plan.side.deposit', { v: `${c.deposit} %` }));
  else if (c.deposit != null && c.deposit > 0 && c.deposit_type !== 'percentage' && c.price != null && c.deposit < c.price) parts.push(t('vip.plan.side.deposit', { v: money(c.deposit) }));
  else if (c.price != null) parts.push(t('vip.plan.side.fullOnline'));
  return parts.join(' · ');
}


/** Ce qu'on enregistre : le plan v2, sans étiquette vide. */
export function cleanLayout(doc: EditorDoc): Record<string, unknown> {
  return planToLayout({ ...doc.plan, labels: doc.plan.labels.filter((l) => l.text.trim()) });
}
