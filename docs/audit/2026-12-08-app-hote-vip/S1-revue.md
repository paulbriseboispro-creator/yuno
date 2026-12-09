# Revue indépendante de S1 (branche `claude/vip-host-s1-portee-soiree-c0a883`), 08/12/2026

Lecture seule. Diff lu par `git diff main...<branche>` et `git show`. Base liée lue par l'API de gestion
(SELECT seulement : `pg_get_functiondef`, `pg_policies`, `information_schema`, quelques comptages). Rien n'a été
appliqué, déployé ni écrit, à part ce fichier.

## Verdict : PAS PRÊT

Un bloquant, simple à corriger : les deux nouvelles policies UPDATE donnent l'écriture directe de colonnes d'argent
à des personnes qui ne l'avaient pas. Le reste (patchs des RPC, droits des fonctions, edge, isolation entre
organisations pour un serveur sans club) est solide et vérifié. Après le correctif du bloquant et des deux premiers
importants : PRÊT SOUS RÉSERVE des points « non vérifié » en bas.

## Ce qui est bon (vérifié)

- Les 13 textes attendus par `pg_temp.yuno_patch` existent chacun **exactement une fois** dans la définition vivante
  (requête `position()` + comptage d'occurrences sur `pg_get_functiondef` de `vip_create_table_order`,
  `vip_serve_items`, `vip_serve_table_order`, `_can_manage_table_reservation`, `create_manual_table_reservation`,
  `enforce_vip_host_reservation_columns`). Le patch ne peut donc ni échouer ni toucher deux endroits.
- Toutes ces fonctions sont SECURITY DEFINER en prod (`prosecdef = true`), donc l'appel à `_is_event_org_vip_staff`
  (EXECUTE service_role seul) depuis elles fonctionne, y compris dans le trigger `enforce_vip_host_reservation_columns`.
- `can_run_vip_service` rend `COALESCE(…, false)` : avec un club NULL il rend `false`, jamais NULL. Le test
  `IF NOT v_staff AND v_res.user_id IS DISTINCT FROM v_uid` de `vip_create_table_order` ne laisse donc pas passer un
  inconnu sur une soirée sans club.
- Droits : `is_event_vip_host` et `get_my_vip_events` = authenticated + service_role, jamais anon ;
  `_is_event_org_vip_staff` et `vip_event_host_user_ids` = service_role seul ; `notify_vip_host_on_arrival` révoquée
  (trigger). `is_event_vip_host` ne renseigne que sur soi depuis l'API (`session_user = 'authenticator'`).
- Montants de `table_reservations` : `protect_table_reservation_immutable_fields` (INVOKER, `current_user =
  authenticated`) bloque `status`, `total_price`, `deposit`, frais, Stripe, remboursement, `placement_adjustment*`,
  `charged_*` pour TOUT client. Le smoke le confirme pour le serveur d'organisateur (`argent=refusé`).
- `invite-staff` (organisation) : l'invitant est l'organisateur lui-même ou un admin d'équipe
  (`is_org_team_member … 'admin'`), garde démo en tête. `accept-staff-invitation` : lien d'onboarding revérifié
  (`linkIssuerAllowed`, admin de l'organisation du lien). `send-push-notification` : une notification sans club ne
  part qu'aux `org_staff vip_host` acceptés des organisateurs de CETTE soirée (`vip_event_host_user_ids`), et seulement
  pour `target_role = 'vip_host'`. Personne ne peut insérer une telle ligne depuis l'API (policy INSERT
  `venue_id = get_user_venue_id(...)`, fausse pour NULL).
- `can_read_staff_notification(NULL, …)` rend `false` (COALESCE) : les anciennes policies ne fuient pas les lignes
  sans club.
- Régression club, liste des soirées : `get_my_vip_events` reprend la même règle (club ou club partenaire du profil,
  actives, pas finies, 30 au plus) et le filtre `is_event_vip_host` branche a) ne regarde pas les opérations, comme
  avant. Seule différence : une soirée sans `end_at` est désormais listée (début + 8 h), aucune aujourd'hui en prod.
  `VipHostRoute` n'admet que `vip_host` et `owner`, donc pas de régression pour un manager.

## Bloquant

### B1. Les policies UPDATE ajoutées ouvrent des colonnes d'argent à quatre populations qui ne les avaient pas

