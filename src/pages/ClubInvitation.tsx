import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, X, UserPlus, PenLine, CreditCard } from 'lucide-react';
import { translate } from '@/i18n/orgTranslate';
import { externalCollectors, isExternalAgreement, normalizeSplitRules, readRemuneration } from '@/lib/splitRules';
import { SettlementRecap } from '@/components/collab/SettlementModeSwitch';
import { TiersRecap } from '@/components/collab/TieredRemunerationEditor';
import { useToast } from '@/hooks/use-toast';
import { InvitationLayout, type InvitationRow } from '@/components/invitation/InvitationLayout';
import { useLanguage } from '@/contexts/LanguageContext';
import { format } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';

interface InvitationData {
  invitation: {
    id: string;
    club_name: string;
    club_email: string;
    club_city: string | null;
    club_address: string | null;
    contact_first_name: string | null;
    contact_last_name: string | null;
    invitation_message: string | null;
    status: string;
    expires_at: string;
    event_id: string | null;
    organizer_user_id: string;
    default_split_rules?: unknown;
  };
  organizer: {
    first_name: string | null;
    last_name: string | null;
    organization_name: string | null;
    avatar_url: string | null;
  } | null;
  event: {
    id: string;
    title: string;
    start_at: string;
    poster_url: string | null;
  } | null;
  expired: boolean;
}

