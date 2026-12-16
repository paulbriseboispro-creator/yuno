# Y1a — Analyses › Ventes et coquille (restyle forme Console)

16/12/2026. Fichiers : SalesTab, SalesMade, SalesCurve, TicketSplit, NightReport, AnalyticsPage, LoadError, KeptBlocks
(+ ajout dans theme.css). Aucun libellé, clé i18n, donnée, ordre, gestionnaire, aria ni data touché. eslint : 0 erreur
(7 avertissements react-refresh préexistants). Ni build ni serveur ni capture (consigne).

## 1. Inventaire avant (ce qui se voit / se clique)

**AnalyticsPage** : titre de l'onglet + sous-titre (`ya.ana.title/sub.<tab>`), bouton Exporter CSV (masqué en Live et en
vues « more »), 6 onglets (Ventes, Trafic, Partenaires, Communauté, Guest list, En direct) avec icône, barre de filtres
collante : Segmented période (24h…12m, grisé si soirée choisie), sélecteur de soirée (liste déroulante : « Toutes les
soirées » + 40 soirées avec pastille d'état, date, remplissage, coche), 5 boutons de segment client, interrupteur
« Comparer », bouton Réinitialiser (si filtre actif), portée à droite, note de période (soirée choisie), Segmented
Communauté (overview + vues « more »), cas d'échec (`LoadError`) par onglet, Live View.

**SalesTab** : pilier (Segmented 5 piliers), héros (titre, sous-titre, Segmented €/billets, Segmented par case / cumul,
chiffre héros + unité, écart vs période d'avant + « en plus/moins », TicketSplit, légende (3 repères), graphique barres ou
aire avec repères d'envois, Takeaway + bouton « voir le trafic »), 4 tuiles (par pilier : billets/prix moyen/remplissage/
remboursements ; tables ; guest list ; remboursements), en-tête de soirée choisie (NightHeader), objectif + porte, jauge
d'objectif + courbe J-21 comparée, remboursements (motifs, soirées), heure des achats (carte de chaleur 7 x 8, survol,
légende moins/plus, phrase « meilleur créneau »), tarifs (barres, survol) ou LinesCard d'une soirée, « Ce qui a fait
vendre », tableau des soirées (colonnes nuit, remplissage, ventes, entrées, bilan, nouveaux, vs précédente, ligne « autres »,
pastille d'état, bouton retirer la soirée), carte « Ce que vous touchez » (PayoutCard) ou carte noire « messages », pied de
page, TablesKept (tables).
**SalesMade** : carte « Qui fait vendre » (chiffre, unité, pastilles source masquables, graphique empilé, Segmented), tableau
des sources (6 colonnes, ligne dépliable avec liens), carte noire messages (3 chiffres, tableau, voir plus/moins, CTA),
« Qui vous découvre » (chiffre, barre, phrase, top 4 sources).
**SalesCurve** : courbe SVG (aire, trait, pointillé précédent, ligne capacité, libellé capacité, point + infobulle).
**TicketSplit** : « N payants · N gratuites · N guest list · N tables ». **NightReport** : en-tête (affiche, titre, pastille
de phase, J-N, date/lieu, « Comparer avec » select, phrase-réponse, « À retenir » 0 à 3 constats), TargetCard (objectif :
édition, enregistrer/annuler/retirer, jauge, phrases de rythme), DoorCard (présents/absents/par tête, arrivées par
demi-heure, piliers), LinesCard (tarifs, stock, pastille d'état). **LoadError** : mascotte, titre à mot en couleur, texte,
3 étapes (délai), bouton Réessayer, compteur de tentatives. **KeptBlocks** : titre + consommation VIP + classement hôtes.
États vide / chargement / erreur de chacun : conservés tels quels (squelettes `Sk`, textes vides, LoadError).

## 2. Ce qui a changé (nombres)

| Fichier | tailles → tokens | coins | halos | clamp | dégradés/ombre CTA | couleurs en dur |
|---|---|---|---|---|---|---|
| SalesTab | 58 | 1 (99 → 12) ; Sk r16 → 14 | 1 | 7 | 2 (+ légende barre : dégradé mandarine → rouge plat) | 0 |
| SalesMade | 21 | 2 (99 → 12) ; Sk r16 → 14 | 0 | 5 | 3 | 2 rgba nuit + 1 `#fff` → variables |
| NightReport | 34 | 2 boutons + select (99 → 12), 3 blocs 16 → 14 | 0 | 2 | 3 | `#fff`, texte du bouton principal (carte → on-fill) |
| AnalyticsPage | 13 | menu des soirées 20 → 14, Reset 99 → 12 | 0 | 0 | 0 | 3 `#fff` → on-fill |
| LoadError | 9 | carte 24 → 18 (fond + bordure + ombre de la Console), liste 16 → 14 | 0 | 0 | 2 + ombre CTA | 1 `#fff` |
| SalesCurve / TicketSplit / KeptBlocks | 4 / 1 / 1 | 0 | 0 | 0 | 0 | 1 rgba (halo du point → `--ya-red-halo`) |

Total : 141 `fontSize` numériques → `--ya-fs-*` (chiffres héros clamp 28-36 → `num-xl` 36, unité clamp → `num-lg`,
phrase de soirée clamp 19-23 → `num-sm` 20), 14 `clamp()`, 1 halo, rouge plat partout (`ya-gradient-brand` → `ya-fill`,
ombre CTA retirée), marges de cartes → `--ya-pad-card`.

**theme.css (ajout, rien modifié)** : `--ya-night-border-soft` (.05), `--ya-night-border-strong` (.18),
`--ya-night-border-hover` (.4), `--ya-red-halo` (.18). kit.tsx et anaUi.tsx : rien à finir (r99 restants = points,
barres, interrupteur).

## 3. Contrôles grep (par fichier)

radial-gradient 0, coins ≥ 20 : 0, clamp 0, gradient-brand / shadow-cta / tangerine : 0 (sauf SalesMade ligne 27 :
`em` garde `--ya-tangerine-500`, couleur de SÉRIE du graphique, voir écarts), `fontSize: <nombre>` 0, `maxWidth: 1280` 0.
Hex : seulement `SOURCE_COLOR` (`#25D366 #6366F1 #38BDF8 #1877F2 #D62976 #962FBF`, palette de données regroupée en tête de
SalesMade). rgba : 0. `borderRadius: 99` restants : points de légende, jauge, pastilles d'état/phase, coche, interrupteur,
badge de l'objectif (SalesTab 2, SalesMade 1, SalesCurve 1, NightReport 2, AnalyticsPage 3, LoadError 3) = tous des cas permis.

## 4. Écarts assumés / douteux

- Étiquettes en capitales : j'ai gardé `fontFamily: mono` + `letterSpacing` inline avec `--ya-fs-label` au lieu de basculer
  sur `className="ya-label"` (même rendu, la police mono vaut Inter) ; à factoriser plus tard.
- 10 / 10,5 px (heures de la carte de chaleur, heures d'arrivée) passent à 11 px ; 17 → 16 ; 14,5 → 14 ; 15,5 → 15.
- `em` (e-mails) dans `SOURCE_COLOR` garde `--ya-tangerine-500` (#FF5C63) : c'est une couleur de série ; la remplacer par
  `--ya-red-400` la confondait avec `yb`. La variable ne doit donc pas être supprimée du thème.
- Les tuiles dessinées par SalesTab (`TileSpec` → `Tile`) viennent d'anaUi : déjà converties par S3.
- `AnalyticsPage` : la barre de filtres garde son flou de verre (`backdrop-filter`), ce n'est pas un halo.
- Non vérifié visuellement (aucune capture) : le rendu clair/sombre des boutons de nuit (`--ya-night-border-*` sont blancs
  translucides, la carte nuit est sombre dans les deux thèmes comme avant).
