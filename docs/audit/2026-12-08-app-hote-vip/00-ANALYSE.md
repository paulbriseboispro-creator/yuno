# App du serveur VIP (Yuno Pro) : analyse de la structure et version cible (08/12/2026)

Suite de l'audit Tables VIP du 24/11 (vagues A à D en prod). Décision D13 du 26/11 : « app hôte au minimum
maintenant, le reste du staff plus tard ». Ce document est ce « plus tard ».
Statut : analyse faite, version cible À VALIDER par Paul, aucune ligne de code modifiée.

## 1. Comment l'app est construite aujourd'hui

- Une page, `src/pages/VipHostDashboard.tsx` (867 lignes), cinq onglets : Accueil (à faire), Salle (plan),
  Tables (liste), Service (commandes), Soirée (chiffres).
- Un seul hook de données, `src/hooks/useVipNight.tsx` (980 lignes) : lit soirées, réservations, plan,
  commandes, consommations, moments ; relit TOUT à chaque événement temps réel (5 canaux) et toutes les 60 s.
- 17 composants dans `src/components/vip-service/` (plan tactile avec zoom, fiche table, choix de place,
  prise de commande, caisse walk-in, jauge de crédit).
- Écritures : la table d'un client passe par la RPC `vip_set_table_placement` (même règle que la Console) ;
  commandes et consommations par des RPC atomiques à identifiant d'envoi (pas de double débit) ;
  le reste (arrivé, installé, absent, terminé, valider / annuler une commande) par UPDATE direct conditionnel.
