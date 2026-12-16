# Revue indépendante — vague 1 « retraits sans décision » (R1, R5, E5, E6a, A2, V3)

Relecteur indépendant, 16/12. Lecture seule : diff `git diff HEAD` (fichiers supprimés compris), plus `src/lib/lineupRemovals.ts`
et son test (non suivis). Build, eslint et vitest annoncés verts : non relancés. Les rapports X1, X3, X4 ont été lus après coup,
pour comparaison seulement ; chaque constat ci-dessous vient du code.

## Verdicts

| Point | Verdict |
|---|---|
| R1 — Aperçu de la page client | **Accepté** |
| R5 — Documents d'accès | **Accepté avec réserves** (clés i18n mortes) |
| E5 — Line-up sans DJ Yuno | **Accepté avec réserves** (aide non mise à jour) |
| E6a — Seuil « Dernières entrées » | **Accepté** |
| A2 — Parcours client (Tickets) | **Accepté** |
| V3 — Commandes : ordre et grille | **Accepté** |

Aucun constat bloquant.

## Constats

### Important

1. **E5 — le mode d'emploi et l'assistant décrivent encore le sélecteur de DJ et la demande de booking**, alors que l'écran ne
   les a plus et que le titre « Artistes sans compte Yuno » est devenu « Line-up » (`GuestArtistsEditor.tsx:170`).
   - `src/i18n/locales/help/fr.ts:1258` (`ohelp.ev.events.s3b`, étape 5 : « les DJs qui ont un compte Yuno via le sélecteur
     (ils reçoivent une demande de booking) »), `:1262-1263` (`ohelp.ev.events.s5b/s5h` : « Sous le sélecteur de DJ, « Artistes
     sans compte Yuno » »), `:1554` (`ohelp.org.events.s3b` : « DJ Yuno via le sélecteur »), `:1560` (`ohelp.org.events.s6b`) ;
     mêmes clés en `help/en.ts:1162,1166-1167,1458,1464` et `help/es.ts`.
   - `supabase/functions/_shared/console-help-articles.ts`, article des soirées (snippet l. ~233) : « ajouter au line-up un DJ
     qui a un compte Yuno envoie une demande de booking (horaires du set, cachet proposé…) … reste « En attente » … Sous le
     sélecteur de DJ, le bloc … ». L'Assistant Console décrit donc un geste qui n'existe plus.
   - Correction : réécrire ces sections ×3 (« Line-up » = artistes avec photo et Instagram ; DJ Yuno déjà à l'affiche listés, ×
     pour retirer) et redéployer `owner-assistant`. Règle CLAUDE.md « une feature sans doc n'est pas finie » ; X3 le signale
     lui-même comme reste à faire.

### Mineur

2. **E5 — un retrait refusé par la RLS passe pour un succès.** `src/lib/lineupRemovals.ts:74-82` : `.delete()` sans
   `.select()` ; une policy qui refuse (« Event design holders manage event_djs ») rend 0 ligne SANS erreur, donc pas de toast,
   le DJ n'est pas remis dans `directIds`, et `OwnerEvents.tsx:773-785` envoie `send-event-update` avec un `dj_lineup` faux.
   Motif hérité de l'ancien `saveLineup` (même `delete` sans lecture), pas une régression. Correction : `.select('dj_id')` et
   traiter 0 ligne comme une erreur.
3. **R5 / R1 — clés i18n devenues mortes, laissées ×3** : `owner.clientPagePreview`, `owner.sectionAccessDocs*`,
   `owner.accessDocs*` (13), `confirmation.accessDocs*` (`src/i18n/locales/fr.ts:4217, 4773-4788`, idem en/es). Le plan R5
   annonçait leur retrait (~14 clés ×3). Correction : les supprimer des trois locales.
4. **E5 / E6a — autres clés mortes** : `owner.djLineup`, `owner.searchDJPlaceholder`, `tickets.lastTicketsThreshold*`,
   `tickets.urgencyThreshold*` (×3). Correction : supprimer, ou les noter au registre.
