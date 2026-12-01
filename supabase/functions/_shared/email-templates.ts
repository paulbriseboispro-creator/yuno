// ─────────────────────────────────────────────────────────────────────────────
// Yuno Email Templates — builders éditoriaux trilingues (EN / FR / ES).
//
// Chaque builder renvoie { subject, preheader, html }. Principes d'écriture :
//   • Objet : court (<45 car.), concret, nom event/club dedans, tutoiement (FR/ES).
//   • Preheader : COMPLÈTE l'objet (date/lieu/CTA), ne le répète pas.
//   • Corps : une idée par bloc, UN seul CTA, le factuel en mono.
//   • Voix Yuno : directe, nuit, jamais corporate.
//
// DATA = langue-indépendant (titre event, prix…). Seul le CHROME est traduit.
// ─────────────────────────────────────────────────────────────────────────────

import {
  shell, brandBar, poster, ruleLabel, title, mono, body, section,
  ctaPill, ctaSharp, walletPill, bigDate, calloutPrice, codeBlock, infoRows, eventMiniCard,
  qrCard, divider, spacer, footer, esc, C, F,
} from './email-kit.ts';

/** Libellé du bouton Apple Wallet (3 langues). */
const WALLET_LABEL = { en: 'Add to Apple Wallet', fr: 'Ajouter à Apple Wallet', es: 'Añadir a Apple Wallet' };

export type Lang = 'en' | 'fr' | 'es';
export interface BuiltEmail { subject: string; preheader: string; html: string; }

const APP = 'https://yunoapp.eu';
function L(lang: Lang): Lang { return (['en', 'fr', 'es'] as Lang[]).includes(lang) ? lang : 'en'; }
function p(lang: Lang, m: { en: string; fr: string; es: string }): string { return m[L(lang)]; }

// Labels factuels partagés (infoRows / bigDate)
const LBL = {
  event: { en: 'Event', fr: 'Événement', es: 'Evento' },
  party: { en: 'Night', fr: 'Soirée', es: 'Noche' },
  venue: { en: 'Venue', fr: 'Lieu', es: 'Lugar' },
  club: { en: 'Club', fr: 'Club', es: 'Club' },
  ticket: { en: 'Ticket', fr: 'Billet', es: 'Entrada' },
  price: { en: 'Price', fr: 'Prix', es: 'Precio' },
  total: { en: 'Total', fr: 'Total', es: 'Total' },
  reference: { en: 'Reference', fr: 'Référence', es: 'Referencia' },
  date: { en: 'Date', fr: 'Date', es: 'Fecha' },
  doors: { en: 'Doors', fr: 'Ouverture', es: 'Apertura' },
  arrival: { en: 'Arrival', fr: 'Arrivée', es: 'Llegada' },
  table: { en: 'Table', fr: 'Table', es: 'Mesa' },
  guests: { en: 'Guests', fr: 'Convives', es: 'Invitados' },
  bottles: { en: 'Bottles', fr: 'Bouteilles', es: 'Botellas' },
  role: { en: 'Role', fr: 'Rôle', es: 'Rol' },
  org: { en: 'Organization', fr: 'Organisation', es: 'Organización' },
  validUntil: { en: 'Valid until', fr: 'Valide jusqu\'au', es: 'Válido hasta' },
  amount: { en: 'Amount', fr: 'Montant', es: 'Importe' },
  entryType: { en: 'Entry', fr: "Type d'entrée", es: 'Entrada' },
  invitedBy: { en: 'Invited by', fr: 'Invité par', es: 'Invitado por' },
  name: { en: 'Name', fr: 'Nom', es: 'Nombre' },
};
const lbl = (lang: Lang, k: keyof typeof LBL) => p(lang, LBL[k]);
const reasonTicket = (lang: Lang) => p(lang, { en: 'you bought a ticket', fr: 'tu as acheté un billet', es: 'compraste una entrada' });

// Formatte une date ISO en {day:'22', month:'Juin 2026', time:'18:00'} selon la langue.
// tz par défaut Europe/Paris (marché FR/ES de Yuno, parité avec l'ancien rendu).
export function fmtDateParts(iso: string | Date, lang: Lang, tz = 'Europe/Paris'): { day: string; month: string; time: string } {
  const dt = iso instanceof Date ? iso : new Date(iso);
  if (isNaN(dt.getTime())) return { day: '—', month: '', time: '' };
  const loc = ({ en: 'en-GB', fr: 'fr-FR', es: 'es-ES' } as const)[L(lang)];
  const day = new Intl.DateTimeFormat(loc, { day: 'numeric', timeZone: tz }).format(dt);
  const m = new Intl.DateTimeFormat(loc, { month: 'long', timeZone: tz }).format(dt);
  const yr = new Intl.DateTimeFormat(loc, { year: 'numeric', timeZone: tz }).format(dt);
  const month = `${m.charAt(0).toUpperCase()}${m.slice(1)} ${yr}`;
  const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(dt);
  return { day, month, time };
}

// ── 1. Confirmation de billet ────────────────────────────────────────────────
export function buildTicketConfirmation(d: {
  lang?: Lang; firstName?: string; eventTitle: string; venueName: string; posterUrl?: string;
  day: string; month: string; openTime?: string; city?: string;
  ticketType: string; price: string; reference: string; ticketUrl: string; recipientEmail?: string;
  /** Description du tarif (ticket_rounds.description), écrite par le pro : jamais traduite. */
  ticketDescription?: string | null;
  qrDataUrl?: string; address?: string; attached?: boolean; walletUrl?: string;
  /** Billet de N personnes : un QR par place (nom + image cid), l'acheteur envoie le sien à chaque ami. */
  places?: Array<{ name: string; qrDataUrl: string; walletUrl?: string; emailed?: boolean }>;
  /**
   * Billet individuel d'une personne invitée par l'acheteur : son QR seul (jamais le prix ni la
   * référence de la commande, qui ouvrirait la commande de l'acheteur), un lien vers la soirée.
   */
  friend?: { holderName: string; buyerName?: string };
  /** Billet de N personnes : lien « ajouter les N passes d'un coup » (lot .pkpasses). */
  walletAllUrl?: string;
  /** Éducation boissons (upsell post-achat) : lien /order/upsell + presale actif ? */
  drinksUpsell?: { url: string; presale: boolean };
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const friend = d.friend;
  const subject = friend
    ? `${p(lang, { en: 'Your ticket', fr: 'Ton billet', es: 'Tu entrada' })} — ${d.eventTitle}`
    : `${p(lang, { en: 'Ticket confirmed', fr: 'Billet confirmé', es: 'Entrada confirmada' })} — ${d.eventTitle}`;
  const multi = !friend && !!d.places && d.places.length > 1;
  const html = shell({
    title: subject,
    preheader: `${d.day} ${d.month}${d.openTime ? ` · ${d.openTime}` : ''} · ${d.venueName}${friend ? '' : ` · ${lbl(lang, 'reference')} ${d.reference}`}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'Ticket confirmed', fr: 'Billet confirmé', es: 'Entrada confirmada' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: "you're in", fr: "c'est confirmé", es: 'estás dentro' })}`, 32) + `<div style="height:14px"></div>` +
        body(friend
          ? (friend.buyerName
            ? p(lang, {
              en: `${esc(friend.buyerName)} got you a ticket for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Show this QR at the door, that's it.`,
              fr: `${esc(friend.buyerName)} t'a pris une place pour <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Montre ce QR à l'entrée, c'est tout.`,
              es: `${esc(friend.buyerName)} te ha cogido una entrada para <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Muestra este QR en la entrada, eso es todo.`,
            })
            : p(lang, {
              en: `Your ticket for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> is valid. Show this QR at the door, that's it.`,
              fr: `Ton billet pour <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> est validé. Montre ce QR à l'entrée, c'est tout.`,
              es: `Tu entrada para <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> está validada. Muestra este QR en la entrada, eso es todo.`,
            }))
          : multi
          ? p(lang, {
            en: `Your tickets for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> are valid. There is one QR per person: each one shows theirs at the door.`,
            fr: `Tes billets pour <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> sont validés. Il y a un QR par personne : chacun montre le sien à l'entrée.`,
            es: `Tus entradas para <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> están validadas. Hay un QR por persona: cada uno enseña el suyo en la entrada.`,
          })
          : p(lang, {
          en: `Your ticket for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> is valid. Show the QR at the door, that's it.`,
          fr: `Ton billet pour <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> est validé. Montre le QR à l'entrée, c'est tout.`,
          es: `Tu entrada para <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> está validada. Muestra el QR en la entrada, eso es todo.`,
        }))),
      section(bigDate({ day: d.day, month: `${d.month}${d.city ? ' · ' + d.city : ''}`, dateLabel: lbl(lang, 'date'), timeLabel: lbl(lang, 'doors'), timeValue: d.openTime || '—' })),
      section(infoRows([
        { k: lbl(lang, 'event'), v: d.eventTitle },
        { k: lbl(lang, 'venue'), v: d.venueName },
        ...(d.address ? [{ k: p(lang, { en: 'Address', fr: 'Adresse', es: 'Dirección' }), v: d.address }] : []),
        { k: lbl(lang, 'ticket'), v: d.ticketType, note: d.ticketDescription },
        ...(multi ? [{ k: p(lang, { en: 'People', fr: 'Personnes', es: 'Personas' }), v: String(d.places!.length) }] : []),
        ...(friend ? [] : [{ k: lbl(lang, 'price'), v: d.price }, { k: lbl(lang, 'reference'), v: d.reference }]),
      ])),
      section(`${multi
        ? d.places!.map((pl, i) => qrCard(
          pl.qrDataUrl,
          p(lang, {
            en: `Ticket ${i + 1}/${d.places!.length} · scan at the door`,
            fr: `Billet ${i + 1}/${d.places!.length} · à scanner à l'entrée`,
            es: `Entrada ${i + 1}/${d.places!.length} · escanear en la entrada`,
          }),
          pl.name,
        ) + (pl.walletUrl ? `<div style="height:12px"></div>${walletPill(p(lang, WALLET_LABEL), pl.walletUrl)}` : ''))
          .join('<div style="height:22px"></div>') + `<div style="height:14px"></div>${mono(p(lang, {
          en: d.places!.some((pl) => pl.emailed)
            ? 'Each guest has also received their own ticket by email. Everyone gets in with theirs, even if they arrive after you.'
            : 'Forward each friend their own QR: everyone gets in with theirs, even if they arrive after you.',
          fr: d.places!.some((pl) => pl.emailed)
            ? 'Chaque invité a aussi reçu son billet par e-mail. Chacun entre avec le sien, même s\'il arrive après toi.'
            : 'Envoie à chaque ami son QR : chacun entre avec le sien, même s\'il arrive après toi.',
          es: d.places!.some((pl) => pl.emailed)
            ? 'Cada invitado también ha recibido su entrada por correo. Cada uno entra con la suya, aunque llegue después de ti.'
            : 'Envía a cada amigo su QR: cada uno entra con el suyo, aunque llegue después de ti.',
        }), C.gray3, 11)}`
        : d.qrDataUrl
        ? qrCard(d.qrDataUrl, p(lang, { en: 'Scan at the door', fr: "À scanner à l'entrée", es: 'Escanear en la entrada' }), friend ? friend.holderName : d.reference)
        : calloutPrice(p(lang, { en: 'Show at the door', fr: "À présenter à l'entrée", es: 'Mostrar en la entrada' }), d.reference)
        }${d.attached ? `<div style="height:14px"></div>${mono(p(lang, {
          en: 'Your ticket + receipt are attached as PDF',
          fr: 'Ton billet + ton reçu sont en pièce jointe (PDF)',
          es: 'Tu entrada + tu recibo están adjuntos en PDF',
        }), C.gray3, 11)}` : ''}${multi
          ? (d.walletAllUrl ? `<div style="height:20px"></div>${walletPill(p(lang, {
            en: `Add all ${d.places!.length} tickets to Apple Wallet`,
            fr: `Ajouter les ${d.places!.length} billets à Apple Wallet`,
            es: `Añadir las ${d.places!.length} entradas a Apple Wallet`,
          }), d.walletAllUrl)}` : '')
          : (d.walletUrl ? `<div style="height:20px"></div>${walletPill(p(lang, WALLET_LABEL), d.walletUrl)}` : '')}<div style="height:20px"></div>${ctaPill(friend
          ? p(lang, { en: 'View the event', fr: 'Voir la soirée', es: 'Ver la fiesta' })
          : p(lang, { en: 'View my ticket', fr: 'Voir mon billet', es: 'Ver mi entrada' }), d.ticketUrl)}`, { border: false }),
      // Éducation boissons : le moment de plus forte intention (billet en main).
      ...(d.drinksUpsell ? [section(
        ruleLabel(p(lang, { en: '🍸 Skip the bar queue', fr: '🍸 Zéro file au bar', es: '🍸 Sin cola en la barra' })) +
        `<div style="height:12px"></div>` +
        body(d.drinksUpsell.presale
          ? p(lang, {
              en: 'Order your drinks ahead at the <strong style="color:' + C.white + '">presale price</strong> — show your QR at the bar that night, they\'re ready.',
              fr: 'Commande tes boissons à l\'avance au <strong style="color:' + C.white + '">prix presale</strong> — montre ton QR au bar le soir même, c\'est servi.',
              es: 'Pide tus copas por adelantado a <strong style="color:' + C.white + '">precio preventa</strong>: enseña tu QR en la barra esa noche y listo.',
            })
          : p(lang, {
              en: 'Order your drinks in the app — show your QR at the bar that night, no queue.',
              fr: 'Commande tes boissons dans l\'app — montre ton QR au bar le soir même, sans faire la file.',
              es: 'Pide tus copas en la app: enseña tu QR en la barra esa noche, sin cola.',
            })) +
        `<div style="height:16px"></div>` +
        ctaPill(p(lang, { en: 'Pre-order my drinks', fr: 'Commander mes boissons', es: 'Pedir mis copas' }), d.drinksUpsell.url),
      )] : []),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: `${d.day} ${d.month} · ${d.venueName}`, html };
}

// ── 1 bis. Confirmation guest list ───────────────────────────────────────────
// Même DA que le billet : c'est le même geste — un QR qui ouvre une porte. La
// seule différence tenue par le design, c'est le prix (gratuit) et l'heure
// limite, mise en avant parce que c'est LA condition de la gratuité.
export function buildGuestListConfirmation(d: {
  lang?: Lang; firstName?: string; eventTitle: string; venueName: string; posterUrl?: string;
  day: string; month: string; openTime?: string; city?: string; address?: string;
  entryLabel: string; invitedBy: string; reference: string; guestName?: string;
  /** Heure limite d'entrée gratuite ("01:00") — mise en exergue quand elle existe. */
  freeBefore?: string;
  qrDataUrl?: string; ctaUrl: string; hasAccount?: boolean; walletUrl?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = `${p(lang, { en: "You're on the guest list", fr: 'Tu es sur la guest list', es: 'Estás en la guest list' })} — ${d.eventTitle}`;
  const html = shell({
    title: subject,
    preheader: `${d.day} ${d.month}${d.openTime ? ` · ${d.openTime}` : ''} · ${d.venueName} · ${lbl(lang, 'reference')} ${d.reference}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'Guest list confirmed', fr: 'Guest list confirmée', es: 'Guest list confirmada' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: "you're on the list", fr: 'tu es sur la liste', es: 'estás en la lista' })}`, 32) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `Your spot for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> is confirmed. Show the QR at the door, that's it.`,
          fr: `Ta place pour <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> est confirmée. Montre le QR à l'entrée, c'est tout.`,
          es: `Tu plaza para <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> está confirmada. Muestra el QR en la entrada, eso es todo.`,
        }))),
      section(bigDate({
        day: d.day,
        month: `${d.month}${d.city ? ' · ' + d.city : ''}`,
        dateLabel: lbl(lang, 'date'),
        timeLabel: lbl(lang, 'doors'),
        timeValue: d.openTime || '—',
      })),
      // L'heure limite est la seule vraie contrainte de la guest list : elle a
      // droit au bloc que le billet réserve au prix.
      ...(d.freeBefore ? [section(calloutPrice(
        p(lang, { en: 'Free entry before', fr: 'Entrée gratuite avant', es: 'Entrada gratis antes de' }),
        d.freeBefore,
      ))] : []),
      section(infoRows([
        { k: lbl(lang, 'party'), v: d.eventTitle },
        { k: lbl(lang, 'venue'), v: d.venueName },
        ...(d.address ? [{ k: p(lang, { en: 'Address', fr: 'Adresse', es: 'Dirección' }), v: d.address }] : []),
        ...(d.guestName ? [{ k: lbl(lang, 'name'), v: d.guestName }] : []),
        { k: lbl(lang, 'entryType'), v: d.entryLabel },
        { k: lbl(lang, 'invitedBy'), v: d.invitedBy },
        { k: lbl(lang, 'reference'), v: d.reference },
      ])),
      section(`${d.qrDataUrl
        ? qrCard(d.qrDataUrl, p(lang, { en: 'Scan at the door', fr: "À scanner à l'entrée", es: 'Escanear en la entrada' }), d.reference)
        : calloutPrice(p(lang, { en: 'Show at the door', fr: "À présenter à l'entrée", es: 'Mostrar en la entrada' }), d.reference)
        }${d.walletUrl ? `<div style="height:20px"></div>${walletPill(p(lang, WALLET_LABEL), d.walletUrl)}` : ''}<div style="height:20px"></div>${ctaPill(
          d.hasAccount
            ? p(lang, { en: 'View in My Orders', fr: 'Voir dans Mes Commandes', es: 'Ver en Mis Pedidos' })
            : p(lang, { en: 'Find my QR code', fr: 'Retrouver mon QR code', es: 'Encontrar mi código QR' }),
          d.ctaUrl,
        )}<div style="height:12px"></div>${mono(p(lang, {
          en: 'Keep this email — the QR is your entry.',
          fr: "Garde cet email — le QR, c'est ton entrée.",
          es: 'Guarda este email: el QR es tu entrada.',
        }), C.gray3, 11)}`, { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: `${d.day} ${d.month} · ${d.venueName}`, html };
}

