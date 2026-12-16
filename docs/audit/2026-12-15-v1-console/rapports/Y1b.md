# Y1b — Restyle Analyses : Trafic, Partenaires, Communauté, Gratuits

16/12/2026. Forme seulement : aucun élément, libellé (`t(…)`), chiffre, ordre, appel de données, gestionnaire, route,
`aria-*` ni `data-*` n'a été touché. Fichiers édités (10, liste fermée) : TrafficTab, TrafficNight, TrafficDetail,
FunnelFlow, PartnersTab, CommunityTab, CommunityMore, GuestListTab, NightGuestList, FreeDetail (`src/tickets/analytics/`).
Ni theme.css, kit.tsx, anaUi.tsx, ni rien hors liste. `npx eslint` sur les 10 : 0 erreur (11 avertissements
react-refresh préexistants, exports de constantes). Pas de build, de serveur ni de capture (consigne).

## Inventaire AVANT (ce que le relecteur coche)

Les éléments sont ceux dont les clés i18n sont listées ; ils sont tous restés, au même endroit, dans le même ordre.
Compte de clés `ya.*` appelées par fichier : TrafficTab 120, TrafficNight 59, TrafficDetail 19, FunnelFlow 33,
PartnersTab 70, CommunityTab 93, GuestListTab 67, NightGuestList 77, FreeDetail 34. Détail par écran :

- **TrafficTab** (onglet Trafic, période) : carte héros (`ya.tv.heroT/heroSub`, grand chiffre visiteurs `bigV/bigU`,
  vignettes de tuiles, bascule de métrique, pastilles de filtre de famille cliquables, courbe + comparaison `vsBefore`,
  pont « commandes » `bridge/bridgeN`), tunnel (`fnT`, `fnBig`, `fn.dropSel/dropPay/failed/unpaid`, `fnNone`), sources
  (`srcT/srcSub/srcFoot`, tableau `col.source/visits/visitors/time/scroll/conv`, lignes dépliables avec liens
  `kid.link/partner/party/campaign/site/utm`), carte des messages (e-mail / push, `col.afterFull`, `col.clickBuy`),
  villes (`cityT`, France / étranger), scroll et langues / Instagram (`scrT`, `scr.*`), engagement (`engT/engDur/engScroll`),
  chaleur horaire (`heatT/heatPeak`), « ce que la page voit » (`evT`, `chip.opened/shares/artists`), constats « à retenir »
  (`tk.*` avec point de couleur), bandeau sombre final (`keepT`, `afterFoot`), états de chargement, vide (`none`), erreur,
  export CSV (`csv.*`), info-bulles, durée `dur.h/m/s`.
- **TrafficNight** : mêmes blocs pour une soirée : sélecteur de soirée comparée (`ya.nr.compareWith/compareNone`,
  `ev.cmpAria`), héros (`ev.heroT/bigUp/bigPast`), tuiles (`t.visitors/time/conv`), courbe cumulée J-N et barres
  d'heures (`ev.hoursT/hoursPeak`), sources, villes, démographie (`ev.dem.*`), artistes (`ev.artT/artSub`, avatars ronds),
  moyenne et soirée précédente (`ev.avg*`, `ev.prev*`), états vide / chargement.
- **TrafficDetail** : tuiles de la page (`tr.page.visitors/visitsN/ordered/orderedPct`), « finie par un achat »
  (`returning`, `next`, `nextFoot`), liens par source (`byLink`, `link/party`), pied (`foot`), vide (`none`).
- **FunnelFlow** : entonnoir `fl.*` (étapes numérotées, barres `Fill`, `fl.big/lost/most/pass`), billets choisis `ch.*`
  (tableau `ch.c.*`, `ch.more/less`, `ch.table`, `ch.topLeft/topOut`), vide, chargement.
- **PartnersTab** : héros (`pa.heroT`, grand chiffre, courbe), tuiles `pa.tile.*` (ventes, commission, clics, taux,
  rendement, vendeurs), classement promoteurs (`rank.*`, lien « gérer », lignes dépliables, pastilles `partner`),
  liens suivis (`links.*`), soirées partagées (`shared.*`), « Qui fait vendre ? » (`who.*`, avatars, tags, barres),
  conseils (`ins.*`), export CSV, états vide / chargement.
- **CommunityTab** : héros (`c2.hero/heroEv`, grand chiffre + unité), légende `legNew/legTotal`, barres 24 mois, tuiles
  `c2.t.*`, segments hab / occ / nou (`segTxt*`, pastilles de cycle de vie), cohortes (`coh*`, carte de chaleur
  survolable, rangée « meilleure cohorte »), âge (`age.*`), géographie (`geoT/geoSub`), top soirées (`top*`), panier,
  audience (`aud*`), historique (`hist*`), « Qui sont-ils ? » (`who*`), bandeau sombre « à réveiller » (`wake*`, cartes
  `w.*` cliquables), états vide / chargement, CSV.
- **CommunityMore** : trois vues héritées (Abonnés, Achats, Public) rendues par des composants hors liste ; seul le
  lien « notifier les abonnés » (`anf.notifyFollowers`, icône mégaphone) est dessiné ici.
- **GuestListTab** : héros (`gl.a.heroT/heroS`, chiffre + unité), tuiles `gl.a.t.*`, listes (`gl.a.col.*`, lignes,
  barres, `gl.lists.*`), arrivées (`gl.arr.t`, ArrivalsCard), profil (`gl.a.profileT`, WhoCard), barres par soirée
  (`legCame/legNo/legUnknown`, survol info-bulle), bandeau sombre « à faire » (`gl.a.do.*`, cartes cliquables), bloc
  vide rayé « jamais de guest list » (`never.t/s`), CSV, chargement.
