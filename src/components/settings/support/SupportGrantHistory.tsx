import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { OrgCard, OrgPill, T1, T3, F_BORDER } from '@/components/org-ui';
import type { GrantRow } from './useSupportAccess';

const TONE: Record<string, 'success' | 'warn' | 'muted'> = { active: 'success', pending: 'warn' };

/** Autorisations passées, repliées par défaut. */
export function SupportGrantHistory({ grants, fmtDay }: { grants: GrantRow[]; fmtDay: (iso: string) => string }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  if (grants.length === 0) return null;
  return (
    <OrgCard>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span style={{ color: T1, fontSize: 14, fontWeight: 600 }}>
          {t('supportAccess.historyTitle')}
          <span style={{ color: T3, fontWeight: 500 }}> · {grants.length}</span>
        </span>
        <ChevronDown className="h-4 w-4 transition-transform" style={{ color: T3, transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {open && (
        <ul>
          {grants.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 px-5 py-2.5" style={{ borderTop: `1px solid ${F_BORDER}` }}>
              <span style={{ color: T3, fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>{fmtDay(g.created_at)}</span>
              <OrgPill tone={TONE[g.status] ?? 'muted'}>{t(`supportAccess.status.${g.status}`)}</OrgPill>
            </li>
          ))}
        </ul>
      )}
    </OrgCard>
  );
}
