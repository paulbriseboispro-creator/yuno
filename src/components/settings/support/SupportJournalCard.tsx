import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { OrgCard, OrgPill, OrgTabs, T1, T2, T3, F_BORDER } from '@/components/org-ui';
import {
  buildJournal, entryNote, entryTitle, filterJournal, pluralKey, stepNote, stepsLabel,
  type JournalFilter, type JournalFormat, type JournalRow, type JournalSessionInfo,
} from '@/lib/supportJournal';

const PAGE = 40;

/**
 * Le journal : tout ce que Yuno a fait dans le compte, du plus récent au plus
 * ancien. Une ligne = date, phrase, détail, pastille d'auteur (Yuno / Vous /
 * Session). Filtres Tout / Modifications / Accès et sessions. Une modification
 * regroupée (même ligne, 2 minutes) se déplie étape par étape.
 */
export function SupportJournalCard({
  rows,
  sessions,
  fmt,
}: {
  rows: JournalRow[];
  sessions: JournalSessionInfo[];
  fmt: JournalFormat;
}) {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<JournalFilter>('all');
  const [shown, setShown] = useState(PAGE);
  const [openSteps, setOpenSteps] = useState<Set<string>>(() => new Set());
  const toggleSteps = (id: string) => setOpenSteps((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const entries = useMemo(() => buildJournal(rows, sessions), [rows, sessions]);
  const visible = filterJournal(entries, filter);

  return (
    <OrgCard>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div className="min-w-0">
          <h2 style={{ color: T1, fontSize: 15, fontWeight: 650, margin: 0 }}>{t('supj.logTitle')}</h2>
          <p style={{ color: T3, fontSize: 12.5, marginTop: 3 }}>{t('supj.logSub')}</p>
        </div>
        <OrgTabs<JournalFilter>
          size="sm"
          value={filter}
          onChange={(v) => { setFilter(v); setShown(PAGE); }}
          tabs={[
            { value: 'all', label: t('supj.f.all') },
            { value: 'changes', label: t('supj.f.changes') },
            { value: 'sessions', label: t('supj.f.sessions') },
          ]}
        />
      </div>

      {visible.length === 0 ? (
        <p className="px-5 pb-8 pt-4 text-center" style={{ color: T3, fontSize: 13 }}>
          {filter === 'all' ? t('supj.empty') : t('supj.emptyFilter')}
        </p>
      ) : (
        <ul>
          {visible.slice(0, shown).map((e) => {
            const note = entryNote(e, t, fmt);
            const tag = e.kind === 'session'
              ? <OrgPill tone="muted">{t('supj.tag.session')}</OrgPill>
              : e.row.actor === 'you'
                ? <OrgPill tone="success" dot>{t('supj.tag.you')}</OrgPill>
                : <OrgPill tone="muted">{t('supj.tag.yuno')}</OrgPill>;
            return (
              <li
                key={e.row.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-5 py-3 sm:grid-cols-[112px_minmax(0,1fr)_auto]"
                style={{ borderTop: `1px solid ${F_BORDER}` }}
              >
                <span className="col-span-2 sm:col-span-1" style={{ color: T3, fontSize: 12, fontVariantNumeric: 'tabular-nums', paddingTop: 1 }}>
                  {fmt.dateTime(e.row.created_at)}
                </span>
                <div className="min-w-0">
                  <p style={{ color: T1, fontSize: 13.5, fontWeight: 600, lineHeight: 1.4 }}>{entryTitle(e, t)}</p>
                  {note && <p className="mt-0.5" style={{ color: T2, fontSize: 12.5, lineHeight: 1.45 }}>{note}</p>}
                  {e.steps && (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleSteps(e.row.id)}
                        aria-expanded={openSteps.has(e.row.id)}
                        className="mt-1 inline-flex items-center gap-1"
                        style={{ color: T3, fontSize: 12, fontWeight: 600 }}
                      >
                        {stepsLabel(e, t)}
                        <ChevronDown className="h-3.5 w-3.5 transition-transform" style={{ transform: openSteps.has(e.row.id) ? 'rotate(180deg)' : undefined }} />
                      </button>
                      {openSteps.has(e.row.id) && (
                        <ol className="mt-1.5 space-y-1 border-l pl-3" style={{ borderColor: F_BORDER }}>
                          {e.steps.map((st) => (
                            <li key={st.id} style={{ fontSize: 12, lineHeight: 1.45, color: T2 }}>
                              <span style={{ color: T3, fontVariantNumeric: 'tabular-nums' }}>{fmt.time(st.created_at)}</span>
                              {' · '}
                              {stepNote(st, t, fmt)}
                            </li>
                          ))}
                        </ol>
                      )}
                    </>
                  )}
                </div>
                <span className="shrink-0">{tag}</span>
              </li>
            );
          })}
        </ul>
      )}

      {visible.length > shown && (
        <div className="px-5 pb-4 pt-2" style={{ borderTop: `1px solid ${F_BORDER}` }}>
          <button type="button" onClick={() => setShown((n) => n + PAGE)} style={{ color: T2, fontSize: 12.5, fontWeight: 600 }}>
            {pluralKey(t, 'supj.more', visible.length - shown, fmt).replace('{n}', fmt.num(visible.length - shown))}
          </button>
        </div>
      )}
    </OrgCard>
  );
}
