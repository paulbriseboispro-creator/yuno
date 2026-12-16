# Revue indépendante : vague 3, Réglages (R2, R3, R7, R8b, R9, assemblage)

Lecture seule, 16/12. Code lu dans l'arbre de travail (non commité) et comparé à `HEAD`. Vérifié en local :
`npx tsc -p tsconfig.app.json --noEmit` vert, `vitest` vert sur `src/components/settings/**` (31),
`supportJournal`, `consoleSkeleton`, `collabTrail` (43). Les 284 clés `t('…')` appelées par les nouveaux écrans
existent en fr / en / es. Aucun écran vu, aucune requête sur la prod.

## Verdict par lot

| Lot | Verdict |
|---|---|
| Migration du journal (`20270116100000`) | **À corriger avant application** : la fusion réécrit des lignes d'audit et peut effacer une preuve (B1). Le reste tient : ne fait jamais échouer une écriture métier, coût négligeable hors assistance, liste blanche propre. |
| `get_support_journal` + page Assistance | Bon côté droits (le titulaire ne lit que son journal). Une régression d'affichage : une demande en attente masque l'accès actif et la session en cours (I2). |
| Équipe (club + orga) | Mêmes écritures qu'avant, la RLS décide toujours. Préréglages exacts. Deux points de droits préexistants que la nouvelle page rend plus faciles (I3, I4). Compte CRM pur : la page ouvre les rôles de porte (I1). |
| Mon établissement / Mon organisation | Mêmes colonnes qu'avant (+ nom du club), légal orga par RPC, jamais d'upsert, pas de réécriture si la lecture a échoué. Points mineurs (troncature à 500, fichiers orphelins). |
| Frise de mise en ligne | Juste quand tout se lit bien ; ment en cas d'erreur de lecture (I6) ; décision sur la guest list seule (D3). |
| `short_description` | Tous les lecteurs `venues` retirés proprement (page club, colonnes publiques, Worker). Perte de texte pour les clubs qui n'avaient que l'accroche (D2). |
| Navigation | Redirections et liens corrects. `PATH_CAPABILITY` inchangé pour les rôles. Commentaire périmé. |
| Assistants IA | « Déconnecter » coupe la bonne connexion ; les autres IA et celles de l'équipe restent visibles et coupables. « Connecté » ignore l'espace (D5), cartes « Bientôt » à trancher (D4). |

## Bloquants

### B1. La fusion du journal réécrit des lignes d'audit et efface des états intermédiaires
`supabase/migrations/20270116100000_support_audit_detail.sql:259-292`

Deux modifications de la même ligne dans la même session à moins de 2 minutes deviennent une seule ligne par
`UPDATE admin_support_audit … SET detail = …, created_at = now()`. Conséquences concrètes :
- Yuno passe un billet de 12 € à 15 €, puis le remet à 12 € 90 s plus tard. Le journal ne garde qu'une ligne
  `changes: []`, `reverted: true`. Le pro ne saura jamais que le prix a été à 15 € pendant 90 s (des billets ont
  pu partir à ce prix). C'est exactement la preuve que le journal doit garder.
- `created_at` est remplacé par l'heure du dernier geste : l'heure du premier changement disparaît.
- La fenêtre glisse : la recherche porte sur `created_at > now() - 2 min` et chaque fusion remet `created_at` à
  `now()`. Une édition continue (Email Studio qui enregistre à chaque frappe sur `subject`, formulaire de soirée)
  fusionne indéfiniment dans une seule ligne, sur 30 minutes ou plus.
