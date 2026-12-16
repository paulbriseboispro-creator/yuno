/**
 * Équipe d'un club (Console Club `/owner/staff`, Console Manager `/manager/staff`).
 *
 * Une seule liste : managers, videurs, vestiaire, hôtes VIP, et les invitations
 * en attente comme des lignes de la même liste. Un manager s'invite ici comme le
 * reste du staff, par e-mail (`invite-staff`), et ses droits se règlent par
 * « Droits ». La page Managers n'existe plus (`/owner/managers` y renvoie, filtre
 * Managers posé). Onglet Activité inchangé.
 *
 * Compte Yuno CRM pur (`useAccountProduct().isCrm`) : managers seulement, sans
 * lien d'invitation ni onglet Activité (les rôles de porte n'y existent pas).
 *
 * Rien n'a changé dans les écritures : invitation par rôle (`invite-staff`),
 * droits du manager par upsert sur `manager_permissions` (mêmes 23 colonnes),
 * retrait d'un rôle sur `user_roles`, suppression par `delete-employee`,
 * intitulé par `owner_set_staff_title`.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { Activity, Check, Lock, Pencil, RefreshCw, Tag as TagIcon, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TeamActivityTab } from '@/components/owner/staff/TeamActivityTab';
import { useLanguage } from '@/contexts/LanguageContext';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { useVenueContext } from '@/hooks/useVenueContext';
import { useCollabReadOnly } from '@/hooks/useCollabReadOnly';
import { CollabReadOnlyBanner } from '@/components/CollabReadOnlyBanner';
import { useSubscriptionPlan } from '@/hooks/useSubscriptionPlan';
import { GenerateOnboardingLinkButton, type OnboardingRole } from '@/components/onboarding/GenerateOnboardingLinkButton';
import { useTabParam } from '@/hooks/useTabParam';
import { useCrmLimitToast } from '@/hooks/useCrmLimitToast';
import { capturePosthog } from '@/lib/posthog';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { useAccountProduct } from '@/lib/crmProduct';
import { Checkbox } from '@/components/ui/checkbox';
import { InviteDrawer, type InvitePayload, type InviteRoleOption } from '@/components/settings/team/InviteDrawer';
import { ManagerRightsEditor } from '@/components/settings/team/ManagerRightsEditor';
import { TeamTable, type TeamRow } from '@/components/settings/team/TeamTable';
import { callInvite, callRemove, callRemoveRoles, outcomeText, teamDbErrorText } from '@/components/settings/team/edge';
import {
  CURRENT_RIGHTS_LIVE, MANAGER_RIGHT_KEYS, countGranted, emptyRights, grantableFrom, grantedKeys, rightLabelKey, rightsFromRow, visibleRightKeys,
  type ManagerRightKey, type ManagerRights,
} from '@/components/settings/team/managerRights';
import { filterFromParams, filtersFor, formatLastAction, rightsCountText, sentAgo, type TeamFilter, type TeamRoleId } from '@/components/settings/team/teamFilters';
import {
  Btn, Chip, FieldTitle, Note, POS, RED, ROLE_ACCESS_KEY, ROLE_LABEL_KEY, T1, T2, T3, TeamDrawer,
} from '@/components/settings/team/ui';

type EmployeeRole = 'barman' | 'bouncer' | 'manager' | 'vip_host' | 'cloakroom';
const STAFF_ROLES: EmployeeRole[] = ['barman', 'bouncer', 'manager', 'vip_host', 'cloakroom'];

interface Employee {
  id: string; email: string; first_name: string | null; last_name: string | null;
  is_click_collect_manager: boolean | null;
  staff_title: string | null; staff_display_name: string | null; staff_avatar_url: string | null;
  roles: EmployeeRole[];
  rights: ManagerRights | null;
  /**
   * Manager rattaché par l'ancienne page Managers sans que son profil pointe sur
   * ce club (`profiles.venue_id` ailleurs ou vide) : il n'a que le rôle manager
   * ici, et son retrait suit l'ancien chemin (droits + rôle manager).
   */
  external: boolean;
}

interface PendingInvite { id: string; email: string; role: EmployeeRole; created_at: string }

