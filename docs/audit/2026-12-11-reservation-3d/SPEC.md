# Réservation de table en 3D — cahier des charges (11/12/2026, à valider par Paul)

Session « vip-3d-reservation », branche `claude/vip-3d-reservation-b5bdcd` (partie de `claude/vip-integration-7ba7b3`).
Maquette cliquable : `maquette/reservation-3d.html` (ouvrir dans Chrome, `?s=<écran>` ouvre un écran, liste à gauche).
Décisions à trancher : `DECISIONS.md`. Captures : `captures/`.

Rien n'est codé tant que Paul n'a pas validé ce document et la maquette.

## 0. En une phrase

Un club dont Paul a fabriqué le plan 3D montre sa salle « en vrai » sur la page Billets (`/billets`) ; le client s'y promène
(vue de haut → zone → assis à la table), choisit sa table et arrive au paiement avec la table et la formule déjà
prises. Tout le reste de Yuno ne change pas : le club gère en 2D, l'argent suit le chemin d'aujourd'hui, et dès que la
3D n'est pas sûre, le client retombe sur la 2D.

## 1. Ce qu'est la « 3D » (et ce qu'elle n'est pas)

Ce n'est pas de la 3D temps réel. Ce sont des **images calculées à l'avance dans Blender**, par Paul, club par club
(méthode de la démo Madrid, `madrid-3d-demo-23ff41/docs/madrid-tables/`) :

| Pièce | Rôle | Poids Casanova |
|---|---|---|
| Vue de haut (`top`) + masque des lumières (`top_light`) | La salle vue d'en haut ; la page teinte la lumière de chaque table selon sa catégorie et son état | 86 + 23 Ko |
| Vues rapprochées (`zoom:<zone>`) + masques | Une zone où plusieurs prix se côtoient (Backstage : Cabina et Pasillo) | 79 + 34 Ko |
| Vols de caméra (`.mp4`) | Passage animé d'une vue à l'autre (salle → zone, zone → table) | 200 à 420 Ko chacun |
| Vue assise par table (panorama partiel 200° × 105°) | Ce que le client voit assis à sa table ; il regarde au doigt | 400 Ko |
| Fichier de scène (`manifest.json`) | Coordonnées de chaque table et de chaque zone sur chaque image, repères (DJ, bar, entrée…) | 2 Ko |

Avec la page Billets ne se chargent que la vue de haut, son masque et le fichier de scène (≈ 110 Ko). Le reste
se charge quand le client ouvre l'expérience, puis au fil de ses appuis.

## 2. Parcours du client

### 2.1 Page « Billets » — la section Tables VIP devient une porte (écrans `c1`, `c1p`)

Retours de Paul (11/12) : l'aperçu vit sur la **vraie page de sélection** (`/billets`, `TicketSelection`), dont le
design ne change pas (en-tête flou, étapes, onglets Billets / Tables VIP, cartes de billets, guest list). Seule la
section **Tables VIP** change, et elle devient très courte :

- Le **plan à l'horizontale** (vue de haut tournée d'un quart de tour, cadre 3:2, toute la salle dans le cadre),
  lumières des tables à la couleur de leur catégorie, tables prises éteintes, étiquettes de zone avec prix, pastille
  « Vue 3D ».
- Sur le plan, des étiquettes courtes (nom de zone et pastille de couleur, DJ, Bar), posées dans le vide : jamais sur
  une table. Les ancrages sont propres à la vue horizontale (`label_at.land` dans le paquet, à côté de ceux du plein
  écran).
- Sous le plan, dans la même carte, **la liste des zones** : une ligne par catégorie (pastille, nom, secteur en gris,
  « min. 1 000 € », « 2 libres » en vert ou « Complet » en gris). C'est le contexte qui justifie le clic.
- Dessous, **un seul bouton** plein largeur « Réserver une table · dès 500 € » (Pista à 300 € est complète). Plus de puces de zone ni de cartes de
  formule : tout se passe en plein écran.
- **Un seul rouge à la fois** : dès qu'un billet est choisi, la barre de paiement des billets apparaît (rouge,
  « Continuer ») et le bouton des tables passe en couleur neutre (fond de carte, contour gris). Il redevient rouge
  quand plus aucun billet n'est choisi.
- Le plan et le bouton font la même chose : ils ouvrent le plein écran sur l'étape « Vous serez combien ? ».
- Seules la vue de haut et son masque se chargent avec la page (≈ 110 Ko), en paresseux.
- **Le pivot** (1,05 s) : le plan quitte la carte, se soulève (légère perspective, lueur rouge dessous), tourne d'un
  quart de tour et s'agrandit jusqu'au plein écran pendant que le fond noircit ; puis la barre du haut et la feuille du
  bas glissent en place. Courbe de vitesse des vols de Blender. Retour : le chemin inverse, le plan se recouche dans la
  carte. « Réduire les animations » : simple fondu. Le plan est dessiné sur un canvas, la rotation est un calcul de la
  vue : les étiquettes restent droites pendant tout le mouvement.
- La page de la soirée (`EventDetails`) ne change pas ; son bouton mène toujours à `/billets`.

### 2.1 bis Étape 1 du plein écran : « Vous serez combien ? » (écran `c1g`)

