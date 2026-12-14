# Journal du lot A (parcours client de la réservation de table en 3D)

Branche : `claude/elastic-kare-3262c3` (partie de `claude/resa-3d-mise-en-place-fc3ff6`, socle compris). Rien de poussé.
Règle de la reprise (14/12, demande de Paul) : reproduire la maquette validée À L'IDENTIQUE
(`maquette/reservation-3d.html`), sauf là où une décision de Paul la contredit (`DECISIONS-PAUL.md`).

## Fait

| Livrable | Où |
|---|---|
| Modèle pur (prix E3, acompte, places, états, zones, cartes, étiquettes, géométrie des vues) | `src/vip/plan3d/model.ts` |
| Images (lecture, cache, économie de données, animations réduites) | `src/vip/plan3d/assets.ts` |
| Dessin des vues fixes (calque de lumières teinté, cadres, croix, hachures) | `src/vip/plan3d/draw.ts` |
| Vue assise (WebGL, image plate en repli, repères, étiquettes des autres tables) | `src/vip/plan3d/panorama.ts` |
| Vols de caméra (vidéo muette en ligne, 2,5 s pour démarrer sinon fondu, filet si la vidéo cale) | `src/vip/plan3d/flight.ts` |
| Salle « parquée » sous le paiement (fondu 0,32 s, retour immédiat) | `src/vip/plan3d/park.ts` |
| Section Tables VIP de la page Billets (aperçu couché, liste des zones, bouton) | `src/vip/plan3d/Vip3dTables.tsx` |
| Calque plein écran (chargé à la demande) | `src/vip/plan3d/Vip3dChooser.tsx` |
| Branchement de la page (règle d'affichage pure, nom du lieu, retour du paiement) | `src/vip/plan3d/useVip3dSection.ts`, `src/pages/TicketSelection.tsx` |
| Lien d'une table depuis la page de la soirée (`?table=` → Billets) | `src/pages/EventDetails.tsx` |
| Styles (portés de la maquette, sous `.v3d` / `.v3d-ov`) | `src/vip/plan3d/vip3d.css` |
| Textes ×3 | `src/i18n/locales/vip/modules/res3d.ts` |
| Conversion du paquet Casanova de la maquette au format v1 (réutilisable au lot E) | `scripts/vip-3d/casanova-to-v1.mjs` |
| Tests purs + non-régression | `src/vip/plan3d/__tests__/client3d.test.ts` (19 tests), fixture `fixtures/casanova-v1.json` |
| Captures côte à côte et films image par image | `captures/lot-a/` |

Mesure : `vip_3d_opened`, `vip_3d_sector_opened`, `vip_3d_table_viewed`, `vip_3d_table_switched` (`via`),
`vip_3d_where_opened`, `vip_3d_upsell_viewed` / `_taken`, `vip_3d_downsell_viewed` / `_taken`,
`vip_3d_table_chosen`, `vip_3d_fallback` (raison), tous avec `marketProps()`. Le passage au paiement tire aussi
`table_pack_selected` et `checkout_step_completed` (tunnel d'aujourd'hui).

## Prouvé (banc local, Chrome sans tête, taille téléphone, vraie page Billets de la démo)

Banc NON commité : la vraie page `/club/yuno/event/<soirée démo>/billets` en local, `get_event_vip_3d` et
`get_event_table_availability` simulés (tables 2, 8, 9 prises, 6 bloquée ce soir, comme la maquette), fichiers du
paquet Casanova converti servis depuis le disque ; la maquette servie en http (en `file://` elle tombe en image plate,
le navigateur refuse la texture WebGL : piège à ne pas refaire en comparant).

| Écran | Résultat | Capture |
|---|---|---|
| c1 page Billets | identique (plan couché tables en haut, étiquettes de zone, liste, bouton rouge à angles droits) | `c1-page-billets.webp` |
| c1g Vous serez combien ? | identique | `c1g.webp` |
| c2 vue de haut, 8 personnes | identique au dessin ; la Palco reste allumée pour 8 parce que la formule de la démo en prend 8 (donnée, pas dessin) | `c2.webp` |
| c3 vue rapprochée | identique | `c3.webp` |
| c4 vue assise | identique à 390 × 844 | `c4.webp` |
| c4 autres hauteurs | enseigne et platines au milieu de ce qu'on voit, à 417 × 638 et 430 × 740 (iPhone + barre Safari) | `c4-tailles-ecran.webp` |
| c4w sur le plan | identique | `c4w.webp` |
| c4u une autre table | identique, sauf la phrase de l'atout du club (aucun saisi dans la démo) | `c4u.webp` |
| c2z zoom libre | identique au pas de molette près | `c2z.webp` |
| c5 table prise | identique, sans « Voir quand même la vue » (décision D12) | `c5.webp` |
| Pivot d'ouverture | mêmes images aux mêmes instants (0 à 1 700 ms), aucun saut de la page | `film-open.webp` |
| Pivot de fermeture | même chemin inverse (850 ms) ; la maquette montre un bref noir à 900 ms, l'app non | `film-close.webp` |
| Vol vers la table 3 | même séquence (3,3 s), même cadre de fin | `film-fly.webp` |
| « Réserver la table 3 » → paiement | la salle s'efface en 0,32 s sur le paiement, comme la maquette | `film-book.webp` |
| Retour du paiement | la salle revient en 0,2 s, assise à la même table, comme la maquette | `film-back.webp` |
| Trois langues | FR, EN, ES parcourus sur la vue assise, la vue de haut, la vue rapprochée, « combien », table prise : aucun mot d'une autre langue (voir plus bas) | — |

Vérifications (une à la fois, 14/12) : `npx vitest run src/vip` 234 tests verts ; eslint 0 erreur sur `src/vip`, les
deux pages et le script (le seul avertissement restant, `TicketSelection.tsx:140`, existait avant) ; `tsc` sans erreur
dans ces fichiers ; `npm run build` réussi, le calque est un morceau chargé à la demande (`Vip3dChooser-*.js`, 44 Ko),
aucune image ni vidéo de paquet dans le bundle. Dont la non-régression : sans paquet 3D, le bloc Tables VIP
de `TicketSelection.tsx` est octet pour octet celui du commit `8d6791c1` (empreinte sha256 du bloc).

## Écarts trouvés et corrigés en comparant (à retenir pour les autres lots)

- Tailwind : une classe nommée comme un utilitaire (`ring`, `grow`) en reçoit les styles (anneau bleu autour de
  « 1 sur 2 »). Classes renommées `tring`, `gcount`.
- Tailwind limite toute `<video>` à `max-width: 100%` : la vidéo de vol, plus large que l'écran en fin de vol, était
  rétrécie. `max-width: none` sur `.fly`.
- La page hérite 16 px / 1,5 ; la maquette 14 px / 1,4 : base posée sur `.v3d` et `.v3d-ov`.
- Verrou du défilement sur `<body>` (en `overflow-x: hidden`) : les en-têtes collants de la page sautaient pendant le
  pivot. Verrou posé sur la racine du document.
- Fermer depuis « Vous serez combien ? » ne rejouait pas le pivot inverse.
- Toucher une table prise recadrait la salle ; la maquette garde le cadre (et montre « Toute la salle »).
- Montants : espace fine (`U+202F`) d'Intl → espace insécable pleine largeur, comme la maquette (« 1 000 € »).
- Vue rapprochée : les étiquettes « Cabina / Pasillo » sont posées à la main dans la maquette ; le paquet les porte
  désormais (`label_at["zoom:<secteur>#1"]`, `#2`… du haut vers le bas), règle de repli sinon.
- Entrée : « ← Entrée » garde sa flèche (vers le bord le plus proche de la vue de haut).
- Sous-titre du calque : date · nom du lieu (lu à part, seulement quand un paquet existe), la ville en repli.
- Vue assise sur d'autres hauteurs que la maquette (qui est figée à 390 × 844) : même champ horizontal que la maquette
  et centre de la vue à la même hauteur relative au-dessus de la carte ; flèches entre tables idem. À 390 × 844 le
  calcul redonne la maquette au pixel près. Inclinaison du regard gardée à part de ses bornes (un cadrage pendant le
  vol la bloquait à −10° au lieu de −4°).

## Reprise du 14/12 : lots A à E réunis, joué contre la vraie base

Branche `claude/elastic-kare-3262c3` (fusion de `claude/resa-3d-mise-en-place-fc3ff6`, lots A, B, C, D, E).

### Ce qui a changé

- **Vue rapprochée : toute table visible porte son état** (`withZoomPositions`, `model.ts`). Le paquet du lot E ne
  plaçait dans la vue rapprochée que les tables du Backstage : la table 8 (Pista, prise), visible au bord de l'image,
  gardait la lueur blanche du rendu. Une vue rapprochée est la vue de haut prise de la même caméra, objectif plus
  long : la position d'une table manquante se déduit de la vue de haut (échelle + translation, ajustées sur les
  tables placées). Sur Casanova le calcul retombe sur les positions de la maquette à la 4ᵉ décimale (table 8 :
  0,1256 / 0,7851 contre 0,12555 / 0,78514). Seules les tables dont le disque entre dans l'image sont ajoutées (5 et 8 ;
  pas 6, 7, 9). Numéros et cadres restent ceux du secteur zoomé, comme la maquette. Rien n'est à redéposer : le
  paquet actif de la démo est corrigé à la lecture. Le script `casanova-to-v1.mjs` écrit aussi ces positions.
