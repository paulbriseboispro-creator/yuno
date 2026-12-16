# V1 Console : où on en est (16/12, midi)

Pour reprendre dans une nouvelle session : lire ce fichier, puis `PLAN.md` et `REGISTRE.md`.

## Fait et commité sur la branche `v1/socle` (rien poussé, rien en ligne)

- `c72dab8b` vague 0, le socle : pleine largeur, squelette animé, kit de style, « Club ».
- `4571648c` vague 1, retraits sans décision : aperçu, documents d'accès, DJ Yuno du line-up, seuil du billet,
  Parcours client, onglets Commandes, badges « Nouveau ».

## En cours, NON commité (fichiers modifiés dans le dossier de travail)

Décisions de Paul du 16/12 : tout briefing retiré, toute radio retirée, Liste privée retirée, marque blanche et
commission retirées des écrans pros MAIS l'admin doit pouvoir masquer un club ou un organisateur.
Compté en base : personne n'a la commission ; marque blanche = « ZZG » et le club démo « Yuno » seulement.
Donc aucune remise à zéro, ces deux-là restent masqués.

| Lot | Agent | État au moment de la coupure | Rapport |
|---|---|---|---|
| Xb briefing + radio | Opus | TERMINÉ | `rapports/Xb.md` |
| Y1a Analyses, Ventes | Sonnet | TERMINÉ | `rapports/Y1a.md` |
| Y1b Analyses, Trafic / Communauté / Gratuits | Sonnet | TERMINÉ | `rapports/Y1b.md` |
| Xa réglages, masquage admin, Liste privée | Opus | TERMINÉ. Migration `20270115100000_admin_account_discovery_hidden.sql` écrite, NON appliquée | `rapports/Xa.md` |
| Y2a Clients + fiche | Sonnet | TERMINÉ | `rapports/Y2a.md` |
| Y2b Segments + Imports | Sonnet | TERMINÉ | `rapports/Y2b.md` |

Un lot sans rapport = à relancer avec le même brief (`BRIEF-RESTYLE.md` pour Y2a / Y2b ; pour Xa, le brief est
dans `PLAN.md` § R6, E3 + les décisions ci-dessus).

## Ce qu'il reste à faire sur cette vague, dans l'ordre

1. Vérifier que Xa, Y2a, Y2b ont rendu leur rapport ; sinon relancer.
2. Passe « aide » (Sonnet) : mode d'emploi ×3 langues et `console-help-articles.ts` pour briefing, radio,
   marque blanche, commission, Liste privée (les mentions sont listées dans `rapports/Xa.md` et `Xb.md`).
   Retirer aussi l'outil `set_night_brief` de `owner-assistant` (source seulement).
3. Couleurs de série des graphiques : Y1b a remplacé l'orange par `--ya-red-400`, Y1a a gardé
   `--ya-tangerine-500`. Rétablir une teinte distincte et la même règle dans les deux (une couleur de série
   porte un sens).
4. Contrôles, un à la fois : `npm run build`, eslint sur les fichiers touchés, `npx vitest run`.
5. Deux revues Opus indépendantes : retraits (Xa, Xb) et restyle (Y1a, Y1b, Y2a, Y2b, inventaire coché
   élément par élément). Écrire `revues/vague-1b.md` et `revues/vague-2.md`, corriger.
6. Captures (`scripts/demo/drive.mjs`, serveur `yuno-dev-8097`) : Analyses (chaque onglet), Clients, fiche,
   Segments, Imports, Staff, Live Night, Mon établissement, en sombre et en clair, club et organisateur.
7. Mettre `REGISTRE.md` à jour, commiter, rendre compte à Paul.

## Ensuite

Vague 3, les refontes (une maquette validée par Paul avant tout code). Décisions encore ouvertes, `PLAN.md` § 7 :
check-in organisateur (1), nom de la 2e sous-page de Mon établissement (2), journal d'Assistance (3),
Commandes en liste unique (8), séance Paiements (9), Console Manager (10).

À faire à la mise en ligne, avec l'accord de Paul : redéployer `owner-assistant`, appliquer la migration du
masquage admin si Xa en a écrit une, mettre `CLAUDE.md` à jour.

## Mise à jour 16/12, 12 h 10 (limite d'usage atteinte, session coupée ici)

