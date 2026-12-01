import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { InvitationLayout, type InvitationRow } from '@/components/invitation/InvitationLayout';
import { translate } from '@/i18n/orgTranslate';
import { invalidateOrgMemberships, rememberActingOrganizer } from '@/hooks/useActingOrganizer';
import {
  getCohostEmailInvite, acceptCohostEmailInvite, declineCohostEmailInvite, coorgErrorCode,
  type CohostEmailInviteView,
} from '@/lib/coorg';
import { useCoorgErrorText } from '@/components/coorg/coorgUi';
import { capturePosthog } from '@/lib/posthog';

/**
 * Invitation à CO-ORGANISER une soirée, reçue par email par une structure qui
 * n'avait pas (forcément) de compte Yuno. DA publique : la personne sort de sa
 * boîte mail, elle n'est pas encore dans un dashboard.
 *
 * Trois cas : pas connecté (créer un compte avec CETTE adresse, ou se
 * connecter), connecté avec une autre adresse (changer de compte), connecté
 * avec la bonne (choisir au titre de quelle structure, puis rejoindre).
 * Toute règle vit dans `accept_cohost_email_invite` ; cette page ne décide rien.
 */

const BLACK = '#0A0A0A';
const CARD = '#141414';
const RED = '#E8192C';
const WHITE = '#FFFFFF';
const GRAY_1 = '#E5E5E5';
const GRAY_2 = '#9A9A9A';
const BORDER = 'rgba(255,255,255,0.08)';

const PAGE = 'min-h-[100dvh] flex items-center justify-center px-5';
const PAGE_SAFE = {
  background: BLACK,
  paddingTop: 'calc(env(safe-area-inset-top, 0px) + 24px)',
  paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)',
};

function Panel({ children }: { children: React.ReactNode }) {
  return <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '22px 20px' }}>{children}</div>;
}

