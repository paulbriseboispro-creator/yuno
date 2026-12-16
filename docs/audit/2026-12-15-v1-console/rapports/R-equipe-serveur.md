# R-équipe-serveur : droits de l'équipe côté serveur (I3, I4, retrait d'un membre)

Décisions de Paul du 16/12 : « ferme le problème » (I3), « interdis-le » (I4), « corrige » (`delete-employee`).
Rien n'est appliqué ni déployé. Lecture seule de la prod (définitions, policies, triggers).

## Résumé

1. Un manager ne donne plus jamais un droit qu'il n'a pas : garde SQL sur `manager_permissions` ET sur `staff_invitations`, même règle dans `invite-staff` et dans les liens d'onboarding, revérifiée à l'acceptation.
2. Deux trous de plus trouvés et fermés : un manager pouvait écrire directement (RLS) une invitation de manager avec `invited_by` = le propriétaire ; et le JSON de droits d'une invitation / d'un lien était étalé dans l'upsert de `manager_permissions` après `venue_id` (une clé `venue_id` dans le JSON visait un autre club).
3. Accès assisté : `manager_permissions` bloqué en entier ; invitation de manager ni créée ni modifiée (la fermer reste permis) ; `org_members` : scanneur seulement. Mêmes refus dans `invite-staff`, `invite-org-member`, `delete-employee`, création de lien manager.
4. `delete-employee` : tout rôle de staff retirable (hôte VIP et vestiaire compris), appelant = propriétaire ou manager « Gérer le staff » ; un manager ne retire ni un manager, ni lui-même ; ce club seulement, jamais le compte.
5. Vérifié : `deno-check-edge.py` 4/4 OK, `eslint` 0 problème, vitest 13/13. Smoke écrit, NON lancé (à rejouer par le pilote).
6. À redéployer ensemble après la migration : `invite-staff`, `accept-staff-invitation`, `delete-employee`, `invite-org-member`.

## Ce qui était ouvert (état avant)

- `supabase/functions/invite-staff/index.ts:90-104` : un manager avec `can_manage_staff` passe la porte, puis `:207` recopie `manager_permissions` du corps tel quel (droits arbitraires, finances comprises, et clés non-droits).
- RLS `staff_invitations` (policy « Owners manage venue staff invitations ») : un manager « staff » écrit directement une invitation, `manager_permissions` et `invited_by` libres.
- `accept-staff-invitation/index.ts` (ancien) `:930-935` et `:341-346` : `{ user_id, venue_id, ...json }` — le JSON écrase `venue_id` ; aucune revérification de l'émetteur d'une invitation (seuls les liens avaient `linkIssuerAllowed`). `handleCreateOnboardingLink` `:154-169` : un manager crée un lien `manager` avec n'importe quels droits.
- `manager_permissions` : seule la RLS du propriétaire ; aucune garde d'accès assisté (constat I4). `org_members` : aucune garde d'accès assisté.
- `invite-staff`, `invite-org-member`, `delete-employee` : pas de `isSupportSessionToken`.
- `delete-employee/index.ts:69-83` : propriétaire seulement (rôle global + `.single()` sur ses clubs) ; `:133-147` et `:151-156` : barman / videur / manager seulement (hôte VIP, vestiaire impossibles à retirer) ; rôles globaux supprimés sans regarder s'ils servent ailleurs (une organisation, un autre club).
- Invitation fermée rouverte par `invite-staff` (`:219-230` ancien) : gardait les `manager_permissions` de l'ancienne invitation si la nouvelle n'en portait pas.

## Ce qui est fermé, et comment

