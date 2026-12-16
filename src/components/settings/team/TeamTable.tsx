/**
 * La liste unique de la page Équipe : filtres de rôle, recherche, tableau
 * (Personne, Rôle, Accès, Dernière action, action). Les invitations en attente
 * y sont des lignes comme les autres. Les colonnes secondaires se replient sous
 * le nom sur téléphone.
 */
import { useMemo, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { matchesFilter, matchesSearch, shownRoles, type TeamFilter, type TeamRoleId } from './teamFilters';
import { Card, F_BORDER, INNER_BG, PillButton, ROLE_LABEL_KEY, T1, T2, T3, Tag } from './ui';

export interface TeamRow {
  key: string;
  name: string;
  email: string;
  /** Sous le nom : e-mail, ou « invitation envoyée il y a… ». */
  sub: string;
  roles: TeamRoleId[];
  pending: boolean;
  avatarUrl?: string | null;
  /** Ligne d'intitulé (club) ou autre détail sous le nom. */
  extra?: ReactNode;
  access: ReactNode;
  accessNote?: string;
  /** Absent = colonne non tenue pour cette Console. */
  lastAction?: string;
  actions: ReactNode;
  onOpen?: () => void;
}

const TH = { color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' as const };

export function TeamTable({ rows, filters, filter, onFilter, q, onQ, showLastAction, emptyLabel }: {
  rows: TeamRow[];
  filters: TeamFilter[];
  filter: TeamFilter;
  onFilter: (f: TeamFilter) => void;
  q: string;
  onQ: (q: string) => void;
  showLastAction: boolean;
  emptyLabel: string;
}) {
  const { t } = useLanguage();
  const shown = useMemo(
    () => rows.filter((r) => matchesFilter(r.roles, filter) && matchesSearch(r, q)),
    [rows, filter, q],
  );
  const td = 'px-4 py-[15px] align-middle';
  const cell = { borderTop: `1px solid ${F_BORDER}` };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3.5" style={{ borderBottom: `1px solid ${F_BORDER}` }}>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('team.filter.label')}>
          {filters.map((f) => (
            <PillButton key={f} on={filter === f} onClick={() => onFilter(f)}>{t(`team.filter.${f}`)}</PillButton>
          ))}
        </div>
        <span className="hidden flex-1 lg:block" />
        <div className="relative w-full sm:w-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: T3 }} />
          <input
            type="search"
            value={q}
            onChange={(e) => onQ(e.target.value)}
            placeholder={t('team.search')}
            aria-label={t('team.search')}
            className="w-full rounded-[12px] py-2 pl-9 pr-3 text-[13px]"
            style={{ background: INNER_BG, border: '1px solid rgb(var(--ink)/0.1)', color: T1, outline: 'none' }}
          />
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="px-4 py-16 text-center text-[13px]" style={{ color: T3 }}>
          {rows.length === 0 ? emptyLabel : t('team.emptyFiltered')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr>
                <th className="whitespace-nowrap px-4 py-3 text-left" style={TH}>{t('team.th.person')}</th>
                <th className="whitespace-nowrap px-4 py-3 text-left" style={TH}>{t('team.th.role')}</th>
                <th className="hidden whitespace-nowrap px-4 py-3 text-left md:table-cell" style={TH}>{t('team.th.access')}</th>
                {showLastAction && <th className="hidden whitespace-nowrap px-4 py-3 text-left lg:table-cell" style={TH}>{t('team.th.lastAction')}</th>}
                <th className="px-4 py-3" style={TH}><span className="sr-only">{t('team.th.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr
                  key={r.key}
                  onClick={r.onOpen}
                  className={r.onOpen ? 'cursor-pointer transition-colors hover:bg-[rgb(var(--ink)/0.03)]' : ''}
                >
                  <td className={`${td} max-w-[300px]`} style={cell}>
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={r.name} url={r.avatarUrl} pending={r.pending} />
                      <div className="min-w-0">
                        <span className="block truncate font-semibold" style={{ color: T1 }}>{r.name}</span>
                        <span className="block truncate text-[12.5px]" style={{ color: T2 }}>{r.sub}</span>
                        {r.extra}
                        {/* Téléphone : l'accès se replie sous le nom. */}
                        <span className="mt-1 block truncate text-[12px] md:hidden" style={{ color: T3 }}>{r.access}</span>
                      </div>
                    </div>
                  </td>
                  <td className={td} style={cell}>
                    <div className="flex flex-wrap gap-1.5">
                      {shownRoles(r.roles, DRINKS_PILLAR_LIVE).map((role) => (
                        <Tag key={role} tone={role === 'manager' || role === 'admin' ? 'manager' : 'muted'}>{t(ROLE_LABEL_KEY[role])}</Tag>
                      ))}
                      {/* Barman seul, pilier boissons en pause : la personne reste listée (pour pouvoir la retirer), sans pastille Barman. */}
                      {shownRoles(r.roles, DRINKS_PILLAR_LIVE).length === 0 && <Tag>{t('team.filter.staff')}</Tag>}
                    </div>
                  </td>
                  <td className={`${td} hidden max-w-[300px] md:table-cell`} style={{ ...cell, color: T2 }}>
                    {r.pending ? <Tag tone="wait">{t('owner.inviteWaiting')}</Tag> : <span className="text-[13px]">{r.access}</span>}
                    {r.accessNote && <div className="mt-0.5 text-[12px]" style={{ color: T3 }}>{r.accessNote}</div>}
                  </td>
                  {showLastAction && (
                    <td className={`${td} hidden whitespace-nowrap text-[13px] lg:table-cell`} style={{ ...cell, color: r.lastAction ? T2 : T3 }}>
                      {r.lastAction ?? ''}
                    </td>
                  )}
                  <td className={`${td} text-right`} style={cell} onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end gap-1.5">{r.actions}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Avatar({ name, url, pending }: { name: string; url?: string | null; pending: boolean }) {
  const initials = name.split(/[\s@.]+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="hidden h-9 w-9 flex-none items-center justify-center overflow-hidden rounded-[12px] sm:flex"
      style={{ background: INNER_BG, border: `1px solid ${F_BORDER}`, opacity: pending ? 0.6 : 1 }}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
        : <span style={{ color: T2, fontSize: 12, fontWeight: 700 }}>{initials}</span>}
    </div>
  );
}
