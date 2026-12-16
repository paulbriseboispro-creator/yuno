import { useState, useEffect } from 'react';
import EmailHealthPanel from '@/components/campaigns/EmailHealthPanel';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, BarChart3, Database, Loader2, Mail, Plus, Sparkles, Trash2, Upload, Zap } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/integrations/supabase/client';
import { useActingOrganizer } from '@/hooks/useActingOrganizer';
import StudioShell from '@/components/email-studio/StudioShell';
import CampaignReport from '@/components/campaigns/CampaignReport';
import { slugifyVenueName } from '@/lib/emailCampaign';
import ContactImportDialog from '@/components/contacts/ContactImportDialog';
import EmailCreditsDialog, { useEmailCreditsReturn } from '@/components/campaigns/EmailCreditsDialog';
import EmailQuotaCard from '@/components/campaigns/EmailQuotaCard';
import CampaignSendProgress from '@/components/campaigns/CampaignSendProgress';
import TemplatesSection from '@/components/campaigns/TemplatesSection';
import EmailAutomationsPanel from '@/components/campaigns/EmailAutomationsPanel';
import AutomationSuggestions from '@/components/campaigns/AutomationSuggestions';
import ContactBasePanel from '@/components/contacts/ContactBasePanel';
import {
  OrgPage, OrgPageHeader, OrgCard, OrgPill, OrgButton, OrgEmptyState,
  T1, T2, T3,
} from '@/components/org-ui';
import { useLanguage } from '@/contexts/LanguageContext';
import { translate } from '@/i18n/orgTranslate';

type Campaign = {
  id: string; name: string; type: 'promotional' | 'informational';
  subject: string; status: string; recipients_count: number; opens_count: number; clicks_count: number;
};

type PillTone = 'default' | 'success' | 'danger' | 'warn' | 'info' | 'muted';

const STATUS_META: Record<string, { fr: string; en: string; es: string; tone: PillTone }> = {
  draft: { fr: 'Brouillon', en: 'Draft', es: 'Borrador', tone: 'muted' },
  scheduled: { fr: 'Planifiée', en: 'Scheduled', es: 'Programada', tone: 'info' },
  sending: { fr: 'Envoi en cours', en: 'Sending', es: 'Enviando', tone: 'warn' },
  paused: { fr: 'En pause', en: 'Paused', es: 'En pausa', tone: 'warn' },
  sent: { fr: 'Envoyée', en: 'Sent', es: 'Enviada', tone: 'success' },
  failed: { fr: 'Échec', en: 'Failed', es: 'Fallida', tone: 'danger' },
  cancelled: { fr: 'Annulée', en: 'Cancelled', es: 'Cancelada', tone: 'muted' },
};

