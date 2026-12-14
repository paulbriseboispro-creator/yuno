// DÉMO TEMPORAIRE (14/12/2026), voir `src/lib/demo3d.ts`. Textes en dur, en français : la simulation
// l'est aussi. À retirer avec la vraie mise en place de la réservation 3D.
import { useEffect, useRef, useState } from 'react';

const BASE = '/demo3d/oui-jadore/';
// Taille de casanova/top.webp (plan vu de haut, vertical).
const TOP_W = 1755;
const TOP_H = 2700;

const ZONES: { name: string; color: string; price: string; state: string; full?: boolean }[] = [
  { name: 'Backstage', color: '#F2B23C', price: 'min. 400 €', state: '4 libres' },
  { name: 'Patio', color: '#B388FF', price: 'min. 320 €', state: '3 libres' },
  { name: 'Pista', color: '#3A3A3E', price: '—', state: 'Complet', full: true },
];

export function Demo3dCard({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="overflow-hidden rounded-[18px] border border-white/[0.08] bg-white/[0.04]">
      <button
        type="button"
        onClick={onOpen}
        aria-label="Réserver une table : ouvrir la salle"
        className="relative block w-full overflow-hidden bg-black"
        style={{ aspectRatio: `${TOP_H} / ${TOP_W}` }}
      >
        {/* Plan vertical montré couché : l'image tournée d'un quart de tour remplit exactement le cadre. */}
        <img
          src={`${BASE}casanova/top.webp`}
          alt=""
          className="absolute left-1/2 top-1/2 h-auto max-w-none"
          style={{ width: `${(TOP_W / TOP_H) * 100}%`, transform: 'translate(-50%, -50%) rotate(90deg) scale(1.12)' }}
        />
        <span className="absolute left-3 top-3 rounded-md border border-white/20 bg-black/60 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
          Vue 3D
        </span>
      </button>
      <div className="divide-y divide-white/[0.06] px-4">
        {ZONES.map((z) => (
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
          <span>Réserver une table</span>
          <span className="font-semibold normal-case tracking-normal text-white/85">dès 320 €</span>
        </button>
      </div>
    </div>
  );
}

export function Demo3dOverlay({ onClose }: { onClose: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let alive = true;
    // Lu par fetch puis posé en srcDoc : une navigation vers ce fichier serait rattrapée par le service worker
    // d'un navigateur qui a déjà ouvert le site (il servirait l'application à la place).
    fetch(`${BASE}index.html`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => { if (alive) setHtml(t.replace('<head>', `<head><base href="${BASE}">`).replace('href="casanova/fonts.css"', `href="${BASE}casanova/fonts.css"`)); })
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
  }, []);

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 2147483000, background: '#000', opacity: shown ? 1 : 0, transition: 'opacity .25s ease' }}
    >
      {html && (
        <iframe
          title="Réserver une table"
          srcDoc={html}
          onLoad={() => setShown(true)}
          allow="autoplay; fullscreen"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, background: '#000' }}
        />
      )}
    </div>
  );
}
