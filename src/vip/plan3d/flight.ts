/**
 * Un vol de caméra (vidéo rendue dans Blender, muette, lue en ligne) entre deux vues. Il part du rectangle de la vue de
 * départ et finit sur celui de l'arrivée. Une vidéo qui ne démarre pas en 2,5 s, ou « Réduire les animations » : pas de
 * vol, la page fait un fondu (SPEC 2.5). Vidéos `muted playsinline` (WebView iOS, navigateur d'Instagram).
 */
export interface FlightRect {
  /** Hauteur de l'image de la vidéo à l'écran. */
  h: number;
  cx: number;
  cy: number;
}

export const FLIGHT_START_TIMEOUT_MS = 2500;
/** Courbe des vols (maquette). */
export const FLIGHT_EASING = 'cubic-bezier(.55,0,.18,1)';

/**
 * Joue `src` dans l'élément vidéo. Résout à la fin du vol ; rejette si le vol n'a pas démarré à temps (l'appelant fait
 * alors un fondu). `aspect` : largeur ÷ hauteur de la vidéo, lu sur la vidéo quand elle le connaît.
 */
export function playFlight(video: HTMLVideoElement, src: string, from: FlightRect, to: FlightRect | null): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let done = false;
    const fail = () => { if (!done) { done = true; cleanup(); reject(new Error('vip3d_flight')); } };
    const timer = window.setTimeout(fail, FLIGHT_START_TIMEOUT_MS);
    const cleanup = () => { window.clearTimeout(timer); video.oncanplaythrough = null; video.onerror = null; video.onended = null; };
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.onerror = fail;
    const go = () => {
      if (done) return;
      window.clearTimeout(timer);
      video.oncanplaythrough = null;
      const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 1080 / 1662;
      // Le cadre est posé UNE fois à la taille d'arrivée ; le vol ne bouge que `transform` (la carte graphique le fait,
      // sans recalcul de mise en page à chaque image : audit du 18/12, C6).
      const base = to ?? from;
      const w = base.h * aspect;
      Object.assign(video.style, { width: `${w}px`, height: `${base.h}px`, left: `${base.cx - w / 2}px`, top: `${base.cy - base.h / 2}px`, transformOrigin: '50% 50%', transform: flightTransform(from, base) });
      video.classList.add('on');
      video.play().catch(fail);
      if (to && typeof video.animate === 'function') {
        video.animate([{ transform: flightTransform(from, base) }, { transform: flightTransform(to, base) }], { duration: (video.duration || 2) * 1000, easing: FLIGHT_EASING, fill: 'forwards' });
      }
      const finish = () => { if (!done) { done = true; cleanup(); window.clearTimeout(stall); resolve(); } };
      // Une vidéo qui cale en route ne bloque jamais : on arrive à la place une seconde et demie après sa fin prévue.
      const stall = window.setTimeout(finish, ((video.duration || 2) + 1.5) * 1000);
      video.onended = finish;
    };
    video.oncanplaythrough = go;
    video.src = src;
    video.load();
    try { video.currentTime = 0; } catch { /* certaines WebView refusent avant les métadonnées */ }
  });
}

/** Transformation qui pose le cadre `base` sur le rectangle `r` (même centre, même hauteur). */
export function flightTransform(r: FlightRect, base: FlightRect): string {
  return `translate(${r.cx - base.cx}px, ${r.cy - base.cy}px) scale(${r.h / base.h})`;
}

/** Cache la vidéo (fondu court de la feuille de style), puis efface son animation. */
export function hideFlight(video: HTMLVideoElement) {
  video.classList.remove('on');
  window.setTimeout(() => { video.getAnimations?.().forEach((a) => a.cancel()); video.style.transform = ''; }, 250);
}
