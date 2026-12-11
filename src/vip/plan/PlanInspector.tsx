/**
 * Colonne de droite du Plan de salle : ce qu'on règle sur la sélection (maquette : « Table » — numéro, forme,
 * catégorie, places / prix / acompte, dupliquer, supprimer). Une table, plusieurs objets (catégorie commune,
 * renumérotation en suite, alignement, espacement), un mur (épaisseur, points), un élément (type, texte, rotation,
 * taille), une étiquette (texte, taille, rotation).
 */
import { useEffect, useState, type ReactNode } from 'react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical,
  AlignHorizontalSpaceAround, AlignVerticalSpaceAround, Copy, Lock, RotateCcw, RotateCw, Trash2, Waypoints, X,
} from 'lucide-react';
import { isRoundShape, tableNumber } from '../lib/plan';
import type { PlanElement, PlanElementKind, PlanLabel, PlanTable, PlanWall, VipCategory } from '../lib/types';
import type { VipEventOption } from '../lib/hooks';
import {
  findItem, isNumberTaken, recategorizePatch, renumberPatch, rotateItem, setShapePatch, updateElement, updateLabel, updateTables,
  updateWall, ELEMENT_KINDS, type EditorDoc, type Selection,
} from './doc';
import type { AlignMode } from './geometry';
import type { HeldReservation } from './checks';
import { Btn, Chip, Field, Panel, SecLabel, TextInput, Toggle } from './ui';
import { categoryLine, INK, useT, BORDER } from './format';

export interface PlanInspectorProps {
  doc: EditorDoc;
  selection: Selection;
  categories: VipCategory[];
  held: Map<string, HeldReservation[]>;
  fullEditing: boolean;
  tableWord: string;
  /** Soirées où l'on peut bloquer une table (vip_set_table_block). */
  blockEvents: VipEventOption[];
  blockEventId: string | null;
  onBlockEvent: (id: string) => void;
  blockedIds: Set<string>;
  blockReasons: Map<string, string | null>;
  /** Tables déjà enregistrées (une table neuve se bloque après l'enregistrement). */
  savedIds: Set<string>;
  onChange: (doc: EditorDoc, mergeKey?: string) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: 'h' | 'v' | 'line') => void;
  onRenumber: (start: number, prefix: string) => void;
  onBlock: (tableId: string, blocked: boolean) => void;
  onClose: () => void;
  money: (n: number) => string;
  formatDate: (iso: string) => string;
}

export function PlanInspector(p: PlanInspectorProps) {
  const { t } = useT();
  const { selection, doc } = p;
  if (selection.length === 0) return <p className="px-2 py-10 text-center text-[13px]" style={{ color: INK(0.45) }}>{t('vip.plan.insp.empty')}</p>;
  const close = (
    <button type="button" onClick={p.onClose} aria-label={t('vip.plan.insp.close')} className="float-right -mr-1 -mt-1 rounded-full p-1" style={{ color: INK(0.45) }}>
      <X className="h-4 w-4" />
    </button>
  );
  if (selection.length > 1) return <MultiInspector {...p} close={close} />;
  const ref = selection[0];
  const item = findItem(doc.plan, ref);
  if (!item) return null;
  if (ref.kind === 'table') return <TableInspector {...p} table={item as PlanTable} close={close} />;
  if (ref.kind === 'wall') return <WallInspector {...p} wall={item as PlanWall} close={close} />;
  if (ref.kind === 'element') return <ElementInspector {...p} el={item as PlanElement} close={close} />;
  return <LabelInspector {...p} label={item as PlanLabel} close={close} />;
}

function Actions({ p }: { p: PlanInspectorProps }) {
  const { t } = useT();
  return (
    <div className="mt-4 grid grid-cols-2 gap-2">
      <Btn onClick={p.onDuplicate}><Copy className="h-4 w-4" />{t('vip.plan.insp.duplicate')}</Btn>
      <Btn tone="danger" onClick={p.onDelete}><Trash2 className="h-4 w-4" />{t('vip.plan.insp.delete')}</Btn>
    </div>
  );
}

