# Espace de collaboration v3 — journal

Chantier : ce que chaque partie voit et fait APRÈS l'acceptation d'une soirée partagée (hub, page de la soirée,
espace invité). Design seulement, en attente de la validation de Paul.
Branche : `claude/collab-espace-design-76f12d`, partie de `f68f1186` (parcours d'invitation v3, mots repris tels quels :
« Opérations », « Promotion », « s'occupe de », « Qui reçoit l'argent », « Tu vois toutes les ventes et les revenus »).
Captures : `maquette/captures-espace-v3/`.

## 30/11 — Étape 1 : l'existant (lecture)
- Une même soirée s'ouvre sur trois pages selon le rôle : `CollabEventDetail` (club `/owner/collab/event/<id>`,
  orga `/organizer-app/events/<id>`, 1 300 lignes, frise de contrat à six étapes, panneau argent à pourcentages,
  cycle de paiement Stripe), `CoorgEventPanel` (`/coorg/<id>`), et l'espace invité `/invite/<id>` (six onglets).
- Hub : jusqu'à quatre boîtes « à traiter » (propositions, avenants, co-organisation, invitations invité) puis des cartes
  à pastille d'étape de contrat (`collabNightStep`, 12 états).
- La page ne dit nulle part « ce qui te reste à faire » selon ta part ; les outils sont des tuiles pour tous.

## Ce que chaque partie doit pouvoir faire (« complet »)
**Les deux parties, toujours** : voir la soirée, toutes ses ventes (billets, tables, guest list), le CA et à qui va
l'argent ; voir qui s'occupe de quoi ; s'écrire (messages) ; copier le lien, voir la page publique ; ouvrir
« Toutes les ventes » et « Qui fait vendre ? » ; demander une pause ou l'arrêt.
**Celui qui tient Opérations** : billetterie (billets, rounds, packs, Complet), guest list, tables VIP (zones,
formules, plan), Service VIP, porte (équipe, scan).
**Celui qui tient Promotion** : page (titre, description, affiche, genres, line-up), liens de partage, codes promo,
promoteurs (quand le marketing reviendra ; caché tant que `TICKETS_MARKETING_LIVE` est faux).
**Celui qui reçoit l'argent** : relier son compte bancaire (Stripe), encaisser billets et tables, rembourser, factures.
**L'autre** : voit toutes les ventes et les revenus ; un remboursement se demande à celui qui reçoit.
**Le créateur** : garde la main sur tout (il peut ouvrir les outils de l'autre ensemble) ; change qui s'occupe de quoi
et qui reçoit l'argent (tant que rien n'est vendu) ; ajoute une autre organisation.
**L'espace invité (sans Console)** : la même page en lecture (outils en « Voir »), ses ventes et revenus, la porte,
les infos ; un lien pour ouvrir son compte.

## 30/11 — Étape 2 : prototype dans la vraie app (rien en base, rien poussé)
- `src/components/collab-space/model.ts` : le modèle d'une soirée vue par une partie, règles pures (à qui le tour,
  liste « à faire » par ensemble, le créateur garde la main). Tests `src/lib/__tests__/collabSpace.test.ts` (3 verts).
- `CollabNightSpace.tsx` : la page, MÊME structure pour les deux côtés : en-tête · « Maintenant » (4 temps Préparer /
  Vendre / Le soir J / Bilan à la place des six étapes du contrat, ce qui te reste à faire avec UN bouton rouge, ce qui
  attend l'autre en gris) · trois chiffres (Attendus, CA de la soirée, L'argent va à) · « Qui s'occupe de quoi »
  (Opérations / Promotion, l'outil de ta part = « Ouvrir », celui de l'autre = « Voir » en lecture, jamais un bouton
  mort) · « Où en est la vente » · colonne droite : L'argent, Messages, « Plus d'options » replié.
- `CollabHubSpace.tsx` : une seule zone « À traiter » (invitations reçues, demandes, et « à toi » de chaque soirée),
  une liste de soirées avec la pastille du tour (« À toi · 2 choses », « À Casanova », « Invitation envoyée », « En vente »).
- `GuestSpaceV3.tsx` : l'espace invité réduit à 4 onglets (La soirée, Ventes, Porte, Infos), la vue d'ensemble = la page.
- Points d'entrée (développement seulement) : `?v3=<scénario>` sur la page de soirée, `?v3=1` sur le hub, `/invite/v3`.
  Données d'exemple dans `src/components/collab-space/bench/` (exclu de git), lues par `bench.ts`.