- Une ligne d'audit est désormais modifiable après coup par le moteur lui-même. `CLAUDE.md` interdit un trigger
  de blocage sur cette table (respecté : il n'y en a pas), mais rien n'impose de transformer une table d'audit en
  table modifiable.

Correctif proposé (au choix, le premier est le plus simple) :
1. Ne fusionner que tant que `first_at` (nouveau champ dans `detail`, posé à l'insertion) est à moins de 2 minutes,
   ne jamais toucher `created_at`, et garder `detail.steps` (nombre de gestes fusionnés) ; ne jamais fusionner
   les colonnes d'argent, de statut et de mise en vente (`price`, `base_price`, `deposit`, `minimum_spend`,
   `is_active`, `status`, `ticketing_enabled`, `manually_sold_out`, `*_sold_out`, `scheduled_at`) : elles
   s'écrivent toujours en ligne propre.
2. Ou : ne rien fusionner en base (le journal reste en insertion seule) et regrouper À LA LECTURE dans
   `get_support_journal` (mêmes session / table / ligne, moins de 2 min), en gardant chaque étape lisible
   en dépliant.
Dans les deux cas, ne jamais rendre une ligne `changes: []` sans dire quelles valeurs ont existé entre-temps.

## Importants

### I1. Compte Yuno CRM pur : « Équipe » ouvre maintenant les rôles de porte et le lien d'invitation staff
`src/components/crm/crmNav.tsx:78,90` ; `src/pages/OwnerStaff.tsx` (options `inviteRoles`, ~l.188 ; `GenerateOnboardingLinkButton` ~l.403)

Avant : le lien « Équipe » du CRM ouvrait `/owner/managers` (managers seulement). Maintenant `/owner/staff` entre
dans `CRM_PREFIXES` et la page propose videur, hôte VIP, vestiaire, le lien d'invitation et l'onglet Activité.
`CLAUDE.md` (« Le produit du compte choisit la Console ») : une page de vente ou de porte n'entre jamais dans le
CRM. `PlanGuard feature="staff_pin"` laisse passer (`SUBSCRIPTIONS_ENABLED = false`), donc rien ne l'arrête.
Pour un pro CRM : il peut inviter un videur qui n'a rien à scanner, et voit un outil qu'il n'a pas acheté.
Correctif : `useAccountProduct()` dans `OwnerStaff` ; produit `crm` ⇒ rôles = `manager` seul, pas de lien
d'invitation staff, pas d'onglet Activité, filtres réduits à Tous / Managers.

### I2. Une demande en attente masque l'accès actif et la session en cours
`src/components/settings/support/SupportAccessCard.tsx:38-70`

La carte rend `pending` en premier et s'arrête. Avant (`git show HEAD:src/pages/SupportAccessSettings.tsx`
l.205-262), l'état actif / session en cours ET son bouton « Couper l'accès » restaient affichés au-dessus de la
demande. Rien en base n'empêche un admin de créer une demande pendant qu'un accès est actif (policy
`support_grants_insert`). Pour un pro : Yuno est en train de travailler dans son compte, une nouvelle demande
arrive, et la page ne montre plus ni « Session en cours » ni le bouton pour couper. Correctif : rendre la carte
de l'accès actif ou de la session, puis, en dessous, la carte de la demande (ou un bloc « Nouvelle demande »).

### I3. « Tout sauf l'argent » inclut « gérer le staff », qui permet de redonner l'argent
`src/components/settings/team/managerRights.ts:33-67` ; `supabase/functions/invite-staff/index.ts:90-104`

Le préréglage laisse bien décochés finances, remboursements et factures (vérifié : 18 droits sur 21 visibles).
Mais il coche `can_manage_staff`, et `invite-staff` laisse un manager qui a ce droit inviter un manager avec des
`manager_permissions` arbitraires (jamais bornées aux siennes). Un manager « sans argent » peut donc s'inviter
lui-même sur une seconde adresse avec `can_view_finance` et `can_manage_refunds`. Le mécanisme est préexistant,
mais le préréglage le présente comme « sans argent » en un clic. Correctif serveur (préférable) : dans
`invite-staff`, un appelant non propriétaire ne peut accorder que des droits qu'il a lui-même, et jamais les
trois droits d'argent ; sinon retirer `can_manage_staff` du préréglage et l'écrire dans l'aide.