- La feuille « Vous serez combien ? » n'apparaît qu'une fois le pivot du plan terminé (jamais pendant l'animation).
- **Mémoire du nombre** : seul un nombre VALIDÉ (« Voir les … tables ») est gardé. Revenir aux billets puis rouvrir
  les tables reprend ce nombre et va droit à la salle. Revenir sans avoir validé oublie le nombre en cours : la
  question revient à la prochaine ouverture. Depuis la question rouverte par la pastille « 6 pers. », Retour garde le
  dernier nombre validé et revient à la salle.
- Toujours la première étape. Feuille en bas : « Réserver une table / Vous serez combien ? », gros compteur − 6 +
  (style `VipGuestCounter`), bouton rouge « Voir les 5 tables pour 6 ». Pas de raccourcis de nombres : − et +
  seulement. Pendant cette étape, le plan est un peu plus petit (au-dessus de la feuille).
- **Le plan réagit en direct** : à chaque changement du nombre, seules les tables libres assez grandes restent
  allumées, les autres s'éteignent presque (10 %). Aucune table assez grande : « Voir les tables » est grisé.
- Valider : la feuille s'efface et **le plan s'agrandit en douceur jusqu'au plein écran** (0,9 s, courbe des vols,
  halo rouge qui monte puis retombe) ; pendant le mouvement, les tables qui conviennent s'illuminent d'un éclat. Puis
  les cartes « Tables pour vous » remontent (une par catégorie : prix, « 2 tables pour 8 », estompée s'il n'y en a
  aucune), et on suit le modèle de Madrid. « Réduire les animations » : sans mouvement.
- La pastille « 8 pers. » de la barre du haut rouvre la question ; le nombre part au paiement (`guests=`).
- Règle de capacité : celle d'aujourd'hui (`clientTableAction`, places + personnes en supplément).

#> **Images branchées (12/12)** : la maquette utilise les rendus finis de la démo Madrid : une vue assise par table
> (`pano_t1` à `pano_t7`, repères DJ / Bar calculés dans Blender), un vol par table (`fly_bs_t1-4` depuis le zoom du
> Backstage, `fly_room_t5-7` depuis la salle vers le Palco), et un zoom salle → Backstage qui n'est plus une vidéo :
> la même caméra avec un objectif plus long, la vue haute s'agrandit et se cale au pixel sur l'image du zoom
> (calage sur les tables 1-4). Vidéos réencodées en 720 px pour la maquette ; la production gardera les originaux.

## 2.2 L'expérience plein écran (écrans `c2` à `c5`)

Un **calque** posé sur la page `/billets` (pas l'API plein écran : le trafic vient du navigateur d'Instagram, qui la refuse).
Il pousse une entrée d'historique : le retour du téléphone, le geste de retour d'iOS ou le « < » ferment l'étape en
cours, puis le calque. Fond noir, barre fine en haut (retour, titre de la soirée, date · club), DA publique.

1. **Vue de haut** (`c2`). Toute la salle. Chaque table brille à la couleur de sa catégorie. Étiquettes de zone avec
   prix. Repères DJ, bar, entrée. **Chaque zone est cernée d'un cadre fin** (trait 1 px, fond à peine teinté) qui serre les tables et leurs banquettes sans déborder (rectangle propre à chaque zone dans le paquet, `frame`) : couleur
   de sa catégorie, dégradé de ses couleurs quand elle a plusieurs prix (Backstage : or → bleu), pointillés gris quand
   elle est complète ; le cadre s'affirme quand la zone est choisie. Pas de cadre dans l'aperçu de la page.
   En bas, **une carte par ZONE** (pas par catégorie) : zone à un seul prix → « Palco · 500 € · 2 tables pour 6 », un
   appui mène **droit à la vue assise** ; zone à plusieurs prix → « Backstage · dès 800 € · 2 prix · 3 tables », un
   appui mène à la **vue rapprochée**, qui montre alors une carte par prix (Cabina, Pasillo). Les cartes et le plan
   sont liés dans les deux sens (toucher une zone sur le plan = toucher sa carte). Pincer =
   zoomer, glisser = déplacer, double appui = s'approcher. Un bouton « Liste » ouvre la même chose en liste (accessibilité).
2. **Appui sur une zone** : si la zone a une vue rapprochée, vol de caméra puis vue rapprochée (`c3`) ; sinon on va
   directement à la table du milieu de la zone. Un appui sur une table va directement à la table.
