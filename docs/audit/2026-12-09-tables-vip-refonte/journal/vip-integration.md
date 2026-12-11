# vip-integration — assemblage de la refonte Tables VIP (journal, 09/12/2026)

Branche `claude/vip-integration-7ba7b3`, partie du socle (`edcea948`, quatrième passe). Rien poussé, rien fusionné
dans `main`, rien déployé, aucune migration appliquée (les neuf du chantier le sont déjà par l'orchestrateur).

## 0. Lu avant d'assembler

- SPEC, journal du socle jusqu'à la quatrième passe, sections « pas prouvé / demandes / décisions » des six journaux.
- Demandes des sessions déjà réglées par le socle (passes 3 et 4) : `OfflineBanner` hors `/vip-host`,
  `focusZoneIds`, moments, vente au comptoir, numéros en double, push serveur, argent masqué dans `vip_tonight`,
  `vip_event_hosts`, consigne du soir organisateur, catégories du club en lecture, ordre des catégories, droits du
  manager sur la carte, route `/q/:token`, bouton d'impression (par `import.meta.glob`), page publique sur
  `VipFloorPlan`.
- Ce qu'il reste à brancher à l'assemblage (quatrième passe) : app serveur sur `balance` + total recalculé, types
  `consumed` nullable, route / impression actives, Ce soir sur `vip_event_hosts` et `brief`, `parseVipError` et ordre
  des catégories côté Tables et tarifs, catégories `read_only`.

## 1. Fusions

Six fusions dans l'ordre demandé (reservations, plan, tarifs-carte, ce-soir, app-serveur, qr-client) : **aucun
conflit** (chaque session est restée dans ses fichiers ; le journal du socle des branches était une copie antérieure,
la version du socle a gagné d'elle-même). `tsc -p tsconfig.app.json` vert après chacune. La fusion de l'app serveur
supprime l'ancienne app hôte (`src/components/vip-service/*` sauf `ServiceFloorPlan` et `serviceTypes`,
`src/hooks/useVipNight.tsx`) : rien d'autre ne l'importait.

Note d'outillage : le worktree n'avait pas `.env.local` (lien vers celui du dépôt, non suivi) ; sans lui vitest échoue
sur « supabaseUrl is required ». Lien posé.

## 2. Quatrième passe branchée

- **App serveur, argent** (`src/vip/server/money.ts`, testé) : `moneyHidden(r)` (consommé, engagement et minimum à
  NULL et `balance` présent). Alors : jauge = 1 si minimum atteint, sinon pas de jauge ; « Après ça » = « il reste X €
  inclus » / « minimum atteint » (`leftAfter`) ; addition = « à régler » de `balance.bill_due`, sans consommé ni
  formule ; listes = « reste X € » / « Min. ✓ » ; formule masquée dans la fiche client. Avec droit d'argent, « à
  régler » prend aussi `bill_due` (différence D3 comprise). Total d'une commande = `orderTotal(o)` (base, sinon ses
  lignes). Temps réel : sans droit d'argent, une consommation relit la soirée au lieu d'ajouter un montant à `consumed`.
