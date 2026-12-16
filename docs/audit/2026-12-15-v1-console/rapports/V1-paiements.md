# V1 Paiements : rapport

Refonte de la page « Paiements » selon la maquette validée « direction B »
(`maquettes/ventes.html#payB`). Une page commune club + organisateur, montée par
deux enveloppes minces. Aucune migration, aucune RPC, aucune formule d'argent neuve.

## Fichiers

Créés
- `src/components/payments/PaymentsPage.tsx` : la page commune (en-tête, bande d'état, chiffres, tableau, carte de calcul, dépliants, pied).
- `src/components/payments/AccountStatusBand.tsx` : l'état du compte en une ligne (s'agrandit en carte sans compte).
- `src/components/payments/PayoutSummary.tsx` : quatre chiffres, tableau « Par soirée », état d'erreur.
- `src/components/payments/FeeExampleCard.tsx` : « Comment c'est calculé » + composant `Fold` (`<details>` natif).
- `src/components/payments/usePayoutSummary.ts` : les chiffres des 30 derniers jours.
- `src/components/payments/CollabIbanCard.tsx` : la carte IBAN, déplacée telle quelle depuis `OrgAppPayments.tsx`.
- `src/components/payments/ClubSubscriptionSection.tsx` : l'abonnement club déplacé tel quel, rendu seulement si `SUBSCRIPTIONS_ENABLED`.
- `src/components/payments/types.ts` : `PaymentAccount` (ce que chaque enveloppe passe à la page).
- `src/lib/accountingReports.ts` : le calcul de la Comptabilité, extrait de `OwnerAccounting.tsx` sans changer son résultat.
- `src/lib/paymentsPage.ts` : règles pures (`paymentAccountState`, `feeExample`, `payoutRows`, `last30DaysFrom`).
- `src/lib/__tests__/paymentsPage.test.ts` : 12 tests (états, exemple à 20 €, miroir `SERVICE_FEE_RATES` ⇄ `_shared/commission.ts`, net par soirée = bande de la Compta).

Modifiés
- `src/pages/OwnerBilling.tsx` : enveloppe club (hooks Stripe du club, toasts `?stripe=` / `?subscription=`, abonnement en pied).
- `src/pages/organizer-app/OrgAppPayments.tsx` : enveloppe organisateur (hook Stripe orga, toast `?stripe=`, dépliant IBAN).
- `src/pages/OwnerAccounting.tsx` : lit désormais `fetchAccountingReports` / `summarizeReports` (même code, déplacé).
- `src/i18n/locales/{fr,en,es}.ts` : 61 clés `pay.*`, insérées après `plan.payments`.
- `src/i18n/locales/help/{fr,en,es}.ts` : `ohelp.stripeConnect.s2b/s4b/s5b` (club) et `ohelp.org.payments.s2b/s3b/s4b` (organisateur).
- `supabase/functions/_shared/console-help-articles.ts` : article `stripe-connect` réécrit (nouvelle page, et plus de « Yuno prend sa commission »).

`fees.ts` n'a pas été touché (ses constantes `STRIPE_PERCENT` / `STRIPE_FIXED` étaient déjà exportées).

## D'où vient chaque chiffre

Source unique : la RPC `get_accounting_invoices` (celle de la Comptabilité), fenêtre `now − 30 j → now`
(`usePayoutSummary.ts:45`, `paymentsPage.ts` `last30DaysFrom`), lue par `fetchAccountingReports`
(`accountingReports.ts:281`), puis `buildAccountingReports`, le code exact de l'ancienne `OwnerAccounting.fetchAll`.

