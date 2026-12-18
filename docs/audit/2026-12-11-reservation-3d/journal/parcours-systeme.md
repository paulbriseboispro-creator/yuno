# Parcours client : corrections système (audit du 18/12)

Branche `claude/vip3d-parcours-systeme`, reposée sur `origin/main` à jour (qui contient déjà la règle « libre /
complet » de `claude/vip-3d-repli-9da246`) + l'audit (cherry-pick de f471dc01). Rien poussé, rien
fusionné, rien déployé, aucune écriture en base, aucun rendu. Commits : `009fde76` (règles pures), `c7df6544` (composant),
`152e3dd7` (mesure de la simulation), puis ce journal et les captures (`captures/parcours-systeme/`).

## Fait

| Défaut | Correction | Où |
|---|---|---|
| C1 calque mesuré pendant le glissement | Calque rendu à la racine du document (portail) hors cadre de la Console ; taille de la scène suivie en continu (ResizeObserver dans TOUS les modes) ; mesure en taille de mise en page | `Vip3dChooser.tsx` |
| C2 étiquettes d'une autre vue | La boucle de dessin publie ce qu'elle a dessiné (clé de l'image + zone) ; étiquettes et numéros lisent cela seulement, et restent cachés tant qu'un rendu ne les a pas rattrapés | `Vip3dChooser.tsx` |
| C3 fiche d'une table prise | Plus d'état « aperçu » (`peek`). Une table non libre ne s'ouvre par aucun chemin : toucher, liste, lien partagé, retour du paiement, flèches, étiquettes, puces. Message court EXISTANT, on reste où l'on est | `nav.ts` |
| C4 navigation | Machine à états pure : salle → (table ou zone) zone → table ; retour table → zone → salle → fermer. Une zone sans vue rapprochée livrée a un zoom calculé sur la vue de haut | `nav.ts`, `model.ts` (`zoneView`, `zoneKeyOf`) |
| C5 cadrage | Une règle : les tables d'une zone (halo compris) ET ses étiquettes de prix tiennent entières entre la barre du haut et les cartes du bas ; zoom plafonné (4 fois sur une vue livrée, 2,5 fois sur le zoom calculé) ; pas de bande vide quand l'image peut couvrir | `model.ts` (`zoneView`, `zoneLabels`) |
| C6 descente | Cadre de la vidéo posé une fois, vol par `transform` seulement. L'arrivée finit TOUJOURS sur le repère DJ de la table (sinon `look_u`) : après une vidéo qui finit tout droit, panoramique doux (vitesse nulle au départ et à l'arrivée), lent (40 ms par degré, 1,1 à 3,4 s), démarré pendant le fondu de la vidéo ; aucun mouvement si l'écart est nul. Sans vidéo : ouverture directe sur le DJ ; « Recentrer » aussi | `flight.ts`, `model.ts` (`arrivalU`, `arrivalPanMs`, `easeInOutSine`), `panorama.ts` (`panTo`) |
| C7 tables des autres zones | Dans la vue d'une zone, les tables des autres zones sont grises (pas la couleur de leur catégorie), non touchables ; une prise reste barrée | `draw.ts` (`tableHex`) |
| Simulation de la Console | La fenêtre est réduite à l'échelle de l'écran : la scène se mesure désormais en taille de mise en page et les touchers sont ramenés à ce repère | `Vip3dChooser.tsx` |

La navigation ne dépend pas du nombre de prix d'une zone (`multi` ne sert plus qu'aux mots) : une zone à un seul prix
avec une vue rapprochée (Backstage de la future démo) se zoome pareil. Testé.

Règle « le club place lui-même » (D10) : même machine. Dans la zone, toucher une table ou une carte de prix ouvre la
vue de sa catégorie (sans numéro) ; l'état « table » porte la catégorie. Règle de Paul du 11/12 : le paquet peut n'avoir qu'une vue et un
vol PAR PRIX ; la vue d'une catégorie est donc la table de la catégorie qui a sa vue assise (libre de préférence), sinon
la table du milieu (paquet à une vue par table). Testé sur les deux formes.

## Prouvé

**Tests** (`src/vip/plan3d/__tests__/nav.test.ts`, 42 tests, au moins un par défaut) : chaque toucher et chaque retour de C4 ;
chaque chemin de C3 (plan, lien, retour du paiement, liste, flèches, étiquettes, puces, bloquée, trop petite, complet) ;
D10 ; cadrage d'une zone (tables + étiquettes) et de la salle à 375 × 667, 402 × 874, 1 280 × 900 ; zoom calculé de
Palco et Pista ; teinte neutre (C7) ; regard d'arrivée et transformation du vol (C6). `npx vitest run src/vip` : 348
réussis. Lint : 0 erreur (aucun avertissement ajouté). Typage : 0 erreur. Build : exit 0, calque 47 Ko à part.

