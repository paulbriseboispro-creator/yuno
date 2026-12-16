# Revue indépendante, vague 3 · Ventes (Commandes V4-V5, Paiements V1)

Revue en lecture seule du travail non commité sur `v1/socle` (16/12). Code lu directement, ancien code relu à
`HEAD`. Commandes vérifiées : `npx vitest run` (unifiedOrders, paymentsPage, crmEventIsolation : 28 tests verts),
`npx tsc -p tsconfig.app.json --noEmit` (0 erreur), eslint sur les fichiers touchés (0 erreur, 2 avertissements
« fast refresh » déjà présents). Aucun écran n'a été ouvert (ni serveur, ni build).

## Verdict par page

- **Commandes : à corriger avant de livrer.** L'argent tient (même appel `owner-refund`, même plafond, même droit
  d'encaisseur, mêmes portées de lecture). Un défaut casse « Imprimer / Exporter » (B1), et l'aide comme
  l'assistant décrivent encore l'ancienne page (I1).
- **Paiements : livrable après deux corrections de texte.** Les chiffres sont exactement ceux de la Comptabilité :
  l'extraction dans `accountingReports.ts` est fidèle ligne à ligne. Le seul vrai sujet est un sous-titre qui
  promet plus que le chiffre (I3).

---

## Bloquants

### B1. « Imprimer / Exporter » ne s'affiche probablement pas : le bouton ne transmet pas sa référence
`src/components/orders/unified/ExportMenu.tsx:51-53` · `src/components/orders/unified/ui.tsx:106-121`

`<DropdownMenuTrigger asChild><Btn …/></DropdownMenuTrigger>`. `Btn` est une fonction sans `forwardRef`. Avec
`asChild`, Radix pose sa référence sur l'enfant. React 18 l'ignore sur un composant fonction (avec un
avertissement en console). Sans cette référence, le menu n'a rien sur quoi s'ancrer. Radix Popper laisse alors le
menu à `transform: translate(0, -200%)` tant que `isPositioned` est faux
(`node_modules/@radix-ui/react-popper/dist/index.mjs:150`) : il s'ouvre hors de l'écran.

Pour le pro, le clic ne fait rien de visible. Il n'a plus aucun accès à la liste de porte, à la feuille de
service VIP ni à la liste de guest list : c'était la seule entrée des trois exports. Le retour du focus à la
fermeture est perdu aussi. Je ne l'ai pas vu à l'écran : c'est déduit du code de Radix. Le premier geste de test
le confirmera ou non.

Correctif : passer `Btn` (et `PillButton`) en `React.forwardRef<HTMLButtonElement, …>` en transmettant `ref`.
C'est le même problème pour `DialogPrimitive.Close asChild` (`OrderDrawer.tsx:128`) : le bouton y marche, mais
l'avertissement reste.

---

## Importants

### I1. L'aide et l'Assistant Console décrivent encore l'ancienne page Commandes et la page Remboursements
- `supabase/functions/_shared/console-help-articles.ts:557-561` (`orders-page`) : « TROIS onglets, un par pilier »,
  « Revenu total et Panier moyen ».
- même fichier `:366-371` (`refund-management`) : « Ventes & finances → Commandes → Remboursements : choisis la
  soirée, coche… ».
- `src/i18n/locales/help/fr.ts:68` (`ohelp.dashboardOverview.s4b`) : « Commandes — Dessous, un pilier par
  entrée : … et Remboursements » (avec un tiret cadratin) ; `:74` (`s7b`) cite « Commandes → Billets » comme
  exemple de sous-entrée ; `:152` (`ohelp.ticketingSetup.s6b`) donne le chemin « Commandes → Remboursements » ;
  `:1678` (`ohelp.org.refunds.s1b`) idem. Les articles `ohelp.pg.orders.*` / `org.orders.*` décrivent les onglets.

Pour le pro, l'aide l'envoie chercher des onglets et une entrée de menu qui n'existent plus, et l'assistant
répond avec l'ancien parcours. Le rapport le signale comme « à reprendre », mais la règle du projet est qu'une
fonctionnalité sans son aide n'est pas finie.

Correctif : réécrire `orders-page` et `refund-management` (rembourser depuis la commande, trois étapes,
historique par le bouton du haut), les clés `ohelp.*` citées ci-dessus dans les 3 langues, puis redéployer
`owner-assistant`.

