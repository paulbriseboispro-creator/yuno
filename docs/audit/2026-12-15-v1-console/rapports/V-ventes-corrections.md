# Vague 3 · Ventes : corrections de la revue

Suite de `revues/vague-3-ventes.md`. Aucune règle d'argent nouvelle, aucune migration, rien dans
`supabase/functions` hors `_shared/console-help-articles.ts`, `fees.ts` intact.
Vérifié : `npx tsc -p tsconfig.app.json --noEmit` (0 erreur), `npx vitest run` sur `unifiedOrders`, `paymentsPage`,
`crmEventIsolation`, `vipNavPlacement` (tout vert, 11 tests dans `unifiedOrders`), `npx eslint` sur les fichiers
touchés (0 erreur, 2 avertissements « fast refresh » déjà présents dans `org-sidebar.tsx`). Rien vu à l'écran.

## Bloquant

| # | Constat | Corrigé comment | Où |
|---|---|---|---|
| B1 | `Btn` sans référence sous `DropdownMenuTrigger asChild` : menu d'export hors écran | `Btn` et `PillButton` en `forwardRef<HTMLButtonElement>`, ref transmise, `className` et `style` fusionnés (plus écrasés). Les deux seuls `asChild` des deux dossiers (`ExportMenu.tsx:51`, `OrderDrawer.tsx:128`) ont `Btn` pour enfant : couverts. Aucun `asChild` dans `src/components/payments`. | `src/components/orders/unified/ui.tsx:76-92`, `:108-128` |

## Importants

| # | Constat | Corrigé comment | Où |
|---|---|---|---|
| I1 | Aide et assistant décrivent l'ancienne page | Assistant : `orders-page` réécrit (une liste, filtre Tout / Billets / Tables VIP / Guest List, quatre chiffres, tiroir, « Rembourser », « Historique des remboursements », export en haut) ; `refund-management` réécrit (depuis la commande, trois étapes quoi / combien / pourquoi, phrases de refus, historique par le bouton du haut, chemin de secours manager / équipe), `path` → `/owner/orders` ; `print-export-lists` (plus d'onglets) ; `stripe-connect` (frais absorbés, sens de « Net versé »). Mode d'emploi ×3 : `ohelp.pg.orders.desc/s1b/s2b/s3b/s4h/s4b/s6b`, `ohelp.pg.refunds.desc/s1b/s2b/s3b/s4b/s7b`, `ohelp.org.refunds.desc/s1b/s2b/s3b/s5b`, `ohelp.pg.printExport.s1b/s3b`, `ohelp.dashboardOverview.s4b/s7b`, `ohelp.ticketingSetup.s6b` (FR seule, la clé n'existe pas en EN/ES). `ownerHelpContent.ts` inchangé : les liens « Ouvrir » (`/orders`, `/refunds`) restent valables, aucun fil d'Ariane n'en dépend. **À faire hors de cette vague : redéployer `owner-assistant`.** | `supabase/functions/_shared/console-help-articles.ts` (`stripe-connect` l.113, `refund-management` l.367-372, `orders-page` l.557-562, `print-export-lists` l.567) ; `src/i18n/locales/help/{fr,en,es}.ts` |
| I1 bis | `ohelp.org.payments.s6b` décrit un versement Stripe en co-soirée (circuit éteint) | Réécrit ×3 avec `s6h` : une seule partie encaisse en charge directe ; ta part arrive par le virement du contrat Yuno (décompte à 48 h, 7/15/30 jours, « Bien reçu », IBAN de la page) ou comme réglé entre vous ; les chiffres de Paiements sont une part comptable. | `src/i18n/locales/help/{fr,en,es}.ts` (`ohelp.org.payments.s6h/s6b`) |
| I2 | Manager « Remboursements » sans « Commandes », membre orga « Rembourser » sans « Voir les finances » : plus de chemin | Tuile manager rétablie, permission `canManageRefunds && !canViewOrders`. Barre orga : entrée « Remboursements » (`/organizer-app/refunds`, déjà gardée par `PATH_CAPABILITY` → `refund`) retirée par `filterNavGroups` dès que `can.viewFinance` est vrai ; elle ne reste donc que pour qui rembourse sans voir Commandes. Aucun droit nouveau. | `src/pages/ManagerDashboard.tsx:270-282` ; `src/components/org-sidebar.tsx:78-85` (`REFUNDS_FALLBACK_PATH`), `:172`, `:334` |
| I3 | « Net versé · ce qui arrive sur votre banque » promet trop | `pay.kpi.netHint` = « votre part, frais Stripe estimés déduits » (en : « your share, estimated Stripe fees deducted », es : « tu parte, gastos de Stripe estimados descontados »). `pay.shareNote` gardée sous le tableau. Le calcul ne change pas (la seconde option, ne pas déduire Stripe sur une vente encaissée ailleurs, reste une décision pour Paul et la Comptabilité). | `src/i18n/locales/{fr,en,es}.ts` (`pay.kpi.netHint`) |
| I4 | Tuile « Ventes » : billets sans remboursement partiel déduit | `ticketHeadline` passe à `clubAmount(ticketRevenue({…, refund_amount}))`, même règle que les tables. Test : billet payé remboursé de 10 € → 10 € de moins dans « Ventes », compté dans « Remboursé ». | `src/lib/unifiedOrders.ts` (`ticketHeadline`) ; `src/lib/__tests__/unifiedOrders.test.ts:79-100` |

