# R8b : page « Équipe » (club et organisateur), manager invité comme le reste du staff

Maquette : `maquettes/reglages.html`, section `#team` et `inv()`. Rien n'a été écrit dans `supabase/**`, les locales, les menus, `App.tsx` ni l'aide.

## À lire d'abord : risques et ce qui n'est pas fait

1. **`invite-staff` gère bien un compte existant** : il cherche le profil par e-mail, renvoie `already_linked` si la personne a déjà ce rôle DANS ce club (affiché désormais « rien n'a été envoyé » au lieu d'un faux « Invitation envoyée »), sinon crée l'invitation et l'e-mail ; l'acceptation (`accept-staff-invitation`) écrit `manager_permissions` depuis l'invitation. Non vérifié (lecture seule) : ce que l'acceptation fait de `profiles.venue_id` d'un compte déjà rattaché à un AUTRE club. L'ancien chemin direct (insertion sans e-mail) ne touchait pas ce champ.
2. **Managers « externes »** : l'ancienne page Managers ajoutait un compte existant sans rattacher son profil au club. La liste du club partait des profils du club, ces managers n'y apparaissaient pas. Ils sont maintenant lus aussi depuis `manager_permissions` (ligne « externe », rôle manager seul, note dans le tiroir) et leur retrait suit l'ancien chemin de la page Managers (droits + rôle manager), pas `delete-employee` qui les refuserait.
3. **Défaut préexistant de `delete-employee` (non corrigé, edge en lecture seule)** : il n'accepte que barman / videur / manager. Retirer une personne qui n'est QUE hôte VIP ou vestiaire échoue avec « Cet utilisateur n'a pas de rôle staff », et ces deux rôles ne sont jamais retirés. Il exige aussi le rôle owner : dans la Console Manager (`/manager/staff`, même page), le bouton échouait toujours ; il n'y est plus affiché.
4. **« Tout sauf l'argent »** suit le brief : il laisse décochés Finances, Remboursements, Factures, et coche Commandes. La maquette range Commandes dans le groupe Ventes (donc l'excluait). Commandes, Clients et Analyses montrent des montants : à trancher par Paul.
5. **Droit `can_view_hype`** (21ᵉ droit visible) : la maquette n'en a pas de libellé. Rangé dans Clients sous « Prévision Hype » (mot à valider ; l'écran Hype a été retiré le 24/10, la colonne reste).
6. **« Dernière action »** (club) relit `get_venue_staff_activity` (30 jours), la fonction de l'onglet Activité : une lecture de plus à l'ouverture. Pas de colonne côté organisateur (aucune donnée existante).
7. **`OwnerManagers.tsx` n'est pas supprimé** : `App.tsx` l'importe encore. À supprimer par le pilote avec la redirection (ci-dessous). Plus rien d'autre ne l'importe.
8. **Organisateur** : bouton « Lien d'invitation » ajouté (il n'existait que dans la branche organisateur, jamais atteinte, d'`OwnerStaff`) ; rôles videur et vestiaire, l'edge vérifie fondateur / admin d'équipe. Les membres `revoked` ne s'affichent plus (ils apparaissaient « en attente »). L'e-mail d'un admin / éditeur / scanneur reste en français : `invite-org-member` ne lit pas de langue, le champ Langue n'est donc proposé que pour le staff.
9. Aucune vérification à l'écran (pas de serveur permis). Tant que le pilote n'a pas appliqué `R8b-i18n.json`, les textes s'affichent en clés brutes `team.*`.

Vérifié : `npx vitest run src/components/settings/team` (12 tests), `npx eslint` sur les fichiers touchés (0 problème), `tsc -p tsconfig.app.json` sans erreur dans ces fichiers.

## Fichiers

