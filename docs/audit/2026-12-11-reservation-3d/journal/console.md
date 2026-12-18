# Journal du lot C (Console : onglet 3D de Plan de salle)

- **Fait** : onglets 2D | 3D (`?tab=`, pastille), écrans p1 à p5 à l'identique de la maquette (jamais demandé, refusé avec clé provisoire, demandée / en fabrication, active, coupée, réactivation), fenêtre de demande (`PhoneInputWithCountry`, plan de la soirée ou plan enregistré pour l'organisateur), salles 3D de l'organisateur, confirmation p5 dans l'éditeur et dans « Appliquer un plan enregistré » (décision de `vip_3d_plan_impact`), textes ×3 dans `vip/modules/plan3d.ts`. Après fusion de `claude/resa-3d-mise-en-place-fc3ff6` (lots A, B, D) : « Voir l'exemple » et « Voir comme un client » ouvrent le VRAI calque `Vip3dChooser` (contrat du lot A, calque non modifié), avec les catégories et formules de la Console (`consolePageInput`) ; l'exemple lit `vip-3d/exemple/casanova/scene.json` ET `example.json` (zones, formules, tables : jamais de prix inventé, un fichier absent = pas de bouton). Organisateur sur une soirée d'un club qui l'accueille : la base refuse (`not_allowed`), l'écran montre ses salles et le dit (`org.foreignEvent`).
- **Vérifié** : `npx vitest run src/vip` 270/270 ; `npm run lint` 0 erreur ; `npm run build` vert ; typage sans erreur dans `src/vip`. **Prouvé en vrai sur la démo** (navigateur réel, `drive.mjs`) : demande du club `womber` (p2 réel, contact et « Plan du 14/12 · 9 tables · 4 catégories » relus en base), annulation par la fenêtre ; demande de l'organisateur démo sur « Rooftop Session » (plan de la soirée), puis annulation ; les deux lignes de `vip_3d_requests` sont `cancelled`. `vip_3d_plan_impact` appelé à blanc sur la démo : plan identique → rien, table déplacée → `changes_geometry: true`, `cuts: false` (aucun paquet) ; AUCUN plan enregistré. Captures `captures/lot-c/` : p1 à p5 + calque, FR / EN / ES × sombre / clair, et `pN-maquette-vs-lot-c.webp` (maquette à gauche).
- **Non prouvé en vrai** : p3 (active), p4 (coupée, réactivation) et p5 (fenêtre de coupure) ne sont atteignables qu'avec un paquet en base : prouvés sur un banc local NON commité (réponses de `vip_3d_state` / `vip_3d_plan_impact` simulées, manifeste Casanova v1 du lot A relié au plan démo, enregistrement bloqué). Le seau `vip-3d` est vide en prod : « Voir l'exemple » reste caché tant que `scene.json` + `example.json` n'y sont pas (lot E). Les refus serveur en accès assisté / aperçu démo sont traduits (`err.support`, `err.preview`) mais non joués.
- **Écarts** : le calque envoie ses propres événements de mesure (calque non modifiable) : ils portent `preview: 'console'` ; l'en-tête de page (« Dessiner / corriger la salle ») vient de la coquille, pas de ce lot ; un organisateur sans aucune soirée voit l'état vide de la coquille.
- **À valider par Paul** : mots hors maquette marqués « mot à valider » dans `plan3d.ts` (coupure par Yuno, soirée d'organisateur, Retirée / Tournée / Redimensionnée, murs au féminin en espagnol, aperçu « rien n'est réservé », soirée d'un club pour l'organisateur, erreurs) ; bouton « Retour » à la place d'« Annuler » dans la fenêtre d'annulation (deux « Annuler » côte à côte) ; badge « Option Yuno Tickets » gardé de la maquette (D8 à confirmer).

## Preuve en vrai sur le paquet du lot E (14/12, compte `owner@womber.fr`, navigateur réel, captures `captures/lot-c/reel/`)

