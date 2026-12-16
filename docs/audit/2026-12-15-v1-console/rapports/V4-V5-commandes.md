# V4 + V5 · Commandes : une seule liste, tiroir, remboursement depuis la commande

## Réponse au point d'attention (étape 1, une case par personne)

**Le remboursement d'UNE place d'un billet n'existe pas dans `owner-refund`.** La fonction ne prend que
`{ items: [{ type, id, amount }], reason }` : un montant sur la VENTE entière (ticket ou table), plafonné par
`refundCapCents` / `planRefund`. Le partage par place (`unitShareCents`, `doorPlaceRefundCents`) n'est utilisé
qu'à la porte (`staff-cancel`). Je ne l'ai donc pas inventé : l'étape 1 montre la vente entière (« Le billet
entier : N personnes », avec la liste des personnes). Rendre « un montant » reste possible à l'étape 2 (« Un
autre montant »), mais c'est un remboursement partiel de la vente, pas l'annulation d'une place : le billet
reste valable et toutes ses places aussi.

Alerte « quelqu'un est déjà entré » : selon la règle actuelle, un billet dont une place a été scannée a
`entry_scanned = true` (le scan d'une place nominative marque le billet), donc il n'est pas remboursable
d'ici. Le tiroir le dit à la place du bouton : « Billet déjà scanné à la porte : il ne se rembourse pas d'ici. »
L'étape 1 n'a donc jamais de personne « entrée » à afficher.

Aucune règle d'argent nouvelle, aucune fonction edge ni migration touchée.

## Fichiers

Créés
- `src/lib/unifiedOrders.ts` : fusion des trois sources, filtres, tri, chiffres d'en-tête (formules extraites
  des trois anciens en-têtes), éligibilité au remboursement, montants proposés.
- `src/lib/__tests__/unifiedOrders.test.ts` (10 tests, verts).
- `src/components/orders/unified/useUnifiedOrders.ts` : les trois lectures d'avant, mêmes requêtes et portées.
- `src/components/orders/unified/UnifiedOrders.tsx` : en-tête, quatre chiffres, filtres, tableau.
- `src/components/orders/unified/OrderDrawer.tsx` : le tiroir (Radix Dialog : focus piégé, Échap, retour du focus).
- `src/components/orders/unified/OrderDetail.tsx`, `useTicketPeople.ts`, `OrderCreditNotes.tsx` : le détail.
- `src/components/orders/unified/RefundFlow.tsx` : trois étapes + écran de fin.
- `src/components/orders/unified/ExportMenu.tsx` : « Imprimer / Exporter » vers les trois exports.
- `src/components/orders/unified/ui.tsx`, `tokens.ts`, `labels.ts`.
- `docs/audit/2026-12-15-v1-console/rapports/V4-i18n.json` : 98 clés `ord.*` (fr / en / es) à fusionner.

Modifiés
- `src/pages/OwnerOrders.tsx` : monte `UnifiedOrders` ; garde la portée organisateur (liste de soirées) ;
  onglet Boissons gardé à part quand `DRINKS_PILLAR_LIVE` (et ouvert par défaut comme avant).
