/**
 * Plan 2D EN LECTURE de la refonte VIP — le même dessin dans la Console (Vue d'ensemble, Réservations, Ce soir) et
 * dans l'app du serveur. Plan v1 ou v2 (toPlanV2), états de src/vip/lib/states.ts (couleur = catégorie, remplissage =
 * état : une table prise est pleine à la couleur de sa catégorie), pastille rouge, noms au besoin,
 * mode « choisir une table » (les tables qui conviennent sont entourées, les autres s'effacent), zoom et glisser au
 * doigt (un doigt glisse, deux doigts zooment) et à la souris (molette, glisser). Toujours dessiné sur fond sombre
 * (îlot sombre, comme la maquette) dans les deux thèmes.
 * L'ÉDITEUR du plan (session vip-plan) est un autre composant ; il réutilise toPlanV2 et les couleurs.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { elementLabelSize, isRoundShape, planBounds, tableCenter, tableNumber, toPlanV2 } from '../lib/plan';
import { CLIENT_TAKEN_LOOK, isExtraTableOf, isLiveReservation, reservationNeedsAttention, reservationAtTable, tableColors, tableState, VIP_STATE_COLORS, type TableState } from '../lib/states';
import type { PlanTable, PlanV2, VipOrder, VipRequest, VipReservation } from '../lib/types';

export interface VipFloorPlanCategory {
  zone_id: string;
  color: string;
  name?: string;
}

export interface VipFloorPlanProps {
  /** Layout brut (v1 ou v2) de venue_floor_plans, ou un plan déjà converti. */
  layout: unknown;
  categories?: VipFloorPlanCategory[];
  reservations?: VipReservation[];
  orders?: Pick<VipOrder, 'reservation_id' | 'status'>[];
  requests?: Pick<VipRequest, 'reservation_id' | 'status'>[];
  /** Tables bloquées pour la soirée (vip_table_blocks). */
  blockedIds?: Iterable<string>;
  /**
   * Tables prises vues d'un CLIENT (page publique : il n'a pas les réservations) : dessinées « prise » en blanc éteint
   * (CLIENT_TAKEN_LOOK, jamais la couleur de la catégorie : décision D12), jamais cliquables.
   */
  takenIds?: Iterable<string>;
  /**
   * Mode « choisir » : tables cliquables sans être entourées (autre catégorie à proposer, table trop petite à expliquer),
   * à demi estompées au lieu d'être effacées.
   */
  pickableIds?: Iterable<string>;
  /** Afficher le nom du client sous chaque table tenue (« Voir les noms »). */
  showNames?: boolean;
  /** Mode « choisir une table » : les tables de `highlightIds` sont entourées, les autres s'effacent. */
  mode?: 'view' | 'pick';
  highlightIds?: Iterable<string>;
  selectedId?: string | null;
  onTableClick?: (table: PlanTable, state: TableState) => void;
  /** Ne recadrer que sur une catégorie (raccourcis « Floor », « VIP »… de l'app du serveur). */
  focusZoneId?: string | null;
  /** Recadrer sur plusieurs catégories (« Mes tables » du serveur) ; s'ajoute à `focusZoneId`. Vide = toute la salle. */
  focusZoneIds?: Iterable<string> | null;
  backgroundUrl?: string | null;
  showBackground?: boolean;
  interactive?: boolean;
  /** Hauteur CSS du cadre (défaut : 100 % du parent). */
  height?: number | string;
  className?: string;
  /** Contenu posé par-dessus (légende, boutons « Voir les noms »…). */
  overlay?: ReactNode;
}

interface View { x: number; y: number; w: number; h: number }

const MIN_ZOOM_W = 40;

function fitView(plan: PlanV2, focusZones: ReadonlySet<string>, aspect: number): View {
  const focused = focusZones.size > 0;
  const scoped = focused ? { ...plan, tables: plan.tables.filter((t) => !!t.zoneId && focusZones.has(t.zoneId)), walls: [], elements: [], labels: [] } : plan;
  // Aucune table dans les catégories visées : toute la salle plutôt qu'un cadre vide.
  const b = planBounds(scoped.tables.length || !focused ? scoped : plan, 24);
  // On garde les proportions du cadre : la boîte s'élargit dans le sens qui manque.
  let { x, y, width: w, height: h } = b;
  if (w / h > aspect) { const nh = w / aspect; y -= (nh - h) / 2; h = nh; } else { const nw = h * aspect; x -= (nw - w) / 2; w = nw; }
  return { x, y, w, h };
}

