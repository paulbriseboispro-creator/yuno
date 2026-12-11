# vip-socle — le socle de la refonte Tables VIP (journal, 09/12/2026)

Branche `claude/vip-socle-fa0aa9`, partie de `vip/refonte-base` (qui porte S1, portée SOIRÉE du serveur VIP, non
appliquée). **Rien n'est appliqué, déployé, poussé ni fusionné.**

## Contrat (écrit AVANT le schéma)

### Ce que j'ai lu dans la prod (lecture seule, 09/12)

- Une TABLE n'est pas une ligne SQL : c'est une entrée de `venue_floor_plans.layout.tables[]` (id uuid en texte),
  désignée par `table_reservations.assigned_table_id` / `requested_table_id`. `vip_tables` est une ancienne table,
  plus lue par la réservation. Un plan existe au niveau club (`venue_id`, `event_id` NULL) ou propre à une soirée
  (`event_id`) ; il n'y a que 5 plans en prod.
- Le layout v1 = `{tables, zoneAreas, bgOffset, bgScale, showTableLabels}` ; une table v1 =
  `{id, name, x, y, width, height, capacity, maxExtraPersons, extraPersonPrice, zoneId, zoneName, zoneColor, packId?,
  packName?, shape (rectangle|circle|diamond|star), color, borderRadius, fillOpacity, rotation?}`. Aucun mur ni
  élément aujourd'hui.
- Les tarifs par soirée existent déjà côté argent : `event_table_settings.custom_prices` `[{packId, customPrice}]`,
  lu par `create-table-checkout`. Acompte = `table_packs.deposit` (0 = tout en ligne), règlement sur place =
  `table_packs.payment_mode = 'on_site'`.
- `vip_table_orders.status` ∈ `preorder | pending | confirmed | preparing | served | cancelled`, **aucune commande
  en prod** (0 ligne). `vip_service_requests (id, kind, result uuid)` = journal d'idempotence des RPC actuelles.
- La disponibilité d'une table (client et checkout) = `get_event_table_availability` + `reserve_table_slot`
  (verrou consultatif `event:table`) ; la carte client = `get_table_menu` (`_table_menu_scope`).
- `staff_briefs` (consigne du soir, club seulement), réglages club `vip_menu_visibility`, `vip_preorder_enabled`.

### 1. La catégorie = une zone + SA formule par défaut (aucune migration de données)

- **Catégorie** = une ligne `table_zones` (nom, couleur, position) + une formule `table_packs` de cette zone marquée
  `is_category_default = true` (au plus une par zone : index unique partiel). Places = `base_capacity`, prix
  (minimum de consommation) = `base_price` ET `minimum_spend` (les deux écrits égaux par la RPC), acompte =
  `deposit` (fixe ; 0 = « Tout en ligne »), mode = `payment_mode` (`online` | `on_site` = « Règle au club »).
- **Rien n'est réécrit en base** pour les comptes existants : la lecture `vip_categories(club | soirée)` prend la
  formule marquée, sinon la PREMIÈRE formule active de la zone (position, puis date). Le marquage n'est posé que
  quand le pro enregistre la catégorie depuis « Tables et tarifs » (`vip_save_category`).
- **Plusieurs formules dans une zone** : rien ne se perd. La catégorie montre la formule par défaut ; les autres
  sont rendues dans `packs[]` de la même catégorie avec `is_default = false` (mode avancé de « Tables et tarifs »),
  et le checkout continue de les vendre telles quelles. `vip_categories` dit `advanced = true` sur une telle zone.
- Écriture : `vip_save_category` écrit zone + formule par défaut dans UNE transaction ; `vip_delete_category`
  désactive (jamais un DELETE si une réservation la tient : `is_active = false` sur la formule, la zone reste).
- Tarif d'une soirée (« Prix de la soirée : +50 % ») = `event_table_settings.custom_prices` existant, écrit par
  `vip_set_event_rates` (pourcentage OU prix par catégorie → un prix par formule par défaut). Zéro changement dans
  le checkout.
- Portées : club (`venue_id`) ; organisateur sans club ou soirée d'organisateur = `event_id` (zones / formules
  event-scopées, règle de `CLAUDE.md`) ; manager = club, droits `tables`. Les droits d'écriture sont ceux des
  policies existantes de `table_zones` / `table_packs` (club : propriétaire / manager tables ; soirée :
  `can_manage_event_tables`).

### 2. Le plan 2D v2 (même JSON, champs ajoutés, aucun lecteur cassé)

`layout.version = 2` ajoute, sans retirer un seul champ v1 :

```ts
{ version: 2,
  canvas: { width: 600, height: 400 },            // repère v1 conservé ; un plan v1 vaut 600 × 400
  walls:    [{ id, points: [[x,y], …] (≥ 2), thickness? (px, défaut 3) }],
  elements: [{ id, kind: 'bar'|'dj'|'stage'|'entrance'|'wc'|'stairs'|'cloakroom'|'custom', label?, x, y, width,
               height, rotation (degrés libres) }],
  labels:   [{ id, text, x, y, rotation?, size? }],
  background: { opacity?: 0..1, visible?: boolean },  // l'image reste background_image_url + bgOffset / bgScale
  tables:   [{ …tous les champs v1…, number?: string (« 12 », « U1 » ; défaut = name),
               shape: v1 + 'round' | 'square' (round ≡ circle, square ≡ rectangle pour les lecteurs v1),
               rotation?: degrés libres, blocked?: boolean, blockedReason?: string }],
  zoneAreas: [...v1] }
```

- **Conversion v1 → v2** : pure, côté front (`src/vip/lib/plan.ts`, `toPlanV2`, testée) ; ne touche rien en base tant
  que le pro n'enregistre pas. Un plan v2 reste lisible par le checkout, le choix de table client et l'éditeur
  actuel : ils ne lisent que `tables[]` (id, x, y, width, height, zoneId, packId, shape, capacity).
