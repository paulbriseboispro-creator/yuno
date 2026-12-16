// Assistance Yuno (accès assisté) : page de consentement du titulaire.
//
// Servie sur /owner/support-access, /manager/support-access et
// /organizer-app/support-access : la même page pour les trois Consoles.
// Maquette validée : docs/audit/2026-12-15-v1-console/maquettes/reglages.html#sup
// (R9). Pleine largeur, deux colonnes sur grand écran : à gauche l'accès et
// « Ce que cet accès couvre », à droite le journal, qui dit QUOI a changé
// (migration 20270116100000, `get_support_journal`, règles dans
// src/lib/supportJournal.ts).
//
// Gestes, RPC inchangées : demander l'aide (request_support_help), accorder
// (approve_support_grant, y compris en arrivant de l'e-mail par ?approve=),
// refuser ou couper (revoke_support_grant, avec confirmation).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDashboardMode } from '@/contexts/DashboardModeContext';
import { isPreviewActive } from '@/contexts/PreviewModeContext';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { T1, T2 } from '@/components/org-ui';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { formatMoney } from '@/lib/money';
import { isSupportSessionActive } from '@/lib/supportSession';
import type { JournalFormat } from '@/lib/supportJournal';
import { useSupportAccess, type GrantRow } from '@/components/settings/support/useSupportAccess';
import { SupportAccessCard } from '@/components/settings/support/SupportAccessCard';
import { SupportScopeCard } from '@/components/settings/support/SupportScopeCard';
import { SupportJournalCard } from '@/components/settings/support/SupportJournalCard';
import { SupportGrantHistory } from '@/components/settings/support/SupportGrantHistory';

export default function SupportAccessSettings() {
  const { t, language } = useLanguage();
  const { mode, basePath } = useDashboardMode();
  const { user } = useAuth();
  const state = useSupportAccess(user?.id);
  const { pending, active, liveSession, loading, reload } = state;

  const [acting, setActing] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState<GrantRow | null>(null);
  const [emailPromptGrant, setEmailPromptGrant] = useState<GrantRow | null>(null);
  const emailPromptConsumed = useRef(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // Une session d'assistance ou un aperçu démo voient la page sans boutons :
  // l'accord est celui du titulaire, la base refuserait de toute façon.
  const readOnly = isSupportSessionActive() || isPreviewActive();

  const dfLocale = language === 'fr' ? fr : language === 'es' ? es : enUS;
  const intlLocale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  const fmt: JournalFormat = useMemo(() => ({
    money: (n) => formatMoney(n, intlLocale),
    dateTime: (iso) => format(new Date(iso), 'd MMM · HH:mm', { locale: dfLocale }),
    time: (iso) => format(new Date(iso), 'HH:mm', { locale: dfLocale }),
    num: (n) => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 2 }).format(n),
    plural: (n) => (new Intl.PluralRules(intlLocale).select(n) === 'one' ? 'one' : 'other'),
  }), [dfLocale, intlLocale]);
  const fmtDate = (iso: string) => format(new Date(iso), 'd MMM yyyy', { locale: dfLocale });

  // Arrivée depuis l'e-mail de demande (?approve=<id>) : la décision s'ouvre
  // une fois, d'elle-même ; « Annuler » laisse la demande en attente.
  useEffect(() => {
    if (emailPromptConsumed.current || loading || !pending) return;
    if (!searchParams.get('approve')) return;
    emailPromptConsumed.current = true;
    if (!readOnly) setEmailPromptGrant(pending);
    searchParams.delete('approve');
    setSearchParams(searchParams, { replace: true });
  }, [loading, pending, searchParams, setSearchParams, readOnly]);

  const run = async (fn: () => PromiseLike<{ error: unknown }>, done: string) => {
    setActing(true);
    const { error } = await fn();
    setActing(false);
    if (error) { toast.error(t('supportAccess.errorGeneric')); return false; }
    toast.success(t(done));
    void reload();
    return true;
  };
  const approve = (g: GrantRow) => run(() => supabase.rpc('approve_support_grant', { _grant_id: g.id }), 'supportAccess.approved');
  const revoke = async (g: GrantRow) => {
    await run(() => supabase.rpc('revoke_support_grant', { _grant_id: g.id }), 'supportAccess.revoked');
    setConfirmRevoke(null);
  };
  // Le pro demande lui-même : le consentement EST ce clic, le grant naît actif.
  const ask = () => run(() => supabase.rpc('request_support_help', { _reason: t('supportAccess.askReason') }), 'supportAccess.askDone');

  const isOrg = mode === 'organizer' || mode === 'agency';
  const header = isOrg ? null : <OwnerHeader title={t('supportAccess.title')} showBackButton backTo={basePath || '/owner/dashboard'} />;

  if (loading) {
    return (
      <div>
        {header}
        <OwnerPageSkeleton variant="detail" />
      </div>
    );
  }

  return (
    <div>
      {header}
      <div className="w-full px-4 pb-16 pt-4 sm:px-6 lg:px-8">
        <div className="mb-5 min-w-0">
          {isOrg && (
            <h1 style={{ color: T1, fontSize: 18, fontWeight: 650, letterSpacing: '-0.01em', margin: 0 }}>{t('supportAccess.title')}</h1>
          )}
          <p style={{ color: T2, fontSize: 13.5, marginTop: isOrg ? 3 : 0 }}>{t('supj.sub')}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:items-start">
          <div className="flex flex-col gap-4">
            <SupportAccessCard
              pending={pending}
              active={active}
              liveSession={liveSession}
              acting={acting}
              readOnly={readOnly}
              fmtDate={fmtDate}
              onApprove={(g) => { void approve(g); }}
              onRefuse={(g) => setConfirmRevoke(g)}
              onRevoke={(g) => setConfirmRevoke(g)}
              onAsk={() => { void ask(); }}
            />
            <SupportScopeCard />
            <SupportGrantHistory grants={state.grants} fmtDay={fmtDate} />
          </div>
          <SupportJournalCard rows={state.journal} sessions={state.sessions} fmt={fmt} />
        </div>
      </div>

      <AlertDialog open={!!emailPromptGrant} onOpenChange={(v) => !v && setEmailPromptGrant(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('supportAccess.pendingTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('supportAccess.pendingDesc')}
              {emailPromptGrant?.reason ? ` « ${emailPromptGrant.reason} »` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (emailPromptGrant) void approve(emailPromptGrant);
                setEmailPromptGrant(null);
              }}
            >
              {t('supportAccess.acceptCta')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmRevoke} onOpenChange={(v) => !v && setConfirmRevoke(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmRevoke?.status === 'pending' ? t('supj.refuseConfirmTitle') : t('supportAccess.revokeConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmRevoke?.status === 'pending' ? t('supj.refuseConfirmDesc') : t('supportAccess.revokeConfirmDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (confirmRevoke) void revoke(confirmRevoke); }}
              className="bg-destructive text-destructive-foreground"
            >
              {confirmRevoke?.status === 'pending' ? t('supportAccess.refuseCta') : t('supportAccess.revokeCta')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