- Captures 01 à 10 (bureau et téléphone, sombre). Contrôles : types 0 erreur sur les fichiers touchés, eslint 0 erreur,
  tests verts. Textes en français seulement (prototype).

## Ce qui sort du cas courant : où c'est rangé
| Aujourd'hui | Où dans la v3 |
|---|---|
| Contrat Yuno (pourcentages, signatures), barème et décompte de fin de soirée, virements suivis | « Plus d'options › Passer par un contrat Yuno » ; une soirée qui en a un garde ses cartes actuelles (décompte, virements) sous la carte L'argent |
| Co-organisation à 3 et plus | « Plus d'options › Ajouter une autre organisation » ; la page Co-organisation reste joignable |
| Changer la répartition (avenant) | « Plus d'options › Changer qui s'occupe de quoi / qui reçoit l'argent » (créateur) |
| Pause / suppression | « Plus d'options › Mettre en pause ou arrêter » |
| Analyses de soirée, bilan, verdict | Lien depuis « Où en est la vente » vers les Analyses (soirée choisie) |
| Objectif commun | Retiré de la page (peu utilisé) — à confirmer par Paul |
| Onglets Marketing et Argent de l'espace invité | Rangés dans la page (Promotion, L'argent) |

## À coder si Paul valide
Écrans
1. Remplacer `CollabEventDetail` et la page Co-organisation (pour une soirée à deux) par `CollabNightSpace`, alimentée par
   UNE lecture ; garder les cartes contrat / décompte / virements quand la soirée en a un.
2. Hub : `CollabHubSpace` à la place de la liste et des quatre boîtes (elles deviennent des lignes de « À traiter »).
3. Espace invité : 4 onglets, vue d'ensemble = la page.
4. « Voir » en lecture : brancher `CollabPreviewDialog` / aperçus existants sur chaque outil de l'autre.
5. Trois langues, mode d'emploi `ohelp.*`, article de l'assistant, `docs/DESIGN_SYSTEM.md` §13.
Serveur
6. Une RPC `get_collab_night_space(event)` : parties, ensembles (`collab_responsibilities`), encaisseur
   (`revenue_split_rules`), ventes par pilier (formules de `fees.ts`), et l'état « prêt » de chaque outil (billets en
   vente, formules et plan, équipe de porte, page complète, liens, Stripe de l'encaisseur). Gardée par `event_parties`.
7. Le montant est montré au partenaire qui ne reçoit pas (`coorg_sees_event_money` le fait déjà pour un partenaire
   principal) ; à faire dans les Analyses du club (décision 6 du bilan).
