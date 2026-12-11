# Refonte Tables VIP — cahier des charges commun (09/12/2026)

Lu par TOUTES les sessions du chantier. L'orchestrateur est la session « Tables VIP : refonte » de Paul ; chaque
session construit UNE fonctionnalité sur sa branche et tient son journal dans
`docs/audit/2026-12-09-tables-vip-refonte/journal/<nom>.md`.

## 1. But

Refaire la façon dont un club ou un organisateur UTILISE le VIP, en gardant la technique qui marche (checkout,
argent, factures, avoirs, placement, QR d'invités, porte). Livrable : fonctionnel, prêt à être vendu, conforme aux
maquettes validées par Paul. Ce n'est pas une démo : vraies données, vrais droits, trois langues, deux thèmes.

## 2. Les maquettes validées = la référence

Dans `docs/audit/2026-12-09-tables-vip-refonte/maquette/` (HTML autonomes, tout est cliquable) :

- `console-vip-v2.html` : la Console. Catégorie « VIP » de la barre latérale, six pages (Vue d'ensemble,
  Réservations, Ce soir, Plan de salle, Tables et tarifs, Carte des bouteilles) + « Téléphone (client · QR de table) ».
  Son mode « Serveur (version d'essai) » n'est PAS la référence de l'app serveur.
- `app-serveur-vip-v5.html` : l'app du serveur VIP (Yuno Pro). Liste des écrans à gauche, `?s=<clé>&bare=1` ouvre un
  écran seul (clés dans le tableau `P` en fin de fichier).

Les ouvrir dans Chrome (ou en capture : `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
--headless=new --screenshot=… --window-size=1500,1000 file://…`). Disposition, hiérarchie, mots, états et couleurs
des maquettes font foi. Ce qui n'est pas dessiné suit `docs/DESIGN_SYSTEM.md` (surface pro) ; la page du client suit
`docs/DESIGN_SYSTEM_PUBLIC.md` et le vrai design de `src/components/vip/VipMenuPreview.tsx`.
Un mot ou un nom que la maquette ne fixe pas se propose à l'orchestrateur avant d'être écrit (règle de Paul).

## 3. Le modèle, tel que le pro le voit

- **Catégorie** (ex. Floor, VIP, Ultra VIP) : nom, couleur, places, prix (minimum de consommation), acompte, mode de
  règlement (en ligne ou sur place). Réglée UNE fois. **Table** = un numéro + une catégorie (+ bloquée ou non).
  Cela remplace, à l'écran, zones + formules + lien table-formule.
- **Technique** : aucune migration destructive. `table_zones`, `table_packs`, `venue_floor_plans`,
  `table_reservations` et tout le chemin d'argent (`create-table-checkout`, `verify-*`, factures, avoirs, `fees.ts`)
  continuent de marcher tels quels, soirées en vente comprises (Amoris × Casanova a des réservations réelles). La
  catégorie est une couche au-dessus (une zone et sa formule par défaut, ou une table/vue dédiée : la session Socle
  tranche, l'écrit dans son journal, et donne le contrat aux autres). Un compte qui a plusieurs formules dans une zone
  ne perd rien : il les retrouve (mode avancé de « Tables et tarifs »).
- Tout vaut aux DEUX portées : club (`venue_id`) et organisateur sans club (event-scopé, section « Tables VIP d'un
  organisateur SEUL » de `CLAUDE.md`), et au manager de club. Collab : règles existantes inchangées.
- **Plan 2D à plat** (plus de 3D) : murs en lignes brisées, éléments (bar, DJ, scène…) à rotation libre, étiquettes,
  tables rondes ou carrées, photo du plan en calque de fond pour décalquer. États par couleur, les mêmes partout :
  libre = contour à la couleur de la catégorie ; réservée = blanc ; arrivé = bleu qui pulse ; installée = vert ;
  bloquée = hachuré. Pastille rouge = quelque chose attend (commande à relire, appel, addition).
- **Réservation** : à placer → placée (réservée) → arrivé (porte) → installée → terminée ; annulée / absent.
  Placer, déplacer, combiner deux tables : règles D2 / D3 (`vip_set_table_placement`), jamais de nouveau débit en ligne.
- **Commande de bouteilles** (aucun lien avec le bar, qui reste en pause ; décision D8 : rien n'est payé en ligne) :
  `précommande` → à l'installation `à livrer` ; commande du client par le QR ou prise par le serveur → `à relire` →
  acceptée `à livrer` → `livrée` (entre au compte de la table) ; refusée. Toute la carte est chez le serveur ;
  « cachée aux clients » ne la cache qu'au client.
- **QR de table** : un QR fixe par table, sans compte ni connexion. Le serveur installe la table, ce qui crée un
  **code à 3 chiffres** (affiché au serveur, dit au client) ; le code meurt quand la table est libérée ; 3 erreurs
  bloquent. Sans code : la carte en consultation. Avec : commander (toujours relu par un serveur), « Appeler le
  serveur », « Demander l'addition ». Le client voit « Il vous reste X € inclus » jusqu'au minimum, puis PLUS AUCUN
  montant cumulé (décision de Paul). Prénom seul. Une table réservée non installée ne commande pas.
- **Ce soir** : la Console suit en direct ce que font les serveurs (fil d'activité, qui est connecté, plan vivant).

## 4. La Console : une catégorie « VIP », une page par besoin

Groupe « VIP » dans les barres latérales club (`buildNavGroups`, `src/components/app-shared.tsx`), organisateur
(`buildOrgNavGroups`) et manager, entre Événements et Ventes & finances (exception assumée à la règle des cinq
groupes : décision de Paul). Pages et adresses (`/owner/vip/…`, `/organizer-app/vip/…`, `/manager/vip/…`) :

| Page | Adresse | Question |
|---|---|---|
| Vue d'ensemble | `vip` | Où en est mon VIP, que dois-je faire ? Guide vers les autres pages. |
| Réservations | `vip/reservations` | Qui vient, où je les mets ? Liste classée + plan, placement avec validation. |
| Ce soir | `vip/tonight` | Que se passe-t-il en salle, en direct ? |
| Plan de salle | `vip/plan` | Dessiner / corriger la salle. |
| Tables et tarifs | `vip/rates` | Catégories, prix, acomptes, soirées ouvertes. |
| Carte des bouteilles | `vip/menu` | Bouteilles, prix, photos, visibles ou non. |

Les anciennes adresses (`…/tables`, `…/vip-service`, leurs `?tab=`) redirigent vers la page qui répond ; aucun lien
mort (notifications, e-mails, mode d'emploi, assistant, `collabToolHref`). Les anciennes pages ne sont supprimées
qu'à la toute fin, par la session d'intégration, quand la parité est prouvée.

## 5. L'app du serveur VIP (Yuno Pro)

Disposition de `app-serveur-vip-v5.html` : Accueil (une chose « Maintenant », puis « Aussi à faire » avec un mot de
type au-dessus de chaque ligne), Salle (plan en grand qu'on fait glisser, raccourcis par catégorie, « Toute la
salle »), « + » (ouvrir une table sans réservation, prendre une commande, déplacer, encaisser, scanner, chercher),
Commandes (à relire, à livrer, précommandes ; livrées repliées), Tables (la salle en liste). Soirée, équipe et
réglages derrière l'avatar.

**Règle de Paul (09/12) : toute action importante passe par une DOUBLE VALIDATION avec résumé.** Installer / placer
un client, ouvrir une table sans réservation, déplacer, accepter ou refuser une commande, marquer livrée si cela
entre au compte, clore une table (« Réglé, libérer »), encaisser, marquer absent, annuler : un écran ou une feuille
de résumé (qui, quelle table, quoi, quel montant, ce que ça change) puis un bouton de confirmation. Jamais
`window.confirm`. Les gestes sans conséquence (ouvrir une fiche, « J'y vais ») restent directs. Même règle côté
Console pour placer, déplacer, annuler.

Client sans réservation : prénom et nom obligatoires, nombre de personnes, e-mail facultatif.
Le reste vient de `docs/audit/2026-12-08-app-hote-vip/00-ANALYSE.md` (constats C1 à C12, version cible) : portée
SOIRÉE (branche S1, déjà sur la base de ce chantier), chaque geste = une RPC atomique rejouable, file hors ligne,
scan, recherche, invités entrés, push du serveur.

## 6. Règles de chantier

- Lire `CLAUDE.md` (racine) avant de coder : i18n (3 langues, sections à part quand elles existent), thème pro clair
  ET sombre (`src/styles/pro-theme.css`, jamais `rgba(255,255,255,…)` en dur), `useTabParam`, `OwnerHeader` / layout
  orga, `PhoneInputWithCountry`, montants en CA club (`fees.ts`), accès assisté et aperçu démo (gardes), toute
  fonction SECURITY DEFINER finit par ses REVOKE / GRANT, jamais `anon` sur une RPC pro.
- Décisions déjà prises : `docs/audit/2026-11-24-tables-vip/DECISIONS.md` (D1 à D17). Ne pas les rouvrir.
- **Base de données : la session Socle écrit TOUT le schéma du chantier.** Une autre session qui a besoin d'un
  changement de base le demande à l'orchestrateur (message), elle n'écrit pas de migration dans son coin. Avant de
  nommer une migration : `git fetch origin main` et vérifier que le timestamp est libre.
- **Rien n'est appliqué en prod, déployé, poussé ni fusionné sans le feu vert de l'orchestrateur.** La prod est la
  seule base : une migration se répète en transaction annulée (`BEGIN … ROLLBACK`, smoke `RAISE EXCEPTION
  'SMOKE_OK'`), UN seul test SQL lourd à la fois, jamais pendant celui d'une autre session.
- Chaque session ne touche que SES fichiers (section 7). Un besoin dans un fichier partagé (barre latérale, routes de
  `App.tsx`, composants du socle) se demande à l'orchestrateur.
- Finir = `npx vitest run` et `npm run lint` verts sur ses fichiers, écrans comparés à la maquette par captures
  (compte démo, `scripts/demo/drive.mjs`, clair et sombre, ordinateur et téléphone), journal à jour : ce qui est fait,
  ce qui est prouvé, ce qui ne l'est pas, ce qui reste à décider par Paul. Commits atomiques sur sa branche,
  `git add <fichiers précis>`.
- Pas de Meta, pas de Stripe réel, aucun envoi réel depuis la démo.

## 7. Les sessions

| Session | Contenu | Fichiers à elle |
|---|---|---|
| `vip-socle` | Schéma complet (catégories, plan 2D v2, tables bloquées, états de commande, code de table, appels / additions, fil d'activité, photos des bouteilles), RPC et droits, types, bibliothèque partagée (`src/vip/` : modèle, hooks de lecture, composant de plan en lecture, couleurs d'état, double validation), groupe « VIP » des barres latérales, routes et coquilles des six pages, redirections | migrations, `src/vip/lib`, `src/vip/shared`, barres latérales, `App.tsx` |
| `vip-plan` | Plan de salle : l'éditeur 2D | `src/vip/plan/*` |
| `vip-tarifs-carte` | Tables et tarifs + Carte des bouteilles | `src/vip/rates/*`, `src/vip/menu/*` |
| `vip-reservations` | Vue d'ensemble + Réservations (classement, placement validé, ajout manuel, annulation) | `src/vip/home/*`, `src/vip/reservations/*` |
| `vip-ce-soir` | Ce soir : direct, fil d'activité, plan vivant | `src/vip/tonight/*` |
| `vip-qr-client` | Page du client par le QR de table, génération / impression des QR | `src/vip/qr/*`, page publique |
| `vip-app-serveur` | App du serveur VIP v5, gestes atomiques, hors réseau, scan, push | `src/pages/VipHostDashboard.tsx`, `src/components/vip-service/*`, `src/hooks/useVipNight.tsx` |
| `vip-integration` | En dernier : parité puis retrait des anciennes pages, mode d'emploi ×3, assistants, MCP, démo semée, bout en bout porte → app → Console, plan de mise en prod | transverse |

`vip-socle` d'abord, seule. Les six suivantes en parallèle sur sa branche. `vip-integration` à la fin.