export default function ClubInvitationPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const tr = (frTxt: string, en: string, esTxt?: string) => translate(language, frTxt, en, esTxt);
  const dateLocale = language === 'fr' ? fr : language === 'es' ? es : enUS;

  const [data, setData] = useState<InvitationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Token manquant dans le lien.');
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const { data: result, error } = await supabase.functions.invoke(
          `accept-club-collab-invitation?token=${encodeURIComponent(token)}`,
          { method: 'GET' }
        );
        if (error) throw error;
        if ((result as { error?: string } | null)?.error) throw new Error((result as { error: string }).error);
        setData(result as InvitationData);
      } catch (err) {
        setError((err as Error).message ?? 'Invitation introuvable.');
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const organizerLabel =
    data?.organizer?.organization_name ||
    [data?.organizer?.first_name, data?.organizer?.last_name].filter(Boolean).join(' ') ||
    'Un organisateur Yuno';

  const handleAccept = async () => {
    if (!token) return;
    if (!user) {
      // Un club invité n'a (presque) jamais de compte : ouvrir directement le
      // formulaire d'inscription, email de l'invitation pré-rempli. « ¿Ya tienes
      // cuenta? » reste à un clic pour les autres.
      const params = new URLSearchParams({ redirect: `/club-invitation?token=${token}`, signup: 'true' });
      if (invitation?.club_email) params.set('email', invitation.club_email);
      navigate(`/auth?${params.toString()}`);
      return;
    }
    setSubmitting(true);
    try {
      const { data: result, error } = await supabase.functions.invoke(
        'accept-club-collab-invitation',
        { body: { token, action: 'accept' } }
      );
      if (error) throw error;
      if ((result as { error?: string } | null)?.error) throw new Error((result as { error: string }).error);
      toast({
        title: t('clubInv.welcome'),
        description: t('clubInv.welcomeDesc'),
      });
      // Navigation COMPLÈTE, pas un navigate() : la session en mémoire a été
      // ouverte avant l'acceptation, elle ne porte ni le rôle owner ni le club
      // que l'edge vient de créer — OwnerRoute renvoyait le nouveau club sur la
      // page d'accueil publique, sans un mot. Recharger relit rôles et profil
      // … et atterrir sur Collaborations, pas sur le tableau de bord générique :
      // c'est là que vivent la proposition à signer, le partenaire, et le guide
      // de configuration. Un club invité pour UNE soirée ne doit pas chercher.
      window.location.assign('/owner/collaborations');
    } catch (err) {
      toast({ title: t('clubInv.error'), description: (err as Error).message, variant: 'destructive' });
      setSubmitting(false);
    }
  };

  const handleDecline = async () => {
    if (!token) return;
    if (!confirm(t('clubInv.confirmDecline'))) return;
    setSubmitting(true);
    try {
      await supabase.functions.invoke('accept-club-collab-invitation', {
        body: { token, action: 'decline' },
      });
      toast({ title: t('clubInv.declined') });
      navigate('/');
    } catch (err) {
      toast({ title: t('clubInv.error'), description: (err as Error).message, variant: 'destructive' });
      setSubmitting(false);
    }
  };

  if (loading || authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md p-8 text-center">
          <X className="h-10 w-10 mx-auto text-destructive mb-3" />
          <h1 className="text-xl font-bold mb-2">{t('clubInv.invalidTitle')}</h1>
          <p className="text-sm text-muted-foreground mb-6">{error ?? t('clubInv.linkNotFound')}</p>
          <Button onClick={() => navigate('/')}>{t('clubInv.backHome')}</Button>
        </Card>
      </div>
    );
  }

  const { invitation, event, expired } = data;
  const alreadyHandled = invitation.status !== 'pending';

  // « Réglé entre vous » : pas de contrat, la vente est ouverte, chacun encaisse ce qu'il vend.
  const ext = externalCollectors(invitation.default_split_rules);
  const clubTickets = ext?.tickets === 'venue';
  const clubTables = ext?.tables === 'venue';
  const clubWhat = clubTickets && clubTables
    ? tr('les billets et les tables', 'the tickets and the tables', 'las entradas y las mesas')
    : clubTables
      ? tr('les tables', 'the tables', 'las mesas')
      : clubTickets
        ? tr('les billets', 'the tickets', 'las entradas')
        : null;
  // Parcours v3 (30/11) : l'invitation porte ce que le club gère et qui reçoit l'argent.
  const v3Resp = ext ? (invitation.default_split_rules as { responsibilities?: { operations?: string; design?: string } } | null)?.responsibilities ?? null : null;
  const clubGets = !!ext && clubTickets && clubTables;
  const clubHandles = v3Resp ? [
    v3Resp.operations === 'both' || v3Resp.operations === 'venue' ? tr('Les opérations : billets, tables VIP, porte', 'Operations: tickets, VIP tables, door', 'Las operaciones: entradas, mesas VIP, puerta') : null,
    v3Resp.design === 'both' || v3Resp.design === 'venue' ? tr('La promotion : page, affiche, line-up, promoteurs', 'Promotion: page, poster, line-up, promoters', 'La promoción: página, cartel, line-up, promotores') : null,
  ].filter(Boolean) as string[] : [];
  const createStep = { icon: UserPlus, text: tr('Créez le compte de votre club (2 minutes, gratuit).', 'Create your club account (2 minutes, free).', 'Cread la cuenta de vuestro club (2 minutos, gratis).') };
  const steps = v3Resp
    ? [
      createStep,
      clubGets
        ? { icon: CreditCard, text: tr('Reliez votre compte bancaire (Stripe) : la vente en ligne ouvre dès que c’est fait.', 'Connect your bank account (Stripe): online sales open as soon as it’s done.', 'Conectad vuestra cuenta bancaria (Stripe): la venta online se abre en cuanto esté hecho.') }
        : { icon: PenLine, text: tr('Rien à signer, rien à relier : vous arrivez directement sur la soirée.', 'Nothing to sign, nothing to connect: you land straight on the night.', 'Nada que firmar ni conectar: llegáis directamente a la noche.') },
    ]
    : ext
    ? [
      createStep,
      { icon: PenLine, text: tr('Rien à signer : la vente est déjà ouverte. Vérifiez la soirée.', 'Nothing to sign: sales are already open. Check the night.', 'Nada que firmar: la venta ya está abierta. Revisad la noche.') },
      clubWhat
        ? { icon: CreditCard, text: tr(`Vous encaissez ${clubWhat}. Stripe ne sert que pour encaisser des acomptes en ligne, pas pour des formules réglées sur place.`, `You collect ${clubWhat}. Stripe is only needed to collect deposits online, not for tables paid on site.`, `Cobráis ${clubWhat}. Stripe solo hace falta para cobrar anticipos online, no para mesas pagadas en el local.`) }
        : { icon: CreditCard, text: tr("L'organisateur encaisse les ventes : vous n'avez pas besoin de Stripe.", 'The organizer collects the sales: you do not need Stripe.', 'El organizador cobra las ventas: no necesitáis Stripe.') },
    ]
    : [
      createStep,
      { icon: PenLine, text: tr('Lisez et signez le contrat de la soirée : répartition, remboursements, tout est écrit.', 'Read and sign the night\'s contract: split, refunds, everything in writing.', 'Leed y firmad el contrato de la noche: reparto, reembolsos, todo por escrito.') },
      { icon: CreditCard, text: tr('Connectez Stripe pour recevoir votre part directement sur votre compte.', 'Connect Stripe to receive your share straight to your account.', 'Conectad Stripe para recibir vuestra parte directamente en vuestra cuenta.') },
    ];

  const rules = normalizeSplitRules(invitation.default_split_rules);
  const rem = readRemuneration(invitation.default_split_rules);
  const external = isExternalAgreement(invitation.default_split_rules);
  const meta = [
    event ? format(new Date(event.start_at), 'EEE d MMM · HH:mm', { locale: dateLocale }) : null,
    [invitation.club_name, invitation.club_city].filter(Boolean).join(', '),
  ].filter(Boolean).join(' · ');
  const rows: InvitationRow[] = v3Resp
    ? [
      { label: tr('Vous gérez', 'You handle', 'Gestionáis'), value: clubHandles.length ? clubHandles.join(' · ') : tr(`Vous suivez la soirée avec ${organizerLabel}`, `You follow the night with ${organizerLabel}`, `Seguís la noche con ${organizerLabel}`) },
      { label: tr('L’argent', 'Money', 'El dinero'), value: clubGets
        ? tr(`Vous le recevez. ${organizerLabel} voit toutes les ventes et les revenus.`, `You receive it. ${organizerLabel} sees every sale and all revenue.`, `Lo recibís vosotros. ${organizerLabel} ve todas las ventas e ingresos.`)
        : tr(`${organizerLabel} le reçoit. Vous voyez toutes les ventes et les revenus.`, `${organizerLabel} receives it. You see every sale and all revenue.`, `${organizerLabel} lo recibe. Veis todas las ventas e ingresos.`) },
    ]
    : rules ? [{
      label: tr('Conditions', 'Terms', 'Condiciones'),
      value: (
        <div className="space-y-2">
          {external ? null : rem ? <TiersRecap rem={rem} /> : (
            <ul className="space-y-1" style={{ fontSize: 14 }}>
              <li>{tr('Billets', 'Tickets', 'Entradas')} · {tr('club', 'club', 'club')} {rules.tickets.venue_pct} % · {tr('organisateur', 'organizer', 'organizador')} {rules.tickets.organizer_pct} %</li>
              <li>{tr('Tables VIP', 'VIP tables', 'Mesas VIP')} · {tr('club', 'club', 'club')} {rules.tables.venue_pct} % · {tr('organisateur', 'organizer', 'organizador')} {rules.tables.organizer_pct} %</li>
            </ul>
          )}
          <SettlementRecap rules={rules} />
          <p style={{ fontSize: 13, color: '#9A9A9A' }}>
            {external
              ? tr('Rien à signer : la vente est déjà ouverte. Chacun encaisse ce qu\'il vend.', 'Nothing to sign: sales are already open. Each party collects what it sells.', 'Nada que firmar: la venta ya está abierta. Cada uno cobra lo que vende.')
              : tr('Rien ne se vend avant votre signature. Vous pourrez proposer une modification avant de signer.', 'Nothing sells before you sign. You can propose changes before signing.', 'Nada se vende antes de vuestra firma. Podéis proponer cambios antes de firmar.')}
          </p>
        </div>
      ),
    }] : [];
  if (invitation.invitation_message) rows.push({ label: tr('Son mot', 'Their note', 'Su mensaje'), value: <span className="italic">« {invitation.invitation_message} »</span> });

  if (expired || alreadyHandled) {
    return (
      <InvitationLayout
        lang={language}
        badge={tr('Invitation', 'Invitation', 'Invitación')}
        kicker={expired ? t('clubInv.expired') : tr('Déjà traitée', 'Already handled', 'Ya gestionada')}
        title={event?.title ?? invitation.club_name}
        meta={meta}
        posterUrl={event?.poster_url}
        rows={[{ label: tr('Statut', 'Status', 'Estado'), value: t('clubInv.noLongerValid') }]}
        primary={{ label: t('clubInv.backHome'), onClick: () => navigate('/') }}
      />
    );
  }

  return (
    <InvitationLayout
      lang={language}
      badge={tr('Invitation privée', 'Private invitation', 'Invitación privada')}
      kicker={tr(`${organizerLabel} vous invite`, `${organizerLabel} invites you`, `${organizerLabel} os invita`)}
      title={event?.title ?? invitation.club_name}
      meta={meta}
      posterUrl={event?.poster_url}
      rows={rows}
      stepsLabel={tr('La suite', 'What’s next', 'Lo que sigue')}
      steps={steps.map((st) => st.text)}
      primary={{
        label: user ? t('clubInv.acceptCreate') : tr('Créer mon compte et accepter', 'Create my account and accept', 'Crear mi cuenta y aceptar'),
        onClick: handleAccept, loading: submitting,
      }}
      secondary={{ label: t('clubInv.decline'), onClick: handleDecline, disabled: submitting }}
      note={!user ? (
        <>
          {tr('Le compte se crée avec l\'adresse qui a reçu cette invitation :', 'The account is created with the address that received this invitation:', 'La cuenta se crea con la dirección que recibió esta invitación:')}{' '}
          <span style={{ color: '#E5E5E5' }}>{invitation.club_email}</span>.{' '}
          {tr('Déjà un compte Yuno ? Connectez-vous avec la même adresse.', 'Already on Yuno? Sign in with the same address.', '¿Ya tenéis cuenta en Yuno? Iniciad sesión con la misma dirección.')}
        </>
      ) : null}
      footnote={`${t('clubInv.expiresOn')} ${format(new Date(invitation.expires_at), 'd MMM yyyy', { locale: dateLocale })}`}
    />
  );
}
