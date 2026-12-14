/**
 * Les mots de Pros › Plans 3D tirés des données : état d'une demande, 3D en ligne, écart d'un plan, erreur d'une RPC.
 * Un seul endroit, pour que la liste, la demande et la fiche d'un pro disent la même chose.
 */
import { useCallback } from 'react';
import { useAdminT } from '@/admin/ui';
import { fmtCompact, localeOf } from '@/lib/adminFormat';
import { vip3dErrorCode } from '@/vip/plan3d/errors';
import type { PlanGeometryDiff, Vip3dRequestStatus } from '@/vip/plan3d/types';
import { diffParts, type OnlineState } from './model';

/** Les mots d'un écart, en français / anglais / espagnol, sans clé de plus : « table 10 ajoutée ». */
const DIFF_WORDS: Record<'en' | 'fr' | 'es', Record<ReturnType<typeof diffParts>[number]['kind'], (l: string) => string>> = {
  fr: {
    added: (l) => `table ${l} ajoutée`, removed: (l) => `table ${l} retirée`, moved: (l) => `table ${l} déplacée`,
    rotated: (l) => `table ${l} tournée`, resized: (l) => `table ${l} redimensionnée`, walls: () => 'mur modifié', elements: (l) => `${l} déplacé`,
  },
  en: {
    added: (l) => `table ${l} added`, removed: (l) => `table ${l} removed`, moved: (l) => `table ${l} moved`,
    rotated: (l) => `table ${l} turned`, resized: (l) => `table ${l} resized`, walls: () => 'wall changed', elements: (l) => `${l} moved`,
  },
  es: {
    added: (l) => `mesa ${l} añadida`, removed: (l) => `mesa ${l} retirada`, moved: (l) => `mesa ${l} movida`,
    rotated: (l) => `mesa ${l} girada`, resized: (l) => `mesa ${l} redimensionada`, walls: () => 'pared modificada', elements: (l) => `${l} movido`,
  },
};

export function diffText(d: PlanGeometryDiff | null | undefined, lang: string): string {
  const w = DIFF_WORDS[(lang === 'fr' || lang === 'es' ? lang : 'en') as 'en' | 'fr' | 'es'];
  return diffParts(d).map((p) => w[p.kind](p.labels.join(', '))).join(', ');
}

export function useP3dWords() {
  const { t, has, lang } = useAdminT();
  const state = useCallback((s: Vip3dRequestStatus) => t(s === 'refused' ? 'adm.p3d.st.refused.TODO' : `adm.p3d.st.${s}`), [t]);
  const online = useCallback((s: OnlineState) => (s === 'none' ? '—' : t(`adm.p3d.on.${s}`)), [t]);
  const diff = useCallback((d: PlanGeometryDiff | null | undefined) => diffText(d, lang), [lang]);
  const err = useCallback((e: unknown) => {
    const code = vip3dErrorCode(e);
    const key = `adm.p3d.err.${code}`;
    return t(has(key) ? key : 'adm.p3d.err.generic');
  }, [t, has]);
  const bytes = useCallback((n: number | null | undefined) => {
    const v = n ?? 0;
    const unit = lang === 'fr' ? ['o', 'Ko', 'Mo'] : ['B', 'KB', 'MB'];
    if (v < 1000) return `${v} ${unit[0]}`;
    if (v < 1_000_000) return `${Math.round(v / 1000)} ${unit[1]}`;
    return `${(v / 1_000_000).toLocaleString(localeOf(lang), { maximumFractionDigits: 1 })} ${unit[2]}`;
  }, [lang]);
  const list = useCallback((items: string[]) => items.slice(0, 12).join(', ') + (items.length > 12 ? ` (+${fmtCompact(items.length - 12, lang)})` : ''), [lang]);
  return { t, lang, state, online, diff, err, bytes, list };
}