5. **E5 — code mort** : `saveLineup` (`src/lib/djLineup.ts:171-230`) n'a plus d'appelant (grep `saveLineup` dans `src/` :
   seule la définition et un commentaire de `lineupRemovals.ts:21-22`). Les états `draft_direct` / `draft_request` de
   `LineupEntryStatus` ne sont plus produits. Correction : supprimer `saveLineup` (et les deux états) dans une vague de ménage.
6. **A2 — commentaires périmés** : `src/components/app-shared.tsx:69` (« …, Gratuits, Parcours client »),
   `src/pages/TicketsAnalyses.tsx:3`, `src/tickets/analytics/data.ts:3` (« journey.ts »). Correction : retirer la mention.
7. **E5 — prop inutile** : `eventId` est encore passé à `DJLineupSelector` (`OwnerEvents.tsx:1614`,
   `OrgEventFormDialog.tsx:780`) et déclaré dans l'interface, plus lu. Sans effet.

## Vérifications, point par point

### R1 / R5
- `OwnerVenue.tsx` : seuls retirés la `SectionCard` « Aperçu de la page client » (ex-l. 592-612), le groupe « Documents
  d'accès » (GroupHeader + SectionCard, ex-l. 950-986), l'état `accessDocs` / `uploadingDoc`, `fetchAccessDocs` et les trois
  gestionnaires. Le `useEffect` garde `fetchVenue()` (l. 243). Ordre restant : lien bio, lien club, logo, bannière, galerie,
  profil, réseaux, visibilité, bar (gaté), légal. Pas de conteneur vide : chaque bloc retiré portait son propre en-tête.
  Imports retirés `Trash2`, `FileText` : plus aucune occurrence ; `MapPin`, `Upload`, `Loader2`, `DarkInput`, `INNER_BG`
  toujours utilisés.
- `OrderConfirmation.tsx` : retirés le champ `accessDocs` du type, la requête `venue_access_documents` (branche billet) et la
  section d'affichage ; `Download` et `type Tables` retirés, `FileText` toujours utilisé (l. 1571). Branches table, guest list
  et boissons non touchées.
- Grep `venue_access_documents|accessDocs|access-docs|clientPagePreview` dans `src/`, `supabase/functions`, `worker` : plus
  aucun lecteur hors `integrations/supabase/types.ts` et les locales.

### E5 (le point le plus sensible) — conclusion : enregistrer ne peut plus effacer ni réécrire `event_djs`
- Grep `event_djs` dans `src/` : les seules écritures restantes sont `lineupRemovals.ts:74-78` (delete ciblé `event_id` +
  `dj_id`) et l'ancien `djLineup.ts:182-186`, sans appelant. Tous les autres sites (collab-space, CollabDesignPreview,
  guest list AddPartSheet / DistributeSheet, LiveEventContext, DJCalendar, catalog, EventDetails, admin Directory) LISENT.
- `planLineupRemovals` (`lineupRemovals.ts:35-55`) ne produit une écriture que pour une entrée présente dans
  `initialEntries` et absente de l'état courant ; aucun insert, aucun `create_dj_booking_request`. Le composant ne crée plus
  d'entrée (`DJLineupSelector.tsx:34-36` : `removeEntry` filtre par identité, rien d'autre ne modifie `entries`).