Preuve. Migration, section 4 : `"Event VIP hosts update event reservations"` sur `table_reservations`, prédicat
`is_event_vip_host(auth.uid(), event_id)`. Cette porte inclut la branche a) `manager_has_permission(…, 'tables')`
(sans condition d'opérations) et la branche c) `can_manage_event_vip_tables`, qui contient
`can_manage_event_tables` = équipe d'organisation éditeur+, titulaire des tables et son équipe, **co-hôte éditeur**
(`is_event_cohost(_event_id, _user_id, 'editor')`). Policies UPDATE en prod aujourd'hui (`pg_policies`) : organisateur
qui mène, organisateur partenaire, propriétaire, club partenaire, staff de club partenaire, porte, videur, serveur VIP
de club. **Aucune** pour un manager « tables » du club qui mène, l'équipe éditeur d'un organisateur, le titulaire des
tables, ni un co-hôte (lequel n'a qu'un SELECT, `"Cohosts view co-organized reservations"`).

Ces personnes ne sont pas bornées par `enforce_vip_host_reservation_columns` (qui ne vise que `has_role vip_host` ou
`_is_event_org_vip_staff`), et `protect_table_reservation_immutable_fields` ne protège pas `collab_split`,
`payment_mode`, `promo_discount`, `minimum_spend`, `guest_count`, `newsletter_opt_in`, `sms_opt_in`,
`attribution_*`, `age_declaration_*` (liste des colonnes dans `information_schema.columns`). Or `collab_split` est lu
par `_collab_transfer_compute` (décompte du virement collab) et par `get_event_seller` / `save_invoice_on_creation` /
`assign_invoice_number` (vendeur des factures) ; `payment_mode` par `_collab_transfer_compute`,
`_coorg_yuno_legs`, `issue_sale_invoice`, `get_sales_overview`… Exemple concret : le manager « tables » d'un club en
collab réglée par virement peut réécrire `collab_split` d'une réservation et déplacer le décompte ; un co-hôte d'une
AUTRE organisation peut changer les accords marketing d'un client.

Même schéma, moindre gravité, sur `vip_table_orders` (`"Event VIP hosts update event orders"`) : aucune garde de
colonnes sur cette table (seuls triggers : `trg_vip_order_request`, `trg_vip_table_orders_set_event`), donc le serveur
VIP d'organisateur peut écrire `total_amount` ou passer `status = 'served'` sans `vip_serve_table_order` (donc sans
grand livre). C'est déjà vrai pour un serveur de club (`"Staff can update venue orders"`, `is_venue_staff`), mais la
branche l'ouvre à une nouvelle population.

Correctif. Restreindre les deux policies UPDATE à la population visée :
`event_id IS NOT NULL AND public._is_event_org_vip_staff(auth.uid(), event_id)` appelé via une petite fonction
SECURITY DEFINER exécutable par authenticated (ou une `is_event_org_vip_host(event)` qui lit `auth.uid()`). Les clubs
et gérants gardent leurs policies d'avant. Pour `vip_table_orders`, ajouter un trigger BEFORE UPDATE qui, pour un
serveur VIP (club ou organisateur), n'autorise que `status` vers `confirmed` / `cancelled` et `confirmed_at` /
`confirmed_by` (les seuls gestes du hook : `useVipNight.tsx` lignes 836-837 et 867-868).

## Important

### I1. Un poste « Serveur VIP » d'organisateur ouvre le club du profil de la personne

Preuve. `accept-staff-invitation` (lien d'onboarding, ligne 328 ; invitation e-mail, ligne 901) pose le rôle GLOBAL
`user_roles.vip_host` en plus de `org_staff`. Toutes les portes de club du serveur VIP lisent
`has_role(vip_host) AND get_user_venue_id = <club>` : policies `"VIP hosts can view / update reservations for their
venue"`, `"VIP hosts can insert consumptions for their venue"` (INSERT direct avec un prix libre),
`vip_service_moments_staff_all`, `vip_quick_items`, `venue_floor_plans`, `is_venue_staff` (donc commandes du club),
`get_vip_guest_profile`, `can_run_vip_service`, et la nouvelle branche a) de `is_event_vip_host` /
`get_my_vip_events`. `get_user_venue_id` = `profiles.venue_id`, un scalaire qui survit à un ancien poste (le dit le
commentaire de `useStaffIdentity.tsx`). Donc : un videur ou vestiaire d'un club X, ou une personne qui y a travaillé,
recruté comme serveur VIP par n'importe quel organisateur, devient serveur VIP du club X (noms et téléphones des
tables, consos au prix qu'il veut, plan, fiche client). Un organisateur qui est aussi staff de X peut se l'accorder
seul en s'invitant. Le smoke ne le voit pas : `alex.door@womber.fr` a `venue_id = NULL` (vérifié). En prod aujourd'hui,
3 comptes réunissent `org_staff` accepté et `profiles.venue_id` non nul : tous démo (`is_demo_email`), donc aucun
compte réel exposé à ce jour. Le schéma existait déjà pour barman / videur / vestiaire, mais le serveur VIP a bien
plus de droits côté club.

