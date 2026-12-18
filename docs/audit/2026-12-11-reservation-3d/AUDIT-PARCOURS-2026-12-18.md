# Audit du parcours client de réservation 3D (18/12)

Demande de Paul (18/12, relayée par le CTO) : comprendre les défauts vus en testant la soirée démo « No More Fridays »
(Campana Club) et la soirée « Après Ski » d'OUI.JADORE, puis corriger. Ce fichier est l'audit seul : **rien n'est corrigé
ici**. Aucune écriture en base, aucun rendu, aucun déploiement.

Méthode : lecture des cinq captures de Paul (15 à 19), lecture du code (`src/vip/plan3d/*`, `PublicPage.tsx`,
`TicketSelection.tsx`), lecture des trois paquets actifs en base (lecture seule), rejeu à l'écran en local sur la soirée
démo (compte `owner@womber.fr`, fenêtre 390 × 743), mesure des vidéos de descente avec `ffprobe`.

## 1. Ce qui est prouvé

### C1. Le calque 3D est mesuré pendant que la page glisse, et garde une mauvaise hauteur (captures 15, 17, 18)

C'est la cause des bandes noires, de l'image écrasée, des numéros et étiquettes « hors du plan » et du texte fantôme
derrière les cartes.

- Le calque (`.v3d-ov`, `position: fixed; inset: 0`) est rendu **dans** la page Billets, à l'intérieur de
  `<PublicPage variant="flow">` (`TicketSelection.tsx`), une boîte animée qui glisse à l'arrivée sur la page (moins de
  350 ms). Tant qu'un parent est en cours de glissement, un élément « fixe » ne prend plus la taille de l'écran : il
  prend la taille de ce parent, c'est-à-dire toute la hauteur de la page. `PublicPage.tsx` l'écrit lui-même : « ne pas
  envelopper d'éléments position:fixed ».
- `resize()` (`Vip3dChooser.tsx`) lit la taille de la scène une fois à l'ouverture, puis seulement quand la fenêtre
  change de taille. Si le calque s'ouvre pendant le glissement, il retient la hauteur de la page (1 269 px mesurés)
  au lieu de celle de l'écran (743 px), et rien ne la corrige ensuite.
- Conséquence : l'image est dessinée pour 1 269 px puis écrasée dans 743 px (ronds des tables en ovales, bandes
  noires), alors que les étiquettes et numéros sont posés pour 1 269 px sans être écrasés : ils tombent sous l'image.
- **Reproduit à l'identique** : en posant une transformation sur ce parent au moment de la mesure, j'obtiens la
  capture 15 de Paul trait pour trait (image écrasée, « CARRÉ DJ » au milieu, « 1 » et « 2 » décalés, « SALON »
  fantôme derrière les cartes). Mesures : tampon de dessin 780 × 2 539, cadre affiché 390 × 743.
- Les chiffres des captures de Paul collent : sur la 17, les étiquettes sont placées pour une scène d'environ 1 300 px.
- Quand cela arrive en vrai : chaque fois que le calque s'ouvre dans les 350 ms qui suivent l'arrivée sur la page.
  C'est le cas du **retour depuis « Vos infos »** (le calque se rouvre tout seul), d'un lien de table partagé, et d'un
  toucher très rapide. Cela explique « après un retour » (17, 18).
- La capture 16 (« Sur le plan », juste) : la mesure était bonne à ce moment-là.
- Ce défaut est du **système**, pas de la salle. Il touche toute salle, toute soirée, y compris « Après Ski ».

### C2. Les étiquettes ne suivent pas toujours la même vue que l'image (capture 18)

- L'image dessinée suit `viewRef.current.key` ; les étiquettes suivent `viewKey`, déduit du mode
  (`mode === 'zoom' ? vue de la zone : vue de haut`, ligne 843).
- Quand on touche une table prise depuis la vue rapprochée d'une zone, le mode passe à « aperçu » (`peek`) : l'image
  reste la vue rapprochée, les étiquettes deviennent celles de la salle entière. On voit « ENTRÉE », « BACKSTAGE »,
  « BORD DE PISTE », « LOGES », « BAR » et les numéros 1 à 9 posés n'importe où sur la vue rapprochée.
- **Reproduit** en local (zone Backstage, toucher la table 1 prise).
- Même décalage, plus court, pendant les animations d'entrée et de sortie d'une zone (le mode change avant la fin
  du mouvement).
- Défaut du **système**.

### C3. Une table prise ouvre une fiche (capture 18), contraire à la décision D12

- D12 (validée) : « Une table prise est éteinte. Pas de "Voir quand même", pas de visite. »
- Le code ouvre pourtant une fiche « TABLE 2 · Déjà réservée ce soir » (`onTable` puis `peek`, et `goSeat` renvoie
  aussi vers `peek`). **Reproduit.**
- Défaut du **système**.

### C4. La navigation n'est pas la règle voulue par Paul