- Les six lots sont TERMINÉS et commités : `7ef82d32` (contrôlé : build, lint, 2 862 tests ; PAS relu).
- Lancés et peut-être coupés avant la fin : passe aide (`rapports/aide-1b.md`), revue retraits
  (`revues/vague-1b.md`), revue restyle (`revues/vague-2.md`). Un fichier absent = agent à relancer.
  La passe aide a pu laisser des fichiers modifiés non commités (`git status`).
- **À CORRIGER EN PREMIER** : `/owner/clients` et `/organizer-app/clients` lèvent une erreur React dans
  `OverviewSkeleton` (composant `Skel`, `src/tickets/clients/ClientsPage.tsx` ou `src/pages/TicketsClients.tsx`),
  vue à la capture après le restyle Y2a. La page n'a pas pu être capturée.
- Captures prises : `captures/vague-2/` (8 écrans sur 10, non regardées).
- Étapes 3, 5, 6, 7 de la liste ci-dessus restent à faire.

## Mise à jour 16/12, 14 h 50 : vagues 1b et 2 terminées

Passe aide faite, deux revues Opus faites et corrigées, contrôles au vert, tout commité sur `v1/socle`.
L'alerte « erreur React sur Clients » était un simple avertissement de clé, corrigé.
Reste de ces vagues : captures en thème clair, Console Organisateur et téléphone ; retouches listées dans
`REGISTRE.md`. Prochaine étape : vague 3, les refontes, une maquette validée par Paul avant tout code.

## Mise à jour 16/12, 16 h 40 : vague 3, équipe Ventes construite et relue

Commandes (liste unique, tiroir, remboursement en 3 étapes) et Paiements (direction B) sont commités sur
`v1/socle`. Détail et restes : section « Vague 3, équipe Ventes » de `REGISTRE.md`.
Équipes suivantes de la vague 3 : Réglages, Soirées, Suivi (une maquette validée par Paul avant tout code).

## État à la coupure du 16/12, 17 h 10 (crédits)

**En ligne** (main = 820873b0) : vagues 0, 1, 1b, 2, et vague 3 Ventes (Commandes, remboursement, Paiements).
Migration `20270115100000` appliquée (masquage admin). `owner-assistant` redéployé. Remboursement vérifié en
ligne sur la démo jusqu'à l'étape 3, sans cliquer le bouton final. Apps iPhone (OTA) NON mises à jour.

**Maquette Réglages validée** (`maquettes/reglages.html`) avec ces décisions de Paul :
- Profil public : bannière et logo superposés comme chez l'organisateur, UNE seule description.
- Assistants IA : connexion simple + ce qu'on peut demander ; pas de suivi ; « Créer une soirée » et
  « Mettre en vente » en « Bientôt ».
- Équipe : page Managers supprimée, tout par « Inviter quelqu'un », trois préréglages de droits. Accordé.
- Journal d'Assistance : migration accordée (détail de chaque changement, billets, profil, campagnes).
- Par défaut, non contesté : « Publier » reste possible avant la fin des 4 étapes ; pas de « Retirer ma page » ;
  2e sous-page nommée « Adresse et informations légales » (une clé i18n).

**Trois agents Opus lancés, NON commités, fichiers peut-être à moitié écrits** :
1. R2 + R3 + R7 → `src/components/settings/establishment/`, `settings/ai/`, enveloppes `OwnerVenue.tsx`,
   `OrgAppProfile.tsx`, menus, `App.tsx`, i18n, aide. Rapport attendu : `rapports/R2-R3-R7-reglages.md`.
2. R8b Équipe → `src/components/settings/team/`, `OwnerStaff.tsx`, `OrgAppTeam.tsx`. N'édite ni i18n ni menus :
   textes dans `rapports/R8b-i18n.json`, section « À appliquer par le pilote » dans `rapports/R8b-equipe.md`.
3. R9 Assistance → `src/components/settings/support/`, `src/lib/supportJournal.ts`, migration NON appliquée
   `supabase/migrations/20270116100000_support_audit_detail.sql`, smoke `scripts/demo/smoke-support-journal.sql`.
   Textes dans `rapports/R9-i18n.json`, rapport `rapports/R9-assistance.md`.