3. **Vue assise** (`c4`) : vol jusqu'à la banquette, puis panorama. Un doigt tourne la tête, deux doigts zooment,
   bornes = bords de l'image. Repères flottants « DJ », « Bar » qui suivent le regard. Boutons en haut « Voir le DJ »,
   « Le bar », « Recentrer ». Carte flottante en bas :
   - catégorie (pastille de couleur), « Table 3 » en grand, « jusqu'à 10 personnes » ;
   - « Minimum en consommation 1 000 € » · « Acompte aujourd'hui 200 € » (ou « Réglé sur place ») · « dès 100 € / personne » ;
   - les autres tables libres de la même catégorie en pastilles (« Table 1 · Table 2 ») : passer de l'une à l'autre
     sans vol (fondu) ;
   - bouton rouge « Réserver la table 3 » ; icône de partage.
   **Changer de table sans quitter la vue assise** (club qui laisse choisir sa table, une vue par table) : deux flèches
   rondes, à gauche et à droite à mi-hauteur, passent à la table suivante ou précédente **du même prix**
   (Pasillo : tables 3 et 4). Jamais vers une table plus chère ou moins chère : ça, c'est l'affaire du clic sur une
   autre table (proposition, à concevoir). Ne défilent que les tables
   libres et assez grandes pour le groupe, dans l'ordre de la salle, en boucle. Glisser la carte du bas fait la même
   chose ; glisser la vue, non (il tourne la tête). Repère sous le nom : des points et « 1 sur 2 ». Transition :
   fondu de 0,3 s qui glisse dans le sens de la flèche, même direction du regard ; un vol entre deux tables voisines
   viendra plus tard (un rendu par paire). Pas de flèches quand la zone n'a qu'une table possible, ni pour un club
   qui ne place pas (une vue par prix). Mesure : `vip_3d_table_switched`.
   **Zoom libre sur la vue de haut** (`c2z`). Pincer (ou molette) zoome là où sont les doigts, glisser déplace ;
   de 1 à 4 fois, la salle ne sort jamais du cadre. Dès qu'on a zoomé, une pastille « Toute la salle » recadre en
   douceur. Un glissement n'est jamais pris pour un toucher de table. Même geste sur la vue rapprochée du Backstage
   et sur « Sur le plan ». Le zoom survit à un redimensionnement (barre d'adresse iOS). À prévoir pour la
   production : une vue de haut plus fine (aujourd'hui 1 755 px de large, floue au-delà de ×2), ou des tuiles.
   **Revoir la table sur le plan** (`c4w`). En vue assise, une bascule au-dessus de la carte : « Vue assise » /
   « Sur le plan ». Sur le plan : la salle entière vue de haut, seule la table choisie allumée (les autres presque
   éteintes, cadres de zone gardés), deux anneaux qui pulsent autour d'elle et une étiquette blanche « Table 3 ». La
   carte ne change pas : on peut réserver d'ici. « Vue assise » ramène au même regard. Mesure :
   `vip_3d_where_opened`.
   **Une autre table, vue depuis sa place : l'upsell et le downsell** (`c4u`). Chaque table visible depuis la vue
   assise porte une petite étiquette accrochée dans la salle, qui suit le regard comme les repères DJ / Bar : son
   numéro et l'écart de prix avec la table où l'on est (« +200 € » à la couleur de sa catégorie si elle est plus
   chère, « −200 € » en vert si elle l'est moins, « Même prix », ou grisée : « Réservée », « 6 pers. max »). Règle de distance : l'étiquette de la table la plus proche passe devant ;
   plus une table est loin, plus son étiquette est petite (jusqu'à −22 %) et discrète, et si elle chevaucherait une
   étiquette plus proche, elle monte (son trait s'allonge) au lieu d'être cachée. Pas de
   fiche en perspective dans la vue : illisible sur téléphone, elle bougerait avec le regard et cacherait la salle.
   Toucher l'étiquette remplace la carte du bas par une **comparaison** : pastille de l'écart + ce qui change (upsell :
   l'atout de la catégorie, « Au bord de la scène, face au DJ » ; downsell : « 200 € de moins, toujours assez grande
   pour vous »), deux colonnes « Votre table » → l'autre (minimum, places, acompte : rien de plus), puis
   « Garder la table 3 » et « Voir la table 1 », de même taille (blanc, jamais le rouge de la réservation). « Voir » passe à sa vue
   assise par un fondu ; de là, ses propres étiquettes proposent le chemin inverse. Les flèches se cachent pendant la
   comparaison. Données du paquet : `seat_views[].tags = [{ table, u, v }]` (position de chaque autre table dans le
   panorama), l'atout d'une catégorie est un texte du club (`perk`, facultatif). Mesures : `vip_3d_upsell_viewed`,
   `vip_3d_upsell_taken`, `vip_3d_downsell_viewed`, `vip_3d_downsell_taken`. Même mécanique pour l'option Madrid. Une table du même prix garde son étiquette « Même prix » : la toucher y passe directement (comme les flèches). Les sept vues ont leurs étiquettes, Palco compris (depuis la table 7 : « Table 4 · +500 € »).
4. **États d'une table** (`c5`, une seule règle : `clientTableAction` d'aujourd'hui, étendue) :

   | État | Sur le plan | Carte |
   |---|---|---|
   | Libre | lumière pleine, couleur de la catégorie | « Réserver la table 3 » |
   | Prise (réservée, en cours d'achat) | éteinte, contour sombre, croix | « Déjà réservée », autres tables libres proposées, pas de vue assise par défaut (« Voir quand même » ouvre la vue) |
   | Bloquée par le club | éteinte, hachures | « Pas disponible ce soir », sans vue |
   | Catégorie complète | toutes ses tables éteintes | « Complet », liste d'attente si la soirée l'a |
   | Trop petite pour le groupe | presque éteinte (10 %) | « Jusqu'à 6 personnes : vous êtes 8 » + tables assez grandes proposées |
   | Club qui place lui-même (`vip_placement_enabled = false`) | lumières par zone, pas de table choisissable | Carte de la ZONE : « Le club vous place dans cette zone » + « Réserver en Backstage · Cabina » |

5. **Taille du groupe** : demandée d'abord (2.1 bis), modifiable par la pastille de la barre du haut.
6. **Lien d'une table** : le partage envoie `…/events/<club>/<soirée>?table=3`. Ouvrir ce lien ouvre la page de la
   soirée puis le calque, assis à la table 3. Table prise entre-temps : vue de haut + message « La table 3 est déjà
   prise ». Club sans 3D : la page Billets, section Tables VIP.
7. **« Réserver la table 3 »** ferme le calque et ouvre le paiement :
   `…/table/<formule>?zone=<catégorie>&guests=<groupe>&table=<id de la table>&from=3d`.

### 2.3 Vos infos, puis le paiement (écran `c6`, 12/12 : la page de la démo Madrid)

« Réserver la table 3 » ouvre la même page que l'étape « demande » de la démo Madrid (`etape-5.html?s=d`), en
français et aux règles de Yuno Tickets :
- **Un billet en tête**, en vraie forme de billet : deux moitiés, deux demi-cercles découpés sur les bords à la
  hauteur de la perforation, une ligne en tirets entre les deux : l'**affiche de la soirée** (Yuno n'héberge que du 1:1 et du 16:9,
  jamais recadrée ; **1:1 à gauche, retenu par Paul le 12/12** ; la variante 16:9 en bandeau est écartée), « Sam 19 déc · 23:30 · Casanova »,
  « TABLE 3 », la pastille de couleur et « Backstage · Pasillo », puis, sous l'affiche et le titre, une rangée pleine largeur : la pastille « 6 personnes · Changer » (rouvre la
  salle sur la question du nombre) et « Changer de table » (rouvre la salle).
- **Une perforation, puis le reçu** : « Minimum en consommation », « Frais de service », « Total » et dessous
  « Vous êtes 6 · 136 € par personne » (total frais compris ÷ groupe, arrondi à l'euro supérieur). Sous un pointillé,
  deux lignes d'addition à points de conduite : « **Acompte en ligne …… 166,40 €** » (acompte + frais) et « Au club, le
  soir même …… 640 € ». Aucun prix en vert. **Frais de service = 4 % de ce que le club demande en ligne** (Paul, 12/12) :
  4 % de l'acompte, ou 4 % de toute la table si le club la fait payer en entier ; jamais sur ce qui se règle au club.
  Ils partent avec le paiement en ligne. Exemple : acompte 400 € → frais 16 €, en ligne 416 €. **Acompte de la maquette = 50 % du minimum pour toutes
  les tables** (Paul, 12/12) ; en production, le pourcentage reste un réglage du club.
- **Vos infos** : « Déjà un compte ? Se connecter » à droite du titre (remplit tout, puis « Connectée · Lucie ») ;
  champs soulignés **Prénom | Nom** côte à côte, e-mail, **téléphone : le drapeau ouvre la liste cherchable des pays,
  le numéro se met en forme au format du pays pendant la frappe** (« 6 12 34 56 78 », « 612 34 56 78 », « 7700 900123 » ;
  un « +44… » collé change le pays ; même règle que `PhoneInputWithCountry`), **date de naissance en trois cases** (champs en CASES pleines, 48 px, coins 12, choix du 13/12 : un simple trait n'était pas assez voyant)
  (18 ans ou plus : règle de Yuno, reprise d'`AdultBirthGate`). Une seule case, jamais précochée : les soirées de
  Casanova par e-mail.
- **Bas fixe** : « Continuer vers le paiement » (Stripe : carte, Apple Pay, Google Pay), puis la phrase « En continuant, vous certifiez avoir 18 ans ou plus et acceptez les conditions de vente
  et la politique de confidentialité ». Pas de case CGV.
- **Après le paiement (Paul, 12/12)** : acheteur sans compte → étape « Créer un compte » comme pour les billets (elle
  n'existe pas pour les tables aujourd'hui), puis la confirmation avec le QR. Cette confirmation est à refaire de zéro
  (trop longue, pas au style de l'app, textes enfantins, pas premium) : confiée au CTO de la refonte, hors de cette maquette.
- **Passage au paiement depuis la salle** : la salle reste dessous telle quelle et la page « Vos infos » arrive en
  fondu (0,32 s, aucun saut). La flèche Retour rend la vue de la table ; Retour encore = la zone, puis la page Billets.
- **Retour après « Changer »** : « Changer de table » et « Changer » (le nombre) remettent la page Billets dessous
  avant de rouvrir la salle ; Retour à fond ramène donc aux billets, jamais au récapitulatif quitté.
- **Différence avec Madrid** : pas d'écran « on attend le club ». Sur Yuno Tickets la table est à vous au paiement ;
  le retour de Stripe mène à la confirmation existante.

### 2.4 Un club sans 3D (D3, décision)

Proposition de l'orchestrateur, que je recommande : **le même parcours avec le plan 2D**. La section « Les tables »
montre le plan 2D (`VipFloorPlan`, lumières par catégorie) ; « Choisir ma table » ouvre le même calque avec le plan 2D
plein écran ; un appui sur une table ouvre la même carte (sans vue assise) ; « Réserver » arrive au même
récapitulatif. Un seul parcours, deux décors. Écran `c7`. À construire APRÈS la 3D (lot 7), parce qu'il change le
parcours de tous les clubs.

### 2.5 Replis : la 3D n'est jamais une condition pour réserver

Le parcours 2D actuel (ou le calque 2D si D3 est acceptée) remplace la 3D quand :

| Cas | Ce qui se passe |
|---|---|
| Pas de paquet 3D, paquet désactivé par le club ou par Yuno, plan 2D changé | 2D, sans message au client |
| Soirée avec son plan propre (`venue_floor_plans.event_id`), organisateur sans club | 2D (la 3D est celle du plan du CLUB) |
| Une table du plan absente du paquet (ne doit pas arriver : le contrôle de livraison l'interdit) | Paquet traité comme désactivé, alerte à Yuno |
| Vue de haut pas chargée en 4 s, ou mode « économie de données » du téléphone | Carte 2D dans la page ; le bouton ouvre le calque 2D |
| Navigateur sans WebGL | Vue assise affichée comme une image plate qu'on fait glisser |
| Vidéo de vol qui ne démarre pas en 2,5 s | Fondu direct (comme la démo) |
| « Réduire les animations » | Pas de vol ni de « respiration » : fondus courts. La 3D reste (les images ne bougent pas toutes seules) |
| Erreur de lecture | Message discret + bouton « Voir le plan simple » |

## 3. Le club — Console › Plan de salle (écrans `p1` à `p5`, DA pro)

### 3.1 Deux onglets « 2D » | « 3D »

`?tab=2d|3d` (`useTabParam`). « 2D » = l'éditeur d'aujourd'hui (`src/vip/plan/`). L'onglet « 3D » porte une pastille
d'état (« Active », « À mettre à jour »). Club et manager seulement ; la Console Organisateur n'a pas l'onglet (D7).

### 3.2 Onglet 3D, quatre états

1. **Jamais demandé** (`p1`) : ce que c'est en deux phrases (« Vos clients voient votre salle comme s'ils y étaient
   et choisissent leur table. Yuno la fabrique à partir de votre plan et de vos photos. »), un exemple (Casanova en
   image, « Voir l'exemple » ouvre le calque client), trois étapes (vous demandez → Yuno vous contacte et prend vos
   photos / vidéo → votre 3D est en ligne), condition : « Votre plan 2D doit être à jour : la 3D suit ses tables. »
   Bouton « Demander mon plan 3D » → petite fenêtre : contact (pré-rempli : nom, téléphone `PhoneInputWithCountry`,
   e-mail), message facultatif, résumé « Plan actuel : 9 tables, 4 catégories », « Envoyer la demande ».
2. **Demande envoyée** (`p2`) : « Demande envoyée le 11/12. Yuno vous contacte sous 48 h. » ; quand Paul passe en
   fabrication : « Yuno prépare votre plan 3D » ; rappel : « Si vous modifiez votre plan 2D pendant ce temps, dites-le
   nous. » ; « Annuler la demande ».
3. **3D active** (`p3`) : aperçu (vue de haut avec les lumières de ce soir), « En ligne depuis le 18/12 », « Faite
   pour le plan du 11/12 », interrupteur « Montrer la 3D à mes clients », « Voir comme un client » (ouvre le calque
   en aperçu, rien n'est réservable), mention « Vue indicative : la décoration et l'éclairage peuvent différer le soir
   même. »
4. **3D désactivée, le plan 2D a changé** (`p4`) : bandeau ambre « Votre plan 2D a changé le 20/12 : la 3D n'est plus
   montrée à vos clients (ils voient le plan 2D). Yuno doit la mettre à jour. », ce qui a changé (« Table 10 ajoutée,
   table 4 déplacée »), bouton « Demander la mise à jour ». Si le plan revient exactement à l'ancien : « Votre plan
   est revenu à celui de la 3D » + « Réactiver la 3D » (D5).

### 3.3 Dans l'éditeur 2D : la confirmation (`p5`)

Quand une 3D est **active** (ou en fabrication) et que l'enregistrement **changerait l'empreinte** du plan (règle 5.2),
« Enregistrer » ouvre d'abord une fenêtre de double validation (règle de la refonte) :
« Votre plan 3D sera désactivé. Vous déplacez la table 4 et ajoutez la table 10 : la 3D ne correspond plus à la salle.
Vos clients verront le plan 2D jusqu'à ce que Yuno mette la 3D à jour. » — « Annuler » / « Enregistrer et désactiver
la 3D ». Case cochée par défaut : « Demander la mise à jour à Yuno ». Un changement qui ne touche pas l'empreinte
(prix, catégorie d'une table, nom, photo de fond) s'enregistre sans fenêtre ; un petit mot sous le bouton le dit :
« Ce changement ne touche pas votre 3D. » La décision vient de la BASE (RPC à blanc), jamais d'un calcul du navigateur.
Même fenêtre pour « Appliquer un plan enregistré ». Organisateur d'une soirée chez un club 3D qui crée un plan propre
à la soirée : avertissement « Cette soirée n'aura pas la 3D du club. »

## 4. Yuno — super admin (écrans `a1`, `a2`, DA du kit admin)

### 4.1 Notification

Chaque demande (nouvelle ou mise à jour) → `emit_admin_notification('admin_vip_3d_request', …)` avec le club, la
ville, le contact, « nouvelle » / « mise à jour », lien vers la demande. `dedup_key` = id de la demande.
Pas d'alerte quand un plan change (la 3D se coupe seule) : la liste le montre (D6).

### 4.2 Pros › Plans 3D (`/admin/pros/plans-3d`)

Liste : club, ville, demande (nouvelle / mise à jour), contact (nom, téléphone → WhatsApp, e-mail), plan (tables,
catégories, date), état **À contacter / En fabrication / Livrée / Annulée**, ancienneté, 3D en ligne ou non.
Filtres par état. La fiche d'un pro (`/admin/pros/venue:<id>`) montre l'état 3D et renvoie ici.

### 4.3 Une demande (`a2`)

- Contact, message, historique des demandes du club.
- « Télécharger le plan 2D » : un `.zip` (plan JSON v2 avec numéros et ids des tables, image du plan, empreinte).
  C'est la base de Paul dans Blender.
- « Passer en fabrication » (le club voit « Yuno prépare votre plan 3D »), note interne.
- **Livraison** : Paul glisse le dossier exporté par Blender (images, vidéos, `manifest.json`). Le navigateur
  téléverse vers le stockage sous un NOUVEAU dossier de paquet, puis la base contrôle :
  - format du fichier de scène (version 1) et fichiers présents ;
  - **chaque table du plan 2D** (par numéro, ramené à son id) a ses coordonnées sur la vue de haut et sa vue assise ;
    aucune table du paquet hors du plan ;
  - l'empreinte du paquet = l'empreinte du plan **aujourd'hui** (sinon : « Le plan a changé depuis la demande : table 4
    déplacée » et refus) ;
  - poids : vue de haut ≤ 300 Ko, vue assise ≤ 700 Ko, vol ≤ 700 Ko, total ≤ 40 Mo.
  Rapport ligne par ligne (✓ / ✗). Puis « Aperçu client » (le calque, rien de réservable), puis **« Activer »**
  (motif écrit au journal). Le club reçoit une notification « Votre plan 3D est en ligne ».
- « Désactiver » (Yuno) avec motif.

## 5. Données et règles

### 5.1 Modèle proposé (une migration, écrite par cette session)

`vip_3d_requests` — une ligne par demande. `id`, `venue_id`, `kind` (`new` | `update`), `status` (`to_contact` |
`in_progress` | `delivered` | `cancelled`), `contact_name`, `contact_phone`, `contact_email`, `message`,
`plan_fingerprint` (au moment de la demande), `requested_by`, `admin_note`, horodatages. Une seule demande ouverte
par club (index unique partiel).

`vip_3d_packages` — un paquet livré. `id`, `venue_id`, `request_id`, `manifest` (jsonb, format v1 ramené aux ids de
tables), `storage_prefix` (`vip-3d/<venue_id>/<package_id>/`), `plan_fingerprint`, `status` (`checked` | `active` |
`outdated` | `retired`), `club_visible` (interrupteur du club, vrai par défaut), `bytes_total`, `activated_at`,
`activated_by`, `disabled_at`, `disabled_reason` (`plan_changed` | `yuno`), `plan_diff` (ce qui a changé, pour l'écran
`p4`). Un seul paquet `active` ou `outdated` par club (le dernier) ; les anciens passent `retired`.

Les deux tables : RLS sans policy, tout par RPC. Club : `vip_3d_state(venue)` (lecture), `vip_3d_request(venue, …)`,
`vip_3d_cancel_request`, `vip_3d_set_visible(venue, bool)`, `vip_3d_plan_impact(venue, layout)` (à blanc : « cet
enregistrement désactive-t-il la 3D, et pourquoi »), porte `_vip_can_manage` ; jamais en accès assisté pour
l'interrupteur. Admin : `admin_vip_3d_requests`, `admin_vip_3d_request_set`, `admin_vip_3d_register_package`,
`admin_vip_3d_activate`, `admin_vip_3d_disable`, `is_super_admin()`. Public : `get_event_vip_3d(event)` (anon, ne rend
que le fichier de scène et l'adresse de base, et seulement si : soirée publique active qui vend des tables, plan du
club utilisé, paquet `active`, `club_visible`, empreinte égale à celle du plan vivant). Toutes SECURITY DEFINER avec
REVOKE / GRANT explicites.

États des tables pour la page : la lecture publique d'aujourd'hui (tables prises, bloquées, formules, catégories) ;
la 3D n'ajoute aucune lecture d'état.

### 5.2 L'empreinte du plan, et ce qui compte comme « modification » (D4)

`vip_plan_geometry_fingerprint(layout jsonb) → text` (SQL, IMMUTABLE, miroir TS testé sur les mêmes cas pour l'aperçu
seulement — la base reste juge) = sha256 d'un JSON canonique de **ce que la 3D dessine** :

| Compte (change la 3D) | Ne compte pas |
|---|---|
| Tables : ensemble des ids, position (au cm du plan, arrondi à 1 unité), taille, forme, rotation (arrondie à 1°) | Numéro et nom de table (dessinés par la page, jamais cuits dans l'image) |
| Murs : points, épaisseur | Catégorie d'une table, couleur et nom de catégorie, capacité, prix, acompte, formules |
| Éléments (bar, DJ, scène, entrée, WC, escalier, vestiaire, autre) : type, position, taille, rotation | Table bloquée (permanente ou ce soir), étiquettes texte, nom d'un élément, photo de fond et sa visibilité |

Règle : on compte ce qui déplace quelque chose dans la salle réelle ; on ne compte pas ce que la page dessine
elle-même par-dessus les images (couleurs, numéros, états, prix). Arrondis pour qu'un glisser d'un pixel annulé ne
coupe pas la 3D. Ordre des tableaux sans importance (tri par id).

### 5.3 La coupure automatique

Déclencheur `AFTER UPDATE OF layout` sur `venue_floor_plans` (plan du club, `event_id IS NULL`) : si l'empreinte
change et diffère de celle du paquet `active`, le paquet passe `outdated` (`disabled_reason = 'plan_changed'`,
`plan_diff` calculé par `_vip_plan_geometry_diff`), notification au club `vip_3d_outdated`. Le déclencheur couvre
TOUS les écrivains (éditeur, plans enregistrés, anciennes pages, scripts). Il ne lève jamais (une 3D ne bloque pas un
enregistrement de plan). Si l'empreinte redevient celle du paquet : le paquet reste `outdated` mais l'écran propose
« Réactiver » (D5).

### 5.4 Le paquet : format v1 (normalisé, le même lecteur pour tous les clubs)

Différences avec la démo Madrid, à normaliser dans l'export de Blender (`blender/app_assets.py`) :

| Madrid | Format v1 |
|---|---|
| Tables nommées « 1 » à « 9 » | Tables nommées par leur **numéro** dans l'export ; la livraison les ramène aux **ids** du plan 2D |
| Zones et prix écrits dans la page (`ZONES`, Cabina / Pasillo) | Le paquet ne connaît **aucun prix ni catégorie** : seulement des **secteurs** (polygones, une vue rapprochée facultative). Prix et couleurs viennent de la base, en direct |
| Vue rapprochée `zoom_bs` codée en dur | `views` : `top` + `zoom:<secteur>` autant qu'il en faut |
| Repères « DJ », « BARRA » en texte | Repères typés (`dj`, `bar`, `entrance`, `stage`, `wc`, `dancefloor`, `vip`), libellés traduits par la page |
| Ancrages d'étiquettes choisis à la main dans la page | `label_at` par secteur et par vue dans le paquet |
| Panorama par offre (Cabina, Pasillo) puis par table | **Une vue assise par table**, avec ses repères et son regard de départ |
| Vols nommés à la main | `fly` : `{from, to, video}` ; un vol absent = fondu |
| Coordonnées en fraction de l'image | Inchangé (fraction de la largeur, de la hauteur) |

```json
{
  "format": 1,
  "plan_fingerprint": "sha256:…",
  "views": {
    "top": { "image": "top.webp", "light": "top_light.webp", "size": [1755, 2700] },
    "zoom:backstage": { "image": "zoom_backstage.webp", "light": "zoom_backstage_light.webp", "size": [1755, 2700] }
  },
  "sectors": [
    { "id": "backstage", "name": "Backstage", "zoom": "zoom:backstage",
      "poly": { "top": [[0.81, 0.26], [0.81, 0.57], [0.64, 0.57], [0.64, 0.26]] },
      "label_at": { "top": [0.726, 0.213], "land": [0.737, 0.152] } }
  ],
  "tables": {
    "3": {
      "at": { "top": { "c": [0.737, 0.454], "r": 55.2 }, "zoom:backstage": { "c": [0.572, 0.608], "r": 145.2 } },
      "seat": { "image": "seat_3.jpg", "lon": 200, "lat": [-65, 40], "look_u": 0.5,
                "marks": [{ "kind": "dj", "u": 0.42, "v": 0.52 }, { "kind": "bar", "u": 0.73, "v": 0.47 }] },
      "thumb": "thumb_3.webp"
    }
  },
  "flights": [
    { "from": "top", "to": "zoom:backstage", "video": "fly_top_backstage.mp4" },
    { "from": "zoom:backstage", "to": "seat:3", "video": "fly_backstage_3.mp4" }
  ],
  "marks": { "top": [{ "kind": "dj", "at": [0.513, 0.349] }, { "kind": "bar", "at": [0.461, 0.827] }] }
}
```

À la livraison, les clés de `tables` passent du numéro à l'id (refus si deux tables du plan ont le même numéro).
Vidéos : H.264, `faststart`, 540 × 960 ou 1080 × 1662 (même forme que la vue de haut), muettes. Images : WebP
pour les vues fixes, JPEG progressif pour les vues assises (largeur ≤ 4096).

### 5.5 Stockage et cache

Seau public `vip-3d` (lecture publique, écriture super admin seulement, policies `storage.objects`). Un paquet = un
dossier neuf, jamais réécrit : `Cache-Control: public, max-age=31536000, immutable`. Remplacer un paquet = nouveau
dossier, l'ancien reste lisible 30 jours (pages ouvertes) puis est effacé par un cron. Rien dans le bundle de l'app
(l'OTA n'enfle pas). Poids chargé par un client qui va jusqu'à une table : ≈ 110 Ko (page) + 115 Ko (vue rapprochée)
+ 2 vols (≈ 750 Ko) + 1 vue assise (≈ 400 Ko) ≈ 1,4 Mo, en plusieurs fois.

## 6. Technique (côté app)

- **Dossier `src/vip/plan3d/`** : `manifest.ts` (lecture et contrôle du format v1, pur, testé, partagé avec le
  contrôle admin), `tableStates.ts` (état d'une table pour la 3D = `clientTableAction` + prise / bloquée / catégorie
  complète + placement par le club, pur, testé), `TopView.tsx` (canvas : image + lumières teintées, gestes),
  `SeatView.tsx` (panorama WebGL sans dépendance, repris de la démo), `Flight.ts` (lecture d'un vol, repli fondu),
  `Vip3dChooser.tsx` (le calque), `Vip3dPreview.tsx` (la carte de la page), `useEventVip3d.ts` (lecture
  `get_event_vip_3d`).
- **Même contrat que le 2D** : `Vip3dChooser` prend les mêmes entrées que `ClientVipPlanPicker` (plan, tables prises,
  catégorie, formule, noms et couleurs, taille du groupe) et rend la même sortie (`onChoose({ tableId, packId, zoneId,
  guests })`). La page de la soirée, `/billets` et le paiement ne connaissent qu'un « choix de table » ; la 3D ou la 2D
  est un décor.
- **Chargement** : `Vip3dChooser` est un import dynamique (pas dans le premier écran). Vue de haut en `<img
  decoding=async>` dessinée sur canvas ; vues rapprochées préchargées à l'ouverture du calque ; vol + vue assise d'un
  secteur préchargés quand le client y entre.
- **Paiement** : `TableCheckout` lit `table=` et `from=` ; si `clientTableAction(table) === 'select'`, pré-sélectionne
  et affiche le récapitulatif. `create-table-checkout` ne change pas.
- **Mesure** (plan de marquage `YunoEvent`, et tunnel `event_funnel_events` étape `opened` ref `plan3d` pour Analyses ›
  Trafic) : `vip_3d_opened` (`source` : `section` | `list_row` | `link` | `checkout_change`), `vip_3d_sector_opened`,
  `vip_3d_table_viewed` (`table_id`, `category_id`, `state`), `vip_3d_table_chosen`, `vip_3d_fallback` (`reason`).
  Avec `marketProps()`. Au paiement, `from=3d` part dans le contexte : on sait combien de tables vendues sont passées
  par la 3D.
- **Accessibilité** : le calque est un dialogue (`role=dialog`, `aria-modal`, piège de focus, Échap ferme une étape).
  Bouton « Liste » : toutes les tables par catégorie, état et prix, choisissables au clavier et au lecteur d'écran —
  la 3D n'est jamais le seul chemin. Cibles ≥ 44 px, textes sur voile sombre (contraste AA), repères décrits.
- **Trois langues** : section `vip` (clés `vip.res3d.*`), libellés des repères traduits, prix au format de la langue.
- **App iPhone** : même bundle web (OTA, aucune version App Store). Vidéos `muted playsinline` (lecture en ligne
  permise par la WebView Capacitor : à vérifier sur un vrai iPhone), geste de retour = fermer l'étape. Navigateur
  d'Instagram et Safari à tester sur appareil avant mise en ligne (non vérifiable ici).
- **Aperçu démo / accès assisté** : lecture seule, rien à garder de plus (la 3D ne fait qu'ouvrir le paiement).

## 7. Lots de construction

| Lot | Contenu | Dépend de |
|---|---|---|
| 0 | La refonte VIP en ligne : plan 2D v2 (ids de tables, numéros, catégories), `ClientVipPlanPicker` au paiement | Mise en prod de `claude/vip-integration-7ba7b3` |
| 1 | Base : 2 tables, empreinte + écart (SQL + miroir TS testés), déclencheur, RPC club / admin / publique, seau `vip-3d` et policies, types de notification (`admin_vip_3d_request`, `vip_3d_live`, `vip_3d_outdated`), smoke annulé | 0 |
| 2 | Lecteur : `src/vip/plan3d/*` (format, états, vue de haut, vue assise, vols, replis, liste accessible), banc local avec le paquet Casanova | 1 (format) |
| 3 | Client : carte du plan horizontal en tête des Tables VIP de `/billets`, pivot, calque, lien `?table=`, récapitulatif au paiement, mesure | 2 |
| 4 | Console : onglets 2D / 3D, quatre états, demande, interrupteur, confirmation dans l'éditeur, plans enregistrés, avertissement organisateur | 1 |
| 5 | Admin : Pros › Plans 3D, demande, export du plan 2D, dépôt et contrôle du paquet, aperçu, activation | 1, 2 |
| 6 | Casanova en vrai : exporter le plan 2D Yuno du Casanova, refaire / caler la 3D Blender sur CE plan (la démo part du plan papier : les 9 tables doivent correspondre), export format v1, livraison par l'écran admin | 5 + travail Blender de Paul |
| 7 | (si D3) le même calque pour les clubs en 2D | 3 |
| 8 | Mode d'emploi ×3 (`ohelp.*`), assistant (`owner-assistant`, `yuno-assistant`), `CLAUDE.md`, essais sur vrai iPhone et dans Instagram | 3, 4, 5 |

Les lots 3, 4 et 5 peuvent avancer en parallèle après 1 et 2 (fichiers séparés).

## 8. Ce qui n'est pas prouvé

- Fluidité réelle sur iPhone, dans Safari et dans le navigateur d'Instagram (la démo n'a été mesurée que sur Mac).
- Lecture des vols dans la WebView de l'app Yuno.
- Que le plan 2D Yuno du Casanova a les mêmes 9 tables que le plan papier qui a servi à la démo (à vérifier au lot 6).
- Le coût de fabrication par club pour Paul (Blender) : il fixe la cadence de l'option, donc son prix (D8).