const ELEMENT_FILLED = new Set(['dj', 'stage']);
/** Rayon de l'anneau blanc « arrivé », en fraction du rayon de la table. */
const HALO_R = 1.26;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}


export function VipFloorPlan({
  layout, categories = [], reservations = [], orders = [], requests = [], blockedIds, takenIds, pickableIds, showNames = false,
  mode = 'view', highlightIds, selectedId = null, onTableClick, focusZoneId = null, focusZoneIds = null, backgroundUrl = null,
  showBackground = false, interactive = true, height = '100%', className = '', overlay,
}: VipFloorPlanProps) {
  const { t } = useLanguage();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const plan = useMemo(() => toPlanV2(layout), [layout]);
  const reducedMotion = useMemo(prefersReducedMotion, []);
  const focusKey = [...new Set([...(focusZoneIds ?? []), ...(focusZoneId ? [focusZoneId] : [])])].sort().join(',');
  const focusZones = useMemo(() => new Set(focusKey ? focusKey.split(',') : []), [focusKey]);
  const colorOf = useMemo(() => new Map(categories.map((c) => [c.zone_id, c.color])), [categories]);
  const blocked = useMemo(() => new Set(blockedIds ?? []), [blockedIds]);
  const highlight = useMemo(() => new Set(highlightIds ?? []), [highlightIds]);
  const taken = useMemo(() => new Set(takenIds ?? []), [takenIds]);
  const pickable = useMemo(() => new Set(pickableIds ?? []), [pickableIds]);
  const ctx = useMemo(() => ({ reservations, blockedIds: blocked }), [reservations, blocked]);
  const links = useMemo(() => {
    const byId = new Map(plan.tables.map((tb) => [tb.id, tb]));
    const out: { key: string; a: { x: number; y: number }; b: { x: number; y: number }; color: string }[] = [];
    for (const r of reservations) {
      const main = r.assigned_table_id ? byId.get(r.assigned_table_id) : undefined;
      if (!main || !r.extra_table_ids?.length || !isLiveReservation(r)) continue;
      // Le trait qui relie une table voisine prend la couleur de la catégorie de la table principale, comme elle.
      const color = colorOf.get(main.zoneId ?? '') ?? main.zoneColor ?? '#A1A1AA';
      for (const id of r.extra_table_ids) {
        const other = byId.get(id);
        if (other) out.push({ key: `${r.id}:${id}`, a: tableCenter(main), b: tableCenter(other), color });
      }
    }
    return out;
  }, [plan, reservations, colorOf]);

  const frame = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.5);
  const [view, setView] = useState<View>(() => fitView(plan, focusZones, 1.5));
  const fittedFor = useRef<string>('');

  // Le cadre change de taille → on garde le même centre, on adapte les proportions.
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height: hgt } = entry.contentRect;
      if (width > 0 && hgt > 0) setAspect(width / hgt);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Recadrage quand le plan, la catégorie ciblée ou les proportions changent (pas à chaque relecture des données).
  const fitKey = `${plan.tables.length}:${plan.walls.length}:${focusKey}:${aspect.toFixed(2)}`;
  useEffect(() => {
    if (fittedFor.current === fitKey) return;
    fittedFor.current = fitKey;
    setView(fitView(plan, focusZones, aspect));
  }, [fitKey, plan, focusZones, aspect]);

  // ── Zoom et glisser ───────────────────────────────────────────────────────────────────────────
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; startView: View; startDist: number; startMid: { x: number; y: number } } | null>(null);

  const toCanvas = useCallback((clientX: number, clientY: number, v: View) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: v.x + ((clientX - r.left) / r.width) * v.w, y: v.y + ((clientY - r.top) / r.height) * v.h };
  }, []);

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    setView((v) => {
      const r = frame.current?.getBoundingClientRect();
      const px = r && clientX !== undefined ? (clientX - r.left) / r.width : 0.5;
      const py = r && clientY !== undefined ? (clientY - r.top) / r.height : 0.5;
      const maxW = Math.max(plan.canvas.width, planBounds(plan).width) * 3;
      const w = Math.min(maxW, Math.max(MIN_ZOOM_W, v.w / factor));
      const h = (w / v.w) * v.h;
      return { x: v.x + (v.w - w) * px, y: v.y + (v.h - h) * py, w, h };
    });
  }, [plan]);

  useEffect(() => {
    const el = frame.current;
    if (!el || !interactive) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [interactive, zoomAt]);

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const mid = pts.length === 2 ? { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 } : { x: e.clientX, y: e.clientY };
    gesture.current = { moved: gesture.current?.moved ?? false, startView: view, startDist: pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0, startMid: mid };
  };
  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!interactive || !pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const r = frame.current!.getBoundingClientRect();
    const pts = [...pointers.current.values()];
    if (pts.length === 1) {
      const dx = e.clientX - g.startMid.x;
      const dy = e.clientY - g.startMid.y;
      if (!g.moved && Math.hypot(dx, dy) < 5) return;
      if (!g.moved) (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
      g.moved = true;
      setView({ ...g.startView, x: g.startView.x - (dx / r.width) * g.startView.w, y: g.startView.y - (dy / r.height) * g.startView.h });
    } else if (pts.length === 2 && g.startDist > 0) {
      g.moved = true;
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const factor = dist / g.startDist;
      const sv = g.startView;
      const w = Math.max(MIN_ZOOM_W, sv.w / factor);
      const h = (w / sv.w) * sv.h;
      const px = (g.startMid.x - r.left) / r.width;
      const py = (g.startMid.y - r.top) / r.height;
      setView({ x: sv.x + (sv.w - w) * px, y: sv.y + (sv.h - h) * py, w, h });
    }
  };
  const endPointer = (e: RPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) setTimeout(() => { gesture.current = null; }, 0);
    else if (gesture.current) {
      const [p] = [...pointers.current.values()];
      gesture.current = { ...gesture.current, startView: view, startDist: 0, startMid: p };
    }
  };
  const tableClick = (table: PlanTable, state: TableState) => {
    if (gesture.current?.moved) return; // un glisser n'est pas un clic
    onTableClick?.(table, state);
  };

  // ── Dessin ────────────────────────────────────────────────────────────────────────────────────
  const unit = view.w / 600; // épaisseurs et tailles de texte qui restent lisibles au zoom
  const hatchId = `vip-hatch-${uid}`;
  const gridId = `vip-grid-${uid}`;
  const tables = plan.tables;

  if (tables.length === 0 && plan.walls.length === 0) {
    return (
      <div ref={frame} data-theme-island="dark" className={`relative flex items-center justify-center rounded-[18px] ${className}`}
        style={{ height, background: '#0A0A0A', border: '1px solid rgba(255,255,255,0.08)' }}>
        <p className="px-6 text-center text-[13px]" style={{ color: 'rgba(255,255,255,0.5)' }}>{t('vip.plan.empty')}</p>
        {overlay}
      </div>
    );
  }

  return (
    <div
      ref={frame}
      data-theme-island="dark"
      className={`relative select-none overflow-hidden rounded-[18px] ${className}`}
      style={{ height, background: '#0A0A0A', border: '1px solid rgba(255,255,255,0.08)', touchAction: interactive ? 'none' : 'auto', cursor: interactive ? 'grab' : 'default' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onPointerLeave={endPointer}
    >
      <svg
        role="img"
        aria-label={t('vip.plan.aria')}
        className="absolute inset-0 h-full w-full"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <pattern id={hatchId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={6} stroke="rgba(255,255,255,0.28)" strokeWidth={2} />
          </pattern>
          <pattern id={gridId} width={20} height={20} patternUnits="userSpaceOnUse">
            <circle cx={1} cy={1} r={0.7} fill="rgba(255,255,255,0.06)" />
          </pattern>
        </defs>
        <rect x={view.x} y={view.y} width={view.w} height={view.h} fill={`url(#${gridId})`} />

        {showBackground && backgroundUrl && (
          <image href={backgroundUrl} x={plan.bgOffset?.x ?? 0} y={plan.bgOffset?.y ?? 0}
            width={plan.canvas.width * (plan.bgScale ?? 1)} height={plan.canvas.height * (plan.bgScale ?? 1)}
            opacity={plan.background?.opacity ?? 0.35} preserveAspectRatio="xMidYMid meet" />
        )}

        {/* Les rectangles de zone v1 (zoneAreas) ne sont plus dessinés : l'éditeur ne les montre plus, le client ne doit
            pas voir ce que le pro ne voit pas. La catégorie se lit à la couleur des tables. */}

        {plan.walls.map((w) => (
          <polyline key={w.id} points={w.points.map(([x, y]) => `${x},${y}`).join(' ')} fill="none"
            stroke="#A1A1AA" strokeWidth={w.thickness ?? 3} strokeLinejoin="round" strokeLinecap="round" />
        ))}

        {plan.elements.map((el) => {
          const filled = ELEMENT_FILLED.has(el.kind);
          const cx = el.x + el.width / 2;
          const cy = el.y + el.height / 2;
          const kindKey = `vip.plan.el.${el.kind}`;
          const kindText = t(kindKey);
          const label = (el.label || (kindText !== kindKey ? kindText : el.kind)).toUpperCase();
          const fontSize = elementLabelSize(label, el.width, el.height);
          return (
            <g key={el.id} transform={el.rotation ? `rotate(${el.rotation} ${cx} ${cy})` : undefined}>
              <rect x={el.x} y={el.y} width={el.width} height={el.height} rx={3}
                fill={filled ? '#EDEDED' : 'rgba(255,255,255,0.03)'} stroke={filled ? 'none' : '#71717A'} strokeWidth={1.5} />
              <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central"
                fontSize={fontSize} fontWeight={700} letterSpacing="0.12em"
                fill={filled ? '#0A0A0A' : '#A1A1AA'}>{label}</text>
            </g>
          );
        })}

        {plan.labels.map((l) => (
          <text key={l.id} x={l.x} y={l.y} textAnchor="middle" dominantBaseline="central" fontSize={l.size ?? 11}
            fontWeight={600} letterSpacing="0.3em" fill="rgba(255,255,255,0.22)"
            transform={l.rotation ? `rotate(${l.rotation} ${l.x} ${l.y})` : undefined}>{l.text.toUpperCase()}</text>
        ))}

        {/* Tables combinées (« + Table voisine ») : un trait de la table principale à chaque voisine, sous les tables. */}
        {links.map((l) => (
          <line key={l.key} x1={l.a.x} y1={l.a.y} x2={l.b.x} y2={l.b.y} stroke={l.color} strokeWidth={3}
            strokeLinecap="round" opacity={mode === 'pick' ? 0.35 : 0.9} />
        ))}

        {tables.map((tb) => {
          const base = tableState(tb, ctx);
          const clientTaken = base === 'free' && taken.has(tb.id);
          const state: TableState = clientTaken ? 'reserved' : base;
          const catColor = colorOf.get(tb.zoneId ?? '') ?? tb.zoneColor ?? '#A1A1AA';
          const col = clientTaken ? CLIENT_TAKEN_LOOK : tableColors(state, catColor);
          const res = reservationAtTable(tb.id, reservations);
          const alert = !!res && reservationNeedsAttention(res.id, orders, requests);
          const { x: cx, y: cy } = tableCenter(tb);
          const round = isRoundShape(tb.shape);
          const r = Math.min(tb.width, tb.height) / 2;
          const soft = mode === 'pick' && !highlight.has(tb.id) && tb.id !== selectedId && pickable.has(tb.id) && !taken.has(tb.id);
          const dimmed = mode === 'pick' && !highlight.has(tb.id) && tb.id !== selectedId && !soft;
          const ring = (mode === 'pick' && highlight.has(tb.id)) || tb.id === selectedId;
          const num = tableNumber(tb);
          // Le nom se lit sous la table principale seulement ; le trait suffit à relier la voisine.
          const extra = !!res && isExtraTableOf(tb.id, res);
          const name = showNames && res && !extra ? (res.short_name || res.full_name || '') : '';
          const shapeProps = { fill: col.hatched ? `url(#${hatchId})` : col.fill, stroke: col.stroke, strokeWidth: state === 'free' ? 1.8 : 1 };
          const clickable = !!onTableClick && !dimmed;
          return (
            <g key={tb.id} opacity={dimmed ? 0.3 : soft ? 0.6 : 1}
              role={clickable ? 'button' : undefined}
              aria-label={t('vip.plan.tableAria').replace('{n}', num).replace('{state}', t(`vip.state.${state}`))}
              tabIndex={clickable ? 0 : undefined}
              style={{ cursor: clickable ? 'pointer' : 'inherit', outline: 'none' }}
              onClick={clickable ? () => tableClick(tb, state) : undefined}
              onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTableClick?.(tb, state); } } : undefined}
            >
              {col.pulse && (
                // Arrivé : un anneau BLANC franc, fixe (lisible à l'arrêt, « réduire les animations » compris), plus une
                // onde qui pulse au-delà quand les animations sont permises. Le plan est toujours sur fond sombre.
                <>
                  <circle cx={cx} cy={cy} r={r * HALO_R} fill="none" stroke="#FFFFFF" strokeWidth={Math.max(1.6, r * 0.11)} />
                  {!reducedMotion && (
                    <circle cx={cx} cy={cy} r={r * HALO_R} fill="none" stroke="#FFFFFF" strokeWidth={Math.max(1.2, r * 0.07)}>
                      <animate attributeName="r" values={`${r * HALO_R};${r * 1.85}`} dur="1.6s" repeatCount="indefinite" />
                      <animate attributeName="opacity" values="0.8;0" dur="1.6s" repeatCount="indefinite" />
                    </circle>
                  )}
                </>
              )}
              {ring && (
                round
                  ? <circle cx={cx} cy={cy} r={col.pulse ? r * HALO_R + 5 : r + 4} fill="none" stroke="#FFFFFF" strokeWidth={tb.id === selectedId ? 2.2 : 1.4} strokeDasharray={tb.id === selectedId ? undefined : '3 2'} />
                  : <rect x={tb.x - 4} y={tb.y - 4} width={tb.width + 8} height={tb.height + 8} rx={6} fill="none" stroke="#FFFFFF" strokeWidth={tb.id === selectedId ? 2.2 : 1.4} strokeDasharray={tb.id === selectedId ? undefined : '3 2'} />
              )}
              <g transform={tb.rotation ? `rotate(${tb.rotation} ${cx} ${cy})` : undefined}>
                {round
                  ? <circle cx={cx} cy={cy} r={r} {...shapeProps} />
                  : <rect x={tb.x} y={tb.y} width={tb.width} height={tb.height} rx={Math.min(tb.borderRadius ?? 4, r)}
                      transform={tb.shape === 'diamond' ? `rotate(45 ${cx} ${cy})` : undefined} {...shapeProps} />}
              </g>
              {state === 'blocked' ? (
                <g transform={`translate(${cx} ${cy}) scale(${Math.max(0.5, r / 14)})`} fill="none" stroke="#A1A1AA" strokeWidth={1.6}>
                  <rect x={-5} y={-1} width={10} height={8} rx={1.5} fill="#A1A1AA" stroke="none" />
                  <path d="M-3 -1 V-4 a3 3 0 0 1 6 0 V-1" />
                </g>
              ) : (
                <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontSize={Math.max(6, r * 0.78)}
                  fontWeight={700} fill={col.text} style={{ pointerEvents: 'none' }}>{num}</text>
              )}
              {col.seatedMark && (
                // Installée : coche verte en HAUT À GAUCHE, grosse (la moitié du rayon de la table, choix de Paul du 18/12),
                // hors du numéro et du nom écrit dessous ; la pastille « à traiter » garde le haut à droite.
                <g transform={`translate(${cx - r * 0.68} ${cy - r * 0.68}) scale(${r / 10})`} style={{ pointerEvents: 'none' }}>
                  <circle r={5} fill={VIP_STATE_COLORS.seated} stroke="#0A0A0A" strokeWidth={1} />
                  <path d="M-2.4 0.1 L-0.7 1.8 L2.5 -1.5" fill="none" stroke="#04130A" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
                </g>
              )}
              {/* Pastille rouge cerclée de blanc : lisible aussi sur une table pleine de couleur rouge. */}
              {alert && <circle cx={cx + r * 0.78} cy={cy - r * 0.78} r={Math.max(3, r * 0.26)} fill={VIP_STATE_COLORS.alert} stroke="#FFFFFF" strokeWidth={Math.max(1, r * 0.09)} />}
              {name && (
                <text x={cx} y={cy + (col.pulse ? r * HALO_R + Math.max(1.6, r * 0.11) / 2 : r) + Math.max(7, 9 * unit)} textAnchor="middle" fontSize={Math.max(6, 8.5 * unit)}
                  fontWeight={600} fill="#FFFFFF" style={{ pointerEvents: 'none' }}>{name}</text>
              )}
            </g>
          );
        })}
      </svg>

      {interactive && (
        <div className="absolute bottom-3 right-3 flex flex-col gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          {[
            { label: t('vip.plan.zoomIn'), icon: <Plus className="h-4 w-4" />, run: () => zoomAt(1.3) },
            { label: t('vip.plan.zoomOut'), icon: <Minus className="h-4 w-4" />, run: () => zoomAt(1 / 1.3) },
            { label: t('vip.plan.fit'), icon: <Maximize2 className="h-3.5 w-3.5" />, run: () => setView(fitView(plan, focusZones, aspect)) },
          ].map((b) => (
            <button key={b.label} type="button" aria-label={b.label} title={b.label} onClick={b.run}
              className="flex h-8 w-8 items-center justify-center rounded-full transition-colors"
              style={{ background: 'rgba(20,20,22,0.92)', border: '1px solid rgba(255,255,255,0.12)', color: '#FFFFFF' }}>
              {b.icon}
            </button>
          ))}
        </div>
      )}
      {overlay}
    </div>
  );
}