// ── 1 ter. Invitation guest list (lien unique personnel) ─────────────────────
// Même DA, mais l'invité n'a PAS encore de place : le QR n'existe pas, le CTA
// est la seule action. Le nombre de places tient le bloc que la confirmation
// donne à l'heure limite.
export function buildGuestListInvite(d: {
  lang?: Lang; eventTitle: string; venueName: string; posterUrl?: string;
  day: string; month: string; openTime?: string; city?: string;
  entryLabel: string; invitedBy: string; maxUses: number; inviteUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const places = d.maxUses > 1
    ? p(lang, { en: `${d.maxUses} spots`, fr: `${d.maxUses} places`, es: `${d.maxUses} plazas` })
    : p(lang, { en: '1 spot', fr: '1 place', es: '1 plaza' });
  const subject = `${p(lang, { en: "You're invited", fr: 'Tu es invité·e', es: 'Estás invitado·a' })} — ${d.eventTitle}`;
  const html = shell({
    title: subject,
    preheader: `${d.day} ${d.month}${d.openTime ? ` · ${d.openTime}` : ''} · ${d.venueName} · ${places}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'Guest list invitation', fr: 'Invitation guest list', es: 'Invitación guest list' })) + `<div style="height:14px"></div>` +
        title(p(lang, { en: "you're invited", fr: 'tu es invité·e', es: 'estás invitado·a' }), 32) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `<strong style="color:${C.white}">${esc(d.invitedBy)}</strong> saved you a spot for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Confirm it below, your QR follows straight away.`,
          fr: `<strong style="color:${C.white}">${esc(d.invitedBy)}</strong> t'a gardé une place pour <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Confirme-la ci-dessous, ton QR arrive juste après.`,
          es: `<strong style="color:${C.white}">${esc(d.invitedBy)}</strong> te ha guardado una plaza para <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Confírmala abajo y recibirás tu QR enseguida.`,
        }))),
      section(bigDate({
        day: d.day, month: `${d.month}${d.city ? ' · ' + d.city : ''}`,
        dateLabel: lbl(lang, 'date'), timeLabel: lbl(lang, 'doors'), timeValue: d.openTime || '—',
      })),
      section(calloutPrice(p(lang, { en: 'Reserved for you', fr: 'Réservé pour toi', es: 'Reservado para ti' }), places)),
      section(infoRows([
        { k: lbl(lang, 'party'), v: d.eventTitle },
        { k: lbl(lang, 'venue'), v: d.venueName },
        { k: lbl(lang, 'entryType'), v: d.entryLabel },
        { k: lbl(lang, 'invitedBy'), v: d.invitedBy },
      ])),
      section(`${ctaPill(p(lang, { en: 'Claim my spot', fr: 'Réserver ma place', es: 'Reservar mi plaza' }), d.inviteUrl)}<div style="height:12px"></div>${mono(p(lang, {
        en: 'Personal link — do not forward it.',
        fr: 'Lien personnel — ne le transfère pas.',
        es: 'Enlace personal: no lo reenvíes.',
      }), C.gray3, 11)}`, { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: `${d.day} ${d.month} · ${places}`, html };
}

// ── 2. Confirmation table VIP ────────────────────────────────────────────────
export function buildVipConfirmation(d: {
  lang?: Lang; firstName?: string; eventTitle: string; venueName: string; posterUrl?: string;
  day: string; month: string; arrivalTime?: string;
  tableName: string; guests: string; bottles?: string; total: string; reference: string; manageUrl: string;
  qrDataUrl?: string; walletUrl?: string;
  /** Payé en ligne (acompte + frais) et reste à régler au club : deux lignes en plus du total. */
  paidOnline?: string; remainingOnSite?: string;
  /** Précision sur la table, écrite par l'appelant dans la langue du client (table demandée, placement à l'arrivée). */
  note?: string;
  /** Acheteur sans compte : le lien retrouve la réservation (et tous les QR) au lieu d'ouvrir « Mes commandes ». */
  manageIsClaim?: boolean;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = `${p(lang, { en: 'Your VIP table is booked', fr: 'Ta table VIP est réservée', es: 'Tu mesa VIP está reservada' })} — ${d.venueName}`;
  const html = shell({
    title: subject,
    preheader: `${d.tableName} · ${d.guests} · ${d.day} ${d.month} · ${d.venueName}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'VIP table confirmed', fr: 'Table VIP confirmée', es: 'Mesa VIP confirmada' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: 'your table awaits', fr: "ta table t'attend", es: 'tu mesa te espera' })}`, 30) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `<strong style="color:${C.white}">${esc(d.tableName)}</strong> is reserved for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Head to VIP reception under your name.`,
          fr: `<strong style="color:${C.white}">${esc(d.tableName)}</strong> est réservée pour <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Présente-toi à l'accueil VIP à ton nom.`,
          es: `<strong style="color:${C.white}">${esc(d.tableName)}</strong> está reservada para <strong style="color:${C.white}">${esc(d.eventTitle)}</strong>. Preséntate en recepción VIP a tu nombre.`,
        }))),
      ...(d.note ? [section(`<div style="border:1px solid ${C.borderStrong};border-radius:4px;background:${C.card};padding:16px 18px;">${body(esc(d.note))}</div>`)] : []),
      section(bigDate({ day: d.day, month: d.month, dateLabel: lbl(lang, 'date'), timeLabel: lbl(lang, 'arrival'), timeValue: d.arrivalTime || '—' })),
      section(infoRows([
        { k: lbl(lang, 'party'), v: d.eventTitle },
        { k: lbl(lang, 'club'), v: d.venueName },
        { k: lbl(lang, 'table'), v: d.tableName },
        { k: lbl(lang, 'guests'), v: d.guests },
        ...(d.bottles ? [{ k: lbl(lang, 'bottles'), v: d.bottles }] : []),
        { k: lbl(lang, 'total'), v: d.total },
        ...(d.paidOnline ? [{ k: p(lang, { en: 'Paid online', fr: 'Payé en ligne', es: 'Pagado en línea' }), v: d.paidOnline }] : []),
        ...(d.remainingOnSite ? [{ k: p(lang, { en: 'To pay on site', fr: 'Reste à régler sur place', es: 'Pendiente en el local' }), v: d.remainingOnSite }] : []),
        { k: lbl(lang, 'reference'), v: d.reference },
      ])),
      ...(d.qrDataUrl ? [section(qrCard(d.qrDataUrl, p(lang, { en: 'Scan at VIP entry', fr: "À scanner à l'entrée VIP", es: 'Escanear en entrada VIP' }), d.reference), { border: false, padBottom: 4 })] : []),
      section(`${d.walletUrl ? `${walletPill(p(lang, WALLET_LABEL), d.walletUrl)}<div style="height:16px"></div>` : ''}${ctaPill(d.manageIsClaim
        ? p(lang, { en: 'See my QR codes', fr: 'Voir mes QR', es: 'Ver mis QR' })
        : p(lang, { en: 'Manage my booking', fr: 'Gérer ma réservation', es: 'Gestionar mi reserva' }), d.manageUrl)}`, { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: `${d.tableName} · ${d.day} ${d.month}`, html };
}

// ── 3. Confirmation commande (boissons / order) ───────────────────────────────
export function buildOrderConfirmation(d: {
  lang?: Lang; firstName?: string; venueName: string; items: Array<{ k: string; v: string }>;
  total: string; reference: string; pickupInfo?: string; orderUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = `${p(lang, { en: 'Order confirmed', fr: 'Commande confirmée', es: 'Pedido confirmado' })} — ${d.venueName}`;
  const html = shell({
    title: subject,
    preheader: `${d.total} · ${lbl(lang, 'reference')} ${d.reference} · ${d.venueName}`,
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Order confirmed', fr: 'Commande confirmée', es: 'Pedido confirmado' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: "it's served", fr: "c'est commandé", es: 'pedido listo' })}`, 30) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `Your order at <strong style="color:${C.white}">${d.venueName}</strong> is confirmed.${d.pickupInfo ? ` ${d.pickupInfo}` : ''}`,
          fr: `Ta commande chez <strong style="color:${C.white}">${d.venueName}</strong> est confirmée.${d.pickupInfo ? ` ${d.pickupInfo}` : ''}`,
          es: `Tu pedido en <strong style="color:${C.white}">${d.venueName}</strong> está confirmado.${d.pickupInfo ? ` ${d.pickupInfo}` : ''}`,
        }))),
      section(infoRows([...d.items, { k: lbl(lang, 'total'), v: d.total }, { k: lbl(lang, 'reference'), v: d.reference }])),
      section(ctaPill(p(lang, { en: 'View my order', fr: 'Voir ma commande', es: 'Ver mi pedido' }), d.orderUrl), { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: `${d.total} · ${d.venueName}`, html };
}

// ── 4. Win-back ("on t'a raté") — MARKETING (opt-in + désinscription) ─────────
export function buildWinBack(d: {
  lang?: Lang; firstName?: string; pastEventTitle: string; venueName: string; posterUrl?: string;
  attendeeCount?: string; nextEvent?: { title: string; meta: string; url: string; img?: string };
  venueUrl: string; unsubscribeUrl: string; recipientEmail: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = p(lang, { en: `We missed you, ${d.venueName.toUpperCase()}`, fr: `On t'a raté, ${d.venueName.toUpperCase()}`, es: `Te echamos de menos, ${d.venueName.toUpperCase()}` });
  const html = shell({
    title: subject,
    preheader: d.nextEvent ? p(lang, { en: `Next up: ${d.nextEvent.title}. You in?`, fr: `La prochaine : ${d.nextEvent.title}. T'y seras ?`, es: `La próxima: ${d.nextEvent.title}. ¿Te apuntas?` }) : p(lang, { en: 'We\'re back soon.', fr: 'On remet ça bientôt.', es: 'Volvemos pronto.' }),
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.pastEventTitle),
      section(ruleLabel(d.venueName) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: 'you missed it', fr: 'tu nous as manqué', es: 'te lo perdiste' })}`, 30) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `<strong style="color:${C.white}">${d.pastEventTitle}</strong> went down without you.${d.attendeeCount ? ` ${d.attendeeCount} people were there.` : ''} The night won't wait — we're back soon.`,
          fr: `<strong style="color:${C.white}">${d.pastEventTitle}</strong> est passé sans toi.${d.attendeeCount ? ` ${d.attendeeCount} personnes y étaient.` : ''} La nuit n'attend pas — on remet ça bientôt.`,
          es: `<strong style="color:${C.white}">${d.pastEventTitle}</strong> pasó sin ti.${d.attendeeCount ? ` ${d.attendeeCount} personas estuvieron allí.` : ''} La noche no espera — volvemos pronto.`,
        }))),
      ...(d.nextEvent ? [
        section(ruleLabel(p(lang, { en: 'Next up', fr: 'La prochaine', es: 'La próxima' })) + `<div style="height:16px"></div>` +
          eventMiniCard({ img: d.nextEvent.img, title: d.nextEvent.title, meta: d.nextEvent.meta, url: d.nextEvent.url, cta: p(lang, { en: 'See the night', fr: 'Voir la soirée', es: 'Ver la noche' }) }), { border: false }),
      ] : [
        section(ctaPill(p(lang, { en: `See ${d.venueName}`, fr: `Voir ${d.venueName}`, es: `Ver ${d.venueName}` }), d.venueUrl), { border: false }),
      ]),
      footer({ lang, recipientEmail: d.recipientEmail, reason: p(lang, { en: `you attended a ${d.venueName} night`, fr: `tu as participé à une soirée de ${d.venueName}`, es: `asististe a una noche de ${d.venueName}` }), unsubscribeUrl: d.unsubscribeUrl, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: d.nextEvent ? d.nextEvent.title : '', html };
}