- **NightGuestList** : tuiles `gl.t.*`, courbe `gl.curve.*`, mix `gl.t.mix*`, listes (`gl.lists.*`, barres, pastilles de
  type), arrivées (`gl.arr.*`), « après la soirée » (`gl.after.*`, lien clients, bouton « écrire »), qui sont-ils
  (`gl.who.*`), personnes (`gl.people.*`, avatars, tags `gl.tag.*`, « voir plus »), vide / rejeté / pas trouvé.
- **FreeDetail** : quotas (`fd.q.*`, barres `Fill`, « voir plus »), détenteurs (`fd.h.*`, tableau), valeur d'un invité
  (`fd.w.*`), absents (`fd.ns.*`), pastilles et bandeau de phrase.

## Ce qui a changé (nombres, sur les 10 fichiers)

| Nature | Nombre |
|---|---|
| `fontSize` numérique → tokens `--ya-fs-*` (label 11, cap 12, small 13, body 14, sub 15, card 16, page 18, chiffres 20/24/28/36) | 269 |
| `clamp()` supprimés (marges de carte retirées car `card` les porte ; 1 bloc rayé → `--ya-pad-card` ; 6 tailles de chiffre → tokens) | 16 |
| halos `radial-gradient` + ombre « inset » de carte retirés (carte = `card`) | 6 (5 héros + 1 halo vert de NightGuestList) |
| `--ya-gradient-brand` → `--ya-fill`, dégradés de barres tangerine→rouge → `--ya-red-500` plat | 17 |
| `--ya-tangerine-500` (couleur de série) → `--ya-red-400` | 4 |
| coins 16 / 18 / 20 → `--ya-r-inner` (14), coin 18 de carte → `--ya-r-card`, 24 → `--ya-r-card`, `r={16}`→14, `r={24}`→18 | 21 + 4 |
| `rgba(255,255,255,.06/.1)` → `--ya-chip-night` / `--ya-night-border` | 3 + 3 |
| `'#fff'` → `--ya-on-fill` ; `#E8192C`/`#fff` de CommunityMore → `--ya-fill`/`--ya-on-fill` (+ `rounded-full` → `rounded-[12px]`) | 3 + 1 |
| heatmap cohortes `rgba(232,25,44,α)` → `color-mix(in srgb, var(--ya-red-500) α%, transparent)` (même intensité, suit le thème) | 1 |
| padding de bandeaux sombres `28` / `26px 30px` → `--ya-pad-card` ; carte `card()` de NightGuestList (coin 24, 22, fond, ombre) → tokens de la Console | 4 |
| pilules 99 → coin 12 sur un CHAMP / bouton (chip filtre de TrafficTab, sélecteur de soirée de TrafficNight) | 2 |

## Contrôle APRÈS (commandes du guide, par fichier)

halo 0 · coin ≥ 20 : 0 · clamp : 0 · gradient-brand / shadow-cta / tangerine : 0 · chiffre ≥ 37 px : 0 ·
`fontSize` numérique restant : 0 · `maxWidth: 1280` : 0 sur les 10. Reste :
- **hex (3, TrafficTab)** : `#B05BE0`, `#38BDF8` (×2), `#22C55E` : couleurs de SÉRIE de la répartition des sources
  (réseaux, recherche, autres sites), regroupées en tête de fichier (l. 35-36) ; la ligne 347 reprend le même bleu
  pour le point d'un constat. Couleurs qui portent un sens : gardées.
- **rgba : 0.**
- **`borderRadius: 99` (20 occurrences)** : toutes des pastilles, points, avatars ronds, barres de progression ou
  pastilles de type (TrafficTab 358 point, 600 chip d'info non cliquable ; TrafficNight 297 avatars ; FunnelFlow 82
  disque numéroté ; PartnersTab 207/303/305 disques + 342/416 étiquettes ; CommunityTab 381 avatar ; NightGuestList
  barres 180/293/294/388, points 396, avatars 492, étiquettes 316/496/497 ; FreeDetail 167 étiquette).

## Écarts assumés

- `--ya-red-400` remplace le mandarine des séries (`yu`, `occ`, `gl`, durées) : même rôle, teinte la plus proche de
  l'échelle ; red-400 / red-500 se distinguent peu. Si Paul veut un contraste plus net entre séries : red-300.
- Les tailles passent à l'échelle de la Console : 12.5 → 12, 13.5 → 13, 14.5 → 14, 11.5 → 11, 9.5 → 11. Visible
  mais voulu par le guide.
- Heatmap : `color-mix` supposé supporté (navigateurs récents, comme le reste de la Console).
- Les fonds d'info-bulles et pastilles en `sand-*` ne sont pas passés en `.ya-inner` (même rendu, éléments non
  retouchés) ; un second passage pourrait les remplacer par la classe.

## Douteux, non touché

- `TrafficTab` l. 600 : « chip » d'info en pilule (non cliquable) ; laissée en pilule.
- Animation d'entrée `fadeIn` (flou) partagée : non touchée (consigne).
- `GuestListTab` / `NightGuestList` : cartes sombres internes aux tuiles gardent `Hv` avec survol ; le survol utilise
  maintenant `--ya-night-border` (équivalent du .1 blanc).
- Captures sombre et claire non prises : à vérifier à la lecture (surtout la carte de chaleur et les barres tangerine).
