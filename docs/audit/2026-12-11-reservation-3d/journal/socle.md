# Journal du lot S (socle de la réservation de table en 3D)

Branche : `claude/stoic-lehmann-1f5c89` (partie de `claude/resa-3d-mise-en-place-fc3ff6`, fusionnée en avance rapide).

## Fait (13/12)

| Livrable | Où |
|---|---|
| Migration (jamais appliquée) | `supabase/migrations/20270110100000_vip_3d_socle.sql` |
| Smoke rejouable, annulé | `scripts/demo/smoke-vip-3d-socle.sql` |
| Recopie des cas partagés dans le smoke | `scripts/vip-3d/sync-fingerprint-fixtures.mjs` |
| Fichiers purs | `src/vip/plan3d/{types,fingerprint,manifest,tableStates,urls,errors,api}.ts` |
| Cas partagés base / TypeScript | `src/vip/plan3d/__tests__/fixtures/plan-fingerprints.json` (15 cas, 9 écarts) |
| Tests | `src/vip/plan3d/__tests__/plan3d.test.ts` (42 tests) |
| Interrupteur du front | `VIP_3D_LIVE = false`, `useVip3dVisible()` dans `src/vip/lib/flags.ts` |
| Mesure | 11 événements `vip_3d_*` dans `YunoEvent` ; `vip_3d_opened` → tunnel `opened` / `plan3d` (`funnelRowFor`) |
| Notifications | 5 types dans `NOTIF_CATALOGUE`, liens admin et pro (`vip3dPlanLink`), `notif.type.*` ×3 |
| Traductions | `vip/modules/res3d.ts` (client), `vip/modules/plan3d.ts` (Console), `admin/modules/plans3d.ts`, enregistrés |
| Admin | entrée « Plans 3D » (`src/admin/nav.ts`, libellé dans `shell.ts`), route `/admin/pros/plans-3d`, page d'attente `src/admin/pros/plans3d/Plans3dPage.tsx` |

## Prouvé

- **Migration + smoke répétés sur la base liée dans UNE transaction annulée** (API `database/query`, base au calme avant) :
  `SMOKE_OK vip-3d-socle : empreinte 15 cas, écart 9 cas · sans droit refusé ×10 · demandes club + organisateur, 2
  alertes · refus (motif, journal, notification) puis nouvelle demande · paquet contrôlé (5 refus, 2 avertissements) et
  activé · lecture publique (démo, club qui place, plan propre) · interrupteur du pro · capacité : pas de coupure ;
  déplacement : coupure + 1 alerte admin (1 après rejeu) ; identique + réactivation · coupure Yuno · organisateur :
  paquet, coupure de la soirée + 1 alerte, réactivation`.
- **Rien n'est resté en base** (relu après la répétition) : 0 table `vip_3d_*`, 0 fonction, pas de colonne
  `vip_3d_enabled`, pas de seau, pas de ligne `schema_migrations`. Aucun `NOTIFY pgrst`.
- La base et le miroir TypeScript rendent le même texte canonique et la même empreinte sur les 15 cas ; le bloc du smoke
  est identique au JSON (test).
- `npx vitest run` : 230 fichiers, 2 714 tests verts. `npm run lint` : 0 erreur. `npm run build` : vert.
  `tsc -p tsconfig.app.json` : aucune erreur dans les fichiers de ce lot.
- `track_event_funnel` (définition vivante lue) ignore sans erreur une ouverture dont la ref n'est pas `lineup`, `plan`,
  `video` : `plan3d` ne casse rien d'ici la migration du lot F.
- Horodatage `20270110100000` libre sur `origin/main` (dernière : `20270109100000`).

Une seule correction pendant la répétition : dans `_vip_plan_geometry_parts`, la longueur d'un point de mur était lue
avant de vérifier que c'est un tableau (erreur sur un plan abîmé). Corrigé, cas `junk` des cas partagés.

## Non prouvé

