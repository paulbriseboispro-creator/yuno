# Section proposée pour `CLAUDE.md` (lot G, à relire par Paul avant de la coller)

Proposée, pas ajoutée : le lot G ne modifie pas `CLAUDE.md`. À coller après la section « Refonte VIP » / « Tables VIP ».
Tout vient de `PLAN-CONSTRUCTION.md`, `DECISIONS.md` (13/12) et des journaux `journal/*.md`.

---

## Réservation de table en 3D — le client visite la salle, derrière un interrupteur éteint (2026-12-13)

Plan : `docs/audit/2026-12-11-reservation-3d/` (`PLAN-CONSTRUCTION.md`, `DECISIONS.md`, journaux `journal/*.md`, maquette
validée `maquette/reservation-3d.html`). Migrations `20270110100000` (socle) et `20270112100000` (interrupteur), code
`src/vip/plan3d/*`, Console `src/vip/plan3d/console/*`, admin `src/admin/pros/plans3d/*`, textes `vip.res3d.*` (client) et
`vip.plan3d.*` (Console), mode d'emploi `ohelp.v3d.*`. Aucune de ces migrations n'est appliquée en prod. Règles :

- **Un interrupteur à DEUX verrous, qui s'allument ENSEMBLE** : `VIP_3D_LIVE` (`src/vip/lib/flags.ts`, onglet « 3D » de
  Plan de salle pour tous ; éteint : super admin et comptes démo) et `app_settings.vip_3d_enabled` (serveur :
  éteint, `get_event_vip_3d` ne rend un paquet qu'aux soirées du périmètre démo). Trois miroirs à la main s'ajoutent :
  `const VIP_3D_LIVE = false` dans `_shared/console-help-articles.ts` (article `vip-3d-plan`) et dans `yuno-assistant`
  (paragraphe « VISITE EN 3D »), plus l'article `vip-3d` / `org-vip-3d` du mode d'emploi, gaté par `VIP_3D_LIVE`.
  Allumer = les cinq ensemble, redéployer `owner-assistant` et `yuno-assistant`.
- **Sans 3D, le parcours 2D d'aujourd'hui reste tel quel** (D3) : `get_event_vip_3d` rend NULL (pas de paquet, éteint,
  panne, soirée annulée, sans tables ouvertes, coupée, mode simple sans plan interactif) et la page Billets ne change pas.
  Jamais un second parcours « 2D en plein écran » ; jamais de dégradation visible.
- **Toujours gratuit (D8)** : aucun prix, aucune « offre de lancement » ou limitée, nulle part (écrans, aide, assistants,
  e-mails). Le badge « Option Yuno Tickets » de la maquette reste à confirmer, il ne se cite pas.
- **Ce qui coupe la 3D = ce qui déplace quelque chose dans la salle** (D4) : ajouter, retirer, déplacer, tourner,
  redimensionner une table ; murs ; éléments (bar, DJ, scène, entrée…). Prix, catégorie, couleur, capacité, numéro, nom,
  blocage, étiquettes, photo de fond ne la coupent pas. **Les numéros de table ne sont jamais cuits dans les images** :
  la page les dessine. Règle unique = l'empreinte `vip_plan_geometry_fingerprint` (texte canonique `vip-geo-1`), miroir
  `src/vip/plan3d/fingerprint.ts`, mêmes cas dans `fixtures/plan-fingerprints.json` (la base juge) ; toute évolution se
  fait dans les deux et dans ce fichier de cas.
- **La 3D ne revient JAMAIS seule** (D5) : « Réactiver la 3D » (`vip_3d_reactivate`) n'est accepté que si l'empreinte du
  plan vivant est redevenue celle du paquet. Une coupure alerte Paul (D6, `emit_admin_notification`, `dedup_key`) et le
  pro (`vip_3d_outdated`).
- **Une portée = un club OU un organisateur** (D7) : les deux peuvent demander (Plan de salle › onglet 3D) ; l'organisateur
  pour le plan d'une de ses soirées ou d'un plan enregistré ; une soirée accueillie par un club se demande depuis le
  compte du club. Une demande ouverte par portée ; c'est Paul qui accepte, refuse, fabrique, téléverse, active (Pros ›
  Plans 3D). Une soirée dont le plan n'a pas exactement la géométrie d'un paquet n'a pas de 3D.
- **Aucune écriture client sur ces tables** (RLS sans policy) : tout passe par les RPC `vip_3d_*` ; les refus en accès
  assisté et en aperçu démo sont traduits (`err.support`, `err.preview`). `vip_3d_plan_impact` se lit AVANT
  `vip_save_floor_plan` et « Appliquer un plan enregistré » : la fenêtre « Votre plan 3D sera désactivé » en vient.
- **Table prise = éteinte** (D12) : ni « Voir quand même », ni visite. Le nombre de personnes se demande en premier (D11)
  et le plan n'allume que les tables assez grandes. Club qui place lui-même ses clients : on choisit une zone (D10).
- **Après « Réserver la table N »** : `TableCheckout` décide UNE fois (`decideTable3d`) entre la page « Vos infos » de la
  maquette (`table=<id>&from=3d`) et l'écran d'aujourd'hui ; le corps envoyé à `create-table-checkout` garde la même
  forme (chemin d'argent intact). La table demandée est retenue pour le client dès le paiement, mais c'est le club qui
  confirme le placement (`vip_set_table_placement`) : ne jamais écrire « la table est à vous au paiement » (E6, à
  trancher par Paul).
- **Fichiers** : bucket public `vip-3d`, sans policy de lecture pour les visiteurs (lecture par adresse), dossier
  `v-<club>/<paquet>/` ou `o-<organisateur>/<paquet>/`, contrôlé à la livraison (`checks`) ; chaque table du plan a sa
  position de vue de haut ET sa vue assise. Aucun rendu Blender sans le oui de Paul.
- **« Réduire les animations »** : la 3D reste, sans vols ni respiration (D13, par défaut, à confirmer par Paul).
- **Mots** : ceux de la maquette font foi (D1). Un mot hors maquette est marqué « mot à valider » dans
  `plan3d.ts` / `res3d.ts` / `words.ts` et dans le journal du lot ; l'aide et les assistants ne le citent pas.
- **Aide** : article `ohelp.v3d.*` partagé club / organisateur ; les libellés cités sont ceux LUS dans `plan3d.ts` et
  `res3d.ts`. Toute évolution d'un écran (onglet, fenêtre, bouton) se reporte dans l'article ×3, dans
  `vip-3d-plan` (`_shared/console-help-articles.ts`) et dans le paragraphe 3D de `yuno-assistant`.
- Banc : `node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-3d-socle.sql 20270110100000_vip_3d_socle.sql`
  (et `smoke-vip-3d-admin.sql`) ; démo : salle Casanova sur `womber` (lot E). Ne rien appliquer sans Paul.