// ── 4b. Inscription liste d'attente confirmée (opérationnel) ─────────────────
// La personne vient de s'inscrire : un seul message, pas de CTA — le prochain
// email sera l'ouverture des ventes (buildWaitlistOpen).
export function buildWaitlistJoined(d: {
  lang?: Lang; firstName?: string; eventTitle: string; venueName: string; posterUrl?: string; meta?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${esc(d.firstName)}, ` : '';
  const subject = `${p(lang, { en: "You're on the list", fr: 'Tu es sur la liste', es: 'Estás en la lista' })} — ${d.eventTitle}`;
  const html = shell({
    title: subject,
    preheader: p(lang, { en: 'We write to you the minute tickets open.', fr: "On t'écrit à la minute où la billetterie ouvre.", es: 'Te escribimos en cuanto se abra la venta.' }),
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'Private list', fr: 'Liste privée', es: 'Lista privada' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: "you're in the loop", fr: 'tu es dans la boucle', es: 'estás en la lista' })}`, 30) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `You're on the private list for <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> by <strong style="color:${C.white}">${esc(d.venueName)}</strong>. The minute tickets open, you hear it first.`,
          fr: `Tu es sur la liste privée de <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> par <strong style="color:${C.white}">${esc(d.venueName)}</strong>. À la minute où la billetterie ouvre, tu es prévenu·e en premier.`,
          es: `Estás en la lista privada de <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> por <strong style="color:${C.white}">${esc(d.venueName)}</strong>. En cuanto se abra la venta, serás la primera persona en saberlo.`,
        })), { border: !!d.meta }),
      ...(d.meta ? [section(mono(d.meta, C.gray2), { border: false })] : []),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: d.meta || '', html };
}

// ── 4c. Statut d'une table VIP (reçue / modifiée / table changée / annulée) ──
// Même grille que la confirmation : le client reconnaît l'email d'un coup
// d'œil. Une annulation ne porte ni date ni bouton : il n'y a rien à ouvrir.
// Payé = confirmé : il n'existe plus de « refus » sans remboursement, une
// annulation par l'organisation rend tout (`cancelled_refunded`).
export type VipStatusKind = 'request_received' | 'modified' | 'table_changed' | 'cancelled_refunded' | 'cancelled';
export function buildVipStatus(d: {
  lang?: Lang; kind: VipStatusKind; firstName?: string;
  eventTitle: string; venueName: string; posterUrl?: string; day: string; month: string; arrivalTime?: string;
  tableName?: string; guests?: string; changes?: string; address?: string; addressDeferred?: boolean;
  manageUrl?: string; claimUrl?: string;
  /** Montant rendu, déjà formaté (`cancelled_refunded`). */
  refundAmount?: string;
  /** Lien public de l'avoir (`/avoir/<jeton>`), s'il existe (`cancelled_refunded`). */
  creditNoteUrl?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${esc(d.firstName)}, ` : '';
  const ev = `<strong style="color:${C.white}">${esc(d.eventTitle)}</strong>`;
  const vn = `<strong style="color:${C.white}">${esc(d.venueName)}</strong>`;
  const amt = d.refundAmount ? esc(d.refundAmount) : '';
  const KS: Record<VipStatusKind, { subject: string; label: string; title: string; body: string }> = {
    request_received: {
      subject: p(lang, { en: 'Table request received', fr: 'Demande de table reçue', es: 'Solicitud de mesa recibida' }),
      label: p(lang, { en: 'Request received', fr: 'Demande reçue', es: 'Solicitud recibida' }),
      title: p(lang, { en: "we're on it", fr: "on s'en occupe", es: 'nos ocupamos' }),
      body: p(lang, {
        en: `Your table request for ${ev} at ${vn} is in. The venue confirms your placement shortly — you get an email the moment it's done.`,
        fr: `Ta demande de table pour ${ev} chez ${vn} est bien arrivée. Le club confirme ton placement très vite — tu reçois un email dès que c'est fait.`,
        es: `Tu solicitud de mesa para ${ev} en ${vn} ha llegado. El club confirma tu ubicación muy pronto: recibirás un email en cuanto esté hecho.`,
      }),
    },
    modified: {
      subject: p(lang, { en: 'Your table was updated', fr: 'Ta table a été modifiée', es: 'Tu mesa ha sido modificada' }),
      label: p(lang, { en: 'Table updated', fr: 'Table modifiée', es: 'Mesa modificada' }),
      title: p(lang, { en: 'heads up', fr: 'à noter', es: 'atención' }),
      body: p(lang, {
        en: `Your table for ${ev} at ${vn} was updated by the venue.${d.changes ? ' Here is what changed:' : ''}`,
        fr: `Ta table pour ${ev} chez ${vn} a été modifiée par le club.${d.changes ? ' Voici ce qui change :' : ''}`,
        es: `Tu mesa para ${ev} en ${vn} ha sido modificada por el club.${d.changes ? ' Esto es lo que cambia:' : ''}`,
      }),
    },
    table_changed: {
      subject: p(lang, { en: 'Your table placement changed', fr: 'Le placement de ta table a changé', es: 'La ubicación de tu mesa ha cambiado' }),
      label: p(lang, { en: 'Table updated', fr: 'Table modifiée', es: 'Mesa modificada' }),
      title: p(lang, { en: 'heads up', fr: 'à noter', es: 'atención' }),
      body: p(lang, {
        en: `Your booking for ${ev} at ${vn} still stands, but your table placement changed.${d.changes ? ' Here is the update:' : ''}`,
        fr: `Ta réservation pour ${ev} chez ${vn} tient toujours, mais le placement de ta table change.${d.changes ? ' Voici le détail :' : ''}`,
        es: `Tu reserva para ${ev} en ${vn} sigue en pie, pero la ubicación de tu mesa cambia.${d.changes ? ' Este es el detalle:' : ''}`,
      }),
    },
    cancelled_refunded: {
      subject: p(lang, { en: 'Your table is cancelled and refunded', fr: 'Ta table est annulée et remboursée', es: 'Tu mesa ha sido cancelada y reembolsada' }),
      label: p(lang, { en: 'Cancelled', fr: 'Annulée', es: 'Cancelada' }),
      title: p(lang, { en: 'sorry', fr: 'désolé', es: 'lo sentimos' }),
      body: p(lang, {
        en: `${vn} had to cancel your table for ${ev}. Everything you paid is refunded${amt ? ` (${amt}, service fee included)` : ', service fee included'}. The money reaches your account within 5 to 10 days, depending on your bank.`,
        fr: `${vn} a dû annuler ta table pour ${ev}. Tout ce que tu as payé t'est remboursé${amt ? ` (${amt}, frais de service compris)` : ', frais de service compris'}. L'argent arrive sur ton compte sous 5 à 10 jours, selon ta banque.`,
        es: `${vn} ha tenido que cancelar tu mesa para ${ev}. Todo lo que pagaste te será reembolsado${amt ? ` (${amt}, gastos de servicio incluidos)` : ', gastos de servicio incluidos'}. El dinero llega a tu cuenta en 5 a 10 días, según tu banco.`,
      }),
    },
    cancelled: {
      subject: p(lang, { en: 'Your table is cancelled', fr: 'Ta table est annulée', es: 'Tu mesa ha sido cancelada' }),
      label: p(lang, { en: 'Cancelled', fr: 'Annulée', es: 'Cancelada' }),
      title: p(lang, { en: 'sorry', fr: 'désolé', es: 'lo sentimos' }),
      body: p(lang, {
        en: `${vn} has cancelled your table for ${ev}. Nothing was charged online. For another date or another package, reach out to the venue directly.`,
        fr: `${vn} a annulé ta table pour ${ev}. Rien n'a été débité en ligne. Pour une autre date ou une autre formule, contacte directement le club.`,
        es: `${vn} ha cancelado tu mesa para ${ev}. No se cobró nada en línea. Para otra fecha u otra fórmula, contacta directamente con el club.`,
      }),
    },
  };
  const K = KS[d.kind];
  const subject = `${K.subject} — ${d.eventTitle}`;
  const deferred = p(lang, {
    en: 'The exact address is sent to you by the host before the event.',
    fr: "L'adresse exacte te sera communiquée par l'organisateur avant la soirée.",
    es: 'El organizador te comunicará la dirección exacta antes del evento.',
  });
  const rows = [
    { k: lbl(lang, 'party'), v: d.eventTitle },
    { k: lbl(lang, 'club'), v: d.venueName },
    ...(d.tableName ? [{ k: lbl(lang, 'table'), v: d.tableName }] : []),
    ...(d.guests ? [{ k: lbl(lang, 'guests'), v: d.guests }] : []),
    ...(d.address ? [{ k: p(lang, { en: 'Address', fr: 'Adresse', es: 'Dirección' }), v: d.address }] : []),
  ];
  const cancelledKind = d.kind === 'cancelled' || d.kind === 'cancelled_refunded';
  const cta = d.kind === 'cancelled' ? '' : d.manageUrl
    ? ctaPill(p(lang, { en: 'View my booking', fr: 'Voir ma réservation', es: 'Ver mi reserva' }), d.manageUrl)
    : d.claimUrl ? ctaPill(p(lang, { en: 'Find my booking', fr: 'Retrouver ma réservation', es: 'Encontrar mi reserva' }), d.claimUrl) : '';
  const creditCta = d.kind === 'cancelled_refunded' && d.creditNoteUrl
    ? ctaPill(p(lang, { en: 'View my credit note', fr: 'Voir mon avoir', es: 'Ver mi abono' }), d.creditNoteUrl) : '';
  const html = shell({
    title: subject,
    preheader: `${d.day} ${d.month}${d.arrivalTime ? ` · ${d.arrivalTime}` : ''} · ${d.venueName}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(K.label) + `<div style="height:14px"></div>` + title(`${hi}${K.title}`, 30) + `<div style="height:14px"></div>` + body(K.body)),
      ...(d.changes ? [section(`<div style="border:1px solid ${C.borderStrong};border-radius:4px;background:${C.card};padding:16px 18px;">${body(esc(d.changes))}</div>`)] : []),
      ...(cancelledKind ? [] : [section(bigDate({ day: d.day, month: d.month, dateLabel: lbl(lang, 'date'), timeLabel: lbl(lang, 'arrival'), timeValue: d.arrivalTime || '—' }))]),
      section(infoRows(rows) + (d.addressDeferred && !d.address ? `<div style="height:12px"></div>${mono(deferred, C.gray3, 11)}` : ''), { border: !!cta }),
      ...(cta ? [section(cta, { border: false })] : []),
      ...(creditCta ? [section(creditCta, { border: false })] : []),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: `${d.day} ${d.month} · ${d.venueName}`, html };
}

// ── 4d. Récap d'une table walk-in (consommation servie + création de compte) ─
export function buildWalkinSummary(d: {
  lang?: Lang; firstName?: string; venueName: string; items: Array<{ k: string; v: string }>; total: string; signupUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${esc(d.firstName)}, ` : '';
  const subject = `${p(lang, { en: 'Your table at', fr: 'Ta table chez', es: 'Tu mesa en' })} ${d.venueName}`;
  const html = shell({
    title: subject,
    preheader: `${d.total} · ${d.venueName}`,
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Your table', fr: 'Ta table', es: 'Tu mesa' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: 'thanks for tonight', fr: 'merci pour ce soir', es: 'gracias por esta noche' })}`, 30) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `Here is the summary of your table at <strong style="color:${C.white}">${esc(d.venueName)}</strong>.`,
          fr: `Voici le récapitulatif de ta table chez <strong style="color:${C.white}">${esc(d.venueName)}</strong>.`,
          es: `Aquí tienes el resumen de tu mesa en <strong style="color:${C.white}">${esc(d.venueName)}</strong>.`,
        }))),
      ...(d.items.length ? [section(infoRows([...d.items, { k: lbl(lang, 'total'), v: d.total }]))] : []),
      section(ruleLabel(p(lang, { en: 'Next time', fr: 'La prochaine fois', es: 'La próxima vez' })) + `<div style="height:12px"></div>` +
        body(p(lang, {
          en: 'Create your Yuno account to find your tables and book faster next time. Your details are pre-filled — just pick a password.',
          fr: 'Crée ton compte Yuno pour retrouver tes tables et réserver plus vite la prochaine fois. Tes infos sont déjà pré-remplies, il ne reste qu\'à choisir un mot de passe.',
          es: 'Crea tu cuenta Yuno para encontrar tus mesas y reservar más rápido la próxima vez. Tus datos ya están rellenados: solo falta elegir una contraseña.',
        })) + `<div style="height:16px"></div>` +
        ctaPill(p(lang, { en: 'Create my account', fr: 'Créer mon compte', es: 'Crear mi cuenta' }), d.signupUrl), { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: d.total, html };
}

// ── 13c. Alerte de sécurité (sans lien : on informe, on ne fait rien cliquer) ─
export function buildSecurityAlert(d: {
  lang?: Lang; title: string; message: string; rows?: Array<{ k: string; v: string }>; warning?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const html = shell({
    title: d.title,
    preheader: d.message.replace(/<[^>]+>/g, '').slice(0, 90),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Security', fr: 'Sécurité', es: 'Seguridad' })) + `<div style="height:16px"></div>` +
        title(d.title, 26) + `<div style="height:14px"></div>` + body(d.message), { border: !!(d.rows && d.rows.length) }),
      ...(d.rows && d.rows.length ? [section(infoRows(d.rows), { border: !!d.warning })] : []),
      ...(d.warning ? [section(`<div style="border:1px solid rgba(232,25,44,0.30);border-radius:4px;background:${C.redTint};padding:14px 18px;">${body(d.warning, C.gray1)}</div>`, { border: false })] : []),
      footer({ lang }),
    ].join(''),
  });
  return { subject: d.title, preheader: '', html };
}