/** Nom public d'un membre, mêmes replis que l'annuaire d'équipe côté base. */
function employeeName(e: Employee): string {
  return [e.first_name, e.last_name].filter(Boolean).join(' ').trim()
    || e.staff_display_name?.trim()
    || e.email.split('@')[0];
}

// Core plan : 5 membres (actifs + invitations). Le serveur l'applique dans invite-staff.
const STAFF_CAP_CORE = 5;

export default function OwnerStaff() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const limitToast = useCrmLimitToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { venueId } = useVenueContext();
  const { hasFeature, plan } = useSubscriptionPlan();
  const { isReadOnly: collabReadOnly } = useCollabReadOnly();
  const canAddVipHost = hasFeature('vip_service');
  const isManagerConsole = location.pathname.startsWith('/manager');
  // Compte Yuno CRM pur : pas de porte, donc pas de staff de nuit. La page ne
  // garde que les managers (liste, invitation, droits) ; Billetterie, ou
  // Billetterie + CRM, ne change pas.
  const { isCrm: crmOnly, loading: productLoading } = useAccountProduct();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [lastActions, setLastActions] = useState<Record<string, string | null> | null>(null);
  const [loading, setLoading] = useState(true);
  const [tabParam, setTab] = useTabParam<'team' | 'activity'>('team', ['team', 'activity']);
  const tab = crmOnly ? 'team' : tabParam;
  const [q, setQ] = useState('');
  const filter = filterFromParams({ role: searchParams.get('role') }, 'venue', true, crmOnly);
  const setFilter = (f: TeamFilter) => {
    const next = new URLSearchParams(searchParams);
    if (f === 'all') next.delete('role'); else next.set('role', f);
    setSearchParams(next, { replace: true });
  };

  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);

  // Édition en ligne de l'intitulé de poste (il appartient au club, pas au staff).
  const [titleEditId, setTitleEditId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleSaving, setTitleSaving] = useState(false);

  // Console Manager : la personne connectée est un manager. Elle ne donne que
  // les droits qu'elle a (la base ne lui rend que SA ligne de manager_permissions).
  const [myRights, setMyRights] = useState<ManagerRights | null>(null);
  const grantable = isManagerConsole ? grantableFrom(myRights ?? emptyRights()) : null;

  const staffCapReached = plan === 'core' && (employees.filter((e) => !e.external).length + pendingInvites.length) >= STAFF_CAP_CORE;

  const fetchEmployees = useCallback(async () => {
    if (!venueId) return;
    try {
      // On part des profils rattachés à CE club, puis on va chercher leurs rôles
      // (l'ordre inverse ramenait tous les user_roles de la plateforme).
      const { data: profiles, error } = await supabase.from('profiles').select('*').eq('venue_id', venueId);
      if (error) throw error;
      const ids = (profiles ?? []).map((p) => p.id);
      const [{ data: roleRows }, { data: perms }, { data: invites }] = await Promise.all([
        ids.length
          ? supabase.from('user_roles').select('user_id, role').in('user_id', ids).in('role', STAFF_ROLES)
          : Promise.resolve({ data: [] as { user_id: string; role: string }[] }),
        supabase.from('manager_permissions').select('*').eq('venue_id', venueId),
        supabase.from('staff_invitations').select('id, email, role, created_at')
          .eq('venue_id', venueId).eq('status', 'pending').order('created_at', { ascending: false }),
      ]);
      if (isManagerConsole) {
        const { data: { user } } = await supabase.auth.getUser();
        setMyRights(rightsFromRow(perms?.find((x) => x.user_id === user?.id)));
      }

      const staffIds = new Set((roleRows ?? []).map((r) => r.user_id));
      // `profiles.venue_id` est aussi porté par des non-staff : on ne garde que les postes réels.
      const list: Employee[] = (profiles ?? []).filter((p) => staffIds.has(p.id)).map((p) => {
        const perm = perms?.find((x) => x.user_id === p.id);
        return {
          id: p.id, email: p.email, first_name: p.first_name, last_name: p.last_name,
          is_click_collect_manager: p.is_click_collect_manager,
          staff_title: p.staff_title ?? null, staff_display_name: p.staff_display_name ?? null,
          staff_avatar_url: p.staff_avatar_url ?? null,
          roles: (roleRows ?? []).filter((r) => r.user_id === p.id).map((r) => r.role as EmployeeRole),
          rights: perm ? rightsFromRow(perm) : null,
          external: false,
        };
      });

      // Managers ajoutés par l'ancienne page Managers (compte existant, profil
      // jamais rattaché à ce club) : sans eux ils disparaîtraient de l'écran.
      const known = new Set(list.map((e) => e.id));
      const outside = (perms ?? []).filter((p) => !known.has(p.user_id));
      if (outside.length) {
        const { data: extra } = await supabase.from('profiles')
          .select('id, email, first_name, last_name, staff_title, staff_display_name, staff_avatar_url')
          .in('id', outside.map((p) => p.user_id));
        for (const p of extra ?? []) {
          const perm = outside.find((x) => x.user_id === p.id);
          list.push({
            id: p.id, email: p.email, first_name: p.first_name, last_name: p.last_name,
            is_click_collect_manager: false,
            staff_title: p.staff_title ?? null, staff_display_name: p.staff_display_name ?? null,
            staff_avatar_url: p.staff_avatar_url ?? null,
            roles: ['manager'], rights: rightsFromRow(perm), external: true,
          });
        }
      }

      setEmployees(list);
      setPendingInvites((invites ?? []) as PendingInvite[]);
    } catch {
      toast.error(t('owner.cannotLoadEmployees'));
    } finally {
      setLoading(false);
    }
  }, [venueId, t, isManagerConsole]);

  useEffect(() => { void fetchEmployees(); }, [fetchEmployees]);

  // « Dernière action » : la donnée de l'onglet Activité (même fonction, une
  // lecture). Elle mesure le travail de nuit (scans, vestiaire, VIP) : pas dans le CRM.
  useEffect(() => {
    if (!venueId || productLoading || crmOnly) return;
    let live = true;
    supabase.rpc('get_venue_staff_activity', { p_venue_id: venueId, p_days: 30 }).then(({ data }) => {
      if (!live) return;
      const rows = (data as unknown as { user_id: string; last_action_at: string | null }[] | null) ?? [];
      setLastActions(Object.fromEntries(rows.map((r) => [r.user_id, r.last_action_at])));
    });
    return () => { live = false; };
  }, [venueId, productLoading, crmOnly]);

  // ── Invitation ────────────────────────────────────────────────────────────
  const inviteRoles: InviteRoleOption[] = crmOnly ? [{ id: 'manager' }] : [
    { id: 'manager' },
    { id: 'bouncer' },
    { id: 'vip_host', locked: canAddVipHost ? undefined : 'Elite' },
    { id: 'cloakroom' },
    // Pilier boissons en pause : pas de barman (src/lib/drinksPillar.ts).
    ...(DRINKS_PILLAR_LIVE ? [{ id: 'barman' as const }] : []),
  ];
  const defaultInviteRole: TeamRoleId =
    filter === 'door' ? 'bouncer' : filter === 'cloakroom' ? 'cloakroom' : filter === 'vip' && canAddVipHost ? 'vip_host' : 'manager';
  const [ccOnInvite, setCcOnInvite] = useState(false);

  const handleInvite = async (p: InvitePayload): Promise<boolean> => {
    if (!venueId) return false;
    let anySent = false;
    let allLinked = true;
    for (const role of p.roles) {
      const out = await callInvite('invite-staff', {
        email: p.email,
        display_name: p.name || undefined,
        venue_id: venueId,
        role,
        manager_permissions: role === 'manager' ? p.rights : undefined,
        language: p.language,
      });
      if (!out.ok) {
        if (!limitToast(out.errorMessage)) toast.error(outcomeText(t, out, 'owner.cannotAddEmployee'));
        if (anySent) void fetchEmployees();
        return false;
      }
      if (!out.alreadyLinked) { anySent = true; allLinked = false; }
      capturePosthog('team_member_invited', { scope: 'venue', role, kind: 'staff', venue_id: venueId });
    }
    // Responsable Click & Collect : seulement si la personne a déjà un profil DANS ce club.
    if (DRINKS_PILLAR_LIVE && p.roles.includes('barman') && ccOnInvite) {
      const { data: rows } = await supabase.from('profiles').select('id')
        .eq('email', p.email.toLowerCase()).eq('venue_id', venueId).limit(1);
      if (rows?.[0]) {
        await supabase.from('profiles').update({ is_click_collect_manager: false }).eq('venue_id', venueId).eq('is_click_collect_manager', true);
        await supabase.from('profiles').update({ is_click_collect_manager: true }).eq('id', rows[0].id);
      }
    }
    toast.success(allLinked ? t('team.toast.alreadyLinked') : t('owner.staffInviteSent'));
    setCcOnInvite(false);
    void fetchEmployees();
    return true;
  };

  const handleResend = async (inv: PendingInvite) => {
    if (!venueId) return;
    const out = await callInvite('invite-staff', { email: inv.email, venue_id: venueId, role: inv.role, resend: true, language });
    if (out.ok) toast.success(t('team.toast.resent'));
    else toast.error(outcomeText(t, out, 'owner.cannotAddEmployee'));
  };

  const handleCancelInvite = async (id: string) => {
    const { data, error } = await supabase.from('staff_invitations').update({ status: 'revoked' }).eq('id', id).select('id');
    if (error) toast.error(teamDbErrorText(t, error, 'common.error'));
    else if (!data?.length) toast.error(t('team.err.nothingUpdated'));
    else { toast.success(t('team.toast.inviteCancelled')); void fetchEmployees(); }
  };

  // ── Intitulé ──────────────────────────────────────────────────────────────
  const handleSaveTitle = async (employeeId: string) => {
    setTitleSaving(true);
    const { error } = await supabase.rpc('owner_set_staff_title', { p_user_id: employeeId, p_title: titleDraft });
    setTitleSaving(false);
    if (error) { toast.error(teamDbErrorText(t, error, 'common.error')); return; }
    toast.success(t('ownerteam.titleSaved'));
    setTitleEditId(null);
    void fetchEmployees();
  };

  // ── Lignes ────────────────────────────────────────────────────────────────
  const lastActionText = (id: string) =>
    lastActions ? formatLastAction(lastActions[id], language, { yesterday: t('team.yesterday'), never: t('ownerteam.never') }) : undefined;

  const accessOf = (e: Employee): { access: string; note?: string } => {
    const parts: string[] = [];
    let note: string | undefined;
    if (e.roles.includes('manager')) {
      const rights = e.rights ?? emptyRights();
      const granted = grantedKeys(rights, CURRENT_RIGHTS_LIVE);
      parts.push(granted.length
        ? granted.slice(0, 4).map((k) => t(rightLabelKey(k))).join(', ') + (granted.length > 4 ? '…' : '')
        : t('team.access.noRights'));
      note = rightsCountText(countGranted(rights, CURRENT_RIGHTS_LIVE), visibleRightKeys(CURRENT_RIGHTS_LIVE).length, t, language);
    }
    for (const r of e.roles) {
      const k = ROLE_ACCESS_KEY[r as TeamRoleId];
      if (k && r !== 'manager' && (DRINKS_PILLAR_LIVE || r !== 'barman')) parts.push(t(k));
    }
    return { access: parts.join(' · '), note };
  };

  const titleLine = (e: Employee) => (
    <div className="mt-1 flex min-w-0 items-center gap-1.5" onClick={(ev) => ev.stopPropagation()}>
      <TagIcon className="h-3 w-3 flex-none" style={{ color: T3 }} />
      {titleEditId === e.id ? (
        <>
          <input
            value={titleDraft}
            onChange={(ev) => setTitleDraft(ev.target.value.slice(0, 40))}
            placeholder={t('ownerteam.titlePh')}
            aria-label={t('ownerteam.titleLabel')}
            autoFocus
            onKeyDown={(ev) => { if (ev.key === 'Enter') void handleSaveTitle(e.id); if (ev.key === 'Escape') setTitleEditId(null); }}
            className="min-w-0 flex-1 rounded-md bg-transparent px-1 text-[12px] outline-none"
            style={{ color: T1, border: '1px solid rgb(var(--ink)/0.12)' }}
          />
          <button type="button" onClick={() => void handleSaveTitle(e.id)} disabled={titleSaving} aria-label={t('owner.save')}
            className="flex h-6 w-6 flex-none items-center justify-center rounded-md" style={{ color: POS }}>
            <Check className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => setTitleEditId(null)} aria-label={t('owner.cancel')}
            className="flex h-6 w-6 flex-none items-center justify-center rounded-md" style={{ color: T3 }}>
            <X className="h-3 w-3" />
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={e.external}
          onClick={() => { setTitleEditId(e.id); setTitleDraft(e.staff_title ?? ''); }}
          className="inline-flex min-w-0 items-center gap-1 truncate text-left text-[12px] disabled:cursor-default"
          style={{ color: e.staff_title ? T2 : T3 }}
          title={t('ownerteam.titleLabel')}
        >
          <span className="truncate">{e.staff_title || t('ownerteam.titleEmpty')}</span>
          {!e.external && <Pencil className="h-3 w-3 flex-none" />}
        </button>
      )}
    </div>
  );

  const rows: TeamRow[] = (() => {
    const people: TeamRow[] = employees.map((e) => {
      const { access, note } = accessOf(e);
      const isManager = e.roles.includes('manager');
      // Console Manager : la base ne rend au manager que SES droits ; ceux d'un
      // autre manager s'afficheraient vides et l'enregistrement serait refusé.
      const canEdit = !collabReadOnly && !(isManagerConsole && isManager);
      return {
        key: `p:${e.id}`,
        name: employeeName(e),
        email: e.email,
        sub: e.email,
        roles: e.roles as TeamRoleId[],
        pending: false,
        avatarUrl: e.staff_avatar_url,
        extra: (
          <>
            {titleLine(e)}
            {DRINKS_PILLAR_LIVE && e.is_click_collect_manager && (
              <span className="mt-0.5 block text-[11.5px]" style={{ color: POS }}>{t('owner.stf.ccManagerActive')}</span>
            )}
          </>
        ),
        access,
        accessNote: note,
        lastAction: lastActionText(e.id),
        onOpen: canEdit ? () => setEditing(e) : undefined,
        actions: !canEdit ? null : (
          <Btn tone="default" className="!px-3 !py-1.5 !text-[13px]" onClick={() => setEditing(e)}>
            {isManager ? t('team.action.rights') : t('team.action.edit')}
          </Btn>
        ),
      };
    });
    const invites: TeamRow[] = pendingInvites.map((inv) => ({
      key: `i:${inv.id}`,
      name: inv.email,
      email: inv.email,
      sub: sentAgo(inv.created_at, t, language),
      roles: [inv.role as TeamRoleId],
      pending: true,
      access: t('owner.inviteWaiting'),
      lastAction: lastActions ? t('ownerteam.never') : undefined,
      actions: collabReadOnly ? null : (
        <>
          <Btn tone="default" className="!px-3 !py-1.5 !text-[13px]" onClick={() => void handleResend(inv)} title={t('owner.resendInvite')}>
            <RefreshCw className="h-3.5 w-3.5" />{t('team.action.resend')}
          </Btn>
          <Btn tone="ghost" className="!px-2.5 !py-1.5" onClick={() => void handleCancelInvite(inv.id)} aria-label={t('owner.cancelInvite')} title={t('owner.cancelInvite')}>
            <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--acc-ff5c63)' }} />
          </Btn>
        </>
      ),
    }));
    return [...people, ...invites];
  })();

  if (loading || productLoading) return <OwnerPageSkeleton variant="list" />;

  const onboardingRoles = (['barman', 'bouncer', 'cloakroom', 'vip_host', 'manager'] satisfies OnboardingRole[])
    .filter((r) => DRINKS_PILLAR_LIVE || r !== 'barman');

  return (
    <div className="min-h-screen pb-28" style={{ background: 'var(--sf-000000)' }}>
      <OwnerHeader title={t('team.title')} />

      <div className="relative z-10 w-full px-4 pt-2 sm:px-6 lg:px-8">
        <CollabReadOnlyBanner action={t('collab.action.addStaff')} />

        <div className="mb-[18px] flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p style={{ color: T2, fontSize: 14 }}>{t(crmOnly ? 'team.sub.crm' : 'team.sub.venue')}</p>
            {staffCapReached && (
              <button type="button" onClick={() => navigate('/owner/billing')}
                className="mt-1.5 inline-flex items-center gap-1.5 text-left"
                style={{ color: RED, fontSize: 12.5, fontWeight: 600 }}>
                <Lock className="h-3 w-3" />{t('owner.stf.coreStaffCap')}
              </button>
            )}
          </div>
          {!collabReadOnly && venueId && (
            <div className="flex flex-wrap gap-2">
              {/* Lien d'invitation : rôles de la Billetterie (porte, VIP, vestiaire, manager de la Console Manager). Pas dans le CRM. */}
              {!crmOnly && (
                <GenerateOnboardingLinkButton
                  roles={onboardingRoles}
                  venueId={venueId}
                  variant="outline"
                  size="sm"
                  buttonLabel={t('team.inviteLink')}
                  className="rounded-[12px] text-[13.5px]"
                />
              )}
              <Btn tone="red" onClick={() => setInviteOpen(true)} disabled={staffCapReached}>{t('team.invite.open')}</Btn>
            </div>
          )}
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as 'team' | 'activity')}>
          {!crmOnly && (
          <TabsList className="owner-tabs grid w-full max-w-md grid-cols-2">
            <TabsTrigger value="team" className="gap-1.5 text-xs">
              <Users className="h-3.5 w-3.5 flex-none" />
              {t('ownerteam.tabTeam')}
              <span style={{ color: T3 }}>{employees.length + pendingInvites.length}</span>
            </TabsTrigger>
            <TabsTrigger value="activity" className="gap-1.5 text-xs">
              <Activity className="h-3.5 w-3.5 flex-none" />
              {t('ownerteam.tabActivity')}
            </TabsTrigger>
          </TabsList>
          )}

          <TabsContent value="activity" className="mt-4">
            {venueId && !crmOnly && <TeamActivityTab venueId={venueId} />}
          </TabsContent>

          <TabsContent value="team" className={crmOnly ? 'mt-0' : 'mt-4'}>
            <TeamTable
              rows={rows}
              filters={filtersFor('venue', true, crmOnly)}
              filter={filter}
              onFilter={setFilter}
              q={q}
              onQ={setQ}
              showLastAction={!crmOnly}
              emptyLabel={t('owner.noEmployees')}
            />
          </TabsContent>
        </Tabs>
      </div>

      <InviteDrawer
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roles={inviteRoles}
        multi
        defaultRole={defaultInviteRole}
        nameMode={() => 'optional'}
        showLanguage={() => true}
        blocked={staffCapReached ? t('owner.stf.coreStaffCap') : null}
        extra={(roles) => DRINKS_PILLAR_LIVE && roles.includes('barman') ? (
          <label className="flex items-center gap-3 rounded-[12px] p-3" style={{ border: '1px solid rgb(var(--ink)/0.1)' }}>
            <Checkbox checked={ccOnInvite} onCheckedChange={(v) => setCcOnInvite(v === true)} />
            <span style={{ color: T1, fontSize: 13 }}>{t('owner.setAsManager')}</span>
          </label>
        ) : null}
        onSubmit={handleInvite}
        grantable={grantable}
      />

      <EditMemberDrawer
        employee={editing}
        venueId={venueId}
        canAddVipHost={canAddVipHost}
        isManagerConsole={isManagerConsole}
        crmOnly={crmOnly}
        grantable={grantable}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void fetchEmployees(); }}
      />
    </div>
  );
}