- `src/components/settings/team/managerRights.ts` : colonnes, 4 groupes, préréglages (`applyPreset`, `matchingPreset`, `countGranted`…), pur.
- `src/components/settings/team/teamFilters.ts` : filtres, recherche, `?role=` / anciens `?tab=`, « Dernière action », « envoyée il y a », pur.
- `src/components/settings/team/__tests__/team.test.ts`.
- `src/components/settings/team/{ui.tsx,labels.ts,edge.ts,TeamTable.tsx,InviteDrawer.tsx,ManagerRightsEditor.tsx}`.
- `src/pages/OwnerStaff.tsx` (réécrit), `src/pages/organizer-app/OrgAppTeam.tsx` (réécrit).
- `rapports/R8b-i18n.json` (123 clés `team.*`, FR / EN / ES).

## Avant → après

### Club (`/owner/staff`, `/manager/staff`) et ancienne page Managers

| Avant | Après |
|---|---|
| Titre « Gestion du staff » | « Équipe » + phrase de la maquette |
| Compteur « N actifs » | Compteur sur l'onglet Équipe (membres + invitations) |
| Lien « Plafond Core atteint » vers Abonnement | Gardé sous la phrase ; aussi dans le pied du tiroir d'invitation (bouton grisé) |
| Bouton « Partager un lien staff » (`GenerateOnboardingLinkButton`, 5 rôles, barman masqué) | « Lien d'invitation », mêmes rôles |
| Bouton « Ajouter un employé » | « Inviter quelqu'un » (tiroir) |
| Onglets Équipe / Activité | Inchangés (Activité = `TeamActivityTab` inchangé) |
| Cartes par employé | Une ligne par personne : Personne (photo, nom, e-mail, intitulé), Rôle, Accès (+ « N droits sur 21 » pour un manager), Dernière action, action |
| Intitulé de poste modifiable en ligne | Gardé, sous le nom (crayon, Entrée / Échap) |
| Crayon « Modifier » | « Droits » (manager) ou « Modifier » : tiroir rôles + droits |
| Corbeille (`delete-employee`, confirm navigateur) | « Retirer de l'équipe » dans le tiroir, confirmation dans le tiroir ; masqué en Console Manager (refusé par l'edge) |
| Section « Invitations en attente » (Renvoyer, Annuler) | Lignes de la même liste, pastille « En attente », « Renvoyer » + annuler |
| Bandeau lecture seule collaboration | Gardé ; boutons et actions masqués en lecture seule (comme avant, grisés) |
| Hôte VIP verrouillé « Elite » sans la formule | Gardé (pastille verrouillée dans le tiroir) |
| Barman, responsable Click & Collect | Gardés derrière `DRINKS_PILLAR_LIVE` (masqués) |
| Formulaire d'ajout : e-mail, prénom, rôles cochés, grille de 21 droits | Tiroir : e-mail, prénom facultatif, rôles (plusieurs), préréglages + droits en 4 groupes, langue de l'e-mail (nouveau, `invite-staff` la lisait déjà) |
| **Page Managers** : liste (nom, e-mail, « N permissions »), « Ajouter » (insertion directe d'un compte existant, sans e-mail), « Permissions » (21 interrupteurs, `update` par id), suppression (droits + rôle) | Lignes manager de la même liste, filtre « Managers » ; ajout UNIQUEMENT par invitation e-mail (`invite-staff`) ; « Droits » rouvre le même éditeur (upsert `manager_permissions`, garde `crm_member_limit` lue par `useCrmLimitToast`) ; suppression par le tiroir (ancien chemin pour un manager externe) |
| Pas de filtre ni de recherche | Filtres Tous / Managers / Porte / Vestiaire / VIP (`?role=`), recherche nom ou e-mail |

Droits : les 23 colonnes de `manager_permissions`, 21 visibles. Aucun ajouté, renommé, retiré. Un préréglage ne touche jamais les deux droits boissons masqués.

### Organisateur (`/organizer-app/team`)

| Avant | Après |
|---|---|
| Titre « Équipe & Staff » + phrase | « Équipe » + phrase (fondateur) ou « Votre staff de nuit » (admin d'équipe) |
| Onglets « Équipe » (fondateur) / « Staff Opérationnel » | Une liste ; filtres Tous / Équipe / Staff / Porte / Vestiaire / VIP (Équipe et Staff seulement pour le fondateur) ; `?tab=team|staff` posent le filtre |
| Équipe : e-mail, Actif / en attente, rôle, « Permissions », corbeille | Lignes « Personne / Rôle / Accès » ; un membre actif s'ouvre (« Droits » ou « Modifier ») ; en attente : « Renvoyer » (nouveau, `invite-org-member` `resend`) + annuler (suppression de la ligne, comme la corbeille) |
| Fenêtre « Permissions granulaires » (4 interrupteurs, admin grisé) | Même chose dans le tiroir, écrite au geste |
| Staff : nom, e-mail, rôle, corbeille | Lignes, tiroir avec « Retirer » (confirmation dans le tiroir) |
| Invitations staff en attente (Renvoyer, Annuler) | Lignes de la même liste |
| Carte « Prix du vestiaire » (fondateur, dès qu'un vestiaire existe) | Gardée au-dessus de la liste |
| Deux fenêtres d'invitation (membre : e-mail + rôle ; staff : nom complet, e-mail, poste, langue) | Une fenêtre : le rôle choisi décide de l'edge ; admin / éditeur / scanneur → `invite-org-member` (e-mail seul) ; videur / hôte VIP / vestiaire → `invite-staff` (nom complet obligatoire, langue) |

## À appliquer par le pilote

1. **Textes** : fusionner `rapports/R8b-i18n.json` dans `src/i18n/locales/{fr,en,es}.ts`.
2. **`src/components/app-shared.tsx`** (`buildNavGroups`, entrée `/owner/staff`, l. ~314-319) : titre de l'entrée « Staff » → `t('team.title')` ; retirer la sous-entrée `{ title: t('managers.title'), path: "/owner/managers", … }`. Garder Équipe (`?tab=team`, `isDefault`) et Activité. Si la barre Manager a une entrée Managers, la retirer aussi.
3. **`src/components/org-sidebar.tsx`** (l. ~242-246 et 298-299) : l'entrée garde `/organizer-app/team` ; sous-entrées « Équipe » (`?tab=team`) et « Staff » (`?tab=staff`) restent valides (elles posent le filtre). Proposition : ne garder que l'entrée (une page, une liste), et retirer la règle `PATH_CAPABILITY` `?tab=team` → `manageOrganization` si les sous-entrées disparaissent (la page cache déjà ces lignes au non-fondateur).
4. **`src/App.tsx`** : remplacer `<Route path="managers" element={<OwnerManagers />} />` (l. ~1098) par
   `<Route path="managers" element={<Navigate to="/owner/staff?tab=team&role=manager" replace />} />`,
   supprimer `const OwnerManagers = lazyWithRetry(…)` (l. 137), puis supprimer `src/pages/OwnerManagers.tsx`. Pas de route `/manager/managers` à reprendre.
5. **Aide (mode d'emploi, 3 langues)** :
   - `ohelp.pg.staff.*` (article `staff-creation`) : renommer « Staff » en « Équipe », décrire la liste unique, les filtres, « Inviter quelqu'un », « Droits » ; capture `/help/owner-staff.webp` à refaire.
   - `ohelp.managerOverview.s3b`, `.s4b` (« Personnel → onglet Managers ») et `ohelp.managerPermissions.*` (noms `manage_*` qui ne sont pas ceux de l'écran) : réécrire avec les préréglages et les 4 groupes.
   - `ohelp.dashboardOverview.s6b` (« Staff — Dessous : Équipe, Activité et Managers ») : « Équipe — Dessous : Équipe et Activité ».
   - `ohelp.org.team.*` (article `org-team`) : une liste, filtres, une fenêtre d'invitation ; capture `/help/org-team.webp`.
   - Discours (3 phrases) : « Toute votre équipe est sur une seule page, Réglages › Équipe : managers, videurs, vestiaire, hôtes VIP, et les invitations en attente. Pour ajouter quelqu'un, cliquez « Inviter quelqu'un », choisissez son rôle et, pour un manager, ses droits (Soirées, Tout sauf l'argent, Tout, puis droit par droit) : il reçoit un e-mail et crée son compte. Le bouton « Droits » d'un manager rouvre le même réglage à tout moment. »
6. **Assistant** (`_shared/console-help-articles.ts`, redéployer `owner-assistant`) : article `"managers"` → `path: "/owner/staff?tab=team&role=manager"` et snippet au discours ci-dessus (« plus de page Managers ») ; articles en `/owner/staff` (« Rôles du staff », « Plusieurs personnes au même poste », compte personnel, alertes push) : remplacer « Staff » par « Équipe » là où le menu est nommé.

## À regarder à l'écran

- `/owner/staff` sombre et clair, 375 px (colonnes Accès / Dernière action repliées, accès sous le nom, actions visibles) et grand écran.
- Filtre Managers depuis `/owner/staff?role=manager` ; puis `/owner/managers` une fois la redirection posée.
- « Inviter quelqu'un » → Manager → chaque préréglage coche le bon nombre (7, 18, 21) ; un droit décoché retire la pastille du préréglage ; plusieurs rôles d'un coup.
- « Droits » d'un manager existant : enregistrer, relire ; compte Yuno CRM au plafond d'équipe : message de l'offre.
- Invitation en attente : « Renvoyer », annuler ; personne déjà dans le rôle : message « rien n'a été envoyé ».
- Console Manager `/manager/staff` (pas de « Retirer »).
- `/organizer-app/team` en fondateur et en admin d'équipe (pas de lignes ni de rôles Équipe pour l'admin), `?tab=team` et `?tab=staff`, carte Prix du vestiaire, invitation éditeur (pas de nom ni de langue) puis videur (nom obligatoire, langue).

## Corrections après revue (`revues/vague-3-reglages.md`)

- **I1 / D8, compte Yuno CRM pur** (`useAccountProduct().isCrm`) : `/owner/staff` ne propose que Manager (invitation et édition), filtres Tous / Managers, pas de « Lien d'invitation », pas d'onglet Activité ni de colonne Dernière action (la lecture `get_venue_staff_activity` n'est plus faite). Phrase d'en-tête propre (`team.sub.crm`). Un rôle de porte déjà porté reste affiché dans le tiroir pour pouvoir le retirer. Billetterie et Billetterie + CRM ne changent pas.
- **Barman** : une personne qui porte ce rôle reste listée. La pastille « Barman » et l'accès « Bar » ne s'affichent que si `DRINKS_PILLAR_LIVE` est vrai (`shownRoles`) ; si c'est son SEUL rôle, la ligne porte la pastille neutre « Staff » (club et organisateur) et « Retirer de l'équipe » reste disponible. Le choix Barman n'apparaît plus dans le tiroir quand le pilier est en pause.
- **Pluriels** : « Invitation envoyée il y a N jour(s) » et « N droit(s) sur M » passent par `fmtPlural` (`sentAgo`, `rightsCountText`), nouvelle clé `team.rights.countOne`.
- **Tiret cadratin** : la cellule vide de « Dernière action » ne montre plus « — ».
- **Console Manager** : la base ne rend au manager que sa propre ligne de droits ; les lignes des autres managers ne s'ouvrent plus (plus de « Droits » vides qui finissaient en refus).
- Textes ajoutés directement dans `src/i18n/locales/{fr,en,es}.ts` (et le JSON) : `team.sub.crm`, `team.rights.countOne`, puis ceux de la section suivante.

**Non changé, en attente du fondateur** :
- **I3** : pour fermer le contournement, `supabase/functions/invite-staff/index.ts` (branche `manager_permissions`) doit refuser qu'un appelant non propriétaire accorde un droit qu'il n'a pas (le serveur est en cours de fermeture par un autre agent, code `manager_cannot_grant`) ; sinon retirer `can_manage_staff` du préréglage « Tout sauf l'argent » dans `managerRights.ts`.
- **I4** : poser `block_support_session_write` sur `manager_permissions`, `staff_invitations` et `org_members` (ou un trigger qui refuse en session d'assistance les droits d'argent) et `supportSessionFor()` dans `invite-staff`, `invite-org-member`, `delete-employee` (code `support_session_forbidden`, déjà traduit à l'écran).

## Décisions de Paul du 16/12

1. **Un manager ne donne jamais un droit qu'il n'a pas.** Console Manager : les droits que la personne connectée n'a pas sont grisés (infobulle `team.rights.notYours`, phrase `team.rights.limitedHint`), les préréglages ne cochent que les droits donnables (`applyPreset(…, grantable)`) et laissent un droit non donnable tel qu'il est en base. Ses propres droits et ceux des autres managers ne s'ouvrent pas ; elle ne retire pas un manager. Le propriétaire n'est pas limité. Codes `manager_cannot_grant` et `support_session_forbidden` traduits en trois langues (`team.err.cannotGrant`, `team.err.supportSession`) pour une invitation, un enregistrement de droits, une annulation ou un retrait (`teamErrorKey`, lit le code ou le message).
2. **Retirer** : réaffiché dans la Console Manager pour le staff de porte (tiroir d'une personne sans rôle manager). Il ne marchera qu'une fois `delete-employee` élargi côté serveur.
3. **Droits retirés de l'éditeur** (colonne gardée, valeur existante préservée à l'enregistrement et jamais touchée par un préréglage) :

   | Droit | Décision | Pourquoi (vérifié) |
   |---|---|---|
   | Prévision Hype (`can_view_hype`) | retiré | `/owner/hype` et `/manager/hype` redirigent vers Analyses › Ventes ; composants supprimés le 24/10 ; aucune fonction serveur ne lit ce droit (seulement la colonne et un libellé de journal) |
   | Organisateurs (`can_manage_organizations`) | retiré | `/manager/organizations*` supprimées (commentaire dans `App.tsx`), la tuile menait à une page inexistante, aucune fonction serveur ne lit ce droit |
   | E-mails et campagnes (`can_manage_crm`) | masqué tant que le marketing est en pause | aucune page `/manager/crm` ; campagnes, SMS, push en pause (`TICKETS_MARKETING_LIVE = false`) |
   | Fidélité (`can_manage_loyalty`) | masqué pendant la pause | `/…/loyalty` renvoie à l'accueil (`ticketsMarketingHidden`) |
   | Promoteurs (`can_manage_promoters`) | masqué pendant la pause | `/…/promoters` renvoie à l'accueil |
   | DJ (`can_manage_djs`) | masqué pendant la pause | `/…/djs` renvoie à l'accueil |
   | Carte, Upsells | masqués (inchangé) | pilier boissons en pause |
   | Rareté (`can_manage_scarcity`) | **gardé** | `/owner/scarcity` et `/manager/scarcity` existent, visibles pendant la pause (commentaire de `ticketsMarketing.ts`) |
   | Soirée en direct (`can_view_live`) | gardé | `/manager/live` existe |
   | Finances (`can_view_finance`) | gardé | pas de page dans la Console Manager (voir plus bas), mais il ouvre les montants (Analyses, `analytics_scope_gate`) et la tuile Assistants IA |

   Visibles aujourd'hui : 15 droits (Soirées 7, Ventes 4, Clients 2, Équipe et lieu 2). « Tout sauf l'argent » en coche 12. Relancer le marketing (`TICKETS_MARKETING_LIVE`) les fait revenir sans autre changement.
4. **Console Manager, premier alignement** (`src/pages/ManagerDashboard.tsx`, aucune route ni droit ajouté, `App.tsx` non modifié) : tuiles rangées sous les cinq groupes du menu club (Vue d'ensemble, Soirées, Ventes, Marketing & CRM, Réglages, titres `sidebar.group.*`), dans l'ordre du menu, avec ses libellés (Analyses, Live Night, Soirées, Rareté & FOMO, Billetterie, Guest List, Tables VIP, Service VIP, DJs, Commandes, Facturation, Clients, Fidélité, Promoteurs, Mon établissement, Équipe, Assistants IA). Retirées car elles menaient à des adresses sans route : **Finances** (`/manager/finance`), **CRM** (`/manager/crm`, et elle échappait au filtre de la pause), **Organisateurs** (`/manager/organizations`). Les couleurs de tuile, jamais lues, sont retirées.

### Console Manager : ce qui manque encore

| Page du club | Droit qui devrait l'ouvrir |
|---|---|
| Paiements (`/owner/billing`) et Comptabilité (`/owner/accounting`) | Finances (`can_view_finance`) ; aujourd'hui ce droit n'ouvre aucune page |
| Collaborations (`/owner/collaborations`) | Organisateurs (`can_manage_organizations`, retiré de l'éditeur faute de page) ou Soirées |
| Codes promo (`/owner/promo-codes`) | Billetterie (`can_manage_tickets`) |
| Soirées récurrentes (onglet de `/owner/events`) | déjà dans Soirées si la page Manager le montre : à vérifier à l'écran |
| E-mails, SMS, push, publicités, intégrations, agences, réserver un DJ | E-mails et campagnes / Promoteurs / DJ, à la reprise du marketing |
| Notifications, Aide, Support, Accès assisté (`/manager/notifications`, `/help`, `/support`, `/support-access`) | routes existantes sans tuile : pas de droit nécessaire, à ranger dans un menu Manager |

Vérifié : `npx vitest run src/components/settings/team` (16 tests), `tsc -p tsconfig.app.json` sans erreur dans ces fichiers, eslint sans problème sur `src/components/settings/team`, `OwnerStaff.tsx`, `OrgAppTeam.tsx`, `ManagerDashboard.tsx`. Rien vu à l'écran.

## Branchement serveur (`R-equipe-serveur.md`)

- **Retraits** : « Retirer de l'équipe » passe toujours par `delete-employee` avec `venueId` (`callRemove`, `edge.ts`), manager « externe » et staff de porte en Console Manager compris ; l'écriture directe sur `manager_permissions` / `user_roles` du retrait est supprimée. Reste direct : décocher UN rôle dans le tiroir (`user_roles` + `manager_permissions` de ce club), que `delete-employee` ne sait pas faire rôle par rôle (la garde SQL le borne côté base).
- **Refus traduits** (3 langues dans les locales) : `manager_cannot_remove` (`team.err.cannotRemove`) à côté de `manager_cannot_grant` et `support_session_forbidden` ; la précision du serveur (`reason` / `rights` d'une fonction, DETAIL SQL : `self`, `not_manager`, `scope`, liste de droits) ajoute une phrase (`team.err.detail.*`, droits nommés par leurs libellés) ; testé (`parseTeamErrorDetail`, `teamErrorText`).
- **Invitation d'un manager** : `manager_permissions` est l'objet `ManagerRights`, construit par `emptyRights()` / `rightsFromRow()`, donc uniquement les 23 colonnes `can_…`, toutes booléennes (vérifié dans le tiroir d'invitation et l'éditeur de droits) ; l'upsert d'édition met `user_id` et `venue_id` à côté de ces seules clés.

## Corrections après la revue de sécurité (I3, M7)

- **I3, retrait d'un rôle** : un rôle décoché dans « Modifier » passe par `delete-employee` avec `{ userId, venueId, roles }` (`callRemoveRoles`, `edge.ts`) ; la page n'écrit plus jamais `user_roles` ni `manager_permissions` pour un retrait. La section « Corrections après revue de sécurité » de `R-equipe-serveur.md` n'existait pas encore : la forme est à confirmer, et `delete-employee` ne lit pas encore `roles` (sans `employeeId`, une version qui l'ignore répond « Employee ID requis » au lieu de retirer toute la personne). Un rôle AJOUTÉ passait déjà par `invite-staff`, jamais par une écriture directe.
- **Chaque écriture lit son erreur ET son nombre de lignes** (`.select()`) : droits d'un manager (seulement s'ils ont changé), annulation d'invitation (club et orga), Click & Collect, droits et retraits d'équipe orga (`org_members`, `org_staff`). Zéro ligne = « Rien n'a été enregistré » (`team.err.nothingUpdated`), jamais « mis à jour » ; rien de changé = fermeture sans message.
- **M7** : `team.err.supportSession` dit « En accès assisté, Yuno ne peut pas créer ni modifier un manager, un admin ou un éditeur. Le staff de porte reste possible. » (FR/EN/ES, locales + `R8b-i18n.json`). Contrôles : 18 tests verts, tsc sans erreur, eslint propre.
