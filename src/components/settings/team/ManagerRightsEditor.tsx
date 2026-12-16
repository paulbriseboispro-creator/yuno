/**
 * Les droits d'un manager : trois préréglages, puis chaque droit, rangé en
 * quatre groupes. Un préréglage ne fait que cocher des cases ; le réglage reste
 * modifiable droit par droit. Même éditeur à l'invitation et sur « Droits ».
 *
 * `grantable` : quand c'est un MANAGER qui règle (Console Manager), il ne donne
 * que les droits qu'il a lui-même ; les autres sont grisés et les préréglages
 * ne les cochent pas. Le serveur refuse de toute façon (`manager_cannot_grant`).
 */
import { useLanguage } from '@/contexts/LanguageContext';
import {
  CURRENT_RIGHTS_LIVE, RIGHT_GROUPS, RIGHTS_PRESETS, applyPreset, countGranted, matchingPreset, rightLabelKey, visibleRightKeys,
  type ManagerRightKey, type ManagerRights,
} from './managerRights';
import { rightsCountText } from './teamFilters';
import { Chip, FieldTitle, INNER_BG, F_BORDER, T2, T3 } from './ui';

export function ManagerRightsEditor({ value, onChange, disabled, grantable = null }: {
  value: ManagerRights;
  onChange: (next: ManagerRights) => void;
  disabled?: boolean;
  grantable?: Set<ManagerRightKey> | null;
}) {
  const { t, language } = useLanguage();
  const live = CURRENT_RIGHTS_LIVE;
  const visible = new Set(visibleRightKeys(live));
  const preset = matchingPreset(value, live, grantable);
  const limited = !!grantable && [...visible].some((k) => !grantable.has(k));

  return (
    <div className="flex flex-col gap-3">
      <div>
        <FieldTitle hint={rightsCountText(countGranted(value, live), visible.size, t, language)}>
          {t('team.rights.title')}
        </FieldTitle>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('team.rights.presets')}>
          {RIGHTS_PRESETS.map((p) => (
            <Chip key={p} on={preset === p} disabled={disabled} onClick={() => onChange(applyPreset(value, p, live, grantable))}>
              {t(`team.preset.${p}`)}
            </Chip>
          ))}
        </div>
        <p className="mt-1.5 text-[12.5px]" style={{ color: T3 }}>{t(limited ? 'team.rights.limitedHint' : 'team.rights.hint')}</p>
      </div>
      {RIGHT_GROUPS.map((g) => {
        const keys = g.keys.filter((k) => visible.has(k));
        if (keys.length === 0) return null;
        return (
          <div key={g.id} className="rounded-[14px] px-4 py-3.5" style={{ background: INNER_BG, border: `1px solid ${F_BORDER}` }}>
            <h3 className="mb-2 text-[13px] font-semibold" style={{ color: T2 }}>{t(`team.group.${g.id}`)}</h3>
            <div className="flex flex-wrap gap-1.5">
              {keys.map((k) => {
                const locked = !!grantable && !grantable.has(k);
                return (
                  <Chip
                    key={k}
                    on={value[k]}
                    disabled={disabled || locked}
                    title={locked ? t('team.rights.notYours') : undefined}
                    onClick={() => onChange({ ...value, [k]: !value[k] })}
                  >
                    {t(rightLabelKey(k))}
                  </Chip>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
