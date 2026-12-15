# Réservation de table en 3D : état de l'assemblage (15/12/2026)

Branche unique : `claude/resa-3d-mise-en-place-fc3ff6` (rien de poussé). Elle réunit le socle et les lots A (parcours
client), B (« Vos infos »), C (Console), D (admin), E (salle Casanova sur la démo), F (mesure), G (mode d'emploi), et
`origin/main` du 14/12 au soir. Journaux : `journal/*.md`. Captures : `captures/lot-*`.

Contrôles sur l'ensemble (15/12, un à la fois) : `npx vitest run` 2 808 tests verts ; `npm run lint` 0 erreur ;
`npm run build` vert. Une exécution a montré deux échecs dans `crmEventIsolation.test.ts` et
`crmIsolationMigrations.test.ts` (hors zone) pendant que d'autres sessions chargeaient la machine ; seuls puis en suite
complète relancée, ils passent. Non reproduit, à surveiller.

## Base

| Migration | État |
|---|---|
| `20270110100000_vip_3d_socle.sql` | en prod (14/12) |
| `20270111100000_vip_3d_notifications_i18n.sql` | en prod (14/12) |
| `20270112100000_vip_3d_switch.sql` | en prod (14/12) |
| `20270114100000_vip_3d_measure.sql` | relue (avis favorable), répétée en transaction annulée, **NON appliquée** : attend le oui de Paul. À l'application, comparer `track_event_funnel` et `vip_3d_reactivate` à leur définition vivante du jour |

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
- Comparaisons côte à côte avec la maquette : `captures/lot-a`, `lot-b`, `lot-c`, `lot-d`.

## Non prouvé

1. **Écran admin cliqué par un super admin** (liste, demande, dépôt du dossier, contrôle, « Activer », interrupteur
   général) : aucun compte démo n'est super admin. Vu sur un banc local et joué en SQL annulé ; recette pour Paul dans
   `journal/admin.md`. Le vrai téléversement par la session d'un super admin n'a jamais été fait (le lot E a déposé le
   paquet démo avec la clé de service).
2. **3D d'un organisateur** : ses salles 3D, la coupure d'UNE soirée et sa réactivation ne sont prouvées que par le
   smoke SQL et un banc (aucun paquet d'organisateur n'existe).
3. **Après application de la migration de mesure** : la ligne « Vue en 3D : N visites · M tables choisies · K
   réservées » remplie, et la demande de mise à jour refermée par la réactivation.
4. **Le clic « Continuer vers le paiement » depuis un navigateur** (le serveur refuse `localhost`) et un paiement
   Stripe réel : à jouer sur une préversion déployée.
5. **Appareils** : iPhone réel, Safari, navigateur d'Instagram, vidéos des vols dans l'app (WebView).
6. **Accès assisté et aperçu démo** : les refus sont écrits et traduits, pas joués.
7. **Club qui place lui-même ses clients** (D10) et interrupteur éteint hors démo : tests et réponse simulée, pas un vrai
   club.
8. **Assistants IA** : textes écrits, éteints, non déployés, non testés en conversation.

## Reste à faire

- **Lot E2** : salle Casanova chez OUI.JADORE et Amoris. Rien n'est préparé. Attend la confirmation par Paul des prix de
  table (lecture du CTO : 400 € Backstage, 320 € patio, 280 € piste, acompte 50 %, 8 personnes) et des tables de chaque
  groupe ; aucune écriture sur ces comptes sans son oui. Son dernier geste : retirer la démo provisoire
  (`src/lib/demo3d.ts`, `src/components/demo/Demo3dOuiJadore.tsx`, `public/demo3d/`), dans le même changement que
  l'activation. D'ici là, la démo provisoire et la vraie 3D ne peuvent pas s'afficher ensemble.
- **Transfert d'un plan 3D d'un organisateur vers un club** : aucune fonction (plan, « État au 14/12 »).
- **Analyses › Trafic** : la ref `plan3d` n'entre pas dans « ce que la page voit » (gros agrégat non réécrit).
- **Mise en ligne** (sur le feu vert de Paul) : migration de mesure, fusion dans `main`, déploiement, OTA, les deux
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
