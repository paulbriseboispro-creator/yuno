/** Règle pure du geste « Masquer de la découverte » (voir discovery.tsx). */
export type DiscoveryState = {
  supported: boolean;
  kind?: 'venue' | 'org';
  hidden?: boolean;
  masked_by_admin?: boolean;
  hidden_at?: string | null;
  reason?: string | null;
};

/** Le geste proposé et ses textes, selon le type de compte et l'état lu. */
export function discoveryAction(state: DiscoveryState | null): { hide: boolean; label: string; body: string } | null {
  if (!state?.supported || (state.kind !== 'venue' && state.kind !== 'org')) return null;
  const who = state.kind === 'venue' ? 'club' : 'org';
  const hide = !state.hidden;
  return {
    hide,
    label: `adm.pros.disc.${who}.${hide ? 'hide' : 'show'}`,
    body: `adm.pros.disc.${who}.${hide ? 'hideBody' : 'showBody'}`,
  };
}
