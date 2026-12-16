/**
 * Texte de l'arrivée d'une personne d'une table VIP au serveur VIP (16/12) : une
 * notification par personne qui passe la porte, rendue dans la langue du serveur.
 * Source UNIQUE : le push (send-push-notification, cas vip_entry) et la bulle de
 * l'app hôte (src/vip/server/ServerApp.tsx, via src/lib/vipArrival.ts). Les métadonnées
 * viennent du trigger notify_vip_host_on_guest_arrival (migration 20270117100000).
 * PUR, testé par src/lib/__tests__/vipArrival.test.ts.
 */

export type VipArrivalLang = 'fr' | 'en' | 'es';

export interface VipArrivalMeta {
  arrival?: string;
  holder_name?: string | null;
  guest_name?: string | null;
  guest_number?: number | string | null;
  entered?: number | string | null;
  total?: number | string | null;
  zone_name?: string | null;
}

const WORDS: Record<VipArrivalLang, {
  holderTitle: (h: string) => string;
  guestTitle: (h: string) => string;
  table: (h: string) => string;
  guest: (k: number) => string;
  inCount: (n: number, t: number) => string;
}> = {
  fr: {
    holderTitle: (h) => `🥂 ${h} est arrivé`,
    guestTitle: (h) => `🚪 Un invité de ${h} est à la porte`,
    table: (h) => `Table de ${h}`,
    guest: (k) => `Invité ${k}`,
    inCount: (n, t) => `${n}/${t} entrés`,
  },
  en: {
    holderTitle: (h) => `🥂 ${h} has arrived`,
    guestTitle: (h) => `🚪 One of ${h}'s guests is at the door`,
    table: (h) => `${h}'s table`,
    guest: (k) => `Guest ${k}`,
    inCount: (n, t) => `${n}/${t} in`,
  },
  es: {
    holderTitle: (h) => `🥂 ${h} ha llegado`,
    guestTitle: (h) => `🚪 Un invitado de ${h} está en la puerta`,
    table: (h) => `Mesa de ${h}`,
    guest: (k) => `Invitado ${k}`,
    inCount: (n, t) => `${n}/${t} dentro`,
  },
};

const FALLBACK_NAME: Record<VipArrivalLang, string> = { fr: 'Client VIP', en: 'VIP guest', es: 'Cliente VIP' };

/**
 * Titre et corps d'une arrivée par personne. `null` quand la notification n'est pas
 * une arrivée par personne (ancienne « Arrivée VIP » de réservation, table d'une
 * personne) : l'appelant garde alors son texte d'avant.
 */
export function vipArrivalCopy(
  md: VipArrivalMeta | null | undefined,
  lang: VipArrivalLang,
): { title: string; body: string } | null {
  if (!md || (md.arrival !== 'holder' && md.arrival !== 'guest')) return null;
  const w = WORDS[lang] ?? WORDS.fr;
  const holder = (md.holder_name || md.guest_name || '').trim() || FALLBACK_NAME[lang] || FALLBACK_NAME.fr;
  const entered = Math.max(0, Math.floor(Number(md.entered) || 0));
  const total = Math.max(entered, Math.floor(Number(md.total) || 0));
  const count = total > 0 ? ` · ${w.inCount(entered, total)}` : '';
  const zone = md.zone_name ? ` — ${md.zone_name}` : '';
  if (md.arrival === 'holder') {
    return { title: w.holderTitle(holder), body: `${w.table(holder)}${count}${zone}` };
  }
  const k = Math.floor(Number(md.guest_number) || 0);
  const who = k > 0 ? `${w.guest(k)} · ` : '';
  return { title: w.guestTitle(holder), body: `${who}${w.table(holder)}${count}${zone}` };
}