Correctif. En portée organisateur, ne pas poser le rôle global `vip_host` : laisser entrer dans l'app par
`org_staff` (ajouter cette condition à `VipHostRoute` / `RequireStaffSession` et aux cartes d'accès). À défaut,
refuser l'acceptation quand `profiles.venue_id` est posé sur un club dont la personne n'est pas serveur VIP.

### I2. Doubles notifications « Arrivée VIP » pour le serveur du club

Preuve. `notify_vip_host_on_arrival` insère une ligne club ET une ligne soirée (`venue_id NULL`) quand la soirée a un
club et que l'organisateur a des serveurs VIP. La policy `"Event VIP hosts read event notifications"` passe par
`is_event_vip_host`, branche a) incluse : le serveur du club lit les deux. `VipHostDashboard.tsx` passe au hook
`venueId: scope.staffVenueId` ET `eventIds` = toutes les soirées servies, et `useStaffNotifications` les lit avec un
`or(venue_id.eq.X, and(venue_id.is.null, event_id.in.(…)))` puis s'abonne aux deux filtres (le filtre soirée n'écarte
que les lignes AVEC club). Résultat : deux cartes et deux sons pour une arrivée.

Correctif. Ne poser la ligne soirée que pour une soirée sans club, ou restreindre la policy de lecture des lignes
soirée à `_is_event_org_vip_staff` + gérants de l'organisateur (pas la branche club).

### I3. La demande de commande d'un client ne parvient pas au serveur d'organisateur chez un club

Preuve. `private.notify_vip_order_request` écrit `venue_id = NEW.venue_id` (le club de la zone). Pour une soirée
d'organisateur chez un club, la ligne porte le club ; le serveur de l'organisateur ne la lit pas (policy club par
`profiles.venue_id`) et le push part au staff du club. Signalé aussi dans S1.md (« S5 »). C'est le cas d'usage visé
(un organisateur qui amène ses serveurs chez un club).

Correctif. Même traitement que l'arrivée : une ligne soirée en plus quand `vip_event_host_user_ids(event)` n'est pas
vide (en évitant le doublon de I2).

## Mineur

- **M1. Fiche « Client » affichée puis refusée.** Sur une soirée d'organisateur chez un club, `venueId` = club de la
  soirée, donc l'onglet apparaît (`TableServiceSheet.tsx` l. 142, 364) mais `get_vip_guest_profile` rend
  `forbidden` au serveur d'organisateur. Masquer l'onglet quand la personne n'est pas staff de ce club.
- **M2. Plan du club absent** pour le serveur d'organisateur si le club n'a pas `vip_placement_enabled` (policies
  `venue_floor_plans`). Déjà noté dans S1.md.
- **M3. Branche a) ignore qui tient les opérations** (`is_event_vip_host` : manager « tables » et serveur du club),
  alors que `can_manage_event_vip_tables` en tient compte. Le serveur du club voit et place désormais aussi les tables
  propres à la soirée (zones sans club) d'une soirée menée par un organisateur chez lui. Cohérent avec le commentaire
  du hook, à confirmer avec Paul.
- **M4. Santé du temps réel.** Le canal de santé n'a plus aucune table (`useVipNight.tsx`, `vip_night_health`) : une
  erreur des quatre canaux par soirée ne fait plus passer l'écran en « connexion perdue ». Suivre aussi le statut de
  ces canaux.
- **M5. `fetchData` ne dépend pas des organisations** (`[hasScope, scope.staffVenueId]`) : un nouveau poste
  d'organisateur n'apparaît qu'au poll de 60 s.
