# Plan du club démo `womber` = la salle de la démo 3D (Casanova)

Détails pour poser le plan 2D (12/12). Source : `maquette/reservation-3d.html` (`CATS`, `TAKEN`, `BLOCKED`) et
`maquette/casanova/scene.json`. Rien n'est construit ici.

## 1. Les tables

| Table | Zone (nom vendu dans la maquette) | Catégorie | Couleur | Capacité maquette | Capacité plan du club | Minimum maquette | Acompte maquette (50 %) | État dans la démo |
|---|---|---|---|---|---|---|---|---|
| 1 | Backstage | Cabina | `#F2B23C` (or) | 10 | 10 pax | 1 000 € | 500 € | libre |
| 2 | Backstage | Cabina | `#F2B23C` | 10 | 10 pax | 1 000 € | 500 € | prise |
| 3 | Backstage | Pasillo | `#2E6BFF` (bleu ; texte `#78A5FF`) | 10 | 10 pax | 800 € | 400 € | libre |
| 4 | Backstage | Pasillo | `#2E6BFF` | 10 | 10 pax | 800 € | 400 € | libre |
| 5 | Palco (= side-backstage du club) | Palco | `#B388FF` (violet) | 6 | 6+2 pax | 500 € | 250 € | libre |
| 6 | Palco | Palco | `#B388FF` | 6 | 6+2 pax | 500 € | 250 € | bloquée (hachures) |
| 7 | Palco | Palco | `#B388FF` | 6 | 6+2 pax | 500 € | 250 € | libre |
| 8 | Pista (= dancefloor) | Pista | `#2FC4C4` (turquoise) | 8 | 6+2 pax | 300 € | 150 € | prise |
| 9 | Pista | Pista | `#2FC4C4` | 8 | 10+2 pax | 300 € | 150 € | prise |

Frais Yuno affichés au paiement : 4 % de ce qui est payé en ligne (l'acompte).

## 2. Quels montants font foi

**Tranché par Paul (12/12)** : Cabina 1 000 €, Pasillo 800 €, Palco 500 €, Pista 300 €, acompte 50 %. La séparation
Cabina / Pasillo est gardée. Le tableau ci-dessus et la maquette suivent cette grille. Ce qui suit est l'analyse d'avant.

Ceux du plan du club, pour la démo publique : c'est un vrai club et une vraie grille (1-4 : 400 €, 5-7 : 300 €,
8 : 350 €, 9 : 350 € ; 10 / 6+2 / 6+2 / 10+2 pax). La maquette a inventé les siens pour montrer deux choses du parcours :

- **Deux prix dans une même zone** : Backstage coupé en Cabina (1-2, près de la cabine DJ, 1 000 €) et Pasillo (3-4,
  800 €). C'est ce qui déclenche la vue rapprochée « Backstage · 2 prix » et les flèches « même prix ». Avec la grille
  du club (1-4 au même prix), Backstage n'a qu'un prix : on garde la vue rapprochée (Backstage reste une zone serrée)
  mais l'écran « deux prix côte à côte » n'existe plus dans la démo.
- **Montants ronds et lisibles** au récapitulatif (acompte 50 %, « 136 € par personne »).

À trancher avec Paul : grille du club telle quelle (recommandé : c'est ce que le club vend), ou garder la séparation
Cabina / Pasillo pour montrer la fonction. Capacités : prendre celles du club (« 6+2 » = 6 places, 2 de plus possibles),
la maquette avait mis 8 pour la Pista et 6 pour le Palco sans le « +2 ».

## 3. La salle et son orientation

Éléments du rendu 3D (journal Démo Madrid, `scene.json`) :
- **Entrée** (marquée « ← Entrée » dans la maquette).
- **Cabine DJ** (grillagée), au bout de la piste, en face du Backstage ; tables 1-2 sont les plus proches.
- **Bar de gauche** au niveau 0 (marqué « Bar » dans la maquette, bas de la vue haute) et **grand bar** dans la zone haute.
- **Vestiaire** au niveau 0, près de l'entrée.
- **Piste** (dancefloor) au niveau 0, avec les tables 8 et 9 adossées à la marche de la zone haute.
- **Zone haute** (+1,2 m) : Backstage (1-4), Palco / side-backstage (5-7), grand bar, **toilettes**.
- **Escaliers** : grand escalier (7 marches) et petit escalier de la piste, pour monter en zone haute.
- **Couloir de sortie** avec le néon CASANOVA (**sortie**).
- **Cordons rouges** sur poteaux chromés devant le bar.

Orientation (vérifiée sur la rotation de la maquette, `LAND = -90°`) :
- Le **plan horizontal de la page Billets** a exactement l'orientation du plan du club : entrée en bas à gauche,
  Backstage en haut, Palco en haut à droite, bar en bas.
- La **vue de haut plein écran** (image portrait 1755 × 2700) est ce même plan tourné d'un quart de tour dans le sens des
  aiguilles d'une montre : entrée en haut à gauche, Backstage à droite (tables 1→4 de haut en bas), Palco en bas à
  droite, bar en bas, piste au centre, cabine DJ au milieu à gauche du Backstage.
- Le plan 2D de la Console doit donc avoir l'orientation du plan du club (= page Billets). C'est la maquette qui le
  fait pivoter au passage en plein écran.

Positions normalisées dans la vue de haut (`scene.json` → `top`, x de 0 à 1 vers la droite, y de 0 à 1 vers le bas) :
tables 1-4 x 0,737 y 0,308 / 0,381 / 0,454 / 0,527 ; 5-7 x 0,843 y 0,601 / 0,669 / 0,737 ; 8 x 0,567 y 0,521 ;
9 x 0,393 y 0,521 ; DJ 0,513 / 0,349 ; bar 0,461 / 0,827 ; entrée 0,140 / 0,137. Pour l'orientation du club :
(x, y) → (y, 1 − x).

## 4. Identifiants

`scene.json` attend les tables `"1"` à `"9"` (chaînes), dans les deux vues (`top`, `zoom_bs`), et les zones
`backstage`, `cabina`, `pasillo`, `alcova` (= Palco), `pista`. Les vidéos et vues assises suivent le même numéro :
`pano_t<n>.jpg`, `fly_bs_t1-4.mp4`, `fly_room_t5-7.mp4`. Le plan 2D doit porter les numéros 1 à 9 à l'identique.
