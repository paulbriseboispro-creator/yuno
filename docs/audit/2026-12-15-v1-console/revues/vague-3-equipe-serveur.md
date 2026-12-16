# Revue sécurité : gardes de droits d'équipe (vague 3, serveur)

Revue indépendante, lecture seule (code non commité de `v1/socle` + prod lue par `supabase db query --linked`,
définitions, triggers, policies, contraintes, données pending). Rien n'a été modifié ni lancé.

## Verdict : **applicable après corrections**

Rien de ce que j'ai lu ne casse une écriture légitime en production (section « Vérifié et sain »). Mais la
règle 1 n'est pas fermée : un manager « Gérer le staff » peut encore **rouvrir une ancienne invitation du
propriétaire** et faire rendre ses droits à quelqu'un que le propriétaire a retiré (I1). La correction tient en
quelques lignes dans la même migration. Les autres points (I2 à I4) sont des trous anciens ou des effets de
l'écran, à corriger dans la foulée.

## Bloquants

Aucun.

## Importants

### I1. Rouvrir une invitation du propriétaire rend ses droits (contournement de la règle 1)
- `supabase/migrations/20270117120000_team_rights_guards.sql:214-222` : `invited_by` n'est réécrit que si
  `role / email / venue_id / organizer_user_id / manager_permissions / invited_by` changent. `status`,
  `expires_at`, `accepted_at`, `token` n'y sont pas. Puis `:239-241` : la borne compare aux droits de
  l'ANCIENNE invitation (`v_prev = OLD.manager_permissions`), donc rien n'est « nouveau ».
- `accept-staff-invitation/index.ts:922-939` revérifie contre `invitation.invited_by`, qui est resté le
  propriétaire : la revérification passe.
- Scénario : le propriétaire a invité X manager avec « Finances » puis l'a retiré (`delete-employee` ne révoque
  que les invitations `pending` ; l'ancienne reste `accepted`), ou il avait révoqué une invitation. Le manager M
  (Gérer le staff, sans Finances), complice de X, fait par PostgREST
  `UPDATE staff_invitations SET status='pending', expires_at=now()+'7 days' WHERE id=…` (RLS « Owners manage
  venue staff invitations » le permet). X accepte : `manager_permissions` reçoit les droits d'origine, Finances
  comprises. (M ne peut pas le faire sur SA propre invitation : la garde `self` par e-mail, `:228-231`, l'arrête.)
- Correctif : dans la garde, traiter le passage `OLD.status <> 'pending' AND NEW.status = 'pending'` (et tout
  changement de `expires_at` / `token`) comme une nouvelle invitation : `invited_by := v_uid` et
  `v_prev := NULL`. Plus simple encore : refuser à un auteur borné (non propriétaire) de remettre une invitation
  de manager en `pending` ; le renvoi passe par `invite-staff` (service role). Ajouter le cas au smoke.

### I2. Invitation de « manager » dans une organisation : rôle global accordé sans contrôle (trou ancien)
- La contrainte `staff_invitations_role_check` admet `manager` sans venue, la policy « Organizers manage own
  staff invitations » laisse le fondateur ou un membre `manage_team` l'écrire, la garde SQL sort à `:224`
  (`venue_id IS NULL`), et `accept-staff-invitation/index.ts:958-962` pose `user_roles(manager)` AVANT
  `org_staff` (`:964-972`), dont la contrainte refuse `manager` : l'acceptation échoue (`link_failed`) mais le
  rôle global reste.
- Scénario : n'importe quel organisateur (inscription libre) écrit une invitation `role='manager'` pour le
  videur d'un club B ; il l'accepte et garde le rôle `manager`. Avec `profiles.venue_id = B`, les policies qui
  lisent `has_role(manager) AND get_user_venue_id = venue_id` s'ouvrent (`vip_table_waitlist` lecture et
  écriture, `vip_service_moments`), plus le stockage de campagne (`has_role(manager)`).
- Correctif : dans la garde, `IF NEW.role = 'manager' AND NEW.venue_id IS NULL THEN RAISE` (ou une contrainte
  CHECK `role <> 'manager' OR venue_id IS NOT NULL`, après vérification qu'aucune ligne ne la viole) ; et dans
  `accept-staff-invitation`, refuser `isOrganizerScope && role === 'manager'` avant toute écriture. À noter
  aussi : une invitation d'organisation n'est pas revérifiée contre son émetteur à l'acceptation (`:922` ne
  couvre que le club).

