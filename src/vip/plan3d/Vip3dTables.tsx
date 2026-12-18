/**
 * La section « Tables VIP » de la page Billets quand la soirée a un plan 3D (écran `c1` de la maquette validée) : le
 * plan à l'horizontale, la liste des zones, un seul bouton « Réserver une table · dès … ». Le plan et le bouton font la
 * même chose : ils ouvrent le calque plein écran (chargé à la demande) par le pivot.
 *
 * Seules la vue de haut et son masque se chargent avec la page (préchargés dès que le paquet est connu : page de la
 * soirée, puis lecture du paquet sur la page Billets). Tant qu'ils arrivent, la carte montre son squelette ; une image
 * en échec est redemandée une fois. Vue de haut toujours absente après `PREVIEW_PATIENCE_MS`, « économie de données »,
 * paquet vide : `onFallback`, la page rend la section 2D (SPEC 2.5). La 3D n'est jamais une condition pour réserver.
 *
 * Mesure du 18/12 (club démo, téléphone, 3G rapide) : l'aperçu pèse 113 Ko (vue 89 Ko + masque 25 Ko) mais ne partait
 * qu'au montage de la section, en même temps que l'affiche, le texte de la 3D et le code du calque ; sur un réseau de
 * salle (900 ms, 90 Ko/s) il arrivait en 4,07 s, juste après l'ancien délai de 4 s : d'où le plan 2D.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { useLanguage, useLocaleSection } from '@/contexts/LanguageContext';
import { supabase } from '@/integrations/supabase/client';
import { capturePosthog } from '@/lib/posthog';
import { loadViewWithRetry, prefersSaveData } from './assets';
import { drawView, sizeCanvas, type ViewImages } from './draw';
import {
  buildModel, catFull, contextOf, formatEur, landView, minPrice, statesOf, toScreen, zoneRows, type PageTablesInput,
} from './model';
import { splitAvailability, type AvailabilityRow } from './tableStates';
import { readSharedTable, resolveSharedTable, tableCheckoutHref } from './urls';
import type { EventVip3d } from './types';
import type { Vip3dChoice, Vip3dChooserProps } from './Vip3dChooser';
import './vip3d.css';
import { resumeKey } from './park';

export type Vip3dFallbackReason = 'timeout' | 'image' | 'save_data' | 'empty' | 'chunk';

export interface Vip3dTablesProps {
  vip3d: EventVip3d;
  eventId: string;
  /** Page de la soirée (sans barre finale), comme la page Billets l'utilise déjà. */
  basePath: string;
  page: Omit<PageTablesInput, 'taken' | 'blockedTonight'>;
  /** Tables tenues d'après la lecture de la page (repli si la lecture séparée échoue). */
  unavailableTableIds: ReadonlySet<string>;
  /** Un billet (ou la guest list) est choisi : la barre de paiement est LE rouge, ce bouton devient neutre. */
  neutral: boolean;
  title: string;
  subtitle: string;
  market: Record<string, string>;
  /** `?ref=` et `?src=` de la page, gardés jusqu'au paiement (comme « Continuer » d'aujourd'hui). */
  carry: { ref?: string; src?: string };
  search: string;
  navigate: (to: string, opts?: { state?: unknown }) => void;
  onFallback: (reason: Vip3dFallbackReason) => void;
}

/** Attente maximale de l'aperçu (squelette affiché pendant ce temps) avant de rendre la section 2D. */
export const PREVIEW_PATIENCE_MS = 15000;
const groupKey = (eventId: string) => `yuno.vip3d.group.${eventId}`;

/** Lecture publique de l'occupation, séparée en tables PRISES et tables BLOQUÉES ce soir (croix ou hachures). */
function useAvailabilitySplit(eventId: string, fallback: ReadonlySet<string>) {
  const [split, setSplit] = useState<{ taken: Set<string>; blocked: Set<string> } | null>(null);
  const refresh = useCallback(async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await supabase.rpc('get_event_table_availability' as any, { p_event_id: eventId });
      if (error) throw error;
      setSplit(splitAvailability((data ?? []) as AvailabilityRow[]));
    } catch {
      setSplit(null);
    }
  }, [eventId]);
  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 45_000);
    return () => window.clearInterval(id);
  }, [refresh]);
  const fallbackKey = [...fallback].sort().join(',');
  const taken = useMemo(() => {
    const lower = fallbackKey ? fallbackKey.split(',').map((x) => x.toLowerCase()) : [];
    return split ? new Set([...split.taken, ...lower.filter((x) => !split.blocked.has(x))]) : new Set(lower);
  }, [split, fallbackKey]);
  const blocked = useMemo(() => split?.blocked ?? new Set<string>(), [split]);
  return { taken, blocked, refresh };
}