- **M6. Zones.** Le hook prend les zones de la soirée et ne retombe sur celles du club que s'il n'y en a aucune : une
  soirée qui a des zones propres ET utilise celles du club ne propose plus les zones du club pour un walk-in.
- **M7. `"Event VIP hosts mark event notifications"`** autorise toute colonne (titre, message), pas seulement
  `read_at` / `read_by`.
- **M8. Parité acceptée mais à savoir** : le serveur d'organisateur peut, comme celui d'un club, saisir le prix d'un
  walk-in (`p_total_price`) et un supplément de placement (`vip_set_table_placement`).
- **M9.** La migration ne fait pas `NOTIFY pgrst, 'reload schema'` (nécessaire si elle est appliquée par l'API, cf.
  CLAUDE.md), sinon `get_my_vip_events` répond 404 un moment et l'app VIP reste vide.

## Le smoke prouve-t-il ce qu'il annonce ?

En partie. Il prouve bien, pour un serveur d'organisateur SANS club au profil, la lecture, le placement, la
commande, le service, le walk-in, le moment, l'arrivée, et les refus sur une autre organisation (placement,
commande, walk-in, lecture). Trous :

1. Le compte d'organisateur a `venue_id = NULL` : I1 n'est pas testé.
2. « Club inchangé » ne vérifie que la liste des soirées et `réservations ≥ avant` : un élargissement (B1, M3) passe.
   Rien sur commandes, carte, zones, notifications ni temps réel du club.
3. Aucun rôle tiers (manager « tables », équipe éditeur, co-hôte) n'est joué : B1 passe.
4. Aucune soirée d'organisateur CHEZ un club : I2 et I3 passent.
5. Rejoué en `postgres` (`session_user` n'est pas `authenticator`) : la garde « ne renseigne que sur soi » de
   `is_event_vip_host` n'est jamais exercée.
6. `vip_serve_items` et l'écriture directe de `vip_table_orders` ne sont pas testés contre une autre organisation ;
   l'écriture d'un montant n'est testée que sur `table_reservations.total_price`.

À ajouter : un compte d'organisateur au `venue_id` d'un club, un co-hôte éditeur et un manager « tables » qui
tentent `UPDATE table_reservations SET collab_split = …`, une soirée d'organisateur chez womber avec un serveur
d'organisateur (comptage des notifications des deux côtés), et `UPDATE vip_table_orders SET total_amount = …`.

## Non vérifié

- Rien n'a tourné dans l'app (simulateur ou iPhone) ; le temps réel filtré `event_id` sur `vip_consumptions` /
  `vip_service_moments` et le push d'une ligne sans club sont lus, pas observés.
- Je n'ai pas rejoué la migration ni le smoke (consigne : lecture seule).
- `vip_set_table_placement` lui-même n'a pas été relu en entier : je me fie à `_can_manage_table_reservation` comme
  porte et au smoke pour le refus sur une autre organisation.
- Le chemin « invitation par e-mail » d'`accept-staff-invitation` n'a été lu que pour l'écriture du rôle
  (l. 901-915), pas pour la vérification de l'adresse (code d'avant, non modifié).

---

## Recontrôle S1 bis (09/12/2026)

Diff lu : `git diff f55cc4ac..claude/vip-host-s1-portee-soiree-c0a883` (commits `49eab6a5`, `68ef039b`, `b1f27580`,
`d2ab5dc3`, `2d7d9480`). Base liée relue en lecture seule (définitions, policies, droits d'exécution). Rien appliqué.

### Verdict : PRÊT SOUS RÉSERVE

B1, I1, I2 et I3 sont fermés pour ce qu'ils visaient. Il reste un constat important, une suite directe d'I1 : un serveur
d'organisateur qui a un ancien club sur son profil voit, dans l'app VIP, les notifications de ce club. La cause est en
base et existait avant la branche, mais c'est la branche qui fait entrer cette personne dans l'app VIP. Correctif court
proposé plus bas. Le reste est mineur.

### Correction de ma première revue

Dans B1, j'avais écrit que l'équipe éditeur d'un organisateur et le co-hôte éditeur n'avaient aucun droit UPDATE sur
`table_reservations`. C'est faux : la policy « Door staff can scan organizer reservations » (`is_event_door_staff`, lue
en prod) leur donnait déjà l'écriture, et aussi aux scanneurs et videurs d'organisation. L'élargissement apporté par la
branche était réel pour le manager « tables » du club et pour le titulaire des tables. Le smoke S1 bis l'a mesuré, et le
journal classe ce trou comme préexistant (décision de Paul : S2 le corrige).

