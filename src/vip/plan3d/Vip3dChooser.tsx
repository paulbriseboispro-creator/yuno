/**
 * Le calque plein écran de la réservation en 3D (écrans `c1p` à `c5` de la maquette validée) : le pivot depuis la carte
 * de la page Billets, « Vous serez combien ? », la vue de haut (zoom libre, cadres des zones, cartes par zone), la vue
 * rapprochée d'un secteur, la vue assise (panorama, flèches entre tables du même prix, étiquettes des autres tables et
 * comparaison +/− prix), « Sur le plan », la liste accessible. Chargé à la demande (import dynamique).
 *
 * Un calque sur la page, pas le plein écran du navigateur (le navigateur d'Instagram le refuse). Il pousse UNE entrée
 * d'historique : le retour du téléphone ferme l'étape en cours, puis le calque.
 *
 * Mêmes données que le 2D : le choix rendu est `{ tableId, packId, zoneId, guests }` ; « Réserver la table » ouvre le
 * paiement d'aujourd'hui (`tableCheckoutHref`, `from=3d`). Aucune règle d'argent ici : prix et acomptes viennent des
 * formules (model.ts).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useLanguage } from '@/contexts/LanguageContext';
import { capturePosthog } from '@/lib/posthog';
import { loadImage, loadView, fileUrl, prefersReducedMotion } from './assets';
import { drawView, type ViewImages } from './draw';
import { hideFlight, playFlight } from './flight';
import { dropParked, parkRoom } from './park';
import {
  arrivalU, catCards, catFull, catTableIds, clampView, contextOf, fitBand, easeOutCubic, easePivot, fitCount, fitView, formatEur, framesOf,
  freeIn, landView, lerpView, perPerson, ringOf, sectorCards, statesOf, tagOf, toScreen, topMatch, inPoly, zoneKeyOf, zoneLabels, zoneView,
  type Deposit3d, type Model3d, type PageTablesInput, type View2d,
} from './model';
import { navStep, ROOM, type Nav, type NavEvent, type NavResult, type OpenVia } from './nav';
import { Panorama, type PanoMark } from './panorama';
import type { EventVip3d, Manifest3dMarkKind } from './types';
import './vip3d.css';

export interface Vip3dChoice {
  tableId: string | null;
  packId: string;
  zoneId: string;
  guests: number;
}

export interface Vip3dChooserProps {
  vip3d: EventVip3d;
  model: Model3d;
  page: PageTablesInput;
  title: string;
  subtitle: string;
  /** Le canvas de la carte de la page (point de départ du pivot), ou null. */
  fromCanvas: HTMLCanvasElement | null;
  /** Ouvrir assis à cette table (lien `?table=`, retour du paiement). */
  startTable?: string | null;
  /** Le nombre déjà validé (mémoire, SPEC 2.1 bis). */
  groupDone: number;
  /** Nombre proposé quand la question est posée (le dernier validé, sinon 6). */
  initialGroup?: number;
  onGroupDone: (n: number) => void;
  /** Marché de la soirée (mesure). */
  market: Record<string, string>;
  /** Lien de la page de la soirée (partage `?table=`). */
  eventHref: string;
  /** Pivot commencé (la carte de la page se cache) / calque refermé (elle réapparaît). */
  onHidePreview: (hidden: boolean) => void;
  onChoose: (choice: Vip3dChoice) => void;
  onClose: () => void;
  /** La table du lien est prise : message sur la vue de haut. */
  sharedTakenNumber?: string | null;
  /** Retour du paiement : l'entrée d'historique du calque existe déjà, ne pas en pousser une autre. */
  reuseHistory?: boolean;
  /**
   * Aperçu de la Console (Plan de salle › 3D) : la salle VUE DE HAUT seulement, posée dans son cadre, qu'on zoome et
   * qu'on fait glisser — rien d'autre (pas de nombre de personnes, pas de cartes de zones, un toucher n'ouvre rien).
   * Implique `contained`. Le parcours client n'utilise jamais ce mode.
   */
  embed?: boolean;
  /**
   * Posé dans un conteneur au lieu de l'écran entier (fenêtre « téléphone » de la Console) : pas d'entrée d'historique,
   * pas de verrou de défilement, le clavier ne répond que quand le focus est dedans, « retour » remonte d'une étape et
   * ferme le calque à la racine. Le parcours reste entier.
   */
  contained?: boolean;
  /** L'image de la salle n'a pas pu se charger (aperçu de la Console : il le dit au lieu de rester noir). */
  onLoadError?: () => void;
}

type Mode = 'group' | 'top' | 'zoom' | 'seat' | 'where';

interface Anim {
  a: View2d;
  b: View2d | (() => View2d);
  t0: number;
  ms: number;
  pivot?: boolean;
  out?: boolean;
  smooth?: boolean;
  done?: () => void;
}

const BAR = 96;
const MAX_GROUP = 20;
const DEFAULT_GROUP = 6;

/** L'entrée se montre du doigt vers le bord le plus proche (« ← Entrée » de la maquette) : un côté d'abord, sinon le haut ou le bas. */
const edgeArrow = (at: [number, number], on: boolean) => {
  if (!on) return '';
  if (at[0] < 0.25) return '← ';
  if (at[0] > 0.75) return '→ ';
  if (at[1] < 0.2) return '↑ ';
  if (at[1] > 0.8) return '↓ ';
  return '';
};

const ARROW_BACK = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const USERS = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="6" cy="5" r="2.5" /><path d="M1.5 14c.5-3 2.3-4.5 4.5-4.5s4 1.5 4.5 4.5" /><circle cx="11.5" cy="6" r="2" /><path d="M11 9.6c1.9.1 3.2 1.4 3.6 3.9" /></svg>
);