8. Une RPC du hub qui rend, par soirée, le tour (même règle que `nightTurn`) et la zone « À traiter ».
9. Messages : le fil existant (`CollabMessageThread`) ; changer qui s'occupe de quoi = l'écriture de
   `collab_responsibilities` par le créateur (aujourd'hui seulement par avenant).

**Arrêt : en attente de la validation de Paul.**

## 30/11 — Choix de Paul : « Ouvrir » et les volets de lecture
- **« Ouvrir » = l'outil réel, sur cette soirée, dans un NOUVEL onglet**, avec le bandeau « Retour à la collaboration »
  (`collabToolHref`). Cibles : billetterie `?event=`, guest list `?event=`, tables `?event=`, Service VIP `?event=`, porte
  de la soirée (`/owner/live?event=` · `/organizer-app/checkin?event=`, à faire accepter par ces pages), formulaire de la
  soirée, liens de la soirée, codes promo `?event=` (filtre à ajouter).
- **Lecture seule = un VOLET dans la page de la soirée** (choix de Paul), jamais l'éditeur grisé ni une page à part :
  à droite sur ordinateur, depuis le bas sur téléphone, bouton « Demander à <partenaire> » en pied (ouvre les Messages).
  `ToolPeek.tsx` + `peekModel.ts`, huit volets : Billetterie (packs, rounds, prix, vendus / stock, état, « s'ouvre
  quand… », boisson offerte, heure limite), Guest list (listes, tenue par, quota, inscrits), Tables VIP (plan de salle
  réservée / promise / libre, formules, mode de paiement), Service VIP (réservations, table, statut), Porte (qui attend,
  équipe et son état), Page (aperçu public, description, line-up, infos), Liens de partage (par partie, clics, ventes),
  Codes promo (avec l'avertissement « un code réduit aussi les ventes de l'autre partie »).
- Le créateur voit « Voir » sur les outils de l'autre, plus un petit « Ouvrir » (il garde la main).
- **Analyses : jamais de volet.** Bouton « Analyses de la soirée » (vraie page Analyses de cette soirée, nouvel onglet)
  pour les DEUX parties. Serveur à faire : le club partenaire doit y voir le CA (aujourd'hui 0 €, décision 6 du bilan).
- Captures 11 à 20 (volets, bureau ; billetterie et liens au téléphone).

Serveur ajouté à la liste « À coder » : une lecture par volet (ou une seule `get_collab_tool_peek(event, tool)`), gardée
par `event_parties`, qui rend aussi les billets cachés et les montants au partenaire ; les noms des clients du Service
VIP limités au prénom + initiale.

## 30/11 — Paul : « Partenaires » entre dans Promotion
Les partenaires faits à la main (liens partenaires `tracked_links.partner_*`, page `/stats/<jeton>`, sans compte Yuno,
sans commission) sont de la gestion / du marketing, pas des opérations. Outil « Partenaires » ajouté à Promotion
(entre Liens de partage et Codes promo), volet de lecture : classés par ventes, rôle, qui l'a ajouté, clics, ventes,
CA seulement si le pro l'a rendu visible, page de stats ouverte ou jamais ouverte (captures 21, 22). « Ouvrir » mène à
l'onglet « Partenaires » des liens de la soirée : cet onglet doit devenir adressable (`useTabParam`) à l'implémentation.
Les promoteurs Yuno (avec commission) restent un outil à part, caché tant que le marketing est en pause.

## 30/11 — Paul : où sont les Analyses de la soirée ?
Carte « Analyses de la soirée » juste sous les trois chiffres, pour les DEUX parties : cinq entrées vers la vraie page
Yuno Tickets › Analyses de cette soirée (`…/analyses/<onglet>?e=<soirée>`, nouvel onglet avec le fil de la
collaboration) — Ventes, Trafic, Qui fait vendre, Qui achète, Gratuits — chacune avec sa question et un chiffre
d'appel, plus « Tout voir ». Bouton « Analyses » aussi dans l'en-tête. Captures 23, 24.
Serveur à faire (rappel) : le club partenaire doit voir les montants de la soirée dans les Analyses (porte
`analytics_scope_gate` / `_tix_money_gate`), sinon il verra 0 € (décision 6 du bilan). La carte lit les chiffres
d'appel dans la même lecture que la page (`get_collab_night_space`).

## 30/11 — Destinations vérifiées, carte réduite à 3 tuiles (choix de Paul)
Destinations réelles capturées (`maquette/captures-espace-v3/destinations/`, compte organisateur démo, soirée collab
Amore Night du 2 déc.) : Ventes, Trafic, Gratuits couvrent TOUTE la soirée ; l'onglet Partenaires (« Qui vend pour
moi ? ») et Communauté (« Qui sont mes clients ? ») ne montrent que les données de celui qui regarde : retirés de la
carte. « Qui fait vendre ? » = le tableau de la collaboration (une ligne par partie), lien sous « Où en est la vente ».
« En direct » : vérifié sur main (= prod) — il n'est plus sur l'accueil de la Console, mais reste un onglet des
Analyses et une sous-entrée du menu Analyses (`app-shared.tsx` l. 81, commit 022fa3f7). Pas mis sur la page de la
soirée. Le retirer du menu Analyses est une décision à part.
Carte finale : Ventes, Trafic, Gratuits (capture 23, 24).

## 30/11 — Écrans « Le soir J » et « Bilan » (demandés par Paul avant de coder)
`NightPhaseCards.tsx`. Même page, la carte du haut et la colonne principale changent avec le moment :
- **Le soir J** : carte « En direct » (mise à jour seule) : entrés / attendus avec barre, détail billets / convives de
  table / guest list. Celui qui tient les Opérations a « Ouvrir la porte » et « Service VIP · 4/6 tables arrivées » ;
  l'autre lit « Tu n'as rien à faire » et a « Voir la porte » (volet). Chiffres : ventes ce soir, CA (dont ce soir),
  l'argent va à (+ refus à la porte). Carte « Les arrivées » (barres par demi-heure, dernières entrées : qui, quoi,
  heure, quel videur). Les Analyses de la soirée sont masquées ce soir-là (elles reviennent au bilan).
