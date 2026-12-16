# Brief commun, vague 2 : restyle Analyses et Clients (Yuno Tickets)

Tu es un des quatre agents de la vague 2 de `PLAN.md` (points A1, C1, C2, C3, C5). Chacun a sa liste
fermée de fichiers, donnée dans son message. Les autres travaillent en même temps dans le même dossier.

## La demande de Paul, mot pour mot

- « Le problème principal est simple, le design CRM est mélangé au design Yuno Ticket. »
- « j'aime beaucoup la page tous les clients, c'est utile, détaillé, etc. mais pas le bon style, à designer
  entièrement sans perdre les fonctionnalités. »
- « quand je dis convertir sans changer. Les éléments restent les mêmes que avant, juste dans le bon design. ici
  la carte reste comme ça, avec le rond, le texte vert etc, juste dans le bon style. »
- « ATTENTION À LA TRANSPOSITION […] TOUCHE PAS AUX ÉLÉMENTS, JUSTE LE DESIGN. »
- Analyses : « on garde tout comme aujourd'hui, on adapte juste le design en entier pour yuno tickets. »

## Ce que tu fais

1. **Lis d'abord** : `GUIDE-STYLE-TICKETS.md` (table littéral → token, interdits, commandes grep),
   `rapports/S3.md`, `docs/DESIGN_SYSTEM.md` (design de la Console, surtout §17 sombre / clair),
   `src/tickets/analytics/theme.css`, `kit.tsx`, `anaUi.tsx`, et `src/components/org-ui.tsx` comme référence visuelle.
2. **Inventaire avant.** Pour chaque fichier de ta liste, écris dans ton rapport la liste de TOUT ce qui se voit ou
   se clique : chaque chiffre, libellé (clé i18n), bouton, lien, filtre, onglet, graphique, info-bulle, état vide,
   état de chargement, état d'erreur. C'est la liste que le relecteur cochera.
3. **Convertis la forme, écran par écran**, en appliquant le guide :
   - tailles de texte en dur → tokens `--ya-fs-*` ; chiffres plafonnés à 36 px ;
   - coins ≥ 20 px → 18 (carte), 14 (carte imbriquée), 12 (tuile, bouton), 8 ;
   - halos `radial-gradient`, dégradés de marque, ombres de bouton colorées → supprimés (fond de carte de la Console) ;
   - marges `clamp(...)` → tokens de marge ;
   - hex et rgba en dur → variables du thème (jamais `#fff`, `#000`, `rgba(255,255,255,…)` dans du code pro) ;
   - boutons « pilule à disque blanc » (« Écrire à des clients », « Nouveau segment »…) → bouton primaire de la
     Console (rouge plat `#E8192C`, coin 12, même libellé, même icône, même action) ;
   - cartes, tuiles, étiquettes, chiffres → recettes `.ya-card`, `.ya-inner`, `.ya-tile`, `.ya-label`, `.ya-num`
     ou primitives de `kit.tsx` / `anaUi.tsx`.
4. **Contrôle après.** Lance sur chacun de tes fichiers les commandes grep du guide : zéro interdit restant, ou une
   ligne justifiée dans ton rapport.

## Ce que tu ne fais JAMAIS

- Ajouter, retirer, renommer, déplacer ou réordonner un élément, un texte, un chiffre, une colonne, un filtre.
- Changer une donnée, un appel, un calcul, un gestionnaire, une route, une clé i18n, un `aria-*`, un `data-*`.
- Changer une couleur qui PORTE un sens (vert = hausse, rouge = alerte, couleurs de série d'un graphique, pastille
  de statut) : elle garde sa teinte, par la variable du thème.
- Toucher à `src/crm/**` (le CRM garde son design), `src/i18n/**`, `src/index.css`, `src/styles/pro-theme.css`,
  `src/components/**`, `src/pages/**`, `src/App.tsx`.
- Toucher à un fichier hors de ta liste. `theme.css`, `kit.tsx`, `anaUi.tsx` : seul l'agent Y1a peut les modifier,
  et seulement pour ajouter un token ou une recette manquante. Si tu es un autre agent et qu'il te manque un
  token : utilise la valeur la plus proche de l'échelle existante et note-le dans ton rapport.
- Commande git qui change l'état, build, serveur de dev, suite de tests complète. `npx eslint <tes fichiers>` oui
  (0 erreur).

## Les deux thèmes, les largeurs

Tout doit rester juste en sombre ET en clair (`html[data-pro-theme="light"]`) : uniquement des variables. Les
pages sont en pleine largeur depuis la vague 0 : une grille qui supposait 1 280 px doit s'étaler proprement
(colonnes en `fr`, `minmax`), et rester lisible sous 640 px comme aujourd'hui.

## Ce que tu rends

`rapports/<ton code>.md`, en français : inventaire par fichier (étape 2), ce qui a changé par fichier (nombres :
tailles, coins, halos, hex convertis), sortie des grep de contrôle, écarts assumés, et ce qui te semble cassé ou
douteux sans l'avoir touché. Message final : 10 lignes au plus.