export default function Vip3dChooser(props: Vip3dChooserProps) {
  const contained = !!(props.embed || props.contained);
  const { vip3d, model, page, market } = props;
  const { t: tt, language } = useLanguage();
  const t = useCallback((key: string, vars?: Record<string, string | number>) => {
    let s = tt(key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }, [tt]);
  const eur = useCallback((n: number) => formatEur(n, language), [language]);
  const reduced = useMemo(() => prefersReducedMotion(), []);

  // ── État de l'écran ──
  const [on, setOn] = useState(false);
  const [mode, setModeState] = useState<Mode>('group');
  const [group, setGroup] = useState<number>(props.groupDone || props.initialGroup || DEFAULT_GROUP);
  const [groupDone, setGroupDone] = useState<number>(props.groupDone);
  const [focusCat, setFocusCat] = useState<string | null>(null);
  const [focusSector, setFocusSector] = useState<string | null>(null);
  const [zoomSector, setZoomSector] = useState<string | null>(null);
  const [curT, setCurT] = useState<string | null>(null);
  const [compare, setCompare] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [entering, setEntering] = useState(false);
  const [flying, setFlying] = useState(false);
  const [swap, setSwap] = useState(false);
  const [seatOn, setSeatOn] = useState(false);
  const [flat, setFlat] = useState(false);
  const [refitOn, setRefitOn] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [switchCls, setSwitchCls] = useState('');
  const [seatHidden, setSeatHidden] = useState(false);

  // ── Ce que la boucle de dessin lit (pas de rendu React à chaque image) ──
  const ovRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const planRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const flatRef = useRef<HTMLDivElement>(null);
  const pmarksRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const flyRef = useRef<HTMLVideoElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const panoRef = useRef<Panorama | null>(null);
  const viewRef = useRef<View2d | null>(null);
  /** La vue suit la taille de l'écran et de la feuille du bas tant que le client n'a pas zoomé. */
  const fittedRef = useRef(true);
  const animRef = useRef<Anim | null>(null);
  const flashRef = useRef(0);
  const sizeRef = useRef({ W: 0, H: 0, dpr: 1 });
  const imgsRef = useRef<Record<string, ViewImages>>({});
  const aliveRef = useRef(true);
  /** Où l'on est : salle, zone ou table (nav.ts). */
  const navRef = useRef<Nav>(ROOM);
  /** Zone affichée (mode `zoom`), lue par la boucle sans attendre un rendu React. */
  const zoneRef = useRef<string | null>(null);
  /** Cadrage suivi tant que le client n'a pas zoomé : celui d'une zone, sinon la vue entière. */
  const fitZoneRef = useRef<string | null>(null);
  /** Ce que la boucle a DESSINÉ (clé de l'image, zone) : la seule source des étiquettes et des numéros (C2). */
  const [scene, setScene] = useState<{ key: string; zone: string | null }>({ key: 'top', zone: null });
  const sceneRef = useRef(scene);

  const guestsForStates = mode === 'group' ? group : groupDone;
  const ctx = useMemo(() => contextOf(model, page, guestsForStates || undefined), [model, page, guestsForStates]);
  const states = useMemo(() => statesOf(model, ctx), [model, ctx]);
  const live = useRef({ mode, focusCat, focusSector, curT, states, onMode: mode });
  live.current = { mode, focusCat, focusSector, curT, states, onMode: mode };

  const setMode = (m: Mode) => { live.current.mode = m; setModeState(m); };
  const setZone = (z: string | null) => { zoneRef.current = z; setZoomSector(z); };
  const showToast = useCallback((s: string) => setToast(s), []);
  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(null), 2000); return () => window.clearTimeout(id); }, [toast]);

  const track = useCallback((event: Parameters<typeof capturePosthog>[0], props2: Record<string, unknown>) => {
    capturePosthog(event, { ...props2, ...market });
  }, [market]);

  // ── Géométrie ──
  const sheetH = () => sheetRef.current?.offsetHeight ?? 0;
  const obarRef = useRef<HTMLDivElement>(null);
  const imgSize = (key: string) => {
    const im = imgsRef.current[key]?.image;
    const sz = model.manifest.views[key]?.size;
    return im ? { width: im.naturalWidth, height: im.naturalHeight } : { width: sz?.[0] || 1, height: sz?.[1] || 1 };
  };
  // Bas du titre (intégré dans la Console) : la salle se cadre dessous, jamais derrière.
  const titleBottom = () => { const b = obarRef.current; return b ? b.offsetTop + b.offsetHeight : 0; };
  const band = () => fitBand(sizeRef.current.H, sheetH(), { embed: props.embed, bar: BAR, titleBottom: titleBottom() });
  const fit = useCallback((key: string): View2d => {
    const { W } = sizeRef.current;
    const { top, bot } = band();
    return fitView(key, imgSize(key), W, top, bot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);
  const clamp = (v: View2d) => { const { W } = sizeRef.current; const { top, bot } = band(); return clampView(v, imgSize(v.key), W, top, bot); };
  const setFitted = (key: string) => { fittedRef.current = true; fitZoneRef.current = null; viewRef.current = fit(key); };
  /**
   * Cadrage d'une zone (model.zoneView, règle C5) : ses tables et ses étiquettes entières sous la barre (ou le titre dans la
   * Console) et AU-DESSUS des cartes du bas (pas les 26 points sous la feuille que s'accorde la salle entière).
   */
  const zoneFit = (zone: string, key: string): View2d => {
    const { W, H } = sizeRef.current;
    const { top } = band();
    return zoneView(model, zone, key, imgSize(key), W, top, H - sheetH()) ?? fit(key);
  };
  const setZoneFitted = (zone: string, key: string) => { fittedRef.current = true; fitZoneRef.current = zone; viewRef.current = zoneFit(zone, key); };
  /** La vue que suit l'écran au repos (taille de l'écran, hauteur de la feuille). */
  const restView = (key: string): View2d => (fitZoneRef.current ? zoneFit(fitZoneRef.current, key) : fit(key));

  const tableNumber = (id: string | null) => (id ? model.tables.get(id)?.number || '' : '');
  const catOfTable = (id: string | null) => (id ? model.tables.get(id)?.catId ?? null : null);
  const sectorOfTable = (id: string | null) => model.sectors.find((s) => s.id === (id ? model.tables.get(id)?.sectorId : null)) ?? null;

  // ── Boucle de dessin ──
  useEffect(() => {
    aliveRef.current = true;
    let raf = 0;
    const loop = () => {
      if (!aliveRef.current) return;
      raf = requestAnimationFrame(loop);
      const canvas = planRef.current;
      const L = live.current;
      const plan = L.mode === 'top' || L.mode === 'zoom' || L.mode === 'group' || L.mode === 'where';
      if (canvas && plan) {
        const anim = animRef.current;
        if (anim) {
          const k = Math.min(1, (performance.now() - anim.t0) / anim.ms);
          const e = anim.pivot || anim.smooth ? easePivot(k) : easeOutCubic(k);
          const b = typeof anim.b === 'function' ? anim.b() : anim.b;
          viewRef.current = lerpView(anim.a, b, e, imgSize(anim.a.key));
          if (anim.pivot) {
            const lift = Math.sin(Math.PI * e);
            canvas.style.transform = `perspective(1100px) rotateX(${lift * 16}deg) scale(${1 - lift * 0.035})`;
            canvas.style.filter = `drop-shadow(0 ${24 * lift}px ${40 * lift}px rgba(0,0,0,${0.6 * lift}))`;
            const kin = Math.min(1, k / 0.55);
            const kout = Math.max(0, (k - 0.45) / 0.55);
            if (ovRef.current) ovRef.current.style.background = `rgba(0,0,0,${anim.out ? 1 - kout * kout * (3 - 2 * kout) : 1 - Math.pow(1 - kin, 3)})`;
          }
          if (k >= 1) {
            animRef.current = null;
            canvas.style.transform = '';
            canvas.style.filter = '';
            if (!anim.out) viewRef.current = b;
            anim.done?.();
          }
        } else if (fittedRef.current && viewRef.current) {
          viewRef.current = restView(viewRef.current.key);
        }
        const v = viewRef.current;
        const imgs = v ? imgsRef.current[v.key] : undefined;
        const g = canvas.getContext('2d');
        if (v && imgs && g) {
          const { W, H, dpr } = sizeRef.current;
          g.setTransform(dpr, 0, 0, dpr, 0, 0);
          g.clearRect(0, 0, W, H);
          const fl = Math.max(0, 1 - (performance.now() - flashRef.current) / 1300);
          const zone = L.mode === 'zoom' ? zoneRef.current : null;
          drawView(g, v, model, imgs, L.states, L.mode === 'where'
            ? { only: L.curT, reduced }
            : { focusCat: L.focusCat, focusSector: L.focusSector, flash: flashRef.current ? fl * fl : 0, reduced, zone });
          // Étiquettes et numéros : ceux de l'image qu'on vient de dessiner, jamais ceux d'un mode (C2).
          if (sceneRef.current.key !== v.key || sceneRef.current.zone !== zone) { sceneRef.current = { key: v.key, zone }; setScene(sceneRef.current); }
          placeLabels(v);
          if (!animRef.current) {
            const zoomed = v.s > restView(v.key).s * 1.04;
            setRefitOn((r) => (r === zoomed ? r : zoomed));
          }
        }
      }
      if (L.mode === 'seat') { syncWindowRef.current(); panoRef.current?.draw(); }
    };
    raf = requestAnimationFrame(loop);
    return () => { aliveRef.current = false; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, reduced]);

  /** Étiquettes posées par la boucle : `data-ax/ay` = point de l'image, `data-r` = rayon d'une table (numéro). */
  const placeLabels = (v: View2d) => {
    const root = labelsRef.current;
    if (!root) return;
    // Le temps qu'un rendu suive l'image, les étiquettes d'une autre vue restent cachées.
    root.style.visibility = root.dataset.k === v.key ? '' : 'hidden';
    const im = imgSize(v.key);
    root.querySelectorAll<HTMLElement>('[data-ax]').forEach((el) => {
      const [x, y] = toScreen(v, im, [Number(el.dataset.ax), Number(el.dataset.ay)]);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      if (el.dataset.r) el.style.fontSize = `${Math.max(8, Math.min(14, Number(el.dataset.r) * v.s * 0.8))}px`;
      if (el.dataset.pin) el.style.transform = `translate(0,${-(Number(el.dataset.pin) * v.s) - 14}px) translate(-50%,-100%)`;
    });
  };

  // ── Taille de l'écran ──
  const resize = useCallback(() => {
    const stage = stageRef.current;
    const canvas = planRef.current;
    if (!stage || !canvas) return;
    // Taille de MISE EN PAGE (avant toute réduction d'un parent : la fenêtre « Voir la simulation » est réduite à
    // l'échelle de l'écran) : tout ce que le calque pose (étiquettes, numéros) est dans ce repère.
    const r = { width: stage.clientWidth || stage.getBoundingClientRect().width, height: stage.clientHeight || stage.getBoundingClientRect().height };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    sizeRef.current = { W: r.width, H: r.height, dpr };
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    const v = viewRef.current;
    if (v && !animRef.current && !fittedRef.current) viewRef.current = clamp(v); // un zoom choisi survit (barre d'adresse iOS)
    panoRef.current?.resize(r.width, r.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    window.addEventListener('resize', resize);
    const stage = stageRef.current;
    // Tous les modes : la scène peut changer de taille sans que la fenêtre change (ouverte pendant que la page glisse,
    // barre d'adresse, cadre de la Console). Sa taille est relue à chaque changement (audit du 18/12, C1).
    const ro = stage && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    if (ro && stage) ro.observe(stage);
    return () => { window.removeEventListener('resize', resize); ro?.disconnect(); };
  }, [resize]);

  // Le panorama se cadre sur la partie visible au-dessus de la carte (panorama.ts, REF_CENTER).
  const syncWindow = useCallback(() => {
    const sheet = sheetRef.current;
    const first = sheet?.firstElementChild as HTMLElement | null;
    if (!sheet || !first || !panoRef.current) return;
    // Positions de mise en page (offsetTop), jamais l'écran : la carte glisse en entrant et fausserait la mesure.
    const top = sheet.offsetTop + first.offsetTop;
    panoRef.current.setWindow(top);
    // Flèches entre tables : même hauteur relative au-dessus de la carte que dans la maquette (46 % de 844 = 388 px sur 521).
    ovRef.current?.style.setProperty('--v3d-snav-top', `${Math.round(top * (0.46 * 844) / 521)}px`);
  }, []);
  const syncWindowRef = useRef(syncWindow);
  syncWindowRef.current = syncWindow;
  useEffect(() => {
    const el = sheetRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncWindow());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncWindow]);

  // La salle parquée (retour du paiement) s'en va une fois la vraie salle à l'écran.
  useEffect(() => {
    if (!on) return;
    const id = window.setTimeout(() => dropParked(), 350);
    return () => window.clearTimeout(id);
  }, [on]);

  // ── Panorama ──
  useEffect(() => {
    if (!glRef.current || !pmarksRef.current || !flatRef.current) return;
    panoRef.current = new Panorama(glRef.current, pmarksRef.current, flatRef.current, setFlat);
    if (panoRef.current.flat) setFlat(true);
  }, []);

  // ── Historique : une entrée, le retour ferme l'étape en cours ──
  const backRefFn = useRef<() => boolean>(() => false);
  // Lu une fois, à l'ouverture : l'entrée d'historique du calque ne se pose qu'une fois.
  const reuseHistoryRef = useRef(props.reuseHistory);
  useEffect(() => {
    if (contained) return undefined;
    const st = (window.history.state ?? {}) as Record<string, unknown>;
    if (!reuseHistoryRef.current || !st.vip3d) window.history.pushState({ ...st, vip3d: true }, '');
    const onPop = () => {
      const stillOpen = backRefFn.current();
      if (stillOpen) {
        const s2 = (window.history.state ?? {}) as Record<string, unknown>;
        window.history.pushState({ ...s2, vip3d: true }, '');
      }
    };
    window.addEventListener('popstate', onPop);
    // Verrou posé sur la racine, pas sur <body> : `body` est en `overflow-x: hidden`, un `overflow: hidden` en ferait son
    // propre conteneur de défilement et les en-têtes collants de la page sauteraient pendant le pivot.
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { window.removeEventListener('popstate', onPop); root.style.overflow = prevOverflow; };
  }, []);

  // ── Ouverture : pivot depuis la carte de la page ──
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void (async () => {
      try {
        imgsRef.current.top = await loadView(vip3d, 'top');
      } catch {
        props.onLoadError?.();
        props.onClose();
        return;
      }
      resize();
      // Vues rapprochées : préchargées à l'ouverture (SPEC 6).
      for (const s of model.sectors) if (s.zoomKey) loadView(vip3d, s.zoomKey).then((v) => { imgsRef.current[s.zoomKey!] = v; }).catch(() => undefined);
      const start = props.startTable && model.tables.has(props.startTable) ? props.startTable : null;
      if (props.embed) { setMode('top'); setGroupDone(0); } else if (props.groupDone || start) { setMode('top'); setGroupDone(props.groupDone || props.initialGroup || DEFAULT_GROUP); setGroup(props.groupDone || props.initialGroup || DEFAULT_GROUP); flashRef.current = performance.now() + 1050; } else setMode('group');
      setOn(true);
      const fromCv = !reduced && !start ? props.fromCanvas : null;
      const from = fromCv ? cardView(fromCv) : null;
      if (from) {
        setEntering(true);
        setFlying(true);
        if (ovRef.current) ovRef.current.style.background = 'rgba(0,0,0,0)';
        props.onHidePreview(true);
        viewRef.current = from;
        fittedRef.current = false;
        await new Promise<void>((done) => { animRef.current = { a: from, b: () => fit('top'), t0: performance.now(), ms: 1050, pivot: true, done }; });
        fittedRef.current = true;
        if (ovRef.current) ovRef.current.style.background = '';
        setEntering(false);
        setFlying(false);
      } else {
        props.onHidePreview(true);
        setFitted('top');
      }
      backRef.current?.focus({ preventScroll: true });
      // Lien partagé ou retour du paiement : la même porte que tout le reste (une table prise ne s'ouvre jamais, D12).
      if (start) dispatch({ type: 'open', table: start, via: reuseHistoryRef.current ? 'resume' : 'link' });
      else if (props.sharedTakenNumber) showToast(t('vip.res3d.toast.sharedTaken', { n: props.sharedTakenNumber }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** La vue de la carte horizontale de la page, dans le repère du calque. */
  const cardView = (cv: HTMLCanvasElement): View2d | null => {
    const r = cv.getBoundingClientRect();
    const sr = stageRef.current?.getBoundingClientRect();
    if (!sr || r.bottom < sr.top || r.top > sr.bottom || r.width < 10) return null;
    const v = landView(imgSize('top'), r.width, r.height);
    return { ...v, tx: v.tx + r.left - sr.left, ty: v.ty + r.top - sr.top };
  };

  // ── Fermeture : le chemin inverse, le plan se recouche dans la carte ──
  const closing = useRef(false);
  const close = useCallback(async () => {
    if (props.embed) { setSeatOn(false); setCompare(null); setListOpen(false); setZoomSector(null); setMode('top'); setFitted('top'); return; }
    if (closing.current) return;
    closing.current = true;
    const cv = props.fromCanvas;
    const to = !reduced && (live.current.mode === 'top' || live.current.mode === 'group') && viewRef.current && !animRef.current && cv ? cardView(cv) : null;
    if (to && viewRef.current) {
      setEntering(true);
      setFlying(true);
      fittedRef.current = false;
      const a = viewRef.current;
      await new Promise<void>((done) => { animRef.current = { a, b: to, t0: performance.now(), ms: 850, pivot: true, out: true, done }; });
    }
    props.onHidePreview(false);
    setOn(false);
    window.setTimeout(() => props.onClose(), to ? 0 : 280);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // ── Étape 1 : « Vous serez combien ? » ──
  const groupFit = useMemo(() => fitCount(model, statesOf(model, contextOf(model, page, group))), [model, page, group]);
  const openGroupStep = () => {
    setZone(null);
    navRef.current = ROOM;
    setCompare(null);
    setMode('group');
    setFitted('top');
  };
  const reveal = async () => {
    if (!groupFit) return;
    const from = viewRef.current ?? fit('top');
    setGroupDone(group);
    props.onGroupDone(group);
    setMode('top');
    setSwap(true);
    flashRef.current = performance.now() + 250;
    if (reduced) setFitted('top');
    else {
      fittedRef.current = false;
      await new Promise<void>((done) => { animRef.current = { a: from, b: () => fit('top'), t0: performance.now(), ms: 900, smooth: true, done }; });
      fittedRef.current = true;
    }
    setSwap(false);
  };

  // ── Vues d'une zone ──
  /** Vue d'écran d'une zone : sa vue rapprochée si elle est chargée, sinon la vue de haut (zoom calculé). */
  const keyForZone = (zone: string) => { const zk = zoneKeyOf(model, zone); return zk !== 'top' && imgsRef.current[zk] ? zk : 'top'; };

  /** Salle → zone : la salle s'agrandit sur la zone (sur la vue rapprochée livrée si elle existe), on s'y arrête. */
  const zoomTo = async (zone: string) => {
    const zk = zoneKeyOf(model, zone);
    if (zk !== 'top' && !imgsRef.current[zk]) {
      try { imgsRef.current[zk] = await loadView(vip3d, zk); } catch { /* repli : zoom calculé sur la vue de haut */ }
    }
    const key = keyForZone(zone);
    track('vip_3d_sector_opened', { sector_id: zone });
    setFocusSector(null);
    setFocusCat(null);
    setCompare(null);
    setZone(zone);
    setMode('zoom');
    const from = viewRef.current;
    if (!reduced && from && from.key === 'top') {
      // L'arrivée suit la feuille du bas pendant le mouvement (ses cartes changent) : cible recalculée à chaque image.
      const to = (): View2d => {
        const zv = zoneFit(zone, key);
        return key === 'top' ? zv : topMatch(model.manifest, key, zv, imgSize('top'), imgSize(key)) ?? zv;
      };
      if (key === 'top' || topMatch(model.manifest, key, zoneFit(zone, key), imgSize('top'), imgSize(key))) {
        setFlying(true);
        fittedRef.current = false;
        await new Promise<void>((done) => { animRef.current = { a: { ...from, key: 'top' }, b: to, t0: performance.now(), ms: key === 'top' ? 1000 : 1350, smooth: true, done }; });
        setFlying(false);
      }
    }
    setZoneFitted(zone, key);
  };

  /** Zone → salle : le chemin inverse. */
  const unzoom = async () => {
    const v = viewRef.current;
    setMode('top');
    setZone(null);
    setFocusCat(null);
    if (!v || reduced) { setFitted('top'); return; }
    let a = v;
    if (v.key !== 'top') {
      const m = topMatch(model.manifest, v.key, v, imgSize('top'), imgSize(v.key));
      if (!m) { setFitted('top'); return; }
      a = m;
      viewRef.current = m;
    }
    fittedRef.current = false;
    fitZoneRef.current = null;
    setFlying(true);
    await new Promise<void>((done) => { animRef.current = { a, b: () => fit('top'), t0: performance.now(), ms: 1000, smooth: true, done }; });
    setFlying(false);
    fittedRef.current = true;
  };

  /** Table → zone (retour) : la zone de la table, cadrée sur ses tables. */
  const backToZone = (zone: string) => {
    setSeatOn(false);
    setCompare(null);
    setFocusCat(null);
    setZone(zone);
    setMode('zoom');
    setZoneFitted(zone, keyForZone(zone));
  };

  /** Marques et étiquettes d'une vue assise (repères puis autres tables). */
  const [seatMarks, setSeatMarks] = useState<{ kind?: Manifest3dMarkKind; table?: string; u: number; v: number }[]>([]);

  const prepareSeat = async (tid: string) => {
    const seat = model.manifest.tables[tid]?.seat;
    if (!seat) return false;
    const img = await loadImage(fileUrl(vip3d, seat.image));
    const tags = model.clientPicks ? (seat.tags ?? []).filter((x) => model.tables.has(x.table)) : [];
    const marks: PanoMark[] = [...(seat.marks ?? []).map((m) => ({ u: m.u, v: m.v })), ...tags.map((x) => ({ u: x.u, v: x.v, tag: true }))];
    setSeatMarks([...(seat.marks ?? []).map((m) => ({ kind: m.kind, u: m.u, v: m.v })), ...tags.map((x) => ({ table: x.table, u: x.u, v: x.v }))]);
    // Le DOM des repères doit exister avant de les placer : une image plus tard.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    panoRef.current?.set(img, seat, marks);
    panoRef.current?.resize(sizeRef.current.W, sizeRef.current.H);
    syncWindow();
    return true;
  };

  const goWhere = (tid: string) => {
    setCurT(tid);
    setFocusCat(catOfTable(tid));
    setSeatOn(false);
    setMode('where');
    setFitted('top');
  };

  const goSeat = async (tid: string, instant = false) => {
    const info = model.tables.get(tid);
    if (!info) return;
    const st = live.current.states.get(tid)?.state;
    track('vip_3d_table_viewed', { table_id: tid, category_id: info.catId, state: st ?? 'free' });
    if (!info.hasSeat) { goWhere(tid); return; } // table sans vue assise : la carte s'ouvre « Sur le plan » (2.8)
    setCompare(null);
    setCurT(tid);
    setFocusCat(info.catId);
    const fromV = viewRef.current;
    setFlying(true);
    setSeatHidden(true);
    try {
      if (!(await prepareSeat(tid))) { goWhere(tid); setFlying(false); setSeatHidden(false); return; }
    } catch { goWhere(tid); setFlying(false); setSeatHidden(false); return; }
    // La carte de la table doit être EN PLACE avant de mesurer où finit le vol : la vue assise se cadre sur le haut de
    // la carte. Mesurée sur la carte de la zone (plus basse), la vidéo finissait 149 px sous la vue assise (19/12).
    flushSync(() => setMode('seat'));
    const flight = fromV ? model.manifest.flights.find((f) => f.from === fromV.key && f.to === `seat:${tid}`) : undefined;
    let flown = false;
    try {
      if (instant || reduced || !flight || !fromV || !flyRef.current) throw new Error('no_flight');
      const im = imgSize(fromV.key);
      const h = im.height * fromV.s;
      const { W, H } = sizeRef.current;
      syncWindow();
      const end = panoRef.current?.flightEnd() ?? { h: H / (Math.tan((80 * Math.PI) / 360) / Math.tan((41.5 * Math.PI) / 180)), cx: W / 2, cy: H / 2 };
      await playFlight(flyRef.current, fileUrl(vip3d, flight.video), { h, cx: fromV.tx + (im.width * fromV.s) / 2, cy: fromV.ty + h / 2 }, end);
      flown = true;
    } catch { /* vol absent ou lent : fondu */ }
    // L'arrivée regarde TOUJOURS le DJ (C6). Sans vidéo : ouverte directement sur lui. Après une vidéo (qui finit tout
    // droit), un panoramique doux et lent part PENDANT le fondu de la vidéo : le mouvement ne s'arrête jamais.
    const look = arrivalU(model.manifest.tables[tid]?.seat);
    if (!flown) panoRef.current?.lookAt(look, { instant: true });
    setSeatOn(true);
    setSeatHidden(false);
    setFlying(false);
    if (flyRef.current) hideFlight(flyRef.current);
    if (flown) panoRef.current?.panTo(look, reduced);
  };

  const switchSeat = async (tid: string, d: number, via: 'arrow' | 'card' | 'chip') => {
    const from = live.current.curT;
    track('vip_3d_table_switched', { table_id: tid, from_table_id: from, via });
    const look = panoRef.current?.look;
    setCompare(null);
    setSwitchCls(d > 0 ? 'sw-l' : 'sw-r');
    setSeatHidden(true);
    await new Promise((r) => window.setTimeout(r, reduced ? 120 : 260));
    setCurT(tid);
    setFocusCat(catOfTable(tid));
    try { await prepareSeat(tid); } catch { /* garde l'ancienne vue */ }
    if (look) panoRef.current?.setLook(look);
    setSwitchCls(d > 0 ? 'sw-r' : 'sw-l');
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    setSwitchCls('');
    setSeatHidden(false);
  };

  const toWhere = (onPlan: boolean) => {
    const tid = live.current.curT;
    if (!tid) return;
    if (onPlan) {
      track('vip_3d_where_opened', { table_id: tid });
      setMode('where');
      setSeatOn(false);
      setFitted('top');
    } else {
      setMode('seat');
      setSeatOn(true);
      panoRef.current?.refresh();
    }
  };

  // ── Navigation : salle → zone → table (nav.ts, la même règle pour toutes les salles) ──
  const showRefusal = (r: NonNullable<NavResult['refused']>, via?: OpenVia) => {
    const info = r.table ? model.tables.get(r.table) : undefined;
    const n = info?.number ?? '';
    if (r.reason === 'taken') showToast(via === 'link' ? t('vip.res3d.toast.sharedTaken', { n }) : t('vip.res3d.toast.taken', { n }));
    else if (r.reason === 'blocked') showToast(t('vip.res3d.toast.blocked', { n }));
    else if (r.reason === 'too_small') showToast(t('vip.res3d.t.tooSmall', { cap: info?.seats ?? '', g: groupDone || group }));
    else if (r.reason === 'full') showToast(t('vip.res3d.toast.zoneFull', { zone: (r.cat && model.cats.get(r.cat)?.name) || (info?.catId && model.cats.get(info.catId)?.name) || '' }));
    else showToast(t('vip.res3d.toast.noneBig'));
  };

  const applyNav = async (r: NavResult, ev: NavEvent, d = 1) => {
    const via = ev.type === 'open' ? ev.via : undefined;
    if (r.refused) {
      showRefusal(r.refused, via);
      if (r.refused.table) track('vip_3d_table_viewed', { table_id: r.refused.table, category_id: r.refused.cat, state: r.refused.reason });
    }
    if (r.close) { void close(); return; }
    const prev = navRef.current;
    const next = r.nav;
    navRef.current = next;
    if (next.at === 'room') { if (prev.at !== 'room') await unzoom(); return; }
    if (next.at === 'zone') {
      if (prev.at === 'table') { backToZone(next.zone); return; }
      if (prev.at === 'zone' && prev.zone === next.zone) return;
      await zoomTo(next.zone);
      return;
    }
    if (prev.at === 'table') { if (prev.table !== next.table) await switchSeat(next.table, d, via === 'arrow' ? 'arrow' : via === 'tag' || via === 'chip' ? 'chip' : 'card'); return; }
    // Pour la vue de la zone en retour, la zone d'une table ouverte par lien ou par la liste est cadrée d'avance.
    setZone(next.zone);
    await goSeat(next.table, via === 'link' || via === 'resume');
  };
  const dispatch = (ev: NavEvent, d = 1) => {
    void applyNav(navStep({ model, states: live.current.states, ctx }, navRef.current, ev), ev, d);
  };

  // ── Retour (bouton, geste, Échap) : une étape à la fois ──
  const back = useCallback((): boolean => {
    const m = live.current.mode;
    if (listOpen) { setListOpen(false); return true; }
    if (compare) { setCompare(null); return true; }
    if (m === 'group') {
      if (groupDone) { setGroup(groupDone); setMode('top'); navRef.current = ROOM; setFitted('top'); return true; }
      void close();
      return false;
    }
    const r = navStep({ model, states: live.current.states, ctx }, navRef.current, { type: 'back' });
    if (r.close) { void close(); return false; }
    void applyNav(r, { type: 'back' });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listOpen, compare, groupDone, close, ctx]);
  backRefFn.current = back;
  const goBack = () => { if (contained) back(); else window.history.back(); };

  // ── Clavier : Échap = une étape, flèches = table voisine, piège de focus ──
  const ring = useMemo(() => (curT && mode === 'seat' ? ringOf(model, curT, ctx) : []), [model, curT, mode, ctx]);
  const stepSeat = useCallback((d: number) => {
    if (live.current.mode !== 'seat' || flying || ring.length < 2 || !curT) return;
    const i = ring.indexOf(curT);
    dispatch({ type: 'open', table: ring[(i + d + ring.length) % ring.length], via: 'arrow' }, d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ring, curT, flying]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Intégré : la page de la Console garde son clavier tant que le focus n'est pas dans le cadre.
      if (contained && !ovRef.current?.contains(document.activeElement)) return;
      if (e.key === 'Escape') { e.preventDefault(); goBack(); return; }
      if (e.key === 'ArrowRight' && live.current.mode === 'seat') stepSeat(1);
      if (e.key === 'ArrowLeft' && live.current.mode === 'seat') stepSeat(-1);
      if (e.key === 'Tab' && ovRef.current) {
        const f = [...ovRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepSeat]);

  // ── Gestes : toucher, glisser, pincer, molette, double appui ──
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const pts = new Map<number, [number, number]>();
    let pd0 = 0;
    let down: [number, number] | null = null;
    let moved = false;
    const planMode = () => { const m = live.current.mode; return (m === 'top' || m === 'zoom' || m === 'where') && !animRef.current && !!viewRef.current; };
    const zoomAt = (f: number, cx: number, cy: number) => {
      const v = viewRef.current;
      if (!v) return;
      const base = fit(v.key).s;
      const s1 = Math.max(base, Math.min(base * 4, v.s * f));
      const k = s1 / v.s;
      fittedRef.current = false;
      viewRef.current = clamp({ ...v, s: s1, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k });
    };
    // Point touché dans le repère de mise en page de la scène (corrige la réduction d'un parent).
    const rel = (e: PointerEvent | MouseEvent | WheelEvent) => {
      const r = stage.getBoundingClientRect();
      const kx = r.width ? stage.clientWidth / r.width : 1;
      const ky = r.height ? stage.clientHeight / r.height : 1;
      return [(e.clientX - r.left) * kx, (e.clientY - r.top) * ky] as [number, number];
    };
    const onDown = (e: PointerEvent) => {
      down = [e.clientX, e.clientY];
      moved = false;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pd0 = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    };
    const onMove = (e: PointerEvent) => {
      const pv = pts.get(e.pointerId);
      if (!pv) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) moved = true;
      const m = live.current.mode;
      if (m === 'seat') {
        if (pts.size === 1) panoRef.current?.drag(e.clientX - pv[0], e.clientY - pv[1]);
        else if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd0) panoRef.current?.zoom(d / pd0); pd0 = d; }
        return;
      }
      if (!planMode()) return;
      const v = viewRef.current!;
      if (pts.size === 1 && moved) { fittedRef.current = false; viewRef.current = clamp({ ...v, tx: v.tx + e.clientX - pv[0], ty: v.ty + e.clientY - pv[1] }); }
      else if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); const r = stage.getBoundingClientRect(); if (pd0) zoomAt(d / pd0, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); pd0 = d; }
    };
    const onUp = (e: PointerEvent) => { pts.delete(e.pointerId); pd0 = 0; };
    const onWheel = (e: WheelEvent) => {
      const m = live.current.mode;
      if (m === 'seat') { e.preventDefault(); panoRef.current?.zoom(e.deltaY < 0 ? 1.06 : 1 / 1.06); return; }
      if (!planMode()) return;
      e.preventDefault();
      const [x, y] = rel(e);
      zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, x, y);
    };
    const onClick = (e: MouseEvent) => {
      if (moved) return; // un glissement n'est jamais pris pour un toucher
      if (props.embed) return; // aperçu de la Console : on regarde la salle, un toucher n'ouvre rien
      const m = live.current.mode;
      if (!(m === 'top' || m === 'zoom') || animRef.current || !viewRef.current) return;
      if (ovRef.current?.classList.contains('flying') || ovRef.current?.classList.contains('entering')) return;
      const [x, y] = rel(e);
      const v = viewRef.current;
      const im = imgSize(v.key);
      let best: { id: string; d: number } | null = null;
      for (const id of model.order) {
        const at = model.manifest.tables[id]?.at?.[v.key];
        if (!at) continue;
        const [cx, cy] = toScreen(v, im, at.c);
        const d = Math.hypot(x - cx, y - cy);
        if (d < Math.max(24, at.r * v.s * 1.25) && (!best || d < best.d)) best = { id, d };
      }
      if (best) { dispatch({ type: 'tapTable', table: best.id }); return; }
      const nx = (x - v.tx) / (im.width * v.s);
      const ny = (y - v.ty) / (im.height * v.s);
      if (v.key === 'top' && !zoneRef.current) {
        const s = model.sectors.find((sec) => sec.raw.poly?.top && inPoly([nx, ny], sec.raw.poly.top));
        if (s) dispatch({ type: 'tapZone', zone: s.id });
      } else {
        const fr = framesOf(model, v.key, im, zoneRef.current).find((f) => nx >= f.rect[0] && nx <= f.rect[2] && ny >= f.rect[1] && ny <= f.rect[3]);
        if (fr) dispatch({ type: 'tapCat', cat: fr.catIds[0] });
      }
    };
    const onDbl = (e: MouseEvent) => {
      if (!planMode()) return;
      const v = viewRef.current!;
      if (v.s > restView(v.key).s * 1.04) { const a = v; animRef.current = { a, b: restView(v.key), t0: performance.now(), ms: reduced ? 1 : 450, done: () => { fittedRef.current = true; } }; return; }
      const [x, y] = rel(e);
      zoomAt(2, x, y);
    };
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => stage.addEventListener(n, onUp as EventListener));
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('click', onClick);
    stage.addEventListener('dblclick', onDbl);
    return () => {
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointermove', onMove);
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => stage.removeEventListener(n, onUp as EventListener));
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('click', onClick);
      stage.removeEventListener('dblclick', onDbl);
    };
  });

  const refit = () => {
    const v = viewRef.current;
    if (!v || animRef.current) return;
    animRef.current = { a: v, b: () => restView(v.key), t0: performance.now(), ms: reduced ? 1 : 450, done: () => { fittedRef.current = true; } };
    setRefitOn(false);
  };

  // ── Réserver ──
  // « Réserver » : la salle s'efface par-dessus « Vos infos » et revient au retour (park.ts).
  const parkRoomNow = () => { if (ovRef.current) parkRoom(ovRef.current, panoRef.current?.snapshot() ?? null, market.event_id ?? vip3d.package_id, reduced); };

  const book = (tid: string | null, catId: string) => {
    const info = tid ? model.tables.get(tid) : null;
    const packId = info?.packId ?? model.cats.get(catId)?.packId;
    if (!packId) return;
    const guests = groupDone || group;
    track('vip_3d_table_chosen', { table_id: tid ?? undefined, category_id: catId, pack_id: packId, guests });
    parkRoomNow();
    props.onChoose({ tableId: model.clientPicks ? tid : null, packId, zoneId: catId, guests });
  };

  const share = async (tid: string) => {
    const n = tableNumber(tid) || tid;
    const { tableShareHref } = await import('./urls');
    const url = tableShareHref(props.eventHref, n);
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      try { await nav.share({ url, title: t('vip.res3d.share.text', { n, event: props.title }) }); return; } catch { /* annulé : rien */ return; }
    }
    try { await navigator.clipboard.writeText(url); } catch { /* pas de presse-papier : le lien reste affiché nulle part */ }
    showToast(t('vip.res3d.toast.copied'));
  };

  // ── Rendu ──
  const curInfo = curT ? model.tables.get(curT) : undefined;
  const curCat = curInfo?.catId ? model.cats.get(curInfo.catId) : undefined;
  const curSector = sectorOfTable(curT);
  const markLabel = (k?: Manifest3dMarkKind) => (k ? t(`vip.res3d.mark.${k}`) : '');
  const lookLabel = (k?: Manifest3dMarkKind) => (k ? t(`vip.res3d.look.${k}`) : '');

  const labels = (() => {
    if (mode === 'seat' || !on) return null;
    const key = scene.key;
    const zone = scene.zone;
    const out: JSX.Element[] = [];
    if (key === 'top' && !zone) {
      for (const s of model.sectors) {
        const at = s.raw.label_at?.top;
        if (!at) continue;
        const cats = s.catIds.map((c) => model.cats.get(c)!).filter(Boolean);
        const full = s.catIds.every((c) => catFull(model, c, states));
        out.push(
          <div key={`l-${s.id}`} className={`lbl${full ? ' full' : ''}`} data-ax={at[0]} data-ay={at[1]} style={{ ['--c' as string]: s.multi ? cats[0]?.rgb : cats[0]?.txt }}>
            <b>{s.name}</b>
            <small>
              {full ? t('vip.res3d.full') : s.multi
                ? cats.map((c, i) => <span key={c.id} style={{ color: `rgb(${c.txt})` }}>{i ? <br /> : null}{c.name} {catFull(model, c.id, states) ? t('vip.res3d.full') : c.price != null ? eur(c.price) : ''}</span>)
                : cats[0]?.price != null ? t('vip.res3d.from', { price: eur(cats[0].price) }) : ''}
            </small>
          </div>,
        );
      }
    } else {
      const zid = zone ?? model.sectors.find((x) => x.zoomKey === key)?.id ?? null;
      // Ancrages : la même source que le cadrage de la zone (model.zoneLabels).
      for (const l of zid ? zoneLabels(model, zid, key, imgSize(key)) : []) {
        const c = model.cats.get(l.catId);
        if (!c) continue;
        out.push(
          <div key={`l-${c.id}`} className={`lbl${l.up ? ' up' : ''}`} data-ax={l.at[0]} data-ay={l.at[1]} style={{ ['--c' as string]: c.txt }}>
            <b>{c.name}</b><small>{c.price != null ? t('vip.res3d.lbl.minimum', { price: eur(c.price) }) : t('vip.res3d.full')}</small>
          </div>,
        );
      }
    }
    for (const [i, m] of (model.manifest.marks[key] ?? []).entries()) out.push(<div key={`m-${i}`} className="mk" data-ax={m.at[0]} data-ay={m.at[1]}>{m.kind === 'entrance' ? edgeArrow(m.at, key === 'top') : ''}{markLabel(m.kind)}</div>);
    if (model.clientPicks) {
      for (const id of model.order) {
        const at = model.manifest.tables[id]?.at?.[key];
        // Numéros : ceux de la salle entière, ou ceux de la zone à l'écran seulement.
        const inZone = zone ? model.sectors.find((x) => x.id === zone)?.tableIds.includes(id) : key === 'top' || model.sectors.find((x) => x.zoomKey === key)?.tableIds.includes(id);
        if (!at || !inZone) continue;
        out.push(<div key={`n-${id}`} className="tn" data-ax={at.c[0]} data-ay={at.c[1]} data-r={at.r}>{model.tables.get(id)?.number}</div>);
      }
    }
    if (mode === 'where' && curT) {
      const at = model.manifest.tables[curT]?.at?.top;
      if (at) out.push(<div key="pin" className="pin" data-ax={at.c[0]} data-ay={at.c[1]} data-pin={at.r}>{model.clientPicks ? t('vip.res3d.t.title', { n: tableNumber(curT) }) : curCat?.name}</div>);
    }
    return out;
  })();

  const depositLine = (d: Deposit3d | null) => {
    if (!d) return null;
    if (d.kind === 'on_site') return <div><small>{t('vip.res3d.t.depositToday')}</small><b style={{ fontSize: 15 }}>{t('vip.res3d.t.onSite')}</b></div>;
    return <div><small>{d.kind === 'full' ? t('vip.res3d.t.payToday') : t('vip.res3d.t.depositToday')}</small><b style={{ fontSize: 15 }}>{eur(d.amount)}</b></div>;
  };

  const vtog = (mode === 'seat' || mode === 'where') && curInfo ? (
    <div className="vtog" role="group" aria-label={t('vip.res3d.t.viewType')}>
      <button type="button" className={mode === 'seat' ? 'on' : ''} disabled={!curInfo.hasSeat} aria-pressed={mode === 'seat'} onClick={() => mode === 'where' && curInfo.hasSeat && toWhere(false)}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></svg>{t('vip.res3d.t.seatView')}
      </button>
      <button type="button" className={mode === 'where' ? 'on' : ''} aria-pressed={mode === 'where'} onClick={() => mode === 'seat' && toWhere(true)}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="1.5" /><path d="M2 7h5V2M11 14V9h3" /></svg>{t('vip.res3d.t.onPlan')}
      </button>
    </div>
  ) : null;

  const tableCard = () => {
    if (!curInfo || !curT) return null;
    const st = states.get(curT)?.state ?? 'taken';
    const seats = curInfo.seats;
    const price = curInfo.price;
    const k = (
      <div className="k"><i style={{ background: curCat?.hex ?? '#9A9A9A' }} />{curSector?.multi ? `${curSector.name} · ` : ''}{curCat?.name}</div>
    );
    const ri = ring.indexOf(curT);
    const ringEl = mode === 'seat' && ring.length > 1 && model.clientPicks ? (
      <div className="tring" style={{ ['--rc' as string]: curCat?.hex }}>
        <span className="dots" aria-hidden="true">{ring.map((id) => <i key={id} className={id === curT ? 'on' : ''} />)}</span>{t('vip.res3d.t.ring', { i: ri + 1, n: ring.length })}
      </div>
    ) : null;
    const nums = st === 'free' && price != null ? (
      <div className="nums">
        <div><small>{t('vip.res3d.t.minimum')}</small><b>{eur(price)}</b></div>
        <div className="r"><small>{seats ? t('vip.res3d.t.upTo', { n: seats }) : ' '}</small><b>{perPerson(price, seats) != null ? t('vip.res3d.t.perPerson', { price: eur(perPerson(price, seats)!) }) : ''}</b></div>
        {depositLine(curInfo.deposit)}
      </div>
    ) : (
      <div className="nums">
        <div><small>{t('vip.res3d.t.minimumShort')}</small><b style={{ fontSize: 15 }}>{price != null ? eur(price) : '—'}</b></div>
        <div className="r"><small>{t('vip.res3d.t.places')}</small><b>{seats ?? '—'}</b></div>
      </div>
    );
    const freeSibs = curInfo.catId ? freeIn(catTableIds(model, curInfo.catId), states).filter((id) => id !== curT) : [];
    let body: JSX.Element;
    if (!model.clientPicks) {
      body = (
        <>
          <div className="note">{t('vip.res3d.t.clubPlaces')}</div>
          {curInfo.catId && !catFull(model, curInfo.catId, states) && !props.embed ? (
            <button type="button" className="btn-red" onClick={() => book(null, curInfo.catId!)}>{t('vip.res3d.t.bookZone', { zone: `${curSector?.multi ? `${curSector.name} · ` : ''}${curCat?.name ?? ''}` })}</button>
          ) : null}
        </>
      );
    } else if (st === 'taken' || st === 'blocked') {
      body = (
        <>
          <div className="warnline">{t('vip.res3d.t.taken')}</div>
          {freeSibs.length ? <div className="sibs">{freeSibs.map((id) => <button type="button" key={id} className="on" onClick={() => dispatch({ type: 'open', table: id, via: 'chip' })}>{t('vip.res3d.t.freeChip', { n: tableNumber(id) })}</button>)}</div> : null}
        </>
      );
    } else if (st === 'category_full') {
      body = <div className="warnline">{t('vip.res3d.t.full')}{model.waitlist ? ` · ${t('vip.res3d.z.waitlist')}` : ''}</div>;
    } else if (st === 'too_small') {
      body = (
        <>
          <div className="warnline">{t('vip.res3d.t.tooSmall', { cap: seats ?? '', g: groupDone || group })}</div>
          <button type="button" className="ghostbtn" onClick={() => { setFocusCat(null); setSeatOn(false); setZone(null); navRef.current = ROOM; setMode('top'); setFitted('top'); }}>{t('vip.res3d.t.bigger')}</button>
        </>
      );
    } else {
      body = (
        <>
          {props.embed ? null : <button type="button" className="btn-red" onClick={() => book(curT, curInfo.catId!)}>{t('vip.res3d.t.book', { n: curInfo.number })}</button>}
        </>
      );
    }
    let swipeX: number | null = null;
    return (
      <>
        {vtog}
        <div
          className="card"
          onPointerDown={(e) => { if (mode === 'seat') swipeX = e.clientX; }}
          onPointerUp={(e) => { if (mode === 'seat' && swipeX != null && Math.abs(e.clientX - swipeX) > 50 && ring.length > 1) { const i = ring.indexOf(curT); const d = e.clientX < swipeX ? 1 : -1; dispatch({ type: 'open', table: ring[(i + d + ring.length) % ring.length], via: 'arrow' }, d); } swipeX = null; }}
        >
          <div className="hd">
            <div>{k}<h3>{model.clientPicks ? t('vip.res3d.t.title', { n: curInfo.number }) : curCat?.name}</h3>{ringEl}</div>
            {model.clientPicks && !props.embed ? (
              <button type="button" className="share" aria-label={t('vip.res3d.t.share')} onClick={() => void share(curT)}>
                <svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 2v10M5.5 5.5 9 2l3.5 3.5M3.5 9.5V15h11V9.5" /></svg>
              </button>
            ) : null}
          </div>
          {nums}
          {body}
        </div>
      </>
    );
  };

  const compareCard = () => {
    if (!compare || !curT || !curInfo) return null;
    const other = model.tables.get(compare);
    if (!other) return null;
    const A = curCat;
    const B = other.catId ? model.cats.get(other.catId) : undefined;
    const d = (other.price ?? 0) - (curInfo.price ?? 0);
    const up = d > 0;
    const secName = (id: string) => { const s = sectorOfTable(id); return s?.multi ? `${s.name} · ` : ''; };
    const col = (id: string, info: typeof curInfo, C: typeof A, lab: string) => (
      <div className="cc" style={{ ['--c' as string]: C?.rgb }}>
        <small>{lab}</small><b>{t('vip.res3d.t.title', { n: info.number })}</b>
        <span className="k2"><i />{secName(id)}{C?.name}</span>
        <dl>
          <dt>{t('vip.res3d.cmp.minimum')}</dt><dd>{info.price != null ? eur(info.price) : '—'}</dd>
          <dt>{t('vip.res3d.cmp.places')}</dt><dd>{info.seats ?? '—'}</dd>
          <dt>{t('vip.res3d.cmp.deposit')}</dt><dd>{info.deposit?.kind === 'on_site' ? t('vip.res3d.cmp.onSite') : info.deposit ? eur(info.deposit.amount) : '—'}</dd>
        </dl>
      </div>
    );
    return (
      <div className="card cmp">
        <div className="ch">
          <span className={`pill ${up ? 'up' : 'down'}`}>{up ? '+' : '−'}{eur(Math.abs(d))}</span>
          <span className="why">{up ? '' : t('vip.res3d.cmp.downWhy', { d: eur(Math.abs(d)) })}</span>
          <button type="button" className="x" aria-label={t('vip.res3d.cmp.close')} onClick={() => setCompare(null)}>×</button>
        </div>
        <div className="cols">{col(curT, curInfo, A, t('vip.res3d.cmp.yours'))}<span className="vs" aria-hidden="true">→</span>{col(compare, other, B, up ? t('vip.res3d.cmp.better') : t('vip.res3d.cmp.cheaper'))}</div>
        <div className="cbtns">
          <button type="button" className="ghostbtn" onClick={() => setCompare(null)}>{t('vip.res3d.cmp.keep', { n: curInfo.number })}</button>
          <button type="button" className="whitebtn" onClick={() => { track(up ? 'vip_3d_upsell_taken' : 'vip_3d_downsell_taken', { table_id: curT, other_table_id: compare, delta: d }); dispatch({ type: 'open', table: compare, via: 'chip' }); }}>{t('vip.res3d.cmp.see', { n: other.number })}</button>
        </div>
      </div>
    );
  };

  const openCompare = (other: string) => {
    if (!curT) return;
    const tag = tagOf(model, curT, other, states);
    track(tag.delta > 0 ? 'vip_3d_upsell_viewed' : 'vip_3d_downsell_viewed', { table_id: curT, other_table_id: other, delta: tag.delta });
    setCompare(other);
  };

  const sheet = (() => {
    if (mode === 'group') {
      const n = groupFit;
      return (
        <div className="gstep">
          <div className="k">{t('vip.res3d.g.kicker')}</div>
          <h3 id="v3d-gtitle">{t('vip.res3d.g.title')}</h3>
          <div className="gcount">
            <button type="button" aria-label={t('vip.res3d.g.less')} disabled={group <= 1} onClick={() => setGroup((g) => Math.max(1, g - 1))}>−</button>
            <div className="gnum"><b aria-live="polite">{group}</b><small>{group > 1 ? t('vip.res3d.g.people') : t('vip.res3d.g.person')}</small></div>
            <button type="button" className="p" aria-label={t('vip.res3d.g.more')} disabled={group >= MAX_GROUP} onClick={() => setGroup((g) => Math.min(MAX_GROUP, g + 1))}>+</button>
          </div>
          <button type="button" className="btn-red" disabled={!n} onClick={() => void reveal()}>
            {n ? (n > 1 ? t('vip.res3d.g.seeN', { n, g: group }) : t('vip.res3d.g.see1', { g: group })) : t('vip.res3d.g.none', { g: group })}
          </button>
        </div>
      );
    }
    if (mode === 'top' || mode === 'zoom') {
      const g = groupDone || group;
      const zs = model.sectors.find((s) => s.id === zoomSector);
      const head = (
        <div className="sk"><span>{mode === 'zoom' && zs ? (zs.multi ? t('vip.res3d.s.prices', { zone: zs.name, n: zs.catIds.length }) : zs.name) : t('vip.res3d.s.zones')}</span><span>{g ? t('vip.res3d.groupN', { n: g }) : ''}</span></div>
      );
      let cards: JSX.Element[];
      if (mode === 'zoom' && zs) {
        cards = catCards(model, zs, states).map((c) => (
          <button type="button" key={c.catId} className={`zc${focusCat === c.catId ? ' on' : ''}`} style={{ ['--c' as string]: c.rgb, opacity: c.fit ? undefined : 0.45 }} onClick={() => dispatch({ type: 'tapCat', cat: c.catId })}>
            <span className="zk"><i />{c.name}</span>
            <b>{c.price != null ? eur(c.price) : t('vip.res3d.full')}</b>
            <small>{c.fit ? (c.fit > 1 ? t('vip.res3d.z.tablesForN', { n: c.fit, g }) : t('vip.res3d.z.tablesFor1', { n: c.fit, g })) : t('vip.res3d.z.upTo', { n: c.seats ?? '' })}</small>
          </button>
        ));
      } else {
        cards = sectorCards(model, states).map((c) => {
          const dot = c.multi ? <i style={{ background: `linear-gradient(${c.colors.join(',')})` }} /> : <i />;
          if (c.full) {
            return (
              <button type="button" key={c.sectorId} className="zc full" style={{ ['--c' as string]: model.cats.get(model.sectors.find((s) => s.id === c.sectorId)!.catIds[0])?.rgb }} onClick={() => dispatch({ type: 'tapZone', zone: c.sectorId })}>
                <span className="zk">{dot}{c.name}</span><b>{t('vip.res3d.full')}</b><small>{model.waitlist ? t('vip.res3d.z.waitlist') : ' '}</small>
              </button>
            );
          }
          const price = c.price == null ? '' : c.multi ? t('vip.res3d.from', { price: eur(c.price) }) : eur(c.price);
          const sub = c.multi
            ? (c.fit > 1 ? t('vip.res3d.z.pricesTablesN', { p: c.prices, n: c.fit }) : t('vip.res3d.z.pricesTables1', { p: c.prices, n: c.fit }))
            : (c.fit > 1 ? t('vip.res3d.z.tablesForN', { n: c.fit, g }) : t('vip.res3d.z.tablesFor1', { n: c.fit, g }));
          return (
            <button type="button" key={c.sectorId} className={`zc${focusSector === c.sectorId ? ' on' : ''}`} style={{ ['--c' as string]: c.rgb, opacity: c.fit ? undefined : 0.45 }} onClick={() => dispatch({ type: 'tapZone', zone: c.sectorId })}>
              <span className="zk">{dot}{c.name}</span><b>{price}</b><small>{c.fit ? sub : t('vip.res3d.z.tooSmall', { g })}</small>
            </button>
          );
        });
      }
      return <>{head}<div className="cards">{cards}</div></>;
    }
    if (compare) return compareCard();
    return tableCard();
  })();

  const listSheet = (
    <div className={`listsheet${listOpen ? ' on' : ''}`} aria-hidden={!listOpen}>
      <h4>{t('vip.res3d.l.title')}</h4>
      {model.clientPicks
        ? model.sectors.flatMap((s) => s.catIds).map((c) => {
            const cat = model.cats.get(c)!;
            return catTableIds(model, c).map((id) => {
              const info = model.tables.get(id)!;
              const st = states.get(id)?.state;
              const lab = st === 'free' ? t('vip.res3d.l.free') : st === 'too_small' ? t('vip.res3d.l.small') : st === 'blocked' ? t('vip.res3d.l.blocked') : st === 'category_full' ? t('vip.res3d.l.full') : t('vip.res3d.l.taken');
              return (
                <button type="button" key={id} className="lrow" disabled={st === 'blocked'} onClick={() => { setListOpen(false); dispatch({ type: 'open', table: id, via: 'list' }); }}>
                  <i style={{ background: cat.hex }} />
                  <span className="t"><b>{t('vip.res3d.t.title', { n: info.number })}</b><small>{cat.name} · {info.price != null ? eur(info.price) : '—'} · {info.seats ?? '—'} pers.</small></span>
                  <span className="s" style={{ color: st === 'free' ? '#4ade80' : '#9A9A9A' }}>{lab}</span>
                </button>
              );
            });
          })
        : model.sectors.flatMap((s) => s.catIds).map((c) => {
            const cat = model.cats.get(c)!;
            const full = catFull(model, c, states);
            return (
              <button type="button" key={c} className="lrow" disabled={full} onClick={() => { setListOpen(false); const first = catTableIds(model, c)[0]; if (first) dispatch({ type: 'open', table: first, via: 'list' }); }}>
                <i style={{ background: cat.hex }} />
                <span className="t"><b>{cat.name}</b><small>{cat.price != null ? eur(cat.price) : '—'}</small></span>
                <span className="s" style={{ color: full ? '#9A9A9A' : '#4ade80' }}>{full ? t('vip.res3d.l.full') : t('vip.res3d.l.free')}</span>
              </button>
            );
          })}
    </div>
  );

  const ovCls = ['v3d', 'v3d-ov', contained && 'contained', props.embed && 'embed', on && 'on', entering && 'entering', flying && 'flying', swap && 'swap', seatOn && mode === 'seat' && 'seat', flat && 'flatmode', mode === 'where' && 'whereon', compare && 'cmpon', listOpen && 'listing']
    .filter(Boolean).join(' ');
  const g = groupDone || 0;

  const ov = (
    <div ref={ovRef} className={ovCls} role={contained ? 'region' : 'dialog'} aria-modal={contained ? undefined : true} aria-label={t('vip.res3d.dialog')}>
      <div ref={stageRef} className="stage">
        <canvas ref={planRef} className="plan" aria-hidden="true" />
        <canvas ref={glRef} className={`gl ${switchCls}`} style={seatHidden ? { opacity: 0 } : undefined} aria-hidden="true" />
        <div ref={flatRef} className={`flat ${switchCls}`} style={seatHidden ? { opacity: 0 } : undefined} aria-hidden="true" />
        <div ref={pmarksRef} className="pmarks">
          {seatMarks.map((m, i) => {
            if (!m.table) return <div key={`k${i}`} className="pm"><b>{markLabel(m.kind)}</b><i /><em /></div>;
            const other = model.tables.get(m.table)!;
            const C = other.catId ? model.cats.get(other.catId) : undefined;
            const tag = curT ? tagOf(model, curT, m.table, states) : { tone: 'off' as const, delta: 0, off: 'taken' as const };
            const val = tag.tone === 'off' ? (tag.off === 'small' ? t('vip.res3d.tag.max', { n: other.seats ?? '' }) : t('vip.res3d.tag.taken')) : tag.tone === 'same' ? t('vip.res3d.tag.same') : `${tag.delta > 0 ? '+' : '−'}${eur(Math.abs(tag.delta))}`;
            return (
              <div key={`t${m.table}`} className={`pm tg ${tag.tone}${compare === m.table ? ' sel' : ''}`} style={{ ['--c' as string]: C?.rgb ?? '255,255,255' }}>
                <button
                  type="button"
                  aria-label={t('vip.res3d.tag.aria', { n: other.number, zone: C?.name ?? '', value: val })}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (tag.tone === 'same') dispatch({ type: 'open', table: m.table!, via: 'tag' });
                    else if (tag.tone !== 'off') openCompare(m.table!);
                    else showToast(tag.off === 'small' ? t('vip.res3d.t.tooSmall', { cap: other.seats ?? '', g: groupDone || group }) : t('vip.res3d.toast.taken', { n: other.number }));
                  }}
                >
                  <span className="n"><i />{t('vip.res3d.t.title', { n: other.number })}</span><span className="d">{val}</span>
                </button>
                <i className="tgs" /><em />
              </div>
            );
          })}
        </div>
        <div ref={labelsRef} className="labels" data-k={scene.key}>{labels}</div>
        <video ref={flyRef} className="fly" muted playsInline preload="auto" aria-hidden="true" />
      </div>
      <div className="obar" ref={obarRef}>
        <button ref={backRef} type="button" className="ib" aria-label={t('vip.res3d.back')} onClick={goBack}>{ARROW_BACK}</button>
        <div className="ottl"><b>{props.title}</b><small>{props.subtitle}</small></div>
        {props.embed ? null : <button type="button" className={`chip${g ? ' on' : ''}`} aria-label={t('vip.res3d.g.title')} onClick={() => { if (mode === 'top' || mode === 'zoom' || mode === 'group') openGroupStep(); }}>
          {USERS}<span>{mode === 'group' || g ? t('vip.res3d.groupN', { n: mode === 'group' ? group : g }) : t('vip.res3d.group')}</span>
        </button>}
        <button type="button" className="chip" aria-expanded={listOpen} onClick={() => setListOpen((o) => !o)}>{t('vip.res3d.list')}</button>
      </div>
      {mode === 'seat' && seatMarks.some((m) => m.kind) ? (
        <div className="looks">
          {seatMarks.filter((m) => m.kind).map((m, i) => <button type="button" key={i} onClick={() => panoRef.current?.lookAt(m.u, { reduced })}>{lookLabel(m.kind)}</button>)}
          <button type="button" onClick={() => panoRef.current?.lookAt(arrivalU(model.manifest.tables[curT ?? '']?.seat), { reduced })}>{t('vip.res3d.look.center')}</button>
        </div>
      ) : null}
      <div className={`snav${mode === 'seat' && ring.length > 1 && model.clientPicks ? ' has' : ''}`} aria-label={t('vip.res3d.t.switch')}>
        <button type="button" aria-label={t('vip.res3d.t.prev')} onClick={() => stepSeat(-1)}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 3.5 5.5 9l5.5 5.5" /></svg>
        </button>
        <button type="button" aria-label={t('vip.res3d.t.next')} onClick={() => stepSeat(1)}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3.5 12.5 9 7 14.5" /></svg>
        </button>
      </div>
      <button type="button" className={`refit${refitOn && (mode === 'top' || mode === 'zoom' || mode === 'where') ? ' on' : ''}`} aria-label={t('vip.res3d.refitAria')} onClick={refit}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" /></svg>{t('vip.res3d.refit')}
      </button>
      <div ref={sheetRef} className="sheet" aria-labelledby={mode === 'group' ? 'v3d-gtitle' : undefined}>{sheet}</div>
      {listSheet}
      <div className={`toast${toast ? ' on' : ''}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
  // Hors cadre de la Console : à la racine du document, jamais sous la boîte qui glisse de la page (PublicPage), qui ferait
  // d'un calque « fixe » un calque de la hauteur de la page pendant le glissement (audit du 18/12, C1).
  return contained || typeof document === 'undefined' ? ov : createPortal(ov, document.body);
}