### I2. Deux profils perdent leur chemin vers les remboursements
- `src/pages/ManagerDashboard.tsx:270-274` : la tuile « Remboursements » est retirée. Un manager qui a
  « Remboursements » mais pas « Commandes » (`canViewOrders`, tuile `:113`) n'a plus aucune entrée vers
  `/manager/refunds` : ni tuile, ni bouton (le bouton « Historique » est dans Commandes, qu'il ne voit pas).
- `src/components/org-sidebar.tsx:163-168` : la sous-entrée « Remboursements » disparaît. Or `/organizer-app/orders`
  exige `viewFinance` (`org-sidebar.tsx:264`, `App.tsx:839`). Un admin d'équipe avec « Rembourser » mais sans
  « Voir les finances » (`capabilitiesFor`, `useActingOrganizer.tsx:84-91`) ne peut plus rien rembourser hors
  lien direct ou notification.

Correctif : garder une entrée « Remboursements » quand le rôle rembourse mais ne voit pas Commandes (tuile
manager conditionnée à `canManageRefunds && !canViewOrders`, entrée de barre latérale conditionnelle). Autre
option : ouvrir Commandes en lecture à ce profil. C'est une décision produit pour Paul.

### I3. Paiements : « Net versé · ce qui arrive sur votre banque » promet trop
`src/i18n/locales/fr.ts:10508-10509` (`pay.kpi.netHint`), calcul `accountingReports.ts:204-222`.

Le chiffre suit la Comptabilité. Il prend la part contractuelle de chaque facture (`getEffectiveSplit`) et ôte
des frais Stripe estimés. Sur une co-soirée réglée par virement, ou « réglée entre vous », la partie qui
n'encaisse pas voit donc sa part en « Encaissé ». Elle voit aussi des « Frais Stripe » qu'elle n'a jamais payés,
et un « Net versé » qui n'arrive pas sur sa banque par Stripe : il arrive par le virement du partenaire. Ce
n'est pas une régression (la Comptabilité calcule déjà ainsi). Mais la phrase « ce qui arrive sur votre banque »
transforme une part comptable en promesse de virement. `pay.shareNote` (« votre part ») ne suffit pas.

Correctif : écrire « votre part, frais Stripe estimés et remboursements déduits ». Mieux : ne pas déduire Stripe
sur une facture dont la vente n'a pas été encaissée sur le compte de l'appelant. Ce second point est une
décision, il faudrait aussi l'appliquer à la Comptabilité.

### I4. La tuile « Ventes » mélange deux formules
`src/lib/unifiedOrders.ts:284-304`.

La part billets ne déduit pas un remboursement partiel ; la part tables le déduit (`clubAmount(tableRevenue())`).
Juste à côté, la tuile « Remboursé » montre ces mêmes remboursements. Un billet remboursé en partie est donc
compté plein dans « Ventes » et aussi dans « Remboursé », alors qu'une table ne l'est qu'une fois. L'écart
existait dans l'ancien onglet Billets, et le rapport le dit. Mais les deux formules tombent maintenant dans une
seule tuile, et la règle du projet est « un revenu affiché = remboursement déduit ».

Correctif : la part billets passe à `clubAmount(ticketRevenue({...}))` (`src/utils/fees.ts:55`), et le test
unitaire suit.

---

## Mineurs

1. **Personnes affichées « Pas encore entré(e) » sans lecture.** `RefundFlow.tsx:205-208` écrit
   `ord.notEntered` pour l'acheteur et pour chaque place, sans lire `p.entered`. Aujourd'hui c'est exact : un
   billet dont une place est scannée est marqué scanné, donc bloqué. Mais une évolution de la porte rendrait le
   texte faux. Lire `p.entered`.
2. **« Déjà remboursé en totalité » pour un reste nul qui n'a pas été remboursé.** `OrderDrawer.tsx:78` montre
   `ord.why.refunded` pour tout `nothingLeft`. Cela inclut un billet payé à 0 € (rien à rendre, jamais
   remboursé). Ajouter un motif « rien à rembourser ».
3. **Table réglée sur place.** Elle est au statut `paid` avec un acompte de 0. Le plafond vaut alors le prix moins
   les frais, et « Rembourser » s'affiche. Le serveur échoue ensuite (« No Stripe payment found »). C'est le même
   comportement que l'ancienne page. Pour bien faire : masquer le bouton si `payment_mode = 'on_site'` (colonne
   non lue par `useUnifiedOrders`).
