import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { publicUrl } from '@/lib/native';
import { inviteCohostByEmail, inviteEventCohost, coorgErrorCode, type PrincipalTerms } from '@/lib/coorg';
import { clubEmailInviteRules, type PartnerDraft } from '@/lib/collabInvite';
import { capturePosthog } from '@/lib/posthog';
import { createGuestPass, guestErrorCode, proposeGuestContract, reuseGuestPassPhoto, sendGuestPassEmail, setGuestPassDoor, setGuestPassPhoto, uploadGuestPhoto } from '@/lib/guestSpace';

/**
 * Envoie les invitations choisies dans « Avec qui ? », une fois la soirée
 * enregistrée. Une à une (la base vérifie doublons, plafond et place du
 * principal). Rend les échecs, ne lève jamais : la soirée existe déjà.
 *
 *  • Sur Yuno → `invite_event_cohost` (rôle + termes du principal).
 *  • Organisation par email → `create_cohost_email_invite` via l'edge.
 *  • Club par email comme LIEU → `invite-club-collab`, qui crée son club à
 *    l'acceptation et applique le même accord.
 *  • Club ou organisation par email en ESPACE INVITÉ → `create_event_guest_pass`
 *    (son espace de la soirée, sur un compte Yuno simple) puis l'email (`invite-organizer-collab`, `guest_pass`).
 */
export async function sendPartnerInvites(p: {
  eventId: string;
  drafts: PartnerDraft[];
  terms: PrincipalTerms;
  lang: 'fr' | 'en' | 'es';
  /** Organisation qui mène (invitation d'un club par email). */
  organizerUserId?: string | null;
  /** Ville de la soirée, reprise dans la fiche du club invité par email. */
  city?: string | null;
}): Promise<{ sent: number; errors: { name: string; code: string }[] }> {
  const errors: { name: string; code: string }[] = [];
  let sent = 0;
  // Le principal d'abord : s'il échoue (place prise), les autres partent quand même.
  const ordered = [...p.drafts].sort((a, b) => Number(b.role === 'principal') - Number(a.role === 'principal'));
  for (const d of ordered) {
    const principal = d.role === 'principal';
    const access = d.role === 'editor' ? 'editor' : 'viewer';
    if (d.role === 'guest' && d.source === 'email') {
      try {
        const pass = await createGuestPass({
          eventId: p.eventId, kind: d.kind, name: d.name || d.email, email: d.email,
          language: d.guestLang ?? p.lang, showRevenue: d.guestRevenue !== false, places: d.guestPlaces || null,
        });
        sent += 1;
        if (d.kind === 'venue' && d.guestDoor && d.guestDoor !== 'both') {
          try { await setGuestPassDoor(pass.id, d.guestDoor); } catch (err) { errors.push({ name: d.name || d.email, code: guestErrorCode(err) }); }
        }
        if (d.guestPhoto instanceof File) {
          try { await setGuestPassPhoto(pass.id, await uploadGuestPhoto(pass.id, d.guestPhoto)); } catch (err) { errors.push({ name: d.name || d.email, code: guestErrorCode(err) }); }
        } else if (d.guestPhotoFrom) {
          // Partenaire déjà invité : sa photo d'avant, reprise sans rien renvoyer. Une photo manquée ne fait pas échouer l'invitation.
          try { await reuseGuestPassPhoto(pass.id, d.guestPhotoFrom.passId); } catch { /* il garde ses initiales */ }
        }
        // Le contrat avant l'email : l'email dit alors qu'un contrat attend sa signature.
        if (d.guestContract) {
          try {
            await proposeGuestContract(pass.id, { ...d.guestContract, bar_to_guest: d.kind === 'venue', note: null });
          } catch (err) { errors.push({ name: d.name || d.email, code: guestErrorCode(err) }); }
        }
        capturePosthog('guest_space_created', { event_id: p.eventId, guest_kind: d.kind, source: 'event_form', show_revenue: pass.show_revenue, channel: 'email', contract: !!d.guestContract, from_book: !!d.fromBook });
        try { await sendGuestPassEmail(pass.id); } catch (err) { errors.push({ name: d.name || d.email, code: guestErrorCode(err) }); }
      } catch (err) {
        errors.push({ name: d.name || d.email, code: guestErrorCode(err) });
      }
      continue;
    }
    try {
      if (d.source === 'yuno') {
        await inviteEventCohost({
          eventId: p.eventId,
          organizerUserId: d.kind === 'org' ? d.id : null,
          venueId: d.kind === 'venue' ? d.id : null,
          access, shareCrm: true, principal, terms: principal ? p.terms : null,
        });
      } else if (d.kind === 'org') {
        await inviteCohostByEmail({
          eventId: p.eventId, email: d.email, name: d.name || null, access, shareCrm: true,
          message: null, lang: p.lang, principal, terms: principal ? p.terms : null,
        });
      } else {
        const { data, error } = await supabase.functions.invoke('invite-club-collab', {
          body: {
            club_name: d.name, club_email: d.email, club_city: p.city ?? null,
            event_id: p.eventId, organizer_user_id: p.organizerUserId ?? null,
            default_split_rules: clubEmailInviteRules(p.terms), lang: p.lang, origin: window.location.origin,
          },
        });
        if (error) {
          let msg = error.message;
          try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* corps illisible */ }
          throw new Error(msg);
        }
        if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
        // L'invitation existe mais Resend n'a pas répondu OK : le pro envoie le lien lui-même.
        // `undefined` (ancien serveur, adresse de démo) = comportement d'avant.
        const res = data as { email_sent?: boolean; token?: string } | null;
        if (res?.email_sent === false) {
          const link = res.token ? publicUrl(`/club-invitation?token=${res.token}`) : null;
          const l = p.lang;
          toast.warning(
            l === 'en' ? 'The invitation is created but the email was not sent. Send the link yourself.'
              : l === 'es' ? 'La invitación está creada pero el e-mail no salió. Enviad el enlace vosotros.'
                : "L'invitation est créée mais l'e-mail n'est pas parti. Envoyez le lien vous-même.",
            link ? {
              duration: 15000,
              action: {
                label: l === 'en' ? 'Copy link' : l === 'es' ? 'Copiar enlace' : 'Copier le lien',
                onClick: () => { void navigator.clipboard?.writeText(link); },
              },
            } : { duration: 15000 },
          );
        }
      }
      sent += 1;
      capturePosthog('coorg_cohost_invited', {
        event_id: p.eventId, cohost_kind: d.kind, access, source: 'event_form',
        principal, via: d.source, agreement: principal ? p.terms.agreement : undefined,
      });
    } catch (err) {
      errors.push({ name: d.source === 'email' ? (d.name || d.email) : d.name, code: coorgErrorCode(err) });
    }
  }
  return { sent, errors };
}
