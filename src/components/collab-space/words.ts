/**
 * La langue de l'espace de collaboration v3. Dans la Console, celle de l'écran ;
 * dans l'espace invité, celle choisie par l'organisateur (`CollabSpaceLang`).
 * Module pur (testé sans React). Les mots s'écrivent sur place, triplets français / anglais / espagnol, comme
 * le reste du hub Collaborations (`translate`).
 */
export type CsLang = 'fr' | 'en' | 'es';
export type Tr = (fr: string, en: string, es: string) => string;

export function toCsLang(value: unknown): CsLang {
  return value === 'en' || value === 'es' ? value : value === 'fr' ? 'fr' : 'en';
}

export function trFor(lang: CsLang): Tr {
  return (fr, en, es) => (lang === 'en' ? en : lang === 'es' ? es : fr);
}

export function localeFor(lang: CsLang): string {
  return lang === 'en' ? 'en-GB' : lang === 'es' ? 'es-ES' : 'fr-FR';
}

/** Le français : la langue des fonctions pures quand on ne leur en donne pas. */
export const frT: Tr = trFor('fr');

export interface CsWords {
  lang: CsLang;
  t: Tr;
  locale: string;
  eur: Intl.NumberFormat;
  num: Intl.NumberFormat;
  /** « mar. 2 déc. » */
  day: (iso: string) => string;
  /** « 23:30 » */
  hm: (iso: string) => string;
  /** Singulier ou pluriel selon la règle de la langue affichée (français : 0 et 1 au singulier). */
  pl: (n: number, one: string, many: string) => string;
}

export function wordsFor(lang: CsLang): CsWords {
  const locale = localeFor(lang);
  const dayF = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' });
  const hmF = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
  return {
    lang,
    t: trFor(lang),
    locale,
    eur: new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }),
    num: new Intl.NumberFormat(locale),
    day: (iso) => dayF.format(new Date(iso)),
    hm: (iso) => hmF.format(new Date(iso)),
    pl: (n, one, many) => ((lang === 'fr' ? n <= 1 : n === 1) ? one : many),
  };
}