- `blocked` dans le plan = table hors service PERMANENTE (jamais vendue). Bloquer pour UNE soirée (« pour la
  maison ») = ligne `vip_table_blocks (soirée, table, motif)`. Les deux sont refusés à la vente : trigger
  `trg_vip_block_sale` sur `table_reservations` (INSERT d'une demande de table bloquée = refus, même message que
  « table déjà prise ») et lignes `status = 'blocked'` ajoutées à `get_event_table_availability` (le plan client les
  grise sans compter de place dans la zone). Le personnel peut toujours PLACER quelqu'un sur une table bloquée
  (l'écran le dit en double validation) : le placement passe par `vip_set_table_placement`, inchangé.
- Plans enregistrés d'un club (« Mes plans enregistrés », « Plan du club · week-end ») : bibliothèque à part,
  `vip_saved_plans` (club OU organisateur, nom, layout, fond) ; appliquer = recopier dans le plan du club ou de la
  soirée (`vip_apply_saved_plan`). Le plan vivant reste UNE ligne par portée : aucun lecteur actuel ne change.
  Les salles VIP d'organisateur (`organizer_vip_rooms`) restent ce qu'elles sont.

### 3. Les états, une seule règle

- **Réservation** (`vipStage`, pur) : `to_place` (payée, aucune table) → `placed` (table, pas entrée) → `arrived`
  (QR scanné ou « arrivé » à la main, pas installée) → `seated` (`vip_status = 'active'`) → `done`
  (`finished`) ; `cancelled` (statut `refunded | cancelled`) ; `no_show`.
- **Table du plan** (`tableState`, pur) : `free` (contour couleur de catégorie) · `reserved` (blanc) · `arrived`
  (bleu qui pulse) · `seated` (vert) · `blocked` (hachuré) ; pastille rouge = commande à relire, appel ou
  addition ouverts.
- **Commande** : les valeurs en base ne changent pas, une valeur s'ajoute. `preorder` = précommande ; `pending` =
  à relire ; `confirmed` / `preparing` = à livrer ; `served` = livrée ; `refused` (NOUVEAU) = refusée ; `cancelled`
  = annulée. Colonne `source` ajoutée : `client_qr | server | preorder | console` (NULL = ancienne ligne, lue
  `server`). `vip_create_table_order` et `vip_serve_*` restent appelables tels quels.

### 4. QR de table et code à 3 chiffres

- `vip_table_qr_codes` : un jeton fixe par (club, table) ou (soirée, table) ; imprimé une fois ; `vip_table_qr_ensure`
  le crée, la page publique est `/q/<jeton>` (session `vip-qr-client`).
- `vip_table_sessions` : ouverte par l'INSTALLATION (`vip_install_table`), code à 3 chiffres tiré au hasard
  (stocké haché + en clair pour le seul personnel), morte à la libération (`vip_finish_table`) ou au
  renouvellement (`vip_regenerate_table_code`). 3 erreurs d'un même appareil bloquent cet appareil ; 12 erreurs
  sur la table ferment le code (le serveur le renouvelle).
- RPC ANONYMES (les seules du chantier, `anon` + `authenticated`) : `vip_qr_open`, `vip_qr_verify_code`,
  `vip_qr_order`, `vip_qr_request` (appel / addition), `vip_qr_status`. Prénom seul ; jamais un montant cumulé
  au-delà du crédit : `vip_qr_status` rend `included_left > 0` ou `null`, rien d'autre.

### 5. Gestes du serveur : une RPC atomique et rejouable chacun

`p_request_id` obligatoire, journal `vip_gestures` (même id = même réponse, rien n'est fait deux fois). Porte :
`can_run_vip_service(uid, club de la zone ou de la soirée)` OU `_is_event_org_vip_staff(uid, soirée)` OU
`can_manage_event_vip_tables(uid, soirée)` (helper `_vip_can_serve`). Refus en accès assisté pour ce qui touche
l'argent (aucun geste ici ne débite). Chaque geste écrit une ligne `vip_activity` (fil de la soirée).

### 6. Fil d'activité, appels, lectures agrégées

`vip_activity` (soirée, acteur, type, cible, texte court), écrit par les RPC et par un trigger « arrivée à la
porte » ; temps réel. `vip_table_requests` (appel / addition, ouvert → pris en charge → fait). Lectures :
`vip_overview` (Vue d'ensemble), `vip_tonight` (Ce soir), `vip_categories`, `vip_menu_admin` (carte + « commandée
ce mois »). Montants = règles de `fees.ts` (acompte encaissé = payé en ligne, reste = à régler au club), rendus
seulement à qui voit l'argent.

---

## Compte rendu du socle (09/12)

**Aucun écart avec ce que Paul a validé à l'écran, rien d'infaisable trouvé.** Deux points à arbitrer plus bas
(décisions D-S1 à D-S8), aucun ne bloque une session.

### Ce qui est fait, commité sur `claude/vip-socle-fa0aa9` (rien d'appliqué, rien de poussé)

- Migrations (ordre d'application) : `20270102100000_vip_categories_plan.sql`, `20270102110000_vip_service_gestures.sql`,
  `20270102120000_vip_table_qr.sql`, `20270102130000_vip_reads.sql`. Toutes additives : aucune colonne retirée, aucun
  statut retiré (seul `refused` ajouté aux commandes), aucune donnée réécrite.
- Smoke rejouable `scripts/demo/smoke-vip-socle.sql` (bloc DO annulé par `SMOKE_OK`), joué en transaction annulée sur
  la prod AVEC la migration S1 (`20270101100000`) devant : `SMOKE_OK catégories=ok tarifs=ok blocage=ok plan=ok
  qr+carte+vue=ok vente_bloquée=refusée installer+rejeu+commande=ok isolation=ok client_qr=ok
  relire+appel+libérer+walkin=ok fil=15 club=ok`. Le smoke S1 repasse aussi avec les quatre migrations derrière. Prod
  relue après : intacte.
- Front : bibliothèque `src/vip/lib`, composants `src/vip/shared`, section de langue `vip` (chargée à la demande),
  groupe « VIP » dans les trois barres latérales + tuile du tableau de bord manager, six adresses × trois Consoles,
  six coquilles. Tests : `src/vip/lib/__tests__/` (19). `npx vitest run` 2 517 verts, `npm run lint` 0 erreur,
  `npm run build` OK, `tsc -p tsconfig.app.json` propre (vérifié par une sonde d'erreur volontaire).
- Captures (`captures-socle/`, WebP, prises sur le front local branché à la prod avec les comptes démo) : Console
  Club et Console Organisateur, six pages chacune, clair ET sombre, plus le club au téléphone (sombre). Le plan réel
  du club s'affiche (`owner-plan-*`, `organizer-app-plan-*`), le sélecteur de soirée tombe sur la soirée du jour.
  **Console Manager : pas de capture.** La démo n'a AUCUN compte manager : `review@womber.fr` et
  `promo.chloe@womber.fr` ont des lignes `manager_permissions` mais seulement le rôle `client`, et `ManagerRoute`
  exige le rôle `manager` + une session staff ; je n'ai pas ajouté de rôle à la démo. Les pages manager sont les
  mêmes composants que celles du club (seule différence : la barre d'onglets `VipSubNav`, le manager n'ayant pas de
  barre latérale), routes vérifiées par le typage. À capturer par vip-integration avec un compte manager démo.
  Au téléphone, le titre de page est tronqué (« Ce … ») : c'est l'en-tête club existant (`OwnerHeader`, cinq icônes),
  pareil sur toutes les pages club ; à traiter avec l'en-tête, pas dans le socle.

### Ordre de mise en prod proposé

1. Migration S1 `20270101100000_vip_host_event_scope.sql` (portée soirée du serveur).
2. Les quatre migrations du socle, dans l'ordre ci-dessus, en UNE fenêtre (une seule recharge de schéma de l'API).
   Avec `SET lock_timeout = '3s'` : `trg_vip_block_sale` se pose sur `table_reservations` (chemin d'achat).
3. Le front (inoffensif seul : le groupe VIP n'apparaît qu'au super admin et à la démo tant que `VIP_REFONTE_LIVE`
   est faux ; aucune ancienne adresse ne redirige).
4. Aucune fonction edge à redéployer pour le socle (`create-table-checkout` lit déjà `custom_prices` ; la vente d'une
   table bloquée est refusée par la base).

### Prouvé / pas prouvé

Prouvé en transaction annulée : catégories (création, modification, archivage, défaut de zone), tarifs par soirée,
blocage et refus de vente de la table bloquée, enregistrement du plan avec conflit de version, QR (ouverture, code,
commande client, appel, statut), gestes du serveur (installer, rejeu idempotent, commander, accepter, refuser,
livrer, libérer avec garde commandes ouvertes, walk-in), fil d'activité, isolation entre deux soirées, droits club /
organisateur / serveur d'organisateur / anonyme.

Pas prouvé : un vrai paiement de table après la migration (le trigger de blocage ne touche que l'INSERT d'une
réservation qui DEMANDE une table bloquée : à rejouer à 1 € après mise en prod, ce que la session vip-integration
prévoit) ; le temps réel (`vip_activity`, `vip_table_requests` ajoutées à la publication) n'est vérifié qu'en lecture ;
la page client du QR n'existe pas encore (session vip-qr-client).

### Contrat pour les autres sessions

Règles communes : une page ne touche que SON dossier (`src/vip/<page>/`) et SON module de langue
(`src/i18n/locales/vip/modules/<page>.ts`, clés `vip.<page>.*`, triplets [EN, FR, ES]) ; elle commence par retirer
`<VipSoonCard>` de sa coquille ; tout geste important passe par `<VipConfirm>` (feuille au téléphone, fenêtre au
bureau) avec son récapitulatif ; toute écriture passe par `vipGesture(...)` / `vipRpc(...)` (`src/vip/lib/rpc.ts`) avec
un `request_id` tiré UNE fois par geste (rejouable) ; erreurs lues par `parseVipError` (codes : `not_allowed`,
`table_taken`, `table_unknown`, `reservation_not_active`, `order_state`, `orders_open`, `vip_plan_changed`, `network`,
`generic`) ; états, couleurs, tri et « tables qui conviennent » viennent de `states.ts` / `rules.ts`, jamais réécrits ;
le plan s'affiche par `<VipFloorPlan>` (lecture, mode choix `pickFor`, zoom / glisser), jamais un second dessin.
Une règle qui manque se pose dans `src/vip/lib` avec son test, et se signale dans le journal de la session.

Lectures partagées (`src/vip/lib/hooks.ts`) : `useVipScope`, `useVipEvents` / `useVipSelectedEvent` (`?event=`),
`useVipOverview`, `useVipCategories`, `useVipMenuAdmin`, `useVipTonight` (temps réel + relecture 60 s, canal par
instance), `useVipLivePlan`, `useVipZones`, `useVipInvalidate`.

**vip-plan** (`src/vip/plan/`, page Plan de salle) — RPC : `vip_save_floor_plan(venue, event, layout, bg,
expected_updated_at)` (conflit `vip_plan_changed`), `vip_plan_check(layout)` (contrôle avant enregistrement),
`vip_save_saved_plan` / `vip_delete_saved_plan` / `vip_apply_saved_plan` (plans enregistrés), `vip_set_table_block`.
Format : plan v2 (`toPlanV2` / `planToLayout`, `PLAN_LIMITS`), murs, éléments, étiquettes ; un lecteur v1 reste
servi. À réutiliser : `VipFloorPlan` pour l'aperçu, `useVipLivePlan`. Manque : l'ÉDITEUR (glisser, poser, murs),
à écrire dans son dossier ; la coquille montre déjà le plan réel en lecture.

**vip-tarifs-carte** (`src/vip/rates/`, `src/vip/menu/`) — RPC : `vip_categories`, `vip_save_category` (prix =
minimum, `deposit` | `full` | `on_site`, acompte), `vip_archive_category`, `vip_set_event_rates(event, percent,
prices)` (écrit `event_table_settings.custom_prices`, déjà lu par le paiement), `vip_menu_admin`,
`vip_set_menu_settings(venue, event, show_menu, preorder, qr_ordering)`, colonne `vip_menu_items.hidden_from_clients`.
Hooks : `useVipCategories`, `useVipMenuAdmin`. Manque : écrans.

**vip-reservations** (`src/vip/reservations/`) — lecture : `useVipTonight` (réservations de la soirée) ; règles
`sortReservations`, `groupReservations`, `tablesThatFit`, `fitsWell`, `onSiteDue` ; gestes : `vip_install_table`
(place / déplace, ajustement), `vip_mark_arrived`, `vip_mark_no_show`, `vip_open_walkin`. Placement D2/D3
existant (`placement_status`) intouché. Manque : écrans, export (réutiliser `rosterBuilders.ts`).

**vip-ce-soir** (`src/vip/tonight/`, et l'accueil `src/vip/home/`) — lectures `vip_tonight` (réservations,
commandes, appels, sessions, fil, chiffres sous `_vip_sees_money`) et `vip_overview` ; gestes de service ci-dessous ;
`vip_set_host_sections` (secteurs des serveurs). Manque : écrans, consigne du soir (D-S5).

**vip-qr-client** (page publique, hors Console) — RPC anonymes : `vip_qr_open(token)`, `vip_qr_verify_code(token,
code, device, first_name)` (3 erreurs / appareil, 12 / session), `vip_qr_order(client_token, items, first_name,
note)` (statut `pending`, source `client_qr`, 1 / min / appareil, 12 / h), `vip_qr_request(client_token, kind)`,
`vip_qr_status(client_token)` (crédit restant ou null). QR créés par `vip_table_qr_ensure(venue, event)`, un jeton par
table. Commande au QR coupée par défaut (`venues|events.vip_qr_ordering_enabled`). Manque : la page publique,
l'impression des QR. N'est pas le bar : pilier boissons toujours en pause.

**vip-app-serveur** (app Yuno Pro, serveur VIP) — mêmes lectures (`useVipTonight` avec la portée soirée de S1,
`get_my_vip_events`) ; gestes : `vip_install_table`, `vip_take_order`, `vip_accept_order`, `vip_refuse_order`,
`vip_cancel_order`, `vip_deliver_order`, `vip_finish_table` (refuse si commandes ouvertes sauf `force`),
`vip_reopen_table`, `vip_regenerate_table_code`, `vip_update_request`. `VipFloorPlan` et `VipConfirm` sont faits pour
le doigt. Manque : écrans de l'app.

### Décisions pour Paul

- **D-S1** Plan en îlot sombre même en thème clair (comme le globe du Live View) : c'est ce qui est fait ; à confirmer.
- **D-S2** Le staff peut-il installer un groupe sur une table BLOQUÉE ? Aujourd'hui oui (le blocage ne ferme que la
  vente en ligne).
- **D-S3** Blocage par soirée seulement (fait). Un blocage permanent du club n'existe pas.
- **D-S4** QR des soirées d'un organisateur sans club : ses tables changent d'identifiant à chaque application d'une
  salle enregistrée, donc les QR imprimés valent pour UNE soirée. À dire à l'écran ou à changer.
- **D-S5** « Consigne du soir » : réutiliser `staff_briefs` (club seulement aujourd'hui) ou une table VIP propre.
- **D-S6** Montants visibles du serveur : règle actuelle = ceux qui voient déjà l'argent de la soirée
  (`_vip_sees_money`) ; le serveur voit le crédit restant, pas le CA.
- **D-S7** Crédit d'une table = `total_price` de la réservation (minimum dépensé), consommé par les commandes livrées.
- **D-S8** Commande au QR coupée par défaut, à allumer par club ou soirée.

### Pour la session qui allume (`VIP_REFONTE_LIVE`)

Retirer d'abord chaque `<VipSoonCard>` (il renvoie vers l'ancienne page, qui redirigerait vers la nouvelle une fois
l'interrupteur ouvert : boucle). `vipLegacyTarget` est testée ; `VipLegacyRoute` enveloppe déjà les quatre anciennes
routes.

---

## Complément du 09/12 : combiner deux tables (« + Table voisine »)

Demandé par vip-reservations via l'orchestrateur. Migration `20270103100000_vip_extra_tables.sql` (additive, après les
cinq déjà appliquées), smoke `scripts/demo/smoke-vip-extra-tables.sql`. Répété en transaction annulée sur la prod :
`SMOKE_OK serveur=ok conflit=refusé orga=ok vente_voisine=refusée qr=même_code déplacer+retirer+libérer+annuler=ok
fil=5 club=ok` ; les smokes du socle et de S1 repassent derrière. Rien d'appliqué.

**Modèle.** `table_reservations.extra_table_ids text[] NOT NULL DEFAULT '{}'` : les tables voisines tenues en plus de la
table principale (`assigned_table_id`). Une seule garde, le déclencheur `trg_vip_extra_tables` (BEFORE INSERT / UPDATE),
sous le même verrou `événement:table` que la vente, l'ajout manuel et le placement :
- aucune table n'est principale, demandée ou voisine de deux réservations vivantes (vente en ligne, ajout manuel,
  placement, installation, walk-in : les fonctions existantes ne sont pas réécrites, la garde les couvre toutes) ;
- une réservation qui ne vit plus (libérée, absente, refusée, annulée, remboursée) rend ses voisines ;
- déplacer la table principale garde les voisines, sauf celle qui devient la principale (retirée de la liste).
Un client n'écrit jamais `extra_table_ids` en direct (`protect_table_reservation_immutable_fields`) ; le serveur VIP
d'un organisateur passe par la RPC (colonne ajoutée à sa liste blanche).

**La RPC.** `vip_set_extra_table(p_reservation_id uuid, p_table_id text, p_on boolean, p_request_id uuid) → jsonb`
- Mêmes portes que `vip_install_table` (`_can_manage_table_reservation`, serveur compris), rejouable par `p_request_id`
  (gestes `combine` / `uncombine`), fil d'activité `combined` / `uncombined` (table voisine, `detail.main_table_id`,
  `detail.main_label`). `p_on = false` sur une table qui n'est pas voisine : `changed = false`, pas d'erreur.
- Réponse : `{reservation_id, table_id (principale), table_label, extra_table_ids: [id…], extra_tables: [{id, label}…],
  changed: boolean, replayed?: true}`.
- Erreurs (message = code) : `not_allowed` 42501 · `reservation_not_found` P0002 · `reservation_not_active` YU008
  (pas payée / confirmée, ou finie / absente / refusée) · `table_required` 22023 (pas encore de table principale) ·
  `table_is_main` 22023 · `table_unknown` YU009 (pas un id du plan de la soirée) · `table_taken` YU007 (tenue par un
  autre groupe : principale, demandée ou voisine) · `request_id_required` / `request_id_reused` 22023 ·
  `invalid_action` 22023 (`p_on` NULL).
- Front : `vipGestures.setExtraTable(reservationId, tableId, on, requestId?)` → `VipCombineResult` ; message par
  `vip.err.<code>` (`table_is_main` ajouté).

**Ce qui la lit.** `get_event_table_availability` rend une ligne par voisine (`assigned_table_id` = la voisine,
`placement_status = 'combined'`, `zone_id` / `pack_id` NULL pour ne pas compter une place de plus dans la catégorie) :
la page de soirée et le paiement la voient prise sans changement de front. `vip_set_table_block` refuse de bloquer une
voisine (`vip_table_held`). `_vip_event_figures` compte les voisines dans `tables_taken` (donc `vip_tonight` et
`vip_overview`). `vip_tonight.reservations[].extra_table_ids`. **QR d'une table voisine : il ouvre la session de la table
principale, donc le même code à 3 chiffres** (`_vip_qr_resolve`) ; une table libre n'ouvre rien.

**Front partagé.** `VipReservation.extra_table_ids?` ; `reservationAtTable` / `tableState` : une voisine est dans l'état
de sa réservation ; `isExtraTableOf(tableId, r)` ; `neighborTables(r, tables, ctx, {limit})` (tables libres les plus
proches de la principale, `adjacent` d'abord) ; `VipFloorPlan` trace le trait principale → voisine (couleur de l'état,
sous les tables) et n'écrit le nom que sous la principale. Tests dans `src/vip/lib/__tests__/socle.test.ts`.

**Pour les sessions.** vip-reservations : bouton « + Table voisine » = `neighborTables` puis `setExtraTable` derrière
`VipConfirm`. vip-ce-soir et vip-app-serveur : rien à faire pour l'affichage (états et trait suivent), « Séparer » =
`setExtraTable(…, false)`. Rappel : une voisine se sépare toute seule quand la table est libérée.

---

## Correctif : la règle D3 sur un plan à catégories (09/12)

Constat de vip-reservations sur la démo : déplacer une réservation vers une autre catégorie avec « différence à régler
au club » réussissait sans rien enregistrer (`placement_adjustment` NULL), parce que `vip_set_table_placement`
n'exigeait l'ajustement que pour une table du plan liée à une AUTRE formule (`packId`). Les tables du nouveau plan
(numéro + catégorie) et celles du club démo n'ont qu'un `zoneId`.

Migration `20270104100000_vip_placement_category_d3.sql` (patch ciblé de la définition vivante, non appliquée) : table
sans `packId` dont la catégorie diffère de celle de la réservation = changement de formule (formule cible :
`_vip_zone_default_pack`), `p_adjustment` exigé comme avant (`formula_change_requires_adjustment`, YU005 ;
`'upgrade_free'` | `'pay_on_site'` + montant), mêmes colonnes écrites, donc même écran et même e-mail
(`send-vip-confirmation`). Même catégorie, ou table sans catégorie : libre. Table avec `packId` : inchangé.
`vip_install_table` passe par cette fonction (couvert) ; `vip_open_walkin` crée une réservation dans la catégorie
choisie, ce n'est pas un déplacement. **Sens du prix** : D3 ne distingue pas (« vers une autre : le pro choisit »),
donc vers une catégorie moins chère le choix est aussi demandé (« surclassement offert » sans montant). Si Paul veut
laisser libre la descente, il faudra comparer les prix des formules : décision à prendre.

Smoke `scripts/demo/smoke-vip-placement-d3.sql`, joué SANS la migration (il échoue : « autre catégorie sans ajustement
acceptée », le trou est réel) puis AVEC : `SMOKE_OK même_catégorie=libre autre_catégorie_sans_choix=refusé(YU005)
différence_200=enregistrée offert=enregistré retour=libre packId=inchangé`. Les smokes de S1, du socle et des tables
voisines repassent derrière (trois corrigés pour la démo d'aujourd'hui : plan déjà posé sur Rooftop Session, jauge de
zone pleine, et le client du club installé désormais sur une table de SA catégorie).

**Effet pour les écrans** : un déplacement vers une autre catégorie qui passait en silence rend maintenant YU005 ;
l'écran doit proposer le choix (offert / différence) puis rappeler la RPC avec `p_adjustment`. Message existant :
`vip.err.formula_change_requires_adjustment`.

### Même migration : l'ajout à l'avance naît en attente

`create_manual_table_reservation` pose `vip_status = 'active'` : un client ajouté pour plus tard apparaissait « installé »,
sans bouton Placer ni code. **Choix : une RPC neuve, pas de changement de l'existante.** Ses appelants actuels (ancienne
Console `ManualReservationDialog` via `src/lib/vipTableApi.ts`, ancienne app hôte `useVipNight`, et `vip_open_walkin`)
gardent exactement leur comportement ; aucune surcharge ambiguë.