- **Refus en accès assisté** de `vip_3d_set_visible` et `vip_3d_reactivate` : écrit, pas joué (le smoke ne simule pas
  une session d'accès assisté).
- **Interrupteur éteint pour une soirée HORS démo** : le smoke reste sur le périmètre démo ; la règle (« éteint → rien
  hors démo ») est lue dans le code, pas jouée. `app_settings.vip_3d_enabled = true` n'est pas joué non plus.
- **Aperçu démo en lecture seule** : `vip_3d_state`, `vip_3d_plan_impact`, `get_event_vip_3d` n'écrivent rien (STABLE),
  mais ne sont pas dans `demo_preview_writable_rpc()` et n'ont pas été appelées sous le garde d'aperçu.
- **Vrai téléversement dans le seau** (policies `storage.objects`, limite de 50 Mo, types) : le smoke insère les lignes
  `storage.objects` en direct, il ne passe pas par l'API de stockage.
- **Page d'attente de l'admin** : compile, jamais ouverte dans un navigateur (aucun compte super admin de démo).
- Rien n'est vérifié sur un téléphone ; ce lot n'a pas d'écran client.

## Reprendre le smoke

```
node scripts/vip-3d/sync-fingerprint-fixtures.mjs        # après toute modification du JSON des cas
node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-3d-socle.sql 20270110100000_vip_3d_socle.sql
```
`rehearse.mjs` lit le jeton dans `.env.local` à la racine du dépôt (dans un worktree : un lien vers celui du dépôt
principal). Régénérer les valeurs attendues du JSON : elles viennent du miroir TypeScript (`planGeometryCanonical`,
`planGeometryFingerprint`), puis la base les confirme par le smoke.

## Pour les lots suivants (contrats posés)

- **Lot A (client)** : `useEventVip3d(eventId)` rend `{ vip3d }` ; `null` = parcours 2D d'aujourd'hui (pas de paquet,
  interrupteur éteint, panne). `vip3d.plan_tables` donne, par table du paquet, `id`, `zone_id`, `pack_id`, `capacity`,
  `max_extra`, `blocked`, et `number` seulement si `client_picks`. États : `table3dStates`, `zoneStates`,
  `siblingTables`, `splitAvailability` (`tableStates.ts`). Fichiers : `packageFileUrl`. Paiement : `tableCheckoutHref`.
  Partage : `tableShareHref`, `readSharedTable`, `resolveSharedTable`. Une soirée en mode `basic` n'a jamais la 3D (E11).
- **Lot B (infos)** : `readTableCheckoutParams(search)` → `{ zoneId, guests, tableId, from3d }`.
- **Lot C (console)** : `fetchVip3dState`, `requestVip3d`, `cancelVip3dRequest`, `setVip3dVisible`, `reactivateVip3d`,
  `fetchVip3dPlanImpact` (à appeler AVANT `vip_save_floor_plan` et « Appliquer un plan enregistré »), `useVip3dVisible()`.
  Organisateur : `vip_3d_state(NULL, orga, soirée)` pour le plan d'une soirée ; sans soirée, `packages` liste ses salles.
  Codes d'erreur : `vip3dErrorCode` (`errors.ts`).
- **Lot D (admin)** : `fetchAdminVip3dList`, `fetchAdminVip3dRequest` (porte `plan_snapshot` pour l'export),
  `setAdminVip3dRequest` (`start` = accepter, `refuse`, `note`), puis : tirer un id de paquet, téléverser dans
  `vip-3d/<packageStoragePrefix(...)>`, `manifestToTableIds`, `registerAdminVip3dPackage` (rapport `checks`),
  `activateAdminVip3dPackage`, `disableAdminVip3dPackage`. Pré-contrôle à l'écran : `readManifest`, `checkManifest`.
  Il n'existe PAS de RPC pour allumer `app_settings.vip_3d_enabled` : à ajouter au lot D ou Z (ou
  `admin_set_platform_switch` si elle convient).
- **Lot E (démo)** : le plan de `womber` est déjà la salle Casanova (9 tables, ids `ca5a0000-…`). Le fichier de scène
  doit porter `plan_fingerprint` = empreinte du plan vivant.
- **Lot F (mesure)** : ajouter `plan3d` à la liste blanche de `track_event_funnel` (depuis la définition vivante).
- **Lot G (aide)** : ajouter `vip_3d_state`, `vip_3d_plan_impact` à la réflexion sur l'aperçu démo si un écran en lecture
  seule les appelle.

## Choix pris (à relire par la directrice)

- Empreinte = sha256 d'un texte canonique (`vip-geo-1`, une ligne par table / mur / élément, triées). Positions et
  tailles arrondies à l'unité, rotation au degré, valeurs bornées à ± 1 000 000. L'id d'un mur ou d'un élément ne compte
  pas (souvent un rang) ; une table sans id uuid est ignorée, comme dans `toPlanV2`.
- Écart : un élément du même type retiré ici et ajouté là est rendu « déplacé » ; les murs ne sont que comptés.
- `get_event_vip_3d` rend NULL pour une soirée en mode `basic`, annulée, inactive, sans tables ouvertes, ou coupée.
- Le navigateur convertit les numéros en ids ; la base ne reçoit que des ids et contrôle. Elle lit elle-même le seau
  (`storage.objects`) pour les fichiers présents et les poids.
- Dossier d'un paquet : `v-<club>/<paquet>/` ou `o-<organisateur>/<paquet>/`.
- Seau public SANS policy de lecture pour les visiteurs : un fichier se lit par son adresse, la liste n'est pas publique.
- Un index de plus que le plan : un seul paquet `active` par club.
- Activer un paquet d'organisateur lève les coupures de ses soirées dont le plan est celui du nouveau paquet.
- Rejouer la même coupure (même paquet, même nouveau plan) ne renvoie pas d'alerte : même `dedup_key`. Conséquence : un
  club qui refait exactement le même déplacement des semaines plus tard ne déclenche pas de seconde alerte.
- Une demande n'alerte pas Paul quand le plan change PENDANT la fabrication (pas de 3D à couper) : la fiche de la
  demande montre l'écart (`changed_since_request`).
- Les comptes démo notifient l'admin comme les autres (le parcours de la démo doit montrer la notification).
- Aucune fonction existante modifiée ; un seul fichier existant de la base touché : un déclencheur AFTER ajouté à
  `venue_floor_plans`, une colonne ajoutée à `app_settings`.
- `node_modules` et `.env.local` du worktree sont des liens vers ceux du dépôt principal (ignorés par git).

## Mots à valider (textes provisoires)

| Où | Texte provisoire |
|---|---|
| Notification au pro, refus (Q5) | « [à valider] » (titre et message) |
| Notification au pro, 3D en ligne | « Votre plan 3D est en ligne » / « Vos clients peuvent maintenant visiter la salle et choisir leur table en 3D. » |
| Notification au pro, coupure (club) | « Votre plan 3D est désactivé » / « Votre plan 2D a changé : vos clients voient le plan 2D jusqu'à la mise à jour de la 3D. » |
| Notification au pro, coupure (soirée d'organisateur) | « Votre plan 3D est désactivé pour cette soirée » / « Le plan 2D de la soirée a changé : vos clients voient le plan 2D. » |
| Alerte admin, demande | « Demande de plan 3D : <nom> » |
| Alerte admin, coupure | « Plan 3D coupé : <nom> » |
| Libellés de type (`notif.type.*`, FR) | « Demande de plan 3D », « Plan 3D coupé », « Plan 3D en ligne », « Plan 3D désactivé », refus : « [à valider] » |
| Menu de l'admin | « Plans 3D » (EN « 3D plans », ES « Planos 3D ») |
| Page d'attente de l'admin | « Quels plans 3D sont demandés, et lesquels sont en ligne ? » / « Cette page est en construction » |
| Clé provisoire (Q5) | `vip.plan3d.refused.TODO` = « [à valider] » |

## Demandes de Paul après le lot (13/12, transmises au CTO)

1. **« Ça doit être en ligne partout, et aussi sur l'app »** : seul le socle existe (aucun écran). Rien appliqué ni
   poussé par ce lot. Il faut les lots A à G puis Z, la migration appliquée, les deux interrupteurs allumés ensemble,
   le front déployé et un OTA. Il manque une RPC pour allumer `app_settings.vip_3d_enabled`.
2. **Plan 3D Casanova sur les comptes organisateur OUI.JADORE** (`9edb87cd-b447-412c-90c7-782d666caecf`) **et Amoris**
   (`06ce47f8-66a5-42d5-a7bf-56253619ff96`) : Paul y organise une soirée au Casanova ; le club ouvrira son compte plus
   tard. Pas fait (tables absentes en prod, paquet Casanova pas encore au format v1, comptes réels). Aucun des deux n'a
   de soirée à venir ni de plan enregistré. Recette : plan 2D Casanova en plan enregistré chez chaque organisateur
   (même géométrie que `womber`), un paquet par organisateur sous `o-<organisateur>/<paquet>/`,
   `admin_vip_3d_register_package(…, p_organizer_user_id, p_saved_plan_id)`, `admin_vip_3d_activate`, puis à chaque
   soirée : appliquer le plan enregistré, mode « le client choisit sa table ». Hors démo : visible seulement quand
   l'interrupteur serveur est allumé. À ajouter au lot E ou à un lot à part.

## Suite du 14/12 : notifications du pro en français, anglais, espagnol (demande de Paul, par le CTO)

Le socle `20270110100000` est appliqué en prod depuis le 14/12 (par le CTO) : il ne se modifie plus.

- **Migration de suite** : `supabase/migrations/20270111100000_vip_3d_notifications_i18n.sql` (horodatage libre sur
  `origin/main` et en base, dernière appliquée : `20270110100000`). NON appliquée.
- **Mécanisme, celui du projet** : la langue du PROFIL du destinataire (`profiles.preferred_language`, par
  `_pro_notif_lang`, déjà en base : récap de la veille, e-mail de vente non livré), français par défaut ; le texte est
  écrit dans la ligne à l'émission. Destinataire : le propriétaire du club, ou l'organisateur.
- **Une seule fonction existante change** : `_vip_3d_notify_pro` (aide interne du socle, même signature). Elle choisit
  titre et message d'après le type, par la nouvelle `_vip_3d_notify_text(type, langue)`. Les trois appelants
  (déclencheur de coupure, activation, refus) ne sont pas réécrits.
- **Refus d'une demande** : « [à valider] » dans les trois langues (mot non validé par Paul, Q5).
- **Admin** : rien à changer. Les titres des alertes restent en français comme les autres alertes plateforme ; les
  libellés par type (`notif.type.admin_vip_3d_request`, `…_cut`, et les trois du pro) sont en EN / FR / ES depuis le lot.
- **Smoke** : `scripts/demo/smoke-vip-3d-notifications.sql` (vrais émetteurs : activation, coupure par le déclencheur
  pour un club puis pour une soirée d'organisateur, refus ; club en anglais, organisateur en espagnol, puis français
  par défaut).

Prouvé (base au calme, transactions annulées, rien resté en base : relu) :
- migration + smoke des notifications → `SMOKE_OK vip-3d-notifications : en ligne : club EN, organisateur ES ; refus :
  repère provisoire · coupure : club EN, soirée d'organisateur ES, 2 alertes admin inchangées · français par défaut` ;
- migration + smoke du socle rejoué → `SMOKE_OK` (aucune régression).

Non prouvé : une notification déjà émise ne change pas de langue (le texte est figé à l'émission, comme partout) ; le
rendu dans la cloche de la Console n'a pas été ouvert dans un navigateur.

Mots à valider en plus (anglais et espagnol, tutoiement en espagnol comme les autres notifications) :

| Notification | EN | ES |
|---|---|---|
| En ligne | « Your 3D floor plan is live » / « Your customers can now tour the room and pick their table in 3D. » | « Tu plano 3D ya está en línea » / « Tus clientes ya pueden visitar la sala y elegir su mesa en 3D. » |
| Désactivé (club) | « Your 3D floor plan is switched off » / « Your 2D floor plan changed: your customers see the 2D plan until the 3D is updated. » | « Tu plano 3D está desactivado » / « Tu plano 2D ha cambiado: tus clientes ven el plano 2D hasta que se actualice el 3D. » |
| Désactivé pour cette soirée | « Your 3D floor plan is switched off for this event » / « The event's 2D floor plan changed: your customers see the 2D plan. » | « Tu plano 3D está desactivado para este evento » / « El plano 2D del evento ha cambiado: tus clientes ven el plano 2D. » |

## Lot F, mesure (15/12)

Branche fusionnée d'abord avec `claude/resa-3d-mise-en-place-fc3ff6` (9fe87211, lots A à E et G).

**Migration** : `supabase/migrations/20270114100000_vip_3d_measure.sql`, NON appliquée. Le nom demandé
(`20270113100000`) est pris : `20270113100000_vip_commitment_readers.sql` est sur `origin/main` et en base. Dernière
migration lue en base : `20270113100000` (`20270112100000`, l'interrupteur du lot D, y est aussi).

Fait :
1. **`track_event_funnel`** repris de la définition VIVANTE (15/12) : une seule ligne change, la liste blanche des
   ouvertures accepte `plan3d`. Droits reposés à l'identique (anon, authenticated, service_role).
2. **`vip_3d_stats(club, organisateur)`**, neuve, mêmes droits que `vip_3d_state` (`_vip_3d_gate`), lecture seule, sans
   table temporaire. Portée du pro, depuis l'activation de son paquet. Rend, en VISITES :
   - `opened` : visites qui ont ouvert la salle en 3D ;
   - `chosen` : parmi elles, celles qui ont ensuite choisi une table ou une formule (étape `selected`, pilier tables) ;
   - `reserved` : réservations de table payées ou confirmées nées d'une de ces visites ;
   - `events`, `last_opened_at`, `since`.
   **Ce que le serveur garde de `from=3d` : rien** (ni `create-table-checkout` ni `table_reservations` ne le lisent).
   La seule trace est la visite : `table_reservations.tracking_funnel_sid`, posé par le paiement depuis toujours. Le
   chemin d'argent n'est pas touché. Aucun montant n'est rendu.
   Aperçus exclus sans rien ajouter : le navigateur n'écrit pas dans le tunnel sur une surface pro
   (`mirrorFunnelEvent` : Console, admin, accès assisté).
   Appel typé : `fetchVip3dStats`, `vip3dStatsKey` (`api.ts`), type `Vip3dStats` (`types.ts`). L'écran est au lot C.
3. **`vip_3d_reactivate`** repris de la définition vivante : une réactivation réussie annule la demande de mise à jour
   OUVERTE créée après la coupure (club : après `disabled_at` du paquet ; organisateur : après la coupure de la
   soirée). Une demande plus ancienne ou une première demande n'est pas touchée. La réponse dit combien
   (`cancelled_requests`, typé facultatif dans `reactivateVip3d`).
4. **Analyses › Trafic** : oui, `plan3d` y a sa place (« ce que la page voit » : line-up, plan, vidéo, et la salle en
   3D). Non fait : `tix_ana_visits__core` fait 605 lignes. Voir « Reste à faire ».

Prouvé (base au calme avant chaque essai, transactions annulées, base relue après : aucune fonction neuve, aucune
ligne de migration, aucune ligne de tunnel du smoke, paquet démo toujours actif) :
- migration + `scripts/demo/smoke-vip-3d-measure.sql` → `SMOKE_OK vip-3d-measure : tunnel : plan3d accepté une fois,
  ref inconnue refusée · lecture : 3 visites, 1 table choisie, 1 réservation, 2 soirées, rien d'avant l'activation,
  droits · réactivation : demande née de la coupure annulée, demande plus ancienne gardée` ;
- migration + smoke du socle → `SMOKE_OK` ; migration + smoke des notifications → `SMOKE_OK` (pas de régression) ;
- `npx vitest run src/vip src/lib/__tests__/eventFunnel.test.ts` : 288 tests verts (un test ajouté : `vip_3d_opened`
  → ouverture `plan3d`) ; `npm run lint` : 0 erreur ; `npm run build` : vert.

Non prouvé :
- une vraie ouverture de la 3D depuis un navigateur qui arrive dans `vip_3d_stats` (la migration n'est pas appliquée :
  aujourd'hui la base ignore encore `plan3d`) ;
- la réactivation côté organisateur avec une demande à annuler (le smoke joue le club ; la branche organisateur suit
  la même règle mais n'a pas son cas) ;
- l'aperçu « Voir comme un client » : exclu par la règle du navigateur (surface pro), pas par un essai.

Limites à connaître :
- `chosen` compte une visite qui a ouvert la 3D PUIS choisi une table, que le choix ait été fait dans la 3D ou sur la
  page ensuite : le tunnel ne distingue pas les deux (PostHog, lui, a `vip_3d_table_chosen`).
- Sans accord de mesure d'audience, une visite n'écrit pas dans le tunnel : les chiffres sont un plancher.
- Rien n'est compté avant l'application de la migration (les ouvertures d'ici là sont perdues).

Reste à faire :
- Appliquer `20270114100000` (CTO, sur le oui de Paul). Le schéma visible par l'API change (une fonction neuve) :
  recharger PostgREST après.
- Lot C : afficher `fetchVip3dStats` dans l'onglet 3D (mots à valider par Paul).
- Analyses › Trafic : ajouter `plan3d` à `tix_ana_visits__core` par REMPLACEMENT CIBLÉ sur la définition vivante
  (jamais recopiée) : un `bool_or(step = 'opened' AND ref_id = 'plan3d') AS o_plan3d` (ligne ~271), son
  `count(*) FILTER (WHERE o_plan3d)` (ligne ~281), la clé `'plan3d'` et la somme `measured` (lignes ~475-476), puis le
  libellé ×3 dans l'écran Trafic. À faire par la session des Analyses.
- Cas organisateur de la réactivation à ajouter au smoke quand un paquet d'organisateur existera en démo.
