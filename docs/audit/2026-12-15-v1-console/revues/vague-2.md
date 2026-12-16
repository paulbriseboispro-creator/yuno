# Revue indépendante, vague 2 (restyle Analyses et Clients) : lots Y1a, Y1b, Y2a, Y2b

16/12/2026. Périmètre : `git diff 4571648c 7ef82d32 -- src/tickets` (36 fichiers). Lecture seule ; build, eslint et
vitest non relancés (verts d'après le pilote). Rapports des agents lus, mais chaque affirmation a été recoupée sur le diff.

## Verdicts

| Lot | Fichiers | Verdict |
|---|---|---|
| Y1a (Ventes, coquille) | SalesTab, SalesMade, SalesCurve, TicketSplit, NightReport, AnalyticsPage, LoadError, KeptBlocks, theme.css | **Accepté** |
| Y1b (Trafic, Partenaires, Communauté, Gratuits) | TrafficTab, TrafficNight, TrafficDetail, FunnelFlow, PartnersTab, CommunityTab, CommunityMore, GuestListTab, NightGuestList, FreeDetail | **Accepté avec réserves** (couleurs de série, voir I1) |
| Y2a (Clients) | ClientsPage, ClientsOverview, ClientsTable, ClientDrawer, ClientSources, ClientDoor, NightAudience, WriteModal, SegmentCatalog | **Accepté avec réserves** (clé React perdue, déjà corrigée par le pilote ; I2) |
| Y2b (Segments, Imports) | SegmentsPage, MessagesCard, SegmentsTable, BestView, SendsView, SegmentDrawer, ImportsPage, ImportsHome, ImportWizard | **Accepté** |

Aucun élément ajouté, retiré, renommé ou déplacé ; aucune donnée, aucun appel, aucun gestionnaire, aucune clé i18n,
aucun `aria-*` / `data-*` / `role` / lien touché.

## 1. Preuve mécanique

Deux scripts (hors dépôt, `/private/tmp/claude-501/s/167627127929/scratchpad/mech.py` et `strip.py`) :

1. **Multiensembles avant / après**, par fichier : clés `t(…)` / `tp(…)`, gestionnaires `on*=`, `aria-*`, `data-*`,
   `role=`, `href` / `to=`, `rpc(…)`, hooks `use*(`, balises JSX, texte JSX en dur, `as=`, `type=`, `key=`, `title=`,
   `disabled`, `navigate(`.
2. **Squelette sans style** : chaque `style={{…}}`, `hover`, `active` retiré, chaque valeur de style (`var(--ya-…)`,
   px, couleurs, `color-mix`) et chaque nombre normalisés, puis comparaison caractère à caractère.

| Résultat | Fichiers |
|---|---|
| Identiques sur les deux tests | 26 fichiers (dont SalesTab, TrafficTab, NightReport, NightGuestList structure, ClientsTable, ClientsOverview, ClientSources, ClientDoor, NightAudience, WriteModal, SegmentsTable, SendsView, MessagesCard, GuestListTab, CommunityTab, PartnersTab, TrafficNight, LoadError, AnalyticsPage) |
| Écart = objet de style nommé (`mono`, `head`, `h3`, `sub`, `card()`) | FreeDetail, FunnelFlow, TrafficDetail, TrafficTab, NightGuestList, ImportWizard (`inputStyle`) : forme seulement |
| Écart = disque blanc retiré autour de l'icône (icône gardée) | SegmentsPage (« Nouveau segment », icône +), SegmentDrawer (« Écrire à… »), ImportsHome (« Choisir un fichier », icône upload), ImportWizard (`BrandBtn`, « Voir mes clients »), SegmentCatalog (« Créer N segments ») |
| Écart = `Hv as="button" type="button"` → `CtaButton` | ClientsPage (« Écrire à des clients »), ClientDrawer (« Écrire à {prénom} ») |
| Écart = import `NIGHT_BG` retiré | ImportsHome, ImportWizard (fond remplacé par `--ya-night-bg`) |
| Écart = formule de teinte | BestView (`rgba(232,25,44,α)` → `color-mix(var(--ya-red-500) α%)`, même valeur) |
| Écart = classe Tailwind | CommunityMore (`rounded-full` → `rounded-[12px]`) |
| Écart = texte en dégradé → couleur plate | SegmentCatalog (`GRAD_TEXT`) |
| **Écart réel** | **ClientsPage : `key={i}` perdu dans `OverviewSkeleton`** (seule `key` perdue sur les 36 fichiers ; corrigée depuis par le pilote) |

`CtaButton` (kit.tsx l.47) : sans `to`/`href`, `targetProps` rend `as: 'button', type: type ?? 'button'` → même élément
`<button type="button">`, même `onClick`, même libellé, flèche `arrowRight` 15 px. Aucun des deux boutons n'est dans un
`<form>` ni un lien : aucune sémantique perdue. Seul l'effet de survol change (soulèvement 1 px → éclaircissement), c'est
de la forme. `ImportWizard` : les 2 `disabled` « perdus » sont des ternaires de style (`padding`, `boxShadow`) ;
`aria-disabled`, garde `if (!disabled)`, `hover`/`active` conditionnels intacts.

Grilles, ruptures de largeur, positions collantes : toutes les `gridTemplateColumns`, `position: sticky`, `top:` et
`minWidth` du diff apparaissent en paires identiques avant / après. Seul `maxWidth: 560` disparaît (MessagesCard, voulu).

## 2. Constats

### Bloquant

Aucun.

### Important

- **I1. Couleurs de série devenues presque identiques (Y1b).** `--ya-red-400` (#F04452) remplace `--ya-tangerine-500`
  (#FF5C63) dans quatre palettes, à côté de `--ya-red-500` (#E8192C) :
  - `CommunityTab.tsx:27` `occ` (voisin `hab` = red-500) : occasionnels et habitués se confondent dans les barres de segments ;
  - `NightGuestList.tsx:36` `GL_COLORS.gl` (voisins `free`/`first` = red-500) ;
  - `TrafficTab.tsx:35` `FAM_COLOR.yu` (voisin `lk` = red-500) : « Yuno » et « Liens suivis » se confondent dans le graphique empilé ;
  - `TrafficTab.tsx:378` `durC[4]` (voisins `durC[2]`/`[3]` = red-500).
  Y1a et Y2a ont fait l'inverse (SalesMade `em`, NightAudience `held` gardent tangerine). Résultat : le même groupe
  « occasionnels » est red-400 dans Analyses › Communauté et tangerine dans Clients (`lib/lifecycle.ts:12`, hors lots).
  **Règle proposée pour les deux lots** : une palette de données garde EXACTEMENT ses valeurs d'avant la vague ;
  `--ya-tangerine-500` n'est permis que dans une palette de série (exception au grep n° 4 du guide, à écrire dans le
  guide). Correctif : remettre `var(--ya-tangerine-500)` aux quatre lignes ci-dessus.
- **I2. Clé React perdue (Y2a).** `ClientsPage.tsx` `OverviewSkeleton`, `[0,1,2].map((i) => <Skel h={176} r={18} />)` :
  `key={i}` supprimé dans la réécriture. **Déjà corrigé par le pilote (l.383).** Vérifié : c'est la seule `key` perdue.

### Mineur

- **M1.** `SalesTab.tsx:684` `fontSize: c.strong ? 26 : 22` : taille en dur que le grep n° 9 ne voit pas (ternaire).
  → `c.strong ? 'var(--ya-fs-num)' : 'var(--ya-fs-num-sm)'` (24 / 20) ou garder avec une ligne de justification.
- **M2.** `ImportWizard.tsx` panneau « Zéro doublon » (fond nuit, sombre dans les deux thèmes) : coche `#7CE0A2` →
  `--ya-green-500`, qui vaut #17A34A en clair : vert foncé sur fond quasi noir, contraste faible. → une variable de vert
  « sur nuit » (ex. `--ya-green-on-night: #7CE0A2`, même valeur dans les deux thèmes) à ajouter par Y1a.
- **M3.** Restes hors listes : `clients/imports/zeroRules.ts:9` `NIGHT_BG` (2 halos) n'a plus aucun lecteur côté Tickets
  (les lecteurs restants sont dans `src/crm/**`, qui a sa propre copie) → supprimer l'export. `clients/lib/lifecycle.ts:20`
  `LIFECYCLE_AVATAR.hab = ['var(--ya-gradient-brand)', '#fff']` → `['var(--ya-fill)', 'var(--ya-on-fill)']` (même rendu).
- **M4.** `CommunityTab.tsx` carte de chaleur des cohortes : `${(x).toFixed(2)*100}%` produit des pourcentages du type
  `28.999999999999996%` (valide, rendu identique) → `Math.round(…*100)`.
- **M5.** `MessagesCard` infobulle : texte secondaire `--ya-text-on-night-2` (gris) sur fond `--ya-fill` (rouge) ; préexistant,
  lisibilité faible → `--ya-on-fill` à 80 %.
- **M6.** Arrondis de taille, risque de débordement : `TrafficTab` axe des 24 heures (9,5 → 11 px, une étiquette toutes les
  3 h dans une colonne de 1/24) et carte de chaleur des achats de `SalesTab` (10 → 11 px, `nowrap`), mois du rythme de la
  fiche client (10,5 → 11). Sans conséquence au bureau ; à regarder sous 400 px.

### Faux / corrections des rapports

- Y2b écrit que NightAudience, SegmentCatalog et WriteModal sont « encore à l'ancien style » : **faux**. Y2a les a
  convertis (grep : 0 halo, 0 coin ≥ 20, 0 clamp, 0 hex, 0 rgba ; reste seulement tangerine en couleur de série dans
  NightAudience, voulu). Le rapport de Y2b a été écrit avant ou sans regarder.
- Y1a : « 0 `fontSize` numérique restant » est faux à une ligne près (M1).

## 3. Contrôles du guide sur tout `src/tickets` (après la vague)

Tous les autres fichiers rendent 0 partout (halo, coin ≥ 20, clamp, dégradé, hex, rgba, chiffre > 36, `fontSize` en dur,
`maxWidth: 1280`).

| Fichier | radial | grad/tangerine | hex | rgba | Commentaire |
|---|---|---|---|---|---|
| analytics/SalesMade.tsx | 0 | 1 | 3 | 0 | palette `SOURCE_COLOR` (série), voulu |
| analytics/TrafficTab.tsx | 0 | 0 | 3 | 0 | palette `FAM_COLOR` + point d'un constat, voulu |
| clients/NightAudience.tsx | 0 | 1 | 0 | 0 | série « déjà une place », voulu |
| clients/imports/zeroRules.ts | 1 | 0 | 0 | 1 | `NIGHT_BG` mort (M3) |
| clients/lib/lifecycle.ts | 0 | 2 | 1 | 0 | couleur de série `occ` (voulu) + avatar en dégradé (M3) |

Variables : toutes les `var(--ya-*)` utilisées sous `src/tickets` sont définies (bloc `.ya` ; le clair n'écrase que ce
qui change). Les variables « nuit » (`--ya-chip-night`, `--ya-night-border*`, `--ya-text-on-night*`, `--ya-tip-fg`) ne
sont employées que sur des fonds nuit ou infobulle, sombres dans les deux thèmes (`--ya-night` #120C0E, `--ya-tip-bg`
#26262B / #18181B) : rien ne casse le clair. Aucun `#fff` / `rgba(255,255,255…)` restant dans le code des lots.

## 4. Acceptations ponctuelles

- « Écrire à des clients » (ClientsPage) et « Écrire à {prénom} » (fiche) : `CtaButton`, rouge plat, coin 12, sans disque. ✔
- « Nouveau segment » : bouton rouge plat 40 px, coin 12, icône + à côté, sans disque. ✔
- Carte « Joignables » (`ClientsOverview.tsx:170`) : étiquette, grand %, anneau, ligne verte « N sur M clients »
  (`--ya-green-700`), phrase grise, lien « Voir les N non joignables » : tous présents, squelette identique. ✔
- MessagesCard : la courbe prend la largeur restante (`flex: 1 1 340px; minWidth: 0`, plus de plafond ni de
  `space-between`), hauteur 96 avec infobulle recalée (`bottom: 104`), tous les éléments gardés. ✔
- Plus aucun `maxWidth: 1280` dans `src/tickets`. ✔

## 5. À regarder à l'écran (captures du pilote)

1. Analyses › Communauté, barres de segments (hab / occ / nou) et Trafic, graphique empilé des sources (`yu` contre
   `lk`) : vérifier I1, sombre et clair.
2. Clients › liste : barre de sélection flottante (coin 18 au lieu d'une pilule, boutons gris nuit) en clair.
3. Imports › panneau « Zéro doublon » en clair : coche verte (M2).
4. Segments › bloc du haut (MessagesCard) en 1 440 px et en 375 px : pas de vide central, courbe sous le chiffre au téléphone.
5. Trafic › carte des heures (axe 24 h) et Ventes › heure des achats à 375 px (M6).
6. Fiche client : bouton « Écrire à {prénom} » avec un prénom long (le `CtaButton` est `nowrap`).
7. Communauté › cohortes : intensité de la carte de chaleur identique à l'avant, en clair.
