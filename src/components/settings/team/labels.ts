/** Clés de texte des rôles de la page Équipe. */
import type { TeamRoleId } from './teamFilters';

export const ROLE_LABEL_KEY: Record<TeamRoleId, string> = {
  manager: 'owner.stf.roleManager',
  bouncer: 'owner.stf.roleBouncer',
  cloakroom: 'owner.stf.roleCloakroom',
  vip_host: 'owner.stf.roleVipHost',
  barman: 'owner.stf.roleBarman',
  admin: 'team.role.admin',
  editor: 'team.role.editor',
  scanner: 'team.role.scanner',
};

/** Ce que fait chaque rôle, en une phrase (fenêtre d'invitation, colonne Accès). */
export const ROLE_DESC_KEY: Record<TeamRoleId, string> = {
  manager: 'team.roleDesc.manager',
  bouncer: 'team.roleDesc.bouncer',
  cloakroom: 'team.roleDesc.cloakroom',
  vip_host: 'team.roleDesc.vipHost',
  barman: 'team.roleDesc.barman',
  admin: 'team.roleDesc.admin',
  editor: 'team.roleDesc.editor',
  scanner: 'team.roleDesc.scanner',
};

/** Accès court d'un rôle de staff (colonne « Accès »). */
export const ROLE_ACCESS_KEY: Partial<Record<TeamRoleId, string>> = {
  bouncer: 'team.access.bouncer',
  cloakroom: 'team.access.cloakroom',
  vip_host: 'team.access.vipHost',
  barman: 'team.access.barman',
  scanner: 'team.access.scanner',
  admin: 'team.access.admin',
};