- **Prouvé en vrai** : p3 (paquet `4c3aee49…`, aperçu, dates, « Voir comme un client » = vrai calque du lot A, prix de la démo) en FR / EN / ES, sombre et clair. Interrupteur : éteint → la page Billets de « Yuno Reggaeton Party » ne montre plus la 3D (tables en 2D, `billets-eteinte-2d`), rallumé → la 3D revient. p5 : table 4 glissée à la souris dans l'éditeur, « Enregistrer » → fenêtre « Votre plan 3D sera désactivé » (Déplacée · Table 4 · Pasillo), FR / EN / ES, deux thèmes. Confirmé une fois (FR), case « Demander la mise à jour » cochée → p4 avec l'écart, **+1** alerte `admin_vip_3d_cut`, **+1** notification club `vip_3d_outdated`, **+1** demande `update` (`b4b218e6…`). Plan remis à l'identique par `vip_save_floor_plan` (session du propriétaire, plan d'origine sauvegardé avant) → `restores: true`, écran « Votre plan est revenu à celui de la 3D » → clic « Réactiver la 3D » → p3. Changement de catégorie de la table 4 → « Ce changement ne touche pas votre 3D. », aucune fenêtre (non enregistré).
- **Corrigé pendant la preuve** : la phrase sous l'interrupteur disait toujours « Éteinte » (la maquette ne dessine que l'état éteint) : elle suit l'état (`showHintOn`, mot à valider). Une demande de mise à jour restée ouverte après une réactivation n'était visible nulle part en p3 : elle s'y affiche, annulable.
- **Écart pour le socle** : `vip_3d_reactivate` ne referme pas la demande de mise à jour ouverte par la coupure (elle restait `to_contact` alors que la 3D est revenue, et Yuno l'aurait traitée pour rien). Annulée ici par `vip_3d_cancel_request` (même fonction que le bouton). À trancher : la réactivation doit-elle l'annuler elle-même ?
- **Exemple** : le seau n'a que `exemple/casanova/scene.json` ; `example.json` (catégories et prix de l'exemple) manque (400) : « Voir l'exemple » reste caché en vrai, rien d'inventé. Prouvé seulement sur le banc.
- **Organisateur** : sans paquet d'organisateur, seuls demande, annulation et « soirée d'un club » sont prouvés en vrai (plus haut) ; salles 3D et coupure d'une soirée restent « banc ».
- **État final de la démo (relu)** : paquet `4c3aee49…` `active`, visible, empreinte du plan = empreinte du paquet (`sha256:32a9…048`), `get_event_vip_3d` de la soirée rend le paquet ; demandes `0cec6499` et `b4b218e6` annulées, `f49ef057` livrée. Écrit en base par cette preuve : interrupteur éteint puis rallumé, plan du club enregistré deux fois (déplacé puis remis), 1 alerte admin coupure, 1 alerte admin demande, 1 notification club, demande `b4b218e6` créée puis annulée.

## Dernière finition (15/12, après fusion de `claude/resa-3d-mise-en-place-fc3ff6` c22e82ba)

- **Ligne « Vue en 3D » sur p3** (`statsParts`, `useVip3dStats`) : « 412 visites · 38 tables choisies · 9 réservées »,
  lue par `vip_3d_stats`. Mots à valider : la maquette dit « Vu par N clients », mais la mesure compte des VISITES, des
  visites qui ont choisi une table, et des réservations. Fonction absente (404) ou en erreur → pas de ligne, ni erreur
  ni zéro ; `since` NULL → pas de ligne (tests). **Prouvé en vrai** : la fonction rend 404 en prod (migration
  `20270114100000` non appliquée), p3 s'affiche sans la ligne, sans erreur, dans les 3 langues × 2 thèmes. La ligne
  remplie n'est vue qu'avec la seule réponse de `vip_3d_stats` simulée sur la vraie page (3 langues × 2 thèmes).