4. **Erreurs serveur en anglais.** `RefundFlow.tsx:141` affiche
   `ticket abcd1234: Collected by X: only they can refund it` tel quel. C'était déjà le cas avant. Traduire les
   codes connus.
5. **Frais Stripe estimés recalculés à part.** `unifiedOrders.ts:380-383` (`estimatedStripeFee`, 0,015 et 25
   écrits en dur) au lieu de `calcStripeFee` de `fees.ts`. Le résultat est le même au centime près pour un
   montant > 0. Un montant à 0 donne 0,25 € au lieu de 0. Réutiliser `calcStripeFee`.
6. **Aide : taux écrits en dur.** `help/*.ts` (`ohelp.org.payments.s4b`, `stripeConnect.*`) et l'article
   `stripe-connect` écrivent « 4 %, 0,99 €, 0,49 €, 1,5 % + 0,25 € ». Les écrans, eux, lisent les constantes.
   Et « ils ne sortent pas de ta part » est faux quand le pro absorbe les frais (`fee_absorbed`). Même chose pour
   `pay.calc.note` (`fr.ts:10528`) : « payés par le client, en plus du prix ».
7. **Échec total de lecture.** Si les trois lectures échouent, `UnifiedOrders.tsx:156` et `:206` montrent la
   note ambre ET « Aucune commande ». Afficher un état d'erreur avec « Réessayer ».
8. **Accessibilité de la liste.** Chaque ligne `<tr>` est cliquable avec `tabIndex` et `aria-label`, mais sans
   rôle de bouton. Mettre un vrai `<button>` dans la cellule du nom.
9. **Tiroir fermable en plein envoi.** Échap ou un clic sur le voile pendant `busy` ferme le tiroir. Le
   remboursement part quand même (toast vert), mais l'écran de fin est perdu. Bloquer la fermeture tant que
   `busy`.
10. **`ord.why.collectedBy`.** « Vente encaissée par {name} : … elle seule peut la rembourser » : le « elle »
    est ambigu quand {name} est masculin. Écrire « seule cette partie peut la rembourser ».
11. **`ord.rf.recapCard`.** La ligne « Sur sa carte, sous 5 à 10 jours » a pour valeur le nom du tarif : le
    libellé et la valeur ne se répondent pas.