### B1 : fermé

- Les policies ajoutées passent toutes par `is_event_org_vip_host(event_id)` : réservations, commandes, lignes de
  commande, consos, moments, notifications. Cette fonction lit `auth.uid()`, ouvre au seul `_is_event_org_vip_staff` et
  n'est exécutable que par authenticated et service_role.
- `is_event_vip_host` perd la branche « gestion des tables ». Les trois RPC patchées appellent `_is_event_org_vip_staff`
  et non plus la porte large. Les gérants n'y gagnent donc plus rien.
- Les colonnes d'une réservation restent bornées pour le serveur d'organisateur par
  `enforce_vip_host_reservation_columns`.
- Commandes : le trigger `guard_vip_table_order_service_write` est INVOKER et n'agit que si
  `current_user = 'authenticated'`. Pour un serveur VIP qui n'est pas propriétaire du club, ni gérant des tables de la
  soirée, ni super admin, il n'autorise que `status`, `confirmed_at` et `confirmed_by`. Il refuse le montant et le
  passage à « servie ».
- Les fonctions que le trigger appelle sous `authenticated` sont exécutables par ce rôle (`has_function_privilege`) :
  `has_role`, `is_super_admin`, `is_venue_owner`, `can_manage_event_vip_tables`, `is_event_org_vip_host`.

### Le nouveau trigger bloque-t-il un geste légitime ? Non, d'après tout ce que j'ai lu

- Écritures directes sur `vip_table_orders` dans `src/` : seulement `useVipNight.tsx`.
  - « Valider » (l. 853-856) : `status = 'confirmed'` depuis `preorder` ou `pending`, plus `confirmed_at` et `confirmed_by`. Autorisé.
  - « Annuler » (l. 884-887) : `status = 'cancelled'` depuis `preorder`, `pending`, `confirmed` ou `preparing`. Autorisé.
  - Aucun autre UPDATE en front : `VipOrderTracking`, `useOwnerVipData`, `useOrganizerVipData` et `rosterBuilders` ne font que lire.
- Côté base, une seule fonction fait `UPDATE vip_table_orders` : `vip_serve_table_order`, en SECURITY DEFINER. Son
  `current_user` est le propriétaire, donc le trigger ne s'applique pas. Servir par RPC reste possible.
- Une commande de client est un INSERT : le trigger ne porte que sur UPDATE.
- Le bar et les edge (`service_role`) ne sont pas concernés.

### I1 : fermé côté base, deux restes côté app

- Le rôle global n'est plus posé, ni par le lien d'onboarding (l. 330) ni par l'invitation e-mail (l. 907).
- Les portes de club (`has_role('vip_host') AND profiles.venue_id`) ne s'ouvrent donc plus.
- Le smoke le prouve avec un compte d'organisateur qui a womber sur son profil (`promo.tom`) : il ne lit ni les
  réservations, ni les consos, ni les boutons rapides du club ; il n'écrit rien, ne sert rien, ne crée pas de walk-in et
  ne liste pas les soirées du club.
- Le rôle « lu » côté app (`src/lib/orgVipHostRole.ts`) n'ouvre aucune porte serveur.
  - Toutes les gardes serveur lisent `user_roles` ou `org_staff` en base, jamais le rôle affiché.
  - `get_my_pro_access` compte déjà `org_staff` (raison `org_staff`), donc l'entrée dans Yuno Pro passe.
  - `send-push-notification` (relais) accepte déjà un `org_staff` accepté.
  - `org_staff` est lisible par la personne elle-même (policy « Staff can read own row »), donc `hasOrgVipHostPost`
    marche sous la RLS.
  - Le PIN n'existe plus (`RequireStaffSession`) : aucune garde PIN à contourner.
- Un serveur de club garde exactement ses accès. Il a toujours le rôle global, aucune policy club n'est retirée, et la
  branche a) de `is_event_vip_host` est inchangée. Le smoke vérifie qu'il liste les mêmes soirées, qu'il sert, et qu'il
  annule une commande mais ne peut pas en écrire le montant.

**Important, nouveau (R1) : le club « fantôme » d'un serveur d'organisateur reste lu par le front.**

