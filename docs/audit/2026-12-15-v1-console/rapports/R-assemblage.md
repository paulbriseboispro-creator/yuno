# R-assemblage : application des sections « À appliquer par le pilote » (R8b, R9)

Vérifié : `tsc -p tsconfig.app.json` sans erreur, `eslint` sur les fichiers touchés (0 erreur). Aucun écran vérifié (pas de serveur).

## Menus et routes
- `src/components/app-shared.tsx` (~l.318) : entrée « Staff » renommée `t('team.title')` (Équipe / Team / Equipo) ; sous-entrée Managers retirée ; restent Équipe et Activité.
- `src/components/org-sidebar.tsx` (~l.251) : entrée `/organizer-app/team` titrée `t('team.title')`, sans sous-entrées (une page, une liste ; le filtre vit dans la page) ; règle `PATH_CAPABILITY` `?tab=team` retirée ; import `UserCheckIcon` retiré.
- `src/pages/ManagerDashboard.tsx` (~l.136) : tuile `/manager/staff` titrée `team.title` (au lieu de `owner.staffPage` « Personnel »). Pas de route `/manager/managers`.
- `src/App.tsx` : `/owner/managers` redirige vers `/owner/staff?tab=team&role=manager` (`Navigate replace`, ~l.1097) ; import `OwnerManagers` retiré ; `src/pages/OwnerManagers.tsx` supprimé (plus aucun import).
- `src/components/crm/crmNav.tsx` (l.78 et l.90) : le lien « Équipe » d'un compte CRM pointait sur `/owner/managers` ; il pointe sur `/owner/staff?tab=team&role=manager` et `/owner/staff` remplace `/owner/managers` dans `CRM_PREFIXES` (sinon le layout renvoyait à l'accueil). À regarder : `PlanGuard feature="staff_pin"` sur `/owner/staff` pour un compte CRM pur (non vérifié).
- Aucun lien vers `/owner/managers` dans notifications, guides, assistant (hors `console-help-articles.ts`, corrigé).

## Aide (fr / en / es, `src/i18n/locales/help/*.ts`)
- `ohelp.pg.staff.*` (article « Équipe ») : title, desc, s1b, s2b, s3h/s3b (Inviter quelqu'un), s4h/s4b (rôles, 21 droits, préréglages 7 / 18 / 21, retirer), s5b, s6b, s8b réécrits. `ohelp.action.goToStaff` : « Aller à Équipe → ».
- `ohelp.dashboardOverview.s6b` : « Équipe — Dessous : Équipe et Activité ».
- `ohelp.managerOverview` (fr : s3b, s4h, s4b ; en/es, qui ont une autre structure : s2b) et `ohelp.managerPermissions` (title, desc, s1b en 4 groupes, exemples, mise en garde argent). Pas d'article « page Managers » à fusionner : ces articles décrivent le rôle, ils renvoient désormais à Réglages → Équipe.
- `ohelp.org.team.*` : title « Équipe », desc, s1b, s2b, s3b, s4b, s5h/s5b (plus de PIN scanner : la page n'en propose plus).
- `ohelp.supportAccess.*` : s3b (imports de contacts, campagne e-mail jamais SMS), s5h/s5b (journal détaillé, filtres, pastilles, sessions), s8b (bouton « Demander à Yuno de configurer mon compte »).
- `src/data/ownerHelpContent.ts` : inchangé (les clés gardent leur nom).
- `supabase/functions/_shared/console-help-articles.ts` : « managers » (titre, `path` = `/owner/staff?tab=team&role=manager`, snippet sans page Managers), « staff-roles » (invitation par e-mail, plus de PIN / « doit déjà avoir un compte »), « staff-team-night » (« Réglages → Équipe ») et « support-access » (périmètre, journal, bouton). **Redéployer `owner-assistant`.** Article CRM l.~720 non touché.

## Clés i18n manquantes
Aucune : 320 clés statiques extraites de `src/components/settings/**`, `OwnerStaff.tsx`, `OrgAppTeam.tsx`, `SupportAccessSettings.tsx`, toutes présentes en fr / en / es ; `team.*` (123) et `supj.*` (340) sont à égalité dans les trois langues. Les clés dynamiques (`team.right.*`, `supj.n.*`, `supj.col.*`) sont présentes par comptage.

## Captures d'aide périmées (à refaire)
`/help/owner-staff.webp` (article Équipe), `/help/org-team.webp` (Équipe organisateur), et toute capture de la page Assistance Yuno (journal, bouton) ; `owner-managers` s'il en existe une.

## Non fait / à signaler
- Textes en/es des anciens articles `ohelp.staffCreation.*`, `ohelp.whyPin.*`, `commonProblems.s3` parlent encore de « Staff > Add Employee » / PIN régénéré : ils ne sont référencés par aucun article de `ownerHelpContent.ts` (non touchés).
- Article CRM `console-help-articles.ts` ~l.720 (support) : à faire seulement si la page CRM passe à `get_support_journal`.
- Pas de défaut trouvé dans `src/components/settings/**`.
