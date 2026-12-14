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

// La carte « Tables VIP » est celle de la simulation (plan vivant, étiquettes, liste des zones, bouton), rendue
// dans un petit cadre transparent ; elle demande l'ouverture par message, le pivot part de son plan.
export function Demo3dCard({ onOpen, lang }: { onOpen: () => void; lang?: string }) {
  const l = langOf(lang);
  const [html, setHtml] = useState<string | null>(null);
  const [h, setH] = useState(0);
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  useEffect(() => {
    let alive = true;
    loadHtml(l).then((t) => { if (alive) setHtml(t.replace('<head>', '<head><script>window.__Q="?s=c1&bare=1&card=1"</script>')); }).catch(() => undefined);
    const onMsg = (e: MessageEvent) => {
      if (e.data === 'yuno-demo3d:open') openRef.current();
      else if (e.data && typeof e.data === 'object' && e.data.t === 'yuno-demo3d:h' && typeof e.data.h === 'number') setH(e.data.h);
    };
    window.addEventListener('message', onMsg);
    return () => { alive = false; window.removeEventListener('message', onMsg); };
  }, [l]);
  return (
    <div style={{ minHeight: h ? undefined : 320 }}>
      {html && (
        <iframe
          id="demo3d-cardframe"
          title={WORDS[l].book}
          srcDoc={html}
          scrolling="no"
          style={{ display: 'block', width: '100%', height: h || 320, border: 0, background: 'transparent', colorScheme: 'dark', overflow: 'hidden' }}
        />
      )}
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
