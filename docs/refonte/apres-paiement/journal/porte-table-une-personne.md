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