- **Bilan** : une phrase-réponse (venus / attendus, CA, écart avec la soirée précédente de la série), trois faits (pic
  d'affluence, nouveaux clients, guest list absente), « Refaire cette soirée ensemble » (dupliquer avec le même
  partenaire). Chiffres : venus, CA, versé à <encaisseur> (remboursements et frais bancaires déduits). « Ce que chacun a
  apporté » (une ligne par partie + « sans partie identifiée », lien vers « Qui fait vendre ? »). À droite, « Le compte de
  la soirée » (billets, tables, remboursements, frais Stripe, versé sur le compte de …, date d'arrivée, « Copier le
  compte pour <partenaire> » à envoyer).
- Captures 25 à 30 (deux côtés, bureau, téléphone).
Serveur à prévoir : la lecture de la page rend aussi la porte en direct (`_door_headcount`, arrivées par demi-heure,
dernières entrées : prénom + initiale seulement), et au bilan la contribution par partie (`get_collab_party_breakdown`),
les nouveaux clients, les frais Stripe réels et la date de versement. « Refaire cette soirée ensemble » = copie de la
soirée + invitation au même partenaire, avec les mêmes Opérations / Promotion / argent.

## 30/11 — Paul valide : on code. Plan en lots
Contraintes : prod en lecture seule (aucune migration appliquée, aucun déploiement, rien sur main sans le go de Paul) ;
la partie serveur du parcours d'invitation est à l'autre session. Chaque lot se vérifie sur la démo, deux côtés.
1. **Page de soirée sur les vraies données** (écrans seulement) : hook `useCollabNightSpace` qui lit ce que les écrans
   lisent déjà (soirée, présentateurs, `get_collab_party_breakdown`, billets / tables / guest list comme
   `CollabEventDetail`, billets en vente, formules, line-up, liens), règles pures de `model.ts`. Remplace les deux pages
   (`/owner/collab/event/:id`, `/organizer-app/events/:id`) ; l'ancienne reste derrière « Plus d'options › Contrat,
   décompte, virements » (`?classic=1`), et s'ouvre d'office pour une soirée à contrat Yuno, barème ou virement.
   Messages = le vrai fil (`CollabMessageThread`).
2. **Volets de lecture** sur les vraies données (billets, guest list, tables, Service VIP, page : lectures existantes ;
   porte, liens et partenaires de l'autre partie : serveur, lot 5).
3. **Hub** : zone « À traiter » unique (propositions, avenants, invitations) + liste à pastille du tour.
4. **Espace invité** à 4 onglets, vue d'ensemble = la page.
5. **Serveur** (migrations écrites et répétées en transaction annulée, appliquées au go de Paul) : une lecture de page
   `get_collab_night_space` (dont porte en direct et bilan), lecture des volets de l'autre partie, montants de la soirée
   pour le club partenaire dans les Analyses, « Refaire cette soirée ensemble ».
6. **Trois langues**, mode d'emploi `ohelp.*`, article de l'assistant, `DESIGN_SYSTEM.md` §13, `CLAUDE.md`.

## 30/11 — Lot 1 fait : la page de soirée lit la base
- `useCollabNightSpace.ts` (lectures existantes, aucune RPC neuve), `CollabNightRoute.tsx` monté sur
  `/owner/collab/event/:id` et `/organizer-app/events/:id`. Retombe sur l'ancienne page pour une soirée solo, une soirée à
  contrat Yuno (pourcentages, barème, virement) ou `?classic=1`. Messages = le vrai fil. « Voir » ouvre, en attendant le
  lot 2, l'aperçu existant du domaine (`CollabPreviewDialog`), jamais un bouton mort.
- Encaisseur par pilier (billets / tables) : si les deux diffèrent, le chiffre dit « Chacun sa part » avec le détail.
- Vérifié sur la démo, deux côtés (`?force=1`, développement seulement : toutes les soirées démo en collaboration ont un
  contrat 70/30, donc s'ouvrent normalement sur l'ancienne page). Captures `captures-espace-v3/lot1/`.
- Paul : « supprime des restes de l'ancienne version si ça gêne la nouvelle ». Rien ne gêne encore : l'ancienne page ne
  sert plus qu'aux soirées à contrat. Ce qui gênera au lot 3 : les cartes du hub qui envoient une co-organisation sur
  `/coorg/<id>` (deux pages pour une soirée) et les quatre boîtes « à traiter ». Elles seront retirées avec le hub.

## 30/11 — Pause demandée par Paul (lot 2 en cours)
- Lot 1 relu et corrigé (commit 79578043) : types, lint, 2 479 tests, build OK ; clics vérifiés sur la démo.
- Lot 2 commencé : `useToolPeek.ts` (lecture des huit volets sur la base) écrit, compile. Reste à faire à la reprise :
  brancher `ToolPeek` sur ces données (props `data` partielles + chargement), plan de salle réel via
  `CollabTablesPreview` (sans bandeau ni réservations), volet Porte sans équipe (lot 5), Liens = une ligne par partie,
  Partenaires sans « ajouté par » ni « page de stats » tant que la base ne les rend pas, puis vérifier deux côtés.

## 30/11 — Lot 2 fait : les volets « Voir » lisent la base
- `useToolPeek.ts` + `ToolPeek.tsx` (données partielles, chargement, états vides). Ce que chaque volet lit :
  Billetterie = tarifs de la soirée (état en vente / bientôt / épuisé / caché / fermé, « s'ouvre quand … est complet »,
  boisson offerte, heure limite) et ventes du jour ; Guest list = listes, tenue par, quota, inscrits, entrés ; Tables =
  formules (zone, places, acompte ou sur place, réservées) + le VRAI plan de salle du club (`CollabTablesPreview`) ;
  Service VIP = réservations (prénom + initiale seulement), placée / à placer / arrivée ; Page = affiche, description,
  line-up, genres, visibilité ; Liens = clics et ventes PAR PARTIE (`get_collab_party_breakdown`) ; Partenaires = ceux
  de l'équipe qui regarde (la RLS ne montre pas ceux de l'autre : ils comptent dans « Qui fait vendre ? ») ; Codes promo =
  ceux qu'on voit + « codes de l'autre partie : utilisés N fois » sans révéler le code. Porte : équipe non lue (lot 5).
