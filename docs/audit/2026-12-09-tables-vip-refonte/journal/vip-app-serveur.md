# Journal — app du serveur VIP (Yuno Pro, `/vip-host`) — session `vip-app-serveur`

Maquette validée : `../maquette/app-serveur-vip-v5.html`. Spécification : `../SPEC.md` §5. Socle : `vip-socle.md`.
Analyse de départ (constats C1 à C12) : `docs/audit/2026-12-08-app-hote-vip/00-ANALYSE.md`.
Branche `claude/vip-app-serveur-8be8d3`. Rien poussé, fusionné, déployé ni envoyé en OTA. Aucune migration.

## 1. Ce qui est fait

- **L'app est réécrite dans `src/vip/server/*`.** Quatre onglets (Accueil, Salle, Commandes, Tables) et le « + » au centre :
  - les feuilles : fiche d'une table, relecture plein écran, addition, moment, avatar, couleurs ;
  - les flux pas à pas : sans réservation, prendre une commande, déplacer / installer, encaisser ;
  - la recherche et le scan.
- **`/vip-host` affiche cette app** (`src/pages/VipHostDashboard.tsx`).
- **L'ancienne app est supprimée** : 16 composants de `src/components/vip-service/` et `src/hooks/useVipNight.tsx`. Sont gardés `ServiceFloorPlan.tsx` et `serviceTypes.ts`, encore utilisés par `src/components/collab/CollabTablesPreview.tsx`.
- **Données** (`useServerNight.ts`) : la lecture `vip_tonight` du socle, la carte complète (bouteilles cachées aux clients comprises), les moments, et à la demande les consos et les invités d'une table.
- **Temps réel sobre (C12)** :
  - un changement de statut est appliqué tel quel dans le cache ;
  - une ligne NOUVELLE déclenche UNE relecture groupée (2 s) ;
  - relecture de sûreté toutes les 90 s.
- **File hors réseau (`queue.ts`, `useOutbox.ts`)** :
  - le geste reste sur le téléphone (localStorage par compte) ;
  - à l'écran : « part au retour du réseau » ;
  - les gestes partent dans l'ordre, un à la fois, avec le même identifiant d'envoi (rejouable, jamais deux fois) ;
  - un refus définitif est montré puis retiré ;
  - une file de plus de 18 h est jetée ;
  - l'état attendu est appliqué tout de suite à l'écran (`overlay.ts`).
- **Double validation** : chaque geste important ouvre `VipConfirm` (résumé + « ce que ça change »), jamais `window.confirm`.
- **Notifications** : `vip_entry` et `vip_order_request` arrivent dans l'app en bulle, avec son et vibration selon l'avatar, et sont soldées quand la chose est traitée. Les liens `/vip-host?event=…&order=…` ou `&reservation=…` ouvrent la relecture ou la fiche.
- **Tables voisines** : la fiche liste les tables tenues en plus de la principale, et « Séparer » passe en double validation (`vip_set_extra_table`, `p_on=false`).
- **D3 par catégorie** : déplacer vers une table d'une autre catégorie demande « surclassement offert » ou « différence réglée sur place » (montant), passé à la RPC (`placementNeedsChoice`, `money.ts`).
- **Numéros de table répétés** : quand un numéro revient dans plusieurs catégories (le plan démo a une « Table 1 » par catégorie), l'app préfixe l'initiale de la catégorie (G1, S1). Règle pure `labels.ts`, testée.
- **Textes** : `vip.server.*` en EN / FR / ES, tutoiement comme la maquette (`src/i18n/locales/vip/modules/server.ts`). Vérifié : aucune clé utilisée sans texte, aucun doublon (`vipLocales.test.ts`).

## 2. Les gestes, un par un

« Direct » = sans conséquence ou défaisable d'un geste, part tout de suite. « Double validation » = résumé puis confirmation. Tous les gestes de service passent par une RPC du socle avec un identifiant d'envoi tiré une fois (rejouable) ; aucune écriture directe dans `table_reservations`, `vip_table_orders` ni `vip_table_requests`.

