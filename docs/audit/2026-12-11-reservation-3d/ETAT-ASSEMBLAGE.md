# Réservation de table en 3D : état de l'assemblage (15/12/2026)

Branche unique : `claude/resa-3d-mise-en-place-fc3ff6` (rien de poussé). Elle réunit le socle et les lots A (parcours
client), B (« Vos infos »), C (Console), D (admin), E (salle Casanova sur la démo), F (mesure), G (mode d'emploi), et
`origin/main` du 14/12 au soir. Journaux : `journal/*.md`. Captures : `captures/lot-*`.

Contrôles sur l'ensemble (15/12, un à la fois) : `npx vitest run` 2 808 tests verts ; `npm run lint` 0 erreur ;
`npm run build` vert. Une exécution a montré deux échecs dans `crmEventIsolation.test.ts` et
`crmIsolationMigrations.test.ts` (hors zone) pendant que d'autres sessions chargeaient la machine ; seuls puis en suite
complète relancée, ils passent. Non reproduit, à surveiller.

## Aperçu interactif de l'onglet 3D, en ligne le 15/12 à 22 h 30 (oui de Paul : « Oui, en ligne »)

Demande de Paul : dans Plan de salle › 3D, le bloc d'aperçu est la 3D du client elle-même (salle entière dans le
cadre, zoom, zones aux couleurs des catégories, vues de table), sans réservation ni mesure. « Voir comme un client »
est RETIRÉ (décision de Paul) ; le titre est « Ce que voient vos clients · {date} » (validé). Lot C, branche
`claude/sleepy-jepsen-ea03b0`, fusionnée avec le main du jour (menu VIP rangé dans Événements) : 2 824 tests, lint,
compilation au vert ; `owner-assistant` redéployé. Vu sur yunoapp.eu, compte démo du club. Non revu par la session de
zone : captures téléphone et clic jusqu'à la vue assise (rapportés par le lot C, `journal/console.md`). Apps iPhone :
pas d'OTA poussée pour ce changement.

## Ouverture à tous, 15/12 au soir (oui de Paul : « Oui, allume »)

`app_settings.vip_3d_enabled = true` (par `admin_vip_3d_set_enabled`, motif au journal), `VIP_3D_LIVE = true` dans
l'app et ses deux miroirs ; `owner-assistant` et `yuno-assistant` redéployés (version en ligne comparée à `main` avant :
seules les lignes 3D différaient). Tests 2 808 verts, lint 0 erreur, compilation verte. L'onglet « 3D » de Plan de
salle est donc visible de tous les pros. Salle Casanova écrite chez OUI.JADORE le même jour (`journal/orgas.md`) ; sa
soirée « Après Ski » ne sert pas encore la 3D parce que la vente des tables y est fermée (`get_event_vip_3d` rend
null), et son Stripe n'est pas actif. La démo provisoire reste donc en place (`b1941e1b` non fusionné) : à retirer
quand la vraie 3D s'affiche sur « Après Ski ». Apps iPhone : mise à jour OTA à pousser pour qu'elles aient l'onglet.

## Mise en ligne du 15/12 (feu vert de Paul)

Branche fusionnée dans `main` et déployée sur yunoapp.eu. Les deux interrupteurs restent ÉTEINTS : seuls le périmètre
démo et le super admin voient la 3D. Les textes 3D des assistants restent éteints (rien à redéployer). La section 3D
est dans `CLAUDE.md`. Joué sur yunoapp.eu, compte démo du club, taille iPhone : page Billets en 3D → 6 personnes →
Backstage → table 4 → « Vos infos » (800 / 16 / 816 / 416 / 400 €) → paiement simulé cliqué depuis le navigateur →
confirmation (acompte 416 €, reste 400 €). L'onglet 3D de la Console dit ensuite « 5 visites · 2 tables choisies ·
1 réservée ». Le clic de paiement depuis un navigateur et la colonne « réservées » sont donc prouvés ; restent Stripe
réel, l'écran admin cliqué par Paul, iPhone / Instagram / app.

## Base

| Migration | État |
|---|---|
| `20270110100000_vip_3d_socle.sql` | en prod (14/12) |
| `20270111100000_vip_3d_notifications_i18n.sql` | en prod (14/12) |
| `20270112100000_vip_3d_switch.sql` | en prod (14/12) |
| `20270114100000_vip_3d_measure.sql` | en prod (15/12, appliquée par le CTO sur le oui de Paul, définitions vivantes comparées avant / après) |

Interrupteurs : `app_settings.vip_3d_enabled = false`, `VIP_3D_LIVE = false`. Seule la démo voit la 3D.

## Prouvé à l'écran, contre la vraie base, sur le club démo `womber`

- Parcours client, taille téléphone (rejoué par la session directrice et par les lots A, B, E) : bloc 3D de la page
  Billets, « Vous serez combien ? », vue de haut, vue rapprochée, vue assise, flèches, « Sur le plan », comparaison d'une
  autre table, table prise éteinte (vue de haut ET vue rapprochée), « Réserver la table 3 », « Vos infos » avec les
  montants du serveur (800 / 16 / 816 / 416 / 400 €), « Changer » et « Changer de table ». Trois langues.
- Paiement SIMULÉ jusqu'à la table éteinte au rechargement (lot E, app locale).
- Console club : demande, annulation, « 3D active », interrupteur « Montrer la 3D à mes clients » (la page Billets
  retombe en 2D puis revient), fenêtre de coupure dans l'éditeur, coupure (une notification au club, UNE alerte admin),
  plan remis à l'identique, « Réactiver la 3D », « Voir comme un client ». Trois langues, deux thèmes.
