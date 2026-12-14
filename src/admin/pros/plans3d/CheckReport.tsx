/**
 * Rapport de contrôle d'un paquet 3D, ligne par ligne (maquette a2) : ✓ ok, ✗ bloquant (rouge), ! avertissement.
 * Mêmes codes pour le pré-contrôle de l'écran et le rapport de la base (`Vip3dCheck`). Une table sans vue assise est un
 * avertissement (plan 2.8), jamais un blocage.
 */
import type { ReactNode } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { fmtDate } from '@/lib/adminFormat';
import type { Vip3dCheck } from '@/vip/plan3d/types';
import type { LocalCheck } from './model';
import { useP3dWords } from './words';

function Row({ level, children, hint }: { level: 'ok' | 'warning' | 'error'; children: ReactNode; hint?: ReactNode }) {
  const Icon = level === 'ok' ? Check : level === 'error' ? X : AlertTriangle;
  const color = level === 'ok' ? 'var(--a-pos)' : level === 'error' ? 'var(--a-neg)' : 'var(--a-warn)';
  return (
    <li className="flex items-start gap-2.5 border-b py-2 text-[13px] last:border-b-0" data-level={level}>
      <Icon aria-hidden className="mt-[3px] h-3.5 w-3.5 flex-none" style={{ color }} />
      <div className="a-t1 min-w-0">{children}{hint && <span className="a-t3 ml-1.5 text-[12px]">{hint}</span>}</div>
    </li>
  );
}

export function CheckReport({ checks, problems = [], planTables, planDate }: {
  checks: Vip3dCheck[];
  problems?: LocalCheck['problems'];
  planTables: number;
  planDate: string | null;
}) {
  const { t, lang, diff, bytes, list } = useP3dWords();
  const labels = (c: Vip3dCheck) => list((c.tables ?? []).map((x) => x.label || x.id.slice(0, 8)));
  return (
    <ul className="mt-1.5 flex flex-col">
      {problems.map((p, i) => <Row key={`p${i}`} level="error">{t(`adm.p3d.check.problem.${p.code}`, { at: p.at ?? '' })}</Row>)}
      {checks.map((c) => {
        const k = `adm.p3d.check.${c.code}`;
        switch (c.code) {
          case 'format':
            return <Row key={c.code} level={c.level}>{t(`${k}.${c.level === 'ok' ? 'ok' : 'error'}`)}</Row>;
          case 'files':
            return c.level === 'ok'
              ? <Row key={c.code} level="ok">{t(`${k}.ok`)}</Row>
              : <Row key={c.code} level="error" hint={list(c.missing ?? [])}>{t(`${k}.error`, { n: c.missing?.length ?? 0 })}</Row>;
          case 'tables_placed':
            return c.level === 'ok'
              ? <Row key={c.code} level="ok" hint={t(`${k}.hint`)}>{t(`${k}.ok`, { n: planTables })}</Row>
              : <Row key={c.code} level="error">{t(`${k}.error`, { list: labels(c) })}</Row>;
          case 'tables_unknown':
            return c.level === 'ok'
              ? <Row key={c.code} level="ok">{t(`${k}.ok`)}</Row>
              : <Row key={c.code} level="error">{t(`${k}.error`, { list: list(c.keys ?? []) })}</Row>;
          case 'fingerprint':
            if (c.level === 'ok') return <Row key={c.code} level="ok">{t(`${k}.ok`, { date: fmtDate(planDate, lang, 'datetime') })}</Row>;
            return (
              <Row key={c.code} level="error" hint={c.changed_since_request?.changed ? t(`${k}.diff`, { diff: diff(c.changed_since_request) }) : undefined}>
                {t(`${k}.error`)}
              </Row>
            );
          case 'seat_missing':
            return c.level === 'ok'
              ? <Row key={c.code} level="ok">{t(`${k}.ok`)}</Row>
              : <Row key={c.code} level="warning" hint={t(`${k}.hint`)}>{t(`${k}.warning`, { list: labels(c) })}</Row>;
          case 'weight':
            return c.level === 'ok'
              ? <Row key={c.code} level="ok">{t(`${k}.ok`, { size: bytes(c.bytes_total) })}</Row>
              : (
                <Row key={c.code} level="warning">
                  {t(`${k}.warning`, { list: list((c.files ?? []).map((f) => `${f.name} (${bytes(f.bytes)})`)), size: bytes(c.bytes_total) })}
                </Row>
              );
          default:
            return null;
        }
      })}
    </ul>
  );
}
