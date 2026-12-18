/**
 * Chargement de l'aperçu 3D de la page Billets : un nouvel essai avant d'abandonner, rien en « économie de données »,
 * et une patience qui couvre un réseau de salle (mesure du 18/12 : 4,07 s pour l'aperçu, contre un ancien délai de 4 s).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadViewWithRetry, prefersSaveData, preloadVip3dPreview } from '../assets';
import { PREVIEW_PATIENCE_MS } from '../Vip3dTables';
import type { EventVip3d } from '../types';

const pkg = { storage_prefix: 'v-x/p/', manifest: { views: { top: { image: 'top.webp', light: 'top_light.webp', size: [10, 10] } } } } as unknown as EventVip3d;
const view = { image: {} as HTMLImageElement, light: null };

const nav = (globalThis as { navigator?: Navigator }).navigator;
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('loadViewWithRetry', () => {
  it('redemande une image en échec une fois, puis rend la vue', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('vip3d_image')).mockResolvedValueOnce(view);
    await expect(loadViewWithRetry(pkg, 'top', 2, 0, load)).resolves.toBe(view);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('abandonne après le dernier essai', async () => {
    const load = vi.fn().mockRejectedValue(new Error('vip3d_image'));
    await expect(loadViewWithRetry(pkg, 'top', 2, 0, load)).rejects.toThrow('vip3d_image');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('ne réessaie pas une vue absente du paquet (ce n\'est pas le réseau)', async () => {
    const load = vi.fn().mockRejectedValue(new Error('vip3d_view'));
    await expect(loadViewWithRetry(pkg, 'top', 3, 0, load)).rejects.toThrow('vip3d_view');
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('préchargement et patience', () => {
  it('la patience couvre largement l\'aperçu mesuré sur un réseau de salle', () => {
    expect(PREVIEW_PATIENCE_MS).toBeGreaterThanOrEqual(3 * 4070);
  });

  it('ne précharge rien en « économie de données » ni sans paquet', () => {
    vi.stubGlobal('navigator', { ...(nav ?? {}), connection: { saveData: true } });
    expect(prefersSaveData()).toBe(true);
    const spy = vi.fn();
    vi.stubGlobal('Image', spy);
    preloadVip3dPreview(pkg);
    preloadVip3dPreview(null);
    expect(spy).not.toHaveBeenCalled();
  });
});