- **Aperçu client de l'admin** : `src/vip/plan3d/preview/AdminPreview.tsx` (contrat du lot D, export par défaut
  `({ vip3d, onClose })`). Il réutilise le lanceur de la Console du lot C (`Vip3dPreviewLauncher`, trois options
  facultatives ajoutées : `autoOpen`, `onClosed`, `source` ; la Console ne change pas). Zones et formules lues par
  les `zone_id` du plan (`preview/pageInput.ts`, testé), aucune table prise, choisir une table referme l'aperçu.
  Mesure : `preview: 'admin'`. Compile (tsc), testé ; **pas vu à l'écran** (aucun compte démo n'est super admin).

### Prouvé contre la vraie base (paquet actif du lot E, soirée « Yuno Reggaeton Party » du 19/12)

App locale de cette branche, Chrome sans tête, 390 × 844, compte `owner@womber.fr`, en français, anglais et
espagnol, parcours entier sans simulation ni paiement. Captures : `captures/lot-a/reel/` (étapes en français, une
planche par langue `parcours-fr|en|es.webp`).

| Étape | Résultat |
|---|---|
| Billets | plan couché, tables 2, 8, 9 éteintes, 6 hachurée, Pista « Complet », bouton « Réserver une table · dès 500 € » |
| Vous serez combien ? | 6 personnes, « Voir les 5 tables pour 6 » |
| Vue de haut | Backstage « Cabina 1 000 € / Pasillo 800 € », Palco « dès 500 € », Pista « Complet » |
| Vue rapprochée | table 2 barrée, **table 8 barrée au bord** (corrigé), table 5 teintée Palco |
| Vue assise table 3, flèche → table 4 | « 1 sur 2 » → « 2 sur 2 », cadrage large, enseigne au milieu |
| Sur le plan | table 4 désignée sur la vue de haut |
| Comparaison | table 1 « +200 € », « Votre table / Mieux placée », « Garder la table 4 / Voir la table 1 » |
| Table prise (2) | « Déjà réservée ce soir », « Table 1 · libre », pas de « Voir quand même » (D12) |
| Réserver la table 3 → Vos infos | à 150 ms la salle se fond sur la forme de « Vos infos » du lot B, puis la page remplie (800 / 16 / 816 €, acompte 416 €, 400 € au club) ; adresse `…/table/<formule>?zone=…&guests=6&table=…&from=3d` |
| Retour | à 250 ms la vue assise de la table 3 est déjà revenue ; adresse `…/billets` |
| Lien `?table=3` depuis la page de la soirée | ouvre la vue assise de la table 3 |