`vip_add_reservation(p_event_id uuid, p_full_name text, p_guest_count integer, p_request_id uuid, p_zone_id uuid DEFAULT
NULL, p_table_id text DEFAULT NULL, p_phone text DEFAULT NULL, p_email text DEFAULT NULL, p_pack_id uuid DEFAULT NULL,
p_total_price numeric DEFAULT 0, p_minimum_spend numeric DEFAULT 0, p_remarks text DEFAULT NULL, p_send_confirmation
boolean DEFAULT false) → jsonb`
- Appelle `create_manual_table_reservation` (mêmes droits, catégorie, formule, jauge, table libre, tables voisines
  comprises), puis remet `vip_status = 'waiting'` : placée si `p_table_id`, à placer sinon. Catégorie = `p_zone_id`,
  sinon celle de la table sur le plan. Rejouable (`p_request_id`, geste `add`), fil d'activité `added`. « Installée »
  seulement par `vip_install_table` (qui crée le code).
- Réponse : `{reservation_id, table_id | null, table_label | null, zone_id, vip_status: 'waiting', placement_status
  ('approved' avec table, 'none' sans), reference_code, replayed?}`.
- Erreurs : celles de `create_manual_table_reservation` (`not authenticated` / `forbidden` 42501, `zone not found`
  P0002, `guest_count_out_of_range:1:50` YU011, `email_required` 22023, zone pleine 23514 en texte, `table_not_found`
  23503, « Cette table est déjà prise. » 23505, `pack_not_in_event` / `pack_not_in_zone` 22023), plus `table_unknown`
  YU009 (id illisible, ou ni catégorie ni table), `vip_add_invalid:name` 22023 (nom vide ou > 120), `request_id_*` 22023.
