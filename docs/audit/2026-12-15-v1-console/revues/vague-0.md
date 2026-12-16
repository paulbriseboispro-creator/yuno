# Revue indépendante — Vague 0, le socle (16/12)

Relecteur : agent Opus, qui n'a écrit aucun des quatre lots. Lecture du diff non commité de `v1/socle`
(`git diff`, 59 fichiers, + 2 fichiers neufs `src/lib/consoleSkeleton.ts` et son test), pas des rapports.
Build, eslint et vitest déjà verts : non relancés. Aucun fichier source modifié par cette revue.

## Verdicts

| Lot | Verdict |
|---|---|
| S1 Pleine largeur | **Accepté avec réserves** |
| S2 Squelette | **Accepté avec réserves** |
| S3 Kit de style Tickets | **Accepté avec réserves** |
| S4 Owner → Club | **Accepté avec réserves** |

Aucun point bloquant. Aucun fichier touché par deux lots. Aucun changement hors des quatre périmètres, sauf
les conséquences de composants partagés relevées ci-dessous (agences, Madrid).

---

## S1 — Pleine largeur

Vérifié : chaque fichier ne change que la classe / le style de sa racine (diff de 1 ou 2 lignes par fichier, lu
ligne à ligne) ; aucun élément, texte, gestionnaire ni import retiré. Les paddings verticaux sont gardés partout
(`pt-2`, `py-4`, `py-6`, `py-8`, `pb-12`, `pb-16`, `pb-24`). Aucun `sticky`, `console-page-sticky` ni `top-[84px]`
touché (ex. `OwnerSupportRequest.tsx:100` intact). `OwnerHeader.tsx:39` ne change que le div intérieur : hauteur
56/64 px et sticky extérieur inchangés. Cas `OwnerSupportRequest.tsx:108` `py-4 sm:py-6 pb-24` : dès `sm`,
`sm:py-6` écrase `pb-24`, exactement comme avant (`p-4 sm:p-6 pb-24`) — pas de régression.

### Important

1. **Un écran d'agence a été étiré (périmètre interdit, PLAN §3).** `promoter-ui.tsx:65` `PromoPage` ignore
   désormais `maxWidth` ; `src/pages/agency-app/AgencyStart.tsx:62` l'appelait avec `maxWidth={520}` pour un
   formulaire d'une carte (nom, ville, bouton `full`) : il occupe maintenant toute la largeur. Correctif : que
   `PromoPage`/`UPage` respectent encore un `maxWidth` passé explicitement (pleine largeur seulement par
   défaut), ou entourer le contenu d'`AgencyStart` d'un `max-w-[520px] mx-auto`. Vérifié par
   `grep "<PromoPage" src`.
2. **Formulaires étirés sur toute la largeur, du pire au moins grave** (aucun plafond de lecture interne) :
   - `OwnerSupportRequest.tsx:108` (Club ET Organisateur, `/…/support`) : champ objet, zone de texte et bouton
     `w-full` d'envoi font ~1 500 px. Correctif : colonne de formulaire `max-w-2xl` dans la page (historique
     à côté en `xl:grid-cols-[minmax(0,42rem)_1fr]`).
   - `OwnerPromoterTemplates.tsx:298` et `OwnerPromoterFinance.tsx:368` (`maxWidth={640}` ignoré),
     `OwnerPromoterAnnouncements.tsx:145`, `OwnerPromoterTeams.tsx:231` (720), `OwnerUpsell.tsx:48` (960) :
     listes et formulaires en une colonne. Correctif minimal : même règle que le point 1 (`maxWidth` explicite
     respecté) jusqu'à leur refonte.
   - `OwnerNotifications.tsx:354` (672 → pleine largeur) : rangées de notification très longues ; correctif
     `max-w-3xl` sur la liste.
   Vérifié en lisant chaque page (structure en une colonne, `PromoButton full`, `Textarea` sans largeur).