- **Réactivation** : l'écran relit l'état et les chiffres après chaque réactivation. Avec la migration, la demande de
  mise à jour disparaît seule ; avant, elle reste affichée sur p3 avec « Annuler la demande » (juste dans les deux cas).
  Le comportement après migration n'est pas joué (migration non appliquée).
- **« Voir l'exemple » prouvé en vrai** depuis p1 (organisateur démo, sans 3D) : `scene.json` + `example.json` du seau
  s'ouvrent dans le vrai calque (« Exemple : Casanova », prix de l'exemple), 3 langues × 2 thèmes.
- **Corrigé** : en thème clair, la pastille de l'interrupteur et la coche de la case devenaient noires (`bg-white` /
  `text-white` suivent le thème) : blanc fixe (`#fff`, `text-snow`).
- Captures : `captures/lot-c/reel/` (`p3-mesure-*`, `p3-sans-mesure-*`, `p1-org-*`, `exemple-*`).

## Mesure et réactivation en vrai (15/12, migration `20270114100000` en prod)

- **Ligne « Vue en 3D » prouvée en vrai.** Point de départ : `vip_3d_stats` = 0 / 0 / 0 (`since` posé). Un vrai
  visiteur (compte `organizer@womber.fr`, mesure d'audience acceptée, page Billets publique de « Yuno Reggaeton
  Party », pas la Console) : 3 ouvertures de la salle en 3D pendant l'exploration, puis une 4ᵉ jusqu'à « Vos infos »
  de la table 3 (800 €, acompte 416 €), SANS payer. Base : `opened 4, chosen 1, reserved 0, events 1`. p3 :
  « 4 visites · 1 table choisie · 0 réservée » (FR / EN / ES × sombre / clair). « Voir comme un client » ouvert et joué
  jusqu'à « Réserver la table 3 » : chiffres inchangés (4 / 1 / 0). Aucune réservation créée (« Vos infos » seulement).
  Corrigé : zéro a sa forme (FR « 0 réservée », EN / ES au pluriel).
- **Demande refermée à la réactivation, prouvée en vrai.** Table 5 glissée dans l'éditeur (nouvelle géométrie),
  « Enregistrer » → fenêtre, case « Demander la mise à jour » cochée → coupure : **+1** `admin_vip_3d_cut`, **+1**
  `admin_vip_3d_request`, **+1** notification club, demande `update` `121cc015…` ouverte (p4 FR / EN / ES × 2 thèmes).
  Plan remis à l'identique par `vip_save_floor_plan` (plan d'origine sauvegardé avant) → `restores: true` → clic
  « Réactiver la 3D » à l'écran → réponse `{"status":"active","cancelled_requests":1}` ; p3 sans demande ; en base la
  demande est `cancelled` (aucune demande ouverte).
- **État final de la démo (relu)** : paquet `4c3aee49…` `active`, visible ; empreinte du plan = empreinte du paquet
  (`sha256:32a9293e…`) ; `get_event_vip_3d` rend le paquet ; tables 2, 8, 9 payées, 6 bloquée ; aucune demande ouverte.
  Écrit en base par cette preuve : 4 visites et 1 choix de table dans le tunnel (mesure), plan du club enregistré deux
  fois (déplacé puis remis), 1 alerte coupure, 1 alerte demande, 1 notification club, demande `121cc015` créée puis
  annulée par la réactivation.

## Aperçu en direct dans p3 (15/12, demande de Paul : « le plan à la taille de la fenêtre, interactif »)