- L'e-mail de confirmation reste à envoyer par le front (`send-vip-confirmation`), comme l'ancienne Console.
- Front : `vipGestures.addReservation({eventId, fullName, guestCount, zoneId?, tableId?, phone?, email?, packId?,
  totalPrice?, minimumSpend?, remarks?, sendConfirmation?}, requestId?)` → `VipAddResult` ; messages
  `vip.err.vip_add_invalid`, `vip.err.email_required`.

Smoke (même fichier) : `SMOKE_OK … ajout=en_attente(placé|à_placer) rejeu=ok installer_ensuite=code
ancienne_fonction=inchangée`. Vérifié : `npx vitest run src/vip` (22) et eslint des fichiers touchés ; pas de build ni de
suite complète (une autre session tourne).

---

## Troisième passe (demandes de vip-app-serveur et vip-reservations, 09/12)

Migration `20270105100000_vip_service_pass3.sql` (additive, patchs ciblés des définitions vivantes, NON appliquée),
smoke `scripts/demo/smoke-vip-pass3.sql` : `SMOKE_OK engagement=500(300+200) moments=créer+rejouer+modifier
push=moment+attente+appel+addition(sans_rafale, clés_éteintes) moment_vu=ok encaisser=table(300)+comptoir(500,card)+rejeu+refus
numéros=doublon_refusé(code)+lecture_ok`. Les smokes de S1, du socle, des tables voisines et de D3 repassent derrière
(celui du socle corrigé : son code de table à 3 chiffres tiré au hasard pouvait valoir « 120 », le prix du champagne de
test, échec aléatoire préexistant). Vérifié : `npx vitest run src/vip`, `tsc`, eslint, `deno check send-push-notification`,
`npm run build`.