Règle voulue : salle entière → un toucher sur une table ou une zone zoome **toujours** sur la zone → on touche la
table → vue de la table. Retour = la zone. Retour encore = la salle.

Ce que fait le code aujourd'hui :
- La vue rapprochée n'existe que pour une zone à **deux prix** qui a une image rapprochée dans le paquet
  (`s.multi && s.zoomKey`). Dans les paquets Casanova, seule Backstage en a une.
- Toucher une table libre de Backstage depuis la salle : zoom, puis départ immédiat vers la vue de la table, sans
  arrêt sur la zone.
- Toucher une zone à un seul prix (Patio, Piste) : aucun zoom, départ direct vers la première table libre.
- Retour depuis une table : la zone seulement si elle est à deux prix, sinon la salle entière.
- Défaut du **système** (la règle), plus un manque de la **salle** (pas d'image rapprochée pour Patio ni Piste).

### C5. Cadrage : la vue rapprochée ne remplit pas l'écran

- `fitView` fait tenir l'image entière entre la barre du haut et les cartes du bas. La vue rapprochée livrée fait
  1 755 × 2 700 (même taille que la vue de haut) : selon la hauteur d'écran elle laisse des bandes, ou des tables
  passent sous les cartes (vu en local : la table du bas est à moitié sous les cartes).
- Aucun test ne fige le cadrage à plusieurs hauteurs d'écran.
- Défaut du **système** (règle de cadrage) ; la **salle** doit fournir une image rapprochée cadrée sur ses tables.

### C6. La descente tremble : trois causes mesurées

Fichiers `fly_bs_t1.mp4` et `fly_room_t5.mp4` du paquet démo (les mêmes fichiers servent OUI.JADORE) :

| Mesure | Valeur |
|---|---|
| Taille | 720 × 1 108 |
| Cadence | 30 images par seconde |
| Durée | 3,33 s, 100 images |
| Images en double | 12 sur 100 (88 images différentes) |
| Débit | environ 1 Mb/s, H.264 High |

1. **12 images sur 100 sont des doublons** : le mouvement s'arrête puis repart, c'est une saccade présente dans le
   fichier lui-même. Cause de la **salle** (rendu ou encodage).
2. **La vidéo est agrandie** : 720 px de large pour un iPhone qui en affiche 1 179 à 1 290. Elle est floue et son
   grain bouge. Cause de la **salle**.
3. **Le cadre de la vidéo est animé par sa largeur, sa hauteur et sa position** (`flight.ts`, `video.animate` sur
   `width / height / left / top`) : le navigateur recalcule la mise en page à chaque image au lieu de laisser la
   carte graphique faire. Cause du **système**.

S'y ajoute un quatrième effet, au raccord :

4. **À l'arrivée, la vue tourne** : après la vidéo, `turnToStart` fait pivoter le panorama vers `look_u`. Or la fin
   de la vidéo et `look_u` ne regardent pas au même endroit, d'où un coup de volant. Et `look_u` ne vise pas le DJ :

| Table | Repère DJ dans la vue (u) | Regard d'arrivée (`look_u`) | Vers le DJ ? |
|---|---|---|---|
| 1 | 0,42 | 0,42 | oui |
| 2 | 0,58 | 0,58 | oui |
| 3 | 0,70 | 0,50 | non |
| 4 | 0,77 | 0,50 | non |
| 5 | aucun repère DJ | 0,50 | non |
| 6 | 0,79 | 0,50 | non |
| 7 | 0,81 | 0,50 | non |

   Cause de la **salle** (données du paquet), plus une règle à poser dans le **système** : la dernière image de la
   vidéo, la première image du panorama et le regard d'arrivée doivent être les mêmes, tournés vers le DJ.

### C7. Ce que les images de la salle ont de faux (captures 15 et 19)

- **Numéros cuits dans les images** : petits « 1 », « 2 », « 3 » couchés à gauche des tables dans `zoom_bs.webp`.
  Contraire à D4 (la page dessine les numéros). Cause de la **salle**.
- **Anneau bleu en bas à droite** de la vue Backstage : ce n'est pas dans l'image. `draw.ts` dessine toutes les tables
  qui ont une position dans la vue, y compris la table 5 d'une autre zone, dans la couleur de sa zone. Cause du
  **système** (règle : dans la vue d'une zone, les tables des autres zones ne sont pas mises en avant) et de la
  **salle** (le paquet d'OUI.JADORE donne à la table 5 une position dans la vue Backstage).
- **Tables 8 et 9 (Piste) sans vue assise** : `seat` absent dans les trois paquets. Elles n'ont que « Sur le plan ».
  Cause de la **salle**.

### C8. La démo n'a pas le plan demandé

- Aujourd'hui (paquet `4c3aee49`, club démo) : quatre catégories, Carré DJ 900 €, Salon 700 €, Loges, Bord de
  piste 350 €.
- Demandé : trois zones, Backstage 800 € (10 personnes max), Patio 560 € (8 max), Piste 360 € (6 max).
- La démo est remise à zéro chaque jour par `scripts/demo/reset.mjs` (session « Refonte du compte démo VIP ») : tout
  changement doit passer par elle, sinon il disparaît le lendemain. **Pas encore discuté avec elle.**

## 2. Ce qui n'est pas prouvé

- Que C1 est bien ce qui est arrivé dans le navigateur de Paul : la cause est reproduite et les mesures de ses
  captures concordent, mais je n'ai pas son navigateur.
- « Après Ski » n'a pas été rejoué à l'écran pendant cet audit (compte réel : lecture du paquet seulement). Ses
  défauts de la capture 19 sont expliqués par C7.
- La part de chaque cause dans le tremblement de la descente (C6) : seul un essai sur un vrai iPhone la dira.
- Safari et la WebView de l'app : non essayés.

## 3. Système ou salle

| Défaut | Système (corrigé une fois pour toutes) | Salle (fichiers et positions) |
|---|---|---|
| C1 mesure pendant le glissement | oui | |
| C2 étiquettes d'une autre vue | oui | |
| C3 fiche d'une table prise | oui | |
| C4 règle de navigation | oui | une image rapprochée par zone |
| C5 cadrage | oui | image rapprochée cadrée sur les tables |
| C6 descente | cadre animé, raccord | vidéos (taille, doublons), regard vers le DJ |
| C7 numéros cuits, anneau, vues manquantes | règle des tables voisines | images sans numéros, vues des tables 8 et 9 |
| C8 plan de la démo | | données de la démo |

## 4. Plan de correction proposé (rien n'est commencé)

**Système, dans le composant commun** (le même sert le client, l'aperçu de la Console et « Voir la simulation ») :
1. Sortir le calque de la boîte animée (le rendre à la racine de la page) et suivre la taille de la scène en
   continu, dans tous les cas. Test : calque ouvert pendant le glissement.
2. Une seule source pour « quelle vue est à l'écran » : image, étiquettes et numéros lisent la même clé.
3. D12 : une table prise ne s'ouvre pas, où que l'on soit.
4. Navigation : une machine à trois états (salle, zone, table), la même pour toutes les salles, avec des tests qui
   figent chaque toucher et chaque retour.
5. Cadrage : règle unique, testée à trois hauteurs (petit iPhone, iPhone 16 Pro 402 × 874, grand écran).
6. Descente : cadre animé par transformation, raccord sans rotation à l'arrivée.
7. Dans la vue d'une zone, les tables des autres zones restent neutres.

**Salle Casanova (demande des rendus Blender, donc le oui de Paul)** : voir le plan de rendu présenté à Paul dans la
session de la zone. Rien n'est lancé.

**Démo** : à convenir avec la session « Refonte du compte démo VIP » avant toute écriture.

## 5. Fiche d'adaptation d'une nouvelle salle

But : le système ne change plus ; une nouvelle salle = cette fiche remplie.

**Ce qu'une salle doit fournir**
- Une vue de haut de la salle entière, sans numéro, sans texte, sans halo de couleur cuits dans l'image.
- Une vue rapprochée **par zone**, cadrée sur les tables de la zone, sans numéro cuit.
- Pour **chaque table** : sa position dans la vue de haut, sa position dans la vue de sa zone, une vue assise
  (panorama), le regard d'arrivée tourné vers le DJ, les repères (DJ, bar).
- Pour chaque table : une vidéo de descente de la vue de sa zone vers sa vue assise, dont la dernière image est la
  première image du panorama.
- Les zones : nom, tables, position de l'étiquette dans chaque vue.
- Les repères de la salle (DJ, bar, entrée) dans chaque vue.

**Contrôles à la livraison (à automatiser dans le contrôle du paquet)**
- Chaque table du plan a ses deux positions et sa vue assise.
- Chaque zone a sa vue rapprochée ; chaque table n'a une position que dans la vue de sa zone.
- Chaque table a sa vidéo ; la vidéo fait au moins 1 080 px de large, sans image en double, à cadence constante.
- Le regard d'arrivée de chaque vue assise vise le repère DJ (écart maximal à fixer).
- Les images ne portent ni numéro ni texte (contrôle à l'œil, capture jointe).
- L'empreinte de géométrie du paquet est celle du plan.

**Ce qui est refusé**
- Une table sans vue assise ou sans vidéo.
- Une zone sans vue rapprochée.
- Des numéros, des prix ou des noms cuits dans une image.
- Une vidéo plus petite que l'écran d'un iPhone, ou saccadée.
- Un regard d'arrivée qui ne vise pas le DJ.

Les seuils chiffrés (largeur minimale des vidéos, écart de regard toléré) restent à fixer avec Paul après un essai
sur un vrai iPhone.