- `src/components/app-shared.tsx`, `src/components/org-sidebar.tsx` : Commandes n'a plus de sous-entrées
  (Billets / Tables VIP / Guest list n'étaient que des filtres de la même liste ; Remboursements retiré).
- `src/pages/ManagerDashboard.tsx` : tuile « Remboursements » retirée.
- `src/lib/__tests__/crmEventIsolation.test.ts` : l'exception déclarée pour la lecture des soirées de la guest
  list suit le code (`useUnifiedOrders.ts` au lieu de `OwnerGuestListOrders.tsx`), même raison.

Supprimés
- `src/components/owner/OwnerGuestListOrders.tsx` (plus aucun import).

Gardés (encore importés ailleurs)
- `OwnerTicketOrders.tsx` : `src/pages/CollabEventSales.tsx`.
- `OwnerVipOrders.tsx` : `src/pages/CollabEventSales.tsx`, `src/components/collab/CollabTablesPreview.tsx`.
- `OwnerRefunds.tsx` et ses composants (`RefundReasonDialog`, `RefundCustomerCard`, `RefundItemCard`) : la page
  reste à `/owner|/manager|/organizer-app/refunds`, avec ses onglets.

## Avant → après

### Les trois listes

| Avant | Après |
|---|---|
| 3 onglets (Billets, Tables VIP, Guest list) | 1 liste, filtre « Tout / Billets / Tables VIP / Guest List » ; `?tab=tickets\|vip\|guestlist` le choisit |
| Recherche billets : nom, e-mail, soirée ; tables : idem ; guest list : + liste | Recherche commune : nom, e-mail, téléphone (sans espaces, 0 national toléré), soirée, liste |
| Statut par onglet | Statut : union (payé, confirmé, inscrit, entré, remboursé, annulé), options selon le type, libellés d'avant |
| Type d'entrée (guest list) | Gardé, visible quand le type est Guest List |
| Tri date / prix (billets, tables), date / nom (guest list) | Tri date / montant / nom pour tout |
| Pas de filtre soirée | Filtre soirée (soirées présentes dans la liste) |
| En-têtes : billets (commandes, billets vendus, CA), tables (réservations, convives, CA), guest list (inscrits, entrés, taux) | 4 chiffres sur la sélection : Commandes, Personnes, Ventes (CA hors frais Yuno), Remboursé ; sous Guest List : Inscrits, Entrés, Taux de venue, Annulés. Mêmes formules, extraites (`ticketHeadline`, `tableHeadline`, `guestHeadline`) |
| Colonnes : client, soirée / zone, total, statut | Client, Type, Soirée, Provenance, Statut, Montant, Date ; sous 640 / 768 / 1024 px les colonnes secondaires se replient sous le nom |
| Pastille de provenance dans la ligne | Colonne Provenance (« Inconnue » si aucune) |
| Remboursement partiel invisible dans la liste | « X € remboursés » sous le statut |
| Bouton d'impression dans chaque onglet | « Imprimer / Exporter » → les trois exports inchangés (la soirée filtrée passe en tête du sélecteur) |
| Lien Remboursements dans le menu | Bouton « Historique des remboursements » en haut (si le rôle rembourse) |
| `?focus=<id>` ouvrait la fenêtre de l'onglet | Ouvre le tiroir de la commande, quel que soit son type |

### Les trois fenêtres de détail → le tiroir

| Champ (avant) | Où dans le tiroir |
|---|---|
| Statut, montant | En tête (badge VIP pour une table) |
| Soirée, date de la soirée | Bloc soirée |
| Créé le, Payé le (billet, table) | Bloc soirée |
| Liste, Entré à (guest list) | Bloc soirée |
| Nom, e-mail, téléphone | Bloc client |
| Convives (table) | Bloc client |
| Genre, code de réservation (guest list) | Bloc client |
| Type d'entrée (guest list, en tête avant) | Bloc client |
| Personnes 2..N d'un billet, « Entré(e) » | Bloc « Personnes du billet » (+ « Pas encore entré(e) ») |
| Articles : N × tarif (+ VIP), frais de service, assurance (billet) | Bloc articles |
| Articles : table · zone (acompte), frais de service, frais de gestion, Remboursé au client, minimum (table) | Bloc articles |
| Avoirs téléchargeables (table) | Sous les articles, pour une table ET un billet remboursé (même RPC) |
| Carte Provenance | Gardée (`SaleSourceCard`) |
| Panneau « E-mail non livré » + renvoi (billet) | Gardé (`TicketEmailBouncePanel`) |
| Nouveau | « Remboursé au client » aussi pour un billet partiellement remboursé |

### Le parcours de remboursement

| Avant (page Remboursements) | Après (tiroir) |
|---|---|
| Choisir une soirée, cocher des ventes | Depuis la commande, bouton « Rembourser » |
| Règle : billet payé non scanné, table `paid`, reste > 0 | Même règle (`refundBlock`) ; sinon une phrase dit pourquoi |
| Droit vente par vente : `owner-refund` action `rights` (par soirée) | Même action, pour CETTE vente (`items: [{ type, id }]`, déjà prévu par la fonction) |
| Messages : encaissée par {name} / par une autre partie, accès assisté, erreur de vérification, table encaissée par l'orga remboursée par le club, Pas d'ID Stripe | Les mêmes (formulés pour une vente) |
| Montant libre, suggestion = reçu − Stripe − déjà rendu | Étape 2 : « Tout le prix » = le reste ; « Le prix moins les frais Stripe » = la suggestion d'avant ; « Un autre montant » borné au reste |
| Raison libre obligatoire | Étape 3 : 5 motifs en un clic qui pré-remplissent, texte libre obligatoire, envoyé au client |
| Appel `owner-refund { items, reason }` | Identique ; `refund_requested:` → info, autres erreurs → toast `type id: erreur` |
| Toast de succès | Écran de fin : montant rendu, e-mail au client, billet annulé ou valable (table remboursée ou valable), avoir s'il existe |

## Ce que je n'ai pas fait / à trancher

- **Remboursement d'une seule place** : n'existe pas côté Console (voir en tête).
- **« Renvoyer l'e-mail »** (maquette) : aucune action serveur ne renvoie un e-mail de vente depuis la Console,
  hors rebond. Le tiroir garde le panneau « E-mail non livré » (corriger + renvoyer), rien de plus.
- **Formule « Ventes » des billets** : reprise mot pour mot de l'ancien en-tête, qui NE déduit PAS un
  remboursement partiel d'un billet encore payé (les tables le déduisent). C'est ce qui était affiché ; à corriger
  plus tard avec `clubAmount(ticketRevenue())` si on veut la règle « remboursement déduit » partout.
- **Tuile `OrgAppOrganization`** (« Remboursements ») : laissée (ce n'est pas la barre latérale). Un manager
  qui a le droit Remboursements mais pas Commandes n'a plus de tuile vers l'historique (adresse et
  notifications toujours valables).
- **Textes** : clés `ord.*` dans `V4-i18n.json`, à fusionner dans `src/i18n/locales/{fr,en,es}.ts`. Avant la
  fusion, l'écran affiche les clés.
- **Aide** : `ownerHelpContent.ts` / `organizerHelpContent.ts` pointent encore sur `/refunds` (lien valable)
  et les articles `ohelp.*` décrivent les onglets et la page Remboursements : à reprendre par l'agent d'aide.
  Idem l'article de l'Assistant Console sur les remboursements.
- Pas de serveur de dev ni de build lancés (consigne) : vérifié par `tsc -p tsconfig.app.json` (0 erreur),
  eslint (0) et vitest (`unifiedOrders`, `crmEventIsolation`, `vipNavPlacement`).

## À regarder à l'écran

1. `/owner/orders`, `/organizer-app/orders`, `/manager/orders` : la liste, les 4 chiffres qui bougent avec les
   filtres, Guest List qui change les chiffres, sombre ET clair.
2. 375 px : colonnes repliées sous le nom, tiroir plein écran, barre du bas collée.
3. `?tab=vip`, `?tab=guestlist`, `?focus=<id d'un billet>` (lien de notification), puis fermeture (le `focus`
   quitte l'adresse).
4. Tiroir d'un billet à 3 personnes : personnes, entrées, bouton Rembourser ; billet scanné : la phrase.
5. Remboursement d'un billet démo : les 3 étapes, « Un autre montant » au-delà du reste (bouton éteint),
   motif pré-rempli puis modifié, écran de fin partiel / total (le refus serveur des comptes démo en aperçu
   doit s'afficher en toast et sous le récapitulatif).
6. Table encaissée par l'organisateur, vue par le club qui tient les tables : la note « vous la remboursez
   depuis son compte Stripe ».
7. « Imprimer / Exporter » : les trois exports, la soirée filtrée en tête.
8. Barres latérales club et organisateur : Commandes sans sous-entrées ; tuiles manager sans Remboursements.