- Appelants : `OwnerEvents.tsx:481-507` (`persistLineup`, utilisé à l'enregistrement d'une soirée orga l. 597, à l'édition
  l. 774, à la création club l. 807) et `OrgEventFormDialog.tsx:573-592`. `initialLineupEntries` et `lineupEntries` sont posés
  ensemble depuis `loadLineupEntries` (`OwnerEvents.tsx:1153-1155`, `OrgEventFormDialog.tsx:397-399`) et remis à `[]` à la
  réinitialisation (`OwnerEvents.tsx:1211`, `OrgEventFormDialog.tsx:299-301`) : création (pas d'id) = plan vide, aucune
  requête ; enregistrement avant la fin du chargement = deux `[]`, aucune requête.
- Pas d'autre chemin : aucun autre composant ne rend `DJLineupSelector` (grep), la duplication et les séries récurrentes
  n'écrivent pas `event_djs` côté front.
- × sur une demande en attente : `cancel_dj_booking_request` (`lineupRemovals.ts:84-87`), RPC existante. Une erreur
  (delete ou RPC) est collectée, affichée en toast « Retrait impossible pour … » (`OwnerEvents.tsx:498-505`,
  `OrgEventFormDialog.tsx:588-592`) et ne lève pas : la soirée est enregistrée. (Réserve n° 2 pour le refus silencieux.)
- Artistes invités : `src/lib/guestArtists.ts` intact (`git diff --stat` vide), `saveGuestArtists` toujours appelé en
  parallèle ; `GuestArtistsEditor` ne change que son titre, sa phrase et un emplacement `before`.
- Affichage : DJ `confirmed` / `pending` listés en lecture seule avec ×, rien quand il n'y en a pas
  (`DJLineupSelector.tsx:40-77`).
- Test `lineupRemovals.test.ts` : 5 cas (rien retiré, un confirmé retiré, une demande retirée, entrées nouvelles ignorées,
  vide) ; couvre la règle pure, pas `saveLineupRemovals`.

### E6a
- Grep `last_tickets_threshold|lastTicketsThreshold` dans `src/`, `supabase/functions`, `worker` et les migrations : seulement
  des écritures du défaut 20, des recopies de colonne dans l'objet `TicketRound` (`EventDetails.tsx:624`,
  `TicketSelection.tsx:227`, `TicketCheckout.tsx:446`) et aucune comparaison ni lecture d'affichage ; aucune condition SQL.
- Écriture conservée : `OwnerTicketing.tsx:822/1448` posent `'20'` à la création, `:845` recharge la valeur à l'édition,
  `:925/:1237` écrivent `parseInt(...) || 20`.
- `RoundDialog.tsx` et `PresetDialog.tsx` : seul le bloc Label + aide + Input du seuil disparaît (remplacé par un
  commentaire) ; la grille de `PresetDialog` garde « Capacité totale ».

### A2
- Supprimés : `src/tickets/analytics/journey/*` (9 fichiers), `actions.ts`, `tixana/modules/journey.ts`, les types et
  lectures `Jr*` de `data.ts`, `TicketsJourney`, l'entrée de menu (`app-shared.tsx`, utilisée aussi par `org-sidebar.tsx:87`),
  le lien de `AnalyticsPage.tsx`, `tixRoutes.journey`, `nav.analysesJourney` ×3, les clés `ya.jr.*` et `ya.ana.tab.journey`,
  `ya.ana.t.pathCta`.
- Script : aucune des 253 clés `ya.*` retirées n'est encore citée hors `src/crm` (et aucune construction dynamique `ya.jr…`).
  Les clés citées mais absentes du dictionnaire l'étaient déjà au HEAD (pluriels `.one/.other`).
- `git diff HEAD --stat -- src/crm` : vide.
- Redirections `analyses/journey` → `…/analyses/sales` pour `/owner` (`App.tsx:1038`), `/organizer-app` (`:847`) et
  `/manager` (`:1275`), déclarées avant `analyses/:tab` ; elles ne gardent pas la requête (rien de sensible).
- `ClientDrawer.tsx` non modifié ; `ya.cli.card.journey` défini.
- Locales : script sur les ensembles de clés HEAD → courant ; seules retirées `nav.analysesJourney` (×3) et
  `ohelp.{pg,org}.analytics.s9{h,b}` (×3), symétriquement ; les écarts en/fr/es préexistants ne bougent pas.
- Aide : `ownerHelpContent.ts` / `organizerHelpContent.ts` ne pointent plus sur `s9` ; `desc` et `s1b` réécrits.
- `console-help-articles.ts` : article `customer-journey-tickets` retiré, mot-clé « parcours client » retiré de `analytics` ;
  `crm-journey` (l. 611) conservé.
- Tests de navigation (`consoleSkeleton`, `ticketsMarketing`, `analyticsNav`) : aucune référence à `journey`.