| Geste | Où | Validation | RPC |
|---|---|---|---|
| Ouvrir une fiche, « Voir », « Relire », changer d'onglet | partout | direct | lecture seule |
| Installer un client à sa table (ou une autre) | Accueil, fiche, flux Installer | double validation | `vip_install_table` (+ `p_adjustment` D3) |
| Garder une table avant l'ouverture (pré-placement) | fiche, flux Installer avant l'ouverture | double validation | `vip_set_table_placement` (même RPC que la Console, sans file hors réseau : demande en ligne) |
| Déplacer des clients | fiche, « + » | double validation | `vip_install_table` (nouvelle session = nouveau code) |
| Ouvrir une table sans réservation | « + », table libre ou bloquée | double validation | `vip_open_walkin` |
| « Ils sont là » (arrivée notée à la main) | fiche | direct | `vip_mark_arrived` |
| Marquer absent | fiche | double validation | `vip_mark_no_show` |
| « J'y vais » / « C'est fait » sur un appel | Accueil, fiche | direct | `vip_update_request` (`ack` / `done`) |
| « Préparer l'addition » (demande du client) | Accueil, fiche | direct puis feuille Addition | `vip_update_request` (`ack`) |
| Accepter une commande (telle quelle ou modifiée) | relecture | double validation | `vip_accept_order` (`p_items` si modifiée) |
| Refuser une commande | relecture | double validation | `vip_refuse_order` |
| Annuler une commande acceptée | relecture (à livrer) | double validation | `vip_cancel_order` |
| Livrée | Commandes, relecture, fiche | double validation (elle entre au compte) | `vip_deliver_order` |
| Prendre une commande | « + », fiche | la relecture avec le client EST le résumé ; « Enregistrer » confirme | `vip_take_order` |
| « Déjà livrée » (commande prise et servie d'un coup) | flux commande | double validation | `vip_serve_items` |
| Encaisser une bouteille servie et réglée à une table | « + » | double validation | `vip_serve_items` |
| « Réglé, libérer » (ou « quand même » si des commandes restent ouvertes) | addition, fiche | double validation | `vip_finish_table` (`p_force`) |
| Rouvrir une table libérée | fiche | double validation | `vip_reopen_table` |
| Nouveau code de table | fiche | direct (l'ancien code ne sert plus à rien) | `vip_regenerate_table_code` |
| Séparer une table voisine | fiche | double validation | `vip_set_extra_table` (`p_on=false`) |
| « Mes tables » (catégories servies ce soir) | avatar | direct | `vip_set_host_sections` |
| Prévoir un moment / « Fait » | fiche | direct | écriture directe dans `vip_service_moments` (pas de RPC : demande D-3) |
| Scan d'un QR | « + » | rien n'est écrit : ouvre la table, l'entrée reste à la porte | `vip_qr_open` (QR de table), lecture du QR invité |

## 3. Constats C1 à C12

| # | Constat | État |
|---|---|---|
| C1 | App réservée aux clubs | **Réglé par le socle** : l'app lit `get_my_vip_events` (club OU soirée d'organisateur) et le service (`vip_tonight`) est porté par la soirée. Non joué sur une soirée d'organisateur sans club (la démo n'en a pas avec tables ce soir). |
| C2 | Carte, zones, moments filtrés par club | **Réglé** : carte lue au club de la soirée, sinon à la soirée ; tout le reste vient de `vip_tonight`. |
| C3 | « Arrivée VIP » réservée aux clubs | **Socle** (notification portée par la soirée). L'app écoute aussi les notifications de la soirée (`eventIds`). Non prouvé sur une soirée d'organisateur. |
| C4 | Réseau coupé = tout gelé | **Réglé, prouvé en démo** : geste gardé pendant la coupure (« Nouveau code »), envoyé au retour (« Réseau revenu, 1 geste envoyé », nouveau code affiché). **Mais** la bannière générale de l'app dit « les actions ne seront pas enregistrées » (demande D-1). Le pré-placement avant l'ouverture reste en ligne seulement. |
| C5 | L'app ignore les invités de la table | **Réglé** : onglet Invités de la fiche (`table_reservation_guests`), « 5/8 entrés ». Pour une table sans billet par personne (sans réservation), l'app dit « 4 pers. », jamais « 0/4 entrés ». |
| C6 | Pas de scan | **Réglé** : scan dans le « + » (même scanner et même garde caméra que la porte). Non prouvé avec une vraie caméra. |
| C7 | « Installer » en deux écritures | **Réglé** : une RPC (`vip_install_table`). |
| C8 | Valider, annuler, absent, terminé en écriture directe | **Réglé** : tout passe par les RPC du socle. Seule exception : les moments (demande D-3). |
| C9 | Deux implémentations Console / app | **Partiellement** : même lecture (`vip_tonight`), mêmes règles pures (`src/vip/lib`), même plan (`VipFloorPlan`). Prouvé en démo seulement entre deux téléphones serveur ; la Console n'a pas été regardée en même temps. |
| C10 | Cinq onglets, gestes cachés | **Réglé** : quatre onglets + « + », « Maintenant » en tête de l'Accueil. |
| C11 | Push jamais prouvés, rien pour appel / moment / attente | **Non réglé, hors périmètre** : demande D-6. Les bulles dans l'app sont faites. |
| C12 | `window.confirm`, couleurs en dur, relecture complète | **Réglé** : `VipConfirm`, variables `--vs-*` scopées `.vs-app`, temps réel sobre. |

