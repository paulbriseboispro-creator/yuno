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
