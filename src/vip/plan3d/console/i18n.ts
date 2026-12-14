/**
 * Traductions de l'onglet 3D : le t() du Plan de salle (variables `{n}`), plus les dates courtes de la maquette
 * (« 11/12 », « 18/12/2026 », « 18:04 ») et la liste « A et B » dans la langue de la Console.
 */
import { useMemo } from 'react';
import { useT } from '../../plan/format';

const LOCALE: Record<string, string> = { en: 'en-GB', fr: 'fr-FR', es: 'es-ES' };
const AND: Record<string, string> = { en: ' and ', fr: ' et ', es: ' y ' };

// Intl.ListFormat (ES2021) n'est pas dans la lib TS du projet (même contournement que src/lib/coorg.ts).
type ListFormatCtor = new (l: string, o: object) => { format: (x: string[]) => string };
const LF = (Intl as unknown as { ListFormat?: ListFormatCtor }).ListFormat;

export function usePlan3dT() {
  const { t, language } = useT();
  return useMemo(() => {
    const loc = LOCALE[language] ?? 'fr-FR';
    const dShort = new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit' });
    const dLong = new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric' });
    const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' });
    const lf = LF ? new LF(loc, { style: 'long', type: 'conjunction' }) : null;
    const and = AND[language] ?? AND.fr;
    const list = { format: (x: string[]) => (lf ? lf.format(x) : x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')}${and}${x[x.length - 1]}`) };
    return {
      t,
      language,
      /** « 11/12 » */
      date: (iso: string | null | undefined) => (iso ? dShort.format(new Date(iso)) : '—'),
      /** « 18/12/2026 » */
      dateLong: (iso: string | null | undefined) => (iso ? dLong.format(new Date(iso)) : '—'),
      time: (iso: string | null | undefined) => (iso ? time.format(new Date(iso)) : ''),
      list: (items: string[]) => list.format(items),
    };
  }, [t, language]);
}
