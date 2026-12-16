// Retirer quelqu'un (ou un de ses rôles) de l'équipe d'UN club : quels rôles
// globaux (`user_roles`) partent.
//
// `user_roles` n'a pas de club : un rôle n'y dit pas pour qui on travaille. Le club
// d'un staff de porte est `profiles.venue_id` ; celui d'un manager est sa ligne
// `manager_permissions`. D'autres choses posent aussi un rôle global :
// - un poste d'organisation accepté (`org_staff`) : barman, videur, vestiaire
//   (le serveur VIP d'une organisation n'a PAS le rôle global) ;
// - une porte de soirée acceptée (`event_door_staff`, soirée pas finie) : videur.
// Un rôle global ne part donc que si PLUS RIEN ne le porte. Pur, testé par
// src/lib/__tests__/teamRights.test.ts ; utilisé par delete-employee.

export const STAFF_ROLES = ["barman", "bouncer", "cloakroom", "vip_host", "manager"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(v: unknown): v is StaffRole {
  return typeof v === "string" && (STAFF_ROLES as readonly string[]).includes(v);
}

/** Rôles d'organisation qui reposent sur le rôle global (le serveur VIP d'une orga, non). */
const ORG_ROLES_USING_GLOBAL = new Set<string>(["barman", "bouncer", "cloakroom"]);

export interface RemovalFacts {
  /** Rôles de staff que la personne porte dans user_roles. */
  heldRoles: readonly StaffRole[];
  /** Les rôles qu'on retire pour CE club (tous ses rôles de staff si retrait complet). */
  requested: readonly StaffRole[];
  /** Son profil est rattaché à CE club (profiles.venue_id). */
  boundHere: boolean;
  /** Nombre de lignes manager_permissions sur d'autres clubs. */
  otherManagerVenues: number;
  /** Rôles de ses postes d'organisation acceptés (org_staff). */
  orgStaffRoles: readonly string[];
  /** Une porte de soirée acceptée, soirée pas finie (event_door_staff). */
  eventDoorActive: boolean;
}

export interface RemovalPlan {
  /** Rôles globaux à supprimer de user_roles. */
  remove: StaffRole[];
  /** Rôles demandés que d'autres portées portent encore : le rôle global reste. */
  keptElsewhere: StaffRole[];
}

/** Quelqu'un d'autre que CE club porte-t-il encore ce rôle global ? */
function carriedElsewhere(role: StaffRole, f: RemovalFacts): boolean {
  if (role === "manager") return f.otherManagerVenues > 0;
  if (ORG_ROLES_USING_GLOBAL.has(role) && f.orgStaffRoles.includes(role)) return true;
  if (role === "bouncer" && f.eventDoorActive) return true;
  return false;
}

export function planRoleRemoval(f: RemovalFacts): RemovalPlan {
  const remove = new Set<StaffRole>();
  const kept = new Set<StaffRole>();
  for (const role of new Set(f.requested)) {
    if (!f.heldRoles.includes(role)) continue;
    // Un rôle de porte n'est celui de CE club que si le profil y est rattaché.
    if (role !== "manager" && !f.boundHere) continue;
    if (carriedElsewhere(role, f)) kept.add(role);
    else remove.add(role);
  }
  return { remove: [...remove].sort(), keptElsewhere: [...kept].sort() };
}

/** Raccourci : les rôles globaux à supprimer. */
export function rolesToRemove(f: RemovalFacts): StaffRole[] {
  return planRoleRemoval(f).remove;
}
