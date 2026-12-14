# Journal du lot B (« Vos infos » de la réservation en 3D, écran `c6`)

Branche : `claude/fervent-booth-b6f56b` (partie de `claude/resa-3d-mise-en-place-fc3ff6`, commit de départ 8d6791c1).

## Fait (14/12)

| Livrable | Où |
|---|---|
| Page « Vos infos » de la maquette | `src/vip/plan3d/checkout/Table3dInfos.tsx` |
| Reçu, retour à la salle, décision (purs) | `src/vip/plan3d/checkout/receipt.ts` |
| Mots ×3 (fichier à part, voir « Choix ») | `src/vip/plan3d/checkout/words.ts` |
| Tests (15) | `src/vip/plan3d/checkout/__tests__/receipt.test.ts` |
| Branchement | `src/pages/TableCheckout.tsx` (ajouts seulement : décision 3D, rendu de la page, `requireTwoWords` en 3D) |
| Captures | `captures/lot-b/` |

Comment ça marche :
- L'adresse porte `table=<id>&from=3d` (`readTableCheckoutParams` du socle). Une fois les données lues (soirée, formule,
  plan, tables prises), `TableCheckout` décide UNE fois (`decideTable3d`) : table encore choisissable
  (`clientTableAction === 'select'`, groupe de l'adresse) → page de la maquette, la table posée en
  `requestedTableId` / `placementStatus = 'requested'` ; table prise ou bloquée → retour à la salle
  (`<soirée>/billets?table=<id>`) avec « La table N est déjà prise » ; tout autre cas (table inconnue, autre formule,
  groupe trop grand, pas de plan, club qui place) → l'écran d'aujourd'hui. La décision ne se rejoue jamais : la
  réservation créée au paiement rend la table indisponible, la page ne doit pas partir dans la salle pendant l'envoi.
- Tant que la décision n'est pas prise, le squelette d'aujourd'hui s'affiche (pas d'éclair de l'ancien écran).
- Aucun montant n'est calculé dans la page : `buildTable3dReceipt` range ceux de `calculatePricing`. Seul dérivé :
  le prix par personne (total frais compris ÷ groupe, arrondi à l'euro supérieur, jamais envoyé).
- Champs, date de naissance (`AdultBirthGate`), case marketing (`MarketingOptIns`, e-mail seulement), code promo,
  remarque, bouteilles, conditions (`TermsNotice` + `recordTermsAcceptance`), liste d'attente : ceux de
  `TableCheckout`, mêmes états, même `handleSubmit`. Le corps envoyé à `create-table-checkout` a la même forme.
- « Changer » rouvre la salle sur la question du nombre (`?table=<id>&guests=ask`) ; « Changer de table » et la flèche
  Retour la rouvrent à la table (`?table=<id>`). Adresses : `roomReturnHref` (à confirmer par le lot A, question
  envoyée le 14/12, pas de réponse à l'heure de ce journal).

## E6 : ce que devient une table demandée après le paiement (vérifié dans le code et joué sur la démo)

- **Paiement en ligne (Stripe ou simulé démo)** : la réservation est créée par `reserve_table_slot` avec
  `requested_table_id` et `placement_status = 'requested'`, puis passe `paid`. Rien ne la passe en `approved` après le
  paiement (`verify-table-payment` et `stripe-webhook` ne touchent pas au placement). Joué : réservation
  `17ba061f-…` (démo, table 2) → `status paid`, `placement_status requested`, `assigned_table_id null`.
- La table est **retenue pour le client** : `reserve_table_slot` (verrou par table) et `get_event_table_availability`
  la comptent prise dès la demande (35 min pendant le paiement, puis tant que la réservation vit). Personne d'autre ne
  peut la réserver.
- Mais c'est le **club qui confirme** dans le Service VIP (`vip_set_table_placement` : `assign` → `approved`, une autre
  table → `modified`, ou « placement à l'arrivée »). Il peut donc déplacer le client.
- **Formule réglée sur place** : la table est attribuée d'office (`assigned_table_id`, `approved`) par
  `create-table-checkout`.
- `vip_placement_enabled` ne change rien à cette règle ; il décide seulement si le client peut choisir (sans lui, pas
  de table dans l'adresse, donc l'écran d'aujourd'hui).

**Conséquence : « la table est à vous au paiement » (SPEC 2.3, note de l'écran `c6`) n'est pas vrai** pour un paiement
en ligne : elle est réservée pour vous, le club confirme. Cette phrase n'est écrite nulle part dans la page (la
maquette ne l'affiche pas non plus, elle n'est que dans les notes). À trancher par Paul : soit la page de confirmation
(zone « Après paiement ») dit « table demandée, le club confirme », soit le serveur passe la demande en `approved` au
paiement (ce serait toucher au chemin d'argent / au placement : hors de ce lot).

## Prouvé

- Club démo `womber`, soirée « Yuno Reggaeton Party » (19/12), compte `owner@womber.fr`, largeur téléphone (390) :
  - table 3 (Pasillo, 800 €, acompte fixe 400 €) : 800 / 16 / **816 €**, « Vous êtes 6 · 136 € par personne »,
    acompte en ligne **416 €**, au club **400 €** : les chiffres de la maquette (`captures/lot-b/c6-table3.webp` à
    côté de `captures/c6.webp`).
  - table 2 (Cabina, 1 000 €, acompte 500 €) : écran 1 000 / 20 / 1 020, 170 €/pers., 520 en ligne, 500 au club ;
    **serveur** (`table_reservations`) : `total_price 1000`, `deposit 500`, `management_fee 20` : identiques.
    Corps envoyé : `requestedTableId` = table 2, `placementStatus 'requested'`, `guestCount 6`, `ageDeclaration`,
    même forme que l'écran d'aujourd'hui.
  - table prise entre-temps (table 2 après ce paiement) : retour à `…/billets?table=<id>`
    (`captures/lot-b/table-prise-retour-salle.webp` ; la salle s'ouvrira avec le lot A).
- **Non-régression** : même adresse sans `from=3d`, capture AVANT (fichier de `HEAD`) et APRÈS : **identiques au pixel
  près** (`sans-3d-avant.webp`, `sans-3d-apres.webp`). Avec `table=&from=3d` sur l'ancien code : même écran
  qu'aujourd'hui (les paramètres étaient ignorés).
- `npx vitest run` : 231 fichiers, 2 729 tests verts. `npm run lint` : 0 erreur. `npm run build` : vert.
  `tsc -p tsconfig.app.json` : aucune erreur dans les fichiers du lot.

## Non prouvé

- **Le clic « Continuer vers le paiement » depuis le navigateur** : depuis `localhost`, les fonctions serveur refusent
  l'origine (verrou `yunoapp.eu`, connu) ; l'app recharge alors la page. Le corps exact produit par la page a été
  capturé puis envoyé au serveur avec la session démo (même jeton, mêmes en-têtes sauf l'origine). À rejouer sur une
  préversion déployée.
- Paiement Stripe réel (1 €), app iPhone, navigateur d'Instagram.
- Le message « La table N est déjà prise » : envoyé (toast) avant le retour à la salle, non vu sur la capture
  (la page Billets se recharge) ; la salle du lot A doit aussi le dire (SPEC 2.2, point 6).
- Remise (code promo, promoteur), frais absorbés, formule « réglé sur place », personnes en plus : couverts par les
  tests purs (rangement des montants), pas joués sur la démo.
- Le bouton « Changer » / « Changer de table » ouvre la salle seulement quand le lot A lit `?table=` (et
  `guests=ask`) sur la page Billets.

## Laissé en base

- Réservation de test `17ba061f-c338-4f71-a67d-839da8bbe62b` (démo, payée simulée, table 2 de « Yuno Reggaeton
  Party », `owner@womber.fr`). Elle rend la table 2 prise, comme dans la maquette. Le lot E peut l'annuler s'il
  remet ses propres états.

## Choix pris (à relire par la directrice)

- **Mots dans un fichier à part** (`words.ts`, triplets EN/FR/ES) plutôt que dans `vip/modules/res3d.ts`, partagé avec
  le lot A : les deux lots y auraient ajouté des clés au même endroit (conflit à la fusion). À fusionner au lot Z si
  souhaité.
- **« Minimum en consommation » = prix de la formule** (`base_price`, plus le prix du soir de `event_table_settings`).
  C'est ce que la maquette appelle ainsi ; une formule dont le prix n'est pas un minimum en consommation (entrée +
  bouteille) serait mal nommée. Le champ `minimum_spend` de la formule n'est pas affiché.
- **Une seule case marketing** (e-mail, au nom du club ou de l'organisateur), comme la maquette : pas de case SMS ni
  Yuno sur cette page (moins de consentements demandés, jamais plus). Un accord déjà donné reste repris par
  `handleSubmit` comme aujourd'hui.
- Prénom | Nom en deux cases (`BuyerFields splitName`) : en 3D le nom exige deux mots (`requireTwoWords`), comme le
  paiement billet.
- Pas de cadenas dans le bouton (la maquette n'en a pas).
- Zone : son nom seul (« Pasillo »). La maquette écrit « Backstage · Pasillo » (secteur · catégorie) : le secteur vit
  dans le paquet 3D, que cette page ne lit pas.
- Une formule réglée sur place garde la page : pas de frais, « Au club, le soir même » = tout, phrase « Rien à payer
  en ligne », bouton « Confirmer ma table ».
- Le lien de connexion garde l'adresse (`/auth?redirect=…`), comme aujourd'hui.

## Mots à valider (textes provisoires, `words.ts`)

| Clé | FR proposé |
|---|---|
| `extra` | « Personnes en plus · N » |
| `discount` | « Code XXX » |
| `paidOnline` | « Payé en ligne » (formule sans acompte) |
| `onSite` | « Rien à payer en ligne : tout se règle au club, le soir même. » |
| `ctaOnSite` | « Confirmer ma table » |
| `arrival` | « Arrivée avant HH:MM » |
| `more` | « Code promo, remarque pour le club » (repli, Q2) |
| `connected` | « Connecté · Prénom » (maquette : « Connectée · Lucie », accordé ; ici sans genre) |
| EN / ES | toutes les traductions, la maquette n'existe qu'en français |

## Écarts avec la maquette (après la reprise du 14/12)

- Repli « Code promo, remarque pour le club » sous le reçu (Q2, absent de la maquette).
- En-tête : le nom de la soirée (la maquette montre « Amoris », l'organisateur).
- Zone : son nom seul (« Pasillo » ; la maquette : « Backstage · Pasillo », le secteur vit dans le paquet 3D).
- Compte connecté : la date de naissance connue s'affiche dans ses cases, non modifiable (elle est déjà au profil).
- Une correction d'adresse proposée (« Vouliez-vous dire … ? ») et l'erreur sous un champ n'apparaissent qu'en cas de
  besoin ; la maquette n'en montre pas.

## Point d'arrêt (14/12, arrêt demandé pour limite de crédits)

- Fait : lot B terminé et commité (page « Vos infos », reçu, retour à la salle, tests, preuves démo, journal).
- En cours : rien ; aucune modification non commitée.
- Prochaine étape : réponse du lot A sur l'adresse qui rouvre la salle (`?table=`, `&guests=ask`), à aligner si elle diffère.
- Prochaine étape : rejouer le clic « Continuer vers le paiement » sur une préversion déployée (origine `yunoapp.eu`).
- Prochaine étape : décisions de Paul sur E6 (table « demandée » après paiement) et les mots à valider.

## Reprise du 14/12 (consigne : `?s=c6` à l'identique, trois langues entières)

- Champs refaits comme la maquette (`Table3dFields.tsx`) : libellé mono au-dessus de chaque case (« Prénom », « Nom »,
  « E-mail », « Téléphone · pour vous joindre le soir même », « Date de naissance · 18 ans ou plus »), cases pleines
  48 px coins 12, exemples « Lucie », « Fernandez », « lucie@email.com », « JJ MM AAAA », aucune ligne d'aide. Mêmes
  règles qu'avant (`buyerFormErrors`, `composeFullName`, porte des 18 ans, date gardée au profil).
- Une seule case d'accord, texte de la maquette : « Recevoir les prochaines soirées de … par e-mail (facultatif) ».
  La preuve enregistre CE texte (`optInText`, clé `vip.res3d.optIn`), pas celui du paiement d'aujourd'hui. Élision
  « d' » devant une voyelle, jamais devant Y (« de Yuno »). Remarque : `marketingConsentWording` (paiement
  d'aujourd'hui) élide devant Y et écrirait « d'Yuno » : à corriger à part.
- Phrase sous le bouton de la maquette, avec ses deux liens (conditions de vente, politique de confidentialité).
- Fondu d'entrée 0,32 s (la page arrive par-dessus la salle). « Changer » et « Changer de table » renvoient à
  `…/billets?table=<id>` (+ `&guests=ask`) : la salle elle-même et son fondu sont au lot A.
- Titre « Table N » / « Mesa N » depuis le numéro du plan (le nom « Table 3 » posé par le club restait en français en
  espagnol). « Connecté · Paul » avec le prénom en gras, comme la maquette. Plus de cadenas.
- **Trois langues lues à l'écran en entier** (texte de la page relevé en FR, EN, ES, repli ouvert) : aucun mot d'une
  autre langue, hors données (noms de zone « Pasillo », nom de soirée). Captures : `lot-b-fr|en|es-page-entiere.webp`.
- **Côte à côte avec la maquette** rendue dans Chrome (`?s=c6&fill=1`, état connecté) : `c6-maquette-vs-lot-b.webp`
  (la maquette sort plus sombre : son voile d'intro). `c6.webp` du dossier date d'avant les cases pleines.
- Non-régression refaite : sans `from=3d`, capture identique au pixel près à celle de l'ancien code.
- `npx vitest run` 2 730 verts, `npm run lint` 0 erreur, `npm run build` vert.
- Mots ajoutés (EN / ES proposés, FR = maquette) : libellés des champs, exemples (« Lucy », « Lucía »), « Il faut avoir
  18 ans ou plus pour réserver une table. » (proposé), « Vouliez-vous dire … ? » / « Corriger » (proposés),
  « Mesa N ».

## Accord du lot A (14/12)

Le lot A confirme les adresses : `…/billets?table=<id>` (salle assise à la table si libre, sinon vue de haut et « La
table N est déjà prise ») et `…/billets?table=<id>&guests=ask` (rouvre sur « Vous serez combien ? »). Le helper est
`roomReturnHref` dans `src/vip/plan3d/checkout/receipt.ts` (pas de fichier `roomHref.ts`). Le Retour du navigateur
depuis « Vos infos » reprend le calque par l'historique (sessionStorage `yuno.vip3d.resume.<eventId>`, côté lot A).
À joindre au lot Z : la flèche Retour de la page pousse `?table=<id>` ; elle pourrait faire un retour d'historique
quand l'entrée du calque existe.

## Demande du lot A : « Vos infos » sans attendre le chargement (14/12)

La forme de la page (`Table3dInfosSkeleton` : en-tête, billet, reçu, champs avec leurs vrais libellés, bouton,
phrase des conditions) s'affiche dès l'adresse `table=…&from=3d`, avant toute lecture, et porte le fondu de 0,32 s.
La page remplie la remplace sans second fondu ; la flèche Retour marche déjà (salle à la table). Mesuré en
navigateur (navigation interne, comme depuis la salle) : forme à l'écran en **88 ms**, page remplie à **1,4 s**
(`captures/lot-b/forme-a-250ms.webp`, prise en plein fondu). Le squelette d'aujourd'hui ne sert plus qu'à l'écran
d'aujourd'hui. Aucun montant n'est affiché avant le calcul. Tests, lint et compilation au vert.

## Suite du 14/12 (après la fusion a804678f de la branche de zone)

- **Secteur sur le billet** : « Backstage · Pasillo » quand la table est dans un secteur nommé du paquet 3D et que ce
  nom diffère de la catégorie, sinon la catégorie seule (`ticketZoneLabel`, `receipt.ts`, même règle de secteur que
  la salle : le polygone de la vue de haut contient le centre de la table ; 2 tests). Le paquet est lu par
  `useEventVip3d` (en cache depuis la salle) ; la forme de la page reste affichée tant qu'il charge, pour éviter un
  libellé qui change sous les yeux.
- **`minimum_spend = 0` en base : comportement existant, rien changé.** `create-table-checkout` n'écrit jamais
  `minimum_spend` (ni `reserve_table_slot`), et le corps du parcours 2D n'a aucun champ pour lui : TOUTE réservation
  faite en ligne a 0 (relu en base : réservations payées avec table choisie et frais Yuno → 0). Les seules lignes
  > 0 viennent de l'ajout manuel du Service VIP (`purchase_source = 'manual'`, `create_manual_table_reservation`) et
  des données semées de la démo. Le minimum vit sur la formule (`table_packs.minimum_spend` = 800 pour Pasillo).
  À décider ailleurs (chemin d'argent) : recopier le minimum de la formule sur la réservation à l'achat.
- **Vu à l'écran, en vrai** (`owner@womber.fr`, « Yuno Reggaeton Party », table 3, 390 px, sans paiement) : FR, EN, ES
  lus en entier, « Backstage · Pasillo » dans les trois, « Mesa 3 » en espagnol, montants 800 / 16 / 816 / 416 / 400.
  Avec le lot A fusionné : « Changer de table » rouvre la salle ASSISE à la table 3 ; « Changer » rouvre sur
  « Vous serez combien ? » (6 gardé). Captures : `captures/lot-b/reel/`.
- `npx vitest run` 2 791 verts, `npm run lint` 0 erreur, `npm run build` vert.