Aucune erreur de page dans les trois langues ; aucun mot d'une autre langue relevé dans le texte des écrans.

### Le club place lui-même (D10), mode `basic`, interrupteur

- **D10, prouvé à l'écran, pas en base** : même soirée réelle, réponse de `get_event_vip_3d` retouchée comme le
  serveur la rend quand `vip_placement_enabled = false` (`client_picks: false`, numéros retirés), rien d'écrit en
  base (`reel/d10-club-place.webp`). Aucun numéro de table, vue assise d'une table représentative, « Le club vous
  place dans cette zone », bouton « Réserver en Backstage · Pasillo ». Le chemin serveur (le club de la démo place
  vraiment) n'est pas joué : il faudrait changer `venues.vip_placement_enabled` du club démo.
- **Sans paquet = page d'aujourd'hui, prouvé à l'écran** (`reel/sans-paquet-page-actuelle.webp`, réponse `null`) et
  par le test d'empreinte du bloc Tables de `TicketSelection` (inchangé).
- **Mode `basic` et interrupteur éteint hors démo : lus dans le code, pas joués.** `get_event_vip_3d` rend `null`
  pour une soirée `tables_mode = 'basic'` (migration du socle, ligne 878) et hors démo tant que
  `app_settings.vip_3d_enabled` est faux ; le front affiche alors la page d'aujourd'hui (point ci-dessus). Aucune
  soirée `basic` de la démo n'a été ouverte, et l'interrupteur n'a pas été basculé.