**À l'écran** (local, Chrome sans tête, vraie base, compte `owner@womber.fr`, soirée « No more Fridays ») :

| Preuve | Avant (f471dc01) | Après |
|---|---|---|
| Calque ouvert pendant que la page glisse | tampon 390 × 1 271 pour un cadre 390 × 848, calque dans la boîte qui glisse | tampon = cadre (390 × 848), calque sous `<body>` |
| Toucher une table depuis la salle | ouvre directement la table | s'arrête sur sa zone |
| Zone sans vue livrée (Bord de piste, Loges) | aucun zoom | zoom calculé, étiquette de prix au-dessus du cadre |
| Toucher une table prise (Backstage) | fiche « déjà réservée » | message « Table 1 · déjà réservée », on reste sur la zone, étiquettes de la zone |
| Retours | table → salle | table → zone → salle |
| Descente vers la table 1 (organisateur démo) | coup de volant 150 ms après la vidéo | panoramique doux qui part pendant le fondu, repère DJ au centre exact de l'écran à la fin (195 sur 390) |

Rejoué aussi : 375 × 667 et 1 280 × 900 (tampon = cadre partout), anglais et espagnol (aucun mot d'une autre langue ;
les noms de zones sont ceux du club), organisateur démo (« Casanova 3D · démo A »), aperçu de la Console (Plan de salle
› 3D) et « Voir la simulation » (tampon = cadre 402 × 874 après correction).

Captures : `captures/parcours-systeme/` (avant-402, apres-402-*, apres-375, apres-1280, apres-402-en / es, orga-402,
console-apercu-et-simulation).

## À juger par Paul à l'écran

- Le panoramique de raccord (vidéo qui finit tout droit → DJ) : vitesse (40 ms par degré, entre 1,1 et 3,4 s) et
  courbe. Il disparaît de lui-même quand les vidéos finiront sur le DJ.
- Le zoom calculé d'une zone sans vue livrée, plafonné à 2,5 fois la salle entière (au-delà l'image devient floue).

## Pas prouvé

- Vrai iPhone, Safari, WebView de l'app : rien. Le tremblement résiduel de la descente (vidéos à 720 px, 12 images en
  double sur 100) est dans les fichiers de la salle, pas corrigé ici.
- « Après Ski » (OUI.JADORE) : pas rejoué (aucune écriture ni session sur ce compte).
- Retour depuis « Vos infos » sur une table devenue prise : prouvé par test seulement.
- La démo club a changé pendant le travail (seules 8 et 9 libres, sans vue assise) : la descente est prouvée sur la
  soirée de l'organisateur démo. Anglais, espagnol et les deux autres hauteurs ont été rejoués AVANT le panoramique
  doux et la reprise sur `origin/main` ; le français 402 × 874 et l'organisateur, après.
- Pincer dans la fenêtre de simulation réduite : le centre du pincement n'est pas ramené au repère de mise en page
  (écart de 2,5 %). Le toucher, lui, l'est.
- Sur grand écran, la vue rapprochée livrée de Backstage (plus étroite que l'écran) se cale du côté de ses tables : une
  bande noire à droite, aucune table coupée.

## Ce qui reste à la salle (pas au système)

- Numéros cuits dans `zoom_bs.webp` (petits « 1 », « 2 », « 3 » à gauche des tables).
- Pas de vue assise pour les tables 8 et 9 : leur « vue » est « Sur le plan ».
- Vidéos : 720 px de large, images en double, et une fin qui regarde tout droit et pas le DJ.
- Pas de vue rapprochée livrée pour Patio / Alcova et Piste (le zoom calculé tient lieu).

## Contrôles de paquet (proposition, non écrits)

Écrire ces contrôles demande des mots nouveaux dans l'admin et un code nouveau partagé avec la base : rien n'est écrit.
Proposition : AVERTISSEMENTS pour tout paquet (les trois paquets en ligne ne tombent pas), refus seulement pour une
nouvelle livraison une fois les seuils fixés avec Paul. Contrôles : vue rapprochée par zone, position d'une table
seulement dans la vue de sa zone, vue assise et vidéo par table, vidéo ≥ 1 080 px sans image en double, regard
d'arrivée (fin de vidéo) vers le DJ à un écart toléré près.
