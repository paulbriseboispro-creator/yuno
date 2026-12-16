import { describe, expect, it } from 'vitest';
import pros from '@/i18n/locales/admin/modules/pros';
import { discoveryAction } from '../discoveryRules';

describe('discoveryAction', () => {
  it('proposes nothing without a readable state or for an agency', () => {
    expect(discoveryAction(null)).toBeNull();
    expect(discoveryAction({ supported: false })).toBeNull();
  });

  it('hides a visible account and shows a hidden one', () => {
    expect(discoveryAction({ supported: true, kind: 'venue', hidden: false })).toEqual({
      hide: true, label: 'adm.pros.disc.club.hide', body: 'adm.pros.disc.club.hideBody',
    });
    expect(discoveryAction({ supported: true, kind: 'org', hidden: true })).toEqual({
      hide: false, label: 'adm.pros.disc.org.show', body: 'adm.pros.disc.org.showBody',
    });
  });

  it('every key it can return exists in the three languages', () => {
    for (const kind of ['venue', 'org'] as const) {
      for (const hidden of [false, true]) {
        const a = discoveryAction({ supported: true, kind, hidden })!;
        for (const k of [a.label, a.body]) {
          expect(pros[k], k).toHaveLength(3);
          expect(pros[k].every((s: string) => s.length > 0 && !s.includes('—')), k).toBe(true);
        }
      }
    }
  });
});
