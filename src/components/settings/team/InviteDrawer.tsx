/**
 * Fenêtre « Inviter quelqu'un » (maquette Réglages, section Équipe) : e-mail,
 * nom, rôle(s), et pour un manager ses droits. La page décide de ce que chaque
 * rôle exige (nom obligatoire, langue de l'e-mail) et de la fonction appelée :
 * le tiroir ne fait que recueillir.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { emptyRights, type ManagerRightKey, type ManagerRights } from './managerRights';
import { ManagerRightsEditor } from './ManagerRightsEditor';
import type { TeamRoleId } from './teamFilters';
import { Btn, Chip, FieldTitle, Note, ROLE_DESC_KEY, ROLE_LABEL_KEY, SelectField, T2, TeamDrawer, TextField } from './ui';

export type InviteLang = 'fr' | 'en' | 'es';

export interface InvitePayload {
  email: string;
  name: string;
  roles: TeamRoleId[];
  rights: ManagerRights;
  language: InviteLang;
}

export interface InviteRoleOption { id: TeamRoleId; locked?: string }

export function InviteDrawer({
  open, onClose, roles, multi, defaultRole, nameMode, showLanguage, blocked, extra, onSubmit, grantable = null,
}: {
  open: boolean;
  onClose: () => void;
  roles: InviteRoleOption[];
  /** Club : plusieurs rôles à la fois. Organisateur : un seul (il choisit la fonction appelée). */
  multi: boolean;
  defaultRole: TeamRoleId;
  /** Le champ nom selon les rôles choisis : facultatif, obligatoire, ou absent. */
  nameMode: (roles: TeamRoleId[]) => 'optional' | 'required' | 'none';
  showLanguage: (roles: TeamRoleId[]) => boolean;
  /** Raison qui empêche d'envoyer (plafond de l'offre…), affichée dans le pied. */
  blocked?: string | null;
  /** Options propres à une Console, sous les rôles. */
  extra?: (roles: TeamRoleId[]) => ReactNode;
  onSubmit: (p: InvitePayload) => Promise<boolean>;
  /** Manager qui invite : droits qu'il peut donner (null = propriétaire, sans limite). */
  grantable?: Set<ManagerRightKey> | null;
}) {
  const { t, language } = useLanguage();
  const consoleLang: InviteLang = language === 'en' || language === 'es' ? language : 'fr';
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<TeamRoleId[]>([defaultRole]);
  const [rights, setRights] = useState<ManagerRights>(emptyRights());
  const [lang, setLang] = useState<InviteLang>(consoleLang);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail(''); setName(''); setPicked([defaultRole]); setRights(emptyRights()); setLang(consoleLang); setSending(false);
  }, [open, defaultRole, consoleLang]);

  const mode = nameMode(picked);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const canSend = !blocked && emailOk && picked.length > 0 && (mode !== 'required' || name.trim().length > 0);

  const toggle = (r: TeamRoleId) => {
    if (!multi) { setPicked([r]); return; }
    setPicked((cur) => (cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r]));
  };

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    const ok = await onSubmit({ email: email.trim(), name: name.trim(), roles: picked, rights, language: lang });
    setSending(false);
    if (ok) onClose();
  };

  return (
    <TeamDrawer
      open={open}
      onClose={onClose}
      busy={sending}
      kicker={t('team.title')}
      title={t('team.invite.title')}
      closeLabel={t('team.close')}
      footer={
        <>
          {blocked && <p className="min-w-0 flex-1 text-[12.5px]" style={{ color: T2 }}>{blocked}</p>}
          <span className="flex-1" />
          <Btn tone="red" onClick={send} disabled={!canSend || sending}>
            {sending && <Loader2 className="h-4 w-4 animate-spin" />}{t('team.invite.send')}
          </Btn>
        </>
      }
    >
      <div>
        <FieldTitle>{t('team.invite.email')}</FieldTitle>
        <TextField type="email" value={email} onChange={setEmail} placeholder={t('team.invite.emailPh')} autoFocus />
      </div>
      {mode !== 'none' && (
        <div>
          <FieldTitle hint={mode === 'optional' ? t('team.invite.optional') : undefined}>
            {t(mode === 'required' ? 'team.invite.fullName' : 'team.invite.firstName')}
          </FieldTitle>
          <TextField value={name} onChange={setName} />
        </div>
      )}
      <div>
        <FieldTitle hint={multi ? t('team.invite.rolesHint') : undefined}>{t('team.invite.role')}</FieldTitle>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('team.invite.role')}>
          {roles.map((r) => (
            <Chip key={r.id} on={picked.includes(r.id)} disabled={!!r.locked} locked={r.locked} onClick={() => toggle(r.id)}>
              {t(ROLE_LABEL_KEY[r.id])}
            </Chip>
          ))}
        </div>
        {picked.filter((r) => r !== 'manager').map((r) => (
          <p key={r} className="mt-1.5 text-[12.5px]" style={{ color: T2 }}>
            <b style={{ fontWeight: 600 }}>{t(ROLE_LABEL_KEY[r])}</b> · {t(ROLE_DESC_KEY[r])}
          </p>
        ))}
      </div>
      {picked.includes('manager') && <ManagerRightsEditor value={rights} onChange={setRights} grantable={grantable} />}
      {extra?.(picked)}
      {showLanguage(picked) && (
        <div>
          <FieldTitle>{t('team.invite.lang')}</FieldTitle>
          <SelectField value={lang} onChange={(e) => setLang(e.target.value as InviteLang)} aria-label={t('team.invite.lang')} className="max-w-[220px]">
            <option value="fr">Français</option>
            <option value="en">English</option>
            <option value="es">Español</option>
          </SelectField>
        </div>
      )}
      <Note>{t('team.invite.note')}</Note>
    </TeamDrawer>
  );
}