export function Vip3dTables(props: Vip3dTablesProps) {
  const { vip3d, eventId, page: pageIn, market } = props;
  const { t: tt, language } = useLanguage();
  const ready = useLocaleSection('vip');
  const t = useCallback((key: string, vars?: Record<string, string | number>) => {
    let s = tt(key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }, [tt]);
  const eur = useCallback((n: number) => formatEur(n, language), [language]);

  const avail = useAvailabilitySplit(eventId, props.unavailableTableIds);
  const page: PageTablesInput = useMemo(() => ({ ...pageIn, taken: avail.taken, blockedTonight: avail.blocked }), [pageIn, avail.taken, avail.blocked]);
  const model = useMemo(() => buildModel(vip3d, page), [vip3d, page]);
  const states = useMemo(() => statesOf(model, contextOf(model, page)), [model, page]);

  // ── Replis ──
  const fellBack = useRef(false);
  const fallback = useCallback((reason: Vip3dFallbackReason) => {
    if (fellBack.current) return;
    fellBack.current = true;
    capturePosthog('vip_3d_fallback', { reason, ...market });
    props.onFallback(reason);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market]);
  useEffect(() => {
    if (prefersSaveData()) fallback('save_data');
    else if (!model.sectors.length || !model.cats.size) fallback('empty');
  }, [model, fallback]);

  // ── Vue de haut : seule image chargée avec la page ──
  const [imgs, setImgs] = useState<ViewImages | null>(null);
  useEffect(() => {
    let done = false;
    const timer = window.setTimeout(() => { if (!done) fallback('timeout'); }, PREVIEW_PATIENCE_MS);
    loadViewWithRetry(vip3d, 'top').then((v) => { done = true; window.clearTimeout(timer); setImgs(v); }).catch(() => { done = true; window.clearTimeout(timer); fallback('image'); });
    return () => window.clearTimeout(timer);
  }, [vip3d, fallback]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const paint = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv || !imgs) return;
    const { ctx, W, H } = sizeCanvas(cv);
    if (!ctx) return;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const im = { width: imgs.image.naturalWidth, height: imgs.image.naturalHeight };
    const v = landView(im, W, H);
    drawView(ctx, v, model, imgs, states, { still: true });
    labelsRef.current?.querySelectorAll<HTMLElement>('[data-ax]').forEach((el) => {
      const [x, y] = toScreen(v, im, [Number(el.dataset.ax), Number(el.dataset.ay)]);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    });
  }, [imgs, model, states]);
  useEffect(() => {
    paint();
    const cv = canvasRef.current;
    if (!cv || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => paint());
    ro.observe(cv);
    return () => ro.disconnect();
  }, [paint, ready]);

  // ── Le calque (import dynamique) ──
  const [Chooser, setChooser] = useState<ComponentType<Vip3dChooserProps> | null>(null);
  const [open, setOpen] = useState<{ startTable: string | null; sharedTaken: string | null; reuse: boolean; askGroup: boolean } | null>(null);
  const [hidden, setHidden] = useState(false);
  const [groupDone, setGroupDone] = useState<number>(() => Number(sessionStorage.getItem(groupKey(eventId))) || 0);
  const loadChooser = useCallback(() => import('./Vip3dChooser').then((m) => { setChooser(() => m.default); return m.default; }), []);
  useEffect(() => {
    // Le code du calque se précharge au repos (pas ses images), une fois l'aperçu arrivé : il ne lui dispute pas le réseau.
    if (!imgs) return;
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const id = idle ? idle(() => void loadChooser().catch(() => undefined)) : window.setTimeout(() => void loadChooser().catch(() => undefined), 1500);
    return () => { if (!idle) window.clearTimeout(id); };
  }, [loadChooser, imgs]);

  const openChooser = useCallback((source: 'section' | 'link' | 'checkout_change', opts: { startTable?: string | null; sharedTaken?: string | null; reuse?: boolean; askGroup?: boolean } = {}) => {
    if (!imgs) return;
    capturePosthog('vip_3d_opened', { source, ...market });
    // La page « Vos infos » se précharge : le fondu de la salle (0,32 s) ne doit jamais tomber sur un écran de chargement.
    void import('@/pages/TableCheckout').catch(() => undefined);
    void avail.refresh();
    loadChooser()
      .then(() => setOpen({ startTable: opts.startTable ?? null, sharedTaken: opts.sharedTaken ?? null, reuse: !!opts.reuse, askGroup: !!opts.askGroup }))
      .catch(() => fallback('chunk'));
  }, [imgs, market, avail, loadChooser, fallback]);

  // Lien d'une table (`?table=`) ou retour du paiement (entrée d'historique du calque) : le calque s'ouvre assis à la table.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !imgs) return;
    const state = (window.history.state ?? {}) as Record<string, unknown>;
    const resume = sessionStorage.getItem(resumeKey(eventId));
    if (state.vip3d && resume) {
      autoOpened.current = true;
      openChooser('checkout_change', { startTable: model.tables.has(resume) ? resume : null, reuse: true });
      return;
    }
    const param = readSharedTable(props.search);
    // `guests=ask` : « Changer » le nombre depuis le paiement (lot B) — la salle rouvre sur « Vous serez combien ? ».
    const askGroup = new URLSearchParams(props.search).get('guests') === 'ask';
    if (!param && !askGroup) return;
    autoOpened.current = true;
    const id = resolveSharedTable(param, vip3d.plan_tables);
    const free = id ? states.get(id)?.state === 'free' : false;
    if (askGroup) { openChooser('checkout_change', { askGroup: true }); return; }
    openChooser('link', { startTable: free ? id : null, sharedTaken: id && !free ? model.tables.get(id)?.number || param : null });
  }, [imgs, eventId, model, states, vip3d, props.search, openChooser]);

  const choose = (c: Vip3dChoice) => {
    const pack = pageIn.packs.find((p) => p.id === c.packId);
    capturePosthog('table_pack_selected', { pack_id: c.packId, zone_id: c.zoneId, payment_mode: pack?.paymentMode === 'on_site' ? 'on_site' : 'online', price: pack?.basePrice ?? null, guests: c.guests, ...market });
    capturePosthog('checkout_step_completed', { pillar: 'tables', step: 'tier', ...market });
    if (c.tableId) sessionStorage.setItem(resumeKey(eventId), c.tableId);
    let href = tableCheckoutHref(props.basePath, { packId: c.packId, zoneId: c.zoneId, guests: c.guests, tableId: c.tableId, from3d: true });
    const extra = new URLSearchParams();
    if (props.carry.ref) extra.set('ref', props.carry.ref);
    if (props.carry.src) extra.set('src', props.carry.src);
    if (extra.toString()) href += (href.includes('?') ? '&' : '?') + extra.toString();
    props.navigate(href, { state: { eventId } });
  };

  // ── Rendu de la carte de la page ──
  const rows = zoneRows(model, states);
  const allCats = model.sectors.flatMap((s) => s.catIds);
  const from = minPrice(model, allCats, states);
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openChooser('section'); } };
  const eventHref = `${typeof window !== 'undefined' ? window.location.origin : ''}${props.basePath}`;

  if (!ready) return <div className="v3d"><div className="v3d-card"><div className="pimg wait" aria-busy /></div></div>;

  return (
    <div className="v3d" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="v3d-card">
        <div
          className={`pimg${hidden ? ' hid' : ''}${imgs ? '' : ' wait'}`}
          aria-busy={!imgs}
          role="button"
          tabIndex={0}
          aria-label={t('vip.res3d.openAria')}
          onClick={() => openChooser('section')}
          onKeyDown={onKey}
        >
          <canvas ref={canvasRef} aria-hidden="true" />
          <div ref={labelsRef} aria-hidden="true">
            {imgs && model.sectors.map((s) => {
              const at = s.raw.label_at?.land;
              if (!at) return null;
              const cat = model.cats.get(s.catIds[0]);
              const full = s.catIds.every((c) => catFull(model, c, states));
              return <div key={s.id} className={`zl${full ? ' full' : ''}`} data-ax={at[0]} data-ay={at[1]} style={{ ['--c' as string]: cat?.rgb }}><i />{s.name}</div>;
            })}
            {imgs && (model.manifest.marks.land ?? []).map((m, i) => <div key={i} className="mk" data-ax={m.at[0]} data-ay={m.at[1]}>{t(`vip.res3d.mark.${m.kind}`)}</div>)}
          </div>
          <span className="tag">{t('vip.res3d.badge')}</span>
        </div>
        <div className="zlist">
          {rows.map((r) => {
            const cat = model.cats.get(r.catId)!;
            return (
              <div key={r.catId} className={`zr${r.full ? ' full' : ''}`}>
                <i style={{ background: r.full ? '#3A3A3E' : cat.hex }} />
                <span className="n">{cat.name}{r.sectorName ? <small>{r.sectorName}</small> : null}</span>
                <span className="m">{r.full || cat.price == null ? '—' : t('vip.res3d.minShort', { price: eur(cat.price) })}</span>
                <span className="f">{r.full ? t('vip.res3d.full') : r.free > 1 ? t('vip.res3d.freeN', { n: r.free }) : t('vip.res3d.free1', { n: r.free })}</span>
              </div>
            );
          })}
        </div>
      </div>
      <button type="button" className={`vipbtn${props.neutral ? ' neutral' : ''}`} onClick={() => openChooser('section')}>
        <span>{t('vip.res3d.cta')}</span>
        {from != null ? <span className="pz">{t('vip.res3d.from', { price: eur(from) })}</span> : null}
      </button>
      {open && Chooser ? (
        <Chooser
          vip3d={vip3d}
          model={model}
          page={page}
          title={props.title}
          subtitle={props.subtitle}
          fromCanvas={canvasRef.current}
          startTable={open.startTable}
          sharedTakenNumber={open.sharedTaken}
          groupDone={open.askGroup ? 0 : groupDone}
          initialGroup={groupDone}
          onGroupDone={(n) => { setGroupDone(n); sessionStorage.setItem(groupKey(eventId), String(n)); }}
          market={market}
          eventHref={eventHref}
          onHidePreview={setHidden}
          onChoose={choose}
          onClose={() => { setOpen(null); setHidden(false); sessionStorage.removeItem(resumeKey(eventId)); }}
          reuseHistory={open.reuse}
        />
      ) : null}
    </div>
  );
}