3. **Racines encore plafonnées dans le périmètre** (hors liste des pages laissées à la refonte) :
   - `ManagerDashboard.tsx:348` `mx-auto max-w-7xl` (accueil de la Console Manager).
   - `components/collab/CollabEventDetail.tsx:1065,1069` et `components/collab/CollabEventSubPage.tsx:79,83`
     `max-w-[1680px]` : la page « classique » d'une co-soirée et ses pages filles (`…/sales`, `…/partners`),
     jumelles de `CollabNightRoute.tsx` qui, elle, a été passée en pleine largeur → largeur différente selon le
     type de collaboration.
   - Sous-pages de Campagnes : `contacts/ContactBasePanel.tsx:231` (1 340), `campaigns/EmailAutomationsPanel.tsx:249`
     (1 100), `campaigns/EmailHealthPanel.tsx:50` (1 100), `campaigns/CampaignReport.tsx:466` (`max-w-4xl`).
   Correctif : même règle de racine (`w-full px-4 sm:px-6 lg:px-8`). Vérifié par grep `mx-auto…max-w-` sur
   `src/pages`, `src/components`.

### Mineur

4. Marges différentes entre consoles : `OrgAppCampaigns.tsx:93` et `OrgAppSms.tsx:26` passent `w-full` à
   `OrgPage` (`org-ui.tsx:27` = `px-4` seulement) → 16 px à toutes les largeurs, contre 16/24/32 côté Club et
   dans les squelettes S2/S3. Correctif : `className="w-full sm:px-6 lg:px-8"` (comme `OrgAppCollabHub.tsx:28`).
5. `OwnerHeader` est pleine largeur au-dessus des pages laissées plafonnées (OwnerVenue, OwnerBilling…) : en-tête
   et corps désalignés jusqu'à la vague 3. Connu, à accepter.
6. `maxWidth` reste dans le type de `PromoPage`/`UPage` sans effet (`promoter-ui.tsx:65`, `upsell-ui.tsx:31`) :
   prop morte trompeuse si on ne retient pas le correctif du point 1.

---

## S2 — Squelette

Vérifié : `src/index.css` n'ajoute que `.console-skel` / `.console-sweep` et deux règles dans le bloc
`prefers-reduced-motion` ; `.skeleton` / `.yuno-shimmer` du client ne sont pas modifiés. Aucun blanc ni noir en
dur dans `DashboardSkeleton.tsx` (`--ink`, `--sheen`, `--sf-0a0a0c`). Les deux variables neuves sont dans les
trois blocs de `pro-theme.css` (`:root` l. 145, clair l. 313, îlot sombre l. 508), avec repli dans le CSS.
Réduire les animations : plus de `transform`, respiration (`index.css` ~667). Animation en `transform` sur
pseudo-élément (composité), pas de `background-position`. En-têtes à la hauteur réelle (OwnerHeader h-14/h-16
+ bordure ; en-tête Organisateur 47/51 px) ; barre latérale 16 rem, la vraie ne relit pas son cookie au
chargement (`ui/sidebar.tsx:81`), donc ouverte aussi : pas de saut. `OwnerPageSkeleton({ variant = "generic" })`
et `DashboardSkeleton({ className })` gardent leur signature : les 33 importeurs compilent sans changement.

### Important

7. **`ui/skeleton.tsx:14` est partagé hors Console** : le changement atteint les pages publiques de Madrid
   (`AffiliateEventPage.tsx:77`, `AffiliateVenuePage.tsx`), la page publique d'agence (`AgencyPublicPage.tsx`) et
   l'app promoteur (`PromoterEvents.tsx`). Rendu correct sur fond sombre (`--sheen` blanc à 7 % depuis `:root`),
   mais c'est un changement visible dans deux périmètres que le PLAN §3 déclare intouchables. Correctif : le
   faire valider explicitement par le pilote, ou laisser `animate-pulse` dans `ui/skeleton` et poser
   `console-sweep` seulement aux appelants Console.
8. **Piège de cascade** : `.console-sweep` / `.console-skel` sont écrits HORS `@layer`, après `@tailwind utilities`
   (`index.css:3` vs `index.css:621-626`). Leur `position: relative; overflow: hidden` écrase donc toute classe
   `absolute`, `fixed`, `sticky` ou `overflow-visible` passée à `<Skeleton>`. Aucun appelant actuel ne le fait
   (grep `<Skeleton[^>]*(absolute|fixed|sticky|inset-)` vide), mais un futur appelant cassera sans bruit.
   Correctif : déclarer les deux classes dans `@layer components` (ou sous `:where()`).

### Mineur