### V3
- `OwnerOrders.tsx:22-30` : ordre Boissons (gaté, inchangé), Billets, Tables VIP, Guest list, pour le club comme
  l'organisateur (même tableau). Libellés = ceux de la barre : `sidebar.tickets` (Tickets / Billets / Entradas),
  `owner.tablesVIP` (VIP Tables / Tables VIP / Mesas VIP), `owner.gl.tab` ; barre club réordonnée de même
  (`app-shared.tsx:231-233`), barre orga déjà dans cet ordre (`org-sidebar.tsx:169-171`).
- `?tab=` et `?focus=` : logique inchangée (l. 45-60) ; les liens de notification (`notifications.ts:542, 555`) visent
  `tickets` / `vip`, toujours valides.
- Grilles : billets et tables VIP changent la même chaîne dans l'en-tête ET la ligne, même nombre de colonnes (5 et 6),
  plus un `gap` et `w-fit justify-self-start` sur la pastille de statut ; guest list ne change que la constante partagée et le
  `gap`. Aucune colonne perdue. Largeur minimale fixe inférieure à l'ancienne (billets 224 px de colonnes fixes contre 340,
  VIP 288 contre 380) : pas de régression mobile.

### Transversal
- Fichiers modifiés hors périmètre : aucun. Fichiers non suivis à la racine (`door-lists/`, `portfolio-images/`,
  `prompt-audit-…md`, `sante-envois-en-ligne.png`) antérieurs à cette vague.
- Pour le pilote, mentions CLAUDE.md devenues inexactes : section « Yuno Tickets › Analyses » (lot 7, « le push dans le
  Parcours client », `tix_journey__core`) et « Le line-up d'une soirée a DEUX moitiés » (les DJ Yuno « passent par le
  handshake booking » depuis le formulaire, `DJLineupSelector` « qui embarque `GuestArtistsEditor` »).

## Corrections du 16/12

- **1 (Important) Aide du line-up** : réécrit en FR/EN/ES `ohelp.ev.events.s3b` (étape 5), `s5h` (titre), `s5b`, `ohelp.org.events.s3b` (étape 3), `ohelp.org.events.s6b` dans `src/i18n/locales/help/{fr,en,es}.ts` (l.1162-1167 en/es, l.1258-1263 et 1554-1560 fr, l.1458-1464 en/es) : bloc « Line-up », « Ajouter un artiste » (nom, photo, Instagram), clics Instagram comptés, « Déjà programmés chez toi » en un clic, DJs Yuno déjà au line-up sous « Déjà au line-up » retirables avec ×, plus d'ajout depuis le formulaire. Libellés lus dans `GuestArtistsEditor.tsx` / `DJLineupSelector.tsx`. Aucune clé ajoutée ou retirée. `supabase/functions/_shared/console-help-articles.ts` l.233 (events-create) aligné (source seule, `owner-assistant` à redéployer). Restent volontairement : `ohelp.ev.djs.s9b` / `ohelp.org.djs.s6b` (planning DJ, autre écran) et les mots-clés « artiste sans compte » du snippet (recherche).
- **2 (Mineur) Suppression line-up** : `src/lib/lineupRemovals.ts` ≈ l.74-86, `.select('id')` ajouté ; erreur ou 0 ligne = échec rapporté dans `errors` et le DJ reste dans `directIds`, donc `OwnerEvents.tsx` ≈ l.773-785 (qui lit `directIds`) n'annonce plus que les retraits réels. Tests : `src/lib/__tests__/lineupRemovals.test.ts` (3 cas `saveLineupRemovals`, 8/8 verts).
- **3 (Mineur) Commentaires « Parcours client »** corrigés : `src/components/app-shared.tsx:69`, `src/pages/TicketsAnalyses.tsx:3`, `src/tickets/analytics/data.ts:3`.
- Contrôle clés d'aide : EN = ES (2410 clés `ohelp.*`). FR en compte 96 de plus (`afterNight.s3b…`, `staff*`, etc., déjà présentes avant ces corrections, non touchées) : écart préexistant à traiter dans un lot à part.
