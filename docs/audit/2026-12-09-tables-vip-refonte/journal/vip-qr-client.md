# vip-qr-client — la page du client par le QR de table et l'impression des QR (journal, 09/12/2026)

Branche `claude/vip-qr-client-1fe222` (partie du socle, fusionnée avec `claude/vip-socle-fa0aa9` après ses compléments : tables
voisines, D3, passe 3). **Rien n'est poussé, fusionné ni déployé. Aucune migration.** Fichiers à moi : `src/vip/qr/*`,
`src/i18n/locales/vip/modules/qr.ts` (clés `vip.qr.*`, ×3).

## DEMANDES EXACTES (fichiers qui ne sont pas à moi)

1. **Route publique** — `src/App.tsx` (à côté de `GuestInvitePage`, ligne ~200 puis ~712) :
   ```tsx
   const TableQrPage = lazyWithRetry(() => import("./vip/qr/TableQrPage"));
   …
   <Route path="/q/:token" element={<TableQrPage />} />
   ```
2. **Aucune étape d'accueil, aucun bandeau d'app** — `src/lib/linktreePaths.ts` : ajouter `'/q/'` à `LINKTREE_PREFIXES` (et son
   commentaire : `// '/q/' = page du client par le QR d'une table VIP (sans compte).`). Sans cela `OnboardingGate` et les autres
   portes de page publique s'affichent sur `/q/`.
3. **Le jeton ne part jamais à PostHog** — `src/lib/posthogScrub.ts` (jeton du QR = secret dans l'adresse, même cas que `/t/`) :
   ```ts
   const TABLE_QR_PATH = /^(https?:\/\/[^/?#]+)?\/q\/.*$/i;
   export function isTableQrPath(p: string | null | undefined) { return !!p && /^\/q\/[^/?#]+/i.test(p); }
   // isSecretLinkPath : … || isTableQrPath(pathname)
   // scrubGuestPassUrl : … .replace(TABLE_QR_PATH, '$1/q/:token')
   ```
   (+ un test dans `posthogScrub.test.ts`). Ma page n'envoie AUCUN événement PostHog (le plan de marquage `YunoEvent` n'en
   prévoit pas pour ce service) ; seule la vue de page automatique (`capture_pageview`) est concernée.