- `useStaffIdentity` rend `venueId = profiles.venue_id` quel que soit le rôle.
- `VipHostDashboard` passe ce `scope.staffVenueId` à `useStaffNotifications`, qui lit et écoute en temps réel
  `staff_notifications` avec `venue_id = <club>`.
- La porte `can_read_staff_notification`, en prod, ne vérifie AUCUN rôle : `_venue_id = get_user_venue_id(auth.uid())`
  et `target_role <> 'owner'` suffisent.
- Résultat : la personne du test I1 (`promo.tom`, poste chez l'organisateur, womber sur son profil) verrait en direct
  les « Arrivée VIP » et « Demande de commande » de womber (nom du client, zone, nombre de personnes, montant de la
  commande).
  - Avant la branche, un tel compte n'entrait pas dans l'app VIP.
  - Le trou de RLS est préexistant (le journal le note), mais la branche le rend visible et en direct.
- Sur « Disco Sundae » (soirée de l'organisateur chez womber), cette même personne aurait aussi deux notifications par
  arrivée (club et soirée). Le smoke ne le teste qu'avec `alex.door`, qui n'a pas de club sur son profil.
- Aujourd'hui, les 3 comptes dans ce cas sont démo.
- Correctif proposé :
  - côté app, ne passer `scope.staffVenueId` (notifications, repli du plan, `guestProfileVenueId`) que si la personne a
    le rôle global `vip_host` ou `owner` lu dans `user_roles`, pas le rôle ajouté par `orgVipHostRole` ;
  - et, mieux, ajouter une condition de rôle de staff à `can_read_staff_notification` (en S2 si Paul préfère).

### I2 et I3 : fermés

- Les lignes portées par la soirée (`venue_id NULL`) ne sont lues que par `is_event_org_vip_host`. Le serveur du club
  n'a plus que SA ligne.
- `private.notify_vip_order_request` ajoute une ligne soirée quand la commande porte un club et que
  `vip_event_host_user_ids` n'est pas vide.
- Le smoke sur Disco Sundae compte une arrivée et une demande de commande, ni plus ni moins, pour `alex.door` comme pour
  `viphost`.
- Reste (Mineur, déjà au journal) : une personne à la fois serveur du club et serveur de l'organisateur lit les deux
  lignes.

### Mineurs restants

- **R2. Indicateur de connexion.** Dans `useVipNight.tsx`, l'abonnement d'un canal de la soirée appelle
  `setEventChannelsOk(failed.size === 0)` à chaque statut, y compris `CLOSED` après `removeChannel`. Si un ancien canal
  avait échoué, son `CLOSED` tardif peut remettre « connexion perdue » après le changement de soirée, jusqu'au prochain
  `SUBSCRIBED`. Correctif : ignorer les statuts après le nettoyage (drapeau `closed` local à l'effet).
- **R3. Pas de serveur VIP orphelin.** Comme le poste n'est plus un rôle global, retirer la ligne `org_staff` coupe bien
  tout. Il n'y a donc pas de rôle orphelin, mais aucune migration ne retire un éventuel `user_roles.vip_host` déjà posé
  par la version précédente de l'edge. Rien n'a été déployé, donc vide en prod : à vérifier au moment de la mise en ligne.
- M2 (plan du club sans `vip_placement_enabled`) et M3 (le serveur du club sert les zones propres à la soirée d'un
  organisateur chez lui) restent ouverts, comme le dit le journal.

### Le smoke étendu prouve-t-il ce qu'il annonce ?

Oui pour B1, I1 (base), I2 et I3, avec deux limites :

1. I2 n'est joué qu'avec un serveur d'organisateur SANS club au profil. Le cas R1 (club fantôme : notifications du club
   lisibles, doublon) n'est pas testé, et la RLS l'autorise.
2. Il tourne en `postgres` + `set_config` : ni la RLS du temps réel, ni le front (rôle lu, notifications) ne sont
   exercés. Rien n'a tourné dans l'app réelle.

Note : la vérification « gérants inchangés » compare l'éditeur et le co-hôte à leurs droits d'avant
(`is_event_door_staff`). Elle prouve que la branche n'ajoute rien, pas que ces droits sont sains : le trou préexistant
est confié à S2.

### Non vérifié

- L'app réelle (simulateur ou iPhone), le temps réel et le push.
- La répétition du smoke sur la prod annoncée par le journal (`SMOKE_OK …`) : je ne l'ai pas rejouée (consigne de
  lecture seule).
