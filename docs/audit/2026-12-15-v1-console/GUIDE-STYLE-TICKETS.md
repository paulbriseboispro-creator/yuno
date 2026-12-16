# Guide de conversion : Analyses et Clients de Yuno Tickets à la forme de la Console

Lot S3 (2026-12-16). À lire avant de toucher un écran de `src/tickets/analytics/**` ou `src/tickets/clients/**`
(vague 2 : Y1 Analyses, Y2 Clients / Segments / Imports).

**Règle d'or (Paul, 11/12) : « touche pas aux éléments, juste le design ».** On ne change ni un élément, ni un
libellé, ni un chiffre, ni l'ordre, ni un appel de données, ni un comportement. On change seulement la FORME :
coins, marges, tailles de texte, fonds, ombres, couleurs écrites en dur.

Les couleurs et les polices sont déjà celles de la Console (`theme.css`). Ce qui lit encore « CRM » : halos rouges
en `radial-gradient`, coins de 20 à 28 px, boutons en pilule à disque blanc, marges en `clamp()`, chiffres à 40 px,
plafond de page à 1 280 px. Tout ce qu'il faut vit maintenant dans `src/tickets/analytics/theme.css` (sous `.ya`)
et dans les primitives `kit.tsx` / `anaUi.tsx`.

---

## 1. Les noms à utiliser

### Coins

| Littéral trouvé | Remplacer par | Où |
|---|---|---|
| `borderRadius: 20…28` sur une carte de premier niveau | `'var(--ya-r-card)'` (18) ou la classe `ya-card` | carte, tuile KPI, fenêtre |
| `borderRadius: 16 / 18 / 20` sur une carte DANS une carte | `'var(--ya-r-inner)'` (14) ou `ya-inner` | ligne de liste, bloc imbriqué, menu déroulant, bandeau |
| `borderRadius: 99` sur un **bouton**, un onglet, un champ | `'var(--ya-r-tile)'` (12) | bouton, champ, barre d'onglets |
| `borderRadius: 99` sur un onglet à l'intérieur d'une barre | `'var(--ya-r-tab)'` (8) | |
| `borderRadius: 99` sur une pastille d'état, un point, une barre de progression, un interrupteur | **garder** (ou `'var(--ya-r-pill)'`) | seuls cas où la pilule reste |
| `borderRadius: 4 / 6` (case de légende) | `'var(--ya-r-chip)'` (6) | |

### Texte

| Littéral | Token | Usage |
|---|---|---|
| `fontSize: 18` (h1) | `'var(--ya-fs-page)'` | titre de page |
| `fontSize: 16 / 17` (h2) | `'var(--ya-fs-card)'` | titre de carte |
| `fontSize: 15 / 15.5` | `'var(--ya-fs-sub)'` (15) ou `--ya-fs-body` | titre de sous-bloc ; un paragraphe passe à 14 |
| `fontSize: 14 / 14.5` | `'var(--ya-fs-body)'` | texte courant, boutons |
| `fontSize: 13 / 13.5` | `'var(--ya-fs-small)'` | sous-titre, cellule de tableau, légende longue |
| `fontSize: 12 / 12.5` | `'var(--ya-fs-cap)'` | légende courte, infobulle, delta |
| `fontSize: 10.5 / 11 / 11.5` + capitales | classe `ya-label` | étiquette de colonne, de tuile, de section |
| `fontSize: 40 / 44 / 48 / clamp(28px,…)` sur un chiffre | `'var(--ya-fs-num-xl)'` (36, plafond absolu) | chiffre héros |
| `fontSize: 30 / 32` sur un chiffre | `'var(--ya-fs-num-lg)'` (28) | chiffre de carte, centre d'anneau |
| `fontSize: 24 / 26` sur un chiffre | `'var(--ya-fs-num)'` (24) | chiffre de tuile |
| `fontSize: 20 / 22` sur un chiffre | `'var(--ya-fs-num-sm)'` (20) | chiffre secondaire, infobulle |
| `fontFamily: 'var(--ya-font-num)', fontWeight: 650, letterSpacing…` | classe `ya-num` (+ la taille) | |

Un chiffre ne dépasse jamais 36 px. Un `fontSize` en `clamp()` disparaît (prendre la borne haute, plafonnée).

### Marges et surfaces