## 4. Prouvé / pas prouvé

**Prouvé, le 09/12 sur la soirée démo Amore Night** :
- Montage : deux comptes en même temps (viphost@womber.fr et owner@womber.fr en session hôte VIP), format iPhone (430 × 932), Chrome sans fenêtre, serveur de dev local.
- Porte → « Sofia M. est à la porte » sur l'Accueil des deux serveurs.
- Installer avec code de table (504).
- Commande prise par le serveur (2 + 1 bouteilles, 570 €), « Après ça : minimum atteint ».
- Commande du client par le QR (code de table) : bulle « Demande de commande », relue, modifiée (×2), acceptée modifiée (380 €), puis livrée.
- Appel du client.
- Déplacer G1 → S3 (autre catégorie : choix D3 proposé).
- Hors réseau puis retour (geste gardé puis envoyé).
- Addition, « Réglé, libérer ».
- Sans réservation (Marc Lefèvre, S5) : du nombre de personnes à la table installée.
- Temps réel entre les deux téléphones : la commande acceptée par A passe « à livrer » chez B sans relecture manuelle.

Vérifications : `tsc` 0 erreur sur ces fichiers ; `vitest` `src/vip` vert (file hors réseau, gestes appliqués à l'écran, addition et jauge, liste « à faire », numéros de table, collègue passé avant) ; `npm run build` vert. Lint et suite complète : voir §8.

**Pas prouvé** :
- Rien n'a tourné sur un vrai iPhone (ni l'app Yuno Pro native, ni la caméra, ni les vibrations, ni les push).
- **Conflit « confirmation ouverte chez B pendant que A accepte »** : deux essais. Le premier n'a pas trouvé le bouton côté B : le temps réel avait déjà passé la commande en « à livrer », et la relecture de B montrait « Livrée à la S5 » (le bouton « Accepter » avait disparu). C'est le bon comportement, mais sans mot pour le dire : ajouté depuis, bandeau « Un collègue l'a acceptée : elle est maintenant à livrer » (non vu en capture). Le second essai s'est bloqué (le script n'a rien rendu) et a été arrêté. La règle est prouvée par un test unitaire : la base répond `order_state`, le geste est rejeté une fois, jamais gardé ni renvoyé, et traité comme « un collègue est passé avant » (fenêtre « Déjà fait » qui nomme le collègue tiré du journal d'activité).
- Soirée d'organisateur sans club (C1, C3).
- Console et app ouvertes en même temps (C9).

## 5. Demandes à l'orchestrateur (fichiers hors de mon périmètre)