- **Fait** : le bloc « Ce que voient vos clients » de p3 n'est plus une image fixe recadrée en 4:5. C'est le calque client
  lui-même (`Vip3dChooser`), en mode intégré `embed` (même rendu, aucun second dessin). Code :
  - `Vip3dChooser.tsx` + `vip3d.css` : prop `embed`. Le calque se pose dans son cadre (pas de plein écran, pas d'entrée
    d'historique, pas de verrou de défilement, `role="region"`), suit la taille du cadre (`ResizeObserver`), s'ouvre sur
    toute la salle sans « Vous serez combien ? », Échap / flèches seulement quand le focus est dans le cadre, « retour »
    remonte d'une étape au lieu de fermer. Rien de réservable : boutons « Réserver », « Partager » et pastille « Vous
    serez combien » masqués. Le parcours client n'est pas touché (tout est sous `props.embed`).
  - `Vip3dPreviewLauncher.tsx` : `Vip3dLivePreview` (même chargement paresseux que « Voir comme un client »).
  - `Vip3dTab.tsx` : cadre `max(420px, 100dvh − 250px)`, plan entier visible sans défiler. Tables prises / bloquées lues
    par `get_event_table_availability` (`useEventTableSplit`, même séparation que la page Billets) sur la soirée montrée :
    organisateur = soirée de l'en-tête, club = prochaine soirée pas finie qui a des tables (`previewEventOf`, testé).
    En attente de chargement : l'image de haut, cette fois en entier (`TopPreview fill`, `object-contain`).
  - Mots nouveaux (« mot à valider ») : `vip.plan3d.live.forNight` « Ce que voient vos clients · {date} » (la maquette dit
    « · ce soir », faux quand la soirée montrée est plus tard) et `vip.plan3d.live.noNight`.
- **Prouvé à l'écran (démo, ordinateur)** : club `womber` en FR / EN / ES, clair et sombre (ES clair : non capturé,
  la machine a saturé) — salle entière cadrée, zones aux couleurs des catégories, molette = zoom (la page ne défile
  pas), clic sur la carte Backstage = vue de la zone, clic sur Cabina = Table 1 en vue assise (« Voir le DJ », « Le bar »,
  « Recentrer », « Vue assise / Sur le plan »), aucun bouton de réservation ; retour = une étape. Organisateur démo sur
  « Casanova 3D · démo A » : même aperçu, sa propre 3D. Mesure relue avant / après les essais : `vip_3d_stats` inchangé
  (5 / 2 / 1) — l'aperçu n'écrit rien. Captures brutes : scratchpad `lotc/live/` (à convertir en WebP au lot).