- **Ce soir** : serveurs par `vip_event_hosts` (invités qui n'ont rien fait compris, Console exclue), consigne du soir
  lue dans `vip_tonight.brief` et écrite par `vip_set_event_brief` : l'organisateur sans club a enfin la sienne.
- **Tables et tarifs** : ordre des catégories (pastilles + flèches, `vip_reorder_categories`) ; soirée d'organisateur
  chez un club : les catégories du club en lecture (`read_only`) sous le message existant.
- `parseVipError` : les écrans passent tous par `VipRpcError.i18nKey`, les nouveaux codes sont couverts par le socle.
- Route `/q/:token` et bouton « Imprimer les QR des tables » : actifs par `import.meta.glob` dès que les fichiers sont
  là (vérifié au build, section 3).

## 3. Vérifications de la branche

`tsc -p tsconfig.app.json` vert ; `npx vitest run src/vip` 156 verts (dont 3 nouveaux : argent caché de l'app serveur) ;
eslint des dossiers VIP 0 erreur ; `npm run build` vert, avec les morceaux `TableQrPage-*.js` et `QrPrintDialog-*.js`
(la route `/q/:token` et le bouton d'impression existent bien dans ce build). Suite complète et lint complet : section 7.

## 4. Bout en bout sur la démo (09/12, 23:35 → 23:52, build de la branche servi en local, base de prod)

Soirée « Amore Night » (club `womber`, commencée à 23:30), Chrome piloté (`scripts/demo/drive.mjs`), une capture à la
fois. Captures WebP : `captures-integration/`.

| # | Geste | Qui | Résultat | Capture |
|---|---|---|---|---|
| 1 | Page publique de réservation, Floor : **le nouveau plan** (murs, éléments, tables rondes, catégories colorées, tables prises grisées) ; un appui choisit la table 5 | client `apple-review@` (téléphone) | choisie | 01 |
| 2 | Infos puis paiement (simulé pour la démo) | client | « Réservation confirmée », demande table 5, acompte 104 €, 200 € sur place | 02 |
| 3 | Réservations : « À placer · A demandé une table » ; « Donner la table 5 » → double validation (client, table, payé 100 €, à régler 200 €) → confirmé | club | « Apple R. placé à la table 5 » | 03, 04 |
| 4 | « Marquer arrivé » → double validation | club | bleu partout | — |
| 5 | App serveur : « Apple R. à la porte » dans « Aussi à faire » ; « Installer à la 5 » → résumé → « Les installer à la 5 » | serveur `viphost@` (téléphone) | code de table **765**, fiche « Il reste 300 € inclus · Reste à payer 200 € », aucun consommé | 05-07 |
| 6 | QR de la table 5 : code 765 + prénom ; 2 × Moët Rosé ; « Envoyer au serveur » | client anonyme | « Commande envoyée », « Il vous reste 300 € inclus » | 08, 09 |
| 7 | Relecture plein écran (« Après ça : minimum atteint », sans montant cumulé) → « Accepter » → double validation | serveur | à livrer | 10, 11 |
| 8 | « Livrée à la 5 » → double validation (« ça entre au compte ») | serveur | livrée | 12 |
| 9 | Ce soir : table 5 verte, fil (placé, arrivé, installé, commande QR, acceptée, livrée), consommé 570 € | club | direct | 13 |
| 10 | QR : plus aucun montant (« Minimum de la table atteint ») ; « Demander l'addition » → confirmation | client | « Addition demandée ✓ » | 14 |
| 11 | « Préparer l'addition » : **Reste à payer 280 €** (max(380, 300) − 100 d'acompte, lu dans `balance.bill_due`) → « Réglé, libérer la 5 » → double validation | serveur | « La 5 est libérée », code mort | 15, 16 |

**Serveur sans droit d'argent, prouvé dans la réponse réseau** (`vip_tonight` lue par l'app, CDP) : `money_visible:
false`, `total_price`, `consumed`, `minimum_spend`, `deposit`, `commitment` à NULL, `orders[].total_amount` tous NULL,
`figures.paid_online` / `on_site_due` / `counter_sales` NULL ; seul `balance` = `{included_left: 300, minimum_reached:
false, bill_due: 200}`. À l'écran : aucun consommé, aucune formule ; seuls les prix de la carte sur les lignes (D-P4-1).

**Jamais vu avant, vu ici** :
- **Réservations Diamond** (« Yuno Reggaeton Party », 12/12) : Julia R. et Marco D. gardent « Diamond · 800 € » sur
  des tables passées en Floor (11+3 et 12), groupe « Diamond » à part (17). Défaut corrigé : l'en-tête disait « 2 sur
  0 tables ».
- **Organisateur sans club** (« Rooftop Session ») : Réservations (5/7, Carré VIP, Mezzanine) (18) ; Ce soir sur une
  soirée finie (résumé) ; **consigne du soir écrite par l'organisateur** puis retirée (19).
- **Compte manager : PAS vu.** La démo n'en a aucun (un seul rôle `manager` en base, sur un compte réel ; `review@`
  n'a que des permissions sans le rôle) et l'outillage réserve la création d'un compte en prod à Paul
  (`create-reviewer-account.mjs`). Décision ci-dessous.

**Défauts trouvés et corrigés pendant le parcours** (commits sur la branche) :
1. Page publique : la carte « Table choisie » disait « SILVER » (nom de catégorie figé dans le plan au moment de
   l'enregistrement) au lieu de « Floor » ; même nom faux dans la proposition de changement de catégorie → les noms
   actuels des catégories passent au plan (`zoneNames`).
2. Page publique au téléphone : plan minuscule au milieu d'un cadre haut de 520 px, puis cadre qui débordait → cadre
   aux proportions de la salle (bornées 0,75 – 1,6), largeur 100 %.
3. Placement fait depuis la Console tracé « staff » (le patron apparaissait « serveur actif » dans Ce soir) :
   l'ancienne fonction `src/lib/vipTableApi.ts` envoie maintenant `x-yuno-vip-surface: console` hors `/vip-host`.
4. Fil de Ce soir : « brief_updated » affiché brut → « Consigne du soir mise à jour » (×3).
5. Ce soir d'une soirée terminée : « à traiter… 1 274 h trop longtemps » → plus d'attente une fois la soirée finie.
6. Groupe d'une catégorie archivée : « 2 sur 0 tables » → le nombre de réservations.

**Constats, non corrigés** :
- Fiche d'une réservation payée par le checkout SIMULÉ de la démo : « Encaissé en ligne 0 € / reste 300 € » (l'ancien
  `tableMoney` exige une session Stripe, que la simulation ne pose pas) alors que la liste et la confirmation disent
  100 € payés. Pareil dans l'ancienne Console ; une vraie vente a sa session. Artefact de la démo.
- Confirmation client : « confirmée par l'organisateur avant la soirée » sur une soirée de club (texte existant).
- App serveur : « Les installer à la 5 » pour une personne seule (pluriel fixe).
- « Apple Review » apparaît dans « En direct » de Ce soir : ce compte de relecture est réellement serveur VIP du club
  démo (`vip_event_hosts` a raison).
- Après « Réglé, libérer », la table 5 reste « prise » sur la page publique de la soirée (la réservation payée compte
  toujours pour la nuit) : comportement existant de `get_event_table_availability`, à trancher si un club revend une
  table libérée.
- Démo laissée telle qu'elle était : la réservation d'essai et tout ce qui en découle supprimés (commande, conso,
  appel, session, fil, points de fidélité remis à 697) ; commande QR du club et de la soirée remises à faux ; consigne
  de Rooftop retirée. Restent : les notifications in-app du club nées du test, et le palier de fidélité « gold » du
  client de relecture (son palier d'avant n'était pas noté).

## 5. Parité avec les anciennes pages

Anciennes pages : Console Club `OwnerTables` (`/owner/tables`) et `OwnerVipService` (`/owner/vip-service`, onglets
Vue d'ensemble, Réservations, Placement, Carte, Staff, Paramètres) ; Console Organisateur `OrgAppTables` et
`OrgAppVipService` ; Manager `/manager/tables`, `/manager/vip-service`.

| Ancien | Nouveau | État |
|---|---|---|
| Liste des réservations, recherche, filtres, export porte / complet / Excel | Réservations | fait |
| Placer, déplacer, demandes de placement, note, e-mail « ta table change », D3 | Réservations (fiche + `PlaceConfirm`) | fait |
| Arrivé, absent, annuler-rembourser (flux existant), convives, argent | Réservations (fiche) | fait ; remboursement à rejouer en prod (CORS localhost) |
| Ajout manuel | « Nouvelle réservation » (`vip_add_reservation`) | fait |
| Plan en direct (onglet Placement) | Ce soir + plan de Réservations | fait |
| Zones, formules, tables par zone, modèles de prix | Tables et tarifs (catégories + mode avancé) | fait |
| Prix d'une soirée (pourcentage) / formule fermée / « Complet » / ouvrir la vente | Tables et tarifs › soirées | fait |
| Éditeur de plan (3D) | Plan de salle (2D) | fait |
| Salles VIP de l'organisateur (`organizer_vip_rooms`, rejouer une salle) | Plan de salle › Mes plans enregistrés | fait (plans enregistrés du socle ; les anciennes salles ne sont PAS converties, voir D-I4) |
| Carte des bouteilles (`VipMenuManager`) | Carte des bouteilles | fait |
| Équipe : liste des hôtes VIP, « Gérer le staff » | Ce soir › En direct + « Inviter un serveur » | fait |
| **« Placement par les clients »** (club : `venues.vip_placement_enabled` ; orga : mode basic / élite) | Tables et tarifs › « Les clients choisissent leur table sur le plan » | **ajouté par l'intégration** |
| Consigne du soir | Ce soir (club ET organisateur) | fait (l'organisateur n'en avait pas) |
| **Articles rapides** (`vip_quick_items` : bouteille / extra / service à prix fixe, onglet Staff) | rien : la nouvelle app serveur encaisse sur la carte et à montant libre (`vip_record_sale`) | **abandonné** (D-I1, 10/12) ; table `vip_quick_items` gardée en base, jamais supprimée |
| **QR du menu VIP** (`VipQRCodeSection`, Paramètres) | QR par TABLE (impression depuis Plan de salle) | remplacé ; l'ancien QR pointe sur `/vip-menu`, route du pilier boissons en pause |
| **Remboursement PARTIEL** (`RefundReasonDialog`) | fiche : « Rembourser une partie » (owner-refund, double validation, motif) | **fait** (§9) |
| **« Lever le minimum »** / modifier le minimum d'une réservation | fiche : « Modifier / Lever / Rétablir le minimum » (`vip_set_reservation_minimum`) | **fait** (§9), migration `20270107100000` à appliquer |
| Vue d'ensemble : top clients, heures de pointe, CA tables | Analyses (règle « pas de chiffre calculé au front ») | volontairement hors des pages VIP |
| Tuile manager « Service VIP » | tuile « VIP » ; manager « Service VIP » seul = niveau hôte VIP, sans Plan, Tarifs ni Carte | fait (§9), porte serveur dans `20270107100000` |

## 6. Plan de bascule (préparé, NON fait : `VIP_REFONTE_LIVE` reste à `false`)

Prérequis : migration `20270107100000` appliquée (minimum, `bill_due`, manager Service VIP, cible démo « manager »),
un vrai paiement de table à 1 € rejoué en prod après le déploiement du front, puis un remboursement PARTIEL de ce
paiement depuis la nouvelle fiche. D-I1 tranché : articles rapides abandonnés, la table `vip_quick_items` reste en
base (jamais supprimée, ni par l'étape 3 ci-dessous).

1. **Le geste** : `src/vip/lib/flags.ts` → `export const VIP_REFONTE_LIVE = true;` (un seul fichier). Effets déjà câblés :
   - groupe « VIP » visible de tous (club, orga, manager), sans pastille « aperçu » ;
   - entrées « Tables VIP » + « Service VIP » retirées des barres latérales (`app-shared.tsx` l. 182, `org-sidebar.tsx`
     l. 126) et tuiles manager « Tables VIP » / « Service VIP » retirées (`ManagerDashboard.tsx`) ;
   - `VipLegacyRoute` redirige les six anciennes adresses (`/owner|/organizer-app|/manager` × `/tables`, `/vip-service`)
     par `vipLegacyTarget` (testée) : `?tab=overview` → Vue d'ensemble, `reservations` / `placement` → Réservations,
     `menu` → Carte, `staff` → Ce soir, `settings` → Tables et tarifs ; Tables VIP `events|zones|packs|presets` →
     Tables et tarifs, `rooms` → Plan de salle ; `?event=` et les autres paramètres gardés. Les liens écrits en dur
     ailleurs (notifications `notifications.ts` l. 418 / 546, `collabTrail.ts`, onboarding, `OwnerEvents`,
     `planFeatures.ts`, `GetStarted`, `OrgEventTablesPanel`, assistant, aide) passent donc par la redirection : aucun
     lien mort, à réécrire ensuite à loisir.
2. **Même livraison** : mode d'emploi et articles d'assistant de la section 8 (ils décrivent les nouvelles pages),
   redéploiement d'`owner-assistant` et `yuno-assistant`.
3. **Deux semaines après, si rien ne remonte** (commit à part, dans cet ordre) : supprimer `OwnerTables.tsx`,
   `OwnerVipService.tsx`, `organizer-app/OrgAppTables.tsx`, `organizer-app/OrgAppVipService.tsx`, et ce qu'ils sont
   seuls à utiliser (`components/owner/vip/*` sauf ce que `src/vip` importe — `TableMoneyBlock`, `PlacementAdjustmentLine`
   —, `OrgEventTablesPanel`, `FloorPlanEditor` 3D, `VipQRCodeSection`, `VipMenuManager`) ; remplacer les routes par des
   `<Navigate>` permanents (garder `vipLegacyTarget`) ; réécrire les liens en dur vers les nouvelles adresses ; retirer
   les clés i18n `owner.vip*`, `vipHost.*`, `tblp.*` qui n'ont plus de lecteur (vérifier par recherche, jamais à
   l'aveugle). Ne JAMAIS supprimer la table `vip_quick_items` (D-I1). Ne PAS toucher `src/lib/vipTableApi.ts` (Réservations s'en sert) ni `ServiceFloorPlan` /
   `serviceTypes` (`CollabTablesPreview`).
4. **Retour arrière** : remettre `VIP_REFONTE_LIVE = false` (un fichier, OTA possible) tant que l'étape 3 n'est pas faite.

## 7. Mode d'emploi et assistants (écrits, NON déployés)

- Mode d'emploi : article « VIP : tables et service bouteilles » (`ohelp.vipc.*`, EN / FR / ES, huit sections : à quoi
  ça sert, les six pages, préparer une soirée, le soir même, le QR et son code, la double validation, ce que voit un
  serveur, problèmes fréquents), dans le guide club (`vip-console`) et organisateur (`org-vip-console`), lien
  « Ouvrir » vers `…/vip`. Derrière `gatedArticles(VIP_REFONTE_LIVE, …)` : il apparaît à la bascule. Libellés vérifiés
  contre les modules de langue (« Tables and prices », « Commande par le QR de la table »…). Pas de capture
  d'écran (les pages ne sont visibles qu'à la démo avant la bascule ; à prendre au moment de la bascule).