- **D-1 (à faire avant toute soirée réelle)** : `src/components/OfflineBanner.tsx` doit exclure `/vip-host`, comme `/crm`. Hors réseau, il affiche « Connexion perdue, les actions ne seront pas enregistrées » au-dessus de l'app, qui, elle, les garde et les envoie : deux phrases contraires sur le même écran (constaté en démo).
- **D-2** : `VipFloorPlan` devrait accepter `focusZoneIds` (plusieurs catégories). Aujourd'hui, « Mes tables » sur plusieurs catégories montre toute la salle.
- **D-3** : une RPC pour les moments (`vip_service_moments` : prévoir, fait), avec identifiant d'envoi, pour qu'ils entrent dans la file hors réseau et sortent de l'écriture directe (C8).
- **D-4** : vente sans table / montant libre / moyen de paiement. « Encaisser » ne sait aujourd'hui que des articles de la carte à une table installée (`vip_serve_items`) ; « Sans table » est affiché comme pas encore possible.
- **D-5** : un signal « sans réservation » de la porte vers le serveur (le videur fait entrer un groupe qui veut une table). Le type « Sans réservation » de « Aussi à faire » n'a aucune source aujourd'hui.
- **D-6 (push, côté serveur)** : clés du registre `platform_notification_settings` avec `audience: "pro"`, envoyées par `sendAutoPush` : appel du client par le QR, demande d'addition, client arrivé non installé depuis 10 min, moment prévu (15 min avant). Toutes avec lien profond `/vip-host?event=<id>&order=<id>` ou `&reservation=<id>`. Vérifier aussi que `vip_entry` et `vip_order_request` portent ces liens.
- **D-8** : voir §7 : un ajout manuel / sans réservation est écrit « payé en ligne » et verrouille le partage d'une collab.
- **D-7** : la Console devrait refuser deux tables au même numéro dans une salle (le plan démo `womber` a « Table 1 » dans chaque catégorie). L'app s'en sort en préfixant l'initiale ; le plan imprimé et la porte, non.

## 6. Décisions pour Paul

1. **Noms** : « Mes tables » (catégories servies ce soir) et « Tables » (onglet). Je propose de garder les deux. Si « Tables » prête à confusion, le renommer « Clients ».
2. **Encaisser sans table** : le faut-il dans l'app du serveur, ou cela reste-t-il la caisse du bar ? (D-4)
3. **Acompte non visible** : un serveur qui ne voit pas l'argent (D-S6 du socle) voit sur l'addition « Total de la soirée » et la phrase « le responsable déduit l'acompte en caisse ». À valider.
4. **Pré-placement hors réseau** : aujourd'hui en ligne seulement (RPC sans identifiant d'envoi côté socle). L'accepter, ou demander un identifiant d'envoi au socle ?
5. **Numéros en double** : préfixe automatique G1 / S1 (fait), ou exiger des numéros uniques dans la Console (D-7) ?

## 7. Données démo touchées