// ── 6. Recommandation soirées — MARKETING ─────────────────────────────────────
export function buildNextEventRec(d: {
  lang?: Lang; firstName?: string; events: Array<{ title: string; meta: string; url: string; img?: string }>;
  unsubscribeUrl: string; recipientEmail: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = p(lang, { en: 'Nights picked for you', fr: 'Des soirées pour toi', es: 'Noches elegidas para ti' });
  const cards = d.events.slice(0, 3).map((e) => eventMiniCard({ img: e.img, title: e.title, meta: e.meta, url: e.url, cta: p(lang, { en: 'Get tickets', fr: 'Prendre ma place', es: 'Conseguir entradas' }) }) + `<div style="height:12px"></div>`).join('');
  const html = shell({
    title: subject,
    preheader: d.events[0] ? d.events[0].title : p(lang, { en: 'Based on where you\'ve been.', fr: 'D\'après tes sorties.', es: 'Según tus salidas.' }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'For you', fr: 'Pour toi', es: 'Para ti' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: 'this is your scene', fr: 'ça, c\'est pour toi', es: 'esto es lo tuyo' })}`, 28) + `<div style="height:14px"></div>` +
        body(p(lang, { en: 'Based on the nights you loved, here\'s what\'s coming.', fr: 'D\'après les soirées que tu as aimées, voici ce qui arrive.', es: 'Según las noches que te gustaron, esto es lo que viene.' })), { border: false }),
      section(cards, { border: false, padTop: 4 }),
      footer({ lang, recipientEmail: d.recipientEmail, reason: p(lang, { en: 'you attended events on Yuno', fr: 'tu as participé à des soirées sur Yuno', es: 'asististe a eventos en Yuno' }), unsubscribeUrl: d.unsubscribeUrl }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 8. Alerte stock bas (audience: owner | fan/waitlist) ───────────────────────
export function buildLowTicketAlert(d: {
  lang?: Lang; audience: 'owner' | 'fan'; eventTitle: string; venueName: string; posterUrl?: string;
  pctSold?: string; meta: string; url: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  if (d.audience === 'owner') {
    const subject = p(lang, { en: `${d.pctSold} sold — ${d.eventTitle}`, fr: `${d.pctSold} vendu — ${d.eventTitle}`, es: `${d.pctSold} vendido — ${d.eventTitle}` });
    const html = shell({
      title: subject,
      preheader: p(lang, { en: 'Your event is heating up.', fr: 'Ton event chauffe.', es: 'Tu evento se calienta.' }),
      body: [
        brandBar(),
        section(ruleLabel(p(lang, { en: 'Sales alert', fr: 'Alerte ventes', es: 'Alerta de ventas' })) + `<div style="height:14px"></div>` +
          title(`${d.pctSold} ${p(lang, { en: 'sold', fr: 'vendu', es: 'vendido' })}`, 34) + `<div style="height:14px"></div>` +
          body(p(lang, { en: `<strong style="color:${C.white}">${d.eventTitle}</strong> is almost full. Time to push the last seats or open a new round.`, fr: `<strong style="color:${C.white}">${d.eventTitle}</strong> est presque complet. Pousse les dernières places ou ouvre un nouveau round.`, es: `<strong style="color:${C.white}">${d.eventTitle}</strong> está casi lleno. Empuja las últimas plazas o abre una nueva ronda.` })), { border: false }),
        section(ctaPill(p(lang, { en: 'Open dashboard', fr: 'Ouvrir le dashboard', es: 'Abrir panel' }), d.url), { border: false }),
        footer({ lang, venueName: d.venueName }),
      ].join(''),
    });
    return { subject, preheader: '', html };
  }
  // fan / waitlist (la personne a rejoint la waitlist de cet event)
  const subject = p(lang, { en: `Almost gone — ${d.eventTitle}`, fr: `Bientôt complet — ${d.eventTitle}`, es: `Casi agotado — ${d.eventTitle}` });
  const html = shell({
    title: subject,
    preheader: `${d.meta} · ${d.venueName}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'Last tickets', fr: 'Derniers billets', es: 'Últimas entradas' })) + `<div style="height:14px"></div>` +
        title(p(lang, { en: 'almost gone', fr: 'bientôt complet', es: 'casi agotado' }), 30) + `<div style="height:14px"></div>` +
        body(p(lang, { en: `<strong style="color:${C.white}">${d.eventTitle}</strong> is nearly sold out. Grab your spot before it's gone.`, fr: `<strong style="color:${C.white}">${d.eventTitle}</strong> est presque complet. Prends ta place avant qu'il soit trop tard.`, es: `<strong style="color:${C.white}">${d.eventTitle}</strong> está casi agotado. Asegura tu lugar antes de que se acabe.` }))),
      section(`${mono(d.meta, C.gray2)}<div style="height:18px"></div>${ctaPill(p(lang, { en: 'Get my ticket', fr: 'Prendre ma place', es: 'Conseguir mi entrada' }), d.url)}`, { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: d.meta, html };
}