**1. Engagement.** `vip_tonight.reservations[]` rend `placement_adjustment_amount` et `commitment` = `total_price` +
différence à régler sur place (`placement_adjustment = 'pay_on_site'`) ; un surclassement offert n'ajoute rien. Même
règle que `tableMoney` de l'app. Type : `VipReservation.commitment?`, `placement_adjustment_amount?`.

**2. Moments.** `vip_save_moment(p_reservation_id uuid, p_kind text, p_scheduled_at timestamptz, p_request_id uuid,
p_label text DEFAULT NULL, p_moment_id uuid DEFAULT NULL) → jsonb` (créer si `p_moment_id` NULL, sinon modifier un
moment `scheduled`) ; `vip_set_moment_status(p_moment_id uuid, p_status text, p_request_id uuid) → jsonb` (`done` =
« vu », `cancelled`, `scheduled` le rouvre ; même statut = sans effet). Réponse : `{id, reservation_id, event_id, kind,
label, scheduled_at, status, created_at, done_at, replayed?}`. Portes = `_vip_lock_reservation` (serveur compris),
réservation vivante. Erreurs : `vip_moment_invalid:kind|time|status` 22023, `vip_moment_state:<statut>` YU010,
`vip_moment_not_found` P0002, `reservation_not_active` YU008, `not_allowed` 42501, `request_id_*`. Fil : `moment_planned`,
`moment_updated`, `moment_done`, `moment_cancelled`. `vip_tonight.moments[]` (prévus et faits). Front :
`vipGestures.saveMoment(reservationId, kind, scheduledAt, label?, momentId?, requestId?)`,
`vipGestures.setMomentStatus(momentId, status, requestId?)` → `VipMoment`. L'app peut cesser d'écrire
`vip_service_moments` en direct.