Soirée « Amore Night » (`89b94a39-…`, club `womber`, ce soir) :
- **Ajout** : 5 réservations ajoutées par le geste de la Console `vip_add_reservation` (Sofia Martin, Karim Benali, Léa Dubois, Hugo Petit, Inès Moreau), puis une table sans réservation (Marc Lefèvre) ouverte depuis l'app.
- **Modifié puis remis** : l'heure de début, avancée pendant le test puis remise à 22:30 UTC.
- **Modifié puis remis** : la commande par QR du club, ouverte le temps du test (`vip_set_menu_settings`) puis refermée (`false`, valeur d'avant).
- **Retirées en fin de session** : les 6 réservations d'essai (les 5 semées et Marc Lefèvre). Amore Night est revenue à 0
  réservation, comme avant le test. Il reste dans les journaux du socle (`vip_gestures`, activité, sessions de table)
  les traces de ces gestes ; elles ne comptent dans aucun chiffre.
- **`split_locked_at` (lecture seule, pas modifié)** : il vaut `2026-12-09T14:41:48.292212Z`, à la microseconde
  l'heure de création de la première réservation d'essai (Sofia Martin, `vip_add_reservation`). Cause lue en base :
  `vip_add_reservation` (et `vip_open_walkin`) écrivent `status = 'paid'` et `payment_mode = 'online'` alors que rien
  n'a été payé. La règle « le partage se verrouille à la 1re vente PAYÉE » a donc verrouillé le partage de cette
  collab club × organisateur sur un ajout manuel. **Demande au socle (D-8)** : un ajout à la main ou une table sans
  réservation ne doit ni compter comme payé en ligne ni verrouiller le partage (`payment_mode` `manual` ou `on_site`,
  et un statut qui ne déclenche pas le verrou). Le verrou d'Amore Night reste posé : à défaire, si besoin, par qui
  tient le socle.

## 8. Captures

`captures-app-serveur/`, 45 WebP (côté le plus long 1280 px), soirée démo Amore Night, format iPhone. Les noms suivent la
liste d'écrans de la maquette.

- **Écrans de la maquette** : `accueil-prep`, `accueil`, `salle-prep`, `salle`, `salle-tout`, `salle-floor` (filtre d'une
  catégorie), `legende`, `plus`, `recherche`, `scan`, `soiree`, `tables`, `table`, `table-attente`, `table-consos`,
  `table-invites`, `table-libre`, `commande-1` à `commande-3`, `commande-a-livrer`, `nouvelle-commande`, `commandes`,
  `relire`, `relire-modifier`, `acceptee`, `livree`, `deplacer-2`, `deplacer-3`, `horsligne`, `reseau-retour`, `addition`,
  `moment`.
- **En plus** : les doubles validations (`installer-confirm`, `accepter-confirm`, `liberer-confirm`, `walkin-confirm`),
  `installe-code`, `appel`, `deplace`, `libere`, `walkin-1` à `walkin-3`, `walkin-ok`.
- **Non capturés** :
  - `scan-ok` : pas de caméra dans Chrome sans fenêtre, l'écran caméra indisponible est capturé à la place ;
  - `table-relire` (une table avec une commande à relire) : non rejoué ;
  - `encaisser` : le clic du script n'a pas trouvé « Vérifier » ; le flux est le même que la commande, étape 3 ;
  - `collegue` : la fenêtre « Déjà fait » n'a pas été obtenue, voir §4.
- **Capture d'avant correction** : `table-invites` montre encore « 0/4 entrés » pour une table sans billet par personne.
  C'est corrigé depuis : la fiche dit « 4 pers. · Cette réservation n'a pas de billet par personne ».

## 9. Fin de session

- **Conflit entre deux serveurs** : pas rejoué une troisième fois (deux essais, voir §4). La règle est prouvée par le
  test unitaire « collègue passé avant » (`src/vip/server/__tests__/server.test.ts`).
- **Démo** : remise en état (§7), sauf le verrou du partage (D-8).
- **Suite complète** : `npx vitest run` 221 fichiers, 2 539 tests, tous verts. **Lint** : `npm run lint` 0 erreur (337 avertissements dans tout le dépôt, dont 2 « fast refresh » dans `src/vip/server`).

## 10. Écarts avec la maquette

- **Forme des tables** : la maquette dessine des tables rondes avec le prénom et des pastilles d'alerte. L'app dessine le
  plan RÉEL de la Console (`VipFloorPlan`). Le plan démo `womber` n'a que des rectangles, d'où des carrés. Couleurs et
  états sont ceux de la Console, comme demandé.
- **Filtre de catégorie de la Salle** (`salle-floor`) : le plan se recadre sur la catégorie mais laisse voir la rangée
  voisine. « Mes tables » sur plusieurs catégories montre toute la salle (D-2).
- **Avatar** (`soiree`) : tant que le serveur n'a pas pris son poste, le rituel « Prendre mon poste » du staff
  (`StaffNightPanel`, composant commun à tout le staff de nuit) occupe la feuille. La maquette montre directement la
  soirée, l'équipe et les réglages ; ils viennent après la prise de poste.
- **Numéros de table** : G1, S5… là où la maquette a U1, 25 (D-7, numéros en double dans le plan démo).
- **Moment** : les heures proposées sont celles du jour (« Maintenant », « Dans 15 min », puis les demi-heures). La
  maquette montrait des heures de nuit ; c'est le même écran.
- **Le reste suit la maquette** : Accueil (« Maintenant » en tête avec son type, « Aussi à faire », la soirée en
  chiffres, à venir), relecture plein écran, addition, « + », flux pas à pas, fiche d'une table et ses quatre onglets.

## 11. Retours de design de Paul (12/12, app essayée sur son iPhone)

Branche mise à jour par avance rapide sur `main` = `d1570482` (version publiée) avant ces retouches. Captures avant / après,
vue iPhone, démo « Yuno Reggaeton Party » : `captures-app-serveur/retours-2026-12-12/`.

1. **De l'air sous la barre de progression des parcours.** Avant, le corps des étapes touchait la barre (`pt-4` écrasé
   par `.vs-sb`). Une seule règle dans le gabarit commun (`FlowShell` → `.vs-sheet .vs-sb.vs-flow-body`,
   18 px) : elle vaut pour toutes les étapes de tous les parcours (commande, encaisser, déplacer, installer, sans
   réservation), et aussi pour la relecture plein écran. L'encoche reste couverte par `padding-top: var(--vs-top)` de la
   feuille, la barre du bas par `.vs-foot`.
