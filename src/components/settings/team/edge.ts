/**
 * Appels de la page Équipe vers les fonctions d'invitation et de retrait.
 * Passe par `invokeEdgeFunction`, qui rend le vrai message du serveur au lieu
 * de « Edge Function returned a non-2xx status code ».
 *
 * Les refus de droits (`manager_cannot_grant`, `manager_cannot_remove`,
 * `support_session_forbidden`) viennent des fonctions ou de la base
 * (`docs/audit/2026-12-15-v1-console/rapports/R-equipe-serveur.md`). Le serveur
 * précise parfois le pourquoi : `self`, `not_manager`, `scope`, ou la liste des
 * droits refusés (`reason` / `rights` d'une fonction, DETAIL d'une erreur SQL).
 */
import { invokeEdgeFunction } from '@/lib/invokeEdgeFunction';
import { MANAGER_RIGHT_KEYS, rightLabelKey, type ManagerRightKey } from './managerRights';

/** Codes stables → clé de texte de la page. */
const CODE_KEY: Record<string, string> = {
  invitation_pending: 'team.err.pending',
  already_invited: 'team.err.pending',
  already_member: 'team.err.alreadyMember',
  core_staff_limit: 'team.err.coreCap',
  demo_invite_real: 'team.err.demo',
  manager_cannot_grant: 'team.err.cannotGrant',
  manager_cannot_remove: 'team.err.cannotRemove',
  manager_requires_club: 'team.err.managerNeedsClub',
  invalid_roles: 'team.err.invalidRoles',
  nothing_updated: 'team.err.nothingUpdated',
  support_session_forbidden: 'team.err.supportSession',
};

/** La clé de texte d'un refus connu, lue dans le code ou dans le message. */
export function teamErrorKey(codeOrMessage: string | null | undefined): string | undefined {
  if (!codeOrMessage) return undefined;
  if (CODE_KEY[codeOrMessage]) return CODE_KEY[codeOrMessage];
  const hit = Object.keys(CODE_KEY).find((c) => codeOrMessage.includes(c));
  return hit ? CODE_KEY[hit] : undefined;
}

const DETAIL_REASONS = ['self', 'not_manager', 'scope', 'reopen', 'empty'] as const;
type DetailReason = (typeof DETAIL_REASONS)[number];

export interface TeamErrorDetail { reason?: DetailReason; rights?: ManagerRightKey[] }

/**
 * Le pourquoi d'un refus : un mot connu (`self`, `not_manager`, `scope`) ou des
 * colonnes de droits (dans un tableau, ou dans un texte « can_x, can_y »).
 */
export function parseTeamErrorDetail(reason: unknown, rights?: unknown): TeamErrorDetail {
  const out: TeamErrorDetail = {};
  const r = typeof reason === 'string' ? reason.trim() : '';
  if ((DETAIL_REASONS as readonly string[]).includes(r)) out.reason = r as DetailReason;
  const pool = [
    ...(Array.isArray(rights) ? rights.map(String) : []),
    ...(r && !out.reason ? r.split(/[\s,;{}"]+/) : []),
  ];
  const keys = [...new Set(pool.filter((k): k is ManagerRightKey => (MANAGER_RIGHT_KEYS as readonly string[]).includes(k)))];
  if (keys.length) out.rights = keys;
  return out;
}

/** Le texte d'un refus : la phrase du code, puis la précision du serveur s'il en a donné une. */
export function teamErrorText(
  t: (k: string) => string,
  err: { key?: string; message?: string; detail?: TeamErrorDetail },
  fallbackKey: string,
): string {
  const head = err.key ? t(err.key) : err.message || t(fallbackKey);
  const d = err.detail;
  if (!err.key || !d) return head;
  if (d.reason) {
    const removing = err.key === 'team.err.cannotRemove';
    const k = d.reason === 'self' ? (removing ? 'team.err.detail.selfRemove' : 'team.err.detail.selfGrant')
      : d.reason === 'not_manager' ? 'team.err.detail.notManager'
      : d.reason === 'reopen' ? 'team.err.detail.reopen'
      : d.reason === 'empty' ? 'team.err.detail.empty' : 'team.err.detail.scope';
    return `${head} ${t(k)}`;
  }
  if (d.rights?.length) {
    return `${head} ${t('team.err.detail.rights').replace('{list}', d.rights.map((r) => t(rightLabelKey(r))).join(', '))}`;
  }
  return head;
}

/** Une erreur de la base (PostgREST) sur une table d'équipe → texte. */
export function teamDbErrorText(
  t: (k: string) => string,
  error: { message?: string; details?: string | null },
  fallbackKey: string,
): string {
  const key = teamErrorKey(error.message);
  return teamErrorText(t, { key, message: error.message, detail: parseTeamErrorDetail(error.details ?? undefined) }, fallbackKey);
}

export interface EdgeOutcome {
  ok: boolean;
  /** La personne avait déjà ce rôle ici : rien n'est parti. */
  alreadyLinked?: boolean;
  /** Clé de texte connue, sinon le message du serveur. */
  errorKey?: string;
  errorMessage?: string;
  detail?: TeamErrorDetail;
  raw?: unknown;
}

type EdgeBody = { error?: string; code?: string; already_linked?: boolean; reason?: string; rights?: unknown; detail?: string; details?: string };

async function call(fn: string, body: Record<string, unknown>): Promise<EdgeOutcome> {
  const { data, error } = await invokeEdgeFunction(fn, { body });
  const d = (data ?? {}) as EdgeBody;
  if (error || d.error) {
    const code = d.code ?? d.error ?? '';
    const message = d.error ?? error?.message;
    return {
      ok: false,
      errorKey: teamErrorKey(code) ?? teamErrorKey(message),
      errorMessage: message,
      detail: parseTeamErrorDetail(d.reason ?? d.detail ?? d.details, d.rights),
      raw: error ?? d,
    };
  }
  return { ok: true, alreadyLinked: d.already_linked === true };
}

export function callInvite(fn: 'invite-staff' | 'invite-org-member', body: Record<string, unknown>): Promise<EdgeOutcome> {
  return call(fn, body);
}

/**
 * Retirer quelqu'un de l'équipe d'un club : TOUJOURS par `delete-employee`
 * (le serveur garde un rôle global qui sert encore ailleurs). Jamais une
 * écriture directe sur `user_roles` ou `manager_permissions`.
 */
export function callRemove(employeeId: string, venueId: string): Promise<EdgeOutcome> {
  return call('delete-employee', { employeeId, venueId });
}

/**
 * Retirer des RÔLES précis à quelqu'un, pour ce club seulement (tiroir « Modifier »).
 * Paramètre `roles` ajouté à `delete-employee` par la revue de sécurité (I3).
 * Forme de l'appel : `{ employeeId, venueId, roles }` (celle que lit la fonction).
 * La fonction se déploie AVANT ce front : une version qui ignorerait `roles`
 * retirerait toute la personne.
 */
export function callRemoveRoles(userId: string, venueId: string, roles: string[]): Promise<EdgeOutcome> {
  return call('delete-employee', { employeeId: userId, venueId, roles });
}

/** Texte d'un échec d'appel. */
export function outcomeText(t: (k: string) => string, out: EdgeOutcome, fallbackKey: string): string {
  return teamErrorText(t, { key: out.errorKey, message: out.errorMessage, detail: out.detail }, fallbackKey);
}
