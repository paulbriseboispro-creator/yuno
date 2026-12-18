/**
 * Images et vidéos d'un paquet 3D : lues dans le seau public `vip-3d` (jamais dans le bundle), chargées une fois par
 * adresse et gardées en mémoire tant que la page vit. La page Billets ne charge que la vue de haut et son masque ; le
 * reste arrive à la demande (vue rapprochée à l'ouverture du calque, vue assise et vol quand on va à une table).
 */
import { packageFileUrl } from './urls';
import type { EventVip3d } from './types';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';

/** Adresse publique d'un fichier du paquet. */
export function fileUrl(vip3d: Pick<EventVip3d, 'storage_prefix'>, file: string): string {
  return packageFileUrl(SUPABASE_URL, vip3d, file);
}

const images = new Map<string, HTMLImageElement>();
const loading = new Map<string, Promise<HTMLImageElement>>();

/** Une image, chargée une seule fois (CORS anonyme : elle sert de texture et de masque sur canvas). */
export function loadImage(src: string): Promise<HTMLImageElement> {
  const done = images.get(src);
  if (done) return Promise.resolve(done);
  let p = loading.get(src);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => { images.set(src, img); resolve(img); };
      img.onerror = () => { loading.delete(src); reject(new Error('vip3d_image')); };
      img.src = src;
    });
    loading.set(src, p);
  }
  return p;
}

/** L'image si elle est déjà là (dessin synchrone). */
export function imageIfLoaded(src: string): HTMLImageElement | null {
  return images.get(src) ?? null;
}

/** Une vue fixe : image + masque des lumières. */
export async function loadView(vip3d: EventVip3d, key: string): Promise<{ image: HTMLImageElement; light: HTMLImageElement | null }> {
  const v = vip3d.manifest.views[key];
  if (!v) throw new Error('vip3d_view');
  const [image, light] = await Promise.all([
    loadImage(fileUrl(vip3d, v.image)),
    v.light ? loadImage(fileUrl(vip3d, v.light)).catch(() => null) : Promise.resolve(null),
  ]);
  return { image, light };
}

/** Attente entre deux essais d'une image qui a échoué (réseau de salle : une coupure courte n'est pas une panne). */
export const RETRY_DELAY_MS = 1200;

/**
 * Une vue fixe, avec un nouvel essai si l'image échoue (une image en échec sort du cache : le second appel la redemande).
 * Le masque des lumières reste facultatif : sans lui la vue se dessine quand même.
 */
export async function loadViewWithRetry(
  vip3d: EventVip3d, key: string, tries = 2, wait = RETRY_DELAY_MS, load: typeof loadView = loadView,
): Promise<{ image: HTMLImageElement; light: HTMLImageElement | null }> {
  for (let k = 1; ; k++) {
    try {
      return await load(vip3d, key);
    } catch (e) {
      if (k >= tries || (e instanceof Error && e.message === 'vip3d_view')) throw e;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/**
 * Précharge l'aperçu de la page Billets (vue de haut + masque) dès qu'on sait que la soirée a un paquet : depuis la page
 * de la soirée, ou dès la lecture du paquet sur la page Billets, avant même que la section s'affiche. Les images restent
 * en mémoire pour toute la visite. Jamais en « économie de données ». Ne lève jamais.
 */
export function preloadVip3dPreview(vip3d: EventVip3d | null | undefined): void {
  if (!vip3d || prefersSaveData() || !vip3d.manifest?.views?.top) return;
  void loadViewWithRetry(vip3d, 'top').catch(() => undefined);
}

/** « Économie de données » du téléphone : la page garde alors le plan 2D (SPEC 2.5). */
export function prefersSaveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return c?.saveData === true;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
