import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { rowsFromDirectRead, type JournalRow, type JournalSessionInfo } from '@/lib/supportJournal';

export interface GrantRow {
  id: string;
  status: string;
  scope: string;
  reason: string | null;
  approved_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface SessionRow extends JournalSessionInfo {
  created_at: string;
}

type LooseRpc = (name: string, params: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
// Lié au client : `supabase.rpc` détaché perd son `this` et lève à l'appel.
const rpc = (supabase.rpc as unknown as LooseRpc).bind(supabase);

/** La RPC n'existe pas encore (migration 20270116100000 non appliquée). */
const isMissingFn = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist/i.test(e.message ?? ''));

// expires_at NULL = accord valable jusqu'à révocation (20260907120000).
export const grantIsOpen = (g: { expires_at: string | null }) => !g.expires_at || new Date(g.expires_at) > new Date();

/**
 * L'état de l'accès assisté du titulaire connecté : autorisations, sessions et
 * journal. Le journal vient de `get_support_journal` (détail lisible) et
 * retombe sur la lecture directe d'avant si la fonction n'existe pas encore,
 * sans erreur visible.
 */
export function useSupportAccess(userId: string | undefined) {
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [journal, setJournal] = useState<JournalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailed, setDetailed] = useState(true);

  const load = useCallback(async () => {
    if (!userId) return;
    const [g, s, j] = await Promise.all([
      supabase.from('admin_support_grants')
        .select('id, status, scope, reason, approved_at, revoked_at, expires_at, created_at')
        .eq('target_user_id', userId).order('created_at', { ascending: false }).limit(20),
      supabase.from('admin_support_sessions')
        .select('id, status, created_at, ended_at, expires_at')
        .eq('target_user_id', userId).order('created_at', { ascending: false }).limit(40),
      rpc('get_support_journal', { p_limit: 120 }),
    ]);
    setGrants((g.data as GrantRow[]) ?? []);
    setSessions((s.data as SessionRow[]) ?? []);

    if (!j.error) {
      setJournal((j.data as JournalRow[]) ?? []);
      setDetailed(true);
    } else {
      if (!isMissingFn(j.error)) console.warn('get_support_journal:', j.error.message);
      const a = await supabase.from('admin_support_audit')
        .select('id, action, table_name, created_at, session_id, actor_id')
        .eq('target_user_id', userId).order('created_at', { ascending: false }).limit(80);
      setJournal(rowsFromDirectRead(a.data ?? [], userId));
      setDetailed(false);
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  const pending = grants.find((g) => g.status === 'pending' && grantIsOpen(g)) ?? null;
  const active = grants.find((g) => g.status === 'active' && grantIsOpen(g)) ?? null;
  const liveSession = sessions.find((s) => s.status === 'active' && new Date(s.expires_at) > new Date()) ?? null;

  return { grants, sessions, journal, loading, detailed, pending, active, liveSession, reload: load };
}
