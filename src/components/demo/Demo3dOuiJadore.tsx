// DÉMO TEMPORAIRE (14/12/2026), voir `src/lib/demo3d.ts`. Textes en dur (français / anglais), comme la
// simulation. À retirer avec la vraie mise en place de la réservation 3D.
import { useEffect, useRef, useState } from 'react';

const BASE = '/demo3d/oui-jadore/';
// Taille de casanova/top.webp (plan vu de haut, vertical).
const TOP_W = 1755;
const TOP_H = 2700;

const GOLD = '#F2B23C';
const VIOLET = '#B388FF';
const OFF = '#6B6B70';

// Centre de chaque table sur top.webp (casanova/scene.json), en fraction de l'image.
const TABLES: { id: string; x: number; y: number; color: string; off?: boolean }[] = [
  { id: '1', x: 0.73699, y: 0.30784, color: GOLD },
  { id: '2', x: 0.73699, y: 0.38137, color: GOLD },
  { id: '3', x: 0.73699, y: 0.45392, color: GOLD },
  { id: '4', x: 0.73699, y: 0.52745, color: GOLD },
  { id: '5', x: 0.84297, y: 0.60147, color: VIOLET },
  { id: '6', x: 0.84297, y: 0.66912, color: VIOLET },
  { id: '7', x: 0.84297, y: 0.73676, color: VIOLET },
  { id: '8', x: 0.5674, y: 0.52107, color: OFF, off: true },
  { id: '9', x: 0.39304, y: 0.52107, color: OFF, off: true },
];

type Lang = 'fr' | 'en';
const langOf = (l: string | undefined): Lang => (l === 'en' ? 'en' : 'fr');

const WORDS = {
  fr: { tag: 'Vue 3D', open: 'Réserver une table : ouvrir la salle', book: 'Réserver une table', from: 'dès 320 €', free: 'libres', full: 'Complet', title: 'Réserver une table' },
  en: { tag: '3D view', open: 'Book a table: open the room', book: 'Book a table', from: 'from 320 €', free: 'free', full: 'Sold out', title: 'Book a table' },
} as const;

export function Demo3dCard({ onOpen, lang }: { onOpen: () => void; lang?: string }) {
  const w = WORDS[langOf(lang)];
  useEffect(() => { preloadDemo3d(lang); }, [lang]);
  const zones = [
    { name: 'Backstage', color: GOLD, price: 'min. 400 €', state: `4 ${w.free}`, full: false },
    { name: 'Patio', color: VIOLET, price: 'min. 320 €', state: `3 ${w.free}`, full: false },
    { name: 'Pista', color: '#3A3A3E', price: '—', state: w.full, full: true },
  ];
  return (
    <div className="overflow-hidden rounded-[18px] border border-white/[0.08] bg-white/[0.04]">
      <button
        type="button"
        onClick={onOpen}
        aria-label={w.open}
        className="relative block w-full overflow-hidden bg-black"
        style={{ aspectRatio: '3 / 2' }}
      >
        <style>{'@keyframes yd3b{0%,100%{opacity:.55;transform:translate(-50%,-50%) scale(.92)}50%{opacity:1;transform:translate(-50%,-50%) scale(1.08)}}'}</style>
        {/* Même cadrage que la simulation (landView) : la salle couchée d'un quart de tour, entrée à gauche, centrée.
            `demo3d-plan` est lu par la simulation : le pivot part de ce cadre et y revient. */}
        <div id="demo3d-plan" className="absolute inset-0">
        <div
          className="absolute left-1/2 top-1/2"
          style={{ width: `${((TOP_W * 1.02) / 1800 / 1.5) * 100}%`, aspectRatio: `${TOP_W} / ${TOP_H}`, transform: 'translate(-50%, -50%) rotate(-90deg)' }}
        >
          <img src={`${BASE}casanova/top.webp`} alt="" className="absolute inset-0 h-full w-full" />
          {TABLES.map((t) => (
            <i
              key={t.id}
              className="absolute block rounded-full"
              style={{
                left: `${t.x * 100}%`,
                top: `${t.y * 100}%`,
                width: '7.4%',
                aspectRatio: '1 / 1',
                transform: 'translate(-50%, -50%)',
                border: `2px solid ${t.color}`,
                background: t.off ? 'rgba(20,20,22,.72)' : `${t.color}55`,
                boxShadow: t.off ? 'none' : `0 0 10px 2px ${t.color}aa`,
                animation: t.off ? undefined : `yd3b 2.6s ease-in-out ${Number(t.id) * 0.18}s infinite`,
              }}
            />
          ))}
        </div>
        </div>
        <span className="absolute left-3 top-3 rounded-md border border-white/20 bg-black/60 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
          {w.tag}
        </span>
      </button>
      <div className="divide-y divide-white/[0.06] px-4">
        {zones.map((z) => (
          <div key={z.name} className={`flex items-center gap-3 py-2.5 text-[13px] ${z.full ? 'text-white/40' : 'text-white'}`}>
            <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: z.color }} />
            <span className="flex-1 font-semibold">{z.name}</span>
            <span className="text-white/60">{z.price}</span>
            <span className="w-[64px] text-right text-white/60">{z.state}</span>
          </div>
        ))}
      </div>
      <div className="p-4 pt-3">
        <button
          type="button"
          onClick={onOpen}
          className="flex h-12 w-full items-center justify-between rounded-full bg-[#E8192C] px-5 text-[13px] font-bold uppercase tracking-[0.06em] text-white active:scale-[0.99]"
        >
          <span>{w.book}</span>
          <span className="font-semibold normal-case tracking-normal text-white/85">{w.from}</span>
        </button>
      </div>
    </div>
  );
}

let htmlCache: Partial<Record<Lang, Promise<string>>> = {};
function loadHtml(l: Lang): Promise<string> {
  if (!htmlCache[l]) {
    htmlCache[l] = fetch(`${BASE}${l === 'en' ? 'index.en.html' : 'index.html'}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => t.replace('<head>', `<head><base href="${BASE}">`).replace('href="casanova/fonts.css"', `href="${BASE}casanova/fonts.css"`))
      .catch((e) => { htmlCache = { ...htmlCache, [l]: undefined }; throw e; });
  }
  return htmlCache[l] as Promise<string>;
}
export function preloadDemo3d(lang?: string) { loadHtml(langOf(lang)).catch(() => undefined); }

export function Demo3dOverlay({ onClose, lang }: { onClose: () => void; lang?: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const l = langOf(lang);

  useEffect(() => {
    let alive = true;
    // Lu par fetch puis posé en srcDoc : une navigation vers ce fichier serait rattrapée par le service worker
    // d'un navigateur qui a déjà ouvert le site (il servirait l'application à la place).
    loadHtml(l)
      .then((t) => { if (alive) setHtml(t); })
      .catch(() => { if (alive) closeRef.current(); });
    const onMsg = (e: MessageEvent) => { if (e.data === 'yuno-demo3d:close') closeRef.current(); };
    window.addEventListener('message', onMsg);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      alive = false;
      window.removeEventListener('message', onMsg);
      document.body.style.overflow = prev;
    };
  }, [l]);

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 2147483000, background: 'transparent', visibility: shown ? 'visible' : 'hidden' }}
    >
      {html && (
        <iframe
          title={WORDS[l].title}
          srcDoc={html}
          onLoad={() => setShown(true)}
          allow="autoplay; fullscreen"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, background: 'transparent', colorScheme: 'dark' }}
        />
      )}
    </div>
  );
}