4. **Mesure maison** — `src/lib/platformTraffic.ts` : ajouter `'/q'` à `SKIP_PREFIXES` (un service de table n'est pas de
   l'audience ; sinon `track_platform_view` enregistre `p_path = /q/<jeton>` dans notre base).
5. **En-têtes** — `public/_headers` : pour `/q/*` : `X-Robots-Tag: noindex, nofollow` et `Referrer-Policy: no-referrer` (le jeton
   est dans l'adresse) ; `public/robots.txt` : `Disallow: /q/`. La page pose déjà `<meta name="robots" content="noindex,nofollow">`.
   Aucune demande pour `worker/` ni `wrangler.jsonc` (le repli SPA sert `/q/*`) ; aucune CSP nouvelle (images des bouteilles :
   déjà servies par le stockage du projet, comme `VipMenuPreview`).
6. **`src/lib/productHost.ts`** : aucune ligne à ajouter a priori (le QR pointe sur `yunoapp.eu`, chemin ni CRM ni Billetterie),
   mais NON PROUVÉ : en local la porte est inactive. À vérifier sur un aperçu Cloudflare.
7. **Bouton d'impression** — page Plan de salle (action d'en-tête de la maquette « Imprimer les QR des tables »), dans
   `src/vip/plan/PlanPage.tsx` (session vip-plan) : `actions={<VipQrPrintButton scope={scope} eventId={scope.mode === 'organizer' ? eventId : null} />}`,
   import `import { VipQrPrintButton } from '../qr/print/QrPrintDialog';`. Le composant se suffit (RPC, zones, livraison).

## Fait

- **Page `/q/:token`** (`TableQrPage.tsx`, DA publique sombre, mobile d'abord, 3 langues par `useLocaleSection('vip')` — langue du
  téléphone, anglais sinon, comme le reste du site) : arrivée (logo `Wordmark`, club, soirée, pastille « TABLE n » à la couleur de
  la catégorie) ; table non ouverte → carte en consultation + phrase « un serveur va venir » (jamais un mur) ; table installée →
  code à 3 chiffres (trois cases, clavier numérique, collage, `one-time-code`) + prénom ; erreurs comptées et dites, blocage après 3
  avec quoi faire, code fermé après 12 (renouveler chez le serveur) ; connecté → « Bonsoir {prénom} », « Il vous reste X € inclus »
  puis PLUS AUCUN montant (« Minimum de la table atteint »), « Appeler le serveur » / « Demander l'addition » avec feuille de
  confirmation et état « Serveur prévenu ✓ », carte (`QrMenuGrid` : recherche, filtres par famille, grille 2 colonnes, photos 3/4
  comme `VipMenuPreview`), panier, feuille « Votre commande » (note pour le serveur, « Un serveur vient relire votre commande »,
  « Rien à payer ici »), suivi « Déjà commandé » (à relire → acceptée → servie / refusée / annulée).
- **Robustesse** (`useTableQr.ts`) : un seul envoi à la fois ; une réponse perdue garde le panier (verrouillé) et le renvoi RELIT
  d'abord le statut pour reconnaître la commande déjà arrivée (jamais de doublon) ; « Modifier ma commande » vérifie avant de
  relâcher ; une minute entre deux commandes dite à l'écran (limite serveur) ; table libérée / code renouvelé → jeton oublié, phrase
  propre ; relecture du statut toutes les 15 s (30 s tant qu'on attend l'installation), arrêtée onglet caché, recul doublé après
  erreur (60 s max) ; bandeau hors ligne ; une bouteille retirée de la carte sort du panier (dit) ; plusieurs téléphones : même
  table = mêmes commandes (QR pour toute la table).
- **Stockage sur l'appareil, strict nécessaire** : clé d'appareil (`yuno:vipqr:device`, l'anti-abus du serveur compte les essais par
  appareil) et jeton de session de table (`yuno:vipqr:s:<jeton>`, 24 h max). Aucun cookie, aucun traceur.
- **Impression** (`print/cards.ts`, `print/QrPrintDialog.tsx`) : `VipQrPrintButton` → `vip_table_qr_ensure` → liste des tables avec
  vignette QR, lien copiable, PNG par table ; livraisons par `deliverDocument` : feuille A4 prête à découper (6 par page, traits de
  coupe, PDF), une page A4 par table (grand QR, PDF), dossier zippé de PNG. QR dessiné en vecteur dans les PDF (38 ko la feuille), logo
  officiel `public/yuno-wordmark-dark.png` (jamais du texte), numéro de la table lisible de loin, texte imprimé trilingue fixe. Club :
  « QR permanents » ; organisateur sans club : « ces QR valent pour CETTE soirée » (D-S4 du socle).
- Tests : `src/vip/qr/__tests__/rules.test.ts` (26) et `cards.test.ts` (4).

## Prouvé

Parcours joué EN VRAI sur la démo (club `womber`, soirée Amore Night, table 20 installée, code par `vip_regenerate_table_code`, comptes
démo `owner@` et `viphost@`, front local branché à la prod, téléphone 375 px) : mauvais code (« il vous reste 2 essais »), blocage à la
3e erreur (« Ce téléphone est bloqué »), bon code → « Bonsoir », crédit 600 € → commande envoyée → vue serveur → `vip_accept_order`
→ la page passe à « Acceptée, elle arrive » (≤ 15 s) → `vip_deliver_order` → « Servie » et le crédit tombe à 410 € ; appel : feuille
de confirmation → « Serveur prévenu ✓ », puis `vip_update_request` → le bouton redevient « Appeler » ; `vip_finish_table` → page
rouverte : « Cette table a été libérée » + carte seule (le QR rouvert plus tard ne donne rien sans le code) ; table rouverte (nouveau
code) ; **réponse perdue** (fetch qui lève APRÈS l'arrivée de la requête) : panier verrouillé + « Réessayer » → une seule commande en
base, reconnue ; deux téléphones sur la même table (mêmes commandes) ; table non installée (21) en consultation ; ES et EN ; crédit
épuisé (`total_price` ramené à 100 puis remis à 600) : « Minimum atteint », aucun montant ; impression : PNG, feuille (1 page),
pages (3 pages), zip générés dans le navigateur. Captures WebP : `captures-qr/` (FR : code faux, connecté, feuille de commande,
envoyée, acceptée, confirmation d'appel, servie + appel, table libérée, téléphone bloqué, réponse perdue et reconnue ; EN :
consultation, minimum atteint ; ES : code, connecté sur table partagée ; `impression-cartes-png.webp`). `npx vitest run src/vip
src/i18n` 61 verts, eslint 0 erreur 0 avertissement sur mes fichiers, `tsc -p tsconfig.app.json` propre, `npm run build` OK.

## Pas prouvé

- La route `/q/…` sur `yunoapp.eu` (rien monté ; essai par une route provisoire locale, retirée), les demandes 3 à 6 ci-dessus.
- La fenêtre d'impression montée dans la Console (le bouton n'est monté nulle part : j'ai joué les fonctions de `print/cards.ts` et la
  RPC `vip_table_qr_ensure` en tant que `owner@` du club ; l'ouverture de la fenêtre, le téléchargement par `deliverDocument` et le
  cas organisateur (QR de soirée) sont à rejouer une fois le bouton monté). Les PDF ne sont pas vus à l'écran (comptage des pages et
  taille seulement) ; le QR s'est lu à l'œil sur le PNG, pas scanné avec un téléphone.
