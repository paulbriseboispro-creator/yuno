# Journal — Réservations et Vue d'ensemble VIP (session vip-reservations, 09/12)

Branche `claude/vip-reservations-4e4ced` (socle `claude/vip-socle-fa0aa9` fusionné, migration
`20270103100000` des tables voisines appliquée par le socle). Rien poussé, rien fusionné, rien déployé.
Aucune migration écrite.

## À lire d'abord : demandes au socle

1. **Ajout manuel = « Installée » sans table.** `create_manual_table_reservation` écrit
   `vip_status = 'active'` (héritage du walk-in installé tout de suite). `reservationStage` lit
   `active` ⇒ `seated`. Une réservation prise au téléphone, « Placer plus tard », apparaît donc
   « Installée », sans bouton Placer (joué : « Nina Test Demo », démo Reggaeton). Correction proposée :
   `waiting` par défaut, `active` seulement si une table est donnée ET marquée installée. Signalé à
   l'orchestrateur le 09/12.
2. **Supplément D3 non enregistré sans formule.** `vip_set_table_placement` ne pose
   `placement_adjustment` que si la table cible a un `packId` différent. Une table de plan v2 n'a qu'un
   `zoneId` : un déplacement Silver → Gold (Léa P.) ne garde ni « surclassement offert » ni
   « différence sur place ». Proposé : comparer la catégorie de la table (`zoneId`) à `r.zone_id`
   (pack par défaut via `_vip_zone_default_pack`).
3. `vip_tonight` ne rend pas l'e-mail : la fiche le relit dans `table_reservations`
   (`useReservationsData`, colonnes de `VIP_RESERVATION_COLUMNS`).

## Fait

- `src/vip/reservations/*` : liste classée (À placer d'abord / catégorie / heure / statut, gardé par
  appareil), recherche, filtres `?filter=` (toutes, à placer, demandes, payé en ligne, sur place,
  arrivés, annulées-absents, précommandes), sélection `?r=`, plan à droite, fiche (Drawer sous 1280 px),
  téléphone : Liste ⇄ Plan.
- Placer / déplacer / table voisine : `PlaceConfirm` (VipConfirm) avec résumé, catégorie réservée →
  nouvelle, payé en ligne, à régler, D3 (surclassement offert / différence sur place, montant), table
  trop petite et table bloquée dites, note au client, e-mail « table changée » existant. Tables
  qui conviennent mises en avant ; « Autre catégorie » ouvre toutes les libres ; « + Table voisine »
  = `vipGestures.setExtraTable` (voisines `neighborTables`, 8 au plus), « Libérer la table N ».
- Demande de placement D2 : donner la table demandée / une autre / placement à l'arrivée.
- Arrivé, absent, retirer de la table, annuler (flux de remboursement existant `cancelTable`), convives
  (`GuestCountEditor`), argent (`TableMoneyBlock`), invités et entrées (`table_reservation_guests`),
  précommande, historique (activité `vip_tonight`, tables nommées par leur numéro), liens tél / mail.
- Nouvelle réservation : prénom, nom, `PhoneInputWithCountry`, e-mail facultatif + envoi du QR,
  personnes, montant réglé sur place, catégorie, table facultative → récapitulatif VipConfirm →
  `createManualReservation`. Clic sur une table libre du plan = nouvelle réservation sur elle.
- Export : `RosterExportDialog` + `buildTableRoster` (porte, complète, Excel).
- Concurrence : `table_taken` / `placement_changed` traduits (« un collègue vient de… »), données
  relues ; jeton de demande par ouverture de fenêtre (pas de double geste).
- `src/vip/home/*` : prochaine soirée (tables prises, personnes, payé en ligne, à régler sur place —
  montants seulement si `money_visible`), aperçu du plan, À traiter (lignes vers les pages filtrées),
  Prépare ton VIP (3 étapes), Soirées suivantes avec ouvrir / fermer la vente (VipConfirm).
- Textes ×3 : `src/i18n/locales/vip/modules/{home,reservations}.ts`.
- Règles pures testées : `src/vip/reservations/rules.ts`, `src/vip/home/rules.ts` (+ `__tests__`).

