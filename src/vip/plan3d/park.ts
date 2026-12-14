/**
 * La salle « parquée » sous le paiement (maquette, `.ov.parked`) : « Réserver la table N » efface la salle en 0,32 s
 * par-dessus « Vos infos » ; Retour la fait revenir aussitôt, sur la même vue. Le paiement est une autre page, donc une
 * copie figée du calque (la toile WebGL en image) reste en mémoire le temps de l'aller-retour, posée sous le vrai calque
 * (z-index 999) : quand la salle se rouvre par-dessus, il n'y a ni couture ni écran de chargement.
 */
const FADE = 'opacity .32s ease';

/** Table à rouvrir au retour du paiement (la salle revient assise à cette table). */
export const resumeKey = (eventId: string) => `yuno.vip3d.resume.${eventId}`;
let parked: { el: HTMLElement; eventId: string } | null = null;

/** Copie le calque, l'efface en fondu, la garde pour le retour. */
export function parkRoom(ov: HTMLElement, snapshot: string | null, eventId: string, reduced: boolean) {
  dropParked(true);
  const ghost = ov.cloneNode(true) as HTMLElement;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
  ghost.querySelectorAll('button, a, input').forEach((e) => e.setAttribute('tabindex', '-1'));
  const gl = ghost.querySelector('canvas.gl');
  if (gl && snapshot) {
    const img = document.createElement('img');
    img.src = snapshot;
    img.alt = '';
    img.className = gl.className;
    img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
    gl.replaceWith(img);
  }
  ghost.querySelectorAll('video').forEach((v) => v.remove());
  Object.assign(ghost.style, { pointerEvents: 'none', zIndex: '999', opacity: '1', transition: 'none' });
  document.body.appendChild(ghost);
  parked = { el: ghost, eventId };
  if (reduced) { ghost.style.opacity = '0'; return; }
  // Deux images plus tard (la page de paiement est montée), le fondu part.
  requestAnimationFrame(() => requestAnimationFrame(() => { ghost.style.transition = FADE; ghost.style.opacity = '0'; }));
}

/** Retour du paiement : la salle revient en 0,32 s, pendant que la page Billets se charge dessous. */
export function unparkRoom(eventId: string, reduced: boolean): boolean {
  if (!parked || parked.eventId !== eventId) return false;
  const el = parked.el;
  el.style.transition = reduced ? 'none' : FADE;
  requestAnimationFrame(() => { el.style.opacity = '1'; });
  // Filet : si la salle ne se rouvre pas, la copie s'efface d'elle-même.
  window.setTimeout(() => { if (parked?.el === el) dropParked(); }, 8000);
  return true;
}

/** La vraie salle est là (ou on est parti ailleurs) : la copie s'en va. */
export function dropParked(now = false) {
  const p = parked;
  if (!p) return;
  parked = null;
  if (now) { p.el.remove(); return; }
  p.el.style.transition = FADE;
  p.el.style.opacity = '0';
  window.setTimeout(() => p.el.remove(), 400);
}
