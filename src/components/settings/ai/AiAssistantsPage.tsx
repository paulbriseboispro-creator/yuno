// Assistants IA (V1 Console, R7, maquette `reglages.html#ai`) : une page qui
// fait deux choses, connecter Claude et montrer ce qu'on peut lui demander.
// Plus de journal, de compteurs de questions ni d'historique (décision de Paul :
// « le but est de pas traquer ce qu'il fait via le mcp »).
//
// Connecter = la fiche Yuno de l'annuaire de Claude (même adresse et même
// mécanique qu'avant, `CLAUDE_DIRECTORY_URL`) ; « Connecté » est relu dans
// `mcp_my_connections` (toutes les 4 s pendant 3 minutes après le clic) ;
// « Déconnecter » = `mcp_revoke_connection`, après confirmation. Replié et
// discret : les autres IA déjà branchées (à garder coupables), celles de
// l'équipe (le titulaire les voit et les coupe) et l'ajout manuel de secours.
//
// Servie sur /owner, /manager et /organizer-app/ai-assistants.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Check, Copy, ExternalLink, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/integrations/supabase/client';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { OrgButton, T1, T2, T3, BORDER } from '@/components/org-ui';
import { CLAUDE_CONNECTORS_URL, CLAUDE_DIRECTORY_URL } from '@/crm/lib/aiConnect';
import { AI_BRAND_PATHS } from '@/crm/assets/aiBrands';
import { MCP_SERVER_URL, type McpConnection } from '@/lib/mcp';
import { SettingsShell, Card, Note, INNER } from '../establishment/ui';
import { aiConnectionsView, aiSpaceKey } from './connections';
import { useVenueContext } from '@/hooks/useVenueContext';

const CAPS = [
  { key: 'audit', group: 'understand' },
  { key: 'sources', group: 'understand' },
  { key: 'ticketing', group: 'prepare' },
  { key: 'email', group: 'prepare' },
  { key: 'event', group: 'soon' },
  { key: 'sell', group: 'soon' },
] as const;

const POLL_MS = 4000;
const POLL_FOR_MS = 3 * 60_000;

function ClaudeTile({ size = 52 }: { size?: number }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center" style={{ width: size, height: size, borderRadius: Math.round(size * 0.27), background: '#D97757' }}>
      <svg viewBox="0 0 24 24" width={Math.round(size * 0.54)} height={Math.round(size * 0.54)} fill="#fff"><path d={AI_BRAND_PATHS.claude} /></svg>
    </span>
  );
}

function Tag({ tone, children }: { tone: 'ok' | 'muted'; children: React.ReactNode }) {
  const ok = tone === 'ok';
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold"
      style={ok ? { color: 'var(--acc-34d399)', background: 'color-mix(in srgb, var(--acc-34d399) 13%, transparent)' } : { color: T2, background: 'rgb(var(--ink)/0.06)' }}>
      {ok && <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'currentColor' }} />}
      {children}
    </span>
  );
}