## Prouvé (joué sur la démo, 09/12)

| Geste | Où | Résultat |
|---|---|---|
| Placer Karim B. → Silver 1 | club, Reggaeton Party | toast, plan, historique |
| Déplacer Léa P. Silver → Gold 2 | club | table changée (D3 non enregistré, demande 2) |
| + Table voisine Julia R. (Diamond 1 + Silver 3) | club | `extra_table_ids` posé, trait sur le plan, carte « 1+3 » |
| Demande Marco D. → donner la table 2 | club | placé, avertissement « 6 places, moins que le groupe » |
| Nouvelle réservation « Nina Test Demo » | club | créée (VP-CC00CD), mais stage faux (demande 1) |
| Placer Yanis M. → M2 | organisateur sans club, Rooftop Session | toast, plan, historique |
| Export | club | fenêtre des trois formats |
| Vue d'ensemble | club sombre, organisateur clair | rendu conforme |

Captures : `captures-reservations/*.webp` (ordinateur sombre et clair, téléphone, fenêtres de
confirmation). Vitest complet 2542/2542, `npm run lint` 0 erreur (warnings préexistants, aucun dans
ces dossiers), `npm run build` vert.

## Pas prouvé

- **Annuler + rembourser** depuis localhost : `owner-refund` n'accepte que `https://yunoapp.eu`
  (CORS). Le bouton appelle le flux existant inchangé ; à rejouer en prod sur une résa démo.
- Téléchargement effectif d'un export (fenêtre vue, fichier non ouvert).
- Console Manager (mêmes composants, pas de capture), ES / EN (textes écrits, non regardés).
- Marquer arrivé / absent / retirer de la table : gestes du socle réutilisés, non rejoués à l'écran.

## Parité avec l'ancien Service VIP

| Ancien (`OwnerVipService`, `VipReservationsTab`, `VipOverviewTab`, `VipPlacementRequests`) | Maintenant |
|---|---|
| Liste des réservations, recherche, filtres | Réservations (liste classée, filtres) |
| Placer / déplacer, note de placement, e-mail | PlaceConfirm (note + e-mail) |
| Demandes de placement | fiche + filtre « Demandes » + À traiter |
| Arrivé / absent / annuler-rembourser | fiche (flux de remboursement existant) |
| Convives, argent, précommande | fiche (`GuestCountEditor`, `TableMoneyBlock`) |
| Ajout manuel | Nouvelle réservation |
| Export porte / complet / Excel | Exporter la liste |
| Remboursement PARTIEL (`RefundReasonDialog`) | absent ici : décision ci-dessous |
| Modifier le minimum / « Lever le minimum » | absent : relève de Tables et tarifs ou de la fiche ? décision |
| Interrupteur « placement par les clients » | absent : relève des réglages de soirée (page Tables et tarifs) |
| Articles rapides, onglet Équipe | « Ce soir » / autre session |
| Vue d'ensemble : top clients, heures de pointe, CA | non repris : ce sont des Analyses (règle « pas de chiffre calculé au front ») |

## Décisions pour Paul

1. Mots proposés : « + Table voisine », « Libérer la table N », « Placer plus tard »,
   « À régler sur place » (remplace « au club » : une soirée d'organisateur n'a pas de club).
2. Remboursement partiel et « lever le minimum » : les remettre dans la fiche, ou les laisser à
   l'ancienne page jusqu'à la page « Ce soir » ?
3. Ouvrir / fermer la vente depuis la Vue d'ensemble (fait, avec double validation) : à garder ici ?
4. Indicatif par défaut du téléphone dans « Nouvelle réservation » : celui du navigateur (+34 vu en
   test) ; passer celui du club / de la soirée ?

## Données de démo laissées

Club « Yuno Reggaeton Party » (78873dfd…) : placements ci-dessus + « Nina Test Demo » (manuelle,
0 €). Organisateur « Rooftop Session » (c0ffee00…a1) : plan v2 (M1-M4, V1-V3) et 3 réservations
semées. Périmètre démo seulement, aucune vraie réservation touchée.
