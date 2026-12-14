/**
 * Rapport de contrôle d'un paquet 3D, ligne par ligne (maquette a2) : ✓ ok, ✗ bloquant (rouge), ! avertissement.
 * Mêmes codes pour le pré-contrôle de l'écran et le rapport de la base (`Vip3dCheck`). Une table sans vue assise est un
 * avertissement (plan 2.8), jamais un blocage.
 */
import type { ReactNode } from 'react';
import type { Vip3dCheck } from '@/vip/plan3d/types';
import { ddmm, type LocalCheck } from './model';
import { useP3dWords } from './words';

/** Une ligne du rapport (maquette `.chkrow`) : ✓ vert, ✗ rouge (bloquant), ! ambre (avertissement). */
function Row({ level, children, hint }: { level: 'ok' | 'warning' | 'error'; children: ReactNode; hint?: ReactNode }) {
  const glyph = level === 'ok' ? '✓' : level === 'error' ? '✗' : '!';
  const color = level === 'ok' ? 'var(--a-pos)' : level === 'error' ? 'var(--a-neg)' : 'var(--a-warn)';
  return (
    <li className="flex items-start gap-[9px] border-t py-[7px] text-[12.5px] first:border-t-0" data-level={level}>
      <span aria-hidden className="w-3.5 flex-none font-bold" style={{ color }}>{glyph}</span>
      <div className="a-t1 min-w-0">{children}{hint && <small className="a-t3 ml-1 text-[11.5px]">{hint}</small>}</div>
    </li>
  );
}

/** Ordre de la maquette : format, fichiers, tables placées, (tables hors plan), vues assises, empreinte, poids. */
const ORDER = ['format', 'files', 'tables_placed', 'tables_unknown', 'seat_missing', 'fingerprint', 'weight'];

export function CheckReport({ checks, problems = [], planTables, planDate, weights }: {
  checks: Vip3dCheck[];
  problems?: LocalCheck['problems'];
  planTables: number;
  planDate: string | null;
  /** Poids connus du navigateur (pré-contrôle) : vue de haut, plus lourde vue assise. */
  weights?: { top: number; seatMax: number } | null;
}) {
  const { t, diff, bytes, list } = useP3dWords();
  const sorted = [...checks].sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code));
  const labels = (c: Vip3dCheck) => list((c.tables ?? []).map((x) => x.label || x.id.slice(0, 8)));
  return (
    <ul className="mt-1.5 flex flex-col" style={{ borderColor: 'var(--a-border)' }}>
      {problems.map((p, i) => <Row key={`p${i}`} level="error">{t(`adm.p3d.check.problem.${p.code}`, { at: p.at ?? '' })}</Row>)}
      {sorted.map((c) => {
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
            // Sans table hors du plan, la ligne « tables du plan » suffit (maquette).
            return c.level === 'ok'
              ? null
              : <Row key={c.code} level="error">{t(`${k}.error`, { list: list(c.keys ?? []) })}</Row>;
          case 'fingerprint':
            if (c.level === 'ok') return <Row key={c.code} level="ok">{t(`${k}.ok`, { date: ddmm(planDate, true) })}</Row>;
            return (
              <Row key={c.code} level="error" hint={c.changed_since_request?.changed ? t(`${k}.diff`, { diff: diff(c.changed_since_request) }) : undefined}>
                {t(`${k}.error`)}
              </Row>
            );
          case 'seat_missing':
            // Une ligne par table sans vue assise, comme la maquette ; rien quand toutes l'ont.
            if (c.level === 'ok') return null;
            return (c.tables ?? []).map((x) => (
              <Row key={`${c.code}:${x.id}`} level="warning" hint={t(`${k}.hint`)}>{t(`${k}.warning`, { list: x.label || x.id.slice(0, 8) })}</Row>
            ));
          case 'weight':
            if (c.level === 'ok' && weights) {
              return <Row key={c.code} level="ok">{t(`${k}.okDetail`, { top: bytes(weights.top), seat: bytes(weights.seatMax), size: bytes(c.bytes_total) })}</Row>;
            }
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