- Assistant Console (`_shared/console-help-articles.ts`) : `vip-console`, `vip-tonight-server`, `vip-table-qr`, derrière
  un miroir `VIP_REFONTE_LIVE = false` (le module n'a pas d'import). Le serveur MCP lit le même module.
- Assistant client (`yuno-assistant`) : paragraphe « QR DE TABLE » dans « Tables VIP », derrière le même miroir.
- **À la bascule** : passer à `true` les TROIS constantes ensemble (`src/vip/lib/flags.ts`,
  `console-help-articles.ts`, `yuno-assistant/index.ts`), redéployer `owner-assistant` et `yuno-assistant` (le Worker
  MCP part au push sur main). Cacher alors les anciens articles d'aide `vip-service-mgmt`, `tables-vip-setup`,
  `org-tables` (et l'article du Service VIP organisateur) par `gatedArticles(!VIP_REFONTE_LIVE, …)`.

## 8. État final de la branche (10/12, 00:05)

- `claude/vip-integration-7ba7b3`, 120 commits au-dessus de `main` (main n'a pas bougé : la branche s'y pose sans
  conflit). Rien poussé, rien fusionné, rien déployé, aucune migration écrite par l'intégration.
- `tsc -p tsconfig.app.json` : 0 erreur. `npx vitest run` : 228 fichiers, **2 655 tests verts**. `npm run lint` :
  0 erreur, 341 avertissements (337 avant le chantier d'après le journal de l'app serveur). `npm run build` : vert.
- Défaut supplémentaire attrapé par la suite complète et corrigé : la barre « Votre commande » de la page QR n'avait
  aucun fond (`bg-[var(--x)]/95` ne génère aucun CSS, règle du thème pro).

### Écarts restants avec les maquettes (ce qui n'a pas été repris)

- App serveur : plan RÉEL de la Console au lieu des tables rondes dessinées à prénoms ; avant la prise de poste, la
  feuille de l'avatar montre « Prendre mon poste » (composant commun du staff) ; heures proposées pour un moment = du
  jour (journal app serveur §10).
- Plan de salle : actions « Mes plans / Aperçu / Enregistrer » dans le corps de la page et non dans l'en-tête ;
  murs, éléments et photo à l'ordinateur seulement (journal du plan).
- Ce soir : le plan tient dans la colonne du milieu et paraît petit sur un écran de 1 440 px (il cadre toute la salle).

### Mise en prod, dans l'ordre

1. Migrations : déjà appliquées (neuf, `20270101100000` → `20270106100000`).
2. Fonctions edge, ENSEMBLE et depuis `main` après fusion : `send-push-notification` (embarque `_shared/auto-push.ts`,
   push du serveur VIP), `invite-staff` et `accept-staff-invitation` (serveur VIP d'organisateur, S1).
3. Front (fusion dans `main`, Cloudflare) : inoffensif seul, tout est derrière `VIP_REFONTE_LIVE = false` sauf ce qui
   est voulu tout de suite : la page publique de réservation dessine le NOUVEAU plan (`ClientVipPlanPicker`), la route
   `/q/:token` existe, l'app serveur `/vip-host` est la nouvelle (l'ancienne est supprimée par la branche : à
   annoncer aux serveurs démo / réels avant), `OfflineBanner` se tait sur `/vip-host`. Puis OTA (`npm run ota:beta` →
   tester l'app Pro → `ota:promote`) : l'app serveur vit dans le bundle de Yuno Pro.
4. Rejouer en prod : un vrai paiement de table à 1 € (blocage de table, `custom_prices`, D3), et « Annuler et
   rembourser » depuis la nouvelle fiche (impossible depuis localhost : CORS).
5. Bascule (section 6) : les trois constantes `VIP_REFONTE_LIVE`, puis `owner-assistant` et `yuno-assistant`.

### Décisions à faire valider par Paul (regroupées)

Intégration :
- **D-I1** Articles rapides (`vip_quick_items`, bouteille / extra / service à prix fixe de l'onglet Staff) : les
  abandonner (la carte + le montant libre de « Encaisser » les remplacent) ou les remettre dans « Carte des bouteilles » ?
- **D-I2** Remboursement PARTIEL et « lever / modifier le minimum » d'une réservation : à remettre dans la fiche de
  Réservations avant la bascule, ou à laisser (l'ancienne page disparaît à la bascule) ?
- **D-I3** Compte manager démo : Paul crée-t-il `manager@womber.fr` (rôle manager + permissions tables et service VIP
  sur `womber`) pour qu'on voie la Console Manager ? Sans lui, elle n'a jamais été vue à l'écran.
- **D-I4** Salles VIP enregistrées des organisateurs (`organizer_vip_rooms`) : les convertir en « plans enregistrés »
  du nouvel éditeur, ou laisser l'organisateur repartir de zéro ?
- **D-I5** Une table « Réglé, libérée » reste prise à la vente sur la page publique jusqu'à la fin de la nuit : la
  rendre revendable ?
- **D-I6** Tuile manager « VIP » ouverte aussi au manager qui n'a que « Service VIP » (fait) : il verra Plan et
  Tarifs, où la base refusera ses écritures. Garder ou masquer ces deux pages pour lui ?

Reprises des sessions (non tranchées) : D-S1 à D-S8 (socle), D-P3-1 (vente au comptoir d'une co-soirée dans le
décompte collab), D-P3-2 (seuils de push 10 min / 5-10 min), D-P3-3 (un ajout manuel écrit « payé » et verrouille le
partage d'une collab ; Amore Night a toujours `split_locked_at` posé), D-P4-1 (le serveur voit les prix de la carte
sur les lignes), D-P4-2 (`bill_due` ne déduit pas un remboursement partiel), D3 vers une catégorie moins chère (choix
demandé aussi), Réservations 1 à 4 (mots, remboursement partiel, ouvrir la vente depuis la Vue d'ensemble, indicatif
téléphone), Plan (téléphone sans murs ni éléments ; l'organisateur d'une co-soirée peut-il modifier le plan du club),
Tarifs-carte (« Liste écrite / Page visuelle », libellés), Ce soir (« Actif » = geste dans les 20 min, seuils « trop
longtemps », le patron installe / livre depuis la Console), App serveur 1 à 5 (noms, encaisser sans table, acompte
non visible, pré-placement hors réseau, numéros en double), QR D-Q1 à D-Q8 (phrase « minimum atteint », prénom
obligatoire, diluants à 0 € visibles au client — vu sur la démo : « Coca-Cola 0 € » —, pas d'« épuisé », bandeau de
cookies masqué sur `/q/`, téléphone bloqué, nouveau code).


## 9. Décisions de Paul du 10/12 (déléguées à l'orchestrateur), construites

Commits `fd56f420` → dernier. Captures `captures-integration/20` → `33`.

| Point | Fait / pas fait | Preuve |
|---|---|---|
| **D-I2 a** Remboursement PARTIEL dans la fiche de Réservations | **fait** : bouton « Rembourser une partie » (montant + motif obligatoire, moins que le reste remboursable : tout rembourser = « Annuler et rembourser »), derrière `VipConfirm` avec résumé ; chemin existant `owner-refund` (corps de `RefundReasonDialog`), bouton montré seulement si `useCanRefund` ET l'action `rights` l'accordent (`useTableCancelRight`) et si la vente est payée en ligne. `src/vip/reservations/MoneyGestures.tsx`, règles `moneyRules.ts` (testées). | **pas prouvé à l'écran** : sur la démo, les seules réservations payées par Stripe sont sur des soirées hors des 120 dernières (le sélecteur ne les montre pas), et ce sont de VRAIS paiements (`pi_…`) : je n'ai rien confirmé. À prouver en prod avec la table à 1 €. |
| **D-I2 b** « Modifier / Lever / Rétablir le minimum » | **fait** : RPC `vip_set_reservation_minimum` (gardée : gère les tables ET voit l'argent ; rejouable ; tracée `minimum_lifted` / `minimum_changed` / `minimum_reset` dans `vip_activity`) ; colonne `table_reservations.minimum_override` (NULL = règle normale, 0 = levé), écrite par la seule RPC (garde INVOKER) ; `minimum_spend` tenu en miroir pour les anciens écrans. Une règle d'engagement : `_vip_reservation_commitment`, lue par la balance (serveur, QR) et `vip_tonight.commitment`. | Captures 20 (fiche), 21 (double validation), 22 (sans la migration : « Ça n'est pas passé », feuille gardée ouverte). Smoke annulé `scripts/demo/smoke-vip-reservation-minimum.sql` : minimum 500 → reste inclus 500 ; levé → plus de reste inclus ni « atteint », `minimum_lifted` ; rétabli → 800 ; écriture directe refusée ; inconnu refusé ; 3 traces. |
| **D-P4-2** `bill_due` déduit un remboursement partiel | **fait** (même migration) : payé en ligne net = acompte − remboursé. | Smoke : remboursement de 300 sur 800 payés → « à régler » 300. |
| Jauge du serveur et page QR suivent le minimum | **fait** : l'app serveur prend l'engagement de la base (`tableMinimum`), « Minimum levé : seul le consommé se règle » ; la page QR lit `included_left` de la balance (elle ignorait aussi la différence D3) et `minimum_lifted` (elle n'écrit plus « minimum atteint » quand il est levé). | Tests `moneyRules.test.ts`, `rules.test.ts` (QR) ; smoke. Pas vu à l'écran (migration non appliquée). |
| **D-I1** Articles rapides | **abandonné**, rien construit ; `vip_quick_items` gardée (plan de bascule §6). | — |
| **D-I3** Compte démo manager | **fait** : `manager@womber.fr` (`b165e6c1-…`), rôle manager du club `womber`, tables + service VIP, SANS finance ni analytique, jamais admin. Script rejouable `scripts/demo/create-manager-account.mjs` (`--service` = variante D-I6). Ajouté à `ROLES` (drive.mjs), `DEMO_ACCOUNTS` (route `/manager/vip`), listes démo de `demo-login` et `accept-staff-invitation`, CHECK des liens d'aperçu (dans la migration). | Captures 23-28 : les six pages. Aucun montant de vente à l'écran (Réservations, Ce soir, Vue d'ensemble : 0 « € ») ; restent les PRIX des catégories et de la carte (il faut les voir pour les écrire). Réseau : `vip_tonight` (`money_visible: false`, 0 montant non nul), `vip_overview` (0) ; seul reste le solde de service (reste inclus, à régler), visible de tout le service (D-S6). Carte écrite par le manager : insertion 201, mise à jour 200, suppression 200 (sous les policies, sa session). Corrigé au passage : le Plan montrait « si tout est vendu » et les totaux par catégorie → masqués sans finance ni analytique (`useVipSeesSales`). |
| **D-I6** Manager « Service VIP » seul | **fait** : ni Plan, ni Tables et tarifs, ni Carte (onglets, liens de la Vue d'ensemble, de Réservations et de Ce soir ; adresse directe renvoyée sur la Vue d'ensemble). La Carte en plus de ce que demandait Paul : la base la réserve aux droits « tables » (lecture `vip_menu_admin` comprise). **Trouvé** : AUCUNE porte VIP ne lisait `can_manage_vip_service` ; un tel manager était refusé partout (Ce soir, Vue d'ensemble). Porte ajoutée dans la migration : `_vip_manager_runs_service`, niveau hôte VIP (`_can_manage_table_reservation` avec hôte, `vip_overview`, `vip_event_hosts`). | Capture 29 (avant migration : onglets corrects, Plan → Vue d'ensemble, données refusées par la base). Smoke : lit Ce soir / Vue d'ensemble / équipe, `money_visible` faux, carte et minimum refusés. |
| **D-I5** Table libérée reste hors vente | **écrit** dans le mode d'emploi (`ohelp.vipc.s10*`, ×3) et l'assistant. | — |
| Carte : article à 0 € = « Inclus » | **fait** : page QR (`QrMenuGrid`, `vip.qr.price.included`) et aperçu de la carte de la réservation (`VipMenuPreview`). | Captures 31 (aperçu, « Included ») et 32 (QR). |
| « L'installer à la 5 » pour une personne | **fait** : clés `…One` (installer, garder, déplacer) ×3, `guestKey` (testé). | Capture 33 : « L’installer à la 3 » (1 pers.) à côté de « Les installer à la U1 » (8 pers.). |
| Légende de la page publique | **fait** : les catégories présentes sur le plan, avec leurs couleurs ACTUELLES (`zoneColors`, comme `zoneNames`), aussi passées au dessin. | Capture 30. |

Vérifications : tsc 0 erreur ; `vitest src/vip` 166/166 ; eslint 0 erreur (avertissements anciens) ; build vert.
Démo remise en état : réservation « Solo Test » et ses traces supprimées, article de carte de test supprimé, manager
remis en droits complets. Restent : le compte manager (voulu).

### Migration à appliquer (orchestrateur)

`supabase/migrations/20270107100000_vip_reservation_minimum.sql` (additive, patchs ciblés des définitions vivantes),
smoke `scripts/demo/smoke-vip-reservation-minimum.sql` (lancer `create-manager-account.mjs --service` avant pour la
partie D-I6, puis le script sans option après) : joué deux fois en transaction annulée, SMOKE_OK.
Après application : rejouer la capture 22 (le geste doit passer) et 29 (Vue d'ensemble chargée).

### Mise en prod — ajouts

- Fonctions edge à ajouter au lot : `demo-login` (liste démo) ; `accept-staff-invitation` y était déjà.
- La bascule DemoSwitcher (`demo-login`) et les liens d'aperçu ouvrent une session par le MOT DE PASSE démo partagé :
  `manager@womber.fr` a un mot de passe aléatoire. Pour qu'il s'ouvre en un clic, Paul pose le mot de passe partagé
  (SQL avec `yuno.demo_credentials_unlock`). Le pilote `drive.mjs` n'en a pas besoin (lien magique).

### Décisions restantes

- **D-I7** Un remboursement partiel AUGMENTE le reste à régler sur place (règle demandée par D-P4-2). Pour un geste
  commercial (rendre 100 € pour une attente), ça annule le geste : le client repaie au club ce qu'on lui a rendu. La
  confirmation le dit (« Le reste à régler sur place augmente jusqu'à X »). Garder, ou distinguer « geste » et
  « correction » ?
- **D-I8** Le manager « Service VIP » seul ne voit pas la Carte (la base la lui refuse). La lui ouvrir en lecture ?
- **D-I9** Mot de passe démo partagé sur `manager@womber.fr` (voir ci-dessus).
- D-I4 (salles VIP enregistrées des organisateurs) reste ouverte ; les reprises des sessions aussi (liste §8), D-P4-2
  étant tranchée.

## 10. Retours de Paul du 10/12 après essai en local (4 points)

**4 · QR de démonstration (fait, état LAISSÉ en place).** Script rejouable `scripts/demo/vip-qr-demo.mjs setup|reset`
(périmètre démo seulement, gestes par les RPC du socle avec la session du propriétaire démo ; seul le code, tiré au hasard
par `vip_install_table`, est remplacé par 123 sur la session démo). Soirée « The Revival » (10/12, en vente ce soir),
réservation « Paul » (4 pers., 600 €) installée à la **table 22** — la 21 était déjà prise par Inès M. Commande par QR
allumée pour le club démo, carte de 21 bouteilles dont 20 avec photo.
- Adresse : `http://localhost:8130/q/a7d1b7e822dec4a08cd9faf3` (plus tard `https://yunoapp.eu/q/a7d1b7e822dec4a08cd9faf3`), code **123**.
- QR : `captures-integration/qr-demo-paul.png` (vers l'adresse locale). Parcours joué : code 123, prénom Paul → « Bonsoir
  Paul », « Il vous reste 600 € inclus », carte avec photos (capture 34).
- Constat : aucun serveur n'écoutait sur 8130 au moment du test ; parcours joué sur un serveur temporaire (4173), arrêté depuis.

**3 · Plan, « Mes plans enregistrés » (fait ; migration à appliquer).**
- (a) Cause trouvée en jouant le geste comme `owner@womber.fr` : `vip_save_saved_plan` répond 200 (le plan EST enregistré),
  mais la lecture de `vip_saved_plans` répond 403 `permission denied for function _vip_can_manage` : la policy de lecture
  appelle deux helpers privés qu'`authenticated` ne peut pas exécuter. La liste restait vide, d'où « ça n'enregistre pas ».
  Correctif : `supabase/migrations/20270108100000_vip_saved_plans_read.sql` (porte `vip_can_read_saved_plans(venue, orga)`
  SECURITY DEFINER sur `auth.uid()`, ouverte à `authenticated`, policy réécrite dessus ; helpers privés inchangés). Smoke
  annulé `scripts/demo/smoke-vip-saved-plans-read.sql` : SMOKE_OK (propriétaire 2/2, inconnu 0), prod inchangée vérifiée.
  **Non appliquée.** Tant qu'elle ne l'est pas, la fenêtre dit honnêtement « Tes plans enregistrés n'ont pas pu être
  chargés » avec « Réessayer » (capture 36), jamais une liste vide muette.
- (b) « Enregistrer » ne se grise que si rien n'a changé (la signature couvre tout le plan et la photo) ; il dit alors
  « Déjà enregistré : rien n'a changé depuis. En garder une copie » (lien vers Mes plans) (capture 35).
- (c) Grille de cartes : miniature `VipFloorPlan` aux couleurs des catégories, nom, nombre de tables, date ; « Appliquer »
  (double validation existante qui dit ce qui est remplacé), « Renommer », « Supprimer », « Remplacer par le plan actuel ».
  En tête « Enregistrer le plan actuel sous… » (nom manquant = dit sous le champ). État vide dessiné. Capture 37 : jouée
  en substituant la réponse 403 dans le navigateur par les vraies lignes de démo (rien écrit en base).
- Plan de test « Test intégration » créé puis supprimé ; base démo : seul « Plan Pampa 1 ».

**1 · Carte › « Voir la carte » (fait).** « Ce que voit le client » vit dans un cadre de téléphone : colonne fixe de 390 px à
droite dès `lg` (collante), défilement dans l'écran du téléphone, `data-theme-island="dark"` ; sous `lg`, bouton « Voir ce
que voit le client » qui ouvre le même cadre dans un panneau latéral. Même composant que la réservation (`VipMenuPreview`,
réglage liste / visuel respecté). La feuille « Voir la carte » du mode visuel s'ouvre DANS l'écran du téléphone
(`SheetContent` accepte un `container`, la feuille y est non modale, l'écran porte un `transform`). Captures 38 à 40.

**2 · Photo de bouteille (fait).** Le recadreur existait déjà (`BottleImageEditor` : glisser, zoom, cadre 3:4 identique à la
vignette, export WebP 600 × 800 par `composeBottleBlob` avant l'envoi). Ajouté : étape nommée « Cadre la photo… » à l'ajout,
vignette client en direct (photo cadrée, nom, marque, prix ; « — » sans prix, « Inclus » à 0 €), point ⓘ « Photo
recommandée » (vignette 3:4 en WebP 600 × 800 px, source ≥ 1200 × 1600 px, 10 Mo maximum JPEG / PNG / WebP, fond sombre ou
transparent, bouteille seule et droite), refus d'un fichier de plus de 10 Mo. Captures 41 et 42.

**Vérifications.** tsc 0 erreur ; vitest `src/vip` 166/166 ; eslint des fichiers touchés : aucun problème.

## 11. Contrôle complet avant publication (11/12)

Build servi en local (port 4180, `vite preview`), base de prod, périmètre démo ; drapeau à faux puis à vrai.

**Vérifications.** tsc 0 erreur · vitest 229 fichiers, 2665/2665 · lint 0 erreur (341 avertissements) · build OK ·
`check-selects.py` 1187 sélections, 0 en erreur · `deno-check-edge.py` OK pour les 8 fonctions vérifiées.

**Fonctions edge à redéployer** (diff contre `main`) : `accept-staff-invitation`, `demo-login`, `invite-staff`,
`send-push-notification`, `yuno-assistant`, `owner-assistant` (via `_shared/console-help-articles.ts`). `_shared/auto-push.ts`
n'ajoute que les quatre clés `vip_host_*`, lues par `send-push-notification` seule : les 19 autres fonctions qui l'importent
(cancel-ticket, cart-abandonment-check, door-manifest-preload, guest-list-manage, inactivity-reminder,
notify-dj-booking-request, notify-event-waitlist, notify-split-proposal, owner-refund, process-scheduled-campaigns,
promoter-add-guest, promoter-payout-notify, send-missed-you, send-next-event-recommendation, staff-cancel, stripe-webhook,
verify-table-payment, verify-ticket-payment, weekly-digest) ne changent pas de comportement. Au commit de bascule,
`yuno-assistant` et `owner-assistant` sont à redéployer une seconde fois (miroirs du drapeau).

**Corrigé pendant le contrôle (un commit chacun).**
- Réservation de table : sans `?zone=` dans l'adresse (ouverture depuis `LiveTablesUpsell`), une table d'une autre catégorie
  se choisissait au prix de la formule ; le plan reçoit désormais la catégorie de la formule (`activeZoneId`). Défaut présent
  sur `main`. Captures 43 / 44.
- Plan : « Appliqué à » ne propose plus les soirées passées.
- Serveur VIP : la fiche d'une réservation pas encore installée suit le minimum de la réservation (modifié, « minimum levé »).
- Serveur VIP : filtres de la prise de commande en codes bruts (« champagne », « rum », « mixer ») → noms de famille ;
  « 0 article(s) » et dix autres textes « (s) » accordés au nombre. Capture 52.

**Vu.** Page publique de réservation (choisir une table, table prise non cliquable, changer de catégorie, table trop petite,
formule réglée sur place jusqu'à « Confirmer la réservation », non confirmée) · parcours billets jusqu'à « Vos infos » ·
`/q/` code 123, prénom Paul, FR / EN / ES · `/vip-host` : pré-place avant l'ouverture et installation après, double
validation, commande, livraison, addition, libération (code fermé) · anciennes pages ouvertes (drapeau faux) · drapeau vrai :
menu VIP club, organisateur, manager ; six pages club ; Réservations, Ce soir, Tables et tarifs de « Rooftop Session » ;
six anciennes adresses redirigées avec leurs paramètres, dont `/owner/vip-service?tab=reservations` ; Mes plans enregistrés
(grille réelle, enregistrer, appliquer, supprimer) ; minimum modifié puis levé ; aperçu téléphone de la carte ; point ⓘ de
la photo · thème clair (Ce soir, Tables et tarifs) · largeur téléphone (Réservations, Ce soir) · régressions : accueils
club et organisateur, Soirées, Commandes › Tables VIP, page publique d'une soirée, écran du videur, `/auth`.

**Pas vu / limites.** Vente au comptoir sans table : non proposée dans l'app (« elle passe par la caisse du bar »).
Aucune soirée à venir sans tables dans la démo : parcours billets joué sur une soirée avec tables. Aucune formule
« sur place » à venir : Floor passée en « sur place » le temps du test, puis remise en ligne. Recadrage de la photo joué
le 10/12 sur le même code (l'injection de fichier échoue sous `vite preview`). Observations hors branche : onglet
« Diamond » (formule inactive) sur la sélection des billets ; titre tronqué de l'en-tête commun de la Console sur téléphone.

## 12. Publication suspendue : corrections avant le drapeau (12/12)

Le commit du drapeau du §11 est retiré ; les corrections ci-dessous passent avant, une par commit, et le drapeau
revient en dernier, seul. Rien poussé, rien déployé, migration non appliquée.

| # | Point | Verdict | Correction | Preuve |
|---|---|---|---|---|
| 1 | Refus de la base retentés 5 fois, file bloquée | Confirmé | `de524893` : seule une vraie panne (pas de réponse, délai, 408/425/429, 5xx) se réessaie ; toute réponse métier est un refus définitif, traduit ×3, la file continue. Messages en clair de la base relevés en prod et rangés sous un code (table prise, catégorie complète, table bloquée, convives, formule, supplément, article retiré…) ; « table prise » et « placement / convives changés » ouvrent « un collègue est passé avant ». Même lecture côté Console (`reservations/actions.ts`). | Tests sur la liste complète des messages (33 cas × avec / sans statut HTTP) + test « un refus ne bloque pas la file » |
| 2 | Second moment de la soirée jamais écrit | Confirmé | `cb4492a0` : identifiant neuf à chaque ouverture de la feuille, stable tant qu'elle est ouverte | Code |
| 3 | Table demandée par un client montrée libre | Confirmé | `da60fe6a` : `holdsByRequest` (miroir de `_vip_table_holder`) ; la table est « réservée » (état et légende existants) à la Console et dans l'app, plus proposée comme libre | Test unitaire (attente, acceptée, refusée, placée ailleurs, annulée) |
| 4 | « À régler » / « reste inclus » recalculés à la Console | Confirmé | `79294a84` : lus dans `balance` (`_vip_table_balance`) : fiche de table de Ce soir, « Terminer », placement depuis Réservations. Recherche faite : plus aucun recalcul (total − acompte) dans un écran VIP ; `onSiteDue` ne reste qu'en repli quand la base ne rend pas `balance` | Code |
| 5 | « Commande acceptée » sur conflit ou envoi gardé | Confirmé | `8095ced3` : `res.status === 'done'`. Revue de tous les `s.done(...)` : les autres testaient déjà le retour ou suivent un appel qui lève | Code |
| 6 | Double validation manquante | Confirmé | `9de97cc7` : « Nouveau code » (table, client, code actuel, l'ancien code ne marche plus, chaque téléphone doit retaper le code ; le nombre de téléphones connectés n'est pas rendu par la base, donc pas affiché) ; « Enregistrer » une commande prise (table, articles, total, effet sur le reste inclus) | Capture 54 (non confirmée : le code démo 123 reste) |
| 7 | Ouverture sans réservation hors droits d'argent ; table voisine bloquée | Confirmé | `b8909ab6` + migration `20270109100000` : sans accès à l'argent, minimum de la catégorie ou d'une formule active seulement (écran ET base, `vip_minimum_not_allowed`) ; table voisine bloquée refusée (`vip_table_blocked`). Ouvrir une table bloquée reste possible (choix de l'écran, signalé). | Smoke annulé répété en prod : `SMOKE_OK` (manager 0 € et 250 € refusés, 600 € accepté ; owner 250 € accepté ; voisine bloquée refusée ; `vip_qr_open` rend l'id) ; fonction en prod inchangée vérifiée après |
| 8a | Jeton redessiné à chaque « Continuer » ; e-mail perdu sur rejeu | Confirmé | `5b41308a` : un jeton par ouverture ; sur rejeu l'e-mail part une fois | Code |
| 8b | Geste mis derrière la file sans relecture | Confirmé | `3cb6e41b` : `GestureOutbox.onFlush`, tout vidage prévient l'écran | Test unitaire |
| 8c | Scan : panne lue « QR inconnu », table trouvée par numéro | Confirmé | `3f9286c0` : erreur lue (« impossible de lire, vérifie la connexion ») ; table par id (rendu par `vip_qr_open` depuis 20270109100000), repli numéro + catégorie seulement si une seule table correspond | Code + smoke |
| 9 | « Nouveau code » après un déplacement | **Infirmé** | Aucune : `_vip_open_session` ferme la session de l'ancienne table (raison `moved`) et tire un nouveau code ; le texte est juste | Définition de la fonction en prod |
| 10 | Bloc argent visible d'un responsable sans droits | Confirmé | `e1965867` : bloc seulement pour qui voit l'argent | Capture 57 : `manager@womber.fr`, ajout manuel « Paul », aucun montant |
| 11 | Rond de l'interrupteur sombre en thème clair | Confirmé | `c9564683` : `#fff` | Capture 55 : rond `rgb(255,255,255)` en thème clair |
| 12 | Deux 403 à chaque chargement complet | Confirmé, **hors branche** | Aucune : `venues?select=product,extra_products` et `venues?select=product` (lecture du produit du compte, `src/lib/crmProduct.ts`). Identiques sur yunoapp.eu (main) | Relevé réseau sur 4180 (branche) et sur yunoapp.eu |
| 13 | « 4 personnes entrées » contre « 0/0 VIP entrés » | Confirmé | `a423377a` : l'app lit `figures.entered` / `figures.expected` (`_vip_event_figures`, définition de la Console) | Capture 53 : « 4/4 VIP entrés » |
| 14 | Aperçu « Page visuelle » : une ligne sur fond vide | Confirmé | `71fa64e1` : carte ouverte dépliée dans le téléphone (`initialOpen`, montée une fois l'écran connu) | Capture 56 |

### À noter, sans corriger maintenant

- **Masquage de l'argent limité à `vip_tonight`.** Un serveur (rôle `vip_host`) lit encore par l'API
  `table_reservations` (prix, acompte, remboursement), `vip_consumptions`, `vip_table_orders` (totaux) et
  `vip_activity.detail` : c'est déjà le cas sur main. Correction propre : retirer à `authenticated` le SELECT de
  table sur ces quatre tables et le rendre par colonnes (modèle de `organizer_profiles`, 20260927120000), les colonnes
  d'argent n'étant lisibles que par `_vip_sees_money` via des RPC ; `vip_activity.detail` passe par un filtre
  (`_vip_activity_public`) qui retire les montants. Coût : une migration de droits + relecture de chaque `select`
  direct de ces tables dans le front (Console, app Pro, checkout, porte ; `check-selects.py` les liste), environ une
  demi-journée, et le piège connu : toute colonne ajoutée ensuite doit être accordée explicitement.
- **Code de table : 12 essais ratés ferment le code pour toute la table.** Quiconque a le QR peut le verrouiller
  (déni de service sur la commande par QR, pas de fuite). Pistes : compter les essais par appareil (déjà en
  `device_hash`) et ne verrouiller que l'appareil, la table ne se fermant qu'au-delà d'un seuil d'appareils distincts.
- **`vip_record_sale` n'a pas d'écran** (vente au comptoir VIP sans table) : la vente sans table passe aujourd'hui
  par la caisse du bar.
- Je ne suis en désaccord avec aucun point, sauf le 9 (infirmé ci-dessus).