### I3. La page Équipe retire encore des rôles par écriture directe (règle 3 contournée, échecs muets)
- `src/pages/OwnerStaff.tsx:572-575` (tiroir « Modifier », rôle décoché) : `user_roles.delete()` puis
  `manager_permissions.delete()`, erreurs non lues.
  - Propriétaire qui décoche « Videur » / « Vestiaire » / « Hôte VIP » : aucune policy DELETE de `user_roles`
    ne le permet (seulement `role='manager'` ou super admin) → 0 ligne, toast « Employé mis à jour ». Refus
    certain, présenté comme un succès.
  - Propriétaire qui décoche « Manager » : la policy supprime le rôle GLOBAL même si la personne est manager
    d'un autre club, ce que `delete-employee` évite (`team-removal.ts`).
  - Console Manager (bouncer décoché) et accès assisté (`trg_support_block_user_roles` lève P0403) : échec
    muet aussi.
- Correctif : un rôle décoché passe par le serveur (une action `remove_role` de `delete-employee`, même
  calcul `rolesToRemove` limité au rôle visé), ou au minimum lire l'erreur et le nombre de lignes.

### I4. `delete-employee` retire le rôle global `bouncer` d'un videur de soirée
- `supabase/functions/_shared/team-removal.ts:40-48` ne regarde que `org_staff`. Or l'acceptation d'une porte
  de soirée (`_shared/event-door-staff.ts:223`) pose aussi le rôle global `bouncer`, et `BouncerRoute` exige
  ce rôle (`RequireStaffSession allowedRoles={['bouncer']}`).
- Scénario : un videur du club A est aussi invité sur la porte d'une soirée d'un autre club. A le retire :
  plus de rôle `bouncer`, il perd l'écran de la soirée qu'il doit scanner.