**3. Encaisser.** Un seul grand livre, `vip_consumptions` : une vente au comptoir VIP est une ligne SANS réservation
(`table_reservation_id` NULL, `event_id` posé, `source = 'counter'`) ; colonne `payment_method` (`cash` | `card` |
`other`, NULL = réglé avec la table). `vip_record_sale(p_event_id uuid, p_request_id uuid, p_reservation_id uuid DEFAULT
NULL, p_items jsonb DEFAULT '[]', p_free_amount numeric DEFAULT NULL, p_free_label text DEFAULT NULL, p_payment_method text
DEFAULT NULL, p_note text DEFAULT NULL) → {reservation_id | null, counter, lines, total, payment_method, replayed?}`.
À une table : les articles passent par `vip_serve_items` (inchangé, même format : carte, boutons rapides, mixers), plus
une ligne à montant libre. Au comptoir : articles de la carte de la soirée (bouteilles cachées aux clients comprises) et /
ou montant libre ; portes = gère les tables de la soirée, ou service VIP du club, ou serveur VIP de l'organisateur.
Erreurs : `vip_sale_empty`, `vip_sale_invalid:items|amount|method` 22023, `menu item unavailable` 22023,
`reservation_not_active` YU008, `not_allowed` 42501. Fil : `sale`. La soirée le voit : `vip_tonight.counter[]` et
`figures.counter_sales` (sous la règle de l'argent). Ce qui ne le voit PAS (lectures par réservation) : dépense d'une
table, note ouverte, règlement d'une collab (`collab_table_settlement_lines`) ; une vente au comptoir d'une co-soirée
n'est donc pas dans le décompte collab des tables (à décider : D-P3-1). Front : `vipGestures.recordSale({eventId,
reservationId?, items?, freeAmount?, freeLabel?, paymentMethod?, note?}, requestId?)` → `VipSaleResult`.

**4. Numéros.** `vip_plan_check` (donc `vip_save_floor_plan` et `vip_save_saved_plan`) refuse deux
tables au même numéro : `vip_plan_invalid:duplicate_number:<numéro>` (22023). Numéro = `number`, sinon le nom sans
« Table / Mesa », comparé sans casse ni espaces (`_vip_table_number` ⇄ `tableNumber`). Les plans existants restent
lisibles ; `vip_apply_saved_plan` ne le contrôle pas (un plan enregistré avant reste applicable tel quel). Front : `parseVipError` →
`vip_plan_duplicate_number` (détail = le numéro), message `vip.err.vip_plan_duplicate_number`. À dire à vip-plan.

**5. `VipFloorPlan`** : prop `focusZoneIds?: Iterable<string> | null` (s'ajoute à `focusZoneId`) ; aucune table dans les
catégories visées = toute la salle.

**6. `OfflineBanner`** : rien sur `/vip-host` (comme `/crm`).

**7. Push du serveur VIP.** Même circuit que `vip_entry` / `vip_order_request` : une ligne `staff_notifications` (rôle
`vip_host`, club de la soirée ET soirée elle-même pour les serveurs d'un organisateur) → `trg_staff_notification_push`
→ `send-push-notification` (action `staff_notification`, app Pro seulement). Types et clés du registre (semées ÉTEINTES,
`platform_notification_settings`, `/admin/system`) : `vip_client_call` → `vip_host_call` (appel au QR) ;
`vip_bill_request` → `vip_host_bill` ; `vip_arrived_waiting` → `vip_host_waiting` (entré à la porte depuis 10 min, pas
installé, une fois par réservation) ; `vip_moment_soon` → `vip_host_moment` (5 à 10 min avant, une fois par moment).
Appel / addition : un push par table et par type toutes les 3 min au plus (déclencheur sur `vip_table_requests`) ; les
deux autres : cron SQL `vip-host-push-sweep` toutes les 5 min. Jamais pour la démo (`is_demo_event_id`). Textes FR/EN/ES
dans `AUTO_PUSH` (audience `pro`), suivis par `auto_push_events`. **Lien profond** : tout push du serveur VIP (y compris
`vip_entry` et `vip_order_request`) ouvre `/vip-host?event=<soirée>&reservation=<id>` ou `&order=<id>` ; c'est à l'app
de lire ces paramètres (vip-app-serveur). Limite : un moment reprogrammé après son push ne repart pas.
**À redéployer : `send-push-notification` seulement** (elle embarque `_shared/auto-push.ts` ; les autres fonctions qui
l'embarquent n'ont pas changé de comportement, aucune clé lue par elles n'a bougé).

**8. Signal « sans réservation » à la porte.** Il n'existe PAS de signal structuré. Ce qui existe : l'appel entre postes
`staff_station_call(p_target_role, p_call_kind)` avec `vip_arrival` (« Arrivée VIP à la porte »), que le videur peut
envoyer au serveur VIP : club seulement (staff rattaché par `profiles.venue_id`, pas d'organisateur), sans nom, sans
taille de groupe, et il ne dit pas « sans réservation ». Rien de plus n'est inventé.

**Constaté en passant, non corrigé (hors des 8 points) : D-8 de vip-app-serveur.** `vip_add_reservation` et
`vip_open_walkin` passent par `create_manual_table_reservation`, qui écrit `status = 'paid'` ; le verrou du partage d'une
collab (« 1re vente payée ») se pose donc sur un ajout manuel (constaté sur Amore Night, `split_locked_at` posé). C'est un
comportement de l'ancienne fonction, à trancher avec l'argent des collabs : je ne l'ai pas touché.

**Décisions pour Paul.** D-P3-1 : une vente au comptoir d'une co-soirée entre-t-elle dans le décompte collab ? D-P3-2 :
push « client à installer » à 10 min et « moment » à 5-10 min : seuils à confirmer. D-P3-3 : D-8 ci-dessus.

---

## Quatrième passe (demandes des six sessions, 09/12 soir)

Migration `20270106100000_vip_socle_pass4.sql` (additive, patchs ciblés des définitions vivantes, NON appliquée), smoke
`scripts/demo/smoke-vip-pass4.sql` : `SMOKE_OK serveur=aucun_montant+balance(reste350,à_régler400) organisateur=tout
consigne=écrite+lue+retirée console=tracé hôtes=lus+porte ordre=4_catégories_inversées+refus club_en_lecture=4(orga:lecture,
club:écriture) manager=carte(écrire+modifier+retirer)+photo+aucun_montant`. Smokes S1, socle, D3, tables voisines et passe 3
repassent derrière (celui de la passe 3 lit désormais l'engagement en tant qu'organisateur : en serveur il passait à vide).
Vérifié : `npx vitest run src/vip` (25), `tsc`, eslint (0 nouvel avertissement), `npm run build`.

**1. Sécurité, `vip_tonight` — FAIT.** Pour qui ne voit pas l'argent (`money_visible = false` : serveur, manager sans
finance ni analytique) : `reservations[].total_price`, `minimum_spend`, `commitment`, `placement_adjustment_amount`,
`consumed` (en plus de `deposit`, `refund_amount`), `orders[].total_amount`, `counter[].total_price` et les clés `total` /
`amount` du fil (`activity[].detail`) valent NULL. À la place, pour TOUS : `reservations[].balance = {included_left,
minimum_reached, bill_due}` (`_vip_table_balance`) : reste inclus = engagement − consommé (NULL sans engagement), minimum
atteint, à régler sur place = max(consommé, engagement) − payé en ligne (0 en règlement sur place / ajout manuel / sans
réservation). Restent visibles au serveur : les prix de la CARTE dans `orders[].items[].unit_price` (le client les voit au
QR ; une commande se relit et se modifie à ces prix) — conséquence assumée : le total d'une commande se recalcule depuis ses
lignes. `vip_overview` passait déjà tout montant par la règle de l'argent (rien à changer). **vip-app-serveur doit** :
remplacer `r.consumed` / `r.total_price` / `tableMinimum` / `addition()` par `r.balance` quand `money_visible` est faux
(jauge : `included_left` et `minimum_reached` ; addition : `bill_due`), et le total d'une commande par `linesTotal(items)`.
**vip-ce-soir** : rien à faire (la page masquait déjà) ; `consumed` devient `number | null` dans les types.

**2. Plan de la page publique — FAIT (non vu à l'écran).** `TableCheckout` dessine le choix de table par
`ClientVipPlanPicker` (nouveau, `src/components/vip/`), qui rend `VipFloorPlan` en mode « choisir » : murs, éléments,
formes rondes, photo seulement si `background.visible` n'est pas faux. Règles inchangées (`clientTableAction`,
`src/vip/lib/plan.ts`, testé) : prise ou hors service = rien ; sa catégorie et assez grande = entourée, un appui la
choisit ; autre catégorie / liée à une autre formule = à demi estompée, un appui propose le changement (upsell existant) ;
trop petite = à demi estompée, un appui dit pourquoi. Nouvelles props de `VipFloorPlan` : `takenIds` (tables prises vues
d'un client, dessinées « prise »), `pickableIds` (cliquables sans être entourées). Aucun appel ni calcul d'argent touché.
`ClientFloorPlanPicker` reste dans le dépôt (plus utilisé par le checkout). **`zoneAreas` v1 : le socle ne les dessine
plus** (client compris) — à dire à vip-plan, qui n'a donc pas besoin de les retirer à l'enregistrement. Limite : une
deuxième demande de cadrage sur la MÊME catégorie ne recadre pas (VipFloorPlan recadre au changement de catégorie).

**3. Route `/q/:token` et impression — FAIT, actif à l'assemblage.** `App.tsx` charge `./vip/qr/TableQrPage.tsx` par
`import.meta.glob` : le build passe sans la branche, la route n'existe que si le fichier est là. `'/q/'` ajouté à
`LINKTREE_PREFIXES` (aucune étape d'accueil), `/q` à la mesure maison ignorée (`platformTraffic`), jeton masqué pour
PostHog et replay coupé (`isTableQrPath`, `scrubGuestPassUrl`, testé), `/q/*` en `noindex, nofollow` + `Referrer-Policy:
no-referrer` (`public/_headers`), `Disallow: /q/` (`robots.txt`). Bandeau de cookies masqué sur `/q/` après vérification :
la page ne pose que deux clés en stockage local (strictement nécessaires), aucun cookie ; PostHog, pixel Meta et mesure
maison n'y tournent pas sans consentement, et la mesure maison l'ignore. `productHost.ts` : rien (chemin ni CRM ni
Billetterie, servi par yunoapp.eu) — non prouvé sur un aperçu Cloudflare. **Impression** : `VipPageShell` ajoute
`VipQrPrintSlot` aux actions de la page `plan` (en-tête, où la maquette le met), chargé par `import.meta.glob` depuis
`../qr/print/QrPrintDialog.tsx` : vip-plan n'a RIEN à changer dans `PlanPage.tsx`. Ne compile qu'à l'assemblage : rien ;
n'apparaît qu'à l'assemblage : la route et le bouton.

**4. Droits du manager — FAIT.** Policy `Venue table managers manage venue menu items` sur `vip_menu_items` (manager aux
droits tables du club). Photos : déjà ouvert (`drink-images/<club>/…`, policy « Venue staff manage venue files »,
`can_manage_venue`) — prouvé par le smoke. Organisateur : inchangé.

**5. Catégories du club d'une soirée qui suit son plan — FAIT.** `vip_categories(NULL, soirée)` d'une soirée sans
catégorie propre, dans un club : les catégories du club, chacune avec `read_only` (true = l'appelant n'écrit pas le plan du
club) et `scope` (`venue` | `event`). Qui écrit ce plan : le propriétaire du club et un manager aux droits tables, par la
portée club ; jamais l'organisateur. Attention : `vip_save_category` en portée soirée sur une telle soirée créerait des
catégories PROPRES à la soirée (qui masqueraient celles du club) ; l'écran ne doit pas l'offrir quand `read_only`.

**6. Petits contrats — FAITS.**
- `vip_reorder_categories(p_venue_id, p_event_id, p_zone_ids uuid[])` → `vip_categories` : positions 0, 1… dans l'ordre
  donné, les catégories non listées à la suite. Erreurs : `vip_category_invalid:order`, `vip_category_not_found` (P0002),
  `not_allowed`. Front : `vipConsole.reorderCategories({venueId, eventId}, ids)`.
- `parseVipError` connaît `vip_rates_invalid`, `vip_category_not_found`, `vip_brief_invalid`, `order_not_found`,
  `request_not_found`, `request_id_required`, `vip_saved_plan_not_found`, `vip_saved_plan_scope`, `vip_scope_required`,
  `vip_sections_invalid`, `vip_walkin_invalid`, `vip_order_invalid`, `invalid_status`, `invalid_action` (messages ×3).
- `vip_event_hosts(p_event_id)` → `[{user_id, name, sections, last_action_at, last_kind}]` (`last_action_at` NULL = invité
  qui n'a rien fait) : invités de l'organisateur, staff `vip_host` du club, secteurs, gestes « staff ». Lisible par qui gère
  la soirée ou les tables de son club ; un serveur : `not_allowed`. Front : `vipConsole.eventHosts(eventId)`.
- Trace « console » : `vipRpc` envoie `x-yuno-vip-surface: console` hors de `/vip-host` (`vipSurfaceFor`, testé ; CORS de
  l'API vérifié) ; `_vip_log` écrit alors `actor_role = 'console'`. Une trace, jamais un droit. Les gestes faits depuis la
  Console AVANT ce correctif restent « staff » (l'organisateur démo apparaît encore « en service » sur Rooftop Session pour
  un placement de 14 h 17).
- Consigne du soir : table `vip_event_briefs` (une par soirée, RLS sans policy), `vip_set_event_brief(p_event_id, p_body)`
  (qui gère les tables de la soirée ; vide = retirer ; `vip_brief_invalid:length` au-delà de 2 000), lue dans
  `vip_tonight.brief = {body, scope: 'event' | 'venue', updated_at}` : celle de la soirée, sinon celle du club
  (`staff_briefs`, nuit `paris_night_date(start_at)`). Front : `vipConsole.setEventBrief`. vip-ce-soir peut lire
  `brief` au lieu de `staff_briefs`.
- Texte d'un élément : `elementLabelSize` (taille qui tient dans 88 % de la largeur et 42 % de la hauteur, testé), et un
  élément sans texte affiche son nom traduit (`vip.plan.el.<kind>` de vip-plan, repli sur la clé) au lieu de l'anglais.
  L'éditeur de vip-plan a le même débordement : à reprendre chez lui avec `elementLabelSize`.

**Décisions pour Paul.** D-P4-1 : le serveur voit les prix de la carte sur les lignes de commande (donc ce qu'une table a
commandé) ; seuls l'engagement, le consommé total, l'acompte et les chiffres de la soirée lui sont cachés. D-P4-2 : bill_due
ne déduit pas un remboursement partiel.