- Plusieurs serveurs sur la même soirée : géré (un collègue passé avant = message, rien d'écrasé).
- La Console (Service VIP du patron) est une AUTRE implémentation : `src/components/owner/vip/*`,
  `useOwnerVipData` / `useOrganizerVipData`. Seules les règles de placement sont partagées.

## 2. Ce qui est solide (à garder)

- Le modèle « commandes = file du bar, consommations = grand livre » et la jauge de crédit.
- Les gardes entre collègues, l'idempotence des envois, le pré-placement avant la soirée.
- Le plan tactile (un doigt, deux doigts, recadrer), le tri « qui a besoin de moi ».

## 3. Constats (du plus grave au plus léger)

| # | Constat | Preuve | Effet en soirée |
|---|---|---|---|
| C1 | **L'app n'existe que pour un CLUB.** Un organisateur ne peut pas inviter de serveur VIP ; l'app lit `profiles.venue_id`. | `invite-staff/index.ts:67-68`, `useStaffVenue.ts`, `useVipNight.tsx:175` | Amoris chez Casanova (le seul vendeur réel de tables, club sans compte) : écran « aucun club ». L'app est inutilisable pour la première vraie soirée. |
| C2 | Carte, zones, boutons rapides, moments, commandes : filtrés par club. | `useVipNight.tsx:245, 252, 398-409` | Sur une soirée d'organisateur : pas de carte de la soirée (D8), pas de walk-in, précommandes sans club invisibles (le canal temps réel les entend, la lecture les filtre). |
| C3 | « Arrivée VIP » n'est envoyée qu'à un club. | `notify_vip_host_on_arrival` : « soirée sans club : pas d'hôte VIP à prévenir » | Aucun signal quand un client de table passe la porte d'une soirée d'organisateur. |
| C4 | **Réseau coupé = tout gelé.** Aucune file hors ligne (la porte en a une). | `connectionStale` désactive chaque bouton | Sous-sol, wifi saturé : le serveur ne peut ni installer ni servir, et rien n'est rattrapé. |
| C5 | L'app ne sait rien des invités de la table (un QR par personne depuis le 19/10). | aucun `table_reservation_guests` dans `vip-service/` | Le serveur ne voit pas « 5 entrés sur 8 », ni qui manque. |
| C6 | Pas de scan dans l'app du serveur. | aucun scanner importé | Un client montre son QR à la table : le serveur doit chercher son nom à la main. |
| C7 | « Installer » = deux écritures (table, puis statut). « Arrivé » à la main n'écrit que `checked_in_at`. | `seatGuest`, `markArrived` | Coupure entre les deux = table promise mais client pas installé. Compteur de porte et arrivée manuelle à vérifier (peuvent diverger). |
| C8 | Valider / annuler une commande, absent, terminé : UPDATE direct, hors RPC. | `confirmOrder`, `cancelOrder`, `guardedUpdate` | Règles côté téléphone, pas côté base (la revue du 26/11 l'avait noté, I5). |
| C9 | Deux implémentations Console / app, pas de temps réel prouvé des deux côtés sur chaque geste. | `owner/vip/*` vs `vip-service/*` | Risque que patron et serveur ne voient pas la même chose (statuts, CA de la table, convives). À prouver geste par geste. |
| C10 | Cinq onglets dont deux listes proches (Accueil « à faire » et Tables), walk-in et caisse cachés dans Salle. | `VipHostDashboard.tsx` | Une main, dans le noir : trop de chemins pour trois gestes (installer, commander, servir). |
| C11 | Push téléphone verrouillé : `vip_entry` et `vip_order_request` sont dans la liste, jamais prouvés sur un vrai iPhone. Rien pour un moment prévu (bouteille à 1 h) ni un client arrivé non installé depuis 10 min. | migrations `20260722160000`, `20260824120005` | Le serveur n'a pas le téléphone en main : sans vibration, l'info n'arrive pas. |
| C12 | Finitions : `window.confirm` système, couleurs écrites en dur, relecture complète de la soirée à chaque événement. | `VipHostDashboard.tsx:224, 342` | Confort et charge de la base, pas bloquant. |

## 4. Version cible proposée

1. **L'app sert une SOIRÉE, pas un club** (C1-C3) : rôle serveur VIP ouvert à l'organisateur (et à son club
   partenaire), portée lue sur la soirée comme la porte (`is_event_door_staff`), carte / zones / notifications
   de la soirée. Décision produit de Paul.
2. **Tout geste = une RPC, et une file hors ligne** (C4, C7, C8) : installer, arrivé, absent, terminé, valider,
   annuler deviennent des RPC atomiques rejouables ; hors réseau le geste est gardé et rejoué, l'écran le dit.
3. **Scan + recherche + invités** (C5, C6) : bouton scan permanent (QR de table ou d'invité → fiche),
   recherche depuis tous les onglets, « 5 / 8 entrés » sur la fiche et sur le plan.
4. **Trois gestes à un pouce** (C10) : écran Salle en premier pendant le service, « À faire » fusionné avec
   Tables, walk-in et caisse sur un bouton flottant. Maquette à valider avant le code.
5. **Patron et serveur voient la même chose** (C9) : matrice geste par geste app → Console → porte, temps réel
   des deux côtés, un seul CA de table.
6. **Le téléphone vibre** (C11) : arrivée VIP, commande client, client non installé depuis 10 min, moment prévu.
7. Finitions (C12).

## 5. Découpage en sous-sessions (après validation)

| Session | Contenu | Modèle |
|---|---|---|
| S1 | Portée soirée : rôle serveur VIP d'organisateur, droits SQL, invitation, carte et zones de la soirée, notification d'arrivée | Opus |
| S2 | RPC atomiques des gestes + file hors ligne + rejeu | Opus |
| S3 | Scan, recherche globale, invités entrés | Sonnet |
| S4 | Navigation à un pouce (maquette puis écrans), confirmations, finitions | Sonnet |
| S5 | Notifications push du serveur | Sonnet |
| S6 | Vérification bout en bout sur la démo : porte → app → Console (scan, placement, commandes, suivi, chiffres), smokes SQL annulés | Opus, en dernier |

S1 et S2 touchent `useVipNight.tsx` : l'une après l'autre. S3 à S5 après S2. Rien en prod sans accord de Paul.