export function AiAssistantsPage() {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const shell = pathname.startsWith('/organizer-app') ? 'org' : 'owner';
  // « Connecté » porte sur l'espace ouvert (club ou organisation), lu dans `spaces`.
  const scope = useVenueContext();
  const spaceKey = aiSpaceKey(scope.scope === 'venue' ? { venueId: scope.venueId } : { organizerUserId: scope.organizerUserId });

  const [connections, setConnections] = useState<McpConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [pollUntil, setPollUntil] = useState(0);
  const [confirmRevoke, setConfirmRevoke] = useState<McpConnection | null>(null);
  const [acting, setActing] = useState(false);
  const [copied, setCopied] = useState(false);
  const wasConnected = useRef<boolean | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('mcp_my_connections' as never);
    const r = data as { ok: boolean; connections?: McpConnection[] } | null;
    if (!error && r?.ok) setConnections(r.connections ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Après « Connecter Claude » : relire jusqu'à voir la connexion (fenêtre de 3 minutes).
  useEffect(() => {
    if (!pollUntil) return;
    const id = window.setInterval(() => {
      if (Date.now() > pollUntil) { setPollUntil(0); return; }
      void load();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [pollUntil, load]);

  const view = aiConnectionsView(connections, spaceKey);
  const elsewhere = view.claudeElsewhere;
  const claude = view.claude;

  useEffect(() => {
    if (loading) return;
    if (wasConnected.current === false && claude) {
      toast.success(t('aiv1.connectedToast'));
      setPollUntil(0);
    }
    wasConnected.current = !!claude;
  }, [claude, loading, t]);

  const connect = () => {
    // Dans le geste du clic : Safari bloque une fenêtre ouverte après un await.
    window.open(CLAUDE_DIRECTORY_URL, '_blank', 'noopener');
    setPollUntil(Date.now() + POLL_FOR_MS);
  };

  const revoke = async (c: McpConnection) => {
    setActing(true);
    const { data, error } = await supabase.rpc('mcp_revoke_connection' as never, { p_grant_id: c.id } as never);
    setActing(false);
    setConfirmRevoke(null);
    if (error || !(data as { ok?: boolean } | null)?.ok) { toast.error(t('aiv1.error')); return; }
    toast.success(t('aiv1.revokedToast'));
    void load();
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(MCP_SERVER_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error(t('aiv1.copyFailed'));
    }
  };

  if (loading || scope.loading) return <OwnerPageSkeleton variant="form" />;

  const otherRows = [...view.others.map((c) => ({ c, team: false })), ...view.team.map((c) => ({ c, team: true }))];

  return (
    <SettingsShell shell={shell} title={t('aiSettings.title')} subtitle={t('aiv1.sub')}>
      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3.5">
          <div className="flex min-w-0 items-center gap-3.5">
            <ClaudeTile />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2" style={{ color: T1, fontSize: 19, fontWeight: 650 }}>
                Claude {claude && <Tag tone="ok">{t('aiv1.connected')}</Tag>}
                {!claude && elsewhere && (
                  <Tag tone="muted">{t('aiv1.connectedElsewhere').replace('{spaces}', elsewhere.spaces.map((s) => s.name).join(', '))}</Tag>
                )}
              </div>
              <p style={{ color: T2, fontSize: 13.5 }}>{claude ? t('aiv1.subOn') : elsewhere ? t('aiv1.subElsewhere') : t('aiv1.subOff')}</p>
            </div>
          </div>
          {claude ? (
            <OrgButton variant="secondary" onClick={() => setConfirmRevoke(claude)} disabled={acting}>{t('aiv1.disconnect')}</OrgButton>
          ) : (
            <OrgButton variant="primary" onClick={connect}><ExternalLink className="h-4 w-4" />{t('aiv1.connect')}</OrgButton>
          )}
        </div>
        {!claude && (
          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {(['s1', 's2', 's3'] as const).map((s, i) => (
              <div key={s} className="p-3.5" style={INNER}>
                <div className="flex items-center gap-2" style={{ color: T1, fontWeight: 600, fontSize: 13.5 }}>
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[12px] font-bold" style={{ background: 'rgb(var(--ink)/0.1)' }}>{i + 1}</span>
                  {t(`aiv1.step.${s}`)}
                </div>
                <Note className="mt-1">{t(`aiv1.step.${s}d`)}</Note>
              </div>
            ))}
          </div>
        )}
        {pollUntil > 0 && !claude && <Note className="mt-3">{t('aiv1.waiting')}</Note>}
      </Card>

      <h2 className="mb-3 mt-6" style={{ color: T1, fontSize: 15.5, fontWeight: 600 }}>{t('aiv1.capsTitle')}</h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {CAPS.map(({ key, group }) => (
          <div key={key} className={group === 'soon' ? 'opacity-60' : ''}>
            <Card className="h-full">
              <span style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{t(`aiv1.group.${group}`)}</span>
              <p className="mb-1.5 mt-2" style={{ color: T1, fontSize: 15.5, fontWeight: 600 }}>{t(`aiv1.cap.${key}`)}</p>
              <p style={{ color: T2, fontSize: 13.5, lineHeight: 1.5 }}>« {t(`aiv1.cap.${key}Q`)} »</p>
            </Card>
          </div>
        ))}
      </div>

      <Card className="mt-4">
        <div className="flex flex-wrap items-center gap-3.5">
          <div className="min-w-[240px] flex-1">
            <p style={{ color: T1, fontWeight: 600 }}>{t('aiv1.controlTitle')}</p>
            <Note>{t('aiv1.controlBody')}</Note>
          </div>
          <Tag tone="muted">{t('aiv1.otherSoon')}</Tag>
        </div>
      </Card>

      <div className="mt-4 space-y-2">
        {otherRows.length > 0 && (
          <details className="group rounded-[14px] px-4 py-3" style={{ border: `1px solid ${BORDER}` }}>
            <summary className="flex cursor-pointer list-none items-center justify-between text-[13px] font-semibold" style={{ color: T2 }}>
              {(otherRows.length === 1 ? t('aiv1.othersOne') : t('aiv1.others')).replace('{n}', String(otherRows.length))}
              <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3 space-y-2">
              {otherRows.map(({ c, team }) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5" style={INNER}>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold" style={{ color: T1 }}>{c.client_name}</p>
                    <p className="truncate text-[12px]" style={{ color: T3 }}>
                      {team && c.person ? t('aiv1.team').replace('{name}', c.person) : t('aiv1.yours')}
                      {c.spaces.length > 0 ? ` · ${c.spaces.map((s) => s.name).join(' · ')}` : ''}
                    </p>
                  </div>
                  <OrgButton size="sm" variant="danger" onClick={() => setConfirmRevoke(c)} disabled={acting}>{t('aiv1.disconnect')}</OrgButton>
                </div>
              ))}
            </div>
          </details>
        )}
        <details className="group rounded-[14px] px-4 py-3" style={{ border: `1px solid ${BORDER}` }}>
          <summary className="flex cursor-pointer list-none items-center justify-between text-[13px] font-semibold" style={{ color: T2 }}>
            {t('aiv1.manual')}
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <Note className="mt-2">{t('aiv1.manualD')}</Note>
          <div className="mt-2 flex items-center gap-2 px-3 py-2" style={INNER}>
            <code className="min-w-0 flex-1 truncate text-[13px]" style={{ color: T1 }}>{MCP_SERVER_URL}</code>
            <OrgButton size="sm" onClick={copyUrl}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? t('aiMcp.copied') : t('aiMcp.copy')}</OrgButton>
          </div>
          <a href={CLAUDE_CONNECTORS_URL} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-[12.5px] underline" style={{ color: T2 }}>
            {t('aiv1.manualOpen')}<ExternalLink className="h-3 w-3" />
          </a>
        </details>
      </div>

      <AlertDialog open={!!confirmRevoke} onOpenChange={(v) => !v && setConfirmRevoke(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('aiv1.revokeTitle').replace('{client}', confirmRevoke?.client_name ?? '')}</AlertDialogTitle>
            <AlertDialogDescription>{t('aiv1.revokeDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmRevoke && revoke(confirmRevoke)} className="bg-destructive text-destructive-foreground">
              {t('aiv1.disconnect')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsShell>
  );
}