## Mineurs

| # | Constat | Corrigé comment | Où |
|---|---|---|---|
| 1 | « Pas encore entré(e) » écrit sans lire la place | Étape 1 : `EntryState` lit `tk.entryScanned` pour l'acheteur et `p.entered` pour chaque place (« Entré(e) » / « Pas encore entré(e) »). | `RefundFlow.tsx` (`EntryState`, étape 1) |
| 2 | « Déjà remboursé en totalité » pour un reste nul jamais remboursé | `ord.why.refunded` seulement si statut `refunded` ou `refunded > 0` ; sinon nouveau `ord.why.nothingToRefund` (×3). Test billet à 0 €. | `OrderDrawer.tsx` (`footerNote`) |
| 3 | Table réglée sur place : « Rembourser » proposé puis refus serveur | `payment_mode` lu (déjà dans le `select *`), `TableSource.paymentMode`, `refundBlock` rend `onSite` ; phrase `ord.why.onSite` (×3). Test ajouté. | `src/lib/unifiedOrders.ts` (`refundBlock`), `useUnifiedOrders.ts` (`fetchTables`), `OrderDrawer.tsx` |
| 4 | Erreurs serveur affichées en anglais | `refundErrorCode` (pur, testé) reconnaît les messages d'`owner-refund` ; `RefundFlow` les traduit (`ord.err.*` ×3, `refund.noStripeId`, `refund.blockedSupport`, `ord.why.collectedBy`), un message inconnu reste lisible derrière une phrase traduite. | `src/lib/unifiedOrders.ts` (fin), `RefundFlow.tsx` (`errorText`) |
| 5 | Frais Stripe recalculés à part (0,25 € sur 0 €) | `estimatedStripeFee` délègue à `calcStripeFee` de `fees.ts` (0 sur un montant nul). Test ajouté. | `src/lib/unifiedOrders.ts` (`estimatedStripeFee`) |
| 6 | Aide : taux écrits en dur ; « ne sortent pas de ta part » faux si frais absorbés ; `pay.calc.note` idem | Absorption dite partout : `pay.calc.note` ×3, `ohelp.org.payments.s4b` ×3, `ohelp.stripeConnect.s3b` ×3, article `stripe-connect`. **Non corrigé** : les taux restent écrits dans les textes d'aide (une clé i18n ne lit pas une constante, et `_shared` ne peut pas importer `fees.ts`) ; ils sont identiques aux constantes du jour (4 %, 0,99 €, 0,49 €, 1,5 % + 0,25 €). | `src/i18n/locales/{fr,en,es}.ts`, `help/{fr,en,es}.ts`, `console-help-articles.ts:113` |
| 7 | Échec total : note ambre + « Aucune commande » | `failedAll` dans `useUnifiedOrders` ; la page montre « Les commandes n'ont pas pu être chargées. » + « Réessayer » (`common.retry`), le squelette revient pendant le nouvel essai. | `useUnifiedOrders.ts`, `UnifiedOrders.tsx` (bloc `data.failedAll`) |
| 8 | Lignes cliquables sans rôle de bouton | Le nom est un vrai `<button>` (`aria-label` nom · type, anneau de focus) ; la ligne garde le clic souris, plus de `tabIndex` ni d'`aria-label` sur le `<tr>`. | `UnifiedOrders.tsx` (corps du tableau) |
| 9 | Tiroir fermable en plein envoi | `RefundFlow` remonte `busy` (`onBusyChange`) ; tant qu'il est vrai, Échap, clic hors du tiroir et `onOpenChange` ne ferment rien, « Fermer » est désactivé. | `RefundFlow.tsx`, `OrderDrawer.tsx` |
| 10 | « elle seule » ambigu | `ord.why.collectedBy` : « seule cette partie peut la rembourser » (en : « only that party », es : « solo esa parte »). | `src/i18n/locales/{fr,en,es}.ts` |
| 11 | Récap : libellé et valeur ne se répondent pas | Lignes « {nom} · montant » et « Commande · {tarif} » (`ord.rf.recapSale` ×3), puis la phrase « Sur sa carte, sous 5 à 10 jours » seule dessous. | `RefundFlow.tsx` (étape 3) |
| 12 | Plafond PostgREST de 1 000 lignes | `fetchAllRows` sur les trois sources (billets, tables, inscrits) ET sur les soirées et parts de la guest list, mêmes filtres, ordre stable `created_at desc, id desc` (`id` pour soirées et parts). Arrêt à `ORDERS_SOURCE_CAP` = 20 000 par source, note « Affichage limité aux 20 000 commandes les plus récentes de chaque type » (`ord.capped` ×3). | `useUnifiedOrders.ts` (`readAll`, `*Query`), `UnifiedOrders.tsx` |
| 13 | Sans club, chargement sans fin | Le hook rend `loading: enabled && loading`. | `useUnifiedOrders.ts` (retour) |
| 14 | `/manager/orders` sans `canViewOrders` ; `entry_scanned` non revérifié par `owner-refund` | **Non corrigé**, hors périmètre (déjà présent avant, et `owner-refund` est une fonction edge interdite ici). À reprendre dans un lot routes manager / serveur. | `App.tsx:1183` ; `supabase/functions/owner-refund` |
| 15 | `OrgStripeConnectCard.tsx` sans appelant | Supprimé (aucun import dans `src` ni `supabase`). | `src/components/organizer-app/OrgStripeConnectCard.tsx` |

