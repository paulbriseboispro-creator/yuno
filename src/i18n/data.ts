/**
 * Loader i18n — les dictionnaires vivent dans src/i18n/locales/{en,fr,es}.ts
 * et sont chargés en CHUNKS DYNAMIQUES : seule la langue active est téléchargée
 * au démarrage (~700 Ko au lieu de 2,2 Mo bloquants dans le bundle initial).
 *
 * Trois imports explicites (pas de template string) : Rollup doit pouvoir
 * créer un chunk par langue statiquement.
 *
 * Pour ajouter une clé : l'ajouter dans LES TROIS fichiers de locales/.
 */

export type Language = 'en' | 'es' | 'fr';

const cache: Partial<Record<Language, Record<string, string>>> = {};

/** Accès synchrone aux dictionnaires déjà chargés (ErrorBoundary, orgTranslate, fallbacks). */
export function getLoadedLocale(lang: Language): Record<string, string> | undefined {
  return cache[lang];
}

export async function loadLocale(lang: Language): Promise<Record<string, string>> {
  const cached = cache[lang];
  if (cached) return cached;
  let mod: { default: Record<string, string> };
  switch (lang) {
    case 'fr':
      mod = await import('./locales/fr');
      break;
    case 'es':
      mod = await import('./locales/es');
      break;
    default:
      mod = await import('./locales/en');
      break;
  }
  cache[lang] = mod.default;
  return mod.default;
}

// ── Sections à la demande ────────────────────────────────────────────
// Le dictionnaire principal ne contient que ce qu'un client ou un pro voit au
// quotidien. Les gros blocs réservés à une surface précise (mode d'emploi pro,
// 2 000 clés `ohelp.*`) vivent dans des chunks séparés, fusionnés dans le
// dictionnaire de la langue UNIQUEMENT quand la surface se monte.

export type LocaleSection = 'help' | 'admin' | 'crm' | 'tixana' | 'vip';

const sectionCache: Partial<Record<Language, Partial<Record<LocaleSection, Record<string, string>>>>> = {};

/** Sections déjà fusionnées dans une langue (lecture synchrone). */
export function hasLocaleSection(lang: Language, section: LocaleSection): boolean {
  return !!sectionCache[lang]?.[section];
}

/**
 * Charge une section et la FUSIONNE dans le dictionnaire de la langue. Retourne
 * le dictionnaire fusionné (nouvel objet : React peut détecter le changement).
 */
export async function loadLocaleSection(lang: Language, section: LocaleSection): Promise<Record<string, string>> {
  const base = await loadLocale(lang);
  const already = sectionCache[lang]?.[section];
  if (already) return cache[lang] ?? base;
  let mod: { default: Record<string, string> };
  // Imports explicites (pas de template string) : un chunk par langue et par
  // section. `admin` = tout le super admin (src/i18n/locales/admin/modules/*),
  // jamais téléchargé par un client ni un pro.
  if (section === 'admin') {
    switch (lang) {
      case 'fr':
        mod = await import('./locales/admin/fr');
        break;
      case 'es':
        mod = await import('./locales/admin/es');
        break;
      default:
        mod = await import('./locales/admin/en');
        break;
    }
  } else if (section === 'crm') {
    // `crm` = la Console Yuno CRM (src/i18n/locales/crm/modules/*), chargée
    // seulement quand un compte CRM ouvre `/crm`.
    switch (lang) {
      case 'fr':
        mod = await import('./locales/crm/fr');
        break;
      case 'es':
        mod = await import('./locales/crm/es');
        break;
      default:
        mod = await import('./locales/crm/en');
        break;
    }
  } else if (section === 'vip') {
    // `vip` = les pages VIP de la Console, la page du client au QR de table et l'app du serveur VIP
    // (src/i18n/locales/vip/modules/*, un module par session de la refonte).
    switch (lang) {
      case 'fr':
        mod = await import('./locales/vip/fr');
        break;
      case 'es':
        mod = await import('./locales/vip/es');
        break;
      default:
        mod = await import('./locales/vip/en');
        break;
    }
  } else if (section === 'tixana') {
    // `tixana` = les Analyses de Yuno Tickets (src/i18n/locales/tixana/modules/*),
    // chargées seulement à l'ouverture de `…/analyses` dans la Console.
    switch (lang) {
      case 'fr':
        mod = await import('./locales/tixana/fr');
        break;
      case 'es':
        mod = await import('./locales/tixana/es');
        break;
      default:
        mod = await import('./locales/tixana/en');
        break;
    }
  } else {
    switch (lang) {
      case 'fr':
        mod = await import('./locales/help/fr');
        break;
      case 'es':
        mod = await import('./locales/help/es');
        break;
      default:
        mod = await import('./locales/help/en');
        break;
    }
  }
  (sectionCache[lang] ??= {})[section] = mod.default;
  const merged = { ...(cache[lang] ?? base), ...mod.default };
  cache[lang] = merged;
  return merged;
}