export default function OrgAppCampaigns() {
  const navigate = useNavigate();
  const { organizerId, organizationName, organizationLogoUrl } = useActingOrganizer();
  const { language } = useLanguage();
  const t = (fr: string, en: string, es?: string) => translate(language, fr, en, es);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [importOpen, setImportOpen] = useState(false);
  const [segmentsOpen, setSegmentsOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  // Relit le quota après un achat abouti (retour Stripe ou crédit démo).
  const [quotaSeq, setQuotaSeq] = useState(0);
  const bumpQuota = () => setQuotaSeq((n) => n + 1);
  useEmailCreditsReturn(bumpQuota);
  const [pendingDelete, setPendingDelete] = useState<Campaign | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!organizerId) return;
    supabase.from('email_campaigns').select('id,name,type,subject,status,recipients_count,opens_count,clicks_count')
      // Les enfants des recettes automatiques vivent sur la page Automatisations ;
      // les campagnes de Yuno CRM (`product = 'crm'`) vivent dans la Console CRM.
      .eq('organizer_user_id', organizerId).is('automation_id' as never, null).or('product.is.null,product.neq.crm').order('created_at', { ascending: false })
      .then(({ data }) => { setCampaigns((data || []) as Campaign[]); setLoading(false); });
  }, [organizerId]);

  // Suppression d'un brouillon. Le trigger guard_email_campaign_delete a le
  // dernier mot : la ligne ne quitte l'écran qu'après un aller-retour réussi.
  const deleteDraft = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    const { error } = await supabase.from('email_campaigns').delete().eq('id', pendingDelete.id);
    setDeleting(false);
    if (error) {
      toast.error(t('Impossible de supprimer ce brouillon.', 'Could not delete this draft.', 'No se ha podido eliminar este borrador.'));
      return;
    }
    setCampaigns((prev) => prev.filter((x) => x.id !== pendingDelete.id));
    setPendingDelete(null);
    toast.success(t('Brouillon supprimé', 'Draft deleted', 'Borrador eliminado'));
  };

  const orgName = organizationName || 'Mon organisation';
  const fromAddr = `${slugifyVenueName(orgName)}@yunoapp.eu`;

  return (
    <OrgPage className="w-full sm:px-6 lg:px-8">
      <div className="mb-4 flex items-center gap-2">
        <button onClick={() => navigate('/organizer-app')} className="inline-flex h-8 w-8 items-center justify-center rounded-lg" style={{ color: T3 }}>
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <OrgPageHeader
            title={t('Campagnes Email', 'Email campaigns', 'Campañas de email')}
            subtitle={t('Newsletter & emails de service à votre audience', 'Newsletter & service emails to your audience', 'Newsletter y emails de servicio para tu audiencia')}
            actions={
              <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">
                <OrgButton variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
                  <Upload className="h-4 w-4" /> <span className="hidden sm:inline">{t('Importer ma liste', 'Import my list', 'Importar mi lista')}</span>
                </OrgButton>
                <OrgButton variant="secondary" size="sm" onClick={() => setSegmentsOpen(true)}>
                  <Sparkles className="h-4 w-4" /> <span className="hidden sm:inline">{t('Segments intelligents', 'Smart segments', 'Segmentos inteligentes')}</span>
                </OrgButton>
                <OrgButton variant="secondary" size="sm" onClick={() => navigate('/organizer-app/campaigns/contacts')}>
                  <Database className="h-4 w-4" /> <span className="hidden sm:inline">{t('Ma base', 'My contacts', 'Mi base')}</span>
                </OrgButton>
                <OrgButton variant="secondary" size="sm" onClick={() => navigate('/organizer-app/campaigns/automations')}>
                  <Zap className="h-4 w-4" /> <span className="hidden sm:inline">{t('Automatisations', 'Automations', 'Automatizaciones')}</span>
                </OrgButton>
                <OrgButton variant="primary" size="sm" onClick={() => navigate('/organizer-app/campaigns/new')}>
                  <Plus className="h-4 w-4" /> <span className="hidden sm:inline">{t('Nouvelle campagne', 'New campaign', 'Nueva campaña')}</span>
                </OrgButton>
              </div>
            }
          />
        </div>
      </div>

      <div className="space-y-4">
        {/* Quota d'envoi du mois : le plafond décide de ce qui peut partir,
            il se lit avant d'écrire — pas au dernier écran du Studio. */}
        {organizerId && (
          <EmailQuotaCard
            scope={{ kind: 'organizer', organizerId: organizerId, name: orgName }}
            onBuy={() => setCreditsOpen(true)}
            refreshKey={quotaSeq}
          />
        )}

        {/* Yuno te propose d'allumer… (recettes éteintes que les faits justifient) */}
        {organizerId && (
          <AutomationSuggestions
            scope={{ kind: 'organizer', organizerId: organizerId, name: orgName }}
            basePath="/organizer-app/campaigns"
            variant="card"
          />
        )}

        <div className="flex items-start gap-3 rounded-xl p-4" style={{ background: 'rgba(234,179,8,0.06)', border: '1px solid rgba(234,179,8,0.22)' }}>
          <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" style={{ color: 'var(--acc-fcd34d)' }} />
          <p style={{ color: T3, fontSize: 12.5 }}>
            {t('Les emails partent depuis', 'Emails are sent from', 'Los emails se envían desde')} <span className="font-mono font-semibold" style={{ color: T2 }}>{fromAddr}</span>.
            {' '}{t(
              'Les emails marketing ne sont envoyés qu\'aux contacts ayant explicitement accepté vos communications (RGPD).',
              'Marketing emails are only sent to contacts who explicitly opted in to your communications (GDPR).',
              'Los emails de marketing solo se envían a los contactos que han aceptado explícitamente tus comunicaciones (RGPD).',
            )}
          </p>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" style={{ color: T3 }} /></div>
        ) : campaigns.length === 0 ? (
          <OrgEmptyState icon={Mail} title={t('Aucune campagne pour le moment.', 'No campaigns yet.', 'Aún no hay campañas.')} description={t('Créez la première !', 'Create your first one!', '¡Crea la primera!')} />
        ) : (
          <div className="space-y-3">
            {campaigns.map((c) => {
              const s = STATUS_META[c.status];
              const statusLabel = s ? t(s.fr, s.en, s.es) : c.status;
              const statusTone: PillTone = s?.tone ?? 'muted';
              const openRate = c.recipients_count > 0 ? ((c.opens_count / c.recipients_count) * 100).toFixed(1) : '0';
              const inFlight = c.status === 'sending' || c.status === 'paused';
              return (
                <div key={c.id} className="space-y-2">
                <OrgCard onClick={() => navigate(['sent', 'sending', 'paused'].includes(c.status)
                  ? `/organizer-app/campaigns/${c.id}/report`
                  : `/organizer-app/campaigns/${c.id}/edit`)} className="cursor-pointer">
                  <div className="flex items-center justify-between gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <h3 className="truncate" style={{ color: T1, fontSize: 14, fontWeight: 600 }}>{c.name}</h3>
                        <OrgPill tone="muted">{c.type === 'promotional' ? t('Marketing', 'Marketing', 'Marketing') : t('Informatif', 'Informational', 'Informativo')}</OrgPill>
                        <OrgPill tone={statusTone}>{statusLabel}</OrgPill>
                      </div>
                      <p className="truncate" style={{ color: T3, fontSize: 12.5 }}>{c.subject}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right">
                        <div style={{ color: T1, fontSize: 13, fontWeight: 560 }}>{c.recipients_count} {t('destinataires', 'recipients', 'destinatarios')}</div>
                        <div style={{ color: T3, fontSize: 11.5 }}>{openRate}% {t('ouvertures', 'opens', 'aperturas')}</div>
                      </div>
                      {c.status === 'sent' && <BarChart3 className="h-4 w-4" style={{ color: T3 }} />}
                      {/* Corbeille sur les brouillons seulement : une campagne
                          partie garde ses destinataires et ses statistiques. */}
                      {c.status === 'draft' && (
                        <button
                          type="button"
                          aria-label={t('Supprimer le brouillon', 'Delete draft', 'Eliminar el borrador')}
                          title={t('Supprimer le brouillon', 'Delete draft', 'Eliminar el borrador')}
                          onClick={(e) => { e.stopPropagation(); setPendingDelete(c); }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-white/5"
                          style={{ color: T3 }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </OrgCard>
                {inFlight && (
                  <CampaignSendProgress
                    campaignId={c.id}
                    onSettled={(status) => setCampaigns((prev) => prev.map((x) => x.id === c.id ? { ...x, status } : x))}
                    onBuyCredits={() => setCreditsOpen(true)}
                    onOpenReport={() => navigate(`/organizer-app/campaigns/${c.id}/report`)}
                  />
                )}
                </div>
              );
            })}
          </div>
        )}

        {/* Mes modèles : voir, modifier, supprimer — sous les campagnes. */}
        {organizerId && (
          <TemplatesSection
            basePath="/organizer-app/campaigns"
            scope={{ kind: 'organizer', organizerId: organizerId, name: organizationName || 'Mon organisation', logoUrl: null, city: null }}
          />
        )}
      </div>

      {organizerId && (
        <EmailCreditsDialog
          open={creditsOpen}
          onClose={() => setCreditsOpen(false)}
          scope={{ kind: 'organizer', organizerId: organizerId }}
          onCredited={bumpQuota}
        />
      )}
      {organizerId && (
        <>
          <ContactImportDialog
            open={importOpen}
            onClose={() => setImportOpen(false)}
            scope={{ kind: 'organizer', organizerId: organizerId }}
          />
          <ContactImportDialog
            open={segmentsOpen}
            mode="analyze"
            onClose={() => setSegmentsOpen(false)}
            scope={{ kind: 'organizer', organizerId: organizerId }}
            basePath="/organizer-app/campaigns"
          />
        </>
      )}

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('Supprimer « ', 'Delete « ', 'Eliminar « ')}{pendingDelete?.name || ''}{t(' » ?', ' »?', ' »?')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "Ce brouillon n'a jamais été envoyé : rien ne part, rien n'est perdu côté statistiques. La suppression est définitive.",
                'This draft was never sent: nothing goes out, no stats are lost. Deletion is permanent.',
                'Este borrador nunca se envió: no sale nada y no se pierde ninguna estadística. La eliminación es definitiva.',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Annuler', 'Cancel', 'Cancelar')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); void deleteDraft(); }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : t('Supprimer', 'Delete', 'Eliminar')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </OrgPage>
  );
}

/**
 * Logo de l'organisateur : `profiles.organization_logo_url` d'abord, repli sur
 * l'avatar de `organizer_profiles` — même ordre que resolveSender() côté envoi,
 * pour que l'aperçu et l'email reçu montrent la même marque.
 */
function useOrganizerLogo(userId: string | undefined, fromProfile: string | null): string | null {
  const [fallback, setFallback] = useState<string | null>(null);
  useEffect(() => {
    if (!userId || fromProfile) return;
    let cancelled = false;
    supabase.from('organizer_profiles').select('avatar_url').eq('user_id', userId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setFallback(data?.avatar_url || null); });
    return () => { cancelled = true; };
  }, [userId, fromProfile]);
  return fromProfile || fallback;
}