**Migration `supabase/migrations/20270117120000_team_rights_guards.sql`** (idempotente : `CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS`) :
- `guard_manager_rights_grant` (BEFORE INSERT/UPDATE/DELETE sur `manager_permissions`) : si l'auteur est un utilisateur connecté (claim `role = authenticated`) non propriétaire et non super admin → il doit avoir « Gérer le staff » sur ce club, chaque `can_…` qui passe à vrai doit être vrai sur SA ligne, jamais sa propre ligne, aucune suppression. UPSERT : la ligne existante sert d'« avant ». Générique sur toute colonne `can_…` (un droit ajouté demain est couvert).
- `guard_staff_invitation_rights` (BEFORE INSERT/UPDATE/DELETE sur `staff_invitations`) : `invited_by` forcé à l'auteur réel dès que le contenu change, droits réduits aux `can_…` booléens, même borne, pas d'auto-invitation ; en assistance, une invitation de manager ne se crée / modifie / supprime pas (statut fermé seulement).
- `trg_support_block_manager_permissions` → `block_support_session_write` existant.
- `guard_org_member_support` : en assistance, seul un scanneur (sans droit `can_…`) s'insère, se modifie, se retire.
- Les gardes lisent le JWT (comme les gardes d'accès assisté), donc SECURITY DEFINER sans se désactiver ; service role, migrations, crons exemptés ; échappatoire `SET LOCAL yuno.team_rights_internal = 'on'`. REVOKE de toutes les fonctions pour PUBLIC / anon / authenticated, aides GRANT service_role.
- Gardes CRM (`crm_guard_member_limit`) non touchées ; les triggers AFTER `trg_support_log_*` de `20270116100000` non plus.

**Code partagé** : `_shared/team-rights.ts` (`sanitizeManagerRights`, `newlyGrantedRights`, `forbiddenGrants` purs ; `checkManagerGrant` en base) et `_shared/team-removal.ts` (`rolesToRemove`, pur). Tests : `src/lib/__tests__/teamRights.test.ts`.

**Edge** :
- `invite-staff` : droits nettoyés ; refus `manager_cannot_grant` (403, `rights`, `reason` = `self` | `rights` | `not_manager`) avant toute invitation ; refus `support_session_forbidden` pour une invitation de manager en assistance (le staff de porte passe) ; une invitation rouverte repart avec les droits d'aujourd'hui seulement.
- `accept-staff-invitation` : création d'un lien `manager` bornée et refusée en assistance ; à l'utilisation du lien, droits revérifiés contre `created_by` ; à l'acceptation d'une invitation de club, émetteur revérifié (`linkIssuerAllowed`) et droits revérifiés contre `invited_by` (le compte accepté ne compte pas ses propres droits) — sinon invitation passée `revoked`, 403 `manager_cannot_grant`. Upserts : `{...droitsNettoyés, user_id, venue_id}`.
- `invite-org-member` : en assistance, `scanner` seulement (création et renvoi), sinon 403 `support_session_forbidden`.
- `delete-employee` : réécrit (règles en tête du fichier). Club = `venueId` du corps (facultatif), sinon celui du profil, sinon l'unique club de l'appelant. Retire : `manager_permissions` de ce club ; rattachement `profiles.venue_id` + PIN + `is_click_collect_manager` + jetons de PIN non utilisés seulement si le profil pointe sur ce club ; invitations `pending` de ce club pour son e-mail (`revoked`) ; rôles globaux par `rolesToRemove` (manager gardé s'il a des droits dans un autre club ou un profil rattaché ailleurs ; rôle de porte gardé s'il sert un poste `org_staff` accepté ; rien sur un profil rattaché à un autre club). Garde `demoPreviewGuard` ; refus total en assistance.

## Ce qui reste ouvert

- **Smoke non lancé** : `node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-team-rights.sql 20270117120000_team_rights_guards.sql` (étapes a à f ; un seul test lourd à la fois sur la prod).
- **Écran** (autre agent) : la Console Manager ne propose plus « Retirer » ; avec ce correctif elle peut le rouvrir pour le staff de porte. Le retrait d'un manager « externe » (`OwnerStaff.tsx` `remove()`) écrit encore `manager_permissions` puis supprime le rôle GLOBAL `manager` directement : à remplacer par `delete-employee` avec `venueId` (qui garde le rôle s'il sert ailleurs). En assistance, les écritures directes de la page Équipe sur `manager_permissions` / `org_members` lèveront `support_session_forbidden` (message PostgREST, ERRCODE P0403).
- Invitations de manager en attente déjà émises par un manager avec trop de droits : refusées et révoquées à l'acceptation (pas de nettoyage préalable).
- Organisations : la borne « ne donne que ce qu'on a » n'est posée que pour les managers de club. Côté orga, seul le fondateur écrit `org_members` par la RLS ; `crm_team_set_role` (Yuno CRM, admin d'équipe) n'est pas borné ici — hors périmètre (`src/crm`), à décider.
- Aide (`console-help-articles.ts`, article `support-access`) : la phrase « y compris s'accorder plus d'accès » devient vraie ; aucun texte touché ici.
- Les invitations envoyées par Yuno en assistance (staff de porte) n'entrent toujours pas au journal (`admin_support_audit`) : edge en clé service, pas de `session_id`. Non traité.

## À redéployer (après la migration, ensemble)

`invite-staff`, `accept-staff-invitation`, `delete-employee`, `invite-org-member` (toutes embarquent `_shared/team-rights.ts`).

## Codes d'erreur que l'écran doit traduire

| Code | Où | Sens |
|---|---|---|
| `manager_cannot_grant` | `invite-staff`, création / utilisation d'un lien, acceptation, SQL (`manager_permissions`, `staff_invitations`, DETAIL = droits ou `self` / `not_manager` / `scope`) | Un manager donne un droit qu'il n'a pas, se touche lui-même, ou l'émetteur n'a plus ces droits |
| `manager_cannot_remove` | `delete-employee`, SQL (DELETE sur `manager_permissions`) | Un manager retire un manager / lui-même, ou on vise le propriétaire |
| `support_session_forbidden` | `invite-staff` (manager), lien manager, `invite-org-member` (hors scanneur), `delete-employee`, SQL (P0403) | Interdit en accès assisté |

## Corrections après revue de sécurité

Revue : `revues/vague-3-equipe-serveur.md`. Rien n'est appliqué ni déployé. Après correction, `deno-check-edge.py` passe 4/4, vitest 17/17 et eslint 0 problème ; le smoke n'est toujours PAS lancé.

- **I1 + M4 + M5 (migration, `guard_staff_invitation_rights`)** : seule une écriture qui ne fait que FERMER l'invitation (statut ≠ pending, rien d'autre ne change parmi rôle, e-mail, portée, droits, émetteur, jeton, échéance) échappe à la garde. Toute autre écriture d'un auteur connecté est traitée comme une nouvelle invitation : `invited_by` devient l'auteur, et les droits sont comparés à ceux de l'auteur seul, jamais à ceux de l'ancienne ligne. Un manager ne rouvre pas une invitation de manager fermée (`manager_cannot_grant`, DETAIL `reopen`) : il en envoie une nouvelle. Le jeton et l'échéance sont surveillés.
- **I2** : refus de `role = 'manager'` sans club : la garde lève `manager_requires_club`, et deux contraintes CHECK NOT VALID couvrent tout écrivain (`staff_invitations_manager_needs_venue`, `onboarding_links_manager_needs_venue` ; aucune ligne en défaut au 16/12). `accept-staff-invitation` refuse et révoque une invitation de manager d'organisation avant toute écriture, et refuse un lien de manager sans club. Les écritures se font dans cet ordre : portée (poste d'organisation, ou rattachement au club puis droits), rôle global EN DERNIER. Erreurs lues ; à l'acceptation d'une invitation, une étape qui échoue défait les précédentes (rattachement remis, droits remis ou supprimés, poste d'organisation supprimé s'il est neuf).
- **I4** : `planRoleRemoval` garde `bouncer` tant qu'une porte de soirée acceptée (`event_door_staff`) n'est pas finie (fin, sinon début + 8 h, plus 6 h de marge). Il garde aussi un rôle porté par un poste `org_staff` accepté. `allowOrganizerDoor` (RequireStaffSession) lu : l'écran du videur s'ouvre aussi par la raison `event_door` de `get_my_pro_access`, donc l'écran n'était pas perdu. On garde quand même le rôle, puisqu'un rôle global ne part que si plus rien ne le porte.
- **M1 / M2 / M3** : le rôle `manager` n'est gardé que s'il existe des droits de manager sur un autre club. `isManagerHere` n'est vrai que s'il existe une ligne de droits sur CE club. Un manager non propriétaire n'invite un manager (invitation, lien, SQL) qu'avec AU MOINS un droit, et seulement des droits qu'il a (raison `empty` sinon). La revérification à l'acceptation applique la même règle.
- **Garde `manager_permissions`** : une suppression en cascade (club ou compte déjà supprimé dans la même instruction) n'est jamais bloquée.
- **Retrait rôle par rôle (`delete-employee`)**, nouveau paramètre :
  ```ts
  // corps JSON
  { employeeId: string; venueId?: string; roles?: Array<'barman' | 'bouncer' | 'cloakroom' | 'vip_host' | 'manager'> }
  // roles absent ou null : retrait complet ; tableau vide ou valeur inconnue : 400 { code: 'invalid_roles' }
  // réponse 200 :
  { success: true, removed_roles: StaffRole[], removed_global_roles: StaffRole[],
    kept_elsewhere: StaffRole[], left_club: boolean }
  ```
  Mêmes règles d'appelant que le retrait complet. Un manager « Gérer le staff » retire des rôles de porte, mais jamais à quelqu'un qui est manager de ce club. Seul le propriétaire retire le rôle `manager`, sinon `manager_cannot_remove`. Le rattachement au club (avec PIN et jetons) ne tombe que s'il ne reste plus aucun rôle à la personne dans ce club. Seules les invitations en attente de ces rôles sont révoquées.
  **Limite du modèle** : `user_roles` n'a pas de club. Si un rôle demandé est encore porté ailleurs (`kept_elsewhere`) ET que la personne garde un autre rôle ici, le rôle vaut encore dans ce club, et l'écran doit le dire.
- **Smoke étendu** : les étapes a à f restent (gardes jouées en propriétaire de la base). S'y ajoutent, sous `SET LOCAL ROLE authenticated` + claims :
  - a'/f' : manager connecté ;
  - g : réouverture, nouveau jeton, porte rouverte, fermeture ;
  - h : manager d'organisation ;
  - i : UPSERT du propriétaire ;
  - d' : propriétaire en accès assisté ;
  - j : cascade de suppression d'un club de test sous le JWT d'un manager borné (en propriétaire de la base, puisque la RLS empêche un manager de supprimer un club).
- **Restes** :
  - M6 (policy ancienne « Owners can add manager roles ») et M8 (`crm_team_set_role`) ne sont pas touchés, comme demandé ;
  - M7 (texte de l'écran) relève de l'écran ;
  - I3 (décocher un rôle par écriture directe) : le serveur est prêt avec `roles`, il reste à brancher l'écran ;
  - une invitation d'organisation n'est toujours pas revérifiée contre son émetteur à l'acceptation.
- **Codes d'erreur en plus** : `manager_requires_club`, `invalid_roles` ; DETAIL `reopen` et `empty` sous `manager_cannot_grant`.