| Littéral | Remplacer par |
|---|---|
| `padding: 24 / 28 / 32 / clamp(20px,2.4vw,32px)` d'une carte | `'var(--ya-pad-card)'` (22) ou `ya-card ya-card-pad` |
| `padding: 'clamp(24px,3vw,40px)'` (bloc vide rayé) | `'var(--ya-pad-card)'` |
| `padding: '20px 22px' / '18px 20px'` d'un bloc imbriqué | `'var(--ya-pad-inner)'` |
| `padding: '10px 12px'` d'une tuile | `'var(--ya-pad-tile)'` ou `ya-tile` |
| `gap: 18` entre les blocs d'une carte | `'var(--ya-gap-card)'` |
| `background: 'var(--ya-card)', boxShadow: 'inset 0 0 0 1px var(--ya-sand-200)'` | classe `ya-card` (fond, bordure, ombre, coin de la Console) |
| `background: 'var(--ya-card-bg)', boxShadow: 'inset 0 0 0 1px var(--ya-border),var(--ya-card-shadow)'` | classe `ya-card` |
| fond d'un bloc imbriqué (`var(--ya-sand-50)`, `var(--ya-paper)`) + bordure | classe `ya-inner` |
| `margin: '0 auto', maxWidth: 1280` sur une racine | classe `ya-page` (déjà fait sur les 7 racines) |
| `margin: '0 calc(-1 * clamp(…))'` d'une barre collante | `'0 calc(-1 * var(--ya-page-px))'` ou classe `ya-bleed` |

### Couleurs écrites en dur

| Littéral | Token |
|---|---|
| `color: '#fff'` sur un fond rouge | `'var(--ya-on-fill)'` |
| `background: 'var(--ya-gradient-brand)'` sur un bouton / une puce | `'var(--ya-fill)'` (même rouge, nom honnête) |
| `boxShadow: 'var(--ya-shadow-cta)'` | retirer (bouton plat) |
| `linear-gradient(… var(--ya-tangerine-500) …)`, `#FF6B35` | `'var(--ya-red-500)'` plat |
| `'#E8192C'` | `'var(--ya-red-500)'` (ou `var(--ya-fill)` pour un élément actif) |
| `rgba(9,9,11,.45/.55)` (voile) | `'var(--ya-scrim-soft)'` / `'var(--ya-scrim)'` |
| `rgba(255,255,255,.08)` sur le fond nuit | `'var(--ya-chip-night)'` |
| `rgba(255,255,255,.06/.1)` bordure sur fond nuit | `'var(--ya-night-border)'` |
| `rgba(255,255,255,.4/.5)` contour de pastille dans une infobulle | `'var(--ya-tip-swatch-ring)'` |
| `rgb(var(--ink) / .05)` | `'var(--ya-sand-50)'` |
| couleurs de série (`'#7C3AED'`…) d'une palette de données | **garder**, mais les regrouper en tête de fichier |

---

## 2. Interdits (à faire disparaître à chaque écran)

1. **Halo rouge** : tout `radial-gradient(… rgba(232,25,44 …) …)` ou `radial-gradient(… var(--ya-red-… …)`.
   On le remplace par rien (la carte garde `var(--ya-card-bg)` / la classe `ya-card`). Un bandeau sombre
   s'écrit `...nightCard` (déjà sans halo) ou `background: 'var(--ya-night-bg)'`.
2. **Coin ≥ 20 px** sur quoi que ce soit.
3. **Marge en `clamp()`** (padding, margin, gap, fontSize).
4. **CTA en pilule** : `borderRadius: 99` + `var(--ya-gradient-brand)` + disque blanc avec flèche. On utilise
   `CtaButton` / `PillButton` du kit (déjà à la forme de la Console) ou on recopie leur style : rouge plat,
   coin 12, hauteur 36 / 40, icône à côté du libellé, sans disque.
5. **Hex ou rgba écrits en dur** hors des palettes de données (voir tableau ci-dessus).
6. **Chiffre de plus de 36 px**, ou titre de carte au-dessus de 16 px.
7. **Plafond de page** (`maxWidth: 1280`, `margin: '0 auto'`) : la page prend toute la largeur avec les marges
   de la Console. Un `maxWidth` de PARAGRAPHE (lisibilité, 560-700 px) reste.