export function OrgAppCampaignEditor({ templateMode = false }: { templateMode?: boolean } = {}) {
  const { organizerId, organizationName, organizationLogoUrl, loading } = useActingOrganizer();
  const logoUrl = useOrganizerLogo(
    organizerId,
    organizationLogoUrl,
  );
  // On attend le profil AVANT de monter le Studio : sinon le brouillon est créé
  // avec « Mon organisation » et sans logo, et ces valeurs restent figées dans
  // les blocs de la campagne.
  if (!organizerId || loading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  return (
    <StudioShell
      basePath="/organizer-app/campaigns"
      templateMode={templateMode}
      scope={{
        kind: 'organizer',
        organizerId: organizerId,
        name: organizationName || 'Mon organisation',
        logoUrl,
        city: null,
      }}
    />
  );
}

/** Édition d'un modèle dans le studio (route campaigns/templates/:id). */
export function OrgAppCampaignTemplateEditor() {
  return <OrgAppCampaignEditor templateMode />;
}

export function OrgAppCampaignReport() {
  const { organizerId, organizationName, organizationLogoUrl } = useActingOrganizer();
  if (!organizerId) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  return (
    <CampaignReport
      basePath="/organizer-app/campaigns"
      scope={{
        kind: 'organizer',
        organizerId: organizerId,
        name: organizationName || 'Mon organisation',
        logoUrl: organizationLogoUrl,
        city: null,
      }}
    />
  );
}

/** Ma base de contacts (route campaigns/contacts). */
export function OrgAppContactBase() {
  const { organizerId, organizationName, organizationLogoUrl, loading } = useActingOrganizer();
  if (!organizerId || loading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  return (
    <ContactBasePanel
      basePath="/organizer-app/campaigns"
      scope={{ kind: 'organizer', organizerId: organizerId, name: organizationName || 'Mon organisation' }}
    />
  );
}

/** Page Automatisations email (route campaigns/automations). */
export function OrgAppEmailAutomations() {
  const { organizerId, organizationName, organizationLogoUrl, loading } = useActingOrganizer();
  const logoUrl = useOrganizerLogo(
    organizerId,
    organizationLogoUrl,
  );
  if (!organizerId || loading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  return (
    <EmailAutomationsPanel
      basePath="/organizer-app/campaigns"
      scope={{
        kind: 'organizer',
        organizerId: organizerId,
        name: organizationName || 'Mon organisation',
        logoUrl,
        city: null,
      }}
    />
  );
}

/** E-mails › Santé des envois (`/organizer-app/campaigns/health`). */
export function OrgAppEmailHealth() {
  const { organizerId, organizationName, loading } = useActingOrganizer();
  if (!organizerId || loading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  return <EmailHealthPanel basePath="/organizer-app/campaigns" scope={{ kind: 'organizer', organizerId, name: organizationName || 'Mon organisation' }} />;
}