### I4. En accès assisté, Yuno peut donner des droits d'argent à un manager, et les invitations n'entrent pas au journal
`manager_permissions`, `staff_invitations`, `org_members` n'ont pas `block_support_session_write` (seul
`user_roles` l'a) ; `invite-staff`, `invite-org-member`, `delete-employee` n'appellent pas `isSupportSessionToken`.

- Pendant une session, l'écran Équipe permet de cocher « Finances » et « Remboursements » d'un manager existant
  (upsert accepté par la RLS du propriétaire). Le nouveau journal le note, c'est mieux qu'avant, mais l'aide
  (`console-help-articles.ts`, article `support-access`) affirme que les remboursements sont refusés « y compris
  s'accorder plus d'accès ».
- Une invitation envoyée par Yuno passe par une fonction edge en clé service : pas de `session_id`, donc le
  trigger ne l'écrit pas. Le journal promet « l'équipe » mais ne voit pas l'invitation, seulement une annulation.
Correctif : refuser en session d'assistance les droits d'argent dans `manager_permissions` / `org_members`
(trigger qui compare OLD / NEW), et poser `supportSessionFor()` dans les trois fonctions d'équipe (refus, ou ligne
`admin_support_audit` « invitation envoyée » sans e-mail, rôle seulement).

### I5. Le pro peut toujours lire la table brute du journal, avec l'identité de l'admin et les arguments de l'agent
Policy `support_audit_select` (`20260824120000:166`) : `target_user_id = auth.uid()`. `get_support_journal`
reconstruit un détail propre et cache l'admin, mais un `select * from admin_support_audit` par l'API rend
`actor_id` et, pour l'agent, `detail.why`, `detail.ref`, `args`, `result` (qui peuvent contenir des données
lues dans le compte). Préexistant, mais la migration écrit en tête « sans rien dire de l'admin » : la promesse
n'est tenue que par l'écran. Correctif : retirer la branche titulaire de la policy (lecture uniquement par la
RPC), en gardant le repli direct du front (`useSupportAccess`) seulement tant que la RPC manque.

### I6. La frise affiche des étapes « à faire » fausses quand la lecture échoue
`src/components/settings/establishment/useGoLiveSignals.ts:56-64`, `VenueEstablishment.tsx:283-292`,
`OrgEstablishment.tsx:278-287`

`error` est rendu par le hook mais jamais lu : sur une erreur, `loading` passe à faux et `hasEvent` /
`ticketingOpen` valent faux. Un club qui a des soirées voit « Créer ta première soirée ». Correctif : passer
`loading || error` (ou un état « impossible de vérifier ») à `goLiveState`, et ne rien cocher ni décocher.

## Mineurs