function RotationField({ value, onChange, mergeKey }: { value: number; onChange: (v: number, key?: string) => void; mergeKey: string }) {
  const { t } = useT();
  return (
    <Field label={t('vip.plan.insp.rotation')} hint={t('vip.plan.insp.rotationHint')}>
      <div className="flex items-center gap-2">
        <Btn size="sm" aria-label={t('vip.plan.insp.rotateLeft')} onClick={() => onChange(value - 15)}><RotateCcw className="h-3.5 w-3.5" /></Btn>
        <input type="range" min={-180} max={180} value={Math.round(value)} aria-label={t('vip.plan.insp.rotation')}
          onChange={(e) => onChange(Number(e.target.value), mergeKey)} className="min-w-0 flex-1 accent-[#E8192C]" />
        <Btn size="sm" aria-label={t('vip.plan.insp.rotateRight')} onClick={() => onChange(value + 15)}><RotateCw className="h-3.5 w-3.5" /></Btn>
        <span className="w-11 text-right text-[12.5px] tabular-nums" style={{ color: INK(0.75) }}>{Math.round(value)}°</span>
      </div>
    </Field>
  );
}

/** Champ texte qui n'écrit qu'une valeur valide ; « Entrée » ou sortie du champ valide, « Échap » revient. */
function CommitInput({ value, onCommit, validate, autoFocus, ariaLabel, maxLength = 12 }: {
  value: string; onCommit: (v: string) => void; validate?: (v: string) => string | null; autoFocus?: boolean; ariaLabel: string; maxLength?: number;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  const error = validate ? validate(draft) : null;
  const commit = () => { if (!error && draft.trim() && draft !== value) onCommit(draft.trim()); else if (error || !draft.trim()) setDraft(value); };
  return (
    <>
      <TextInput value={draft} autoFocus={autoFocus} aria-label={ariaLabel} maxLength={maxLength} invalid={!!error}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); } if (e.key === 'Escape') { setDraft(value); (e.target as HTMLInputElement).blur(); } }} />
      {error && <span className="mt-1 block text-[12px]" style={{ color: 'var(--acc-ff5c63)' }}>{error}</span>}
    </>
  );
}

