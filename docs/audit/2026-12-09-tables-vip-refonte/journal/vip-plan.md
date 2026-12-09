# vip-plan — l'éditeur 2D du plan de salle (journal, 09/12/2026)

Branche `claude/vip-plan-2d148d` (socle `claude/vip-socle-fa0aa9` fusionné dedans). **Rien n'est poussé, fusionné
ni déployé. Aucune migration.** Seule écriture en base : le plan du club démo `womber` (et un aller-retour sur la
soirée démo « Rooftop Session », remise à l'identique). Copie du plan démo d'avant :
`side-session-notes/…/vip-plan-womber-backup-2026-12-09.json`.

## Ce qui est fait

Fichiers (tous neufs, dans `src/vip/plan/` + le module de langue `src/i18n/locales/vip/modules/plan.ts`) :

| Fichier | Rôle |
|---|---|
| `geometry.ts` | grille (5 u.), aimant, rotations, boîtes, série (clic = rangée, glisser = rangée orientée), aligner, répartir, zoom, cadrage, rectangle de la photo (règle v1) |
| `numbers.ts` | numéros : suivants libres, suite, doublons, tri naturel, **lettre partagée d'une catégorie** (une série après M4 part en M5) |
| `doc.ts` | opérations pures sur le plan v2 (tables, murs polylignes, éléments, textes, photo) |
| `checks.ts` | contrôles avant enregistrement (numéro vide / en double / sans catégorie = bloquant ; chevauchement = avertissement), résumé des changements, tables tenues par une réservation |
| `history.ts` | annuler / rétablir (100 pas, fusion des gestes continus) |
| `usePlanData.ts` | lectures (plan de la cible, plan hérité du club, réservations qui tiennent une table, `extra_table_ids` compris, plans enregistrés, blocages) et écritures (`vip_plan_check`, `vip_save_floor_plan`, plans enregistrés, blocage) ; traduction des erreurs serveur (`vip_plan_duplicate_number`, table réservée, `vip_plan_changed`, limite de formules…) |
| `PlanCanvas.tsx` | canevas SVG : souris, pavé tactile, doigt (pincer, glisser), espace = main, Maj / Alt, poignées de rotation et de taille, sommets de mur, lasso |
| `PlanSidebar.tsx` | 1 · Ta salle (photo, plan enregistré, salle vide, murs, éléments, texte) · 2 · Tes catégories · 3 · Tes tables (+ 1, + Série, lettre, forme) |
| `PlanInspector.tsx` | table / sélection multiple (catégorie, forme, même taille, renuméroter, aligner, répartir) / mur / élément / texte |
| `SavedPlansDialog.tsx` | Mes plans : enregistrer sous un nom, renommer, remplacer, supprimer, appliquer au club ou à une soirée (double validation avec ce qui est remplacé) |
| `PlanPreviewDialog.tsx` | aperçu client / service par le `VipFloorPlan` partagé |
| `PlanEditor.tsx` / `PlanPage.tsx` | orchestration : état « modifications non enregistrées » (barre globale, sortie gardée), enregistrement explicite avec résumé, conflit de version (charger la sienne / garder la mienne), refus de supprimer une table réservée, salle vide, blocage pour une soirée, bandeau des problèmes avec « Montrer » et « Renuméroter » |

Tests : `src/vip/plan/__tests__/planEditor.test.ts` (31). Suite complète 2 551 tests verte, `npm run lint` 0 erreur,
`npm run build` vert.

## Cas d'épreuve : la salle réelle des maquettes, décalquée à l'éditeur (09/12, 18:55 → 19:05)

Demande de Paul : travailler sur le plan d'un club réel, celui des maquettes, pas sur un plan inventé.

**Ce qui a été fait, avec l'éditeur, compte club démo** (scripts de gestes : `scratchpad/run/reel.mjs`, `fix3.mjs`, `block.mjs`, `hide.mjs`) :
1. La photo (constante `BG` de `console-vip-v2.html`, 806 × 996, gardée dans `captures-plan/photo-plan-club-reel.webp`)
   est importée par « Photo de ton plan » (le vrai champ de fichier), opacité 60 %, taille 204 %, cadrée à la main
   (« Cadrer la photo » s'ouvre tout seul après l'import).
2. Ménage : ⌘A, Maj-clic pour garder les 17 tables d'origine, Suppr (murs, éléments, textes et les 7 tables que j'avais
   ajoutées au premier essai partent).
3. Les 9 murs décalqués point par point sur la photo (outil Mur, Entrée pour finir chaque mur), obliques compris.
4. DJ posé, redimensionné, tourné à -50° ; Bar, Bar VIP (57°), deux WC, Escalier, Vestiaire (57°), Entrée ; textes
   « Floor » (très grand), « VIP » et « Ultra VIP » (-33°).
