// DÉMO TEMPORAIRE (14/12/2026) : la réservation de table en 3D montrée sur la page Billets de la soirée
// « Après Ski By OUI.JADORE » (salle Casanova), en attendant la vraie mise en place (docs/refonte, zone
// Réservation 3D). Rien n'est branché : c'est la simulation validée par Paul, ouverte par-dessus la page.
// Visible seulement par le lien privé (`?demo3d=1`, gardé pour l'appareil) : le public ne voit rien.
// À RETIRER avec `src/components/demo/Demo3dOuiJadore.tsx` et `public/demo3d/` quand la vraie 3D est en ligne.

const KEY = 'yuno:demo3d';
const DEMO_EVENT_ID = '2dc6d5e1-cddc-420b-9ceb-f6640f034dac';

function readFlag(): boolean {
  try {
    const v = new URLSearchParams(window.location.search).get('demo3d');
    if (v === '1') window.localStorage.setItem(KEY, '1');
    if (v === '0') window.localStorage.removeItem(KEY);
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

// Lu au démarrage : le lien privé peut pointer sur la page de la soirée, le drapeau doit survivre à la navigation.
let flag = typeof window === 'undefined' ? false : readFlag();

export function demo3dFor(eventId: string | null | undefined): boolean {
  if (!eventId || eventId !== DEMO_EVENT_ID) return false;
  if (!flag && typeof window !== 'undefined') flag = readFlag();
  return flag;
}