function TableInspector(p: PlanInspectorProps & { table: PlanTable; close: ReactNode }) {
  const { t } = useT();
  const tb = p.table;
  const num = tableNumber(tb);
  const cat = p.categories.find((c) => c.zone_id === tb.zoneId) ?? null;
  const held = p.held.get(tb.id) ?? [];
  const round = isRoundShape(tb.shape);
  const size = Math.max(tb.width, tb.height);
  const set = (patch: Partial<PlanTable>, key?: string) => p.onChange(updateTables(p.doc, [tb.id], () => patch), key);
  const blockedTonight = p.blockedIds.has(tb.id);
  return (
    <div>
      {p.close}
      <SecLabel>{t('vip.plan.insp.table')}</SecLabel>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('vip.plan.insp.number')}>
          <CommitInput key={tb.id} value={num} ariaLabel={t('vip.plan.insp.number')} autoFocus={false}
            validate={(v) => (!v.trim() ? t('vip.plan.insp.numberEmpty') : isNumberTaken(p.doc.plan, v, tb.id) ? t('vip.plan.insp.numberTaken', { n: v.trim() }) : null)}
            onCommit={(v) => set(renumberPatch(tb, v, p.tableWord))} />
        </Field>
        <Field label={t('vip.plan.shape')}>
          <div className="flex gap-1.5">
            <Chip on={round} onClick={() => set(setShapePatch(tb, 'round'))}>{t('vip.plan.shape.round')}</Chip>
            <Chip on={!round} onClick={() => set(setShapePatch(tb, 'square'))}>{t('vip.plan.shape.square')}</Chip>
          </div>
        </Field>
      </div>
      <Field label={t('vip.plan.insp.category')}>
        <div className="flex flex-wrap gap-1.5">
          {p.categories.map((c) => <Chip key={c.zone_id} on={c.zone_id === tb.zoneId} color={c.color} onClick={() => set(recategorizePatch(tb, c))}>{c.name}</Chip>)}
        </div>
        {!cat && <span className="mt-1.5 block text-[12px]" style={{ color: 'var(--acc-fbbf24)' }}>{t('vip.plan.insp.noCategory')}</span>}
      </Field>
      {cat && (
        <Panel className="mt-3 space-y-1.5 text-[13.5px]">
          <Row label={t('vip.plan.insp.seats')} value={String(tb.capacity ?? cat.capacity ?? '—')} />
          {cat.price != null && <Row label={t('vip.plan.insp.price')} value={p.money(cat.price)} />}
          <Row label={t('vip.plan.insp.payment')} value={categoryLine(cat, t, p.money).split(' · ').slice(-1)[0]} />
        </Panel>
      )}
      {p.fullEditing && (
        <Field label={t('vip.plan.insp.size')}>
          <input type="range" min={12} max={60} value={Math.round(size)} aria-label={t('vip.plan.insp.size')} className="w-full accent-[#E8192C]"
            onChange={(e) => {
              const s = Number(e.target.value); const cx = tb.x + tb.width / 2; const cy = tb.y + tb.height / 2;
              const w = round ? s : Math.round((tb.width / size) * s * 100) / 100; const h = round ? s : Math.round((tb.height / size) * s * 100) / 100;
              set({ width: w, height: h, x: Math.round((cx - w / 2) * 100) / 100, y: Math.round((cy - h / 2) * 100) / 100 }, `size:${tb.id}`);
            }} />
        </Field>
      )}
      {!round && p.fullEditing && <RotationField value={tb.rotation ?? 0} mergeKey={`rot:${tb.id}`} onChange={(v, key) => p.onChange(rotateItem(p.doc, { kind: 'table', id: tb.id }, v), key)} />}

      {held.length > 0 && (
        <div className="mt-3 rounded-[12px] px-3 py-2.5 text-[12.5px]" style={{ background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.35)', color: INK(0.85) }}>
          {t('vip.plan.insp.heldBy', { name: held[0].guestName ?? '—', event: held[0].eventTitle ?? '', date: held[0].eventStart ? p.formatDate(held[0].eventStart) : '' })}
          {held.length > 1 && ` ${t(held.length === 2 ? 'vip.plan.insp.heldMoreOne' : 'vip.plan.insp.heldMore', { n: held.length - 1 })}`}
        </div>
      )}

      <SecLabel>{t('vip.plan.insp.availability')}</SecLabel>
      <div className="flex items-center justify-between gap-3 py-1">
        <div className="min-w-0">
          <div className="text-[13.5px]" style={{ color: INK(0.9) }}>{t('vip.plan.insp.outOfService')}</div>
          <div className="text-[12px]" style={{ color: INK(0.5) }}>{t('vip.plan.insp.outOfServiceHint')}</div>
        </div>
        <Toggle on={!!tb.blocked} label={t('vip.plan.insp.outOfService')} onChange={(v) => set({ blocked: v || undefined, blockedReason: v ? tb.blockedReason : undefined })} />
      </div>
      {p.blockEvents.length > 0 && (
        <div className="mt-2 rounded-[12px] p-3" style={{ border: `1px solid ${BORDER}` }}>
          <div className="text-[13.5px]" style={{ color: INK(0.9) }}>{t('vip.plan.insp.blockNight')}</div>
          {p.blockEvents.length > 1 && (
            <select value={p.blockEventId ?? ''} onChange={(e) => p.onBlockEvent(e.target.value)} aria-label={t('vip.plan.insp.blockEvent')}
              className="mt-2 h-9 w-full rounded-[10px] px-2 text-[13px]" style={{ background: INK(0.04), color: INK(0.92), border: `1px solid ${INK(0.1)}` }}>
              {p.blockEvents.map((e) => <option key={e.id} value={e.id}>{e.title} · {p.formatDate(e.startAt)}</option>)}
            </select>
          )}
          {!p.savedIds.has(tb.id) ? (
            <p className="mt-2 text-[12px]" style={{ color: INK(0.5) }}>{t('vip.plan.insp.blockSaveFirst')}</p>
          ) : blockedTonight ? (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12.5px]" style={{ color: INK(0.75) }}><Lock className="h-3.5 w-3.5" />{p.blockReasons.get(tb.id) || t('vip.plan.insp.blocked')}</span>
              <Btn size="sm" onClick={() => p.onBlock(tb.id, false)}>{t('vip.plan.insp.unblock')}</Btn>
            </div>
          ) : (
            <Btn size="sm" tone="ghost" className="mt-2 w-full" onClick={() => p.onBlock(tb.id, true)}><Lock className="h-3.5 w-3.5" />{t('vip.plan.insp.block')}</Btn>
          )}
        </div>
      )}
      <Actions p={p} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span style={{ color: INK(0.7) }}>{label}</span>
      <b className="font-semibold" style={{ color: INK(0.95) }}>{value}</b>
    </div>
  );
}