- **Non prouvé** : captures téléphone et ES clair (Chrome sans fenêtre ne démarre plus : 64 Chrome orphelins, charge
  943, en attente de Paul) ; comparaison côte à côte avec la maquette ; tests (test `previewEventOf` écrit, pas lancé),
  lint, build ; état « table prise » vu sur une soirée qui en a (la soirée montrée côté club, ALL IN AT MIDNIGHT du
  15/12, n'a aucune résa).
- **Question pour Paul** : « Voir comme un client » fait-il doublon ? Il reste utile pour une seule chose : voir le
  parcours ENTIER en plein écran (question du nombre de personnes, boutons « Réserver » qui répondent par un message).
  L'aperçu en direct couvre déjà la visite. Gardé tel quel en attendant sa décision.

## Décisions de Paul du 15/12 : bouton retiré, titre validé

- « Voir comme un client » est RETIRÉ de l'onglet 3D (club et organisateur) : bouton et clé `vip.plan3d.active.asClient`.
  `Vip3dPreviewLauncher` et les clés `vip.plan3d.preview.*` restent : ils servent « Voir l'exemple » et l'aperçu de l'admin
  (`preview/AdminPreview.tsx`). Aide corrigée : `ohelp.v3d.s4b` ×3 et l'article `vip-3d-plan` décrivent maintenant
  « Ce que voient vos clients » dans l'onglet. CLAUDE.md et `yuno-assistant` ne nommaient pas le bouton. Restent des
  mentions historiques (non changées) dans `ETAT-ASSEMBLAGE.md` et `SPEC.md`. `onboarding.previewAsClient` (« Voir comme un
  client ») est une autre fonction, sans rapport.
- « Ce que voient vos clients · {date} » et « Ce que voient vos clients » sont validés (×3), plus provisoires.
- Contrôles (tests, lint, build) et captures téléphone : toujours en attente, charge du Mac encore vers 880 après l'arrêt
  des Chrome orphelins.

## Preuves finales de l'aperçu en direct (15/12 au soir)

- **Machine** : les 63 Chrome de test orphelins tournaient toujours (l'arrêt précédent n'avait pas pris : sous zsh, `kill $P`
  passe la liste en un seul argument). Arrêtés de force sur la demande de Paul (`… | xargs kill -9`), charge 885 → < 20.
  Chaque série de captures se ferme maintenant (`page.close`) et le décompte des `yuno-demo-chrome` est relu après chaque
  série : 0 à chaque fois.
- **Contrôles** : `vitest src/vip` 283/283 (dont `previewEventOf` ; le simulacre de `console/data` de `planPage3d.test.tsx`
  reçoit `useEventTableSplit`) ; `npm run lint` 0 erreur (352 avertissements, aucun nouveau type ; `src/vip/plan3d` :
  10 avertissements `only-export-components`) ; `npm run build` passe. Le mode `embed` ajoute un
  `eslint-disable-next-line react-hooks/exhaustive-deps` dans `Vip3dChooser.tsx`, même forme que les 8 déjà présentes
  dans ce fichier du lot A.
- **Table prise / bloquée dans l'aperçu** : la soirée montrée côté club (All In At Midnight, 15/12) n'a aucune résa. La
  table 3 y a été BLOQUÉE le temps d'une capture (`vip_set_table_block`, démo seule), puis débloquée tout de suite
  (`get_event_table_availability` relu : vide). À l'écran : table 3 hachurée, Backstage « 3 tables », liste « TABLE 3
  … INDISPONIBLE ». Une table PRISE (résa) suit le même chemin (`splitAvailability` → `taken`) ; non capturée : la Reggaeton
  Party (tables 2, 4, 8, 9 prises) n'est pas la soirée que le club montre (la prochaine), et je n'ai pas forcé l'écran.
- **Téléphone (430 px)** : FR sombre et clair, EN sombre, ES clair : salle entière, zones, vue assise de la Table 1. Le cadre
  est à la hauteur de l'écran ; les cartes de zones défilent de côté, comme dans le calque client.
- **Comparaison** : `captures/lot-c/apercu/p3-maquette-vs-apercu-direct.webp` (maquette à gauche, aperçu à droite). Écarts :
  la maquette montre l'image de haut seule et « ce soir » ; l'aperçu montre le calque (titre de la soirée, « Ce que voient
  vos clients · date », étiquettes de zones, cartes de prix), sans bouton « Voir comme un client » (retiré par Paul).
- Captures : `captures/lot-c/apercu/` (16 WebP ≤ 1280 px). Celles d'ordinateur en sombre / clair FR, EN, ES et celle de
  l'organisateur datent d'AVANT le retrait du bouton (il y figure encore) ; `table-bloquee-fr-sombre`, `salle-es-clair` et les
  captures téléphone sont d'après.
- Écrit en base par ces preuves : un blocage de la table 3 sur All In At Midnight, posé puis retiré (démo). Mesure du tunnel
  inchangée (5 / 2 / 1).

## Onglet 3D repris (18/12, demande de Paul via le CTO) : aperçu noir, vue de haut, fenêtre iPhone 16 Pro

- **Cause du rectangle noir (prouvée par reproduction, pas sur le navigateur de Paul)** : sur yunoapp.eu, compte Campana
  Club, l'aperçu charge normalement avec une session neuve (paquet `4c3aee49…` actif, images du bucket servies, aucune
  erreur réseau sur la 3D). En bloquant le seul fichier du calque (`Network.setBlockedURLs *Vip3dChooser*`), on obtient
  EXACTEMENT la capture de Paul : cadre noir vide, carte « Plan 3D » normale. Le chargeur paresseux de
  `Vip3dLivePreview` remplaçait un import raté par un composant vide, sans rien dire. Cas réel le plus probable : un
  onglet de la Console ouvert avant une mise en ligne (les fichiers de l'ancienne version n'existent plus). Second
  chemin noir trouvé à la lecture : image de la salle refusée → `props.onClose()`, qui ne fait rien dans l'aperçu. La
  démo (`reset.mjs` du 17/12) n'est pas en cause : paquet, fichiers et soirée suivent. Aucune écriture en base.