## Squelettes

Commandes passe `variant="list"` (`OwnerOrders.tsx:58,60`, `UnifiedOrders.tsx`) ; Paiements passe `variant="stats"`
(`PaymentsPage.tsx:55`, `OwnerBilling.tsx:54`). Conforme, rien à changer.

## Non traité (écarts avec la maquette, hors liste « à corriger »)

- Montant en tête du tiroir d'une table = `total_price` (sans frais de gestion), maquette 300 + 12.
- « Commandé le » dans le bloc soirée, pas le bloc client.
- « Frais de service » au lieu de « Frais de service Yuno, payés par le client » (faux si le pro absorbe : à trancher).
- Clés d'aide mortes non relues : `ohelp.refundMgmt.*`, `ohelp.refundPolicy.*` (aucun article ne les affiche).
- Captures d'aide `owner-orders.webp`, `owner-refunds.webp`, `org-refunds.webp`, `owner-stripe-connect.webp`,
  `org-payments.webp` : montrent les anciennes pages, à refaire.

## Suite : régression de 36 s après la levée du plafond (chargement progressif)

Mesuré par la coordination sur le compte démo (≈ 12 000 billets) : la page attendait toutes les pages avant de
s'afficher, et ces pages étaient lues l'une après l'autre, à environ 3 s chacune. Corrigé dans
`src/components/orders/unified/` et `src/lib/unifiedOrders.ts` seulement. Les requêtes gardent les mêmes filtres et
les mêmes colonnes.