function MultiInspector(p: PlanInspectorProps & { close: ReactNode }) {
  const { t } = useT();
  const tableIds = p.selection.filter((r) => r.kind === 'table').map((r) => r.id);
  const tables = p.doc.plan.tables.filter((x) => tableIds.includes(x.id));
  const [start, setStart] = useState('1');
  const [prefix, setPrefix] = useState('');
  const zones = new Set(tables.map((x) => x.zoneId));
  const aligns: { mode: AlignMode; icon: ReactNode; key: string }[] = [
    { mode: 'left', icon: <AlignStartVertical className="h-4 w-4" />, key: 'left' },
    { mode: 'hcenter', icon: <AlignCenterVertical className="h-4 w-4" />, key: 'hcenter' },
    { mode: 'right', icon: <AlignEndVertical className="h-4 w-4" />, key: 'right' },
    { mode: 'top', icon: <AlignStartHorizontal className="h-4 w-4" />, key: 'top' },
    { mode: 'vcenter', icon: <AlignCenterHorizontal className="h-4 w-4" />, key: 'vcenter' },
    { mode: 'bottom', icon: <AlignEndHorizontal className="h-4 w-4" />, key: 'bottom' },
  ];
  return (
    <div>
      {p.close}
      <SecLabel>{t('vip.plan.insp.multi', { n: p.selection.length })}</SecLabel>
      {tables.length > 0 && (
        <>
          <Field label={t('vip.plan.insp.categoryAll', { n: tables.length })}>
            <div className="flex flex-wrap gap-1.5">
              {p.categories.map((c) => (
                <Chip key={c.zone_id} color={c.color} on={zones.size === 1 && zones.has(c.zone_id)}
                  onClick={() => p.onChange(updateTables(p.doc, tableIds, (x) => recategorizePatch(x, c)))}>{c.name}</Chip>
              ))}
            </div>
          </Field>
          <Field label={t('vip.plan.shape')}>
            <div className="flex gap-1.5">
              <Chip onClick={() => p.onChange(updateTables(p.doc, tableIds, (x) => setShapePatch(x, 'round')))}>{t('vip.plan.shape.round')}</Chip>
              <Chip onClick={() => p.onChange(updateTables(p.doc, tableIds, (x) => setShapePatch(x, 'square')))}>{t('vip.plan.shape.square')}</Chip>
            </div>
          </Field>
          {p.fullEditing && (
            <Field label={t('vip.plan.insp.sizeAll')}>
              <input type="range" min={12} max={60} aria-label={t('vip.plan.insp.sizeAll')} className="w-full accent-[#E8192C]"
                value={Math.round(Math.max(...tables.map((x) => Math.max(x.width, x.height))))}
                onChange={(e) => {
                  const s = Number(e.target.value);
                  p.onChange(updateTables(p.doc, tableIds, (x) => {
                    const m = Math.max(x.width, x.height) || 1; const w = Math.round((x.width / m) * s * 100) / 100; const hh = Math.round((x.height / m) * s * 100) / 100;
                    return { width: w, height: hh, x: Math.round((x.x + x.width / 2 - w / 2) * 100) / 100, y: Math.round((x.y + x.height / 2 - hh / 2) * 100) / 100 };
                  }), 'size-multi');
                }} />
            </Field>
          )}
          <Field label={t('vip.plan.insp.renumber')} hint={t('vip.plan.insp.renumberHint')}>
            <div className="flex items-center gap-2">
              <TextInput value={prefix} maxLength={3} aria-label={t('vip.plan.series.prefix')} placeholder={t('vip.plan.series.prefixShort')} className="!w-16 text-center"
                onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
              <TextInput value={start} inputMode="numeric" aria-label={t('vip.plan.insp.renumberFrom')} className="!w-20 text-center"
                onChange={(e) => setStart(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              <Btn size="sm" disabled={!start} onClick={() => p.onRenumber(Number(start) || 1, prefix)}>{t('vip.plan.insp.renumberGo')}</Btn>
            </div>
          </Field>
        </>
      )}
      {p.fullEditing && (
        <>
          <SecLabel>{t('vip.plan.insp.align')}</SecLabel>
          <div className="grid grid-cols-6 gap-1">
            {aligns.map((a) => (
              <Btn key={a.key} size="sm" title={t(`vip.plan.align.${a.key}`)} aria-label={t(`vip.plan.align.${a.key}`)} onClick={() => p.onAlign(a.mode)}>{a.icon}</Btn>
            ))}
          </div>
          <SecLabel>{t('vip.plan.insp.spacing')}</SecLabel>
          <div className="grid grid-cols-3 gap-1.5">
            <Btn size="sm" disabled={p.selection.length < 3} onClick={() => p.onDistribute('h')}><AlignHorizontalSpaceAround className="h-4 w-4" />{t('vip.plan.dist.h')}</Btn>
            <Btn size="sm" disabled={p.selection.length < 3} onClick={() => p.onDistribute('v')}><AlignVerticalSpaceAround className="h-4 w-4" />{t('vip.plan.dist.v')}</Btn>
            <Btn size="sm" disabled={p.selection.length < 3} onClick={() => p.onDistribute('line')}><Waypoints className="h-4 w-4" />{t('vip.plan.dist.line')}</Btn>
          </div>
          <p className="mt-1.5 text-[12px]" style={{ color: INK(0.45) }}>{t('vip.plan.insp.spacingHint')}</p>
        </>
      )}
      <Actions p={p} />
    </div>
  );
}

function WallInspector(p: PlanInspectorProps & { wall: PlanWall; close: ReactNode }) {
  const { t } = useT();
  const w = p.wall;
  return (
    <div>
      {p.close}
      <SecLabel>{t('vip.plan.insp.wall')}</SecLabel>
      <Field label={t('vip.plan.insp.thickness')}>
        <div className="flex gap-1.5">
          {[2, 3, 5, 8].map((v) => <Chip key={v} on={(w.thickness ?? 3) === v} onClick={() => p.onChange(updateWall(p.doc, w.id, () => ({ thickness: v })))}>{t(`vip.plan.thick.${v}`)}</Chip>)}
        </div>
      </Field>
      <p className="mt-3 text-[12.5px] leading-snug" style={{ color: INK(0.6) }}>{t('vip.plan.insp.wallHint', { n: w.points.length })}</p>
      <Actions p={p} />
    </div>
  );
}

function ElementInspector(p: PlanInspectorProps & { el: PlanElement; close: ReactNode }) {
  const { t } = useT();
  const el = p.el;
  const set = (patch: Partial<PlanElement>, key?: string) => p.onChange(updateElement(p.doc, el.id, () => patch), key);
  return (
    <div>
      {p.close}
      <SecLabel>{t('vip.plan.insp.element')}</SecLabel>
      <Field label={t('vip.plan.insp.kind')}>
        <div className="flex flex-wrap gap-1.5">
          {ELEMENT_KINDS.map((k) => (
            <Chip key={k} on={el.kind === k} onClick={() => set({ kind: k as PlanElementKind, label: el.label && el.label !== t(`vip.plan.el.${el.kind}`) ? el.label : t(`vip.plan.el.${k}`) })}>{t(`vip.plan.el.${k}`)}</Chip>
          ))}
        </div>
      </Field>
      <Field label={t('vip.plan.insp.text')}>
        <TextInput value={el.label ?? ''} maxLength={24} aria-label={t('vip.plan.insp.text')} onChange={(e) => set({ label: e.target.value }, `text:${el.id}`)} />
      </Field>
      <RotationField value={el.rotation ?? 0} mergeKey={`rot:${el.id}`} onChange={(v, key) => p.onChange(rotateItem(p.doc, { kind: 'element', id: el.id }, v), key)} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('vip.plan.insp.width')}>
          <TextInput inputMode="numeric" value={Math.round(el.width)} aria-label={t('vip.plan.insp.width')}
            onChange={(e) => { const v = Math.max(6, Math.min(600, Number(e.target.value.replace(/\D/g, '')) || 6)); set({ width: v, x: Math.round((el.x + el.width / 2 - v / 2) * 100) / 100 }, `w:${el.id}`); }} />
        </Field>
        <Field label={t('vip.plan.insp.height')}>
          <TextInput inputMode="numeric" value={Math.round(el.height)} aria-label={t('vip.plan.insp.height')}
            onChange={(e) => { const v = Math.max(6, Math.min(600, Number(e.target.value.replace(/\D/g, '')) || 6)); set({ height: v, y: Math.round((el.y + el.height / 2 - v / 2) * 100) / 100 }, `h:${el.id}`); }} />
        </Field>
      </div>
      <Actions p={p} />
    </div>
  );
}

function LabelInspector(p: PlanInspectorProps & { label: PlanLabel; close: ReactNode }) {
  const { t } = useT();
  const l = p.label;
  const set = (patch: Partial<PlanLabel>, key?: string) => p.onChange(updateLabel(p.doc, l.id, () => patch), key);
  return (
    <div>
      {p.close}
      <SecLabel>{t('vip.plan.insp.label')}</SecLabel>
      <Field label={t('vip.plan.insp.text')}>
        <TextInput autoFocus value={l.text} maxLength={30} aria-label={t('vip.plan.insp.text')} onChange={(e) => set({ text: e.target.value || ' ' }, `text:${l.id}`)} />
      </Field>
      <Field label={t('vip.plan.insp.textSize')}>
        <div className="flex gap-1.5">
          {[{ v: 8, k: 's' }, { v: 11, k: 'm' }, { v: 16, k: 'l' }, { v: 22, k: 'xl' }].map(({ v, k }) => (
            <Chip key={k} on={(l.size ?? 11) === v} onClick={() => set({ size: v })}>{t(`vip.plan.textSize.${k}`)}</Chip>
          ))}
        </div>
      </Field>
      <RotationField value={l.rotation ?? 0} mergeKey={`rot:${l.id}`} onChange={(v, key) => p.onChange(rotateItem(p.doc, { kind: 'label', id: l.id }, v), key)} />
      <Actions p={p} />
    </div>
  );
}
