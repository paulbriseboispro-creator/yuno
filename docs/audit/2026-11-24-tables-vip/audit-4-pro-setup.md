# Audit 4 — Configuration pro des tables VIP (24/11/2026, lecture seule)

Périmètre : Console Organisateur /organizer-app/tables (OrgAppTables, OrgEventTablesPanel, FloorPlanEditor),
RPC SQL (enable_collab_tables, set_event_tables_mode, upsert_event_floor_plan, apply_vip_room_to_event,
save_event_vip_room, can_manage_event_tables). Rien n'a été exécuté en prod ni testé visuellement.

## IMPORTANT

1. IMPORTANT — migration 20260928100000_event_coorganization.sql:490 (can_manage_event_tables) + src/hooks/useActingOrganizer.tsx:86-96 + org-sidebar.tsx:294
   Scénario : un admin/éditeur d'équipe d'Amoris voit Tables VIP (PATH_CAPABILITY / OrgAppRoute requires="editEvents"),
   mais can_manage_event_tables ne connaît que organizer_user_id = uid, tables_owner_user_id, partenaire, club, cohost ;
   AUCUNE clause is_org_team_member. Résultat : enable_collab_tables / set_event_tables_mode / apply_vip_room_to_event
   lèvent « Not allowed to manage tables for this event » ; les écritures directes (table_zones, table_packs, events.update
   tables_enabled / tables_sold_out / sold_out_pack_ids / vip_room_id, plan via RLS) sont refusées par RLS SANS erreur
   (0 ligne) et l'écran affiche « Pack modifié », « Tables marquées complètes » (OrgEventTablesPanel.tsx:389-404, 467,
   556-575, OrgAppTables.tsx:210). Incohérence : can_manage_organizer_rooms (salles VIP) accepte l'éditeur d'équipe.
   Correction : ajouter is_org_team_member(_user_id, e.organizer_user_id, 'editor') à can_manage_event_tables (aussi utilisée
   par ticket_rounds) OU masquer la page aux membres ; et vérifier le nombre de lignes (.select('id')) après chaque update.
   Pour Amoris fondateur seul : sans effet.

2. IMPORTANT — migrations 20260808151000 (prevent_floor_plan_table_removal) ; FloorPlanEditor.tsx (aucune connaissance des tables prises)
   Scénario : en mode plan interactif, un client a payé la table T (assigned_table_id posé au checkout,
   create-table-checkout:738, vip_status pas encore placed/active). L'organisateur ouvre l'éditeur, supprime T et
   sauvegarde : la garde ne bloque que vip_status IN ('placed','active') → T disparaît du plan, la réservation payée pointe
   une table fantôme, le placement/service VIP casse le soir J. Aussi syncZoneCountsFromLayout (Panel:337) peut baisser
   tables_count sous le nombre déjà vendu.
   Correction : étendre la garde SQL à toute résa active (pending/paid/confirmed) avec assigned_table_id OU requested_table_id ;
   dans l'éditeur, griser/refuser la suppression des tables de useTableAvailability.unavailableTableIds.

3. IMPORTANT — FloorPlanEditor.tsx:809-818 (requestClose)
   Scénario : fermer par la croix/overlay lance persist() mais onClose() est appelé aussitôt ; si l'écriture échoue
   (YU001 plafond de formule, 23514, RLS, réseau mobile), AUCUN message : le travail est perdu en silence. Idem fermeture de
   l'onglet dans la seconde de debounce (pas de beforeunload). Le bouton « Enregistrer » (handleSaveAndClose) est correct.
   Correction : attendre persist() avant de fermer et garder la modale ouverte avec toast sur échec ; ajouter beforeunload
   quand snapshot ≠ lastSavedSnapshot.

4. IMPORTANT — OrgEventTablesPanel.tsx:445-470 (savePack), pas de CHECK SQL ; create-table-checkout:546-556
   Scénario : un acompte supérieur au prix (ex. prix 300, acompte 500) ou un prix négatif/NaN passe la validation (seulement
   « zone, nom, prix requis ») ; le checkout fait serverDeposit = deposit sans plafonner au total → le client paie plus que la
   table. En mode on_site, le deposit saisi reste enregistré (la modale d'édition de salle, elle, le remet à 0).
   Correction : valider côté panneau (deposit ≤ base_price, prix ≥ 0, entier de convives ≥ 1) + CHECK/trigger SQL +
   Math.min(serverDeposit, serverTotalPrice) côté edge.

5. IMPORTANT (cas club invité) — OrgAppTables.tsx / OrgEventTablesPanel.tsx : aucun contrôle « paiements prêts »
   Scénario : Amoris active les tables (toggle) sans rien lui dire sur Stripe ; pour Amoris Stripe est actif, mais si Casanova
   devient partenaire/encaisseur sans Stripe ou sans contrat, create-table-checkout refuse (readiness) et l'acheteur voit une
   erreur à « Payer ». Le panneau Tables n'a ni bannière Stripe ni appel à fetchEventPaymentsReady / useOrganizerStripe (utilisés
   seulement par OrgAppDashboard, OwnerEvents, CollabEventDetail). Les packs on_site échappent à la porte (voulu).
   Correction : bandeau d'état « paiements prêts » en tête de l'atelier et avant l'activation, avec lien Paiements.