| Demande | Fait | Où |
|---|---|---|
| Rendre dès la 1re page | `loading` est vrai tant que la PREMIÈRE page de chacune des trois sources n'est pas arrivée (les plus récentes, comme avant la levée du plafond). Ensuite, la page s'affiche. Les pages suivantes s'ajoutent par `mergeById` : ajout à la fin, une ligne déjà vue est remplacée à sa place, jamais doublée. Filtres, tri, `limit` d'affichage et tiroir ouvert (clé `kind:id`) vivent dans l'écran et ne sont pas réinitialisés. La liste ne grandit que vers les commandes plus anciennes, donc le défilement ne saute pas. | `useUnifiedOrders.ts` (`startSource`, `continueSource`), `unifiedOrders.ts` (`mergeById`) |
| Ligne de progression, chiffres « partiels » | Sous les quatre chiffres : « Chargement des commandes plus anciennes… {n} chargées » (`ord.loadingOlder` ×3, `role="status"`). Elle disparaît quand tout est chargé. Pendant ce temps, chaque chiffre dit « sur les {n} plus récentes » (`ord.k.partial` ×3) au lieu de sa légende habituelle. Si une page échoue en route, ce qui est déjà chargé reste affiché, avec « … n'ont pas toutes pu être chargées » (`ord.loadingOlderFailed` ×3) et « Réessayer ». Ce bouton reprend la lecture à la page qui a échoué, sans tout relire (`resumeMore`). | `UnifiedOrders.tsx` (sous les KPI), `unifiedOrders.ts` (`ordersProgress`) |
| Deux pages à la fois, sources en parallèle, annulation | `PARALLEL_PAGES = 2` par source, les trois sources lues en parallèle. Chaque lecture porte un identifiant (`run`). Au démontage comme au changement de portée, l'identifiant change : aucune réponse périmée ne modifie l'état, et deux portées ne se mélangent pas. Plafond de 20 000 lignes par source gardé (note `ord.capped`). | `useUnifiedOrders.ts` (`run`, `alive`, `PARALLEL_PAGES`) |
| `?focus=<id>` hors 1re page | Si la commande n'est pas dans les pages déjà chargées, `fetchOne(id)` la lit directement : même requête de portée + `eq('id')`, billets, puis tables, puis guest list. Elle s'ajoute à la liste, et l'effet existant ouvre son tiroir. | `useUnifiedOrders.ts` (`fetchOne`), `UnifiedOrders.tsx` (effet `focusId`) |
| Après un remboursement | Seule CETTE vente est relue (`fetchOne(id, kind)`), plus toute la liste : le défilement et les pages déjà chargées restent. | `UnifiedOrders.tsx` (`onRefunded`) |
| Tests | Fusion incrémentale (ajout, doublon remplacé, offset décalé) et mention partielle (`ordersProgress`). | `src/lib/__tests__/unifiedOrders.test.ts` (« chargement progressif ») |

Pourquoi une page de billets prend environ 3 s : pas à cause d'une colonne lourde. `select=*` sur `tickets` ne
contient ni JSON volumineux ni texte long (le seul jsonb est `collab_split`, petit). Le coût vient plus
probablement de deux choses :
- la pagination par OFFSET : chaque page refait le tri et saute les N premières lignes, donc plus on avance, plus
  la page coûte ;
- le filtre posé sur la table jointe (`events!inner` + `or` sur `venue_id` / `partner_venue_id`), avec deux
  jointures `venues` par ligne.

Une pagination par curseur (`created_at, id` < dernier vu) ou une RPC dédiée réglerait le fond. Je n'y ai pas
touché, ce n'était pas demandé. Rien mesuré en base.

Limite connue : tant que tout n'est pas chargé, « Imprimer / Exporter » ne propose que les soirées déjà chargées.

Contrôles : `tsc` 0 erreur, `vitest` vert (`unifiedOrders` 13 tests, `crmEventIsolation`), `eslint` 0 erreur.
Rien vu à l'écran.