// ── 9. Checklist d'avant-soirée (opérationnel, T-2/4h) ────────────────────────
export function buildPreNightChecklist(d: {
  lang?: Lang; firstName?: string; eventTitle: string; venueName: string; posterUrl?: string;
  doorsTime?: string; address?: string; reference: string; ticketUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = p(lang, { en: `Tonight — ${d.eventTitle}`, fr: `C'est ce soir — ${d.eventTitle}`, es: `Es esta noche — ${d.eventTitle}` });
  const html = shell({
    title: subject,
    preheader: `${d.doorsTime ? d.doorsTime + ' · ' : ''}${d.venueName}${d.address ? ' · ' + d.address : ''}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'Tonight', fr: 'Ce soir', es: 'Esta noche' })) + `<div style="height:14px"></div>` +
        title(`${hi}${p(lang, { en: "it's happening", fr: "c'est maintenant", es: 'ya llega' })}`, 30) + `<div style="height:14px"></div>` +
        body(p(lang, { en: `<strong style="color:${C.white}">${d.eventTitle}</strong> is tonight. Here's everything you need at the door.`, fr: `<strong style="color:${C.white}">${d.eventTitle}</strong>, c'est ce soir. Voici tout ce qu'il te faut à l'entrée.`, es: `<strong style="color:${C.white}">${d.eventTitle}</strong> es esta noche. Esto es todo lo que necesitas en la entrada.` }))),
      section(infoRows([
        ...(d.doorsTime ? [{ k: lbl(lang, 'doors'), v: d.doorsTime }] : []),
        { k: lbl(lang, 'venue'), v: d.venueName },
        ...(d.address ? [{ k: p(lang, { en: 'Address', fr: 'Adresse', es: 'Dirección' }), v: d.address }] : []),
        { k: lbl(lang, 'reference'), v: d.reference },
      ])),
      section(ctaPill(p(lang, { en: 'Open my ticket', fr: 'Ouvrir mon billet', es: 'Abrir mi entrada' }), d.ticketUrl), { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 10. Points fidélité post-visite (opérationnel) ────────────────────────────
export function buildPostVisitLoyalty(d: {
  lang?: Lang; firstName?: string; venueName: string; pointsEarned: string; totalPoints: string; tier?: string;
  rewardHint?: string; loyaltyUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = p(lang, { en: `+${d.pointsEarned} points — ${d.venueName}`, fr: `+${d.pointsEarned} points — ${d.venueName}`, es: `+${d.pointsEarned} puntos — ${d.venueName}` });
  const html = shell({
    title: subject,
    preheader: p(lang, { en: `You're at ${d.totalPoints} points.`, fr: `Tu es à ${d.totalPoints} points.`, es: `Estás en ${d.totalPoints} puntos.` }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Loyalty', fr: 'Fidélité', es: 'Fidelidad' })) + `<div style="height:14px"></div>` +
        title(`+${d.pointsEarned} ${p(lang, { en: 'points', fr: 'points', es: 'puntos' })}`, 34) + `<div style="height:14px"></div>` +
        body(p(lang, { en: `${hi}thanks for the visit to <strong style="color:${C.white}">${d.venueName}</strong>.${d.rewardHint ? ` ${d.rewardHint}` : ''}`, fr: `${hi}merci pour ta venue chez <strong style="color:${C.white}">${d.venueName}</strong>.${d.rewardHint ? ` ${d.rewardHint}` : ''}`, es: `${hi}gracias por tu visita a <strong style="color:${C.white}">${d.venueName}</strong>.${d.rewardHint ? ` ${d.rewardHint}` : ''}` })), { border: false }),
      section(infoRows([
        { k: p(lang, { en: 'Earned', fr: 'Gagnés', es: 'Ganados' }), v: `+${d.pointsEarned}` },
        { k: p(lang, { en: 'Balance', fr: 'Solde', es: 'Saldo' }), v: d.totalPoints },
        ...(d.tier ? [{ k: p(lang, { en: 'Tier', fr: 'Niveau', es: 'Nivel' }), v: d.tier }] : []),
      ])),
      section(ctaPill(p(lang, { en: 'See my rewards', fr: 'Voir mes récompenses', es: 'Ver mis recompensas' }), d.loyaltyUrl), { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 11. Mise à jour d'event (opérationnel, acheteurs) ─────────────────────────
export function buildEventUpdate(d: {
  lang?: Lang; eventTitle: string; venueName: string; updateMessage: string; changes?: Array<{ k: string; v: string }>; eventUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const subject = p(lang, { en: `Update — ${d.eventTitle}`, fr: `Changement — ${d.eventTitle}`, es: `Cambio — ${d.eventTitle}` });
  const html = shell({
    title: subject,
    preheader: p(lang, { en: 'Important info about your event.', fr: 'Info importante sur ta soirée.', es: 'Info importante sobre tu evento.' }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Event update', fr: 'Mise à jour', es: 'Actualización' })) + `<div style="height:14px"></div>` +
        title(p(lang, { en: 'heads up', fr: 'à noter', es: 'atención' }), 30) + `<div style="height:14px"></div>` +
        body(`<strong style="color:${C.white}">${d.eventTitle}</strong> — ${d.updateMessage}`), { border: !!d.changes }),
      ...(d.changes && d.changes.length ? [section(infoRows(d.changes))] : []),
      section(ctaPill(p(lang, { en: 'See the event', fr: "Voir l'événement", es: 'Ver el evento' }), d.eventUrl), { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 11b. Staff de nuit : le poste traduit, et l'app Yuno Pro ──────────────────
// Un videur, un vestiaire, un hôte VIP (ou un barman) travaille la nuit dans
// l'app native Yuno Pro, pas dans un dashboard : son e-mail d'invitation et
// celui de son mot de passe le lui disent, avec le lien de l'App Store. Le
// manager, lui, travaille dans la Console web.

/** Yuno Pro sur l'App Store (eu.yunoapp.pro, App Store Connect 6800022179). */
export const YUNO_PRO_APP_STORE_URL = 'https://apps.apple.com/app/id6800022179';

const STAFF_ROLE_LABELS: Record<string, { en: string; fr: string; es: string }> = {
  barman: { en: 'Bartender', fr: 'Barman', es: 'Barman' },
  bouncer: { en: 'Door staff', fr: 'Videur', es: 'Portero' },
  cloakroom: { en: 'Cloakroom', fr: 'Vestiaire', es: 'Guardarropa' },
  vip_host: { en: 'VIP host', fr: 'Hôte VIP', es: 'Host VIP' },
  manager: { en: 'Manager', fr: 'Manager', es: 'Manager' },
};

/** Libellé d'un poste de staff dans la langue de l'e-mail (jamais la clé brute « bouncer »). */
export function staffRoleLabel(role: string | null | undefined, lang: Lang): string {
  const m = role ? STAFF_ROLE_LABELS[role] : undefined;
  return m ? p(lang, m) : String(role ?? '');
}

/** Ce que le poste fait dans Yuno Pro. Le barman reste générique : le pilier boissons est en pause. */
const PRO_APP_TASK: Record<string, { en: string; fr: string; es: string }> = {
  bouncer: { en: 'scan tickets at the door', fr: 'scanner les billets à la porte', es: 'escanear las entradas en la puerta' },
  cloakroom: { en: 'run the cloakroom', fr: 'gérer le vestiaire', es: 'gestionar el guardarropa' },
  vip_host: { en: 'welcome the VIP tables', fr: 'accueillir les tables VIP', es: 'recibir las mesas VIP' },
  barman: { en: 'work your shift', fr: 'assurer ton service', es: 'hacer tu turno' },
};

/** Le poste travaille-t-il la nuit dans l'app Yuno Pro ? */
export function staffWorksInProApp(role: string | null | undefined): boolean {
  return !!role && role in PRO_APP_TASK;
}

/** Bloc « installe Yuno Pro » : une phrase et un lien texte (l'e-mail garde UN seul bouton). */
function proAppSection(lang: Lang, role: string): string {
  const task = PRO_APP_TASK[role];
  const link = `<a href="${YUNO_PRO_APP_STORE_URL}" style="color:${C.white};font-weight:600;text-decoration:underline;">${p(lang, {
    en: 'Get Yuno Pro on the App Store', fr: "Télécharger Yuno Pro sur l'App Store", es: 'Descargar Yuno Pro en el App Store',
  })}</a>`;
  return section(
    ruleLabel(p(lang, { en: 'On the night', fr: 'Pour la soirée', es: 'Para la noche' })) + `<div style="height:14px"></div>` +
    body(p(lang, {
      en: `To ${task.en}, install the <strong style="color:${C.white}">Yuno Pro</strong> app on your iPhone and log in with this email address.`,
      fr: `Pour ${task.fr}, installe l'app <strong style="color:${C.white}">Yuno Pro</strong> sur ton iPhone et connecte-toi avec cette adresse e-mail.`,
      es: `Para ${task.es}, instala la app <strong style="color:${C.white}">Yuno Pro</strong> en tu iPhone e inicia sesión con este correo.`,
    })) + `<div style="height:12px"></div>` + body(link),
    { border: false, padTop: 6 },
  );
}

// ── 12. Invitation équipe (tous les invite-*) ─────────────────────────────────
export function buildInvitation(d: {
  lang?: Lang; inviterName?: string; orgName: string; roleLabel: string; acceptUrl: string; expiresLabel?: string;
  /** Poste de staff de nuit (`bouncer`, `cloakroom`…) : l'e-mail mène à l'app Yuno Pro, pas au dashboard. */
  staffRole?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const inviter = d.inviterName ? `${d.inviterName} ` : '';
  const proApp = staffWorksInProApp(d.staffRole);
  // Sans invitant nommé, la phrase garde un sujet (« te invita… » commençait sinon en minuscule, sans sujet).
  const lead = d.inviterName
    ? { en: `${d.inviterName} invites you`, fr: `${d.inviterName} t'invite`, es: `${d.inviterName} te invita` }
    : { en: "You're invited", fr: 'Tu es invité', es: 'Te invitan' };
  const subject = p(lang, { en: `Join ${d.orgName} on Yuno`, fr: `Rejoins ${d.orgName} sur Yuno`, es: `Únete a ${d.orgName} en Yuno` });
  const html = shell({
    title: subject,
    preheader: `${lbl(lang, 'role')}: ${d.roleLabel}`,
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Invitation', fr: 'Invitation', es: 'Invitación' })) + `<div style="height:16px"></div>` +
        title(p(lang, { en: `Join ${d.orgName}`, fr: `Rejoins ${d.orgName}`, es: `Únete a ${d.orgName}` }), 30) + `<div style="height:16px"></div>` +
        body(p(lang, proApp ? {
          en: `${lead.en} to join <strong style="color:${C.white}">${d.orgName}</strong> on Yuno as <strong style="color:${C.white}">${d.roleLabel}</strong>. Activate your access: on the night, everything happens in the Yuno Pro app.`,
          fr: `${lead.fr} à rejoindre <strong style="color:${C.white}">${d.orgName}</strong> sur Yuno en tant que <strong style="color:${C.white}">${d.roleLabel}</strong>. Active ton accès : le soir venu, tout se passe dans l'app Yuno Pro.`,
          es: `${lead.es} a unirte a <strong style="color:${C.white}">${d.orgName}</strong> en Yuno como <strong style="color:${C.white}">${d.roleLabel}</strong>. Activa tu acceso: la noche del evento, todo pasa en la app Yuno Pro.`,
        } : {
          en: `${lead.en} to join <strong style="color:${C.white}">${d.orgName}</strong> on Yuno as <strong style="color:${C.white}">${d.roleLabel}</strong>. Activate your access and step into the dashboard.`,
          fr: `${lead.fr} à rejoindre <strong style="color:${C.white}">${d.orgName}</strong> sur Yuno en tant que <strong style="color:${C.white}">${d.roleLabel}</strong>. Active ton accès et entre dans le dashboard.`,
          es: `${lead.es} a unirte a <strong style="color:${C.white}">${d.orgName}</strong> en Yuno como <strong style="color:${C.white}">${d.roleLabel}</strong>. Activa tu acceso y entra al panel.`,
        })), { border: false }),
      section(infoRows([
        { k: lbl(lang, 'org'), v: d.orgName },
        { k: lbl(lang, 'role'), v: d.roleLabel },
        ...(d.expiresLabel ? [{ k: lbl(lang, 'validUntil'), v: d.expiresLabel }] : []),
      ])),
      section(ctaPill(p(lang, { en: 'Activate my access', fr: 'Activer mon accès', es: 'Activar mi acceso' }), d.acceptUrl), { border: false }),
      ...(proApp && d.staffRole ? [proAppSection(lang, d.staffRole)] : []),
      footer({ lang, reason: p(lang, { en: `${inviter || 'a team '}invited you on Yuno`, fr: `${inviter || 'une équipe '}t'a invité sur Yuno`, es: `${inviter || 'un equipo '}te invitó en Yuno` }) }),
    ].join(''),
  });
  return { subject, preheader: `${lbl(lang, 'role')}: ${d.roleLabel}`, html };
}

// ── 12-bis. Porte d'UNE soirée (event_door_staff) ────────────────────────────
// Écrit pour quelqu'un qui n'a jamais vu Yuno et qui travaille ce soir : qui
// l'invite, quelle soirée, quand, puis trois étapes numérotées. Deux boutons
// (l'app, puis l'invitation) : c'est l'ordre dans lequel il doit les toucher.
export function buildDoorInvitation(d: {
  lang?: Lang; inviterName: string; eventTitle: string; eventStartAt?: string | null; timezone?: string | null; acceptUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const inviter = esc(d.inviterName);
  const ev = esc(d.eventTitle);
  // Date en toutes lettres dans la langue (« 28 de octubre de 2026 · 23:59 ») :
  // fmtDateParts sert le gros bloc date des billets, mois capitalisé sans « de ».
  const when = (() => {
    const dt = d.eventStartAt ? new Date(d.eventStartAt) : null;
    if (!dt || isNaN(dt.getTime())) return null;
    const loc = ({ en: 'en-GB', fr: 'fr-FR', es: 'es-ES' } as const)[lang];
    const tz = d.timezone || 'Europe/Paris';
    const date = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz }).format(dt);
    const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(dt);
    return `${date} · ${time}`;
  })();
  const subject = p(lang, {
    en: `${d.inviterName} adds you to the door of ${d.eventTitle}`,
    fr: `${d.inviterName} t'ajoute à la porte de ${d.eventTitle}`,
    es: `${d.inviterName} te añade a la puerta de ${d.eventTitle}`,
  });
  const step = (n: number, text: string) =>
    `<p style="margin:0 0 6px;font-family:${F.body};font-size:15px;line-height:1.5;color:${C.white};"><strong>${n}.</strong> ${text}</p>`;
  const html = shell({
    title: subject,
    preheader: p(lang, { en: 'Install Yuno Pro, open your invitation, scan.', fr: 'Installe Yuno Pro, ouvre ton invitation, scanne.', es: 'Instala Yuno Pro, abre tu invitación, escanea.' }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Door staff', fr: 'Porte', es: 'Puerta' })) + `<div style="height:16px"></div>` +
        title(p(lang, { en: 'you run the door', fr: 'tu tiens la porte', es: 'llevas la puerta' }), 30) + `<div style="height:16px"></div>` +
        body(p(lang, {
          en: `<strong style="color:${C.white}">${inviter}</strong> adds you to the door team of <strong style="color:${C.white}">${ev}</strong>. You will scan the tickets with the Yuno Pro app on your iPhone.`,
          fr: `<strong style="color:${C.white}">${inviter}</strong> t'ajoute à l'équipe de porte de <strong style="color:${C.white}">${ev}</strong>. Tu scanneras les billets avec l'app Yuno Pro sur ton iPhone.`,
          es: `<strong style="color:${C.white}">${inviter}</strong> te añade al equipo de puerta de <strong style="color:${C.white}">${ev}</strong>. Escanearás las entradas con la app Yuno Pro en tu iPhone.`,
        })), { border: false }),
      section(infoRows([
        { k: lbl(lang, 'party'), v: d.eventTitle },
        ...(when ? [{ k: lbl(lang, 'date'), v: when }] : []),
        { k: lbl(lang, 'role'), v: staffRoleLabel('bouncer', lang) },
      ])),
      section(
        step(1, p(lang, { en: 'Install Yuno Pro on your iPhone.', fr: 'Installe Yuno Pro sur ton iPhone.', es: 'Instala Yuno Pro en tu iPhone.' })) +
        `<div style="height:10px"></div>` + ctaPill(p(lang, { en: 'Get Yuno Pro', fr: 'Télécharger Yuno Pro', es: 'Descargar Yuno Pro' }), YUNO_PRO_APP_STORE_URL),
        { border: false },
      ),
      section(
        step(2, p(lang, { en: 'On the same iPhone, open your invitation.', fr: 'Sur le même iPhone, ouvre ton invitation.', es: 'En el mismo iPhone, abre tu invitación.' })) +
        `<div style="height:10px"></div>` + ctaPill(p(lang, { en: 'Open my invitation', fr: 'Ouvrir mon invitation', es: 'Abrir mi invitación' }), d.acceptUrl),
        { border: false, padTop: 4 },
      ),
      section(
        step(3, p(lang, {
          en: 'We email you a code: type it in the app and you land on the scanner. No password.',
          fr: 'On t\'envoie un code par e-mail : tape-le dans l\'app et tu arrives sur le scanner. Pas de mot de passe.',
          es: 'Te enviamos un código por correo: escríbelo en la app y llegas al escáner. Sin contraseña.',
        })) + `<div style="height:8px"></div>` + body(p(lang, {
          en: 'Need to sign in again later? Open Yuno Pro, type this email address, and a new code arrives.',
          fr: 'Besoin de te reconnecter plus tard ? Ouvre Yuno Pro, tape cette adresse e-mail, un nouveau code arrive.',
          es: '¿Tienes que volver a entrar más tarde? Abre Yuno Pro, escribe este correo y te llega un código nuevo.',
        }), C.gray2),
        { border: false, padTop: 4 },
      ),
      footer({ lang, reason: p(lang, { en: `${inviter} invited you on Yuno`, fr: `${inviter} t'a invité sur Yuno`, es: `${inviter} te invitó en Yuno` }) }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 12a. Invitation d'un CLUB par un organisateur (collab) ────────────────────
// Le club n'a jamais entendu parler de Yuno : l'email dit QUI invite, POUR
// QUELLE soirée, ce que Yuno fait en une phrase, les conditions proposées, et
// ce qui se passe au clic. Un seul bouton.
export function buildClubCollabInvitation(d: {
  lang?: Lang;
  organizerName: string;
  clubName: string;
  contactFirstName?: string | null;
  eventTitle?: string | null;
  eventDateLabel?: string | null;
  /** Résumé humain des conditions ("Billets 100 % orga · tables 100 % club"). */
  termsSummary?: string | null;
  message?: string | null;
  acceptUrl: string;
  expiresLabel?: string | null;
  /** Faux quand le contrat est réglé par virement et que l'ORGANISATEUR encaisse : le club n'a pas besoin de Stripe. */
  clubNeedsStripe?: boolean;
  /** Accord « réglé entre vous » : pas de contrat, la vente est ouverte. `clubCollects` = ce que le club encaisse. */
  externalAgreement?: { clubCollects: { tickets: boolean; tables: boolean } } | null;
  /**
   * Parcours v3 (30/11) : ce que le club gère (`collab_responsibilities` de
   * l'invitation). Présent = l'e-mail dit « Vous gérez / L'argent », sans
   * « conditions » ni « contrat ».
   */
  clubHandles?: { operations: boolean; promotion: boolean } | null;
}): BuiltEmail {
  const lang = L(d.lang || 'fr');
  const clubNeedsStripe = d.clubNeedsStripe !== false;
  const ext = d.externalAgreement ?? null;
  const v3 = ext && d.clubHandles ? d.clubHandles : null;
  const clubGets = !!ext && ext.clubCollects.tickets && ext.clubCollects.tables;
  const subject = d.eventTitle
    ? p(lang, { en: `${d.organizerName} invites you: ${d.eventTitle}`, fr: `${d.organizerName} vous invite : ${d.eventTitle}`, es: `${d.organizerName} os invita: ${d.eventTitle}` })
    : p(lang, { en: `${d.organizerName} wants to host a night at ${d.clubName}`, fr: `${d.organizerName} veut organiser une soirée chez ${d.clubName}`, es: `${d.organizerName} quiere organizar una noche en ${d.clubName}` });
  const preheader = v3
    ? (d.eventDateLabel ?? p(lang, { en: 'A night together on Yuno', fr: 'Une soirée ensemble sur Yuno', es: 'Una noche juntos en Yuno' }))
    : d.eventDateLabel
    ? p(lang, { en: `${d.eventDateLabel} · terms and contract inside`, fr: `${d.eventDateLabel} · conditions et contrat à l'intérieur`, es: `${d.eventDateLabel} · condiciones y contrato dentro` })
    : p(lang, { en: 'Terms and contract inside', fr: "Conditions et contrat à l'intérieur", es: 'Condiciones y contrato dentro' });
  const hello = d.contactFirstName
    ? p(lang, { en: `Hi ${d.contactFirstName},`, fr: `Bonjour ${d.contactFirstName},`, es: `Hola ${d.contactFirstName},` })
    : p(lang, { en: 'Hello,', fr: 'Bonjour,', es: 'Hola,' });
  const intro = p(lang, {
    en: `${hello} <strong style="color:${C.white}">${d.organizerName}</strong> would like to host ${d.eventTitle ? `<strong style="color:${C.white}">${d.eventTitle}</strong>` : 'a night'} at <strong style="color:${C.white}">${d.clubName}</strong> and proposes to run it on Yuno.`,
    fr: `${hello} <strong style="color:${C.white}">${d.organizerName}</strong> souhaite organiser ${d.eventTitle ? `<strong style="color:${C.white}">${d.eventTitle}</strong>` : 'une soirée'} chez <strong style="color:${C.white}">${d.clubName}</strong> et vous propose de la gérer sur Yuno.`,
    es: `${hello} <strong style="color:${C.white}">${d.organizerName}</strong> quiere organizar ${d.eventTitle ? `<strong style="color:${C.white}">${d.eventTitle}</strong>` : 'una noche'} en <strong style="color:${C.white}">${d.clubName}</strong> y os propone gestionarla en Yuno.`,
  });
  const what = v3 ? p(lang, {
    en: `Yuno is the tool clubs and organizers share for one night: tickets and VIP tables sold online, every sale visible to both of you. Free for this collaboration.`,
    fr: `Yuno est l'outil que le club et l'organisateur partagent pour une soirée : billets et tables VIP vendus en ligne, chaque vente visible par vous deux. Gratuit pour cette collaboration.`,
    es: `Yuno es la herramienta que el club y el organizador comparten para una noche: entradas y mesas VIP vendidas online, cada venta visible para los dos. Gratis para esta colaboración.`,
  }) : ext ? p(lang, {
    en: `Yuno is the tool clubs and organizers share for one night: tickets and VIP tables sold online, each party collecting what it sells. Free for this collaboration.`,
    fr: `Yuno est l'outil que le club et l'organisateur partagent pour une soirée : billets et tables VIP vendus en ligne, chacun encaissant ce qu'il vend. Gratuit pour cette collaboration.`,
    es: `Yuno es la herramienta que el club y el organizador comparten para una noche: entradas y mesas VIP vendidas online, cada uno cobrando lo que vende. Gratis para esta colaboración.`,
  }) : p(lang, {
    en: `Yuno is the tool clubs and organizers share for one night: tickets, VIP tables and bar orders sold online, a revenue-split contract signed by both, and every euro tracked until the last payout. Free for this collaboration.`,
    fr: `Yuno est l'outil que le club et l'organisateur partagent pour une soirée : billets, tables VIP et commandes au bar vendus en ligne, un contrat de répartition signé par les deux, et chaque euro suivi jusqu'au dernier virement. Gratuit pour cette collaboration.`,
    es: `Yuno es la herramienta que el club y el organizador comparten para una noche: entradas, mesas VIP y pedidos de barra vendidos online, un contrato de reparto firmado por ambos y cada euro seguido hasta la última transferencia. Gratis para esta colaboración.`,
  });
  const clubWhat = ext
    ? (ext.clubCollects.tables && ext.clubCollects.tickets
      ? { en: 'the tickets and the tables', fr: 'les billets et les tables', es: 'las entradas y las mesas' }
      : ext.clubCollects.tables
        ? { en: 'the tables', fr: 'les tables', es: 'las mesas' }
        : ext.clubCollects.tickets
          ? { en: 'the tickets', fr: 'les billets', es: 'las entradas' }
          : null)
    : null;
  const next = v3
    ? (clubGets
      ? p(lang, {
        en: 'Two steps: create your club account (2 minutes), then connect your bank account (Stripe): online sales open as soon as it is done. Nothing to sign.',
        fr: 'Deux étapes : créer le compte de votre club (2 minutes), puis relier votre compte bancaire (Stripe) : la vente en ligne ouvre dès que c’est fait. Rien à signer.',
        es: 'Dos pasos: crear la cuenta de vuestro club (2 minutos) y conectar vuestra cuenta bancaria (Stripe): la venta online se abre en cuanto esté hecho. Nada que firmar.',
      })
      : p(lang, {
        en: 'One step: create your club account (2 minutes). Nothing to sign, nothing to connect: you land straight on the night.',
        fr: 'Une étape : créer le compte de votre club (2 minutes). Rien à signer, rien à relier : vous arrivez directement sur la soirée.',
        es: 'Un paso: crear la cuenta de vuestro club (2 minutos). Nada que firmar ni conectar: llegáis directamente a la noche.',
      }))
    : ext
    ? (clubWhat
      ? p(lang, {
        en: `Two steps: create your club account (2 minutes), then check the night. Nothing to sign: sales are already open. You collect ${clubWhat.en}. Stripe is only needed to collect deposits online, not for tables paid on site.`,
        fr: `Deux étapes : créer le compte de votre club (2 minutes), puis vérifier la soirée. Rien à signer : la vente est déjà ouverte. Vous encaissez ${clubWhat.fr}. Stripe ne sert que pour encaisser des acomptes en ligne, pas pour des tables réglées sur place.`,
        es: `Dos pasos: crear la cuenta de vuestro club (2 minutos) y revisar la noche. Nada que firmar: la venta ya está abierta. Cobráis ${clubWhat.es}. Stripe solo hace falta para cobrar anticipos online, no para mesas pagadas en el local.`,
      })
      : p(lang, {
        en: 'Two steps: create your club account (2 minutes), then check the night. Nothing to sign: sales are already open, and the organizer collects them. No Stripe needed.',
        fr: "Deux étapes : créer le compte de votre club (2 minutes), puis vérifier la soirée. Rien à signer : la vente est déjà ouverte et l'organisateur l'encaisse. Pas besoin de Stripe.",
        es: 'Dos pasos: crear la cuenta de vuestro club (2 minutos) y revisar la noche. Nada que firmar: la venta ya está abierta y la cobra el organizador. Sin Stripe.',
      }))
    : clubNeedsStripe
    ? p(lang, {
      en: 'Three steps: create your club account (2 minutes), read and sign the contract, connect Stripe to get paid. Nothing sells before you sign.',
      fr: 'Trois étapes : créer le compte de votre club (2 minutes), lire et signer le contrat, connecter Stripe pour être payé. Rien ne se vend avant votre signature.',
      es: 'Tres pasos: crear la cuenta de vuestro club (2 minutos), leer y firmar el contrato, conectar Stripe para cobrar. Nada se vende antes de vuestra firma.',
    })
    : p(lang, {
      en: 'Two steps: create your club account (2 minutes), read and sign the contract. No Stripe needed: the organizer collects the sales and transfers your share after the night, tracked by Yuno. Nothing sells before you sign.',
      fr: "Deux étapes : créer le compte de votre club (2 minutes), lire et signer le contrat. Pas besoin de Stripe : l'organisateur encaisse les ventes et vous vire votre part après la soirée, suivi par Yuno. Rien ne se vend avant votre signature.",
      es: 'Dos pasos: crear la cuenta de vuestro club (2 minutos), leer y firmar el contrato. Sin Stripe: el organizador cobra las ventas y os transfiere vuestra parte tras la noche, con seguimiento de Yuno. Nada se vende antes de vuestra firma.',
    });
  const rows: Array<{ k: string; v: string }> = [
    { k: p(lang, { en: 'Organizer', fr: 'Organisateur', es: 'Organizador' }), v: d.organizerName },
  ];
  if (d.eventTitle) rows.push({ k: lbl(lang, 'event'), v: d.eventTitle });
  if (d.eventDateLabel) rows.push({ k: p(lang, { en: 'Date', fr: 'Date', es: 'Fecha' }), v: d.eventDateLabel });
  if (v3) {
    const handles = [
      v3.operations ? p(lang, { en: 'Operations: tickets, VIP tables, door', fr: 'Les opérations : billets, tables VIP, porte', es: 'Las operaciones: entradas, mesas VIP, puerta' }) : null,
      v3.promotion ? p(lang, { en: 'Promotion: page, poster, line-up, promoters', fr: 'La promotion : page, affiche, line-up, promoteurs', es: 'La promoción: página, cartel, line-up, promotores' }) : null,
    ].filter(Boolean) as string[];
    rows.push({ k: p(lang, { en: 'You handle', fr: 'Vous gérez', es: 'Gestionáis' }), v: handles.length ? handles.join(' · ') : p(lang, { en: 'You follow the night', fr: 'Vous suivez la soirée', es: 'Seguís la noche' }) });
    rows.push({ k: p(lang, { en: 'Money', fr: "L'argent", es: 'El dinero' }), v: clubGets
      ? p(lang, { en: `You receive it. ${d.organizerName} sees every sale and all revenue.`, fr: `Vous le recevez. ${d.organizerName} voit toutes les ventes et les revenus.`, es: `Lo recibís vosotros. ${d.organizerName} ve todas las ventas e ingresos.` })
      : p(lang, { en: `${d.organizerName} receives it. You see every sale and all revenue.`, fr: `${d.organizerName} le reçoit. Vous voyez toutes les ventes et les revenus.`, es: `${d.organizerName} lo recibe. Veis todas las ventas e ingresos.` }) });
  } else if (d.termsSummary) rows.push({ k: p(lang, { en: 'Proposed terms', fr: 'Conditions proposées', es: 'Condiciones propuestas' }), v: d.termsSummary });
  if (d.expiresLabel) rows.push({ k: lbl(lang, 'validUntil'), v: d.expiresLabel });
  const html = shell({
    title: subject,
    preheader,
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Collaboration invitation', fr: 'Invitation à collaborer', es: 'Invitación a colaborar' })) + `<div style="height:16px"></div>` +
        title(d.eventTitle || p(lang, { en: 'A night together', fr: 'Une soirée ensemble', es: 'Una noche juntos' }), 30) + `<div style="height:16px"></div>` +
        body(intro) + `<div style="height:14px"></div>` + body(what, C.gray2), { border: false }),
      ...(d.message ? [section(body(`<em>« ${esc(d.message)} »</em>`, C.gray2), { padTop: 0 })] : []),
      section(infoRows(rows)),
      section(body(next, C.gray2) + `<div style="height:22px"></div>` + ctaPill(p(lang, { en: 'See the invitation', fr: "Voir l'invitation", es: 'Ver la invitación' }), d.acceptUrl), { border: false }),
      footer({ lang, reason: p(lang, { en: `${d.organizerName} invited your club on Yuno`, fr: `${d.organizerName} a invité votre club sur Yuno`, es: `${d.organizerName} invitó a vuestro club en Yuno` }) }),
    ].join(''),
  });
  return { subject, preheader, html };
}

// ── 12a-bis. Invitation d'un ORGANISATEUR par un club (collab) ───────────────
// Miroir de 12a dans l'autre sens : le club propose une soirée et ses
// conditions ; le contrat s'ouvre pré-signé par le club à l'acceptation.
export function buildOrganizerCollabInvitation(d: {
  lang?: Lang;
  clubName: string;
  organizerName?: string | null;
  contactFirstName?: string | null;
  eventTitle?: string | null;
  eventDateLabel?: string | null;
  termsSummary?: string | null;
  message?: string | null;
  acceptUrl: string;
  expiresLabel?: string | null;
  /** Faux quand le contrat est réglé par virement et que le CLUB encaisse. */
  organizerNeedsStripe?: boolean;
}): BuiltEmail {
  const lang = L(d.lang || 'fr');
  const needsStripe = d.organizerNeedsStripe !== false;
  const subject = d.eventTitle
    ? p(lang, { en: `${d.clubName} invites you: ${d.eventTitle}`, fr: `${d.clubName} vous invite : ${d.eventTitle}`, es: `${d.clubName} te invita: ${d.eventTitle}` })
    : p(lang, { en: `${d.clubName} wants to host your nights`, fr: `${d.clubName} veut accueillir vos soirées`, es: `${d.clubName} quiere acoger tus noches` });
  const preheader = d.eventDateLabel
    ? p(lang, { en: `${d.eventDateLabel} · terms and contract inside`, fr: `${d.eventDateLabel} · conditions et contrat à l'intérieur`, es: `${d.eventDateLabel} · condiciones y contrato dentro` })
    : p(lang, { en: 'Terms and contract inside', fr: "Conditions et contrat à l'intérieur", es: 'Condiciones y contrato dentro' });
  const hello = d.contactFirstName
    ? p(lang, { en: `Hi ${esc(d.contactFirstName)},`, fr: `Bonjour ${esc(d.contactFirstName)},`, es: `Hola ${esc(d.contactFirstName)},` })
    : p(lang, { en: 'Hello,', fr: 'Bonjour,', es: 'Hola,' });
  const ev = d.eventTitle ? `<strong style="color:${C.white}">${esc(d.eventTitle)}</strong>` : '';
  const intro = p(lang, {
    en: `${hello} <strong style="color:${C.white}">${esc(d.clubName)}</strong> would like to ${ev ? `host ${ev} with you` : 'host your nights'} and proposes to run it on Yuno.`,
    fr: `${hello} <strong style="color:${C.white}">${esc(d.clubName)}</strong> souhaite ${ev ? `organiser ${ev} avec vous` : 'accueillir vos soirées'} et vous propose de la gérer sur Yuno.`,
    es: `${hello} <strong style="color:${C.white}">${esc(d.clubName)}</strong> quiere ${ev ? `organizar ${ev} contigo` : 'acoger tus noches'} y te propone gestionarlo en Yuno.`,
  });
  const what = p(lang, {
    en: 'Yuno is the tool clubs and organizers share for one night: tickets, VIP tables and guest list sold online, a revenue-split contract signed by both, and every euro tracked until the last payout. Free for the organizer.',
    fr: "Yuno est l'outil que le club et l'organisateur partagent pour une soirée : billets, tables VIP et guest list vendus en ligne, un contrat de répartition signé par les deux, et chaque euro suivi jusqu'au dernier virement. Gratuit pour l'organisateur.",
    es: 'Yuno es la herramienta que el club y el organizador comparten para una noche: entradas, mesas VIP y guest list vendidas online, un contrato de reparto firmado por ambos y cada euro seguido hasta la última transferencia. Gratis para el organizador.',
  });
  const next = needsStripe
    ? p(lang, {
      en: 'Create your organizer account (2 minutes) with this email address, read and sign the contract, then connect Stripe to get paid. Nothing sells before you sign.',
      fr: "Créez votre compte organisateur (2 minutes) avec cette adresse email, lisez et signez le contrat, puis connectez Stripe pour être payé. Rien ne se vend avant votre signature.",
      es: 'Crea tu cuenta de organizador (2 minutos) con esta dirección de email, lee y firma el contrato y conecta Stripe para cobrar. Nada se vende antes de tu firma.',
    })
    : p(lang, {
      en: 'Create your organizer account (2 minutes) with this email address, then read and sign the contract. No Stripe needed: the club collects the sales and transfers your share after the night, tracked by Yuno.',
      fr: "Créez votre compte organisateur (2 minutes) avec cette adresse email, puis lisez et signez le contrat. Pas besoin de Stripe : le club encaisse les ventes et vous vire votre part après la soirée, suivi par Yuno.",
      es: 'Crea tu cuenta de organizador (2 minutos) con esta dirección de email y luego lee y firma el contrato. Sin Stripe: el club cobra las ventas y te transfiere tu parte tras la noche, con seguimiento de Yuno.',
    });
  const rows: Array<{ k: string; v: string }> = [{ k: 'Club', v: d.clubName }];
  if (d.eventTitle) rows.push({ k: lbl(lang, 'event'), v: d.eventTitle });
  if (d.eventDateLabel) rows.push({ k: p(lang, { en: 'Date', fr: 'Date', es: 'Fecha' }), v: d.eventDateLabel });
  if (d.termsSummary) rows.push({ k: p(lang, { en: 'Proposed terms', fr: 'Conditions proposées', es: 'Condiciones propuestas' }), v: d.termsSummary });
  if (d.expiresLabel) rows.push({ k: lbl(lang, 'validUntil'), v: d.expiresLabel });
  const html = shell({
    title: subject,
    preheader,
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Collaboration invitation', fr: 'Invitation à collaborer', es: 'Invitación a colaborar' })) + `<div style="height:16px"></div>` +
        title(d.eventTitle || p(lang, { en: 'A night together', fr: 'Une soirée ensemble', es: 'Una noche juntos' }), 30) + `<div style="height:16px"></div>` +
        body(intro) + `<div style="height:14px"></div>` + body(what, C.gray2), { border: false }),
      ...(d.message ? [section(body(`<em>« ${esc(d.message)} »</em>`, C.gray2), { padTop: 0 })] : []),
      section(infoRows(rows)),
      section(body(next, C.gray2) + `<div style="height:22px"></div>` + ctaPill(p(lang, { en: 'See the invitation', fr: "Voir l'invitation", es: 'Ver la invitación' }), d.acceptUrl), { border: false }),
      footer({ lang, reason: p(lang, { en: `${d.clubName} invited you on Yuno`, fr: `${d.clubName} vous a invité sur Yuno`, es: `${d.clubName} te invitó en Yuno` }) }),
    ].join(''),
  });
  return { subject, preheader, html };
}

// ── 12a-ter. Invitation à CO-ORGANISER une soirée (structure sans compte) ─────
// Un club ou un organisateur invite une structure à rejoindre sa soirée comme
// co-hôte. Pas de Stripe à connecter : l'argent entre plusieurs parties suit
// l'accord de co-organisation, le décompte et des virements suivis par Yuno.
export function buildCoorgInvitation(d: {
  lang?: Lang;
  inviterName: string;
  eventTitle: string;
  eventDateLabel?: string | null;
  venueName?: string | null;
  access: 'editor' | 'viewer';
  /** Invité à ORGANISER la soirée avec le club qui la mène (devient l'organisateur de la soirée). */
  principal?: boolean;
  message?: string | null;
  acceptUrl: string;
  expiresLabel?: string | null;
}): BuiltEmail {
  const lang = L(d.lang || 'fr');
  const subject = d.principal
    ? p(lang, {
      en: `${d.inviterName} invites you to run ${d.eventTitle} together`,
      fr: `${d.inviterName} vous invite à organiser ${d.eventTitle} ensemble`,
      es: `${d.inviterName} te invita a organizar ${d.eventTitle} juntos`,
    })
    : p(lang, {
      en: `${d.inviterName} invites you to co-organize ${d.eventTitle}`,
      fr: `${d.inviterName} vous invite à co-organiser ${d.eventTitle}`,
      es: `${d.inviterName} te invita a coorganizar ${d.eventTitle}`,
    });
  const preheader = d.eventDateLabel ?? p(lang, { en: 'Co-organization on Yuno', fr: 'Co-organisation sur Yuno', es: 'Coorganización en Yuno' });
  const intro = d.principal ? p(lang, {
    en: `<strong style="color:${C.white}">${esc(d.inviterName)}</strong> invites you to run <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> with them on Yuno: you become the event's organizer, with your own sales link, and the money follows the terms they proposed.`,
    fr: `<strong style="color:${C.white}">${esc(d.inviterName)}</strong> vous invite à organiser <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> avec lui sur Yuno : vous devenez l'organisateur de la soirée, avec votre propre lien de vente, et l'argent suit les conditions qu'il vous propose.`,
    es: `<strong style="color:${C.white}">${esc(d.inviterName)}</strong> te invita a organizar <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> con él en Yuno: te conviertes en el organizador de la noche, con tu propio enlace de venta, y el dinero sigue las condiciones que te propone.`,
  }) : p(lang, {
    en: `<strong style="color:${C.white}">${esc(d.inviterName)}</strong> invites you to co-organize <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> on Yuno: the night appears in your space, you share your own sales link, and the money is split by an agreement you all approve.`,
    fr: `<strong style="color:${C.white}">${esc(d.inviterName)}</strong> vous invite à co-organiser <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> sur Yuno : la soirée apparaît dans votre espace, vous partagez votre propre lien de vente, et l'argent se répartit selon un accord validé par tous.`,
    es: `<strong style="color:${C.white}">${esc(d.inviterName)}</strong> te invita a coorganizar <strong style="color:${C.white}">${esc(d.eventTitle)}</strong> en Yuno: la noche aparece en tu espacio, compartes tu propio enlace de venta y el dinero se reparte según un acuerdo aprobado por todos.`,
  });
  const next = p(lang, {
    en: 'Create your free account (2 minutes) with this email address and accept. No Stripe account needed: Yuno computes the statement after the night and tracks each transfer.',
    fr: "Créez votre compte gratuit (2 minutes) avec cette adresse email et acceptez. Aucun compte Stripe exigé : Yuno calcule le décompte après la soirée et suit chaque virement.",
    es: 'Crea tu cuenta gratuita (2 minutos) con esta dirección de email y acepta. No se necesita cuenta de Stripe: Yuno calcula la liquidación tras la noche y sigue cada transferencia.',
  });
  const rows: Array<{ k: string; v: string }> = [
    { k: p(lang, { en: 'Invited by', fr: 'Invité par', es: 'Invitado por' }), v: d.inviterName },
    { k: lbl(lang, 'event'), v: d.eventTitle },
  ];
  if (d.eventDateLabel) rows.push({ k: p(lang, { en: 'Date', fr: 'Date', es: 'Fecha' }), v: d.eventDateLabel });
  if (d.venueName) rows.push({ k: 'Club', v: d.venueName });
  rows.push({
    k: p(lang, { en: 'Role', fr: 'Rôle', es: 'Rol' }),
    v: d.principal
      ? p(lang, { en: 'Event organizer', fr: 'Organisateur de la soirée', es: 'Organizador de la noche' })
      : d.access === 'editor'
        ? p(lang, { en: 'Co-manager', fr: 'Co-gestion', es: 'Cogestión' })
        : p(lang, { en: 'Partner', fr: 'Partenaire', es: 'Socio' }),
  });
  if (d.expiresLabel) rows.push({ k: lbl(lang, 'validUntil'), v: d.expiresLabel });
  const html = shell({
    title: subject,
    preheader,
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Co-organization', fr: 'Co-organisation', es: 'Coorganización' })) + `<div style="height:16px"></div>` +
        title(d.eventTitle, 30) + `<div style="height:16px"></div>` + body(intro), { border: false }),
      ...(d.message ? [section(body(`<em>« ${esc(d.message)} »</em>`, C.gray2), { padTop: 0 })] : []),
      section(infoRows(rows)),
      section(body(next, C.gray2) + `<div style="height:22px"></div>` + ctaPill(p(lang, { en: 'See the invitation', fr: "Voir l'invitation", es: 'Ver la invitación' }), d.acceptUrl), { border: false }),
      footer({ lang, reason: p(lang, { en: `${d.inviterName} invited you on Yuno`, fr: `${d.inviterName} vous a invité sur Yuno`, es: `${d.inviterName} te invitó en Yuno` }) }),
    ].join(''),
  });
  return { subject, preheader, html };
}

// ── 12b. Invitation promoteur d'agence — récap multi-clubs ────────────────────
// UNE invitation, UN email, UN lien : le promoteur voit d'un coup d'œil tous
// les clubs sur lesquels l'agence le connecte (Yuno + externes) et ce qu'il
// touche par vente. Le lien accepte tout le lot d'un geste.
export function buildAgencyPromoterRecap(d: {
  lang?: Lang;
  agencyName: string;
  /** Clubs Yuno sous contrat : nom + rémunération lisible (ex. « Billets 10 € · Tables 5 % »). */
  yunoClubs: Array<{ name: string; commission: string }>;
  /** Périmètre externe lisible (ex. « Tous les clubs » ou « Le Bonsaï, Silencio ») — absent si non concerné. */
  externalLabel?: string;
  acceptUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const subject = p(lang, {
    en: `${d.agencyName} brings you on board`,
    fr: `${d.agencyName} te connecte à ses clubs`,
    es: `${d.agencyName} te conecta a sus clubs`,
  });
  const rows = [
    ...d.yunoClubs.map(c => ({ k: c.name, v: c.commission })),
    ...(d.externalLabel
      ? [{ k: p(lang, { en: 'External clubs', fr: 'Clubs externes', es: 'Clubs externos' }), v: d.externalLabel }]
      : []),
  ];
  const html = shell({
    title: subject,
    preheader: p(lang, {
      en: `${rows.length} club${rows.length > 1 ? 's' : ''} — one link to activate everything`,
      fr: `${rows.length} club${rows.length > 1 ? 's' : ''} — un seul lien pour tout activer`,
      es: `${rows.length} club${rows.length > 1 ? 's' : ''} — un solo enlace para activarlo todo`,
    }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Invitation', fr: 'Invitation', es: 'Invitación' })) + `<div style="height:16px"></div>` +
        title(p(lang, { en: `Join ${d.agencyName}`, fr: `Rejoins ${d.agencyName}`, es: `Únete a ${d.agencyName}` }), 30) + `<div style="height:16px"></div>` +
        body(p(lang, {
          en: `<strong style="color:${C.white}">${d.agencyName}</strong> invites you as <strong style="color:${C.white}">promoter</strong>. Here is everything the agency connects you to — one link activates it all.`,
          fr: `<strong style="color:${C.white}">${d.agencyName}</strong> t'invite comme <strong style="color:${C.white}">promoteur</strong>. Voici tout ce que l'agence te connecte — un seul lien active l'ensemble.`,
          es: `<strong style="color:${C.white}">${d.agencyName}</strong> te invita como <strong style="color:${C.white}">promotor</strong>. Esto es todo lo que la agencia te conecta — un solo enlace lo activa todo.`,
        })), { border: false }),
      ...(rows.length > 0 ? [section(infoRows(rows))] : []),
      section(ctaPill(p(lang, { en: 'Activate my access', fr: 'Activer mon accès', es: 'Activar mi acceso' }), d.acceptUrl), { border: false }),
      footer({ lang, reason: p(lang, {
        en: `${d.agencyName} invited you on Yuno`,
        fr: `${d.agencyName} t'a invité sur Yuno`,
        es: `${d.agencyName} te invitó en Yuno`,
      }) }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 13. Création de mot de passe (accept-*) ───────────────────────────────────
export function buildPasswordSetup(d: {
  lang?: Lang; orgName?: string; roleLabel?: string; setupUrl: string;
  /** Poste de staff de nuit : rappelle d'installer Yuno Pro après le mot de passe. */
  staffRole?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const subject = p(lang, { en: 'Set your Yuno password', fr: 'Crée ton mot de passe Yuno', es: 'Crea tu contraseña Yuno' });
  const html = shell({
    title: subject,
    preheader: p(lang, { en: 'One step to access your account.', fr: 'Une étape pour accéder à ton compte.', es: 'Un paso para acceder a tu cuenta.' }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Almost there', fr: 'Dernière étape', es: 'Casi listo' })) + `<div style="height:16px"></div>` +
        title(p(lang, { en: 'set your password', fr: 'crée ton mot de passe', es: 'crea tu contraseña' }), 28) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `Your access${d.orgName ? ` to <strong style="color:${C.white}">${d.orgName}</strong>` : ''} is ready. Set a password to log in${d.roleLabel ? ` as ${d.roleLabel}` : ''}.`,
          fr: `Ton accès${d.orgName ? ` à <strong style="color:${C.white}">${d.orgName}</strong>` : ''} est prêt. Crée un mot de passe pour te connecter${d.roleLabel ? ` en tant que ${d.roleLabel}` : ''}.`,
          es: `Tu acceso${d.orgName ? ` a <strong style="color:${C.white}">${d.orgName}</strong>` : ''} está listo. Crea una contraseña para entrar${d.roleLabel ? ` como ${d.roleLabel}` : ''}.`,
        })), { border: false }),
      section(ctaPill(p(lang, { en: 'Set my password', fr: 'Créer mon mot de passe', es: 'Crear mi contraseña' }), d.setupUrl), { border: false }),
      ...(d.staffRole && staffWorksInProApp(d.staffRole) ? [proAppSection(lang, d.staffRole)] : []),
      footer({ lang }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 13b. Lien sécurisé générique (email-change, reset PIN par lien, recovery) ──
// Copie déjà localisée par l'appelant (title/message/ctaLabel) ; lang sert au chrome.
export function buildSecureLink(d: {
  lang?: Lang; title: string; message: string; ctaLabel: string; ctaUrl: string; footnote?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const html = shell({
    title: d.title,
    preheader: d.message.replace(/<[^>]+>/g, '').slice(0, 90),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Security', fr: 'Sécurité', es: 'Seguridad' })) + `<div style="height:16px"></div>` +
        title(d.title, 26) + `<div style="height:14px"></div>` + body(d.message), { border: false }),
      section(ctaPill(d.ctaLabel, d.ctaUrl), { border: false, padTop: 4 }),
      ...(d.footnote ? [section(body(d.footnote, C.gray2), { border: false, padTop: 4 })] : []),
      footer({ lang }),
    ].join(''),
  });
  return { subject: d.title, preheader: '', html };
}

// ── 14. Code de vérification (OTP / reset PIN / MFA / recovery) — SÉCURITÉ ─────
export function buildOtp(d: {
  lang?: Lang; code: string; purposeLabel?: string; expiresMin?: number; context?: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const purpose = d.purposeLabel || p(lang, { en: 'Your verification code', fr: 'Ton code de vérification', es: 'Tu código de verificación' });
  const exp = d.expiresMin || 10;
  const subject = p(lang, { en: `Your Yuno code: ${d.code}`, fr: `Ton code Yuno : ${d.code}`, es: `Tu código Yuno: ${d.code}` });
  const html = shell({
    title: p(lang, { en: 'Your Yuno code', fr: 'Ton code Yuno', es: 'Tu código Yuno' }),
    preheader: p(lang, { en: `${d.code} — expires in ${exp} min. Never share it.`, fr: `${d.code} — expire dans ${exp} min. Ne le partage jamais.`, es: `${d.code} — caduca en ${exp} min. No lo compartas.` }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Security', fr: 'Sécurité', es: 'Seguridad' })) + `<div style="height:16px"></div>` +
        title(purpose, 28) + `<div style="height:14px"></div>` +
        body(`${d.context ? esc_inline(d.context) + ' ' : ''}${p(lang, { en: `It expires in <strong style="color:${C.white}">${exp} minutes</strong>.`, fr: `Il expire dans <strong style="color:${C.white}">${exp} minutes</strong>.`, es: `Caduca en <strong style="color:${C.white}">${exp} minutos</strong>.` })}`), { border: false }),
      section(codeBlock(d.code, p(lang, { en: 'Your code', fr: 'Ton code', es: 'Tu código' })), { border: false, padTop: 4 }),
      section(body(p(lang, {
        en: `Didn't request this? Ignore this email, your account is safe. <strong style="color:${C.white}">Never share this code.</strong>`,
        fr: `Tu n'es pas à l'origine de cette demande ? Ignore cet email, ton compte reste sûr. <strong style="color:${C.white}">Ne partage jamais ce code.</strong>`,
        es: `¿No lo solicitaste? Ignora este correo, tu cuenta está segura. <strong style="color:${C.white}">No compartas nunca este código.</strong>`,
      }), C.gray2), { border: false, padTop: 4 }),
      footer({ lang }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}
function esc_inline(s: string): string { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// ── 15. Place dispo / billets ouverts (waitlist — opérationnel) ───────────────
export function buildWaitlistOpen(d: {
  lang?: Lang; eventTitle: string; venueName: string; posterUrl?: string; meta: string; url: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const subject = p(lang, { en: `A spot opened — ${d.eventTitle}`, fr: `Une place s'est libérée — ${d.eventTitle}`, es: `Se liberó un lugar — ${d.eventTitle}` });
  const html = shell({
    title: subject,
    preheader: `${d.meta} · ${d.venueName}`,
    body: [
      brandBar(),
      poster(d.posterUrl || '', d.eventTitle),
      section(ruleLabel(p(lang, { en: 'Waitlist', fr: 'Liste d\'attente', es: 'Lista de espera' })) + `<div style="height:14px"></div>` +
        title(p(lang, { en: "you're in", fr: 'à toi de jouer', es: 'es tu turno' }), 30) + `<div style="height:14px"></div>` +
        body(p(lang, { en: `Tickets just opened for <strong style="color:${C.white}">${d.eventTitle}</strong>. You're on the waitlist — grab yours before they're gone.`, fr: `Les billets viennent de s'ouvrir pour <strong style="color:${C.white}">${d.eventTitle}</strong>. Tu es sur la liste d'attente — prends le tien avant qu'il parte.`, es: `Las entradas se acaban de abrir para <strong style="color:${C.white}">${d.eventTitle}</strong>. Estás en la lista de espera — consigue la tuya antes de que se agoten.` }))),
      section(`${mono(d.meta, C.gray2)}<div style="height:18px"></div>${ctaPill(p(lang, { en: 'Get my ticket', fr: 'Prendre ma place', es: 'Conseguir mi entrada' }), d.url)}`, { border: false }),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: d.meta, html };
}

// ── 16. Proposition de co-production (split, organizers) ──────────────────────
export function buildSplitProposal(d: {
  lang?: Lang; fromOrg: string; eventTitle: string; terms?: Array<{ k: string; v: string }>; reviewUrl: string;
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const subject = p(lang, { en: `Co-pro proposal — ${d.eventTitle}`, fr: `Proposition de co-prod — ${d.eventTitle}`, es: `Propuesta de coproducción — ${d.eventTitle}` });
  const html = shell({
    title: subject,
    preheader: p(lang, { en: `${d.fromOrg} wants to team up.`, fr: `${d.fromOrg} veut s'associer.`, es: `${d.fromOrg} quiere asociarse.` }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Co-production', fr: 'Co-production', es: 'Coproducción' })) + `<div style="height:16px"></div>` +
        title(p(lang, { en: 'let\'s team up', fr: 'on s\'associe ?', es: '¿nos asociamos?' }), 28) + `<div style="height:14px"></div>` +
        body(p(lang, { en: `<strong style="color:${C.white}">${d.fromOrg}</strong> proposes a co-production on <strong style="color:${C.white}">${d.eventTitle}</strong>. Review the terms and respond.`, fr: `<strong style="color:${C.white}">${d.fromOrg}</strong> te propose une co-production sur <strong style="color:${C.white}">${d.eventTitle}</strong>. Étudie les termes et réponds.`, es: `<strong style="color:${C.white}">${d.fromOrg}</strong> te propone una coproducción en <strong style="color:${C.white}">${d.eventTitle}</strong>. Revisa los términos y responde.` })), { border: !!d.terms }),
      ...(d.terms && d.terms.length ? [section(infoRows(d.terms))] : []),
      section(ctaPill(p(lang, { en: 'Review the proposal', fr: 'Étudier la proposition', es: 'Revisar la propuesta' }), d.reviewUrl), { border: false }),
      footer({ lang }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── 17. Remboursement (owner-refund / staff-cancel) ──────────────────────────
export function buildRefund(d: {
  lang?: Lang; firstName?: string; eventTitle?: string; venueName: string; amount: string; reference?: string; reason?: string;
  /** Avoir émis pour ce remboursement (D15) : numéro et lien public du PDF. */
  creditNote?: { number: string; url: string };
}): BuiltEmail {
  const lang = L(d.lang || 'en');
  const hi = d.firstName ? `${d.firstName}, ` : '';
  const subject = p(lang, { en: `Refund issued — ${d.amount}`, fr: `Remboursement effectué — ${d.amount}`, es: `Reembolso emitido — ${d.amount}` });
  const html = shell({
    title: subject,
    preheader: p(lang, { en: `${d.amount} is on its way back to you.`, fr: `${d.amount} repart vers ton compte.`, es: `${d.amount} vuelve a tu cuenta.` }),
    body: [
      brandBar(),
      section(ruleLabel(p(lang, { en: 'Refund', fr: 'Remboursement', es: 'Reembolso' })) + `<div style="height:14px"></div>` +
        title(p(lang, { en: 'refund issued', fr: 'remboursement effectué', es: 'reembolso emitido' }), 28) + `<div style="height:14px"></div>` +
        body(p(lang, {
          en: `${hi}we've refunded <strong style="color:${C.white}">${d.amount}</strong>${d.eventTitle ? ` for ${d.eventTitle}` : ''}. It lands back on your card within 5–10 business days.${d.reason ? ` Reason: ${d.reason}.` : ''}`,
          fr: `${hi}nous t'avons remboursé <strong style="color:${C.white}">${d.amount}</strong>${d.eventTitle ? ` pour ${d.eventTitle}` : ''}. Le montant revient sur ta carte sous 5 à 10 jours ouvrés.${d.reason ? ` Motif : ${d.reason}.` : ''}`,
          es: `${hi}te hemos reembolsado <strong style="color:${C.white}">${d.amount}</strong>${d.eventTitle ? ` por ${d.eventTitle}` : ''}. Vuelve a tu tarjeta en 5–10 días hábiles.${d.reason ? ` Motivo: ${d.reason}.` : ''}`,
        })), { border: true }),
      section(infoRows([
        { k: lbl(lang, 'amount'), v: d.amount },
        ...(d.eventTitle ? [{ k: lbl(lang, 'event'), v: d.eventTitle }] : []),
        ...(d.reference ? [{ k: lbl(lang, 'reference'), v: d.reference }] : []),
        ...(d.creditNote ? [{ k: p(lang, { en: 'Credit note', fr: 'Avoir', es: 'Abono' }), v: d.creditNote.number }] : []),
      ]), { border: false }),
      ...(d.creditNote ? [section(ctaPill(p(lang, { en: 'Download my credit note', fr: 'Télécharger mon avoir', es: 'Descargar mi abono' }), d.creditNote.url), { border: false })] : []),
      footer({ lang, venueName: d.venueName }),
    ].join(''),
  });
  return { subject, preheader: '', html };
}

// ── Données mock pour les previews (rendu FR) ─────────────────────────────────
const POSTER = 'https://fulawxvdlwtdlpkycixe.supabase.co/storage/v1/object/public/event-images/events/1781542670364-poster.jpg';
export const PREVIEW_SAMPLES: Record<string, () => BuiltEmail> = {
  ticket: () => buildTicketConfirmation({ lang: 'fr', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, day: '22', month: 'Juin 2026', openTime: '18:00', city: 'Paris', ticketType: 'Early Round — All Night Long', ticketDescription: 'Entry at any time during the event. Includes one free drink, redeemable before 2:00 AM.', price: '18,00 €', reference: 'TK-7F3K9P', ticketUrl: `${APP}/tickets`, qrDataUrl: 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=YUNO-DEMO-TK-7F3K9P' }),
  guestList: () => buildGuestListConfirmation({ lang: 'fr', firstName: 'Paul', eventTitle: 'Woh Face To Face Edition', venueName: 'WOH', posterUrl: POSTER, day: '11', month: 'Septembre 2026', openTime: '23:30', city: 'Paris', address: '8 Boulevard de la Madeleine, 75009 Paris', entryLabel: 'Entrée standard', invitedBy: 'WOH', reference: 'YN-KUTAYB', freeBefore: '01:00', ctaUrl: `${APP}/my-orders`, hasAccount: false, qrDataUrl: 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=YUNO-DEMO-GL' }),
  guestListInvite: () => buildGuestListInvite({ lang: 'fr', eventTitle: 'Woh Face To Face Edition', venueName: 'WOH', posterUrl: POSTER, day: '11', month: 'Septembre 2026', openTime: '23:30', city: 'Paris', entryLabel: 'Entrée standard', invitedBy: 'WOH', maxUses: 2, inviteUrl: `${APP}/guestlist?invite=demo` }),
  vip: () => buildVipConfirmation({ lang: 'fr', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, day: '22', month: 'Juin 2026', arrivalTime: '23:00', tableName: 'Carré VIP — Pont supérieur', guests: '6 personnes', bottles: '2 × Grey Goose', total: '890,00 €', reference: 'VP-2M8X4Q', manageUrl: `${APP}/reservations`, qrDataUrl: 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=YUNO-DEMO-VP-2M8X4Q' }),
  order: () => buildOrderConfirmation({ lang: 'fr', firstName: 'Paul', venueName: 'Night Square', items: [{ k: '2 × Mojito', v: '24,00 €' }, { k: '1 × Red Bull', v: '6,00 €' }], total: '30,00 €', reference: 'OR-9920XB', pickupInfo: 'Récupère au bar avec ta référence.', orderUrl: `${APP}/orders` }),
  winback: () => buildWinBack({ lang: 'fr', firstName: 'Paul', pastEventTitle: 'Techno Sundays #12', venueName: 'Night Square', posterUrl: POSTER, attendeeCount: '340', nextEvent: { title: 'Yuno Boat Party Seine', meta: '22 Juin · 18:00 · Paris', url: `${APP}/event/demo`, img: POSTER }, venueUrl: `${APP}/club/night-square`, unsubscribeUrl: `${APP}/unsubscribe?token=demo`, recipientEmail: 'paul.brisebois.pro@gmail.com' }),
  nextEventRec: () => buildNextEventRec({ lang: 'fr', firstName: 'Paul', events: [{ title: 'Yuno Boat Party Seine', meta: '22 Juin · Paris · Techno', url: `${APP}/event/1`, img: POSTER }, { title: 'Rooftop Sunset Sessions', meta: '28 Juin · Paris · House', url: `${APP}/event/2` }], unsubscribeUrl: `${APP}/unsubscribe?token=demo`, recipientEmail: 'paul.brisebois.pro@gmail.com' }),
  waitlistJoined: () => buildWaitlistJoined({ lang: 'fr', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, meta: '22 Juin · 18:00 · Paris' }),
  vipRequest: () => buildVipStatus({ lang: 'fr', kind: 'request_received', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, day: '22', month: 'Juin 2026', arrivalTime: '23:00', tableName: 'Carré VIP — Pont supérieur', guests: '6', manageUrl: `${APP}/my-orders` }),
  vipModified: () => buildVipStatus({ lang: 'fr', kind: 'modified', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, day: '22', month: 'Juin 2026', arrivalTime: '23:00', tableName: 'Carré VIP — Pont supérieur', guests: '8', changes: 'Ta table passe en Carré Prestige, 8 personnes, arrivée avant 23h30.', manageUrl: `${APP}/my-orders` }),
  vipCancelledRefunded: () => buildVipStatus({ lang: 'fr', kind: 'cancelled_refunded', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, day: '22', month: 'Juin 2026', refundAmount: '104,00 €', manageUrl: `${APP}/my-orders` }),
  walkinSummary: () => buildWalkinSummary({ lang: 'fr', firstName: 'Paul', venueName: 'Night Square', items: [{ k: '2 × Grey Goose 70cl', v: '€360.00' }, { k: '6 × Red Bull', v: '€36.00' }], total: '€396.00', signupUrl: `${APP}/auth?signup=true` }),
  securityAlert: () => buildSecurityAlert({ lang: 'fr', title: '2FA désactivée sur ton compte', message: "L'authentification à deux facteurs vient d'être désactivée sur ton compte Yuno.", rows: [{ k: 'Date', v: '15/09/2026 14:02 (Paris)' }, { k: 'IP', v: '203.0.113.7' }], warning: "Si ce n'est pas toi : change ton mot de passe immédiatement et réactive la 2FA depuis tes paramètres de sécurité." }),
  lowTicketOwner: () => buildLowTicketAlert({ lang: 'fr', audience: 'owner', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', pctSold: '85%', meta: '', url: `${APP}/owner` }),
  lowTicketFan: () => buildLowTicketAlert({ lang: 'fr', audience: 'fan', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, meta: '22 Juin · 18:00 · Paris', url: `${APP}/event/demo` }),
  preNight: () => buildPreNightChecklist({ lang: 'fr', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, doorsTime: '18:00', address: 'Port de la Bourdonnais, Paris', reference: 'TK-7F3K9P', ticketUrl: `${APP}/tickets` }),
  postVisit: () => buildPostVisitLoyalty({ lang: 'fr', firstName: 'Paul', venueName: 'Night Square', pointsEarned: '120', totalPoints: '1 240', tier: 'Gold', rewardHint: 'Plus que 260 points avant ta prochaine récompense.', loyaltyUrl: `${APP}/loyalty` }),
  eventUpdate: () => buildEventUpdate({ lang: 'fr', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', updateMessage: "l'heure d'ouverture passe à 19:00.", changes: [{ k: 'Nouvelle ouverture', v: '19:00' }, { k: 'Lieu', v: 'inchangé' }], eventUrl: `${APP}/event/demo` }),
  invitation: () => buildInvitation({ lang: 'fr', inviterName: 'Night Square', orgName: 'Night Square', roleLabel: 'Manager', acceptUrl: `${APP}/accept`, expiresLabel: '29 Juin 2026' }),
  invitationStaff: () => buildInvitation({ lang: 'es', orgName: 'Amoris', roleLabel: staffRoleLabel('bouncer', 'es'), staffRole: 'bouncer', acceptUrl: `${APP}/accept-staff-invitation` }),
  passwordSetup: () => buildPasswordSetup({ lang: 'fr', orgName: 'Night Square', roleLabel: staffRoleLabel('bouncer', 'fr'), staffRole: 'bouncer', setupUrl: `${APP}/set-password` }),
  otp: () => buildOtp({ lang: 'fr', code: '482190', purposeLabel: 'Réinitialise ton PIN', expiresMin: 10, context: 'Tu as demandé à réinitialiser ton code PIN staff.' }),
  waitlistOpen: () => buildWaitlistOpen({ lang: 'fr', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', posterUrl: POSTER, meta: '22 Juin · 18:00 · Paris', url: `${APP}/event/demo` }),
  splitProposal: () => buildSplitProposal({ lang: 'fr', fromOrg: 'Collectif Aurora', eventTitle: 'Yuno Boat Party Seine', terms: [{ k: 'Part Aurora', v: '40%' }, { k: 'Ta part', v: '60%' }], reviewUrl: `${APP}/owner/partnerships` }),
  refund: () => buildRefund({ lang: 'fr', firstName: 'Paul', eventTitle: 'Yuno Boat Party Seine', venueName: 'Night Square', amount: '18,00 €', reference: 'TK-7F3K9P', reason: 'soirée annulée' }),
};
