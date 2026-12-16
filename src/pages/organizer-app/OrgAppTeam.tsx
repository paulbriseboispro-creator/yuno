/**
 * Équipe d'une organisation (Console Organisateur `/organizer-app/team`).
 *
 * Une seule liste, même forme que la Console Club : l'équipe administrative
 * (admin, éditeur, scanneur : `org_members`, `invite-org-member`) et le staff
 * de nuit (videur, hôte VIP, vestiaire : `org_staff`, `invite-staff`), avec les
 * invitations en attente comme des lignes. Le rôle choisi dans « Inviter
 * quelqu'un » décide de la fonction appelée.
 *
 * Droits inchangés : l'équipe administrative reste au FONDATEUR (`org_members`
 * n'accepte d'écriture que de `organizer_user_id = auth.uid()`), ses lignes et
 * ses rôles ne s'affichent donc que pour lui ; le staff accepte un admin
 * d'équipe (`invite-staff` vérifie `is_org_team_member(…, 'admin')`).
 * Les anciens `?tab=team|staff` posent le filtre.
 */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { useActingOrganizer } from '@/hooks/useActingOrganizer';
import { useLanguage } from '@/contexts/LanguageContext';
import { Switch } from '@/components/ui/switch';
import { OrgPage, OrgPageHeader, OrgCard, DarkInput, OrgButton } from '@/components/org-ui';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { GenerateOnboardingLinkButton, type OnboardingRole } from '@/components/onboarding/GenerateOnboardingLinkButton';
import { capturePosthog } from '@/lib/posthog';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { useCrmLimitToast } from '@/hooks/useCrmLimitToast';
import { InviteDrawer, type InvitePayload, type InviteRoleOption } from '@/components/settings/team/InviteDrawer';
import { TeamTable, type TeamRow } from '@/components/settings/team/TeamTable';
import { callInvite, outcomeText, teamDbErrorText } from '@/components/settings/team/edge';
import { filterFromParams, filtersFor, sentAgo, type TeamFilter, type TeamRoleId } from '@/components/settings/team/teamFilters';
import { Btn, FieldTitle, INNER_BG, BORDER, Note, ROLE_ACCESS_KEY, ROLE_DESC_KEY, ROLE_LABEL_KEY, T1, T2, T3, TeamDrawer } from '@/components/settings/team/ui';

type TeamRole = 'admin' | 'editor' | 'scanner';
type StaffRole = 'barman' | 'bouncer' | 'cloakroom' | 'vip_host';
const TEAM_ROLES: readonly TeamRoleId[] = ['admin', 'editor', 'scanner'];

interface Member {
  id: string; member_email: string; member_user_id: string | null; role: TeamRole;
  invitation_status: 'pending' | 'accepted' | 'revoked'; created_at: string;
  can_view_finance: boolean; can_refund: boolean; can_export: boolean; can_manage_team: boolean;
}

interface Staff {
  id: string; email: string; display_name: string | null; role: StaffRole;
  invitation_status: 'pending' | 'accepted' | 'revoked'; created_at: string; user_id: string | null;
}

interface PendingStaffInvite { id: string; email: string; role: StaffRole; created_at: string }

type MemberPerm = 'can_view_finance' | 'can_refund' | 'can_export' | 'can_manage_team';
const MEMBER_PERMS: MemberPerm[] = ['can_view_finance', 'can_refund', 'can_export', 'can_manage_team'];

type Opened = { kind: 'member'; m: Member } | { kind: 'staff'; s: Staff } | null;