12. **Trois lectures au lieu d'une.** La page lit maintenant billets, tables et guest list à l'ouverture (avant :
    l'onglet actif seulement). Le plafond PostgREST (1 000 lignes par lecture, sans pagination) est inchangé :
    ni mieux, ni pire qu'avant. Un gros club perd toujours les plus anciennes commandes.
13. **Sans club, chargement sans fin.** `useUnifiedOrders.ts:210` : `loading` reste vrai quand `enabled` est
    faux. Ce cas est masqué par la garde de `OwnerOrders`.
14. **Déjà présent, hors périmètre.** `/manager/orders` (`App.tsx:1183`) n'a qu'un `ManagerRoute`, sans
    `canViewOrders`. Le serveur ne revérifie pas `entry_scanned` dans `owner-refund` : la règle « billet scanné »
    ne vit que dans l'écran. C'était déjà le cas avant.
15. **`OrgStripeConnectCard.tsx` n'a plus d'appelant.** À supprimer dans un lot de nettoyage.

---

## Écarts avec la maquette, en plus de ceux du rapport

- Le montant en tête du tiroir d'une table vaut `total_price`, sans les frais de gestion. La maquette montre prix
  plus frais (300 + 12).
- Bloc client : la maquette montre « Commandé le » dans le bloc client. L'écran le place dans le bloc soirée,
  sous « Créé le ».
- Ligne de frais : la maquette dit « Frais de service Yuno, payés par le client ». L'écran dit seulement « Frais
  de service ».
- Signalés par le rapport : choix par personne à l'étape 1, « Renvoyer l'e-mail », sous-titre « Encaissé ».

---

## Vérifié et qui tient

- **Appel `owner-refund`.** Même corps que l'ancienne page : `{ items: [{ type, id, amount }], reason }`, une
  vente à la fois, motif obligatoire (`RefundFlow.tsx:120`). Mêmes traitements : `refund_requested:` en info,
  autres échecs en toast `type id: erreur`. Le droit vente par vente vient de l'action `rights` avec `items`,
  que la fonction gère (`owner-refund/index.ts:283-308`). L'accès assisté (`blocked: support_session`) est
  traité avant « encaissée par… ».
- **Éligibilité.** Billet `paid` non scanné, table `paid`, reste > 0 : identique à `OwnerRefunds.fetchItems`.
  Le plafond et le reste viennent de `_shared/sale-refund.ts` (la règle du serveur). La suggestion « moins les
  frais Stripe » donne le même résultat que `RefundReasonDialog` (montant débité d'une table = acompte + frais).
- **Montant envoyé.** Virgule ou point, espaces retirés, arrondi au centime. Négatif, nul ou illisible : refusé.
  Au-delà du reste : refusé (`amountValid` compare en centimes). Le serveur re-plafonne de toute façon
  (`planRefund`). Double clic : le bouton passe à `disabled` au premier clic, et le serveur pose un verrou
  conditionnel avec une clé d'idempotence `prev:cumul`. Deux appels simultanés ne rendent pas deux fois.
- **Table encaissée par l'organisateur, remboursée par le club.** La note `ord.rf.onBehalf` à l'étape 1 et la
  demande `refund_requested` (note dans le tiroir) sont conservées.
- **Bouton masqué sans droit.** `useCanRefund` faux : ni appel `rights`, ni bouton. Encaisseur différent :
  phrase « encaissée par ». Erreur de vérification : `refund.rightsError`.
- **Portées de lecture.** Billets et tables : mêmes `select`, mêmes statuts, même filtre club
  (`venue_id` OU `partner_venue_id`) ou orga (`event_id IN`). Guest list : même chaîne soirées → parts → noms →
  inscrits. Rien n'est élargi. Une portée orga vide ne lit rien.
- **Champs des trois anciennes fenêtres.** Tous repris dans le tiroir : statut, montant, VIP, soirée, dates de
  création et de paiement, liste, heure d'entrée, nom, e-mail, téléphone, convives, genre, type d'entrée, code,
  places 2..N avec « Entré(e) », articles et frais, remboursé, minimum, avoirs, provenance, e-mail rebondi.
  Filtres, tris, recherche, exports (mêmes constructeurs) et compteurs gardent leurs formules.
- **Navigation.** `?tab=tickets|vip|guestlist` choisit le filtre et `?focus=` ouvre le tiroir quel que soit le
  type. `?tab=drinks` retombe sur la liste quand le pilier dort. Les liens de `notifications.ts` (542-569, 615,
  618) et `/…/refunds` restent valides ; `/manager/refunds` existe toujours. Le bouton « Historique » suit
  `basePath`.
- **Comptabilité.** `buildAccountingReports` et `summarizeReports` sont l'ancien `fetchAll` / `totals` à
  l'identique (seul ajout : `refundCount`, hors des totaux). `OwnerAccounting` les appelle avec les mêmes
  paramètres de portée et de période.
- **Portée et droits de Paiements.** Côté club, la route propriétaire passe le club ; côté orga, les chiffres
  sont lus sur `acting.organizerId` et seulement si `can.viewFinance` (route fondateur). Le compte Stripe et
  l'IBAN restent lus sur `user.id`, comme avant.
- **Le reste de Paiements.** Les quatre états du compte, les boutons, `StripeCountryField`, les toasts de retour
  `?stripe=` et `?subscription=` et l'IBAN (`CollabIbanCard` déplacée telle quelle) sont conservés. Aucune
  phrase ne dit plus que Yuno « prend une commission » (article `stripe-connect` réécrit). Les écrans lisent les
  taux dans `fees.ts` / `SERVICE_FEE_RATES`.
- **Textes et thème.** Les 327 clés appelées par ces fichiers existent en fr, en et es. Pas de blanc ni de noir
  en dur dans les nouveaux écrans, hors le voile du tiroir. Pas de mot « Owner » visible. Pas de tiret cadratin
  dans les clés `ord.*` / `pay.*`.

## Non vérifié

- Rien n'a été vu à l'écran : rendu clair / sombre, 375 px, défilement du tiroir, place réelle du menu
  d'export (B1), double marge possible de `PaymentsPage` (`px-4 … lg:px-8`) dans la mise en page de la Console
  Organisateur.
- Aucun remboursement réel : ni Stripe, ni `refund_requested`, ni avoir créé après coup.
- Le contenu exact de `get_accounting_invoices` côté base (non relu), et les chiffres Paiements contre
  Comptabilité sur un vrai compte.
