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
