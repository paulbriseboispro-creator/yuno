# aide-1b — Passe aide après retraits (briefing, radio, appels de poste, Liste privée club, marque blanche, commission)

Aucun changement git, aucune base touchée. ESLint 0 erreur sur les fichiers modifiés ; vitest `helpText` + `ownerAssistantWriteGuard` : 14/14.
Numéros de ligne = fr/en/es du mode d'emploi `src/i18n/locales/help/{fr,en,es}.ts` (avant modification).

## Briefing (consigne du soir) et radio staff, appels de poste
- Réécrit ×3 : `ohelp.dashboardOverview.s6b` (fr 72 / en 124 / es 72, « Briefing » retiré de la liste Staff), `ohelp.pg.live.desc` (1895 / 1799 / 1799), `ohelp.pg.live.s6b` (1906 / 1810 / 1810, phrase du bouton « Briefing » retirée, Night Report gardé), `ohelp.pg.staff.s5b` + `s5h` (2056-2057 / 1960-1961 / 1960-1961 : réécrits en « Alertes sur le téléphone du staff », deux onglets Équipe / Activité, push ciblés gardés), `ohelp.vipc.s2b` (2494 / 2398 / 2398, consigne du soir retirée).
- Supprimé ×3 : `ohelp.pg.live.s4h` + `s4b` (« La radio staff », 1902-1903 / 1806-1807 / 1806-1807) ; section retirée de l'article `live-night` dans `src/data/ownerHelpContent.ts`, mots-clés `radio`, `briefing` (live) et `briefing`, `consigne`, `consigna` (staff) retirés.
- Onboarding staff : `staffwelcome.readyDesc` réécrit ×3 (« Une chose à savoir ») dans `src/i18n/locales/{fr,en,es}.ts` (11613 / 11640 / 11753), `staffwelcome.point.brief` et `point.calls` supprimés ×3. `src/pages/StaffOnboarding.tsx` : le `<p>` de `readyDesc`, masqué par Xb, est réaffiché (seul changement de composant, voulu par la consigne).

## Liste privée du club (/owner/waitlist)
- Aucune clé du mode d'emploi ne décrivait la page club ; `ohelp.waitlistMgmt.*` (vente privée / prévente PAR SOIRÉE) et l'action `goToWaitlist` (chemin `/ticketing`) restent tels quels, volontairement.
- Edge : article `waitlist` (path `/owner/waitlist`) supprimé de `_shared/console-help-articles.ts`.

## Marque blanche et commission Yuno
- `ohelp.pg.venue.s3b` ×3 (2086 / 1990 / 1990) : puce « Mode marque blanche » retirée.
- `ohelp.org.profile.s2b` (1650 / 1554 / 1554) : mention de l'interrupteur commission retirée ; `s4b` réécrit (il ne reste que « Documents de vente d'alcool ») et `s4h` passé au singulier (1654-1655 / 1558-1559 / 1558-1559).
- owner-assistant / yuno-assistant / agency-assistant : aucun outil ni prompt ne lit ou n'écrit `hidden_from_map` / `absorb_yuno_fees`. Les mentions « frais de gestion absorbés » (`fee_absorbed` des tables VIP, console-help-articles l.173 et owner-assistant) sont autre chose : gardées.

## Articles et outils retirés
- Articles (edge `_shared/console-help-articles.ts`) : `staff-briefing` (tout l'article, y compris sa description de l'onglet Activité : à réécrire en article « staff » si on veut la garder) et `waitlist`. Live : mots-clés / phrases « radio staff » et « Briefing » retirés ; VIP « Ce soir » : consigne du soir retirée du texte et des mots-clés. Aucun article du mode d'emploi supprimé en entier (`src/data`).
- Outil assistant : `set_night_brief` retiré de `owner-assistant/index.ts` (TOOLS, handler `executeTool`) et de `write-confirmation.ts` (WRITE_TOOLS) ; mot « briefing » retiré de la description de l'outil de situation live. Test `ownerAssistantWriteGuard.test.ts` mis à jour (9 outils d'écriture, exemple `set_email_automation`).
- À redéployer : `owner-assistant` (les sources edge ne sont pas déployées).

## Laissé volontairement
- Capture `/help/owner-live.webp` (montre peut-être la radio) : à reprendre.
- Clés i18n devenues sans lecteur dans le dictionnaire principal (`ownerteam.brief*`, `liveops.radio.*`, `staffcalls.*`, `staffnight.brief*`, `vip.tonight.feed.brief*`, `owner.hiddenFromMap*`, `owner.absorbFees*`…) : non supprimées (hors périmètre « aide »).
- `send-push-notification` (cases `station_call`, `night_brief`) et `agencyHelpContent` (« brief » d'agence) : autres sujets.
