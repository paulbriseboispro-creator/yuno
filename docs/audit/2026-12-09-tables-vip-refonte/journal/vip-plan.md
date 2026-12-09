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

Captures (`captures-plan/`, WebP ≤ 1280 px) : `club-dark-desktop`, `club-light-desktop` (le plan reste une île sombre),
`club-dark-phone`, `org-rooftop`, `club-3-serie`, `club-6-dj`, `club-8-refus`, `club-9-confirmer`, `maquette-plan`
(référence), `org-cosoiree-club-sans-categories` (le défaut décrit plus bas).

**Honnêteté sur le plan démo final** : la salle a été construite à l'éditeur (ci-dessus), puis une passe de retouche
scriptée a accroché un mur par erreur. Les positions finales ont été posées par un script qui appelle la même RPC
d'enregistrement (`vip_plan_check` puis `vip_save_floor_plan`, session du propriétaire démo, version attendue), sans
changer un seul identifiant de table. Le plan démo est propre : 24 tables (rangée Silver 1-12, Gold 20-25 en biais,
Platinium P1-P4, Diamond D1-D2), murs obliques, DJ incliné, bars, WC, vestiaire, escalier, entrée. Les anciens
rectangles de zone v1 (`zoneAreas`) ont été vidés (voir défaut 2).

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
