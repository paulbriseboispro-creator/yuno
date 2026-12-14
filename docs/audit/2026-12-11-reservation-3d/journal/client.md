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

## Contrat proposé au lot E (fabrication des paquets)

- `label_at["zoom:<secteur>#<n>"]` : ancrage de l'étiquette du n-ième prix de la vue rapprochée, du haut vers le bas.
  Facultatif. `scripts/vip-3d/casanova-to-v1.mjs` l'écrit pour Casanova.

## Non prouvé

- **iPhone réel** (Safari, WebView de l'app, navigateur d'Instagram) : rien n'a tourné sur un vrai téléphone. Le banc
  est Chrome sans tête à la taille d'un téléphone. Reste à voir : lecture en ligne des vidéos de vol dans la WebView
  et dans Instagram, mémoire du WebGL sur un vieil iPhone, barre d'adresse qui bouge pendant la vue assise.
- Vraies données de prod : `get_event_vip_3d` n'existe pas en base (migration du socle jamais appliquée) ; le banc
  simule sa réponse.
- La page « Vos infos » du lot B : le banc passe par le `TableCheckout` de cette branche, qui affiche son ancien
  squelette pendant ~1,4 s après le fondu. Le lot B rend désormais la forme de « Vos infos » en 88 ms avec
  `from=3d` (`Table3dInfosSkeleton`, commit 357994ce sur `claude/fervent-booth-b6f56b`) : le fondu de la salle
  (0,32 s) tombera dessus. Non rejoué ici tant que les deux branches ne sont pas réunies.
- Mode « le club place lui-même » (D10) et « Réduire les animations » : écrits, pas rejoués en capture.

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