**Pour reprendre** : `git status` ; si un rapport d'agent manque, son travail est incomplet (relancer l'agent avec
le même brief, il est dans la conversation, ou repartir de `git checkout -- <fichiers>` pour ce lot). Puis :
fusionner les deux JSON de textes dans fr/en/es, appliquer les sections « À appliquer par le pilote », build,
eslint sur les fichiers touchés, vitest, revue Opus indépendante, répéter la migration à blanc
(`supabase db query --linked -f` : BEGIN + migration + smoke + ROLLBACK), captures club et organisateur, commit.
Ne PAS utiliser `supabase db push` (l'historique local diffère : 20261219100000 n'existe qu'en base) : appliquer
le fichier par `db query` puis insérer la ligne dans `supabase_migrations.schema_migrations`.

**Reste du plan après les Réglages** : équipe Soirées (E1 guest list, E2 billetterie, E6b Rareté & FOMO, E7b Live
Night, E4 check-in organisateur à décider), équipe Suivi (A3 En direct, C4 Avertis / Meilleurs clients / Origines),
puis assemblage (captures clair et téléphone, retouches du registre, aide et CLAUDE.md, recette, OTA).

## État à la coupure du 16/12, 18 h 10 (crédits) : Réglages presque finis, RIEN de commité ni en ligne pour ce lot

**Construit, non commité** (voir `git status`) : R2 frise, R3 deux sous-pages, R7 Assistants IA
(`src/components/settings/establishment/`, `settings/ai/`), R8b Équipe (`settings/team/`, `OwnerStaff.tsx`,
`OrgAppTeam.tsx`, `OwnerManagers.tsx` supprimé), R9 Assistance (`settings/support/`, `src/lib/supportJournal.ts`).
Textes fusionnés dans fr/en/es, menus et aide assemblés (`rapports/R-assemblage.md`).
Contrôles AVANT les corrections de revue : build OK, lint 0, 2 929 tests. À REFAIRE après les corrections.

**Revue Opus** : `revues/vague-3-reglages.md`. Bloquant B1 (fusion du journal) CORRIGÉ et répété à blanc OK
(3 lignes, SMOKE_OK). Migration `20270116100000_support_audit_detail.sql` prête, NON appliquée.

**Décisions de Paul (16/12, 17 h 50)** :
1. Un manager ne donne jamais un droit qu'il n'a pas : fermer côté serveur.
2. Accès assisté : interdit de créer / modifier manager, admin, éditeur.
3. Étape « Billetterie » de la frise renommée « Vente » (billets OU guest list OU tables ouverts).
4. `delete-employee` : tout rôle retirable, par propriétaire ou manager « Gérer le staff ».
5. La page Hype n'existe plus : retirer ce droit de l'éditeur, vérifier chaque droit ; premier alignement de la
   Console Manager sur le menu du club (sans refonte ni nouveau droit), lister ce qui manque.
6. Bannière de l'éditeur au VRAI format client : 4/3, logo carré arrondi à cheval (fait par l'agent, non vu à l'écran).

**Quatre agents Opus en cours au moment de la coupure (peuvent être à moitié écrits)** :
- établissement (a682…) : corrections de revue (I6, description, nom propriétaire seul, orphelins) + étape « Vente ».
- équipe (aa5b…) : corrections de revue (CRM = manager seul, Barman masqué) + décisions 1, 4, 5 côté écran.
- serveur (ae23…) : migration NON appliquée `20270117120000_team_rights_guards.sql`, edge `invite-staff`,
  `accept-staff-invitation`, `invite-org-member`, `delete-employee`, smoke `scripts/demo/smoke-team-rights.sql`,
  rapport `rapports/R-equipe-serveur.md`.
Les relancer par SendMessage (« reprends là où tu t'es arrêté, relis git status ») si un rapport manque.

**Reste avant mise en ligne (Paul a dit : publier les Réglages à la fin, puis pause)** :
build, eslint sur fichiers touchés, vitest ; revue Opus de la partie serveur ; répétitions à blanc des deux
migrations (`node scripts/crm-bench/rehearse.mjs <smoke> <migration>`, une à la fois) ; captures club + orga
(profil au format 4/3, Équipe, Assistance, IA, Console Manager) ; commit ; push `v1/socle:main` ; appliquer les
deux migrations par `supabase db query --linked -f` + ligne dans `schema_migrations` (PAS `db push`) ; déployer
`owner-assistant`, `invite-staff`, `accept-staff-invitation`, `invite-org-member`, `delete-employee` après
`python3 scripts/deno-check-edge.py` ; vérifier en ligne ; compte rendu à Paul avec la liste des droits retirés
et « Console Manager : ce qui manque encore ». Ensuite PAUSE (Paul a un autre sujet urgent).

## Coupure du 16/12, 18 h 45 (limite d'usage atteinte) : Réglages construits et corrigés, NON commités, NON en ligne

Tous les agents ont rendu : établissement + frise « Vente » + IA, Équipe + Console Manager, Assistance + journal,
serveur (droits). Contrôles relancés après corrections : voir la sortie du dernier build / lint / vitest
(à REFAIRE de toute façon, un agent Équipe branchait encore le retrait sur `delete-employee` à la coupure).

Migrations prêtes, NON appliquées :
- `20270116100000_support_audit_detail.sql` : répétée à blanc OK (SMOKE_OK, 3 lignes).
- `20270117120000_team_rights_guards.sql` : PAS encore répétée. Le smoke `scripts/demo/smoke-team-rights.sql`
  avait une faute (`text[] || 'a'`), corrigée en `array_append` ; le relancer :
  `node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-team-rights.sql 20270117120000_team_rights_guards.sql`
  (attendu : SMOKE_OK étapes a,b,f,c,d,e).

Reste, dans l'ordre : vérifier que l'agent Équipe a fini (`rapports/R8b-equipe.md`) ; build + eslint + vitest ;
répéter la migration des droits ; revue Opus de la partie serveur (migration `…117…`, 4 edge, `OwnerStaff.remove`) ;
captures club + orga + Console Manager (bannière 4/3, frise « Vente », Équipe, Assistance, IA) ; commit ; push
`v1/socle:main` ; appliquer les deux migrations (db query + ligne `schema_migrations`, pas `db push`) ; déployer
`owner-assistant`, `invite-staff`, `accept-staff-invitation`, `invite-org-member`, `delete-employee` ; redéployer
le Worker se fait par le push ; vérifier en ligne ; compte rendu ; PAUSE demandée par Paul.

À dire à Paul dans le compte rendu : droits retirés de l'éditeur (Hype, Organisateurs ; masqués : E-mails et
campagnes, Fidélité, Promoteurs, DJ) ; Console Manager : Paiements, Comptabilité, Collaborations, Codes promo sans
accès ; deux trous serveur de plus fermés (invitation écrite en direct, `venue_id` glissé dans les droits).

## 16/12 soir : Réglages EN LIGNE (main = fusion `716705da`), PAUSE demandée par Paul

En ligne et vérifié sur yunoapp.eu avec la démo : Mon établissement / Mon organisation (bannière 4/3, frise « Vente »),
Équipe (ancienne adresse Managers redirigée), Assistance Yuno (journal), Assistants IA.
Base : `20270116100000_support_audit_detail` et `20270117120000_team_rights_guards` appliquées (la seconde renommée :
`20270117100000` était déjà prise sur main par la porte des tables VIP). Répétées à blanc avant (13 cas pour les droits).
Fonctions déployées : `invite-staff`, `accept-staff-invitation`, `invite-org-member`, `delete-employee`, `owner-assistant`.
Contrôles : build, eslint 0, vitest 2 977, tsc, deno-check 5/5. Revue de sécurité : `revues/vague-3-equipe-serveur.md`
(0 bloquant, I1 à I4 corrigés, M6 et M8 laissés).

Non vérifié : retrait d'un membre et décochage d'un rôle joués pour de vrai en ligne (la démo est protégée) ; thème
clair et téléphone ; acceptation d'une invitation de bout en bout par la fonction.

À trancher avec Paul à la reprise :
- Console Manager : Paiements, Comptabilité, Collaborations, Codes promo sans accès manager.
- « Barman Démo » apparaît avec le rôle « Staff » et aucun accès (pilier boissons en pause) : le masquer ?
- Assistance : la liste dit « Préparer et envoyer une campagne e-mail » alors que le marketing est en pause.
- M6 : un propriétaire peut donner le rôle manager à n'importe quel compte (règle ancienne). M8 : `crm_team_set_role`.
- Une invitation d'organisation n'est pas revérifiée contre son émetteur à l'acceptation.
- Captures d'aide périmées ; policy `support_audit_select` lisible en brut.

Reste du plan après la pause : équipe Soirées (E1, E2, E6b, E7b, E4), équipe Suivi (A3, C4), assemblage (clair,
téléphone, aide, CLAUDE.md, recette, OTA des apps iPhone).