| Chiffre | Formule | Où |
|---|---|---|
| Encaissé | Σ part TTC = (montant facturé − frais Yuno réellement prélevés) × part de co-production | `accountingReports.ts:211` (`resolveYunoFee`), `:214` |
| Frais Stripe | Σ `calcStripeFee(montant facturé)` × part (estimé 1,5 % + 0,25 €) | `accountingReports.ts:221`, `fees.ts:26` |
| Remboursements | Σ `refund_amount` de la vente × part | `accountingReports.ts:222` |
| Net versé | Encaissé − Stripe − Remboursements | `accountingReports.ts:301` (`summarizeReports`) |
| Nombre de remboursements | ventes de la fenêtre qui portent un `refund_amount` > 0 | `accountingReports.ts` (`refundCount`, champ AJOUTÉ, n'entre dans aucun total) |
| Par soirée | les mêmes quatre grandeurs, par rapport de soirée, net = ttc − stripe − refund | `paymentsPage.ts` `payoutRows` |
| Exemple 20 € | frais Yuno = `calculateServiceFee(20,'tickets',asso)` ; Stripe = `calcStripeFee(prix + frais Yuno)` ; reçu = prix − Stripe | `types/ticketing.ts:285-296`, `fees.ts:16-26` |

Écart avec la consigne : la consigne citait `payoutStrip` de `fees.ts`. La Comptabilité ne l'utilise pas
(elle calcule sur les factures, voir ci-dessus) ; `payoutStrip` ne sert qu'à `useAnalyticsData`. Pour que
Paiements et Comptabilité disent exactement la même chose, la page suit la Comptabilité. Conséquences de
cette source, à connaître : la fenêtre porte sur la date de la FACTURE (= l'achat), pas sur la date de la
soirée ; seules les ventes facturées (payées en ligne) comptent ; une soirée partagée affiche votre part.

Droits : club, la route est réservée au propriétaire (`OwnerRoute`) ⇒ `canSeeMoney`. Organisateur,
`canSeeMoney = useActingOrganizer().can.viewFinance` (la route exige déjà `manageOrganization`, donc fondateur).
Sans droit, `usePayoutSummary` ne lit rien et la page ne montre que l'état du compte et la carte de calcul.
Portée orga des chiffres : `acting.organizerId`. Le compte Stripe et l'IBAN restent lus sur `user.id`, comme
avant (ils appartiennent à la personne ; sur cette route fondateur seul, les deux ids sont égaux).
Il n'existe pas de route Paiements dans la Console Manager : rien à monter.

## Avant → après

Club (`OwnerBilling.tsx`)

| Avant | Après |
|---|---|
| `OwnerHeader` « Paiements », retour au tableau de bord | identique, + bouton « Tableau de bord Stripe » à droite si un compte existe |
| Carte « Compte Stripe » : chargement, pays + « Connecter Stripe » | bande d'état en carte : `StripeCountryField` + « Activer les paiements » (même `startOnboarding({country})`, même désactivation `canCreate`) |
| « Compte connecté » + pastille Actif / Configuration requise | bande en une ligne : Actif / En attente, pays, Encaissement ouvert/fermé, Virements ouverts/en vérification (le club expose `payoutsEnabled`, il est maintenant affiché ; il n'expose pas « restreint », donc jamais affiché pour lui) |
| « Terminer la configuration » | « Reprendre » (en attente) ou « Compléter » (virements en vérification), même `startOnboarding()` |
| « Dashboard Stripe » | « Tableau de bord Stripe » dans l'en-tête, même `openDashboard` (`openPendingTab`, `stripeConnectErrorMessage` dans le hook) |
| « Actualiser » | dans la bande, même `refreshStatus` |
| Pays du compte (`StripeAccountCountry`) | dans la phrase de la bande (`connectCountryName`) |
| Bloc « À propos de Stripe » (sécurité, virements, frais) | dépliant « Qu'est-ce que Stripe ? » (sécurité, virements) ; les frais sont dans « Comment c'est calculé » |
| Toasts `?stripe=success/refresh`, `?subscription=success/canceled` | inchangés, dans l'enveloppe |
| Abonnement (bannières, plan, grille), caché | `ClubSubscriptionSection`, caché ; rendu en pied de page si le drapeau passe à vrai (seul l'emplacement change) |
| (rien) | 4 chiffres 30 jours, tableau Par soirée, carte de calcul, « Solde et prochain virement » |

Organisateur (`OrgAppPayments.tsx` + `OrgStripeConnectCard.tsx`)

| Avant | Après |
|---|---|
| `OrgPageHeader` « Paiements » + sous-titre | titre 18 px + ligne grise dans le corps (comme Comptabilité côté orga) + bouton Stripe |
| 4 états (Non configuré, En attente, Actif, Restreint) | les 4 mêmes, mêmes règles (`paymentAccountState`, testé contre la carte d'origine) |
| Pays + « Activer les paiements » | identique dans la bande-carte |
| Reprendre / Compléter / Actualiser | identiques |
| Message « Vous pouvez vendre. Stripe vérifie encore votre compte bancaire… » | identique sous la bande |
| Badges Encaissement / Virements | texte de la bande |
| « Dashboard Stripe » + note de connexion dashboard.stripe.com | bouton dans l'en-tête ; la note est dans « Solde et prochain virement » |
| « Qu'est-ce que Stripe ? » | dépliant du même nom |
| Carte « Comment ça marche » (payé directement, virements auto, frais de service 4 % min.) | « Comment c'est calculé » (taux lus dans les constantes, plancher association via `useIsAssociation`) + dépliants |
| Note « Pour modifier votre IBAN… ouvrez votre dashboard Stripe » | dans « Solde et prochain virement » |
| Carte « IBAN pour les règlements collab » | dépliant « IBAN pour les règlements entre partenaires », `CollabIbanCard` au code identique (lecture/écriture `organizer_payout_details`, note des 24 h, refus serveur en accès assisté) |
| Toast `?stripe=` (route `/settings` comprise) | inchangé |

`OrgStripeConnectCard.tsx` n'est plus importé nulle part ; je ne l'ai pas supprimé (à retirer dans un lot de nettoyage).

## Ce que je n'ai pas pu faire / à décider

- Pas de vérification visuelle : serveur de dev interdit. Lint propre, 12 tests verts, `tsc -p tsconfig.app.json` sans erreur sur ces fichiers (il en reste une, sans rapport : `src/tickets/analytics/CommunityTab.tsx:248`, TS2362, non touchée car hors périmètre).
- Les captures d'aide `public/help/owner-stripe-connect.webp` et `public/help/org-payments.webp` montrent l'ancienne page : à refaire.
- `ohelp.org.payments.s6b` (co-soirée versée par Stripe après la soirée) décrit un circuit éteint (charges directes seulement) : texte non touché, à revoir.
- Redéployer `owner-assistant` pour l'article `stripe-connect`.
- Mots à valider par Paul (hors maquette) : « votre part des ventes Yuno, hors frais Yuno » (sous Encaissé), « Sur une soirée partagée, ces montants sont votre part », le titre d'état « Formulaire Stripe à finir », « Stripe attend une information », et le dépliant « Qu'est-ce que Stripe ? » (gardé pour ne rien perdre de l'ancienne page).

## À regarder à l'écran

1. Club et orga, sombre ET clair, à 375 px : bande d'état qui passe à la ligne, 4 chiffres en 2 × 2, tableau sans colonnes Stripe / Remboursé, défilement horizontal propre.
2. Les 5 états : sans compte (bande en carte, pays, bouton), en attente (Reprendre), restreint (orga seulement), virements en vérification (phrase + Compléter), actif.
3. Les chiffres de Paiements contre la Comptabilité sur le même mois : mêmes Encaissé (CA TTC), Stripe, Remboursements, Net (fenêtres différentes : 30 jours glissants contre mois calendaire).
4. Un compte sans vente récente : pas de chiffres, carte vide « Aucune vente en ligne ces 30 derniers jours ».
5. Un membre d'équipe sans finance (s'il atteint la page) : aucun montant.
6. Le dépliant IBAN : enregistrer, toast, note des 24 h.
