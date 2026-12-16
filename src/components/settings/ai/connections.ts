// Assistants IA (V1 Console, R7) : la page ne suit plus ce que fait l'IA (plus
// de journal, de compteurs ni d'historique). Elle lit `mcp_my_connections`
// pour trois choses seulement :
//   - « Claude : Connecté » = MA connexion active dont le nom dit Claude ET qui
//     couvre l'espace ouvert (`spaces[].key` = `venue:<id>` | `org:<uuid>`,
//     rendu par la RPC) ; une connexion Claude qui ne couvre qu'un autre espace
//     est rendue à part (`claudeElsewhere`), jamais présentée « Connecté » ici ;
//   - mes autres connexions actives (une autre IA, Claude Code…), à garder
//     visibles et coupables ;
//   - les connexions actives de mon équipe (le titulaire les voit et les coupe).
import type { McpConnection } from '@/lib/mcp';

export interface AiConnectionsView {
  claude: McpConnection | null;
  /** Ma connexion Claude active sur un AUTRE espace seulement (null sinon). */
  claudeElsewhere: McpConnection | null;
  others: McpConnection[];
  team: McpConnection[];
}

/** Clé d'espace au format de `mcp_my_connections`. */
export function aiSpaceKey(scope: { venueId?: string | null; organizerUserId?: string | null }): string | null {
  if (scope.venueId) return `venue:${scope.venueId}`;
  if (scope.organizerUserId) return `org:${scope.organizerUserId}`;
  return null;
}

/**
 * `spaceKey` = espace ouvert dans la Console. Sans clé (portée pas encore
 * connue), toute connexion Claude active compte, comme avant.
 */
export function aiConnectionsView(list: McpConnection[], spaceKey: string | null = null): AiConnectionsView {
  const active = list.filter((c) => !c.revoked_at);
  const mine = active.filter((c) => c.mine);
  const claudes = mine.filter((c) => /claude/i.test(c.client_name));
  const covers = (c: McpConnection) => !spaceKey || c.spaces.some((s) => s.key === spaceKey);
  const claude = claudes.find(covers) ?? null;
  const claudeElsewhere = claude ? null : claudes[0] ?? null;
  return {
    claude,
    claudeElsewhere,
    others: mine.filter((c) => c !== claude),
    team: active.filter((c) => !c.mine),
  };
}