9. Règle adresse → forme (`consoleSkeleton.ts:35-38`) : toute adresse à 3 segments devient « fiche », y compris
   des sous-pages de section : `/owner/promoters/finance` (chiffres), `/owner/promoters/templates`,
   `/owner/campaigns/contacts` (liste), `/owner/vip/*`. Saut de forme à l'arrivée. Correctif : lister ces
   sous-pages dans la règle et le test.
10. Charge : la forme « liste » en plein écran pose ~110 os, chacun avec son `::after` animé (≈ 40 barre
    latérale + 9 lignes × 7 + en-têtes) → autant de calques composités, et des reflets désynchronisés (chacun
    balaie sa propre largeur). Acceptable ; mieux : un seul reflet par carte (os statiques + `console-sweep` sur
    la carte).

---

## S3 — Kit de style Tickets

Vérifié : signatures exportées de `kit.tsx` et `anaUi.tsx` identiques (props, valeurs par défaut sauf
`Takeaway.size` 15→14 et `Modal.radius` 28→18, tous deux visuels) ; aucun texte, `aria-*`, `role` ni
gestionnaire retiré ; l'icône du `CtaButton`/`Takeaway`/`BrandArrowButton` reste, seul le disque blanc disparaît.
Rien sous `src/crm/**` (git status vide) ; `@/crm/ui/*` seulement importé, `SPRING` simplement plus importé.
Toutes les nouvelles règles sont sous `.ya` (sauf `.ya-skel`, déjà global) ; aucun fichier de `src/crm` n'utilise
la classe `ya` → pas de fuite. Le `Portal` porte `className="ya"` (`kit.tsx:30`) : les variables arrivent bien dans
`Modal`/`Sheet`. Thème clair : `--ya-tab-on` = `rgb(var(--ink)/.1)` = l'onglet actif d'`OrgTabs`
(`org-ui.tsx:154`). Barre de filtres collante : `top` 57/65 (Club) et 47/51 (Organisateur) inchangés, marge
négative et padding lisent `--ya-page-px` = padding de `.ya-page` (16/24/32) → bord à bord après la pleine largeur.
`ShellSkeleton` (`TicketsAnalyses.tsx:36`) est bien rendu sous la `div.ya`. Guide : contrôles 1 à 3 du §5 joués sur
`SalesTab.tsx` → 1 / 0 / 7, conforme au tableau du rapport ; commandes utilisables telles quelles.

### Mineur

11. **Double bord sur six cartes héros** : `card` porte maintenant `border: 1px` (`anaUi.tsx`), et
    `SalesTab.tsx:292`, `GuestListTab.tsx:116`, `TrafficTab.tsx:168`, `TrafficNight.tsx:178`,
    `CommunityTab.tsx:151`, `PartnersTab.tsx:143` ajoutent encore `boxShadow: 'inset 0 0 0 1px var(--ya-border)'`
    → filet de 2 px. Correctif (vague 2) : retirer l'inset ; et dans `GUIDE-STYLE-TICKETS.md:117-121`
    (« Carte à halo »), dire de retirer aussi ce `boxShadow`, sinon la vague 2 garde le défaut.
12. `PillButton` `danger` adouci : seul appelant `ClientDoor.tsx:101`, 2ᵉ étape du bannissement (motif saisi,
    bouton grisé sans motif, « Annuler » fantôme à côté) — l'action reste identifiable (texte et bord rouges).
    Mais le bouton `sm` fait 32 px contre 36 px pour « Annuler » (`ClientDoor.tsx:102`) : désalignés.
13. Fichier parasite à la racine du dépôt : `=20` (créé 10:45, contenu = en-tête du tableau de comptage
    S3 `file fsNum r r99 radial clamp hex rgba`). À supprimer.

---

## S4 — Owner → Club

Vérifié par script sur les six fichiers de langue touchés : chaque ligne retirée a sa ligne ajoutée avec la même
clé (fr 8, en 13, es 7, help fr 51, en 14, es 19) → **valeurs seulement**, aucun ajout ni retrait de clé, jeux de
clés inchangés. Aucune route, aucun identifiant, aucune clé `owner.*` renommés (les « Owner Dashboard » restants
de `en.ts`/`es.ts`/`fr.ts` sont des commentaires). Échantillon de ~45 chaînes relues (help fr en entier, en, es,
principaux) : grammaire juste (« depuis la Console Club », « de la Console Club », « au propriétaire/manager »,
« en tant que propriétaire »), terminologie conforme (Console Club / Club Console / Consola Club).

