/**
 * « Masquer de la découverte » : le super admin retire un club ou un
 * organisateur de la découverte Yuno (lot Xa, 16/12). Le pro n'a plus
 * l'interrupteur « Mode marque blanche » ; ce geste le remplace côté Yuno.
 *
 *   club         : venues.hidden_from_map (carte du club hors d'Explore et de
 *                  Welcome ; page, soirées et ventes restent ouvertes par lien).
 *                  Rien à voir avec « Masquer le club » (is_hidden), qui met
 *                  tout le club hors ligne.
 *   organisateur : organizer_profiles.is_public (profil /o/ et recherche).
 *
 * Lecture admin_account_discovery, écriture admin_set_account_discovery_hidden
 * (motif obligatoire, journal admin_audit_log, masque durable).
 */
import { useCallback, useEffect, useState } from 'react';
import { rpc } from '@/crm/lib/rpc';
import { ReasonDialog, useAdminT } from '@/admin/ui';
import type { AccountCard } from './data';
import { discoveryAction, type DiscoveryState } from './discoveryRules';

export function useAccountDiscovery(card: AccountCard) {
  const [state, setState] = useState<DiscoveryState | null>(null);
  const enabled = card.kind === 'venue' || card.kind === 'org';
  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      setState(await rpc<DiscoveryState>('admin_account_discovery', { p_key: card.key }));
    } catch {
      // RPC absente (migration pas encore appliquée) : pas de geste, rien de cassé.
      setState(null);
    }
  }, [card.key, enabled]);
  useEffect(() => { void load(); }, [load]);
  return { state, reload: load };
}

export function DiscoveryDialog({ card, state, open, onOpenChange, onDone }: {
  card: AccountCard; state: DiscoveryState | null; open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void;
}) {
  const { t } = useAdminT();
  const act = discoveryAction(state);
  if (!act) return null;
  return (
    <ReasonDialog open={open} onOpenChange={onOpenChange} tone={act.hide ? 'danger' : 'primary'}
      title={t(act.label)} description={t(act.body)}
      onConfirm={async (reason) => {
        await rpc('admin_set_account_discovery_hidden', { p_key: card.key, p_hidden: act.hide, p_reason: reason });
        onDone();
      }} />
  );
}