/**
 * Légende (Libre · Réservée · Arrivé, à installer · Installée · Bloquée). La couleur d'une table est celle de sa
 * catégorie : les pastilles sont donc dessinées en gris neutre, seule la FORME dit l'état (contour, plein, halo, coche).
 */
const LEGEND_INK = '#A1A1AA';

export function VipPlanLegend({ className = '' }: { className?: string }) {
  const { t } = useLanguage();
  const items: { key: TableState; swatch: ReactNode }[] = [
    { key: 'free', swatch: <span className="h-3 w-3 rounded-full" style={{ border: `1.5px solid ${LEGEND_INK}` }} /> },
    { key: 'reserved', swatch: <span className="h-3 w-3 rounded-full" style={{ background: LEGEND_INK }} /> },
    { key: 'arrived', swatch: <span className="h-3 w-3 rounded-full" style={{ background: LEGEND_INK, boxShadow: '0 0 0 1.5px #141416, 0 0 0 3px #FFFFFF' }} /> },
    { key: 'seated', swatch: (
      <span className="relative h-3 w-3 rounded-full" style={{ background: LEGEND_INK }}>
        <span className="absolute -left-[4px] -top-[4px] h-[9px] w-[9px] rounded-full" style={{ background: VIP_STATE_COLORS.seated, border: '1px solid #0A0A0A' }} />
      </span>
    ) },
    { key: 'blocked', swatch: <span className="h-3 w-3 rounded-full" style={{ background: 'repeating-linear-gradient(45deg,#52525B 0 2px,#18181B 2px 4px)' }} /> },
  ];
  return (
    <div data-theme-island="dark" className={`inline-flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl px-3 py-2 text-[12px] ${className}`}
      style={{ background: 'rgba(20,20,22,0.92)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.85)' }}>
      {items.map((i) => (
        <span key={i.key} className="inline-flex items-center gap-1.5">{i.swatch}{t(`vip.state.${i.key}`)}</span>
      ))}
    </div>
  );
}
