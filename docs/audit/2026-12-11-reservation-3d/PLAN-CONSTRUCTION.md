# Réservation de table en 3D : plan de construction (13/12/2026)

Session directrice de la zone. Fait foi : la maquette validée (`maquette/reservation-3d.html`), `DECISIONS.md`
(décisions de Paul du 13/12 en tête), puis `SPEC.md` là où ces deux-là ne disent rien. Ce plan dit COMMENT on
construit, dans quel ordre, et où la maquette s'écarte de ce que le serveur fait vraiment.

Règles pour toutes les sessions de la zone : une fonctionnalité, une branche (partie de
`claude/resa-3d-mise-en-place-fc3ff6`), un journal `journal/<lot>.md` dans ce dossier ; commits sur fichiers précis ;
rien de poussé ; aucune migration appliquée en prod par une session de lot (elle l'écrit, la répète en transaction
annulée, la directrice relit puis le signale au CTO) ; un mot nouveau que la maquette ne fixe pas se PROPOSE dans le
journal (section « Mots à valider »), avec un texte provisoire marqué ; trois langues ; deux thèmes côté pro ;
`src/pages/OrderConfirmation.tsx`, `VerifyTicketPayment.tsx`, `VerifyTablePayment.tsx` ne se touchent pas ; le chemin
d'argent (`create-table-checkout`, `verify-*`, factures, `fees.ts`) ne se réécrit pas ; aucun rendu Blender.

## 1. État du code au 13/12 (ce qui existe, où la 3D se branche)

