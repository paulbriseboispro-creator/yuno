// Droits d'un manager de club : qui peut donner quoi (revue V1 Console, I3 / I4).
//
// Règle unique, miroir de la garde SQL `guard_manager_rights_grant`
// (migration 20270117120000) : un manager ne donne JAMAIS un droit qu'il n'a
// pas lui-même sur CE club, et ne touche jamais à sa propre ligne. Le
// propriétaire du club et le super admin ne sont pas bornés.
//
// La partie pure (sanitizeManagerRights, newlyGrantedRights, forbiddenGrants)
// est testée par vitest (src/lib/__tests__/teamRights.test.ts) ; la partie
// asynchrone lit la base avec le client service_role de l'appelant.

/** Codes d'erreur stables, traduits par la Console. */
export const TEAM_RIGHTS_CODES = {
  cannotGrant: "manager_cannot_grant",
  cannotRemove: "manager_cannot_remove",
  supportForbidden: "support_session_forbidden",
} as const;

/** Un droit de manager = une colonne booléenne `can_…` de manager_permissions. */
const RIGHT_KEY = /^can_[a-z0-9_]+$/;

export type ManagerRights = Record<string, boolean>;

/**
 * Ne garde que des droits (`can_…` booléens). Le reste est jeté : une
 * invitation ou un lien dont le JSON porte `venue_id`, `user_id` ou `id` était
 * étalé tel quel dans l'upsert de manager_permissions, et pouvait viser un
 * AUTRE club.
 */
export function sanitizeManagerRights(raw: unknown): ManagerRights {
  const out: ManagerRights = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (RIGHT_KEY.test(k) && typeof v === "boolean") out[k] = v;
  }
  return out;
}

/** Les droits qui passent à vrai : vrais dans `next`, pas vrais dans `prev`. */
export function newlyGrantedRights(next: unknown, prev?: unknown): string[] {
  const n = sanitizeManagerRights(next);
  const p = sanitizeManagerRights(prev);
  return Object.keys(n).filter((k) => n[k] === true && p[k] !== true).sort();
}

/** Au moins un droit vrai. */
export function hasAnyRight(rights: unknown): boolean {
  return Object.values(sanitizeManagerRights(rights)).some((v) => v === true);
}

/** Les droits donnés que l'auteur n'a pas lui-même (vide = permis). */
export function forbiddenGrants(next: unknown, prev: unknown, authorRights: unknown): string[] {
  const a = sanitizeManagerRights(authorRights);
  return newlyGrantedRights(next, prev).filter((k) => a[k] !== true);
}

// ─── Lecture en base ──────────────────────────────────────────────────────────

interface MinimalAdminClient {
  from(table: string): unknown;
}

type RowQuery = {
  select(cols: string): {
    eq(col: string, val: string): {
      eq(col: string, val: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
      limit(n: number): PromiseLike<{ data: unknown; error: unknown }>;
      maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
};

async function venueOwnerId(db: MinimalAdminClient, venueId: string): Promise<string | null> {
  const { data } = await (db.from("venues") as RowQuery).select("owner_id").eq("id", venueId).maybeSingle();
  return ((data as { owner_id?: string | null } | null)?.owner_id) ?? null;
}

async function isSuperAdminId(db: MinimalAdminClient, userId: string): Promise<boolean> {
  const { data } = await (db.from("user_roles") as RowQuery).select("user_id").eq("user_id", userId).eq("role", "admin")
    .maybeSingle();
  return !!data;
}

/** La ligne manager_permissions d'une personne sur un club (droits seulement), ou null. */
export async function managerRightsOf(
  db: MinimalAdminClient,
  userId: string,
  venueId: string,
): Promise<ManagerRights | null> {
  const { data } = await (db.from("manager_permissions") as RowQuery).select("*").eq("user_id", userId)
    .eq("venue_id", venueId).maybeSingle();
  return data ? sanitizeManagerRights(data) : null;
}

/** Le propriétaire du club ou un super admin : jamais borné. */
export async function isUnboundedGrantor(db: MinimalAdminClient, authorId: string, venueId: string): Promise<boolean> {
  if ((await venueOwnerId(db, venueId)) === authorId) return true;
  return isSuperAdminId(db, authorId);
}

export type GrantCheck =
  | { ok: true }
  | { ok: false; code: typeof TEAM_RIGHTS_CODES.cannotGrant; keys: string[]; reason: "self" | "rights" | "not_manager" | "empty" };

/**
 * L'auteur peut-il donner `next` à `targetUserId` (null = personne encore sans
 * compte) sur `venueId` ? Les droits déjà tenus par la cible ne comptent pas
 * (une réécriture identique passe).
 */
export async function checkManagerGrant(
  db: MinimalAdminClient,
  p: { authorId: string; venueId: string; targetUserId: string | null; next: unknown },
): Promise<GrantCheck> {
  if (await isUnboundedGrantor(db, p.authorId, p.venueId)) return { ok: true };
  if (p.targetUserId && p.targetUserId === p.authorId) {
    return { ok: false, code: TEAM_RIGHTS_CODES.cannotGrant, keys: [], reason: "self" };
  }
  const author = await managerRightsOf(db, p.authorId, p.venueId);
  if (!author || author.can_manage_staff !== true) {
    return { ok: false, code: TEAM_RIGHTS_CODES.cannotGrant, keys: newlyGrantedRights(p.next), reason: "not_manager" };
  }
  // Au moins un droit : un manager sans aucun droit n'aurait que le rôle global `manager`.
  if (!hasAnyRight(p.next)) {
    return { ok: false, code: TEAM_RIGHTS_CODES.cannotGrant, keys: [], reason: "empty" };
  }
  const prev = p.targetUserId ? await managerRightsOf(db, p.targetUserId, p.venueId) : null;
  const keys = forbiddenGrants(p.next, prev, author);
  return keys.length ? { ok: false, code: TEAM_RIGHTS_CODES.cannotGrant, keys, reason: "rights" } : { ok: true };
}
