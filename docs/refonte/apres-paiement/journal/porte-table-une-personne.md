# Porte : le QR d'une table fait entrer une personne par scan (16/12)

Règle de Paul : un ticket = une personne. Le billet entier le faisait déjà
depuis le 18/11. Le QR de la RÉSERVATION d'une table VIP faisait encore entrer
toute la table d'un coup.

## Ce qui faisait entrer plusieurs personnes

App :
- `enterRemainingTableGuests` (`src/lib/scan/tableDoor.ts`) : tous les invités dehors.
- `wholeTableDoorState` (`src/lib/scan/rules.ts`) : `headcount` = tous ceux dehors.
- `Bouncer.tsx` et `OrgAppCheckin.tsx` : appelaient les deux ci-dessus.
- Scan hors ligne (`useOfflineScanning.ts`) : le QR de la réservation se mettait en
  file comme `table_reservation`, et le serveur faisait entrer toute la table ; le
  QR restait ensuite « déjà scanné » sur ce téléphone.

Base (prod, non changée ici) :
- Trigger `door_table_scan_consumes_guests` : une réservation marquée directement
  (ancienne app Pro) fait entrer tous les invités.
- `sync_offline_scans`, branche `table_reservation` : tous les invités.
- Rien d'autre : `guard_table_reservation_guest`, `can_scan_table_reservation`,
  `door_table_guest_scan_marks_reservation` et `_door_headcount` comptent déjà
  personne par personne.

## Ce qui change (app)

- `enterNextTableGuest` remplace `enterRemainingTableGuests` : la prochaine personne
  dehors (titulaire, puis Invité 1, 2…), premier scan gagne, réessai réseau sur la
  MÊME personne. Modèle exact d'`enterNextPlace`.
- `wholeTableDoorState` rend `headcount: 1` ; « déjà scanné » seulement quand tout le
  monde est entré. `tableDoorProgress(total, left)` dit « 2 / 3 ».
- Videur : la carte dit « QR de la table · 1 / 3 entrés · encore 2 : un scan par
  personne », puis « 3 / 3 entrés : table au complet », puis au scan suivant « Déjà
  scanné · Table complète : les 3 personnes sont entrées ». Le nom affiché est celui
  de la personne qui entre (« Invité 1 · Marc »). Clés `bouncer.tableQr*` ×3.
- Porte web de l'organisateur : même règle, « Nom · 2 / 3 entrés », « Table complète ».
- Hors ligne : le QR de la réservation fait entrer le prochain ticket d'invité du
  manifeste et se met en file comme `table_guest` (le serveur n'entre qu'une
  personne). Un scan en ligne note le ticket de la personne, plus la réservation.