- Correctif : ajouter `eventDoorActive` (lignes `event_door_staff` `accepted` dont la soirée n'est pas finie)
  aux faits de `rolesToRemove` ; garder `bouncer` dans ce cas. Vérifier `allowOrganizerDoor` avant de conclure
  que l'écran est perdu (non lu ici).

## Mineurs

- M1. `team-removal.ts:36` garde `manager` quand le profil est rattaché à un autre club (`boundElsewhere`).
  Combiné aux policies à rôle (voir I2), ce rôle laissé seul donne au videur de B l'accès VIP de B. Ne garder
  `manager` que si `otherManagerVenues > 0`, ou noter le cas (3 lignes `manager_permissions` en prod, rare).
- M2. `delete-employee/index.ts:121` : `isManagerHere` vaut vrai pour un videur rattaché ici qui est manager
  d'un AUTRE club (rôle global) : un manager de ce club se voit refuser de le retirer (`manager_cannot_remove`).
  Utiliser `!!mpHere` seul.
- M3. Un manager « Gérer le staff » peut encore créer un lien ou une invitation `manager` SANS droits
  (`GenerateOnboardingLinkButton` n'envoie aucun `config`) : la personne reçoit le rôle global `manager` sans
  ligne de droits, donc les accès « par rôle » de I2. C'est l'équivalent de l'hôte VIP qu'il peut déjà
  inviter ; à décider.
- M4. Garde SQL `staff_invitations` : `token` hors de la liste `:214-222` ; un manager peut changer le jeton
  d'une invitation du propriétaire (sans effet pratique : l'acceptation exige l'e-mail invité). À ajouter avec I1.
- M5. Garde SQL : sur un changement d'`email`, `v_prev` reste l'ancienne invitation (`:239`) : les droits du
  propriétaire sont « reportés » sur une autre adresse. L'acceptation le rattrape (revérifie contre le manager
  devenu `invited_by`), mais la garde seule ne suffit pas : `v_prev := NULL` quand l'e-mail change.
- M6. `user_roles` policy « Owners can add manager roles » (ancienne) : tout propriétaire d'un club peut
  donner le rôle global `manager` à n'importe quel compte. Hors périmètre, même effet que I2 ; à refermer.
- M7. Texte `team.err.supportSession` (3 langues) : « Yuno ne peut pas modifier l'équipe » alors que
  l'invitation du staff de porte reste permise en accès assisté. Nuancer.
- M8. `crm_team_set_role` (CRM, admin d'équipe) n'est pas borné « ne donne que ce qu'on a » (un admin nomme
  un admin) ; déjà noté dans le rapport, à décider.

## Vérifié et sain

- Colonnes réelles en prod : toutes celles citées existent (`manager_permissions` 23 `can_…` à défaut
  `false`, `staff_invitations.manager_permissions/invited_by/token/status/expires_at`, `org_members.can_*`,
  `onboarding_links.config/created_by`). Défauts à `false` : un JSON partiel ne donne rien de plus.
- Triggers existants : `manager_permissions` (`trg_crm_member_limit` BEFORE INSERT, `update_…_updated_at`),
  `org_members` (`trg_crm_member_limit`), `staff_invitations` aucun. Ordre alphabétique : la garde CRM passe
  avant, comportement inchangé ; UPSERT CRM sur ligne existante relu comme « avant ».
- Gardes SECURITY DEFINER qui lisent le JWT : ne se désactivent pas (pas de test sur `current_user`) ;
  `is_support_session()` et `auth.*` appelés en contexte propriétaire ; REVOKE des fonctions sans effet sur le
  déclenchement des triggers.
- Écrivains légitimes : service role (toutes les edge, dont `delete-account`, `accept-staff-invitation`,
  `invite-staff`), cron / migrations sans claims, GoTrue (suppression de compte) → auteur NULL, non bornés.
  Propriétaire et super admin non bornés. Seules fonctions SQL qui écrivent ces tables : `_purge_venue`
  (via `admin_purge_venue` super admin ou cron), `admin_delete_organizer`, `crm_team_remove` /
  `crm_team_set_role` (déjà refusés en assistance, rôles admin/editor/viewer), `accept_org_member_invitation`
  (refuse l'assistance). Aucune suppression de club par le propriétaire côté client.
- RLS : aucun manager n'écrit `manager_permissions` directement (policy propriétaire seule) ;
  `onboarding_links` fermé aux clients (`guard_onboarding_link_write`) ; `staff_invitations` exige exactement
  une portée (CHECK), donc pas d'invitation club + orga mêlés.
- Données en prod : 2 invitations `pending` (videur, vestiaire), émises par le propriétaire, déjà expirées ;
  aucun lien d'onboarding actif ; la revérification à l'acceptation ne révoquera aucune invitation légitime.
- Anciens bundles : `delete-employee` sans `venueId` retombe sur le club du profil ou l'unique club du
  propriétaire ; `invite-staff` garde la même forme de corps ; écritures directes du propriétaire inchangées.
- `delete-employee` : un autre club n'est pas atteignable (propriétaire ou `manager_has_permission(staff)` sur
  le club demandé, cible liée à CE club par profil ou ligne de droits) ; propriétaire et soi-même refusés ;
  manager ne retire pas un manager ; jamais le compte ; garde démo et accès assisté présentes ; effets de
  l'ancienne fonction conservés (droits, profil, PIN) plus jetons de PIN et invitations en attente.
- Accès assisté : `manager_permissions` bloqué en entier ; invitation de manager (edge, lien, SQL) refusée ;
  `org_members` scanneur seul ; `invite-org-member` scanneur seul. Écran : codes `manager_cannot_grant`,
  `manager_cannot_remove`, `support_session_forbidden` traduits (`edge.ts` + 3 langues), le tiroir cache
  « Retirer » sur un manager en Console Manager et borne les cases par `grantable`.
- Idempotence : `CREATE OR REPLACE` + `DROP TRIGGER IF EXISTS` ; REVOKE/GRANT explicites.

## Non vérifié

- Le smoke tourne probablement en rôle propriétaire de la base (RLS ignorée) : il prouve les triggers, pas la
  combinaison RLS + triggers sous `authenticated`.
- Pas joué : I1 (réouverture), I2, une acceptation réelle par l'edge après la migration, `delete-employee`
  bout en bout (cas manager externe, videur avec porte de soirée), suppression d'un club par
  `admin_purge_venue` (cascade sur `manager_permissions` sous JWT super admin), une suppression de compte par
  `delete-account` d'un manager, les écrans en accès assisté (toasts P0403).
- `RequireStaffSession allowOrganizerDoor` (couvre-t-il un videur de soirée sans rôle global ?) non lu.
- Les autres policies à `has_role(…,'manager')` hors `vip_*` et stockage (recherche par expression régulière
  seulement).

## À jouer avant d'appliquer

1. Smoke étendu, sous `SET LOCAL ROLE authenticated` : réouverture d'une invitation `accepted` du propriétaire
   par un manager (doit être refusée ou réécrire `invited_by`), invitation `manager` d'organisation (doit être
   refusée), UPSERT CRM du propriétaire au plafond, cascade `admin_purge_venue` sous claims super admin.
2. `delete-employee` sur la démo : videur avec porte de soirée, manager externe, manager qui retire un videur.
3. Tiroir « Modifier » : propriétaire qui décoche « Videur » (aujourd'hui sans effet).
