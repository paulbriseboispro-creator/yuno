# Journal du lot E (la salle Casanova en 3D sur le club démo `womber`)

Branche : `claude/jovial-turing-17a84a` (partie de `claude/resa-3d-mise-en-place-fc3ff6`, à partir de 30ee1ebb). Rien de
poussé, aucune migration appliquée. Joué le 14/12 contre la vraie base, sur le périmètre démo seulement.

## Fait

| Livrable | Où |
|---|---|
| Script rejouable (état des lieux, paquet, dépôt, exemple, états, coupure) | `scripts/demo/seed-vip-3d-casanova.ts` (`npx vite-node … <commande>`) |
| Captures (téléphone, 390 px, vraie base, compte `owner@womber.fr`) | `captures/lot-e/` |

Commandes : `audit` (lecture), `package` (fichier de scène + pré-contrôle de l'écran admin), `deliver` (demande →
fabrication → dépôt → contrôle → activation, rien si un paquet est déjà actif pour ce plan), `example`, `states`
(soirée démo dans l'état de la maquette), `cut` / `restore` / `cutcheck` (coupure puis réactivation), `all`.

Le script réutilise le code des écrans, pas une copie : `preCheck` / `canUpload` de l'admin (`src/admin/pros/plans3d/
model.ts`), `packageStoragePrefix`, `planGeometryFingerprint`, et `scripts/vip-3d/casanova-to-v1.mjs` pour le fichier.

## 1. État des lieux (lecture du 14/12)

Le plan vivant de `womber` est déjà la salle Casanova (9 tables `ca5a0000-…-0001` à `-0009`, numéros 1 à 9), et la
grille de Paul y est déjà : **aucune correction écrite**.

| Point | Constat |
|---|---|
| Le client choisit sa table | `vip_placement_enabled = true` |
| Empreinte du plan | base = miroir TS = `sha256:32a9293e…048` |
| Cabina (tables 1, 2) | 1 000 €, acompte fixe 500 €, `#F2B23C`, 10 places |
| Pasillo (3, 4) | 800 €, acompte 400 €, `#2E6BFF`, 10 places |
| Palco (5, 6, 7) | 500 €, acompte 250 €, `#B388FF`, 8 places (6+2 du club, écrit en total) |
| Pista (8, 9) | 300 €, acompte 150 €, `#2FC4C4`, 8 et 12 places |
| Anciennes catégories (VIP, Ultra VIP, Floor, Diamond) | gardées en base, aucune formule active, aucune table |
| Soirée choisie | « Yuno Reggaeton Party » (`4ddd4785-…`, 19/12, club `womber`, tables ouvertes, mode par défaut, pas de plan propre, pas de partenaire) |

Écarts gardés (non corrigés, à trancher si besoin) :
- **Table 9 = 12 places, formule Pista = 10 places.** Sans effet dans la démo (table 9 prise).
- **Capacités en total** (8, 12) et non « 6 + 2 », « 10 + 2 ». Pour un groupe, l'éclairage est le même
  (`capacity + maxExtraPersons`). Conséquence connue (journal du lot A) : la Palco reste allumée pour 8 personnes, la
  maquette l'éteignait (6 places).

## 2. Le paquet

`casanova-to-v1.mjs --fingerprint <empreinte vivante>` donne le dossier que Paul glisserait dans l'écran admin
(clés = numéros). Le pré-contrôle de l'écran (`preCheck`) le passe aux ids du plan : 9 clés `ca5a0000-…`, identiques
octet pour octet au même script lancé avec `--layout` (plan vivant). Rapport : format, fichiers, tables placées, tables
inconnues, empreinte **ok** ; `seat_missing` **avertissement** pour les tables 8 et 9 (attendu) ; poids ok
(18 fichiers, 5 991 822 octets).

## 3. Dépôt et livraison (même chemin que l'écran admin)

1. **Demande du club** par la RPC du propriétaire, avec SA session : `vip_3d_request('womber', …)` → demande
   `f49ef057-1d22-4547-b9cf-1e60447ea3d4` ; alerte admin « Demande de plan 3D : Yuno ».
2. **Super admin, en SQL sous ses claims** (`sub = fceae0a5-…`, rôle `authenticated`), comme le smoke du socle,
   chaque appel précédé d'une garde qui lève si la ligne visée n'est pas du club `womber` :
   - `admin_vip_3d_request_set(demande, 'start', 'démo lot E', 'démo lot E')` → `in_progress` ;
   - 18 fichiers téléversés dans `vip-3d/v-womber/4c3aee49-c8df-4476-9b59-4654d98d54f1/` (dossier neuf,
     `cache-control: max-age=31536000`, `x-upsert: false`). **Différence avec l'écran** : la clé service a téléversé,
     l'écran le fait avec la session du super admin (policy « Super admin uploads vip 3d files ») ;
   - `admin_vip_3d_register_package(4c3aee49…, manifeste, demande)` → `ok`, même rapport que le pré-contrôle
     (seul avertissement : tables 8 et 9 sans vue assise) ;
   - `admin_vip_3d_activate(4c3aee49…, 'démo lot E')` → `active`, demande `delivered`, notification au club
     « Votre plan 3D est en ligne ».
3. Servi en GET : `public, max-age=31536000`, `cf-cache-status: HIT`.

## 4. L'exemple de la Console

19 fichiers sous `vip-3d/exemple/casanova/` : les 18 du paquet et `scene.json` (le fichier de scène, clés = numéros,
c'est ce que lit `useVip3dExample` du lot C : `EXAMPLE_PREFIX = 'exemple/casanova/'`, `EXAMPLE_SCENE = 'scene.json'`).
Le lot C l'a commité dans sa branche (`src/vip/plan3d/console/data.ts`, worktree `sleepy-jepsen-ea03b0`) ; pas encore
dans celle-ci. `scene.json` répond 200 en lecture publique. « Voir l'exemple » de la Console n'a pas été ouvert ici.

## 5. États de la soirée « Yuno Reggaeton Party »

`states` (rejouable) : annule toute réservation qui tient une autre table que 2, 8, 9 ; pose les réservations
manquantes par `create_manual_table_reservation` (session du propriétaire, sans e-mail) ; bloque la table 6 ce
soir-là par `vip_set_table_block`. Disponibilité rendue : `2:paid 6:blocked 8:paid 9:paid`.

La table 2 est tenue par la réservation laissée par le lot B (`17ba061f-…`, payée simulée, demandée table 2) : gardée.

## 6. Preuve à l'écran (local de cette branche, contre la vraie base)

App locale (`npm run dev`, port 8080) de cette branche, Chrome sans tête par `scripts/demo/drive.mjs`, profil
iPhone (le contenu fait 390 px de large), compte `owner@womber.fr`.

| Écran | Résultat | Capture |
|---|---|---|
| Page Billets, bloc 3D | plan couché, 2, 8, 9 éteintes, 6 hachurée, Pista « Complet », « dès 500 € » | `c1.webp` |
| Vous serez combien ? | 6 personnes, « Voir les 5 tables pour 6 » | `c1g.webp` |
| Vue de haut | Backstage « Cabina 1 000 € / Pasillo 800 € », Palco « dès 500 € », Pista « Complet » | `c2.webp` |
| Vue rapprochée Backstage | Cabina minimum 1 000 €, Pasillo 800 €, table 2 croisée | `c3.webp` |
| Vue assise table 3 | « Backstage · Pasillo, Table 3, 1 sur 2, 800 €, jusqu'à 10, dès 80 €/pers., acompte 400 € » | `c4.webp` |
| Table prise (2) | « Déjà réservée ce soir », « Table 1 · libre » | `c5.webp` |
| Vos infos (après « Réserver la table 3 ») | 800 / 16 / 816 €, 136 €/pers., en ligne 416 €, au club 400 € | `b1.webp` |
| Paiement simulé | confirmation « Demandée : Table 3 », acompte 416 €, reste 400 € | `b2.webp` |
| Rechargement | Pasillo « 1 libre », table 3 croisée, « 2 tables » au Backstage | `c1-apres.webp`, `c2-apres.webp` |

Montants affichés face au serveur (réservation `874bfe75-5a15-4967-9953-1c63474553eb`) : `total_price 800`,
`deposit 400`, `management_fee 16`, `fee_absorbed false`, `status paid`, `placement_status requested`,
`requested_table_id` = table 3, `guest_count 6`, 6 places nominatives : **identiques à l'écran**. Écart :
`minimum_spend = 0` en base alors que l'écran dit « Minimum en consommation 800 € » (le lot B lit le prix de la
formule ; la base ne recopie pas le minimum sur une réservation payée en ligne). Aucune facture émise (vente simulée).

Puis `states` a annulé cette réservation (statut `cancelled`) : soirée revenue à 2, 8, 9 prises, 6 bloquée.

## 7. Coupure et réactivation (session du propriétaire)

- `vip_3d_plan_impact` annonce la coupure (`cuts: true`, table 1 « déplacée ») ; `vip_save_floor_plan` déplace la
  table 1 (+20 en x) → paquet `outdated / plan_changed`, `get_event_vip_3d` = rien, **1** alerte admin
  `admin_vip_3d_cut` (« Plan 3D coupé : Yuno »), **1** notification au club `vip_3d_outdated`. La page Billets retombe
  sur les tables en 2D (`e7-coupe-2d.webp`).
- Plan remis à l'identique (empreinte `32a9…048`) : la 3D reste coupée tant que le club ne réactive pas ;
  `vip_3d_reactivate('womber')` → `active`, la 3D revient (`e7-retour-3d.webp`). Toujours une seule alerte.
- Démo laissée **active** sur le paquet `4c3aee49…`.

## Écrit en base (liste exacte, tout sur le périmètre démo)

| Quoi | Lignes |
|---|---|
| `vip_3d_requests` | `f49ef057-…` (womber) : créée, `in_progress`, `delivered` |
| `vip_3d_packages` | `4c3aee49-…` (womber) : `checked` → `active` → `outdated` → `active` |
| `storage.objects` (seau `vip-3d`) | 18 sous `v-womber/4c3aee49-…/`, 19 sous `exemple/casanova/` |
| `admin_audit_log` (admin = super admin, motif « démo lot E ») | `vip_3d_request_start`, `vip_3d_activate` |
| `admin_notifications` | `admin_vip_3d_request` (demande), `admin_vip_3d_cut` ×1 |
| `staff_notifications` (womber, owner) | `vip_3d_live`, `vip_3d_outdated` |
| `table_reservations` (soirée `4ddd4785-…`) | `25e35c94-…` table 8, `7100e6c1-…` table 9 (manuelles, remarque `seed.vip3d.casanova`) ; `874bfe75-…` table 3 (paiement simulé du point 6, puis `cancelled`) ; et leurs places nominatives (déclencheur) |
| `vip_table_blocks` | table 6 sur la soirée `4ddd4785-…` |
| `venue_floor_plans` (womber, plan du club) | table 1 déplacée puis remise : géométrie et empreinte d'origine, `updated_at` changé |

## Non prouvé

- Upload par la session d'un super admin (policy du seau) : fait à la clé service.
- « Voir l'exemple » de la Console (lot C pas dans cette branche).
- Vrai téléphone, app iOS, paiement Stripe réel.
- La confirmation dit « Confirmation envoyée … owner@womber.fr » : envoi non vérifié (la garde démo doit l'arrêter).

## Écarts relevés

- Table 9 (12 places) plus grande que sa formule Pista (10).
- Palco allumée pour 8 personnes (capacité en total), la maquette l'éteignait.
- `minimum_spend = 0` en base sur la réservation payée, « Minimum en consommation 800 € » à l'écran.
- Vue rapprochée : la table 8, au bord de l'image, n'est pas croisée alors qu'elle est prise (`c3.webp`, en bas à
  gauche) ; elle l'est bien sur la vue de haut. À regarder par le lot A.
- Piège du pilote : avec le profil iPhone, la page fait 390 px de large ; les touchers sur le canvas passent par
  `Input.dispatchTouchEvent`, et les coordonnées = pixels de la capture ÷ 3,31.

## Suite du 15/12 (après fusion de `claude/resa-3d-mise-en-place-fc3ff6`, 9fe87211)

### « Voir l'exemple » de la Console

- `example` produit aussi `vip-3d/exemple/casanova/example.json`, au format lu par `readExampleSide`
  (`src/vip/plan3d/console/data.ts`) : `{ zones, packs, tables: { "1".."9": { zone_id, number } } }`. Tout est tiré de
  `GRID` (grille de Paul, PLAN-DEMO.md) : Cabina 1 000 € / 500 €, Pasillo 800 / 400, Palco 500 / 250, Pista 300 / 150,
  acompte fixe, en ligne ; capacité d'une formule = la plus grande de ses tables (10, 10, 8, 12). Aucun prix inventé.
  Le script refuse d'envoyer un fichier que le lecteur de la Console ne lit pas. Ids neutres `ex-<catégorie>`.
- Prouvé à l'écran (app locale de la branche de zone, même code, compte `organizer@womber.fr` qui n'a PAS de 3D,
  `/organizer-app/vip/plan?tab=3d`, téléphone) : l'onglet 3D affiche « Voir l'exemple » ; il ouvre le vrai calque
  « Exemple : Casanova · Aperçu, rien n'est réservé », Backstage « Cabina 1 000 € / Pasillo 800 € », Palco « dès
  500 € », Pista « dès 300 € », 9 tables libres (`ex-onglet-3d.webp`, `ex-voir-exemple.webp`). Aucune erreur dans la
  console du navigateur.

### Langue du profil `owner@womber.fr`

Déjà à `fr` en base à la lecture du 15/12 (`profiles.preferred_language`, modifié le 14/12 à 16:44, pas par ce lot).
Vérifié en vrai : navigateur lancé en anglais (`language = en` dans le stockage local), la page s'ouvre en français et
le stockage repasse à `fr` (`LanguageContext` lit le profil). Rien écrit.

### Relecture finale de la démo (15/12)

Paquet `4c3aee49…` `active`, visible ; empreinte du plan vivant = empreinte du paquet (`32a9…048`) ; 3D rendue sur
« Yuno Reggaeton Party » ; disponibilité `2:paid 8:paid 9:paid 6:blocked` ; 20 fichiers sous `exemple/casanova/`.

### Écrit en base (suite)

| Quoi | Lignes |
|---|---|
| `storage.objects` (seau `vip-3d`) | 1 : `exemple/casanova/example.json` |