- Un QR d'invité ne change pas. Une table sans tickets d'invités (une personne,
  réservation d'avant) entre comme avant.

## Preuve

- `npx vitest run` : 243 fichiers, 2 891 tests verts (dont `tableGuests.test.ts` :
  table de 3, trois scans = trois entrées, le 4e dit complet). `npm run lint` :
  0 erreur.
- Démo (videur `bouncer@womber.fr`, iPhone, Amore Night du 16/12, app de cette
  branche en local) : table de 3 créée pour le test. Liste : 3 scans du QR de
  réservation = 3 entrées en base (`entry_scanned_at` à 4 s d'écart, titulaire,
  Invité 1, Invité 2) ; 4e scan : « Table full: all 3 people are in » ; QR de
  l'Invité 1 : « Already scanned ». Même parcours rejoué depuis l'écran Scanner
  (2e table de 3) : captures 1/3, 2/3, 3/3, complet, invité déjà entré dans le
  dossier de notes (`porte-table-une-personne/A-*.png`). Les deux tables de test
  sont supprimées.

## Reste

- Base : proposition de migration (deux anciens chemins à une personne) dans le
  dossier de notes, `PROPOSITION-migration-door_table_one_guest.sql`. Non écrite
  dans le dépôt, non appliquée : attend le oui de Paul. Sans elle, seule une
  ANCIENNE app Pro (ou un vieux rejeu hors ligne) fait encore entrer toute une table.
- Rien poussé, rien déployé (front + OTA des deux apps à faire après validation).

## Suite (16/12) : une notification au serveur VIP par personne qui arrive

Décisions de Paul : une notification par personne, même si toute la table arrive ensemble ;
la réservation passe « arrivée » au PREMIER de la table qui passe la porte (déjà vrai en base).

- Migration `20270117100000_vip_arrival_per_person.sql` (écrite, NON appliquée) : trigger
  `notify_vip_host_on_guest_arrival` sur `table_reservation_guests`, une `vip_entry` par ticket
  entré (metadata `arrival` holder | guest, `guest_id`, `entered`, `total`), anti-doublon par
  `guest_id` ; `notify_vip_host_on_arrival` se tait pour une table à tickets d'invités (patch ciblé).
- Textes ×3 : `_shared/vip-arrival-text.ts` (pur, testé `vipArrival.test.ts`), lus par
  `send-push-notification` (cas `vip_entry`) et la bulle de l'app hôte (`ServerApp.tsx`).
  « 🥂 Thomas est arrivé » / « 🚪 Un invité de Thomas est à la porte », corps
  « Invité 2 · Table de Thomas · 2/5 entrés — Zone ».
- Porte : un QR d'invité affiche « Table de Thomas · 1 / 5 entrés » (videur, en ligne).
- Répétition en prod dans une transaction annulée (`scripts/demo/smoke-vip-arrival-per-person.sql`) :
  Invité 2 avant le titulaire, rescan, Invité 1 en retard = 3 personnes notifiées, aucun doublon,
  table d'une personne inchangée. Sans la migration, le même smoke échoue. Rien n'est resté en base.
- Lint 0 erreur, vitest 244 fichiers verts, `deno check` de send-push-notification OK.

## Suite (16/12, soir) : les restes

- Hors ligne : scanner le QR d'un invité affiche « Table de Thomas · x / N entrés »
  (`useOfflineScanning` rend `tableGuestProgress`, la carte du videur l'affiche).
- Porte web de l'organisateur : même affichage (« Invité 2 · Table de Thomas · 1 / 5 entrés »).
- Migration `20270117110000_door_table_one_guest_per_scan.sql` (écrite, NON appliquée) : les
  apps Pro déjà installées passent aussi à une personne par scan.
  1. Ancienne app (elle marque la réservation) : `door_table_scan_consumes_guests` ne fait plus
     entrer que la prochaine personne dehors.
  2. App de novembre (un UPDATE sur tous les tickets) : trigger `guard_table_guest_one_per_scan`
     (SECURITY INVOKER, ne vise que `current_user = authenticated`) : un ticket par réservation et
     par requête, les autres lignes laissées telles quelles. L'ordre n'est pas garanti sur ce
     vieux chemin, le compte si.
  3. `sync_offline_scans`, QR de la réservation : une personne (patch ciblé de la définition vivante).
  Remplace la « PROPOSITION » du dossier de notes (qui ne couvrait pas le chemin 2).
- Répétition en prod, transaction annulée, en tant que videur démo
  (`scripts/demo/smoke-door-table-one-guest.sql`) : ancienne app 2 scans = 1 entrée ; app de
  novembre 4 scans = 1, 1, 1, 0 ; file hors ligne 2 scans = 2 entrées ; un lot hors ligne de 2 QR
  d'invités d'une même table fait bien entrer les deux ; 8 personnes notifiées, aucun doublon.
  Sans la migration, le smoke échoue (« 3 personnes entrées, attendu 1 »). Rien n'est resté en base.
- Lint 0 erreur, vitest 244 fichiers / 2 895 tests verts.

Captures démo de la notification et du « x / N » d'un invité : elles attendent que les deux
migrations soient appliquées en prod.

Ordre de déploiement complet :
1. migrations `20270117100000` puis `20270117110000` (dans cet ordre, ensemble) ;
2. fonction `send-push-notification` (embarque `_shared/vip-arrival-text.ts`) ;
3. site (Cloudflare) puis OTA des deux apps (client, Pro) : porte, hors ligne, bulle de l'hôte.
Les migrations d'abord : sans elles, l'app à jour marche déjà (une personne par scan), mais le
serveur VIP ne reçoit qu'une notification par table.

## En ligne (16/12) : joué sur la démo, site et base de prod

Mise en ligne par la session « Après paiement » : branche dans main (`026aa0da`), migrations
`20270117100000` et `20270117110000` appliquées, `send-push-notification` déployée, site à jour,
OTA client 1.0.106 / Pro 1.0.114.

Scène (périmètre démo, soirée Amore Night du 16/12, club womber) : table « Thomas Démo » de 3,
videur `bouncer@womber.fr` sur https://yunoapp.eu/bouncer, serveur VIP `viphost@womber.fr` sur
https://yunoapp.eu/vip-host ouvert à côté, tous deux en iPhone.

| Scan | Videur | Bulle du serveur VIP |
|---|---|---|
| QR de l'Invité 2 (avant le titulaire) | « Guest 2 · Thomas Démo », « Thomas Démo's table · 1 / 3 in » | « 🚪 Un invité de Thomas Démo est à la porte » · « Invité 2 · Table de Thomas Démo · 1/3 entrés — Diamond » |
| QR du titulaire | « Thomas Démo », « 2 / 3 in » | « 🥂 Thomas Démo est arrivé » · « Table de Thomas Démo · 2/3 entrés — Diamond » |
| QR de l'Invité 1 (en retard) | « Guest 1 · Thomas Démo », « 3 / 3 in » | « 🚪 Un invité de Thomas Démo est à la porte » · « Invité 1 · Table de Thomas Démo · 3/3 entrés — Diamond » |

(Le videur démo a son profil en anglais, d'où les mots anglais de sa carte ; le serveur VIP est en français.)

En base : exactement 3 `vip_entry` pour la réservation (une par personne, guest 2, 0, 1), aucune
autre notification ; réservation `entry_scanned` et `checked_in_at` posés au premier scan (l'invité),
`vip_status` reste `waiting` (« installée » = geste du serveur). Captures : `captures/porte-table-*.webp`.
La table de test est supprimée. Le push sur un vrai téléphone n'a pas été vu (pas d'appareil abonné
dans ce test) ; le texte du push est le même module que la bulle.

À regarder (pas corrigé, hors de ce chantier) : dès que le premier de la table passe la porte, la
carte « Réservations sans table » de l'accueil du serveur VIP passe de 1 à 0 (« Tout le monde a sa
table ») alors que Thomas Démo n'a toujours pas de table. Soit c'est voulu (une table arrivée se
traite ailleurs), soit une réservation arrivée sans table disparaît de cette liste.

## Corrigé (16/12) : une table arrivée sans table reste « à placer »

Décision de Paul : « Réservations sans table » de l'accueil du serveur VIP compte une réservation
ARRIVÉE (premier entré) tant qu'elle n'a pas de table, et la met en tête (le plus urgent).

- Cause : `prepSummary` (`src/vip/server/todo.ts`) ne gardait que l'étape `to_place` ; dès le premier
  entré, `reservationStage` rend `arrived` et la réservation sortait de la liste. Règle front seule,
  rien en base.
- Correction : sans table = pas de `assigned_table_id` ET étape `to_place` ou `arrived`, arrivées
  d'abord. Le bouton « Les placer » ouvre donc d'abord le groupe qui attend à la porte.
- Test : `server.test.ts`, « une réservation ARRIVÉE sans table reste à placer, en tête ».
- Démo (table de 3, Invité 2 scanné sur le site en ligne) : accueil hôte sur le site en ligne
  « 0 · Tout le monde a sa table », sur cette branche en local « 1 · Thomas D. »
  (`captures/porte-table-host-sans-table-{avant,apres}.webp`). Table de test supprimée, ainsi que
  l'ancienne notification « Léa Porte (3 pers.) est arrivé » laissée par le premier test du jour.
- Lint 0 erreur, vitest 248 fichiers / 2 978 tests verts. Pas poussé, pas déployé (site + OTA Pro).