- `VenueEstablishment.tsx` (champ Description) : `v.slice(0, 500)`. Une description existante plus longue (écrite
  avant la limite, ou par l'API) est coupée à la première frappe, sans le dire. Avant, `maxLength` ne coupait
  pas l'existant. Correctif : `maxLength` sans `slice`, ou avertir quand l'existant dépasse.
- Images club (`uploadVenueImage`) et orga : le fichier part au stockage dès qu'il est choisi ; abandonné, il reste
  orphelin (signalé par R2). Aucune URL n'est enregistrée sans « Enregistrer » : vérifié.
- `Enregistrer` n'enregistre que la sous-page affichée ; une saisie dans l'autre sous-page reste en attente
  (la garde la signale). À dire dans le bouton ou la barre (« Profil public non enregistré »).
- `src/components/org-sidebar.tsx:296-300` : le commentaire parle encore de l'onglet « Équipe » réservé au
  fondateur et d'une règle `?tab=team` supprimée.
- Pluriels écrits par `.replace('{n}', …)` (`supj.more`, `aiv1.others`, `team.rights.count`, `team.sentDays`) :
  « 1 autres connexions ». Passer par une forme plurielle.
- Tirets cadratins réintroduits dans des textes modifiés : `ohelp.dashboardOverview.s6b` et
  `ohelp.supportAccess.s8b` (fr, en, es), snippet `support-access` de `console-help-articles.ts`.
- `get_support_journal` (l.431-436) masque une ligne `agent_write` dès qu'une ligne du trigger existe : la
  ligne masquée est la seule qui porte `confirm` (les mots du fondateur qui ont autorisé le geste). Le pro ne
  la lit pas ; pour Yuno, elle reste en table. Acceptable, à savoir.
- Console Manager (`/manager/staff`) : la RLS ne rend au manager que SA ligne de `manager_permissions`, donc les
  droits des autres managers s'affichent vides et « Enregistrer » finit en erreur RLS. Préexistant ; cacher
  « Droits » d'un autre manager quand on n'est pas propriétaire.
- Filtre « Sessions » du journal = tout ce qui n'est pas une modification (accords, lectures de l'agent, refus).
  Le nom est trop étroit (« Accès et sessions »).

## Ce qui a été vérifié et tient

- Trigger : tout ce qui lit une table ou caste est dans `BEGIN … EXCEPTION WHEN OTHERS THEN RETURN NULL`. Les
  deux tests de tête (claim `session_id`, puis `is_support_session()` en sonde indexée) sont identiques à l'ancien
  trigger, qui faisait déjà la même lecture sur chaque écriture. Les appels MCP posent `session_id = ''`, le
  service role n'en a pas : sortie immédiate. Sur `email_campaigns` (autosave) : une sonde indexée par
  enregistrement hors assistance, rien d'autre.
- Liste blanche : ni e-mail, ni téléphone, ni IBAN, ni jeton, ni QR, ni identifiant Stripe, ni WhatsApp. Un
  invité de guest list n'entre que par `status`, `entry_type`, `entry_scanned`. Le libellé d'un membre est son
  prénom (`profiles.first_name`), celui d'une invitation staff son `display_name` : données d'équipe montrées à
  son propre employeur, acceptable.
- `get_support_journal` : `target_user_id = auth.uid()`, les paramètres de portée ne servent qu'à refuser, jamais
  à élargir ; `SECURITY DEFINER`, `search_path` fixé, REVOKE PUBLIC / anon, GRANT authenticated. Les helpers sont
  REVOKE pour authenticated et appelés sous le propriétaire.
- Migration rejouable : `CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS`, noms `trg_support_log_<table>` sans
  conflit avec les triggers existants. Les gardes `block_support_session_write` sont BEFORE : une écriture
  refusée n'atteint jamais le trigger AFTER.
- Équipe club : mêmes écritures (`invite-staff`, upsert `manager_permissions` sur `user_id,venue_id`, retrait
  `user_roles` + `manager_permissions`, `delete-employee`, `owner_set_staff_title`). Managers de l'ancienne page
  (profil non rattaché au club) toujours listés (`external`), modifiables et retirables comme avant. Droits
  boissons : jamais touchés par un préréglage, conservés à l'édition (`applyPreset`, `rightsFromRow`).
- Équipe orga : membres d'équipe, permissions, renvoi et retrait réservés au fondateur (`isOwner`), comme avant ;
  prix du vestiaire fondateur seul ; le lien d'invitation est accepté pour un admin d'équipe par
  `onboarding_link_issuer_allowed`.
- Organisateur : `get_organizer_legal_identity`, UPDATE puis INSERT, aucune colonne légale écrite si la lecture
  a échoué, RNA validé, bandeau Association, alcool caché et conservé avec sa date. Club : colonnes identiques à
  l'ancienne page + `name` (seulement s'il change, `RenameConfirmDialog`, verrou 30 j traduit).