## MINEUR

6. MINEUR — OrgAppTables.tsx:207-222 (toggleTables) : enable_collab_tables puis apply_vip_room_to_event non atomiques ; si
   apply échoue (ex. résa pending d'un checkout abandonné), tables_enabled reste true avec zéro zone, l'erreur est affichée mais
   load() n'est pas appelé (liste périmée) ; l'update vip_room_id (l.211, 255, 284 du panneau) ignore son erreur. Corriger :
   recharger dans tous les cas, ou activer via apply seul (il pose déjà tables_enabled).

7. MINEUR — apply_vip_room_to_event (20260904150000:289) ne remet pas tables_sold_out / sold_out_pack_ids à zéro : un « Complet »
   posé avant le rejeu persiste silencieusement ; ids de formules périmés. Remettre les deux à false/[] dans la fonction.

8. MINEUR — OrgAppTables.tsx:168 : requête organizer_vip_rooms sans .eq('organizer_user_id', organizerId). Un compte qui sert
   deux organisations (fondateur + membre d'équipe) voit et peut rejouer les salles de l'autre. Filtrer par organizerId.

9. MINEUR — OrgAppTables.tsx:397-402 : le bouton « Utiliser pour une soirée » est simplement grisé quand aucune soirée sans club
   n'existe (soirée avec partenaire/club = refus SQL « co-hosted event uses the club floor plan »), sans explication. Ajouter
   un message. Même cause : une soirée solo configurée (zones/packs/plan event-scopés) qui reçoit ensuite Casanova en partenaire
   perd la possibilité de rejouer une salle, et enable_collab_tables/lockedToVenue changent de comportement en cours de route
   (à tester : la page client lit le plan d'événement d'abord, TableCheckout.tsx:374, mais packs/zones event-scopés ne sont
   pas revérifiés quand venue_id est posé).

10. MINEUR — Éditeur : aucune rotation de table, aucun rendu 3D/isométrique (SVG plat, formes rectangle/rond). Gestes tactiles
    présents (touch-none, touches) mais l'ergonomie mobile n'a pas été vérifiée visuellement. Autosave 1 s + single-flight
    correct ; plan de soirée (event_id) bien séparé du plan du club (venue_id, event_id NULL).

11. MINEUR — Aide ohelp.org.tables.desc (locales/help/fr.ts:1713) parle de « bottle service » alors que le pilier
    boissons/bouteilles est en pause (aucune carte pour un organisateur sans club). Reformuler. Textes par ailleurs à jour
    (salles VIP, plafond de formule, mode on_site, Stripe requis, suppression refusée avec résa).

12. MINEUR — Suppression de zone : OrgEventTablesPanel.tsx:401 supprime d'abord les packs puis la zone sans transaction ; si la
    zone porte des résas, la garde SQL refuse la zone mais les packs sont déjà supprimés si la garde pack n'a pas tiré (garde
    pack existe : trg_prevent_pack_delete_with_live_reservations, donc normalement refus dès le premier DELETE). confirm()
    natif au lieu d'une AlertDialog (l. 399, 480, 298).

## OK

- Barre latérale : Tables VIP (events / Salles VIP / Service VIP) NON masquée par TICKETS_MARKETING_LIVE=false (segments
  masqués : campaigns, sms, push, ads, integrations, promoters, agencies, djs, loyalty, clients/imports) ; routes
  tables et vip-service existent (App.tsx:861-862), liens non morts ; lien Commandes?tab=vip présent.
- upsert_event_floor_plan : SECURITY INVOKER, RLS « Event-scoped floor plans » + garde YU001 plafond de formule ; l'éditeur
  traite id null (NO_ROW) et codes YU001/23514 pour l'autosave et « Enregistrer ».
- apply_vip_room_to_event (version 20260905210000) : refuse club (check_violation) et résas pending/paid/confirmed, remappe
  zoneId, zoneAreas, packId, copie payment_mode / limit_tables ; message 23514 traduit côté front. can_manage_organizer_rooms
  gère l'équipe éditrice pour les salles.
- set_event_tables_mode : refuse élite sans plan ≥ 1 table (message traduit), refuse en présence d'un club.
- « Marquer complet » (toutes les tables / par formule) présent dans l'atelier ; enregistrement correct pour le fondateur.
- Pack on_site : texte clair « aucun compte Stripe requis », deposit masqué. i18n du panneau : tt() fr/en/es partout vu ;
  « Service VIP » sans es dans la sidebar (repli en anglais, mineur).