5. Les 17 tables d'origine glissées une à une sur les ronds de la photo (identifiants gardés), 4 tables Floor posées
   **d'un seul geste** (« + Série » 4, glisser de la 7ᵉ à la 10ᵉ place : la série s'étale exactement entre les deux),
   une VIP « + 1 ». 22 tables. Toutes rondes, même taille.
6. Numéros par sélection : 1 à 10, 11 et 12, 20 à 25, U1 à U4. Enregistré (double validation : « 24 → 22 tables,
   5 ajoutées, 7 retirées, P1-P4 deviennent U1-U4… »).
7. Tables 8 (« Table de la maison ») et 12 (« Table du patron ») **bloquées pour « The Revival » (jeu. 10 déc.)** depuis
   le panneau de la table (double validation avec motif) : écrit dans `vip_table_blocks`.
8. Photo masquée puis enregistrée (elle reste dans le plan comme calque, `background.visible = false`).

**Catégories (non renommées, non recréées)** : Floor = Silver (tables 1 à 10, dont les 6 Silver d'origine et 4 neuves)
+ Diamond (11 et 12, les deux Diamond d'origine, en haut à droite comme dans la maquette) ; VIP = Gold (20 à 25 : les
5 Gold d'origine + 1 neuve) ; Ultra VIP = Platinium (U1 à U4, les 4 Platinium d'origine). Chaque table qui porte une
réservation garde sa catégorie.

**Vérifié dans la base après coup** (réservations de « Yuno Reggaeton Party », 12 déc.) : Léa Petit → 25 · Gold,
Thomas Sorel → 21 · Gold, Fin Vasseur → 2 · Silver, Inès Martin → U2 · Platinium, Karim Benali → 1 · Silver,
Julia Roux → 11 · Diamond, Marco Dubois → 12 · Diamond (Hugo Thomas n'avait pas de table attribuée). Aucune
réservation n'a perdu sa table.

**Page publique de réservation** (`/club/womber/event/<The Revival>/table/<Silver>`, compte démo) : le sélecteur
propose les 22 tables du nouveau plan, et les tables 8 et 12 y sont grisées (bloquées pour cette soirée)
(`reel-page-publique.webp`).

**Réservations** : la page `/owner/vip/reservations` de cette branche est encore l'écran « en construction » d'une autre
session ; la preuve « le plan suit » est donc la base (ci-dessus) et la page publique.

Captures : `comparaison-maquette-editeur.webp` (maquette à gauche, éditeur à droite, sans puis avec la photo),
`reel-sans-photo.webp`, `reel-avec-photo.webp`, `reel-bloquer.webp` (la double validation du blocage),
`reel-bloquees.webp`, `reel-page-publique.webp`.

### Ce qui accrochait en décalquant, et ce qui est corrigé

| Accroc | Sort |
|---|---|
| Attraper une table NON sélectionnée la faisait partir loin du curseur : la colonne des réglages s'ouvrait pendant le geste, le canevas rétrécissait | **Corrigé**, puis revu à la demande de Paul (voir « Panneau des réglages » plus bas). |
| « Recentrer » cadrait toute la photo (légende, marges) : la salle devenait minuscule | **Corrigé** : la photo n'entre dans le cadrage que tant que la salle est vide. |
| Une série dans une catégorie « M1…M4 » repartait à 1 | **Corrigé** (règle `sharedPrefix`, testée). |
| La grille (5 unités) décale un peu les obliques et les ronds de la photo (≤ 2,5 unités) | Laissé : à l'œil la salle colle à la photo ; Alt libère. À revoir si Paul le sent. |
| Le bouton « Cacher la photo » sur le canevas change le plan enregistré (il ne fait pas que masquer à l'écran) | **À trancher** : proposition, ce bouton ne masque que pour soi ; « Masquer » du panneau Photo décide pour les clients. |
| Texte d'un élément plus large que sa boîte | Toujours ouvert (défaut 3). |

### Demandes au socle / aux autres sessions, nées de ce cas

- **La page publique de réservation lit encore l'ancien plan** (ancien composant du checkout) : elle montre la photo même
  masquée, ne dessine ni murs ni éléments, et les tables rondes en carrés. Elle doit passer par `VipFloorPlan`.
- La page Réservations n'existe pas encore dans cette branche : la capture « la même salle dans Réservations » reste à
  faire quand elle sera fusionnée.

## Panneau des réglages : seulement quand il y a quelque chose à régler (retour de Paul, 09/12 soir)

- Sans sélection, pas de panneau : le plan prend toute la largeur ; la phrase d'aide passe sous le plan, devant les
  raccourcis.
- Le panneau s'ouvre quand une table, un mur, un élément, un texte ou une sélection multiple est choisi, et se referme
  à la désélection (clic dans le vide, Échap). Il s'ouvre et se ferme **au relâchement** du bouton ou du doigt, jamais
  pendant un geste : le plan ne change pas de largeur sous une table qu'on fait glisser ni pendant un lasso.
- Quand la largeur du plan change, la vue garde son **centre et son zoom** ; seule exception, si toute la salle était
  visible, elle le reste (le zoom recule juste ce qu'il faut), sinon l'ouverture du panneau coupait la table 1.
  Conséquence assumée : à la fermeture, la salle reste au zoom réduit (pas de saut), « Recentrer » la regrandit.
- Téléphone : inchangé, le panneau vient sous le plan quand on choisit quelque chose.
- Vérifié (démo, 1440 × 900) : plan 848 px sans sélection, 536 px avec la table 20 choisie, 848 px après Échap ; table 1
  toujours visible ; une table glissée sans sélection préalable suit le curseur (30 unités pour 30 attendues).
  Captures : `panneau-1-sans-selection`, `panneau-2-table-choisie`, `panneau-3-telephone`.
- Les catégories du club démo s'appellent désormais Floor, VIP, Ultra VIP, Diamond (renommées par vip-tarifs-carte) :
  les tables suivent, rien n'a été touché côté plan.

## Diamond fondue dans Floor : trois catégories comme la maquette (demande de Paul, 09/12, 19:44)

**Lu avant de toucher** (base, lecture seule) : 43 réservations portent la formule Diamond (« Diamond Vip »). 41 sont sur
des soirées passées, sans table attribuée. **Deux sont à venir et tiennent les tables Diamond** : Julia Roux (table 11)
et Marco Dubois (table 12), toutes deux sur « Yuno Reggaeton Party » (sam. 12 déc.), payées.

**À l'éditeur** (compte club démo) : table 11 puis table 12 passées en Floor dans le panneau de la table, enregistrées
avec la double validation (« La table 11 passe en Floor », puis la 12). Les numéros 11 et 12 étaient déjà les bons :
Floor = 1 à 12. Le panneau de la table montrait bien « Réservée par Marco Dubois… » (`diamond-table-reservee-vers-floor`).

**Ce qui accrochait, corrigé** : rien ne disait, avant d'enregistrer, qu'une table réservée en formule Diamond passait en
Floor. Le résumé d'enregistrement ajoute désormais une ligne par réservation concernée : « La table 12 est réservée par
Marco Dubois pour Yuno Reggaeton Party (sam. 12 déc.) : sa réservation garde la formule Diamond achetée. » (commit
`417c739c`, testé). Les deux enregistrements ci-dessus ont été faits juste avant ce correctif.

**Ce que deviennent les deux réservations** : en base, rien ne change (formule Diamond, 800 €, acompte payé, table 11
/ 12). Sur le plan, ces tables sont maintenant des tables Floor (300 €). C'est une incohérence d'affichage à prévoir pour
Réservations et le service : la table dit Floor, la réservation dit Diamond. Je n'ai pas pu le voir à l'écran :
`/owner/vip/reservations` est encore l'écran « en construction » dans cette branche. **À vérifier par la session
Réservations**, qui doit afficher la formule de la réservation, pas la catégorie actuelle de la table.

**Archivage** : `vip_archive_category(Diamond)` appelé avec la session du propriétaire démo → 200, `archived: true` ;
la formule « Diamond Vip » est inactive, `vip_categories` rend Diamond `is_active: false`, l'éditeur ne la montre plus.
(La RPC refuse tant qu'une table du plan vivant est rangée dans la catégorie : c'est pourquoi les tables passent d'abord
en Floor.)

**Page publique** (compte démo, « The Revival ») : le changement de zone ne propose plus Diamond ; le lien direct de la
formule Diamond répond « Événement introuvable » (message de l'ancien checkout, peu juste mais fermé) ; le choix des
tables Floor montre 1 à 12, dont 11 et 12. Le blocage de la 12 pour The Revival (« Table du patron ») tient toujours.

Capture : `final-trois-categories.webp` (Floor 12 · 3 600 €, VIP 6 · 3 600 €, Ultra VIP 4 · 6 000 €, 22 tables, 144 places).

## Ce qui est prouvé (en vrai, démo, Chrome piloté par CDP, gestes réels)

Club démo (`owner@womber.fr`, `/owner/vip/plan`), dans une même session :
- retirer la photo, ⌘A → toutes rondes → « Même taille pour toutes » ;
- glisser les 17 tables existantes à leur place (**identifiants conservés**, dont les 7 qui portent une réservation démo) ;
- 6 Silver de plus **d'un seul geste** (« + Série », 6, glisser) ; une Gold « + 1 » ;
- renuméroter des sélections (1-12, 20-25, P1-P4, D1-D2), aligner, répartir ;
- 9 murs point par point (Entrée pour finir), DJ posé, redimensionné et **tourné à la poignée** (-47°), bars,
  WC, escalier, vestiaire, entrée, texte « Silver » ;
- Suppr sur une table réservée → refusé : « La table 2 reste : Fin Vasseur l'a réservée pour Yuno Reggaeton Party
  (sam. 12 déc.). Déplace d'abord la réservation, dans « Réservations ». » (`club-8-refus.webp`) ;
- ⌘Z / ⇧⌘Z ; Enregistrer → double validation avec le résumé (17 → 24 tables, ajoutées, renumérotées, « visible tout de
  suite », `club-9-confirmer.webp`) → « Enregistré à 18:45 » → rechargement : tout est là, aucune erreur console.

Organisateur sans club (`organizer@womber.fr`, « Rooftop Session ») : catégories de la soirée, série de 3 d'un geste,
enregistrer, recharger (10 tables), supprimer, enregistrer, recharger (7) : remis à l'identique.

Captures du premier essai gardées : `club-8-refus` (refus de suppression), `org-rooftop`, `maquette-plan` (référence),
`org-cosoiree-club-sans-categories` (le défaut décrit plus bas). Le premier plan démo (une salle inventée, retouchée par
script) est **remplacé** par la salle réelle ci-dessus. Les anciens rectangles de zone v1 (`zoneAreas`) ont été vidés à
cette occasion (défaut 2).

## Ce qui n'est PAS prouvé

- Import d'une photo, réglage d'opacité / taille / cadrage (seul « Retirer » a été joué).
- Mes plans enregistrés (enregistrer sous, appliquer avec double validation), le chemin de conflit de version,
  l'aperçu client / service, le blocage d'une table pour une soirée : écrits, compilés, non cliqués en vrai.
- Le bandeau « numéros en double » sur un vrai plan (règle testée en unitaire ; la démo n'en avait plus au moment
  d'enregistrer).
- Gestes tactiles réels (tablette / téléphone) : seule la vue téléphone a été capturée.
- Console Manager, anglais et espagnol à l'écran (dictionnaire complet, non regardé).

## Défauts trouvés, à trancher

1. **Co-soirée chez un club, côté organisateur** (`org-cosoiree-club-sans-categories.webp`) : la soirée hérite du
   plan du club, mais `useVipCategories(scope, eventId)` ne rend que les catégories de la SOIRÉE → tables grises,
   « Si tout est vendu 0 € », aucune catégorie à poser. Demande au socle : `vip_categories` d'une soirée qui suit le
   plan du club rend les catégories du club ; et décider si l'organisateur peut seulement LIRE ce plan (il ne devrait
   sans doute pas l'écrire).
2. **`zoneAreas` v1** : `VipFloorPlan` (client) les dessine, l'éditeur ne les montre pas. Un plan converti garde
   donc des rectangles invisibles au pro mais visibles au client. Proposition : l'éditeur les retire à l'enregistrement
   (dit dans le résumé), ou le socle cesse de les dessiner.
3. **Texte d'un élément** plus large que sa boîte (« VESTIAIRE », « ESCALIER ») : déborde. À régler dans le rendu
   (taille du texte suivant la largeur) côté éditeur ET `VipFloorPlan`.
4. Demandes déjà notées au socle : `VipFloorPlan` écrit `el.kind` en anglais quand un élément n'a pas de texte
   (l'éditeur en pose toujours un) ; son rectangle de photo diffère de la règle v1 quand l'échelle ≠ 1.

## Mots proposés (pas fixés par la maquette)

« Hors service » (table retirée de la vente pour toujours, champ `blocked` du plan), « Bloquer pour une soirée »,
« + Série », « Même taille pour toutes », « Cadrer la photo », « Salle vide ». Les actions de l'en-tête de la
maquette (Mes plans, Aperçu, Enregistrer) sont dans le corps de la page (l'en-tête est au socle).

## Décisions pour Paul

- Téléphone : vue, déplacer, renuméroter, catégorie. **Murs, éléments, photo = ordinateur seulement.**
- « Imprimer les QR » laissé à la session QR ; « un prix pour cette table seulement » non fait (aucun modèle).
- Faut-il que l'organisateur d'une co-soirée puisse modifier le plan du club (défaut 1) ?
