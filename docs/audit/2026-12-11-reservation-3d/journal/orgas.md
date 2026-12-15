# Journal du lot E2 (la salle Casanova en 3D chez les organisateurs OUI.JADORE et Amoris)

Branche : `claude/zealous-joliot-b1a12c` (partie de `claude/resa-3d-mise-en-place-fc3ff6` à 90a9622d). Rien de poussé,
aucune migration. **Aucune écriture sur OUI.JADORE ni Amoris** : lectures seulement, et le script tourné à blanc.

## Fiche pour Paul (à confirmer avant toute écriture chez OUI.JADORE ou Amoris)

Salle Casanova, 9 tables, d'après tes précisions du 14/12 : prix de table FIXES, acompte 50 % en ligne, 8 personnes au
plus par table. Les montants sont la lecture du CTO (8 × le prix par personne) : **à confirmer**.

| Table | Groupe | Où | Prix de la table | Acompte en ligne (50 %) | Reste au club | Personnes |
|---|---|---|---|---|---|---|
| 1 | Backstage | fond du Backstage | 400 € | 200 € | 200 € | 8 au plus |
| 2 | Backstage | fond du Backstage | 400 € | 200 € | 200 € | 8 au plus |
| 3 | Backstage | fond du Backstage | 400 € | 200 € | 200 € | 8 au plus |
| 4 | Backstage | fond du Backstage | 400 € | 200 € | 200 € | 8 au plus |
| 5 | Patio | un peu à droite des 4 du Backstage | 320 € | 160 € | 160 € | 8 au plus |
| 6 | Patio | idem | 320 € | 160 € | 160 € | 8 au plus |
| 7 | Patio | idem | 320 € | 160 € | 160 € | 8 au plus |
| 8 | Piste | sur la piste | 280 € | 140 € | 140 € | 8 au plus |
| 9 | Piste | sur la piste | 280 € | 140 € | 140 € | 8 au plus |

Le client paie en plus les frais de service Yuno sur l'acompte (calcul habituel, jamais écrit en dur).

Réglages Casanova repris de ta démo provisoire :
- **Vue rapprochée du Backstage : un seul cadre, un seul prix** (les 4 tables sont dans la même catégorie ; le paquet
  ne garde qu'une étiquette de prix).
- **Vue assise : « Voir le DJ » seul**, pas de bouton du bar. La table 5 n'avait que le repère du bar : sa vue assise
  n'a plus aucun bouton de repère (elle garde les étiquettes des tables voisines).
- Tables 8 et 9 : pas de vue assise ni de vol dans les rendus (écart E9) ; si elles sont libres, leur carte s'ouvre
  « Sur le plan ». Dans ta démo provisoire elles étaient « Complet ».

### Mots à valider (écrits nulle part ailleurs ; la grille garde `null` et le script refuse d'écrire sans eux)

Proposition pour les trois catégories : **« Backstage »**, **« Patio »**, **« Pista »** (mots de ta démo provisoire ;
la soirée est à Ségovie, « Pista » se lit dans les trois langues). Autre choix possible : « Piste ».

### Ce que tu dois confirmer

1. Les prix 400 / 320 / 280 € (et donc les acomptes 200 / 160 / 140 €).
2. Les trois noms de catégories.
3. Le OUI à l'écriture chez OUI.JADORE (et chez Amoris quand il aura une soirée au Casanova), avec les mots que
   l'agent passera dans `--confirm`.

## 1. Lecture des deux comptes (15/12, aucune écriture)

| | OUI.JADORE (`9edb87cd-…`) | Amoris (`06ce47f8-…`) |
|---|---|---|
| Soirées à venir | 1 : « Après Ski By OUI.JADORE » (`2dc6d5e1-…`), 29/01/2027 23 h 59 (Madrid), Casanova, Ségovie, publique | **aucune** (ni au Casanova ni ailleurs) |
| Soirées passées au Casanova | aucune | aucune |
| Plan 2D de la soirée | aucun | — |
| Catégories / formules de la soirée | aucune | — |
| Tables de la soirée | **fermées** (`tables_enabled = false`), mode non réglé | — |
| Plans enregistrés | aucun | aucun |
| Demandes / paquets 3D | aucun | aucun |
| Encaissement Stripe | compte relié mais **encaissement NON actif** | actif |
| Club sur la soirée / co-hôtes | aucun club, aucun co-hôte | — |

### Ce qui manque pour qu'une soirée reçoive la 3D

- **Après Ski (OUI.JADORE)** :
  1. ta confirmation (prix, noms) puis le script en écriture : plan enregistré, paquet, catégories, plan de la soirée,
     mode « le client choisit sa table » ;
  2. **l'encaissement Stripe d'OUI.JADORE** : sans lui, aucune formule à acompte en ligne ne se vend (la page Billets
     ne montre que les formules « réglé sur place ») ;
  3. **ouvrir la vente des tables** de la soirée dans sa Console (le script ne le fait pas sur un compte réel) ;
  4. l'interrupteur général (`vip_3d_enabled`) et `VIP_3D_LIVE` allumés : hors démo, la 3D ne se montre qu'alors ;
  5. retirer la démo provisoire dans le même changement (commit préparé, point 6).
- **Amoris** : une soirée au Casanova à créer d'abord. Le plan enregistré et le paquet peuvent être posés avant (la
  salle reste alors prête pour toutes ses soirées qui prendront ce plan).

