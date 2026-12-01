import { createContext, useContext, useMemo } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { toCsLang, wordsFor, type CsLang, type CsWords } from './words';

export * from './words';

const Ctx = createContext<CsLang | null>(null);
/** Impose une langue à l'espace (espace invité : la langue de l'accès). */
export const CollabSpaceLang = Ctx.Provider;

export function useCsLang(): CsLang {
  const forced = useContext(Ctx);
  const { language } = useLanguage();
  return forced ?? toCsLang(language);
}

export function useCs(): CsWords {
  const lang = useCsLang();
  return useMemo(() => wordsFor(lang), [lang]);
}
