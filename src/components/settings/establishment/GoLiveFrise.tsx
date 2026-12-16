import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, RotateCw } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { T1, T2, T3 } from '@/components/org-ui';
import { Card, Note, INNER } from './ui';
import type { GoLiveState, GoLiveStep, GoLiveStepKey, SaleKind } from './goLive';

export type StepAction = { label: string; to?: string; onClick?: () => void } | null;

const POS = 'var(--acc-34d399)';
const AMBER = 'var(--acc-f2b23c, #f2b23c)';

const ACTION_STYLE = { border: '1px solid rgb(var(--ink)/0.12)', background: 'rgb(var(--ink)/0.04)', color: T1 } as const;

/**
 * Frise « Mise en ligne » (R2) : quatre étapes lues en base, le bouton de
 * chacune, et (club) « Publier ma page » toujours possible avant la fin.
 */
export function GoLiveFrise({
  state, scope, featuredTitle, saleKinds = [], actions, publish, hiddenHint, onRetry, retrying,
}: {
  state: GoLiveState;
  scope: 'venue' | 'organizer';
  featuredTitle: string | null;
  /** Ce qui est ouvert à la vente ou à l'inscription (étape « Vente »). */
  saleKinds?: readonly SaleKind[];
  actions: Record<GoLiveStepKey, StepAction>;
  /** Bouton « Publier ma page » (club, page cachée). */
  publish?: ReactNode;
  /** Sous-titre quand la page est cachée (club : invisible ; orga : interrupteur). */
  hiddenHint: string;
  /** Relance les lectures en échec (étapes « impossible à vérifier »). */
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const { t } = useLanguage();
  if (!state.visible) return null;
  const n = state.remaining;
  const title = state.live
    ? t('est.go.titleLive')
    : n > 0
      ? (n === 1 ? t('est.go.titleHiddenOne') : t('est.go.titleHidden')).replace('{n}', String(n))
      : state.unknown > 0
        ? t('est.go.titleUnknown')
        : t('est.go.titleReady');
  const sub = state.live
    ? n > 0
      ? (n === 1 ? t('est.go.subLiveOne') : t('est.go.subLive')).replace('{n}', String(n))
      : t('est.go.subLiveUnknown')
    : hiddenHint;

  const noteFor = (key: GoLiveStepKey, status: GoLiveStep['status']): string => {
    if (status === 'unknown') return t('est.go.note.unknown');
    if (key === 'sale' && status === 'done' && saleKinds.length > 0) return saleKinds.map((k) => t(`est.go.open.${k}`)).join(' · ');
    if (key === 'event' && status === 'done' && featuredTitle) return t('est.go.note.eventNamed').replace('{title}', featuredTitle);
    return t(`est.go.note.${key}.${status}`);
  };

  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{t('est.go.kicker')}</span>
          <p className="mt-1" style={{ color: T1, fontSize: 17, fontWeight: 650 }}>{title}</p>
          <p style={{ color: T2, fontSize: 13.5 }}>{sub}</p>
        </div>
        {publish}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {state.steps.map((s, i) => {
          const action = s.status === 'todo' ? actions[s.key] : null;
          const unknown = s.status === 'unknown';
          return (
            <div key={s.key} className="p-3.5" style={{ ...INNER, ...(s.status === 'todo' ? { borderColor: 'color-mix(in srgb, var(--acc-f2b23c, #f2b23c) 35%, transparent)' } : {}) }}>
              <div className="flex items-center gap-2" style={{ color: T1, fontWeight: 600, fontSize: 13.5 }}>
                <span
                  className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[12px] font-bold"
                  style={s.done
                    ? { background: POS, color: '#04130d' }
                    : unknown
                      ? { border: `2px solid ${T3}`, color: T3 }
                      : { border: `2px solid ${AMBER}`, color: AMBER }}
                  aria-hidden
                >
                  {s.done ? <Check className="h-3 w-3" strokeWidth={3} /> : unknown ? '?' : i + 1}
                </span>
                {t(`est.go.step.${s.key}`)}
                <span className="sr-only">{t(`est.go.${s.status}`)}</span>
              </div>
              <Note className="mt-1">{noteFor(s.key, s.status)}</Note>
              {unknown && onRetry && (
                <button type="button" onClick={onRetry} disabled={retrying} className="mt-2.5 inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-semibold disabled:opacity-60" style={ACTION_STYLE}>
                  {retrying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCw className="h-3.5 w-3.5" />}
                  {t('est.go.retry')}
                </button>
              )}
              {action && (
                action.to ? (
                  <Link to={action.to} className="mt-2.5 inline-flex rounded-[10px] px-3 py-1.5 text-[13px] font-semibold" style={ACTION_STYLE}>
                    {action.label}
                  </Link>
                ) : (
                  <button type="button" onClick={action.onClick} className="mt-2.5 inline-flex rounded-[10px] px-3 py-1.5 text-[13px] font-semibold" style={ACTION_STYLE}>
                    {action.label}
                  </button>
                )
              )}
            </div>
          );
        })}
      </div>
      {!state.live && n + state.unknown > 0 && scope === 'venue' && <Note className="mt-3">{t('est.go.noteEarly')}</Note>}
      {!state.live && n + state.unknown > 0 && scope === 'organizer' && <Note className="mt-3">{t('est.go.noteEarlyOrg')}</Note>}
    </Card>
  );
}