- « Demander à … » ferme le volet et place le curseur dans le fil de messages.
- Vérifié sur la démo (`?force=1`), deux côtés, bureau et téléphone : `captures-espace-v3/lot2/`.
- À faire au lot 5 (serveur) : équipe de porte, liens et partenaires de l'autre partie détaillés, clics des partenaires,
  « page de stats ouverte ».

## 30/11 — Lot 3 fait : le hub
- `CollabHubNights.tsx` remplace la liste de l'onglet Soirées (l'ancien rendu est supprimé de `CollabHub.tsx`).
  Une zone « À traiter » : ce que chaque soirée attend de toi (lu par `loadNightSpace`, une lecture par soirée à venir,
  12 au plus en attendant la lecture serveur du lot 5) + les boîtes existantes (invitations reçues, propositions de
  contrat, avenants), qui disent leur nombre (`onCount`) ; la zone se tait si tout est à zéro. Puis la liste : pastille
  « À toi · N choses » / « À <partenaire> » / « En vente » / « En cours », et la ligne « Opérations : … · Promotion : … ·
  Argent : … ». Une soirée à contrat Yuno, passée ou de co-organisation à plusieurs garde sa carte (étape du contrat).
- Suivi des invitations « espace invité » envoyées : gardé sous la zone (il ne demande rien).
- Vérifié sur la démo, deux côtés, bureau et téléphone (`captures-espace-v3/lot3/`, `?force=1` pour les soirées démo à
  contrat). Tests complets verts.

## 30/11 — Lot 4 fait : l'espace invité
- L'onglet d'accueil de l'espace invité (`/invite/<id>`) devient « La soirée » : la MÊME page que dans les Consoles
  (`CollabNightSpace surface="guest"`), alimentée par la seule lecture de l'espace (`get_event_guest_space`) via
  `guestModel.ts` — aucune requête de plus (un invité n'a pas de droits de table). L'invité ne tient aucun outil :
  « Qui s'occupe de quoi » montre tout à l'organisateur, « Voir » ouvre l'onglet qui montre l'outil (Ventes, Porte,
  Infos & contrat, Mes liens). Sans montants choisis, les chiffres d'argent disparaissent (`hideMoney`).
- Onglets : La soirée, Ventes, Porte, Infos & contrat, Mes liens ; « Argent » seulement avec un contrat ou un virement.
  Pas de fil de messages ni d'options avancées côté invité (il n'a pas de compte dans la soirée).
- Vérifié sur une réponse simulée dans le navigateur (aucun accès invité ouvert sur la démo, rien écrit en base),
  bureau et téléphone : `captures-espace-v3/lot4/`. Types, lint, tests verts.
- Écart à trancher avec Paul : la maquette promettait 4 onglets à l'invité, il en a 5 (« Mes liens » gardé : ce sont
  ses liens suivis, il en a besoin).