### Important

14. **Les trois langues divergent sur les mêmes clés** : `mfa.ownerRequired`, `mfa.accessDenied`,
    `mfa.ownerMustSetup`, `adminVenues.ownerLink(Ready)`, `proapp.webOnlyCard` passent à « club accounts / Club
    Console / Club link » en anglais (`en.ts:4502-4528, 8827, 11086`) mais restent « propriétaires », « Lien
    propriétaire », « Dashboards gérant / manager » en français (`fr.ts:5068-5094, 8713, 11059`) et en espagnol
    (`es.ts:5298-5324, 8995, 11199`) ; `genLink.ownerSingleUse` dit « Club links » / « liens club » /
    « enlaces de propietario ». Correctif : une seule formulation dans les trois langues.
15. **Sens déplacé là où « owner » désignait le rôle de la personne** :
    - `help/fr.ts:304` `ohelp.managerBestPractices.s5b` « Ne donnez jamais l'accès club à un manager… L'accès
      club donne accès à Stripe » : un manager a justement un accès au club ; il fallait « l'accès propriétaire ».
    - `en.ts:8827` `adminVenues.ownerLink` « Club link » : c'est le lien que le propriétaire reçoit pour créer son
      compte (`en.ts:8829` le dit) ; idem `genLink.ownerSingleUse` (lien qui donne le rôle propriétaire,
      `GenerateOnboardingLinkButton.tsx:152`). Correctif : « Lien propriétaire / Owner invite link ».

### Mineur

16. `nav-user.tsx:42` : le nom de repli d'une PERSONNE passe de « Owner » à « Club » (affiché seulement sans nom
    ni e-mail, quasi inatteignable). Acceptable, mais ce n'est pas un nom de surface.
17. `DemoSwitcher.tsx` « Club Yuno (Console Club) » redondant ; `help/en.ts` « Manual (club) » minuscule à côté
    de « Automatic (Staff) ». Cosmétique.
18. Textes super admin (`adminVenues.*`, `adminAutoPush.*`) touchés alors que T1 vise la Console : sans risque,
    mais hors du périmètre annoncé.

---

## Transverse

- Propriété des fichiers : aucun fichier modifié par deux lots (S1 = racines de pages + 5 composants de coquille ;
  S2 = squelettes, `index.css`, `pro-theme.css`, `ui/skeleton`, `analytics/kit` ; S3 = `src/tickets/**` +
  `TicketsAnalyses.tsx`, `TicketsClients.tsx` ; S4 = locales + 3 composants).
- `app-shared.tsx`, `org-sidebar.tsx`, `nav-group.tsx`, `src/lib/navMatch.ts` ont une date de modification à
  10:39:02 mais aucun diff : touchés puis remis à l'identique (aucun reste à relire).
- Restes : `=20` (point 13). Aucun banc (`harness.html` ou autre) laissé dans le dépôt ; les captures S2 sont
  rangées dans `rapports/S2-captures/`.

---

## Corrections du 16/12/2026

Agent correcteur (seul à éditer). Vérifs : eslint des fichiers touchés (0 erreur, 6 avertissements
`exhaustive-deps` / `only-export-components` déjà présents), `vitest` proTheme + consoleSkeleton verts (cas
`isConsolePath` ajoutés), compilation Tailwind de `src/index.css` relue (règles en couche components, avant les
utilitaires). Ni build complet ni serveur.

