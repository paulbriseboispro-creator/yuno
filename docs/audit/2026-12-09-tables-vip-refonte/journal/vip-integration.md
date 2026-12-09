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
| **Articles rapides** (`vip_quick_items` : bouteille / extra / service à prix fixe, onglet Staff) | rien : la nouvelle app serveur encaisse sur la carte et à montant libre (`vip_record_sale`) | **manque** — D-I1 |
| **QR du menu VIP** (`VipQRCodeSection`, Paramètres) | QR par TABLE (impression depuis Plan de salle) | remplacé ; l'ancien QR pointe sur `/vip-menu`, route du pilier boissons en pause |
| **Remboursement PARTIEL** (`RefundReasonDialog`) | fiche : annulation + remboursement total seulement | **manque** — D-I2 |
| **« Lever le minimum »** / modifier le minimum d'une réservation | rien | **manque** — D-I2 |
| Vue d'ensemble : top clients, heures de pointe, CA tables | Analyses (règle « pas de chiffre calculé au front ») | volontairement hors des pages VIP |
| Tuile manager « Service VIP » | tuile « VIP » (ouverte aussi au manager Service VIP) | fait par l'intégration |

## 6. Plan de bascule (préparé, NON fait : `VIP_REFONTE_LIVE` reste à `false`)

Prérequis : D-I1 et D-I2 tranchés (ou acceptés comme manques), un vrai paiement de table à 1 € rejoué en prod après
le déploiement du front (le socle le demande depuis le début), un compte manager démo pour voir les trois Consoles.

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
   l'aveugle). Ne PAS toucher `src/lib/vipTableApi.ts` (Réservations s'en sert) ni `ServiceFloorPlan` /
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
