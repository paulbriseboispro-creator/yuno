import { describe, expect, it } from 'vitest';
import { VIP_MODULES } from '@/i18n/locales/vip/modules';
import en from '@/i18n/locales/en';
import fr from '@/i18n/locales/fr';
import es from '@/i18n/locales/es';
import { VIP_PAGES } from '../routes';

describe('section vip', () => {
  it('aucune clé définie dans deux modules, trois langues non vides, préfixe vip.', () => {
    const seen = new Map<string, string>();
    for (const [mod, dict] of Object.entries(VIP_MODULES)) {
      for (const [key, triple] of Object.entries(dict)) {
        expect(seen.get(key), `${key} défini dans ${seen.get(key)} et ${mod}`).toBeUndefined();
        seen.set(key, mod);
        expect(key.startsWith('vip.'), key).toBe(true);
        expect(triple).toHaveLength(3);
        for (const s of triple) expect(s.trim().length, key).toBeGreaterThan(0);
      }
    }
  });
  it('chaque page a son titre (section vip) et son entrée de menu (dictionnaire principal)', () => {
    const socle = VIP_MODULES.socle;
    for (const p of VIP_PAGES) {
      expect(socle[p.titleKey], p.titleKey).toBeDefined();
      for (const dict of [en, fr, es]) expect(dict[p.navKey], p.navKey).toBeTruthy();
    }
    for (const dict of [en, fr, es]) expect(dict['sidebar.group.vip']).toBe('VIP');
  });
});
