/**
 * L'écart de géométrie rendu par la base, écrit comme la maquette : « Ajoutée · Table 10 · Palco »,
 * « Déplacée · Table 4 · Backstage », « Modifié · 1 mur ». Et la phrase de la confirmation (`p5`) :
 * « Vous déplacez la table 4 et ajoutez la table 10 : … ».
 */
import { INK, LINE, SF } from './ui3d';
import type { PlanGeometryDiff } from '../types';
import { diffLines, diffPhrases, type DiffLine } from './model';
import { usePlan3dT } from './i18n';

/** Le nom de la catégorie d'une table (par son id), si on le connaît. */
export type TableCategoryOf = (tableId: string) => string | null | undefined;

export function useDiffWords(categoryOf?: TableCategoryOf) {
  const { t, list, language } = usePlan3dT();
  const elementLabel = (type: string) => {
    const k = `vip.plan.el.${type}`;
    const v = t(k);
    return v === k ? type : v;
  };
  const tag = (l: DiffLine) => {
    if (l.subject === 'table') return t(`vip.plan3d.diff.table.${l.kind}`);
    const k = l.kind === 'added' || l.kind === 'removed' ? l.kind : 'moved';
    return t(l.subject === 'walls' && k !== 'moved' ? `vip.plan3d.diff.wall.${k}` : `vip.plan3d.diff.item.${k}`);
  };
  const text = (l: DiffLine) => {
    if (l.subject === 'walls') return l.label === '1' ? t('vip.plan3d.diff.wallsOne') : t('vip.plan3d.diff.walls', { n: l.label });
    if (l.subject === 'element') return elementLabel(l.label);
    const cat = categoryOf?.(l.ref);
    return `${t('vip.plan3d.diff.table', { n: l.label })}${cat ? ` · ${cat}` : ''}`;
  };
  /** La phrase de la fenêtre de confirmation, ou celle par défaut quand l'écart est inconnu. */
  const lead = (diff: PlanGeometryDiff | null | undefined) => {
    const phrases = diffPhrases(diff).map((ph) => t(ph.key, { n: ph.key.endsWith('elements') ? ph.items.map(elementLabel).join(', ') : list(ph.items.filter((x) => x !== '…')) + (ph.items.includes('…') ? '…' : '') }));
    if (!phrases.length) return t('vip.plan3d.cut.confirmLeadGeneric');
    let changes = list(phrases);
    // Espagnol : la phrase commence par le verbe (« Mueves la mesa 4… »), donc une majuscule.
    if (language === 'es') changes = changes.charAt(0).toUpperCase() + changes.slice(1);
    return t('vip.plan3d.cut.confirmLead', { changes });
  };
  return { tag, text, lead };
}

export function DiffList({ diff, categoryOf, max = 8 }: { diff: PlanGeometryDiff | null | undefined; categoryOf?: TableCategoryOf; max?: number }) {
  const { t } = usePlan3dT();
  const words = useDiffWords(categoryOf);
  const lines = diffLines(diff);
  if (!lines.length) return <p className="mt-3 text-[13.5px]" style={{ color: INK(0.7) }}>{t('vip.plan3d.cut.noDiff')}</p>;
  const shown = lines.slice(0, max);
  // `.difflist` de la maquette.
  return (
    <div className="mt-3 overflow-hidden rounded-[14px]" style={{ border: `1px solid ${LINE}` }}>
      {shown.map((l, i) => (
        <div key={`${l.subject}:${l.kind}:${l.ref}:${i}`} className="flex items-center gap-[10px] px-[14px] py-[11px] text-[13.5px]" style={{ borderTop: i ? `1px solid ${INK(0.06)}` : undefined, color: INK(1) }}>
          <em className="rounded-[6px] px-[7px] py-[2px] text-[11px] font-semibold not-italic" style={{ background: SF.chip, color: INK(0.7) }}>{words.tag(l)}</em>
          <span className="min-w-0 truncate">{words.text(l)}</span>
        </div>
      ))}
      {lines.length > max && <div className="px-[14px] py-2 text-[12.5px]" style={{ borderTop: `1px solid ${INK(0.06)}`, color: INK(0.5) }}>+{lines.length - max}</div>}
    </div>
  );
}
