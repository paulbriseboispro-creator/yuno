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

/** « Économie de données » du téléphone : la page garde alors le plan 2D (SPEC 2.5). */
export function prefersSaveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return c?.saveData === true;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