### Écarts relevés en rejouant

- **Le bloc 2D s'affiche le temps de la lecture de la 3D**, puis cède la place à la 3D (la page n'attend pas
  `get_event_vip_3d`). Invisible quand la réponse arrive vite, visible sur un réseau lent. Attendre la réponse avant
  de dessiner le bloc Tables changerait la page des clubs SANS 3D (un temps d'attente de plus) : à trancher.
- Le lien de partage `?table=3` garde le numéro ; l'adresse de la page de la soirée est remplacée par `…/billets`.

## Contrat proposé au lot E (fabrication des paquets)

- `label_at["zoom:<secteur>#<n>"]` : ancrage de l'étiquette du n-ième prix de la vue rapprochée, du haut vers le bas.
  Facultatif. `scripts/vip-3d/casanova-to-v1.mjs` l'écrit pour Casanova.
- `at["zoom:<secteur>"]` de TOUTE table visible dans la vue rapprochée (pas seulement celles du secteur). Facultatif :
  à défaut l'app la déduit de la vue de haut ; le script l'écrit pour Casanova.

## Non prouvé

- **iPhone réel** (Safari, WebView de l'app, navigateur d'Instagram) : rien n'a tourné sur un vrai téléphone. Le banc
  est Chrome sans tête à la taille d'un téléphone. Reste à voir : lecture en ligne des vidéos de vol dans la WebView
  et dans Instagram, mémoire du WebGL sur un vieil iPhone, barre d'adresse qui bouge pendant la vue assise.
- « Réduire les animations » : écrit, pas rejoué en capture. Hauteurs d'écran autres que 390 × 844 : jouées au banc
  seulement (417 × 638, 430 × 740), pas contre la vraie base.

## Mots à valider (clés provisoires, marquées « PROVISOIRE » dans `res3d.ts`)

| Clé | FR | Pourquoi |
|---|---|---|
| `vip.res3d.g.see1` | Voir la table pour {g} | la maquette n'écrit que le pluriel |
| `vip.res3d.t.payToday` | À régler aujourd'hui | formule payée en entier en ligne (la maquette n'a que des acomptes) |
| `vip.res3d.look.entrance` / `stage` / `wc` / `dancefloor` / `vip` | L'entrée, La scène, Les toilettes, La piste, Le carré VIP | repères absents de la maquette (seuls DJ et bar) |
| `vip.res3d.toast.copied` | Lien copié | la maquette écrit « Lien copié : … » |
| `vip.res3d.err.read` / `err.simple` | La vue 3D n'a pas pu s'ouvrir. / Voir le plan simple | message de repli non écrit dans la SPEC |
| `vip.res3d.t.perPerson` (EN) | from €80/person | la maquette n'a que le français « /pers. » |

## Écarts restants (à trancher par Paul)

- **« Tables qui respirent » sur la page Billets** : la maquette dessine l'aperçu immobile (`still: true`, peint une
  fois) ; seule la vue plein écran respire. L'app reproduit la maquette. Si Paul veut la respiration dans la carte de
  la page, c'est quelques lignes.
- La maquette affiche « Le bar » une fois par étiquette de table (défaut de la maquette) ; l'app n'affiche qu'une fois
  chaque repère.
- La phrase d'atout de la carte de comparaison (« Au bord de la scène, face au DJ ») vient d'un texte du club, que
  rien ne saisit encore : vide dans l'app tant que la Console ne l'écrit pas.
- « Minimum en consommation » montre le prix de la formule (dans la démo, le prix EST le minimum).