## 01/12 — Lot 5 : migration APPLIQUÉE en prod (go de Paul), front sur la branche
- Migration `20261230100000_collab_night_space.sql` :
  - `get_collab_night_space(soirée)` : UNE lecture pour la page (soirée, parties, ventes en CA club de fees.ts,
    préparation des DEUX parties — liens et équipe de porte comptés par partie —, compte bancaire de l'encaisseur,
    porte en direct à partir de 2 h avant le début, bilan après la fin : entrées, pic, CA, remboursements, frais
    Stripe estimés 1,5 % + 0,25 €, inscrits guest list non venus sur porte mesurée (≥ 10 scans), nouveaux / déjà
    venus chez l'une des deux parties, soirée précédente des mêmes deux parties).
  - `get_collab_night_peek(soirée, door|links|partners)` : équipe de la porte des deux parties (videurs, hôtes VIP,
    scanneurs, staff de la soirée, invités en attente), liens de partage et partenaires faits à la main de CHAQUE
    partie avec clics et ventes.
  - Portes = celles de `get_collab_party_breakdown` (partie principale, niveau ≥ 1 ; montants au niveau argent). Noms
    « Prénom N. », jamais d'e-mail ni de téléphone. Sans table temporaire.
- Répétée sur la prod dans une transaction annulée (rien gardé) : soirée démo passée « Yuno Electronic Body »
  (25/09) = 442 billets, 4 tables, 37 guest list, 385 entrés, 8 430 € : les MÊMES chiffres que « Qui fait vendre ? ».
  Inconnu refusé. 40 à 215 ms. Smoke rejouable : `scripts/crm-bench/smoke/collab-night-space.sql`.
- Front : `loadNightSpace` lit la fonction ; tant qu'elle n'est pas en base, l'ancienne lecture du lot 1 prend le
  relais (rien ne casse si le front part avant la migration). Volets Porte / Liens / Partenaires sur `…_peek`.
  Bilan : « Ce que chacun a apporté » lit « Qui fait vendre ? » + une ligne « Sans lien suivi ni partenaire » pour
  que le tableau tombe juste. Sans droit à l'argent, les montants disparaissent aussi du bilan.
- Vérifié à l'écran avec la réponse RÉELLE de la fonction servie au navigateur : bilan (orga), soir J (club),
  volets Porte et Liens : `captures-espace-v3/lot5/`.
- Pas fait dans ce lot (à décider) : « Refaire cette soirée ensemble » (le bouton n'agit pas encore), le créateur
  qui change « qui s'occupe de quoi » / qui encaisse, les montants de la soirée pour le club partenaire dans les
  Analyses, « page de stats ouverte » d'un partenaire (la base ne l'enregistre pas), refus à la porte (pas gardés
  en base : la ligne se tait).
- 01/12, go de Paul : migration appliquée en prod (API, ligne `20261230100000` dans `schema_migrations`, cache de l'API
  rechargé ; anon n'a pas le droit d'exécuter). Smoke rejoué sur les vraies fonctions : mêmes chiffres, inconnu refusé,
  ~50 ms. Page vérifiée SANS simulation (`get_collab_night_space` et `…_peek` répondent 200) :
  `captures-espace-v3/lot5/vrai-*.png`. Le front de l'espace v3 n'est pas encore en ligne (branche non fusionnée).

## 01/12 — Lot 6 fait : trois langues, mode d'emploi, assistant, règles
- Décision de Paul : « Refaire cette soirée ensemble » retiré (l'organisateur refait le réglage). Bancs du prototype
  supprimés (`?v3=`, `/invite/v3`, données d'exemple) : la page lit la vraie base.
- Trois langues sur tout l'espace (page, soir J, bilan, volets, hub, chargement) : `useCs()` (`i18n.ts`) et fonctions
  pures (`words.ts`, `labels.ts`) ; l'espace invité suit la langue de l'accès (`CollabSpaceLang`). Vérifié en anglais
  (bilan) et en espagnol (volet Porte) sur la vraie base : `captures-espace-v3/lot6/`.
- « Copier le compte pour … » copie vraiment le compte de la soirée.
- Mode d'emploi (3 langues) : `ohelp.ev.collab.s10b`, `ohelp.org.collab.s9b` (la page), `ohelp.ev.collab.s2b` (le hub).
  Assistant : article `collab-night-page` (`console-help-articles.ts`) : redéployer `owner-assistant` à la mise en
  ligne. `DESIGN_SYSTEM.md` §13 et `CLAUDE.md` à jour.
- Types, lint, 1 111 tests verts. Rien de poussé.