| Constat | Ce qui a été fait |
|---|---|
| 1 Agence étirée | `PromoPage` (`promoter-ui.tsx:67-76`) et `UPage` (`upsell-ui.tsx:31-50`) : pleine largeur par défaut, un `maxWidth` passé explicitement rend EXACTEMENT l'ancienne colonne (mêmes classes qu'avant la vague). `AgencyStart` (`maxWidth={520}`) revient à l'identique ; `git diff src/pages/agency-app/` vide, et aucun écran d'agence n'utilise `PromoHeader`. |
| 2 Formulaires étirés | Racine pleine largeur + colonne lisible `max-w-3xl` alignée à gauche : `OwnerPromoterTemplates.tsx:300`, `OwnerPromoterFinance.tsx:370`, `OwnerPromoterAnnouncements.tsx:147`, `OwnerPromoterTeams.tsx:233`, `OwnerUpsell.tsx:50` (leur `maxWidth` retiré), `OwnerSupportRequest.tsx:108-110` (formulaire + historique), `OwnerNotifications.tsx:354-356` (liste). |
| 3 Racines plafonnées | `ManagerDashboard.tsx:348`, `CollabEventDetail.tsx:1065,1069`, `CollabEventSubPage.tsx:79,83` (mêmes classes que `CollabNightRoute`), `ContactBasePanel.tsx:231`, `EmailHealthPanel.tsx:50` → `w-full px-4 sm:px-6 lg:px-8`, padding vertical gardé. `EmailAutomationsPanel.tsx:249` et `CampaignReport.tsx:467` sont aussi montés par le super admin (`AdminMarketing.tsx`, portée plateforme) : pleine largeur seulement hors `scope.kind === 'platform'`, l'admin garde sa colonne. Aucun de ces fichiers n'est rendu sous `src/crm/**`. |
| 4 Marges Organisateur (mineur) | `OrgAppCampaigns.tsx:93`, `OrgAppSms.tsx:26` → `w-full sm:px-6 lg:px-8`. |
| 5, 6 | 5 accepté (vague 3). 6 résolu par le point 1 : `maxWidth` a de nouveau un effet. |
| 7 `ui/skeleton` partagé | Sortie d'origine rétablie (`animate-pulse rounded-md bg-muted`) + repère inerte `ui-skel` (`skeleton.tsx`). Le reflet ne s'applique que sous `html[data-yuno-console]`, posé par `ProThemeController` (`useLayoutEffect`) via `isConsolePath` (`proTheme.ts`, préfixes `/owner`, `/manager`, `/organizer-app`, aperçu `/owner/preview` exclu) : présent dans les deux thèmes, absent du public, de Madrid, de l'agence, du promoteur, de l'admin et du staff. Aucun appelant touché. |
| 8 Cascade | `.console-skel`, `.console-sweep` et les règles `ui-skel` dans `@layer components` (`index.css:620`) ; le repère passe par `:where()` (spécificité d'une classe) : les utilitaires de l'appelant gagnent ; seul `.ui-skel.animate-pulse` (deux classes) coupe la pulsation. Bloc « réduire les animations » étendu à `ui-skel`. |
| 9, 10, 11, 12 | Laissés : forme des sous-pages et charge des reflets = vague du squelette ; double bord et `PillButton` = vague 2 (rien de cassé). |
| 13 `=20` | Déjà absent à la racine au moment de la correction (`find . -maxdepth 1 -name '=*'` vide). |
| 14, 15 S4 | Rôle de la PERSONNE rétabli, même sens dans les trois langues : `mfa.ownerRequired` / `mfa.accessDenied` / `mfa.ownerMustSetup` (EN « owners », FR « propriétaires », ES « propietarios » ; la fin de `ownerMustSetup` dit « Club Console / Console Club / Consola Club » partout), `adminVenues.ownerLink(Ready)` (EN « Owner link »), `genLink.ownerSingleUse` (EN « Owner links », FR « liens propriétaire »). `proapp.webOnlyBody/Card` = des surfaces : FR et ES alignés sur l'anglais (« Consoles Club / Manager (et Organisateur) »). `help/fr.ts:304` → « l'accès propriétaire » (deux fois). Balayage du reste du diff S4 : même erreur corrigée dans `help/en.ts` `ohelp.ev.collab.s7b` (« full owner login », comme FR/ES) et `ohelp.meta.s2b` (« The owner account », comme FR/ES). |
| 16, 17 | `nav-user.tsx:42` : repli « Owner » rétabli (nom d'une personne). `DemoSwitcher.tsx:76` : « Console Club » (sous-titre « Club Yuno »). `help/en.ts` « Manual (Club) » capitalisé. |
| 18 | Laissé : textes super admin sans risque. |
| OwnerAccounting | `OwnerAccounting.tsx:465` : `pt-4` ajouté sous l'en-tête collant. |

Reste à voir à l'œil (pas de serveur ici) : un squelette `<Skeleton>` sur `/owner/...` en clair et en sombre, et
`/promoter` / page Madrid pour confirmer la pulsation d'origine.