2. **Recherche dans la carte (« Qu'est-ce qu'ils prennent ? »).**
   - Placée en haut, au-dessus des familles, toujours visible, sans ouverture automatique du clavier.
   - Elle cherche dans TOUTE la carte, sur le nom et la marque (`brand` lu avec la carte), accents et casse ignorés,
     chaque mot tapé devant se retrouver. Règle pure : `menuSearch.ts`, testée.
   - Pendant qu'on tape, les familles s'effacent au profit des résultats ; la croix vide la recherche.
   - « Encore la même chose » tient sur une ligne (icône, texte, « + ») et un appui AJOUTE la dernière commande au
     panier (avant, il le remplaçait).
3. **Carte d'une commande (À livrer, À relire, précommandes).**
   - En tête, sur une ligne : le numéro de table en grand (34 px) et en premier, le nom, la catégorie (pastille de
     couleur), l'attente à droite.
   - Dessous : qui l'a prise et quand, les articles pleine largeur, le bouton pleine largeur (50 px).
   - Plus de pastille étroite qui pousse le texte.
   - Une seule variante appliquée : la plus lisible des deux esquissées (l'autre, la table en pastille colorée à
     gauche, gardait le décalage du texte).
4. **Attente lisible.**
   - Règle pure `wait.ts`, testée : moins d'une heure, « 7 min » ; au-delà, « 2 h 10 » ; au-delà de 12 h, plus de
     compteur.
   - Dans ce dernier cas, la carte de commande montre la date (« 09/12 ») et les phrases disent « plus de 12 h ».
   - Appliquée partout : carte de commande, « à la porte depuis », « à livrer depuis », « il y a ».
   - **Pourquoi « à livrer depuis 3942 min »** : ce n'est PAS une commande d'une soirée passée qui remonte. La commande
     (`9ed9ec25-…`, acceptée le 09/12 à 14:11 UTC, 15:11 à Paris) appartient à une réservation de la soirée du jour,
     « Yuno Reggaeton Party » du 12/12 (Fin Vasseur, table 5). Cette réservation a été installée et sa commande prise
     trois jours avant la soirée. C'est une donnée de démo périmée, pas un défaut. Je n'ai rien touché dans la démo :
     la livrer ou la retirer avant une présentation.

Vérifié : `tsc` sans erreur sur ces fichiers, `vitest src/vip` vert (173 tests, dont recherche et attente), toutes les
clés `vip.server.*` utilisées ont leur texte dans les trois langues. Rien poussé ni déployé.