/**
 * « Droits » / « Modifier » d'une personne : ses rôles (un rôle ajouté part en
 * invitation, un rôle retiré est retiré tout de suite), les droits d'un
 * manager, et le retrait de l'équipe. Mêmes écritures que la page d'avant.
 */
function EditMemberDrawer({ employee, venueId, canAddVipHost, isManagerConsole, crmOnly, grantable, onClose, onSaved }: {
  employee: Employee | null;
  venueId: string | null;
  canAddVipHost: boolean;
  isManagerConsole: boolean;
  /** Compte Yuno CRM pur : manager seulement (un rôle de porte déjà porté reste affiché pour être retiré). */
  crmOnly: boolean;
  /** Manager connecté : droits qu'il peut donner. null = propriétaire. */
  grantable: Set<ManagerRightKey> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, language } = useLanguage();
  const limitToast = useCrmLimitToast();
  const [roles, setRoles] = useState<EmployeeRole[]>([]);
  const [rights, setRights] = useState<ManagerRights>(emptyRights());
  const [cc, setCc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!employee) return;
    setRoles([...employee.roles]);
    setRights(employee.rights ?? emptyRights());
    setCc(!!employee.is_click_collect_manager);
    setConfirmDelete(false);
    setBusy(false);
  }, [employee]);

  if (!employee) return null;

  const allOptions: { id: EmployeeRole; locked?: string }[] = [
    { id: 'manager' },
    { id: 'bouncer' },
    { id: 'vip_host', locked: canAddVipHost ? undefined : 'Elite' },
    { id: 'cloakroom' },
    // Pilier boissons en pause : pas de pastille Barman ; le rôle déjà porté reste en base, « Retirer de l'équipe » l'enlève.
    ...(DRINKS_PILLAR_LIVE ? [{ id: 'barman' as const }] : []),
  ];
  const options = allOptions.filter((o) => !crmOnly || o.id === 'manager' || employee.roles.includes(o.id));
  const toggle = (r: EmployeeRole) => setRoles((cur) => (cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r]));

  const fail = (msg: string) => { toast.error(msg); setBusy(false); };
  const rightsChanged = MANAGER_RIGHT_KEYS.some((k) => rights[k] !== (employee.rights ?? emptyRights())[k]);

  const save = async () => {
    if (!venueId) return;
    setBusy(true);
    try {
      const toAdd = roles.filter((r) => !employee.roles.includes(r));
      const toRemove = employee.roles.filter((r) => !roles.includes(r));
      // Un rôle ajouté part en invitation (la personne accepte et choisit son code).
      for (const role of toAdd) {
        const out = await callInvite('invite-staff', {
          email: employee.email, venue_id: venueId, role, language,
          manager_permissions: role === 'manager' ? rights : undefined,
        });
        if (!out.ok) {
          if (!limitToast(out.errorMessage)) toast.error(outcomeText(t, out, 'owner.cannotUpdateEmployee'));
          setBusy(false);
          return;
        }
        capturePosthog('team_member_invited', { scope: 'venue', role, kind: 'staff', venue_id: venueId });
      }
      // Un rôle décoché se retire par le serveur, pour CE club : il garde un rôle
      // global qui sert ailleurs et refuse ce que l'appelant ne peut pas retirer.
      if (toRemove.length) {
        const out = await callRemoveRoles(employee.id, venueId, toRemove);
        if (!out.ok) { fail(outcomeText(t, out, 'owner.cannotUpdateEmployee')); return; }
      }
      // Droits d'un manager déjà en place : écriture lue (erreur ET lignes), jamais
      // un « mis à jour » sur un refus muet (accès assisté, Console Manager).
      if (roles.includes('manager') && !toAdd.includes('manager') && rightsChanged) {
        const { data, error } = await supabase.from('manager_permissions')
          .upsert({ user_id: employee.id, venue_id: venueId, ...rights }, { onConflict: 'user_id,venue_id' })
          .select('user_id');
        if (error) {
          if (!limitToast(error)) fail(teamDbErrorText(t, error, 'owner.cannotUpdateEmployee'));
          else setBusy(false);
          return;
        }
        if (!data?.length) { fail(t('team.err.nothingUpdated')); return; }
      }
      if (DRINKS_PILLAR_LIVE && roles.includes('barman')) {
        if (cc !== !!employee.is_click_collect_manager) {
          if (cc) await supabase.from('profiles').update({ is_click_collect_manager: false }).eq('venue_id', venueId).eq('is_click_collect_manager', true);
          const { data, error } = await supabase.from('profiles').update({ is_click_collect_manager: cc }).eq('id', employee.id).select('id');
          if (error || !data?.length) { fail(error ? teamDbErrorText(t, error, 'owner.cannotUpdateEmployee') : t('team.err.nothingUpdated')); return; }
        }
      } else if (employee.is_click_collect_manager) {
        await supabase.from('profiles').update({ is_click_collect_manager: false }).eq('id', employee.id);
      }
      if (!toAdd.length && !toRemove.length && !rightsChanged && cc === !!employee.is_click_collect_manager) {
        // Rien n'a changé : on ferme sans prétendre avoir enregistré.
        setBusy(false);
        onSaved();
        return;
      }
      toast.success(toAdd.length ? t('owner.staffInviteSent') : t('owner.employeeUpdated'));
      onSaved();
    } catch (e) {
      toast.error((e as Error).message || t('owner.cannotUpdateEmployee'));
      setBusy(false);
    }
  };

  // Tout retrait passe par `delete-employee` avec le club : le serveur ne retire que
  // ce club, garde un rôle global qui sert ailleurs, et refuse ce qu'un manager ne peut pas retirer.
  const remove = async () => {
    if (!venueId) return;
    setBusy(true);
    const out = await callRemove(employee.id, venueId);
    setBusy(false);
    if (!out.ok) { toast.error(outcomeText(t, out, 'owner.cannotDeleteEmployee')); return; }
    toast.success(t('owner.employeeDeleted'));
    onSaved();
  };

  const name = employeeName(employee);
  return (
    <TeamDrawer
      open
      onClose={onClose}
      busy={busy}
      kicker={t('team.title')}
      title={name}
      subtitle={employee.email}
      closeLabel={t('team.close')}
      footer={
        confirmDelete ? (
          <>
            <p className="min-w-0 flex-1 text-[12.5px]" style={{ color: T2 }}>{t('team.remove.confirm').replace('{name}', name)}</p>
            <Btn tone="ghost" onClick={() => setConfirmDelete(false)} disabled={busy}>{t('owner.cancel')}</Btn>
            <Btn tone="red" onClick={() => void remove()} disabled={busy}>{t('team.remove.yes')}</Btn>
          </>
        ) : (
          <>
            {/* Un manager retire le staff de porte, jamais un autre manager (ni lui-même). */}
            {!(isManagerConsole && employee.roles.includes('manager')) && (
              <Btn tone="ghost" onClick={() => setConfirmDelete(true)} disabled={busy}>
                <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--acc-ff5c63)' }} />{t('team.remove.action')}
              </Btn>
            )}
            <span className="flex-1" />
            <Btn tone="red" onClick={() => void save()} disabled={busy || roles.length === 0}>{t('owner.save')}</Btn>
          </>
        )
      }
    >
      <div>
        <FieldTitle hint={t('team.invite.rolesHint')}>{t('team.invite.role')}</FieldTitle>
        <div className="flex flex-wrap gap-1.5">
          {options.map((o) => (
            <Chip key={o.id} on={roles.includes(o.id)} disabled={!!o.locked && !roles.includes(o.id)} locked={o.locked} onClick={() => toggle(o.id)}>
              {t(ROLE_LABEL_KEY[o.id])}
            </Chip>
          ))}
        </div>
        <p className="mt-1.5 text-[12.5px]" style={{ color: T3 }}>{t('team.edit.addRoleHint')}</p>
      </div>
      {roles.includes('manager') && <ManagerRightsEditor value={rights} onChange={setRights} grantable={grantable} />}
      {DRINKS_PILLAR_LIVE && roles.includes('barman') && (
        <label className="flex items-center gap-3 rounded-[12px] p-3" style={{ border: '1px solid rgb(var(--ink)/0.1)' }}>
          <Checkbox checked={cc} onCheckedChange={(v) => setCc(v === true)} />
          <span style={{ color: T1, fontSize: 13 }}>{t('owner.setAsManager')}</span>
        </label>
      )}
      {employee.external && <Note>{t('team.edit.externalManager')}</Note>}
    </TeamDrawer>
  );
}