8. **Entrées floues** propres au CRM (`filter: blur(…)` dans une animation d'apparition) : à garder pour cette
   vague (c'est un comportement partagé par `fadeIn`), ne pas en ajouter.

---

## 3. Avant / après

**Carte**

```tsx
// avant (CRM)
<div style={{ padding: 'clamp(20px,2.4vw,32px)', borderRadius: 24, background: 'var(--ya-card)',
  boxShadow: 'inset 0 0 0 1px var(--ya-sand-200)', display: 'flex', flexDirection: 'column', gap: 18 }}>

// après (Console)
<div className="ya-card ya-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ya-gap-card)' }}>
// ou, si la carte est déjà un objet de style : style={{ ...card }}  (anaUi.tsx)
```

**Carte à halo**

```tsx
// avant
style={{ ...card, background: 'radial-gradient(60% 50% at 100% 0%,rgba(232,25,44,.07),transparent 70%),var(--ya-card)' }}
// après
style={{ ...card }}
```

**Bouton principal**

```tsx
// avant
<Hv as="button" style={{ height: 40, padding: '0 6px 0 20px', borderRadius: 12, background: 'var(--ya-gradient-brand)',
  color: '#fff', boxShadow: 'var(--ya-shadow-cta)', … }}>
  {label}<span style={{ width: 30, height: 30, borderRadius: 99, background: '#fff', … }}><Icon name="arrowRight" /></span>
</Hv>
// après : la primitive (mêmes props, même libellé, même icône)
<CtaButton onClick={…}>{label}</CtaButton>
// ou, si on doit garder le Hv tel quel :
style={{ height: 40, padding: '0 16px', borderRadius: 'var(--ya-r-tile)', background: 'var(--ya-fill)',
  color: 'var(--ya-on-fill)', display: 'inline-flex', alignItems: 'center', gap: 8, … }}
// et l'icône sans disque : <Icon name="arrowRight" size={15} stroke={2.4} />
```

**Barre d'onglets / sélecteur**

```tsx
// avant : pilule sable, bouton blanc qui flotte
{ padding: 3, background: 'var(--ya-sand-100)', borderRadius: 99 }  /  { borderRadius: 99, background: 'var(--ya-seg-on)', boxShadow: … }
// après : utiliser <Segmented> du kit, ou recopier
{ padding: 2, gap: 4, background: 'var(--ya-inner-bg)', border: '1px solid var(--ya-border)', borderRadius: 'var(--ya-r-tile)' }
{ borderRadius: 'var(--ya-r-tab)', background: on ? 'var(--ya-tab-on)' : 'transparent', color: on ? 'var(--ya-ink)' : 'var(--ya-sand-500)' }
```

**Chiffre héros**

```tsx
// avant
<span style={{ fontFamily: 'var(--ya-font-num)', fontWeight: 650, fontSize: 'clamp(32px,4vw,48px)', letterSpacing: '-.03em' }}>
// après
<span className="ya-num" style={{ fontSize: 'var(--ya-fs-num-xl)' }}>
```

**Étiquette de colonne**

```tsx
// avant
<span style={{ fontFamily: 'var(--ya-font-mono)', fontSize: 11.5, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--ya-sand-500)' }}>
// après
<span className="ya-label">
```

**Bloc vide rayé** (`repeating-linear-gradient`) : il reste (ce n'est pas un halo), mais `padding` →
`'var(--ya-pad-card)'`, et son titre `clamp(24px,3vw,32px)` → `'var(--ya-fs-num)'`.

---

## 4. Ce que les primitives font déjà (ne pas les recopier)

| Primitive | Forme après S3 |
|---|---|
| `card` (anaUi) | fond `--ya-card-bg`, bordure `--ya-border`, ombre `--ya-card-shadow`, coin 18, marge 22, écart 18 |
| `Tile` / `TileSkeleton` | carte de la Console, étiquette en capitales 11, chiffre 28 (24 pour un texte), légende 12 |
| `CardHead` | titre 16 Space Grotesk, sous-titre 13 |
| `Takeaway` | bandeau rouge pâle bordé, coin 14, bouton secondaire à coin 12 sans disque |
| `nightCard` | fond nuit + reflet de la Console, bordure fine, aucun halo, aucun grain |
| `BrandArrowButton` | bouton rouge plat (40 px max), icône à côté du libellé |
| `TrendChart`, `StackChart`, `MultiLine`, `Gauge`, `Donut` | barres / arcs rouges PLATS, axes en étiquettes 11, infobulles coin 12, chiffre 20 |
| `CtaButton` (kit) | rouge plat, coin 12, 36 / 40 / 44 px, icône sans disque |
| `PillButton` (kit) | bouton OrgButton : `dark` = principal rouge, `light` = secondaire bordé, `ghost`, `danger` adouci |
| `Segmented` (kit) | barre d'onglets OrgTabs (coin 12 / 8) |
| `Badge`, `StatePill` | pastille 22 px, texte 11 (la pilule reste) |
| `Modal` | carte bordée, coin plafonné à 18, voile `--ya-scrim` |
| `Sheet` | fond de page, filet à gauche, ombre `--ya-sheet-shadow` |
| `.ya-skel` / `Skel` / `Sk` | squelette de la Console : os à l'encre 6 %, reflet qui balaie (respire si « réduire les animations ») |

Un écran qui dessine à la main ce qu'une primitive fait déjà la remplace par la primitive **seulement si le rendu
(éléments, libellé, ordre, comportement) est identique**. Sinon il recopie le style indiqué.

---

## 5. Liste de contrôle par fichier (le relecteur la lance)

```bash
f=src/tickets/analytics/SalesTab.tsx   # le fichier relu

# 1. Halos : doit rendre 0
/usr/bin/grep -c "radial-gradient" "$f"
# 2. Coins de 20 px et plus : 0
/usr/bin/grep -cE "borderRadius: (2[0-9]|[3-8][0-9])\b|borderRadius: '(2[0-9]|[3-9][0-9])px" "$f"
# 3. clamp() : 0
/usr/bin/grep -c "clamp(" "$f"
# 4. Dégradé de marque, ombre de CTA, mandarine : 0
/usr/bin/grep -cE "ya-gradient-brand|ya-shadow-cta|ya-tangerine" "$f"
# 5. Hex écrits en dur hors palette de données : relire chaque ligne rendue
/usr/bin/grep -nE "'#[0-9A-Fa-f]{3,8}'" "$f"
# 6. rgba en dur : relire chaque ligne (seules les palettes de données peuvent rester)
/usr/bin/grep -n "rgba(" "$f"
# 7. Pilules restantes : chaque ligne doit être une pastille, un point, une jauge ou un interrupteur
/usr/bin/grep -n "borderRadius: 99" "$f"
# 8. Chiffres trop gros : 0
/usr/bin/grep -cE "fontSize: (3[7-9]|[4-9][0-9])\b" "$f"
# 9. Tailles de texte encore en dur (à faire baisser vers 0 ; tolérées : graphiques SVG)
/usr/bin/grep -cE "fontSize: [0-9.]+" "$f"
# 10. Plafond de page : 0 (un maxWidth de paragraphe reste)
/usr/bin/grep -c "maxWidth: 1280" "$f"
```

Un écran est converti quand 1, 2, 3, 4, 8 et 10 rendent 0, que 5, 6 et 7 ne montrent que des exceptions
justifiées, et que `git diff` du fichier ne touche aucun libellé (`t(…)`), aucune donnée, aucun gestionnaire
d'événement, aucun ordre de rendu. Puis : capture sombre ET claire (`html[data-pro-theme="light"]`), téléphone et
bureau, comparée à la capture d'avant : mêmes éléments, même ordre.

Comptage global (toutes les cases en une ligne) :

```bash
bash -c 'F=$(find src/tickets/analytics src/tickets/clients -name "*.ts*" ! -name "*.test.*"); c(){ cat $F | /usr/bin/grep -oE "$1" | wc -l; }; echo fs $(c "fontSize: [0-9.]+") r20 $(c "borderRadius: (2[0-9]|[3-8][0-9])\b") r99 $(c "borderRadius: 99") radial $(c radial-gradient) clamp $(c "clamp\(") hex $(c "'"'"'#[0-9A-Fa-f]{3,8}'"'"'") rgba $(c "rgba\(") grad $(c "ya-gradient-brand|ya-shadow-cta|ya-tangerine")'
```

Point de départ (après S3, 16/12) : `fs 911 r20 28 r99 206 radial 15 clamp 90 hex 111 rgba 60 grad 90`.

---

## 6. À ne pas faire

- Ne jamais éditer `src/crm/**` : le CRM garde son design. Si un écran Tickets importe une pièce visuelle du CRM,
  on la remplace côté Tickets. (Au 16/12, Tickets n'importe du CRM que `Hv`, `Icon`, `motion`, `focusTrap`,
  `useNarrow`, `YunitFace` : comportements et icônes, aucun gabarit.)
- Ne jamais toucher `src/i18n/**`, `src/index.css`, `src/styles/pro-theme.css`.
- Ne jamais renommer une variable `--ya-*` existante : d'autres écrans la lisent. On en ajoute dans `theme.css`
  (les trois blocs n'existent pas ici : un seul bloc `.ya`, plus l'override clair si la valeur change en clair).
- Ne pas changer les animations d'entrée (comportement) dans cette vague.