export default function OrgAppTeam() {
  const { organizerId, isOwner } = useActingOrganizer();
  const { t, language } = useLanguage();
  const limitToast = useCrmLimitToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [members, setMembers] = useState<Member[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [pendingStaff, setPendingStaff] = useState<PendingStaffInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [opened, setOpened] = useState<Opened>(null);

  const filter = filterFromParams({ role: searchParams.get('role'), tab: searchParams.get('tab') }, 'organizer', isOwner);
  const setFilter = (f: TeamFilter) => {
    const next = new URLSearchParams(searchParams);
    next.delete('tab');
    if (f === 'all') next.delete('role'); else next.set('role', f);
    setSearchParams(next, { replace: true });
  };

  // Prix du vestiaire (soirées sans club) : lu dans organizer_profiles, écrit
  // par la RPC set_organizer_cloakroom_price (fondateur seulement).
  const [cloakPrice, setCloakPrice] = useState('');
  const [savingCloakPrice, setSavingCloakPrice] = useState(false);
  useEffect(() => {
    if (!organizerId) return;
    (supabase as unknown as SupabaseClient)
      .from('organizer_profiles').select('cloakroom_price').eq('user_id', organizerId).maybeSingle()
      .then(({ data }) => {
        const v = (data as { cloakroom_price: number | null } | null)?.cloakroom_price;
        setCloakPrice(v != null ? String(v) : '');
      });
  }, [organizerId]);
  const saveCloakPrice = async () => {
    const value = Number(cloakPrice.replace(',', '.'));
    if (!Number.isFinite(value) || value < 0 || value > 100) { toast.error(t('team.cloak.invalid')); return; }
    setSavingCloakPrice(true);
    const { data, error } = await (supabase as unknown as SupabaseClient).rpc('set_organizer_cloakroom_price', { p_price: value });
    setSavingCloakPrice(false);
    if (error || !data) toast.error(t('team.cloak.saveError'));
    else toast.success(t('team.cloak.saved'));
  };

  const load = useCallback(async () => {
    if (!organizerId) return;
    const [{ data: m }, { data: s }, { data: invs }] = await Promise.all([
      supabase.from('org_members').select('*').eq('organizer_user_id', organizerId).order('created_at', { ascending: false }),
      supabase.from('org_staff').select('*').eq('organizer_user_id', organizerId).order('created_at', { ascending: false }),
      supabase.from('staff_invitations').select('id, email, role, created_at')
        .eq('organizer_user_id', organizerId).eq('status', 'pending').order('created_at', { ascending: false }),
    ]);
    setMembers(((m ?? []) as Member[]).filter((x) => x.invitation_status !== 'revoked'));
    setStaff((s ?? []) as Staff[]);
    setPendingStaff((invs ?? []) as PendingStaffInvite[]);
    setLoading(false);
  }, [organizerId]);

  useEffect(() => { void load(); }, [load]);

  // ── Invitation ────────────────────────────────────────────────────────────
  const staffOptions: InviteRoleOption[] = [
    { id: 'bouncer' }, { id: 'vip_host' }, { id: 'cloakroom' },
    // Pilier boissons en pause : pas de barman (src/lib/drinksPillar.ts).
    ...(DRINKS_PILLAR_LIVE ? [{ id: 'barman' as const }] : []),
  ];
  const inviteRoles: InviteRoleOption[] = isOwner
    ? [{ id: 'admin' }, { id: 'editor' }, { id: 'scanner' }, ...staffOptions]
    : staffOptions;
  const isTeamRole = (r: TeamRoleId) => TEAM_ROLES.includes(r);
  const defaultRole: TeamRoleId =
    filter === 'door' ? 'bouncer' : filter === 'cloakroom' ? 'cloakroom' : filter === 'vip' ? 'vip_host'
      : isOwner && filter !== 'staff' ? 'editor' : 'bouncer';

  const handleInvite = async (p: InvitePayload): Promise<boolean> => {
    if (!organizerId) return false;
    const role = p.roles[0];
    const team = isTeamRole(role);
    const out = team
      ? await callInvite('invite-org-member', { email: p.email, role })
      : await callInvite('invite-staff', { email: p.email, display_name: p.name, role, organizer_user_id: organizerId, language: p.language });
    if (!out.ok) {
      if (!limitToast(out.errorMessage)) toast.error(outcomeText(t, out, 'team.err.generic'));
      return false;
    }
    capturePosthog('team_member_invited', { scope: 'organizer', role, kind: team ? 'team' : 'staff', organizer_user_id: organizerId });
    toast.success(out.alreadyLinked ? t('team.toast.alreadyLinked') : t('team.toast.sent'));
    void load();
    return true;
  };

  const resendMember = async (m: Member) => {
    const out = await callInvite('invite-org-member', { email: m.member_email, role: m.role, resend: true });
    if (out.ok) toast.success(t('team.toast.resent'));
    else toast.error(outcomeText(t, out, 'team.err.generic'));
  };
  const resendStaff = async (inv: PendingStaffInvite) => {
    if (!organizerId) return;
    const out = await callInvite('invite-staff', { email: inv.email, role: inv.role, organizer_user_id: organizerId, resend: true });
    if (out.ok) toast.success(t('team.toast.resent'));
    else toast.error(outcomeText(t, out, 'team.err.generic'));
  };
  const cancelStaffInvite = async (id: string) => {
    const { data, error } = await supabase.from('staff_invitations').update({ status: 'revoked' }).eq('id', id).select('id');
    if (error) toast.error(teamDbErrorText(t, error, 'common.error'));
    else if (!data?.length) toast.error(t('team.err.nothingUpdated'));
    else { toast.success(t('team.toast.inviteCancelled')); void load(); }
  };
  const removeMember = async (id: string): Promise<boolean> => {
    const { data, error } = await supabase.from('org_members').delete().eq('id', id).select('id');
    if (error) { toast.error(teamDbErrorText(t, error, 'common.error')); return false; }
    if (!data?.length) { toast.error(t('team.err.nothingUpdated')); return false; }
    toast.success(t('team.toast.removed')); void load(); return true;
  };
  const removeStaff = async (id: string): Promise<boolean> => {
    const { data, error } = await supabase.from('org_staff').delete().eq('id', id).select('id');
    if (error) { toast.error(teamDbErrorText(t, error, 'common.error')); return false; }
    if (!data?.length) { toast.error(t('team.err.nothingUpdated')); return false; }
    toast.success(t('team.toast.removed')); void load(); return true;
  };

  // ── Lignes ────────────────────────────────────────────────────────────────
  const small = '!px-3 !py-1.5 !text-[13px]';
  const resendBtn = (onClick: () => void) => (
    <Btn tone="default" className={small} onClick={onClick} title={t('owner.resendInvite')}>
      <RefreshCw className="h-3.5 w-3.5" />{t('team.action.resend')}
    </Btn>
  );
  const cancelBtn = (onClick: () => void) => (
    <Btn tone="ghost" className="!px-2.5 !py-1.5" onClick={onClick} aria-label={t('owner.cancelInvite')} title={t('owner.cancelInvite')}>
      <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--acc-ff5c63)' }} />
    </Btn>
  );

  const memberAccess = (m: Member): { access: string; note?: string } => {
    if (m.role === 'editor') {
      const on = MEMBER_PERMS.filter((k) => m[k]).map((k) => t(`team.orgPerm.${k}`));
      return { access: t(ROLE_DESC_KEY.editor), note: on.length ? on.join(', ') : undefined };
    }
    return { access: t(ROLE_ACCESS_KEY[m.role] ?? ROLE_DESC_KEY[m.role]) };
  };

  const rows: TeamRow[] = [];
  if (isOwner) {
    for (const m of members) {
      const pending = m.invitation_status !== 'accepted';
      const { access, note } = memberAccess(m);
      rows.push({
        key: `m:${m.id}`,
        name: m.member_email,
        email: m.member_email,
        sub: pending ? sentAgo(m.created_at, t, language) : t('team.active'),
        roles: [m.role],
        pending,
        access,
        accessNote: pending ? undefined : note,
        onOpen: pending ? undefined : () => setOpened({ kind: 'member', m }),
        actions: pending ? (
          <>{resendBtn(() => void resendMember(m))}{cancelBtn(() => void removeMember(m.id))}</>
        ) : (
          <Btn tone="default" className={small} onClick={() => setOpened({ kind: 'member', m })}>
            {m.role === 'scanner' ? t('team.action.edit') : t('team.action.rights')}
          </Btn>
        ),
      });
    }
  }
  for (const s of staff) {
    rows.push({
      key: `s:${s.id}`,
      name: s.display_name ?? s.email,
      email: s.email,
      sub: s.email,
      roles: [s.role],
      pending: false,
      // Pilier boissons en pause : un barman déjà en place reste listé, sans « Bar ».
      access: s.role === 'barman' && !DRINKS_PILLAR_LIVE ? '' : t(ROLE_ACCESS_KEY[s.role] ?? ROLE_DESC_KEY[s.role]),
      onOpen: () => setOpened({ kind: 'staff', s }),
      actions: <Btn tone="default" className={small} onClick={() => setOpened({ kind: 'staff', s })}>{t('team.action.edit')}</Btn>,
    });
  }
  for (const inv of pendingStaff) {
    rows.push({
      key: `i:${inv.id}`,
      name: inv.email,
      email: inv.email,
      sub: sentAgo(inv.created_at, t, language),
      roles: [inv.role],
      pending: true,
      access: t('owner.inviteWaiting'),
      actions: <>{resendBtn(() => void resendStaff(inv))}{cancelBtn(() => void cancelStaffInvite(inv.id))}</>,
    });
  }

  if (loading) return <OwnerPageSkeleton variant="list" />;

  const onboardingRoles = (['barman', 'bouncer', 'cloakroom'] satisfies OnboardingRole[])
    .filter((r) => DRINKS_PILLAR_LIVE || r !== 'barman');

  return (
    <OrgPage>
      <OrgPageHeader
        title={t('team.title')}
        subtitle={t(isOwner ? 'team.sub.org' : 'team.sub.orgStaff')}
        actions={
          <>
            {organizerId && (
              <GenerateOnboardingLinkButton
                roles={onboardingRoles}
                organizerUserId={organizerId}
                variant="outline"
                size="sm"
                buttonLabel={t('team.inviteLink')}
                className="rounded-[12px] text-[13.5px]"
              />
            )}
            <Btn tone="red" onClick={() => setInviteOpen(true)}>{t('team.invite.open')}</Btn>
          </>
        }
      />

      {/* Prix du vestiaire des soirées SANS club (dans un club, c'est le prix du club). Fondateur seulement. */}
      {isOwner && staff.some((s) => s.role === 'cloakroom') && (
        <OrgCard className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{t('team.cloak.title')}</p>
              <p style={{ color: T3, fontSize: 12 }}>{t('team.cloak.hint')}</p>
            </div>
            <div className="flex items-center gap-2">
              <DarkInput type="number" value={cloakPrice} onChange={setCloakPrice} placeholder="4" />
              <OrgButton variant="secondary" onClick={saveCloakPrice} disabled={savingCloakPrice}>
                {savingCloakPrice ? <Loader2 className="h-4 w-4 animate-spin" /> : t('team.save')}
              </OrgButton>
            </div>
          </div>
        </OrgCard>
      )}

      <TeamTable
        rows={rows}
        filters={filtersFor('organizer', isOwner)}
        filter={filter}
        onFilter={setFilter}
        q={q}
        onQ={setQ}
        showLastAction={false}
        emptyLabel={t('team.empty.org')}
      />

      <InviteDrawer
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roles={inviteRoles}
        multi={false}
        defaultRole={defaultRole}
        nameMode={(r) => (r[0] && isTeamRole(r[0]) ? 'none' : 'required')}
        showLanguage={(r) => !!r[0] && !isTeamRole(r[0])}
        onSubmit={handleInvite}
      />

      <OrgPersonDrawer
        opened={opened}
        onClose={() => setOpened(null)}
        onMemberChanged={(m) => { setOpened({ kind: 'member', m }); void load(); }}
        removeMember={removeMember}
        removeStaff={removeStaff}
      />
    </OrgPage>
  );
}