export default function AcceptCohostInvitation() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { language } = useLanguage();
  const t = (fr: string, en: string, es: string) => translate(language, fr, en, es);
  const errText = useCoorgErrorText();
  const [inv, setInv] = useState<CohostEmailInviteView | null>(null);
  const [loading, setLoading] = useState(true);
  const [party, setParty] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);

  const load = useCallback(async () => {
    if (!token) { setLoading(false); return; }
    try {
      const v = await getCohostEmailInvite(token);
      setInv(v);
      const first = v.options?.[0]?.party;
      setParty((p) => p || first || '');
    } catch {
      setInv(null);
    } finally {
      setLoading(false);
    }
  }, [token]);
  // Relire quand la session change (connexion depuis cette page).
  useEffect(() => { if (!authLoading) void load(); }, [load, authLoading, user?.id]);

  const here = `/accept-cohost?token=${encodeURIComponent(token)}`;
  const authUrl = (signup: boolean) =>
    `/auth?${signup ? 'signup=true&' : ''}email=${encodeURIComponent(inv?.email ?? '')}&redirect=${encodeURIComponent(here)}`;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await acceptCohostEmailInvite(token, party || null);
      if (!r?.ok) throw new Error(r?.reason ?? 'error');
      capturePosthog('coorg_cohost_responded', { event_id: r.event_id, accepted: true, via: 'email' });
      const key = r.party ?? party;
      invalidateOrgMemberships();
      if (key.startsWith('org:')) rememberActingOrganizer(key.slice(4));
      // Rechargement complet : la session en mémoire n'a pas encore le rôle
      // organisateur ni l'appartenance, une garde renverrait sur l'accueil.
      window.location.assign(key.startsWith('venue:') ? `/owner/coorg/${r.event_id}` : `/organizer-app/coorg/${r.event_id}`);
    } catch (err) {
      setError(errText(coorgErrorCode(err)));
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    try {
      await declineCohostEmailInvite(token);
      setDeclined(true);
    } catch (err) {
      setError(errText(coorgErrorCode(err)));
    } finally {
      setBusy(false);
    }
  };

  const signOutAndStay = async () => {
    setBusy(true);
    // Local seulement : jamais couper les autres sessions du compte.
    try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* session déjà morte */ }
    window.location.reload();
  };

  const fmtDate = (iso: string) => new Date(iso).toLocaleString(language === 'en' ? 'en-GB' : language === 'es' ? 'es-ES' : 'fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris',
  });

  if (loading || authLoading) {
    return <div className={PAGE} style={PAGE_SAFE}><Loader2 className="h-6 w-6 animate-spin" style={{ color: GRAY_2 }} /></div>;
  }

  const outcome = (ok: boolean, body: string) => (
    <div className={PAGE} style={PAGE_SAFE}>
      <div className="w-full" style={{ maxWidth: 440 }}>
        <Panel>
          {ok
            ? <CheckCircle2 className="h-11 w-11 mb-5" style={{ color: '#22C55E' }} aria-hidden="true" />
            : <XCircle className="h-11 w-11 mb-5" style={{ color: RED }} aria-hidden="true" />}
          <p style={{ color: GRAY_1, fontSize: 15, lineHeight: 1.6 }}>{body}</p>
          <button className="btn btn--ghost w-full mt-6" onClick={() => navigate('/')}>{t('Retour à l’accueil', 'Back to home', 'Volver al inicio')}</button>
        </Panel>
      </div>
    </div>
  );

  if (!inv?.ok || !inv.event) return outcome(false, t('Ce lien d’invitation n’existe pas ou plus.', 'This invitation link does not exist anymore.', 'Este enlace de invitación ya no existe.'));
  if (declined || inv.status === 'declined') return outcome(true, t('Invitation déclinée. L’organisateur en est informé.', 'Invitation declined. The organizer has been told.', 'Invitación rechazada. El organizador ha sido avisado.'));
  if (inv.status === 'accepted') return outcome(true, t('Cette invitation est déjà acceptée : la soirée t’attend dans ta Console.', 'This invitation was already accepted: the event is waiting in your Console.', 'Esta invitación ya fue aceptada: el evento te espera en tu Consola.'));
  if (inv.status === 'cancelled') return outcome(false, t('Cette invitation a été annulée par la personne qui l’a envoyée.', 'This invitation was cancelled by its sender.', 'Esta invitación fue cancelada por quien la envió.'));
  if (inv.status === 'expired') return outcome(false, t('Cette invitation est expirée. Demande un nouveau lien à l’organisateur.', 'This invitation has expired. Ask the organizer for a new link.', 'Esta invitación ha caducado. Pide un nuevo enlace al organizador.'));
  if (inv.event.closed) return outcome(false, t('La soirée est terminée ou annulée.', 'The event is over or cancelled.', 'El evento terminó o fue cancelado.'));

  const options = inv.options ?? [];
  const inviter = inv.inviter_name ?? t('Un club', 'A club', 'Un club');
  const terms = inv.role === 'principal' ? inv.principal_terms ?? null : null;
  const resp = terms?.responsibilities ?? null;
  const orgHas = (h?: string) => h === 'organizer' || h === 'both';
  const orgGets = terms?.tickets === 'organizer' && terms?.tables === 'organizer';
  const rows: InvitationRow[] = resp
    ? [
      { label: t('Vous gérez', 'You handle', 'Gestionáis'), value: [
        orgHas(resp.design) ? t('La promotion : page, affiche, line-up, promoteurs', 'Promotion: page, poster, line-up, promoters', 'La promoción: página, cartel, line-up, promotores') : null,
        orgHas(resp.operations) ? t('Les opérations : billets, tables VIP, porte', 'Operations: tickets, VIP tables, door', 'Las operaciones: entradas, mesas VIP, puerta') : null,
      ].filter(Boolean).join(' · ') || t(`Vous suivez la soirée avec ${inviter}`, `You follow the night with ${inviter}`, `Seguís la noche con ${inviter}`) },
      { label: t('L’argent', 'Money', 'El dinero'), value: orgGets
        ? t(`Vous le recevez. ${inviter} voit toutes les ventes et les revenus.`, `You receive it. ${inviter} sees every sale and all revenue.`, `Lo recibís vosotros. ${inviter} ve todas las ventas e ingresos.`)
        : t(`${inviter} le reçoit. Vous voyez toutes les ventes et les revenus.`, `${inviter} receives it. You see every sale and all revenue.`, `${inviter} lo recibe. Veis todas las ventas e ingresos.`) },
    ]
    : [{
      label: inv.access === 'editor' ? t('Co-gestion', 'Co-manager', 'Cogestión') : t('Partenaire', 'Partner', 'Socio'),
      value: t(
        'La soirée apparaîtra dans ta Console, avec tes propres liens, tes ventes et tes emails à ta base.',
        'The event will appear in your Console, with your own links, your sales and your emails to your list.',
        'El evento aparecerá en tu Consola, con tus propios enlaces, tus ventas y tus emails a tu base.',
      ),
    }];
  if (inv.message) rows.push({ label: t('Son mot', 'Their note', 'Su mensaje'), value: <span className="italic">« {inv.message} »</span> });
  const meta = [fmtDate(inv.event.start_at), inv.event.venue_name, inv.event.city].filter(Boolean).join(' · ');
  const common = {
    lang: language,
    badge: t('Invitation privée', 'Private invitation', 'Invitación privada'),
    kicker: t(`${inviter} vous invite`, `${inviter} invites you`, `${inviter} os invita`),
    title: inv.event.title,
    meta,
    posterUrl: inv.event.cover,
    rows,
  };
  const errorLine = error ? <p style={{ color: RED, fontSize: 13.5 }}>{error}</p> : null;

  if (!user) {
    return (
      <InvitationLayout {...common}
        stepsLabel={t('La suite', 'What’s next', 'Lo que sigue')}
        steps={[
          t('Créez votre compte gratuit avec cette adresse (2 minutes).', 'Create your free account with this address (2 minutes).', 'Cread vuestra cuenta gratuita con esta dirección (2 minutos).'),
          resp && orgGets
            ? t('Reliez votre compte bancaire (Stripe) : la vente en ligne ouvre dès que c’est fait.', 'Connect your bank account (Stripe): online sales open as soon as it’s done.', 'Conectad vuestra cuenta bancaria (Stripe): la venta online se abre en cuanto esté hecho.')
            : t('Rien à signer, rien à relier : vous arrivez directement sur la soirée.', 'Nothing to sign, nothing to connect: you land straight on the night.', 'Nada que firmar ni conectar: llegáis directamente a la noche.'),
        ]}
        extra={errorLine}
        primary={{ label: t('Créer mon compte', 'Create my account', 'Crear mi cuenta'), onClick: () => navigate(authUrl(true)) }}
        secondary={{ label: t('J’ai déjà un compte', 'I already have an account', 'Ya tengo una cuenta'), onClick: () => navigate(authUrl(false)) }}
        note={<>{t('L’invitation est réservée à', 'The invitation is reserved for', 'La invitación está reservada a')} <span style={{ color: GRAY_1 }}>{inv.email}</span>.</>}
      />
    );
  }
  if (!inv.email_matches) {
    return (
      <InvitationLayout {...common}
        extra={<>
          <p style={{ color: GRAY_1, fontSize: 14, lineHeight: 1.55 }}>
            {t(
              `Tu es connecté avec ${user.email}. Cette invitation est réservée à ${inv.email} : change de compte pour l’accepter.`,
              `You are signed in as ${user.email}. This invitation is for ${inv.email}: switch account to accept it.`,
              `Has iniciado sesión como ${user.email}. Esta invitación es para ${inv.email}: cambia de cuenta para aceptarla.`,
            )}
          </p>
          {errorLine}
        </>}
        primary={{ label: t('Changer de compte', 'Switch account', 'Cambiar de cuenta'), onClick: signOutAndStay, disabled: busy }}
      />
    );
  }
  return (
    <InvitationLayout {...common}
      extra={<>
        {options.length > 1 && (
          <fieldset className="space-y-2">
            <legend className="font-mono uppercase mb-2" style={{ fontSize: 9.5, color: GRAY_2, letterSpacing: '0.12em' }}>
              {t('Rejoindre au nom de', 'Join as', 'Unirse como')}
            </legend>
            {options.map((o) => (
              <label key={o.party} className="flex cursor-pointer items-center gap-3" style={{ border: `1px solid ${party === o.party ? RED : BORDER}`, borderRadius: 4, padding: '10px 12px' }}>
                <input type="radio" name="party" checked={party === o.party} onChange={() => setParty(o.party)} />
                <span style={{ color: WHITE, fontSize: 14 }}>{o.name}</span>
                <span className="ml-auto font-mono uppercase" style={{ color: GRAY_2, fontSize: 9.5, letterSpacing: '0.1em' }}>
                  {o.kind === 'venue' ? t('Club', 'Club', 'Club') : o.exists ? t('Organisateur', 'Organizer', 'Organizador') : t('Espace à créer', 'New space', 'Espacio nuevo')}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {options.length === 1 && !options[0].exists && (
          <p style={{ color: GRAY_2, fontSize: 13.5, lineHeight: 1.55 }}>
            {t(
              `Ton espace organisateur « ${options[0].name} » sera créé en rejoignant la soirée.`,
              `Your organizer space "${options[0].name}" will be created when you join the event.`,
              `Tu espacio de organizador «${options[0].name}» se creará al unirte al evento.`,
            )}
          </p>
        )}
        {errorLine}
      </>}
      primary={{ label: t('Rejoindre la soirée', 'Join the event', 'Unirme al evento'), onClick: accept, loading: busy }}
      secondary={{ label: t('Décliner', 'Decline', 'Rechazar'), onClick: decline, disabled: busy }}
    />
  );
}