- Chargement initial HORS RÉSEAU (écran « Connexion impossible » écrit, non joué), 12 erreurs qui ferment le code, QR d'une table
  voisine, `?lang=` du lien, VoiceOver.
- Aperçu : le push du serveur à l'appel / l'addition (jamais pour la démo).

## Décisions pour Paul

- **D-Q1** « Minimum atteint » : j'ai gardé la carte verte mais SANS la phrase de la maquette « tout ce que vous commandez s'ajoute à
  l'addition » (elle fait réaliser la dépense) ; elle dit « Un serveur relit chaque commande avant de la préparer ». À confirmer.
- **D-Q2** Le prénom est obligatoire à la saisie du code (le serveur le voit sur la commande) ; le socle l'accepterait vide.
- **D-Q3** Prix : affichés par bouteille (comme la carte de la réservation), jamais de total ni de ligne de panier chiffrée ; le
  réglage « sans les prix » du club est respecté.
- **D-Q4** La page montre TOUTE la carte rendue par le socle, diluants compris ; `VipMenuPreview` cache softs et mixers. Le pro peut
  cacher ce qu'il veut (« cachée aux clients »). À trancher.
- **D-Q5** Pas de « rupture » : `get_table_menu` ne rend aucun stock (une bouteille inactive sort de la carte). À demander au socle si
  Paul veut un « épuisé ».
- **D-Q6** Bandeau de cookies (CMP) : il s'affiche sur `/q/` comme ailleurs. Pour un service de table c'est un mur au premier scan ;
  le cacher sur `/q/` demande une ligne dans le composant du bandeau (pas à moi). La page elle-même ne pose aucun cookie.
- **D-Q7** Un téléphone bloqué ne le sait qu'en retentant (état non gardé sur l'appareil) ; l'essai ne coûte rien côté serveur.
- **D-Q8** Un serveur qui renouvelle le code sort tous les téléphones de la table (« Le code de la table a changé »).

## État de la démo laissé

`vip_table_qr_ensure` a créé 17 jetons permanents pour le club démo (inoffensifs). Commande par le QR du club et de la soirée Amore Night
remise à FAUX (état d'origine). La réservation de Julia (table 20, code 600) a quelques commandes `client_qr` de test ; son prix est
remis à 600.