- « Publier ma page » : même écriture `is_hidden:false`, même événement PostHog, même refus en aperçu, et l'étape
  « Go live » de `useOwnerOnboarding` lit le même `is_hidden`.
- Redirections : `/owner/managers` → `?tab=team&role=manager`, `/organizer-app/profile` → `?tab=public`,
  `?tab=team|staff` traduits par `filterFromParams`, liens d'onboarding et `org-nav-user` mis à jour ; aucun lien
  restant vers les adresses supprimées (notifications, aide, collab trail).
- Assistants IA : `mcp_revoke_connection` reçoit l'id de la connexion choisie ; aucune promesse d'action
  d'aujourd'hui ne dit que l'IA crée une soirée ou met en vente (ces deux cartes sont en « Bientôt »).

## Décisions à demander au fondateur

- **D1. Fusion des lignes du journal (B1)** : regrouper à la lecture (recommandé) ou fusionner en base avec
  `first_at` et colonnes d'argent jamais fusionnées ? Recommandation : regrouper à la lecture, le journal reste
  une table où l'on n'écrit qu'en ajoutant.
- **D2. `short_description` abandonnée** : un club qui n'avait que l'accroche perd son texte sur sa page et dans
  le SEO. Recommandation : une migration unique qui copie `short_description` dans `description` quand celle-ci
  est vide, avant de mettre le front en ligne.
- **D3. Étape « Billetterie » de la frise** : un club en guest list seule ou en tables seules ne la cochera
  jamais, la frise reste affichée pour toujours. Recommandation : l'étape est faite par un billet, une liste
  publique ou un pack de table ouvert sur une soirée à venir.
- **D4. Cartes « Bientôt : Créer une soirée / Mettre en vente »** : `CLAUDE.md` (MCP) dit qu'aucun outil n'envoie,
  ne programme ni ne publie, et `set_ticketing` ne touche jamais `ticketing_enabled`. Annoncer « Mettre en vente »
  contredit cette règle. Recommandation : retirer « Mettre en vente », garder « Créer une soirée (en brouillon) »
  seulement si c'est prévu.
- **D5. « Claude : Connecté » tous espaces confondus** : un propriétaire de club qui ouvre sa Console
  Organisateur voit « Connecté » même si la connexion ne couvre que le club. Recommandation : lire `c.spaces` et
  dire « Connecté (sur Club X) » quand l'espace courant n'y est pas.
- **D6. Renommer le club depuis la Console Manager** (`/manager/venue` monte la même page) : la page le propose ;
  je n'ai pas lu de policy qui ouvre `venues.name` aux managers. Recommandation : nom en lecture seule hors
  propriétaire.
- **D7. Préréglage « Tout sauf l'argent » (I3)** : retirer « Gérer le staff » ou borner `invite-staff` côté
  serveur ? Recommandation : borner côté serveur (un appelant ne donne que les droits qu'il a, jamais l'argent).
- **D8. Équipe dans Yuno CRM (I1)** : managers seulement ? Recommandation : oui.

## Ce que je n'ai pas pu vérifier

- Aucun écran : thème clair, 375 px, tiroirs (Radix Dialog, focus piégé d'après le code), états vides et
  d'erreur, écarts visuels avec `maquettes/reglages.html` (sections lues, rendu non comparé).
- La migration n'a pas été rejouée (`scripts/demo/smoke-support-journal.sql` non lancé, consigne de lecture
  seule) : coût réel et comportement de la fusion non mesurés.
- Les policies `venues` en vigueur pour un manager (D6), et si `admin_support_grants` accepte réellement une
  demande pendant un accès actif (I2 lu dans la policy d'insertion seulement).
- Ce que `mcp_my_connections` met dans `spaces` et si une connexion couvre un seul espace ou tous (D5).
- La présence, en prod, de clubs qui n'ont que `short_description` (D2).
- `useUnsavedGuard` au changement d'onglet interne (rendu non vu).