| Sujet | Ce qui est en ligne | Branchement 3D |
|---|---|---|
| Page Billets | `src/pages/TicketSelection.tsx` : section Tables VIP (l. 999-1091) = puces de zone, `PackCard`, `ClientFloorPlanPicker` en lecture ; données lues en direct (`table_zones`, `table_packs`, `event_table_settings`, `venue_floor_plans`), tables prises par `useTableAvailability` (RPC `get_event_table_availability`) | Quand `useEventVip3d` rend un paquet, la section rend `Vip3dPreview` à la place ; sinon RIEN ne change |
| Paiement | `src/pages/TableCheckout.tsx` : `/table/<formule>?zone=&guests=`, 2 étapes, table choisie par `ClientVipPlanPicker` à l'étape 1, envoyée en `requestedTableId` + `placementStatus` | Lire `table=` et `from=3d` : table déjà choisie, page « Vos infos » de la maquette |
| Règle d'une table | `clientTableAction` (`src/vip/lib/plan.ts:148`) : bloquée / prise → `none`, trop petite (`capacity + maxExtraPersons`), autre formule ou zone → `upsell`, sinon `select` | Réutilisée telle quelle par `tableStates.ts` |
| Serveur | `create-table-checkout` : acompte = % ou fixe de la formule, sinon tout ; frais = 4 % de l'acompte remisé, plancher 0,99 €, plafond 25 € ; table retenue par `reserve_table_slot` (35 min) ; `on_site` = 0 € en ligne | Aucun changement |
| Plan 2D | `venue_floor_plans` (plan du club `event_id IS NULL`, ou plan d'une soirée) ; layout v2 (`src/vip/lib/types.ts`) ; écriture par `vip_save_floor_plan` et `vip_apply_saved_plan` ; plans enregistrés `vip_saved_plans` (club OU organisateur) | Empreinte de géométrie + déclencheur sur `venue_floor_plans` |
| Console | Une page pour club, manager, organisateur : `src/vip/plan/PlanPage.tsx` (`/owner/vip/plan`, `/manager/vip/plan`, `/organizer-app/vip/plan`), sans onglets | Onglets `?tab=2d|3d` |
| Admin | `src/admin/nav.ts` rubrique Pros, `src/admin/pros/routes.tsx`, fiche `AccountPage.tsx` ; alertes `emit_admin_notification` + `NOTIF_CATALOGUE` + `adminNotifLink` (`src/lib/notifications.ts`) | Entrée « Plans 3D », deux types d'alerte |
| Interrupteurs | Pas de table de drapeaux. Constantes (`VIP_REFONTE_LIVE`, `src/vip/lib/flags.ts`) ; `app_settings` (ligne `global`) pour maintenance et paiements | Voir 2.6 |
| Mesure | `YunoEvent` (`src/lib/posthog.ts`), miroir tunnel `funnelRowFor` ; refs `opened` autorisées : `lineup`, `plan`, `video` | Événements `vip_3d_*`, ref `plan3d` |

## 2. Le socle

Migration `20270110100000_vip_3d_socle.sql` (vérifier l'horodatage libre après `git fetch origin main`).

### 2.1 À qui appartient un plan 3D (D7 change le modèle de `SPEC.md` 5.1)

Un plan 3D appartient à UNE portée : un club (`venue_id`) ou un organisateur (`organizer_user_id`), jamais les deux.
Il est fabriqué pour UNE géométrie, repérée par son empreinte.

- **Club** : la géométrie est celle du plan du club (`venue_floor_plans`, `event_id IS NULL`). La 3D vaut pour toutes
  les soirées qui utilisent ce plan. Une soirée avec son plan propre : 2D.
- **Organisateur** : il demande pour une de ses soirées (le plan de cette soirée) ou pour un de ses plans enregistrés.
  La 3D vaut pour chacune de SES soirées dont le plan a exactement cette géométrie (la même salle rejouée).

Règle unique côté client : `get_event_vip_3d(soirée)` prend le plan effectif de la soirée (`_vip_event_layout`), calcule
son empreinte, et rend le paquet `active` et visible de la bonne portée dont l'empreinte est la même. Sinon rien, donc 2D.

### 2.2 Tables (RLS sans policy, tout par RPC)

`vip_3d_requests` : `id`, `venue_id` XOR `organizer_user_id`, `event_id` / `saved_plan_id` (plan visé, organisateur),
`kind` (`new` | `update`), `status` (`to_contact` | `in_progress` | `delivered` | `refused` | `cancelled`),
`contact_name`, `contact_phone`, `contact_email`, `message`, `plan_fingerprint`, `plan_snapshot` (layout au moment de
la demande, pour l'export), `requested_by`, `admin_note`, `refused_reason`, horodatages. Une demande ouverte par portée.

`vip_3d_packages` : `id`, portée, `request_id`, `manifest` (jsonb, format v1, clés de tables = ids du plan),
`storage_prefix` (`<portée>/<package_id>/`), `plan_fingerprint`, `plan_snapshot`, `status` (`checked` | `active` |
`outdated` | `retired`), `owner_visible` (interrupteur du pro, vrai), `bytes_total`, `checks` (rapport de livraison),
`activated_at/by`, `disabled_at`, `disabled_reason` (`plan_changed` | `yuno`), `plan_diff`. Un seul paquet `active` ou
`outdated` par portée ET par empreinte d'origine (un organisateur peut avoir deux salles).

### 2.3 Empreinte et écart (D4)

`vip_plan_geometry_fingerprint(layout jsonb) → text` (IMMUTABLE) et `_vip_plan_geometry_diff(ancien, nouveau) → jsonb`
(tables ajoutées / retirées / déplacées / tournées / redimensionnées, murs, éléments). Compte : tables (id, x, y,
largeur, hauteur, forme, rotation), murs (points, épaisseur), éléments (type, position, taille, rotation), arrondis de
`SPEC.md` 5.2. Ne compte pas : numéro, nom, catégorie, formule, capacité, prix, couleur, blocage, étiquettes, zones
dessinées, photo de fond. Miroir TS `src/vip/plan3d/fingerprint.ts`, mêmes cas de test (fichier JSON partagé) ; la
base reste juge.

### 2.4 Coupure, alerte à Paul, réactivation (D5, D6)

Déclencheur `AFTER UPDATE OF layout` sur `venue_floor_plans`, qui ne lève jamais :
- **Plan du club** : l'empreinte change et diffère de celle du paquet `active` → paquet `outdated`
  (`plan_changed`, `plan_diff`), notification au club (`vip_3d_outdated`) ET à Paul
  (`emit_admin_notification('admin_vip_3d_cut', …, dedup_key = 'vip3d_cut:<paquet>:<nouvelle empreinte>')`).
- **Plan d'une soirée d'organisateur** : l'ancienne empreinte correspondait à un paquet actif de l'organisateur et la
  nouvelle non → une ligne `vip_3d_event_cuts (event_id, package_id, cut_at, plan_diff)` coupe la 3D pour CETTE soirée
  (le paquet reste actif pour ses autres soirées), et les mêmes deux notifications partent.
- **Réactivation, même règle pour tous (D5, arbitrage du CTO du 13/12 sur Q3)** : la 3D ne revient JAMAIS seule.
  `vip_3d_reactivate(venue, orga, event)` : club → remet `active` un paquet `outdated` pour `plan_changed` ;
  organisateur → efface la coupure de la soirée. Dans les deux cas seulement si l'empreinte du plan vivant est
  redevenue celle du paquet (vérifié en base). `get_event_vip_3d` ne rend rien pour une soirée qui a une coupure.
- Un paquet coupé par Yuno (`yuno`) ne se réactive que par Yuno.

### 2.5 RPC (SECURITY DEFINER, REVOKE / GRANT explicites)

- Pro (portes `_vip_can_manage` pour un club, `_vip_can_manage_org` pour un organisateur) : `vip_3d_state(venue, orga,
  event)`, `vip_3d_request(…)`, `vip_3d_cancel_request`, `vip_3d_set_visible` et `vip_3d_reactivate` (jamais en accès
  assisté), `vip_3d_plan_impact(venue, event, layout)` (à blanc : cet enregistrement coupe-t-il la 3D, et pourquoi).
- Admin (`is_super_admin()`, motif écrit à `admin_audit_log` pour activer / couper / refuser) : `admin_vip_3d_requests`,
  `admin_vip_3d_request(id)` (avec le plan à exporter), `admin_vip_3d_request_set` (fabrication, refus, note),
  `admin_vip_3d_register_package` (contrôle), `admin_vip_3d_activate`, `admin_vip_3d_disable`.
- Public : `get_event_vip_3d(event)` (anon) : fichier de scène, adresse de base, et pour un club qui place lui-même
  (plan non lisible par anon) les seuls secteurs. Rend NULL si l'interrupteur est éteint (2.6).
- Notifications : demande → `admin_vip_3d_request` (dedup = id de la demande) ; activation → `vip_3d_live` au pro ;
  refus → `vip_3d_refused` au pro ; coupure → 2.4. Club par `emit_staff_notification`, organisateur par
  `emit_organizer_notification`.

### 2.6 Interrupteur éteint

Deux verrous, allumés ensemble le jour venu :
- **Serveur** : `app_settings.vip_3d_enabled boolean DEFAULT false`. `get_event_vip_3d` ne rend un paquet que si le
  drapeau est allumé OU si la soirée est du périmètre démo (`demo_event_ids()`, club caché, visible des seuls comptes
  `@womber.fr`). C'est ce qui permet de jouer le parcours sur la démo, interrupteur éteint.
- **Front** : `VIP_3D_LIVE = false` + `useVip3dVisible()` dans `src/vip/lib/flags.ts` (super admin et comptes démo
  voient l'onglet 3D de la Console avant l'ouverture). L'admin (Pros › Plans 3D) est toujours visible du super admin.

Sans paquet actif ou interrupteur éteint, `TicketSelection`, `TableCheckout` et `PlanPage` rendent exactement
l'écran d'aujourd'hui (test de non-régression exigé dans chaque lot).

### 2.7 Images et vidéos

Seau public `vip-3d` : lecture publique, écriture super admin seulement (`storage.objects`), 50 Mo par fichier, types
image / vidéo / json. Un paquet = un dossier neuf jamais réécrit (`cache-control` un an, immutable). Rien dans `public/`
ni dans `src/` : le bundle OTA ne grossit pas. L'exemple de l'onglet 3D (« Voir l'exemple ») lit lui aussi le seau.

### 2.8 Contrôle à la livraison (D9 : simple)

Bloquant : format v1, fichiers cités présents, chaque table du plan placée sur la vue de haut, aucune table inconnue,
empreinte du paquet = empreinte du plan visé aujourd'hui. Avertissement seulement : table sans vue assise (la carte
s'ouvre alors « Sur le plan », sans vue assise), poids au-dessus des repères.

### 2.9 Ce que le socle pose pour éviter les conflits entre lots

Fichiers partagés écrits UNE fois par le socle, les lots n'y touchent plus : `src/vip/lib/flags.ts`,
`src/vip/plan3d/{manifest,fingerprint,tableStates,api,types}.ts` (purs, testés), noms des événements dans `YunoEvent`
et `funnelRowFor`, types de notification dans `NOTIF_CATALOGUE` / `adminNotifLink` + `notif.type.*` ×3, modules i18n
vides et enregistrés (`vip/modules/res3d.ts` client, `vip/modules/plan3d.ts` Console, `admin/modules/plans3d.ts`),
entrée de menu admin et route `/admin/pros/plans-3d` (page vide), contrat d'adresse du paiement.

## 3. Les lots

| Lot | Branche | Contenu | Fichiers à lui | Dépend de |
|---|---|---|---|---|
| S | `claude/resa-3d-socle` | Section 2 en entier + smoke SQL annulé | migration, `src/vip/plan3d/*.ts` purs, fichiers partagés de 2.9 | — |
| A | `claude/resa-3d-client` | Lecteur (`TopView`, `SeatView`, vols, replis, liste accessible) ; aperçu sur la page Billets, pivot, « Vous serez combien ? », vue de haut, vue rapprochée, vue assise, flèches, « Sur le plan », comparaison +/− prix, table prise éteinte (D12), club qui place (D10), lien `?table=`, « Réduire les animations » (D13) ; banc local avec le paquet Casanova | `src/vip/plan3d/*.tsx`, `TicketSelection.tsx`, `EventDetails` (lien `?table=` seulement), `vip/modules/res3d.ts` | S |
| B | `claude/resa-3d-infos` | « Vos infos » de la maquette quand `from=3d` : billet en tête, reçu, champs en cases, « Changer » ; montants = ceux du calcul existant | `TableCheckout.tsx`, `src/components/checkout/*` nouveaux fichiers | S (contrat d'adresse) |
| C | `claude/resa-3d-console` | Onglets 2D / 3D, quatre états, demande (club ET organisateur), interrupteur, « Réactiver la 3D », confirmation dans l'éditeur et « Appliquer un plan enregistré », avertissement soirée à plan propre | `src/vip/plan/PlanPage.tsx`, `PlanEditor.tsx`, `SavedPlansDialog.tsx`, `src/vip/plan3d/console/*`, `vip/modules/plan3d.ts` | S |
| D | `claude/resa-3d-admin` | Pros › Plans 3D : liste, demande, accepter / refuser, export du plan (.zip), dépôt et contrôle du paquet, aperçu, activer, couper ; état 3D dans la fiche d'un pro ; fonction et bouton qui allument `app_settings.vip_3d_enabled` (super admin, motif, journal d'audit) | `src/admin/pros/plans3d/*`, une ligne dans `AccountPage.tsx`, `admin/modules/plans3d.ts` | S |
| E | `claude/resa-3d-demo` | Club démo `womber` = salle Casanova : plan 2D (9 tables, 4 catégories, grille de Paul, acompte 50 %), paquet Casanova converti au format v1 (script, sans rendu), déposé par l'écran admin, états de la maquette (2, 8, 9 prises ; 6 bloquée) ; scripts rejouables dans `scripts/demo/` | `scripts/demo/*3d*`, `scripts/vip-3d/*` | S, D |
| F | `claude/resa-3d-mesure` | Ref `plan3d` du tunnel (migration : liste blanche de `track_event_funnel`, agrégat Trafic), ligne « Vu par … » de l'onglet 3D, `from=3d` dans le contexte d'achat | migration 2, `eventFunnel.ts` si besoin | A, C |
| G | `claude/resa-3d-aide` | Mode d'emploi ×3 (`ohelp.*`, club et organisateur), articles assistant (`console-help-articles.ts`, `yuno-assistant`), section `CLAUDE.md` | locales `help`, `ownerHelpContent.ts`, `_shared/console-help-articles.ts` | A, C, D |
| Z | `claude/resa-3d-assemblage` | Fusion de tout, parcours complet joué sur la démo, types / tests / lint / compilation, liste du non prouvé | — | tout |
| E2 | `claude/resa-3d-casanova-orgas` | Salle Casanova chez les organisateurs réels OUI.JADORE et Amoris (Paul y organise au Casanova, le club ouvrira son compte plus tard) : paquet au format v1 par organisateur, recette écrite (plan enregistré de même géométrie que `womber`, `admin_vip_3d_register_package`, activation). Prix de Paul du 14/12, PAS ceux de la démo : **prix de table FIXES** (aucun prix par personne à construire), acompte 50 %, 8 personnes au plus par table. Trois groupes, numéros du plan Casanova à faire VÉRIFIER par Paul sur le plan : fond du Backstage = tables 1, 2, 3, 4 ; patio (« un peu à droite » des 4 du Backstage, le Palco de la démo) = tables 5, 6, 7 ; piste = tables 8, 9. Montants lus par le CTO (8 × le prix par personne), à CONFIRMER par Paul avant toute écriture : 400 € Backstage, 320 € patio, 280 € piste. **Le lot PRÉPARE ; aucune écriture sur ces deux comptes sans un oui de Paul donné à ce moment-là** | `scripts/vip-3d/*` | D, E |

Ordre : S seul (fait). Puis A, B, C, D en parallèle (aucun fichier commun). E dès que D est fini, puis E2. F et G en
dernier. Z. Cible du lot Z (demande de Paul du 13/12) : en ligne partout, app comprise ; fusion, déploiement, OTA et
interrupteurs sur son feu vert à la fin.

### État au 14/12

- **Lot S terminé**, fusionné dans la branche de zone (`claude/stoic-lehmann-1f5c89`, journal `journal/socle.md`, qui
  donne les contrats de chaque lot). Migration `20270110100000_vip_3d_socle.sql` **appliquée en prod le 14/12** par le
  CTO sur le oui de Paul (relue et répétée par lui) ; interrupteurs éteints. Une migration de suite (notifications en
  trois langues, demande de Paul) est préparée par la session Socle et relue par le CTO.
- **Manque connu : transfert de portée.** Un plan 3D livré à un organisateur ne peut pas passer à un club. Quand le
  Casanova ouvrira son compte, il faudra soit une fonction admin de transfert, soit une nouvelle livraison du même
  paquet au club. À décider avant ce jour-là, hors lots actuels.
- Mots à valider (refus d'une demande, notifications) : posés à Paul par le CTO ; clés provisoires en attendant.

## 4. Écarts entre la maquette et ce que le serveur fait vraiment

| # | Maquette | Réalité | Ce qu'on fait |
|---|---|---|---|
| E1 | Frais de service = 4 % de l'acompte, sans borne | 4 % de l'acompte APRÈS remise, plancher 0,99 €, plafond 25 € (au-delà de 625 € d'acompte) ; frais absorbés par le club : le client paie une estimation des frais Stripe ; `on_site` : 0 | On affiche le calcul existant (`calculatePricing`, miroir du serveur). La grille de la démo (acomptes 150 à 500 €) tombe juste. Jamais « 4 % » écrit en dur |
| E2 | Acompte = 50 % partout | Réglage de chaque formule : %, montant fixe, ou tout payer ; ou « réglé sur place » | La carte et le reçu lisent la formule. 50 % n'existe que dans les données de la démo |
| E3 | Un prix par catégorie | Le prix est sur la FORMULE ; une catégorie peut en avoir plusieurs, une table peut être liée à une formule | Prix d'une table = sa formule si elle en a une, sinon la moins chère de sa catégorie ouverte à la vente (« dès ») ; au paiement, si plusieurs formules conviennent, le choix reste possible (point Q1) |
| E4 | « 136 € par personne », « dès 80 €/pers. » | Aucun calcul par personne aujourd'hui | Affichage dérivé du total (arrondi à l'euro supérieur), jamais envoyé au serveur |
| E5 | Le minimum ne bouge pas avec le groupe | Personnes en supplément (`maxExtraPersons`, `extraPersonPrice`) ajoutent au prix | Le reçu ajoute la ligne du supplément quand il y en a |
| E6 | « La table est à vous au paiement » | La table part en `requestedTableId`, `placementStatus = 'requested'` ; retenue 35 min pendant le paiement | Le lot B vérifie ce que devient une demande après paiement (acceptée d'office ou par le club) et l'écrit ; le texte suit la réalité |
| E7 | « Vos infos » sans code promo, remarque, bouteilles, personnes en plus | Le paiement d'aujourd'hui les a | Gardés, repliés sous le reçu (point Q2) |
| E8 | Complet → « Liste d'attente » | Seulement si la soirée a une liste d'attente | Affiché sous cette condition |
| E9 | Tables 8 et 9 du Casanova | Pas de vue assise ni de vol dans les rendus (7 vues, 7 vols) | Prises dans la démo, donc éteintes (D12). En vrai elles seraient libres certains soirs : avertissement à la livraison, la carte s'ouvre « Sur le plan » (2.8). Point Q4 |
| E10 | Onglet 3D « Vu par 412 clients · 38 tables choisies » | Aucune mesure avant le lot F | Ligne absente tant que le lot F n'est pas livré, puis chiffres réels |
| E11 | Soirée sans Stripe prêt | Seules les formules « réglé sur place » se vendent ; drapeaux « Complet » (`tables_sold_out`, `sold_out_pack_ids`) ; mode `basic` sans placement | La 3D applique les mêmes filtres que la section d'aujourd'hui ; soirée en mode `basic` : 2D |
| E12 | « Yuno vous contacte sous 48 h » | Promesse de délai, texte de la maquette validée | Gardé tel quel |

## 5. Questions pour Paul (rien ne bloque, choix par défaut indiqué)

- **Q1** Catégorie à plusieurs formules : par défaut la 3D annonce la moins chère et le paiement laisse changer.
- **Q2** Code promo, remarque pour le club, bouteilles à l'avance : par défaut gardés, repliés.
- **Q3** TRANCHÉE par le CTO (13/12) : organisateur comme club, bouton « Réactiver la 3D », jamais de retour
  automatique (2.4).
- **Q4** Tables 8 et 9 du Casanova sans vue assise : par défaut on livre la démo ainsi, sans nouveau rendu.
- **Q5** Mot nouveau : état d'une demande refusée (D7) et message reçu par le pro. Posée à Paul par le CTO. D'ici
  sa réponse, AUCUN texte visible : clés i18n provisoires `…refused.TODO` (valeur « [à valider] »), faciles à remplacer.
- **D13** à confirmer (réduire les animations).

## 6. Fini quand

Une branche assemble tout ; parcours joué sur la démo (réservation 3D sur la salle Casanova de `womber`, paiement
simulé, table prise éteinte, Console club et organisateur, demande puis livraison côté admin, coupure et réactivation
avec la notification) ; types, tests, lint, compilation au vert ; non prouvé écrit (iPhone réel, navigateur
d'Instagram, vidéos dans la WebView, paiement réel).