/**
 * Le tiroir d'une personne : pour un admin / éditeur, ses permissions
 * granulaires (enregistrées au geste, comme avant) ; pour tous, le retrait.
 */
function OrgPersonDrawer({ opened, onClose, onMemberChanged, removeMember, removeStaff }: {
  opened: Opened;
  onClose: () => void;
  onMemberChanged: (m: Member) => void;
  removeMember: (id: string) => Promise<boolean>;
  removeStaff: (id: string) => Promise<boolean>;
}) {
  const { t } = useLanguage();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const openedKey = opened ? (opened.kind === 'member' ? `m:${opened.m.id}` : `s:${opened.s.id}`) : null;
  useEffect(() => { setConfirm(false); setBusy(false); }, [openedKey]);
  if (!opened) return null;

  const name = opened.kind === 'member' ? opened.m.member_email : opened.s.display_name ?? opened.s.email;
  const role: TeamRoleId = opened.kind === 'member' ? opened.m.role : opened.s.role;

  const setPerm = async (m: Member, k: MemberPerm, v: boolean) => {
    const { data, error } = await supabase.from('org_members').update({ [k]: v } as TablesUpdate<'org_members'>).eq('id', m.id).select('id');
    if (error) { toast.error(teamDbErrorText(t, error, 'common.error')); return; }
    if (!data?.length) { toast.error(t('team.err.nothingUpdated')); return; }
    toast.success(t('team.toast.updated'));
    onMemberChanged({ ...m, [k]: v });
  };

  const remove = async () => {
    setBusy(true);
    const ok = opened.kind === 'member' ? await removeMember(opened.m.id) : await removeStaff(opened.s.id);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <TeamDrawer
      open
      onClose={onClose}
      busy={busy}
      kicker={t(role === 'barman' && !DRINKS_PILLAR_LIVE ? 'team.filter.staff' : ROLE_LABEL_KEY[role])}
      title={name}
      subtitle={opened.kind === 'staff' && opened.s.display_name ? opened.s.email : undefined}
      closeLabel={t('team.close')}
      footer={confirm ? (
        <>
          <p className="min-w-0 flex-1 text-[12.5px]" style={{ color: T2 }}>
            {t(opened.kind === 'staff' ? 'team.remove.confirmStaff' : 'team.remove.confirm').replace('{name}', name)}
          </p>
          <Btn tone="ghost" onClick={() => setConfirm(false)} disabled={busy}>{t('owner.cancel')}</Btn>
          <Btn tone="red" onClick={() => void remove()} disabled={busy}>{t('team.remove.yes')}</Btn>
        </>
      ) : (
        <Btn tone="ghost" onClick={() => setConfirm(true)}>
          <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--acc-ff5c63)' }} />{t('team.remove.action')}
        </Btn>
      )}
    >
      {(role !== 'barman' || DRINKS_PILLAR_LIVE) && <Note>{t(ROLE_DESC_KEY[role])}</Note>}
      {opened.kind === 'member' && (opened.m.role === 'editor' || opened.m.role === 'admin') && (
        <div>
          <FieldTitle>{t('team.orgPerm.title')}</FieldTitle>
          <div className="flex flex-col gap-2">
            {MEMBER_PERMS.map((k) => (
              <div key={k} className="flex items-center justify-between gap-3 rounded-[12px] p-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                <span style={{ color: T2, fontSize: 13 }}>{t(`team.orgPerm.${k}`)}</span>
                <Switch
                  checked={opened.m[k]}
                  disabled={opened.m.role === 'admin'}
                  onCheckedChange={(v) => void setPerm(opened.m, k, v)}
                  aria-label={t(`team.orgPerm.${k}`)}
                />
              </div>
            ))}
          </div>
          {opened.m.role === 'admin' && <p className="mt-2 text-[12px]" style={{ color: T3 }}>{t('team.orgPerm.adminAll')}</p>}
        </div>
      )}
    </TeamDrawer>
  );
}