- **Corrigé** : `useChooser` signale l'échec ; le calque appelle `onLoadError` si l'image de la salle ne charge pas ; le
  cadre dit alors « L'aperçu 3D n'a pas pu se charger… rechargez la page » (ou « La salle en 3D n'a pas pu s'afficher… »)
  avec « Recharger la page ». Capture `apres-message-calque-introuvable`.
- **Nouvelle forme** : `embed` = la salle VUE DE HAUT seulement (pas de cartes de zones, pas de nombre de personnes,
  un toucher n'ouvre rien, étiquettes non cliquables), zoom molette / pincement, glisser, « Toute la salle ». Le parcours
  client ne vit plus dans ce bloc.
- **Fenêtre téléphone** (`Vip3dPhoneWindow`) : le vrai parcours (`contained`, même composant que le client) dans un cadre
  de 402 × 874 points (iPhone 16 Pro), centré, réduit proportionnellement (`phoneScale`, testé, plancher 0,3), fermable
  (croix, Échap hors du téléphone, clic à côté). « Réserver la table N » = message `vip.plan3d.preview.chose`, rien
  n'est réservé ; surface pro, donc rien dans la mesure du tunnel.
- **Mots à valider par Paul** (clés provisoires, `plan3d.ts`) : bouton `vip.plan3d.sim.open`, titre de la fenêtre
  `vip.plan3d.sim.title` (lu par les lecteurs d'écran), messages `vip.plan3d.live.failed*` / `reload`. L'aide cite
  « Voir la simulation » : à corriger en même temps que le choix de Paul.
- **Aide** : `ohelp.v3d.s4b` ×3 et l'article `vip-3d-plan` décrivent la vue de haut et la simulation (redéployer
  `owner-assistant`).
- **Prouvé à l'écran** (local, démo) : club Campana Club FR sombre / clair, EN sombre, ES clair (bureau), FR sombre /
  clair (téléphone 430 px) ; organisateur démo « Casanova 3D · démo A » FR sombre (bureau) et clair (téléphone). Chaque
  fois : aperçu vue de haut, molette, clic sur le plan sans effet, « Voir la simulation », nombre de personnes, zone
  Backstage, carte Salon / Pasillo, VUE ASSISE de la table, fermeture. Captures `captures/lot-c/apercu-iphone/`.
- **Contrôles** : `vitest src/vip` 287/287 ; lint 0 erreur ; build OK.
- **Non prouvé** : la cause exacte chez Paul (pas d'accès à son navigateur) ; une table PRISE dans la vue de haut (pas
  de résa sur la soirée montrée) ; le pincement réel au doigt (molette seulement) ; Safari.
- Machine : 2 Chrome sans fenêtre orphelins lancés le 18/12 à 9 h 37, pas par cette session : laissés tels quels.

- **18/12, choix de Paul** : bouton « Voir la simulation » validé (EN « See the simulation », ES « Ver la simulación »),
  déjà le libellé cité par `ohelp.v3d.s4b` ×3 et `vip-3d-plan`. Le titre de la fenêtre (`vip.plan3d.sim.title`) reste
  à valider.
- **18/12, second choix de Paul** : titre de la fenêtre « Simulation client » validé (EN « Client simulation », ES
  « Simulación cliente »). C'est le nom de la fenêtre pour les lecteurs d'écran : il ne s'affiche pas, l'aide ne le cite
  pas. Restent « mots à valider » : les messages d'erreur `vip.plan3d.live.failedLoad` / `failedImage` / `reload`.