- Console organisateur : demande, annulation, refus propre sur la soirée d'un club, « Voir l'exemple ».
- Mesure (15/12, lot C) : un vrai visiteur ouvre la salle 4 fois et choisit une table → la base et l'onglet 3D disent
  « 4 visites · 1 table choisie · 0 réservée » ; « Voir comme un client » ne compte pas.
- Réactivation (15/12, lot C) : coupure avec demande de mise à jour, plan remis à l'identique, « Réactiver la 3D » → la
  demande est annulée seule (`cancelled_requests: 1`).
- 3D d'un ORGANISATEUR (15/12, lot E2, organisateur démo, deux soirées privées sans club au même plan) : page Billets
  en 3D, onglet 3D « Active », déplacement d'une table de la soirée A → 3D coupée pour A seule (B la garde), une
  notification à l'organisateur et UNE alerte admin, plan remis à l'identique → « Réactiver la 3D ». `captures/lot-e2/`.
- Comparaisons côte à côte avec la maquette : `captures/lot-a`, `lot-b`, `lot-c`, `lot-d`.

## Non prouvé

1. **Écran admin cliqué par un super admin** (liste, demande, dépôt du dossier, contrôle, « Activer », interrupteur
   général) : aucun compte démo n'est super admin. Vu sur un banc local et joué en SQL annulé ; recette pour Paul dans
   `journal/admin.md`. Le vrai téléversement par la session d'un super admin n'a jamais été fait (le lot E a déposé le
   paquet démo avec la clé de service).
2. **Mesure, colonne « réservées » au-dessus de zéro** : il faut une table payée passée par la 3D.
4. **Le clic « Continuer vers le paiement » depuis un navigateur** (le serveur refuse `localhost`) et un paiement
   Stripe réel : à jouer sur une préversion déployée.
5. **Appareils** : iPhone réel, Safari, navigateur d'Instagram, vidéos des vols dans l'app (WebView).
6. **Accès assisté et aperçu démo** : les refus sont écrits et traduits, pas joués.
7. **Club qui place lui-même ses clients** (D10) et interrupteur éteint hors démo : tests et réponse simulée, pas un vrai
   club.
8. **Assistants IA** : textes écrits, éteints, non déployés, non testés en conversation.

## Reste à faire

- **Lot E2, PRÉPARÉ, rien d'écrit chez OUI.JADORE ni Amoris** (`journal/orgas.md`, fiche des 9 tables en tête ;
  `scripts/vip-3d/casanova-for-organizer.ts`, à blanc par défaut, refuse d'écrire hors démo sans `--confirm`). Pour
  l'écrire chez OUI.JADORE, il faut de Paul : les prix confirmés (400 / 320 / 280 €, acomptes 200 / 160 / 140 €), les
  noms des trois catégories (proposés : « Backstage », « Patio », « Pista »), son oui au moment de le faire, et côté
  compte : l'encaissement Stripe d'OUI.JADORE n'est PAS actif (aucun acompte en ligne ne peut se vendre), les tables
  d'« Après Ski » sont fermées et la soirée n'a pas de plan. Amoris n'a aucune soirée à venir. Dernier geste : fusionner
  le commit `b1941e1b` (branche `claude/zealous-joliot-b1a12c`, NON fusionné ici) qui retire la démo provisoire, dans le
  même changement que l'activation. D'ici là, la démo provisoire et la vraie 3D ne peuvent pas s'afficher ensemble.
- Démo : l'organisateur démo garde un paquet actif et deux soirées privées « Casanova 3D · démo A / B ».
- **Transfert d'un plan 3D d'un organisateur vers un club** : aucune fonction (plan, « État au 14/12 »).
- **Analyses › Trafic** : la ref `plan3d` n'entre pas dans « ce que la page voit » (gros agrégat non réécrit).
- **Mise en ligne** (sur le feu vert de Paul) : fusion dans `main`, déploiement, OTA, les deux
  interrupteurs allumés ensemble, miroirs `VIP_3D_LIVE` des deux assistants puis leur redéploiement, section de
  `CLAUDE-SECTION.md` à verser dans `CLAUDE.md`.

## Questions pour Paul

- Mots à valider : état d'une demande refusée et message au pro ; « Refuser », mots de l'interrupteur général,
  « Envoyer et contrôler », « Rallumer » (admin) ; « Vue en 3D : N visites · M tables choisies · K réservées » à la place
  de « Vu par N clients · M tables choisies » (on compte des visites) ; phrase sous l'interrupteur allumé ; « Retirée /
  Tournée / Redimensionnée », coupure par Yuno, messages d'erreur (liste complète dans `journal/console.md` et
  `journal/admin.md`).
- Le badge « Option Yuno Tickets » de la maquette convient-il avec « toujours gratuit » ?
- D13 (« Réduire les animations ») à confirmer.
- Les rendus Casanova portent de petits numéros de table cuits dans l'image de la vue rapprochée : à retirer au
  prochain rendu (règle « jamais cuits dans les images »).
- Après un paiement en ligne, la table reste « demandée » jusqu'à la confirmation du club (comportement d'aujourd'hui) :
  « la table est à vous au paiement » n'est écrit nulle part.
- Capacités de la démo : la Palco reste allumée pour 8 personnes (capacité écrite en total, pas « 6 + 2 »), la table 9 a
  12 places pour une formule de 10.