## 2. Le script

`scripts/vip-3d/casanova-for-organizer.ts` (avec `scripts/vip-3d/grids/casanova-demo.json`, grille de DÉMO, et
`scripts/vip-3d/grids/casanova-organisateurs.json`, grille d'OUI.JADORE / Amoris, prix à confirmer, noms `null`).
`casanova-to-v1.mjs` reçoit deux options (`--zoom-labels`, `--seat-marks`) ; sans elles, il rend le même fichier
qu'avant, octet pour octet (vérifié).

## 3. Usage du script

```
# à blanc (défaut)
npx vite-node scripts/vip-3d/casanova-for-organizer.ts plan --org <uuid> --grid scripts/vip-3d/grids/casanova-organisateurs.json --event <soirée>
# écriture, compte réel : seulement avec les mots de Paul, recopiés au journal d'audit
npx vite-node scripts/vip-3d/casanova-for-organizer.ts plan --org <uuid> --grid … --event … --write --confirm "<mots de Paul>"
# démo seulement
… demo-events --org <uuid> --write   ·   … cut --org <uuid> --event <soirée> --write   ·   … restore …
```
Rejouable : relancé sur la démo, il trouve le plan enregistré et le paquet « déjà là », met les catégories à jour et ne
retouche pas le plan de la soirée. Les RPC du pro tournent en SQL sous les claims de l'organisateur (aucune session
ouverte sur son compte) ; contrôle et activation sous les claims du super admin, comme le lot E. Pas de demande créée
(le paquet est enregistré directement sur le plan enregistré, comme l'écran admin le permet).

## 4. Preuve en vrai sur l'organisateur démo (`organizer@womber.fr`, 15/12)

App locale de cette branche (port 8141) contre la vraie base, Chrome sans tête (`scripts/demo/drive.mjs`), grille de
DÉMO (`casanova-demo.json` : prix de `womber`, Cabina 1 000 / Pasillo 800 / Palco 500 / Pista 300).

| Écran | Résultat | Capture (`captures/lot-e2/`) |
|---|---|---|
| Page Billets de « Casanova 3D · démo A » (soirée SANS club), téléphone | bloc « Vue 3D », 4 catégories, « Réserver une table dès 300 € » | `billets.webp` |
| Vue de haut | Backstage « Cabina 1 000 € / Pasillo 800 € », Palco « dès 500 € », Pista « dès 300 € », 9 tables | `c2.webp` |
| Vue rapprochée Backstage | Cabina minimum 1 000 €, Pasillo 800 € (2 étiquettes : 2 catégories dans la grille démo) | `c3.webp` |
| Vue assise table 3 | « Voir le DJ » et « Recentrer » seuls, **pas de bouton du bar** ; 800 €, acompte 400 € | `c4.webp` |
| Console `/organizer-app/vip/plan?tab=3d&event=<A>` | « Active », « En ligne depuis 15/12 », « Vue en 3D : 4 visites · 0 tables choisies · 0 réservées » | `console-avant.webp` |
| Table 1 de la soirée A déplacée (+20, `vip_save_floor_plan`) | A : 3D coupée, page Billets en 2D ; **B (même plan) garde la 3D** ; 1 notification à l'organisateur (« désactivé pour cette soirée »), **1** alerte admin `admin_vip_3d_cut` | `coupe-a.webp`, `coupe-b.webp`, `console-coupe.webp` |
| Plan de A remis à l'identique | « Votre plan est revenu à celui de la 3D », bouton « Réactiver la 3D » ; la 3D reste coupée tant qu'on ne clique pas | `console-remis.webp` |
| Clic « Réactiver la 3D » | « Active » ; en base : coupure supprimée, A et B servent la 3D | `console-reactive.webp` |

Remarque : la ligne « Vue en 3D » est remplie, et `20270114100000` (mesure) est dans `schema_migrations` : la migration
de mesure a été appliquée depuis l'état de l'assemblage (à mettre à jour dans `ETAT-ASSEMBLAGE.md`).

### État laissé sur la démo

Paquet organisateur `8eaf684c-cdd5-4f7a-918c-edbd4b8796a4` **actif** ; soirées « Casanova 3D · démo A » (19/01/2027)
et « démo B » (20/01/2027) privées, tables en vente, plan Casanova, 3D servie sur les deux, aucune réservation.

### Écrit en base (liste exacte, périmètre démo seulement)

| Quoi | Lignes |
|---|---|
| `events` | `f043fcc3-2c30-4a31-8f36-7f2f239a89f3` (démo A), `7a4e36bd-fb1e-4db4-aa5d-8930340c111c` (démo B) : privées, organisateur démo, puis `tables_enabled = true`, `tables_mode = 'elite'` (et ce que les déclencheurs de création posent : slug, liens suivis) |
| `vip_saved_plans` | `f1d2dc12-e4c6-46c5-9f5f-d25ccd0d3280` « Casanova » (organisateur démo) |
| `table_zones` + `table_packs` | 4 catégories (Cabina, Pasillo, Palco, Pista) et leur formule par défaut, sur chacune des deux soirées |
| `venue_floor_plans` | plan de A et de B ; A : table 1 déplacée puis remise (géométrie d'origine) |
| `storage.objects` (seau `vip-3d`) | 18 fichiers sous `o-ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9/8eaf684c-…/` |
| `vip_3d_packages` | `8eaf684c-…` : `checked` → `active` |
| `vip_3d_event_cuts` | une ligne pour A, supprimée par la réactivation |
| `admin_audit_log` | `vip_3d_activate` (motif « démo lot E2 ») |
| `admin_notifications` | `admin_vip_3d_cut` ×1 |
| `organizer_notifications` (organisateur démo) | `vip_3d_live`, `vip_3d_outdated` |

## 5. À blanc sur les deux comptes réels (15/12, rien d'écrit)

OUI.JADORE, soirée « Après Ski » :
```
À BLANC (rien n'est écrit) · organisateur OUI.JADORE (COMPTE RÉEL) 9edb87cd-b447-412c-90c7-782d666caecf
grille : Casanova chez OUI.JADORE et Amoris (précisions de Paul du 14/12). Prix lus par le CTO, À CONFIRMER par Paul ; noms des catégories à valider (null = écriture refusée).
  · (nom à valider) #F2B23C : tables 1, 2, 3, 4, 400 € la table, acompte 200 € en ligne, 8 pers.
  · (nom à valider) #B388FF : tables 5, 6, 7, 320 € la table, acompte 160 € en ligne, 8 pers.
  · (nom à valider) #2FC4C4 : tables 8, 9, 280 € la table, acompte 140 € en ligne, 8 pers.
  ! noms des catégories à valider : écriture refusée tant qu'ils manquent
  ! encaissement Stripe NON actif : un acompte en ligne ne se vend pas (seules les formules « réglé sur place » le seraient)
empreinte de la salle : sha256:32a9293e40884642db0e6057250f4fb270a592b1ecb90544b5bb3223fa10b048 (base = miroir, = plan du club démo)
plan enregistré « Casanova » : à créer (9 tables)
paquet : à déposer et activer · pré-contrôle de l'écran admin : OK (18 fichiers, 5991822 octets, vue rapprochée : 1 étiquette(s), vue assise : DJ seul)
  · warning seat_missing {"code":"seat_missing","level":"warning","tables":[{"id":"ca5a0000-0000-4000-8000-000000000008","label":"8"},{"id":"ca5a0000-0000-4000-8000-000000000009","label
soirée « Après Ski By OUI.JADORE » (2027-01-29 22:59:00+00, public) 2dc6d5e1-cddc-420b-9ceb-f6640f034dac
  · catégorie (nom à valider) : à créer (400 €, acompte 200 €)
  · catégorie (nom à valider) : à créer (320 €, acompte 160 €)
  · catégorie (nom à valider) : à créer (280 €, acompte 140 €)
  · plan de la soirée : à poser (géométrie Casanova)
  · mode : défaut → elite (le client choisit sa table)
  · vente des tables : FERMÉE, à ouvrir par l'organisateur dans sa Console (le script ne le fait pas)
  · interrupteur général éteint : la 3D ne se montrera qu'à l'allumage (soirée hors démo)

À BLANC : rien n'a été écrit.
```

Amoris (aucune soirée à venir) :
```
À BLANC (rien n'est écrit) · organisateur Amoris (COMPTE RÉEL) 06ce47f8-66a5-42d5-a7bf-56253619ff96
grille : Casanova chez OUI.JADORE et Amoris (précisions de Paul du 14/12). Prix lus par le CTO, À CONFIRMER par Paul ; noms des catégories à valider (null = écriture refusée).
  · (nom à valider) #F2B23C : tables 1, 2, 3, 4, 400 € la table, acompte 200 € en ligne, 8 pers.
  · (nom à valider) #B388FF : tables 5, 6, 7, 320 € la table, acompte 160 € en ligne, 8 pers.
  · (nom à valider) #2FC4C4 : tables 8, 9, 280 € la table, acompte 140 € en ligne, 8 pers.
  ! noms des catégories à valider : écriture refusée tant qu'ils manquent
empreinte de la salle : sha256:32a9293e40884642db0e6057250f4fb270a592b1ecb90544b5bb3223fa10b048 (base = miroir, = plan du club démo)
plan enregistré « Casanova » : à créer (9 tables)
paquet : à déposer et activer · pré-contrôle de l'écran admin : OK (18 fichiers, 5991822 octets, vue rapprochée : 1 étiquette(s), vue assise : DJ seul)
  · warning seat_missing {"code":"seat_missing","level":"warning","tables":[{"id":"ca5a0000-0000-4000-8000-000000000008","label":"8"},{"id":"ca5a0000-0000-4000-8000-000000000009","label
aucune soirée donnée (--event) : seule la salle serait posée

À BLANC : rien n'a été écrit.
```

Et la porte : `--write` sans `--confirm` sur OUI.JADORE →
```
REFUS : OUI.JADORE n'est pas un compte démo : écriture refusée sans --confirm "<mots de Paul>"
```

## 6. Retrait de la démo provisoire (préparé, à part)

Un commit séparé, le DERNIER de la branche (identifiant dans le message de fin de session) : retire
`src/lib/demo3d.ts`, `src/components/demo/Demo3dOuiJadore.tsx`, `public/demo3d/` et leurs usages (`src/App.tsx`,
`src/pages/TicketSelection.tsx`, `src/pages/EventDetails.tsx`, deux lignes de `vite.config.ts`). À ne fusionner
qu'avec l'activation réelle de la 3D sur « Après Ski ».


## 7. Le manque : transfert d'un plan 3D d'un organisateur vers un club (rien de construit)

Le jour où le Casanova ouvre son compte, sa 3D doit vivre sur le CLUB (plan du club, `vip_3d_packages.venue_id`).
Aujourd'hui rien ne le permet : un paquet a une portée fixe, et son dossier (`o-<organisateur>/…`) porte cette portée.
Ce qu'il faudrait, au plus simple :
1. Une fonction admin `admin_vip_3d_transfer(paquet, club, motif)` : super admin seul, motif écrit au journal.
2. Préalable vérifié par la base : le plan DU CLUB a la même empreinte que le paquet (on y pose d'abord la salle
   Casanova, mêmes ids de tables, par « Appliquer un plan enregistré » ou par le script).
3. Elle crée un NOUVEAU paquet `venue_id = club` (même manifeste), copie les fichiers vers `v-<club>/<nouveau>/`
   (copie de stockage, jamais un déplacement : le dossier de l'organisateur reste servi tant que ses soirées en ont besoin),
   puis le contrôle et l'active par les fonctions existantes ; l'ancien paquet reste à l'organisateur ou est retiré, au choix.
4. Les soirées de l'organisateur AU club (club partenaire) prendraient alors la 3D du club par la règle actuelle.
Variante sans code : une nouvelle livraison du même dossier au club par l'écran admin (demande du club, dépôt, contrôle,
activation) ; c'est faisable dès aujourd'hui, la fonction de transfert n'évite que le re-téléversement.

## 15/12 : écrit chez OUI.JADORE (oui de Paul : « Oui, ces prix », puis « Oui, écris »)

Par la session directrice, `casanova-for-organizer.ts plan --write --confirm "Oui, écris"`, soirée « Après Ski By
OUI.JADORE » (`2dc6d5e1…`). Écrit : plan enregistré « Casanova » `96e3820c…`, paquet `a5291cef…` actif (18 fichiers
sous `vip-3d/o-9edb87cd…/a5291cef…/`, contrôle de la base ok, avertissement `seat_missing` tables 8 et 9), trois
catégories de la soirée (Backstage 400 €, Patio 320 €, Pista 280 €, acompte 50 %, 8 personnes), plan de la soirée,
mode « le client choisit sa table ». Relu en base : 3 zones, 3 formules, `tables_enabled = false`.
- L'activation a émis à OUI.JADORE la notification « Your 3D floor plan is live » (19:01 UTC). Elle est en avance :
  l'interrupteur général est éteint, leurs clients ne voient pas encore la 3D.
- NON fait : ouvrir la vente des tables (geste de l'organisateur), Stripe (inactif chez eux), retrait de la démo
  provisoire (`b1941e1b` toujours non fusionné : interrupteur éteint, la vraie 3D ne remplace pas encore le lien
  `?demo3d=1`). Amoris : rien écrit (aucune soirée à venir).
