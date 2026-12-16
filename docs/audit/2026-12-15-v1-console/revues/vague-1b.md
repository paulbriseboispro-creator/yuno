# Revue indépendante, vague 1b (lots Xa et Xb)

Commit relu : `7ef82d32` (diff contre `4571648c`), hors `src/tickets/**`, hors textes d'aide et sources d'aide de
`supabase/functions` (édités en parallèle par un autre agent). Lecture seule, aucune suite relancée (build, eslint,
2 862 tests déclarés verts). Les rapports `rapports/Xa.md` et `rapports/Xb.md` n'ont pas servi de preuve : tout est
vérifié sur le diff et le code.

## Verdicts

| Lot | Verdict |
|-----|---------|
| Xb, briefing / appels de poste / radio | **Bon pour le front, à compléter** : un chemin d'écriture de consigne reste ouvert par l'Assistant Console (I1). |
| Xa, marque blanche / commission / liste privée / masquage admin | **Bon**, migration saine ; deux points importants de conduite (I2, I3), pas de bloquant. |

Aucun bloquant.

## Xb : briefing, appels de poste, radio

### Ce qui est vérifié et tient

- **Plus aucun chemin d'écran** pour écrire, lire ou accuser réception d'une consigne, ni pour envoyer / recevoir
  un appel de poste, ni pour la radio : `/usr/bin/grep` sur `src/` (hors `src/i18n/`, hors `types.ts` généré) de
  `staff_briefs`, `upsert_staff_brief`, `markBriefRead`, `vip_set_event_brief`, `staff_station_call`, `StationCall`,
  `staffcalls.`, `LiveRadioFeed`, `narrative`, `TeamBriefingTab`, `onBriefing`, `liveops.briefing`, `night_brief`,
  `station_call` ne rend plus qu'une ligne de test (`src/lib/__tests__/ownerAssistantWriteGuard.test.ts:22`, voir I1).
  Fichiers supprimés : `StationCallSheet.tsx`, `TeamBriefingTab.tsx`, `LiveRadioFeed.tsx`, `lib/liveops/narrative.ts`,
  `hooks/useStaffAlerts.ts`.
- **`useStaffAlerts` supprimé sans perte** : la version d'avant (`git show 4571648c:src/hooks/useStaffAlerts.ts`)
  n'avait qu'un seul appelant (`StaffNightPanel.tsx:60` d'avant) et ne réagissait qu'à deux types,
  `station_call` (l. 64) et `night_brief` (l. 75) ; tout autre insert de `staff_notifications` était ignoré.
  « Arrivée VIP », cloche et inbox passent par `useStaffNotifications.tsx`, `OwnerNotifications.tsx`,
  `LiveOpsAlerts.tsx`, et les push par le déclencheur serveur : rien de cela n'est touché par le diff.
  Les incidents de porte restent visibles côté Console dans `DoorStation` (`OwnerLiveNight.tsx:149`,
  `DoorStation.tsx:66-69`) et en tuile staff (`StaffNightPanel.tsx:115-117`, `136-138`).
- **Écrans staff cohérents** : `StaffNightPanel` est toujours monté par `Bouncer.tsx`, `Barman.tsx:989`,
  `CloakroomDashboard.tsx:492`, `vip/server/Sheets.tsx:251`. En-tête (`161-173`) sans bouton mort, tuiles inchangées,
  prise de poste de jour (`65-72`) et rituel `NightOpening` (`252-262`) intacts, « Terminer mon service » →
  `NightRecap` (`238-248`, `264-`). `NightOpening` n'a perdu que le bloc consigne. `ProHome` n'a perdu que le bloc
  consigne (ancien l. 338-350). `useStaffNightPulse` : poll de 25 s seul, type `NightPulse` sans `brief` ; le champ
  `brief` encore rendu par la RPC est simplement ignoré.
- **Canaux realtime** retirés proprement : `staff-alerts-*` (supprimé avec le hook) et `staff-briefs-*`
  (`useStaffNightPulse`, bloc `useEffect` retiré avec son `removeChannel`) ; aucun `subscribe` orphelin restant.
- **Console Club** : `OwnerStaff.tsx:118` limite `useTabParam` à `['team','activity']`, donc `?tab=briefing` retombe sur
  Équipe (règle de `useTabParam` : valeur inconnue ignorée) ; liste d'onglets à 2 colonnes ; entrée de barre latérale
  « Briefing » retirée (`app-shared.tsx`, ancienne l. 326). `OwnerLiveNight.tsx:58-61` calcule `staffFullWidth`
  (porte + VIP + bar si actif + vestiaire si affiché) : le poste Équipe prend `lg:col-span-2` quand le compte est
  impair, la grille n'a pas de trou. Bouton « Briefing » du héros retiré (`LivePulseHero.tsx`), la note de comparaison
  reste.
- **Console VIP « Ce soir »** : `TonightFeed` ne prend plus `brief`/`onSaveBrief`, `TonightBoard` ne lit plus
  `data.brief` ; lecture (`vip_tonight` rend toujours `brief?`, `types.ts:370`, optionnel) et écriture
  (`vipConsole.setEventBrief` retiré de `rpc.ts`) cohérentes.

### Important

- **I1. L'Assistant Console sait toujours écrire une consigne et la pousser au staff.**
  `supabase/functions/owner-assistant/index.ts:548` déclare l'outil `set_night_brief` (« It shows on top of every
  staff screen… with a push notification ») et `:1600-1635` écrit `staff_briefs` puis insère des
  `staff_notifications` `night_brief` pour les quatre postes, que le déclencheur de push envoie encore
  (`20270105100000_vip_service_pass3.sql:459-460`). Résultat : un patron qui demande « briefe mon équipe » à l'IA
  reçoit un succès, le staff reçoit un push « Consigne du soir », et aucun écran ne l'affiche plus. Décision de Paul :
  « On retire tout briefing ». Correctif : retirer `set_night_brief` de `TOOLS`, de `executeTool` et de
  `write-confirmation.ts:10` (et de `ownerAssistantWriteGuard.test.ts:22`), puis redéployer `owner-assistant` ;
  à faire hors des fichiers d'aide que l'autre agent édite. Vérifié par lecture des lignes citées.

### Mineur

- **M1.** `useLiveNightData` calcule toujours `feed` et garde `isPaused` alors que plus aucun écran ne les lit
  (`OwnerLiveNight.tsx:42-48` ne les destructure plus). Sans effet visible ; à élaguer quand le hook sera retouché.
- **M2.** `StaffOnboarding.tsx:306-333` : l'écran « Prêt » n'a plus de phrase d'introduction et une liste à un seul
  élément. Cohérent mais maigre ; c'est noté en commentaire, à reprendre à la passe i18n.

## Xa : marque blanche, commission, liste privée, masquage admin

### Ce qui est vérifié et tient

- **OwnerVenue** : seuls les deux interrupteurs (section « Visibilité » / `hidden_from_map`, et
  « Absorption des frais » / `absorb_yuno_fees`) et leurs états / colonnes lues sont retirés ; chaque interrupteur
  écrivait par sa propre requête `update`, aucun autre champ n'en dépendait. Le reste du `select` (l. ~251) est
  identique.
- **OrgAppProfile** : `absorb_yuno_fees` est retiré du `select`, de l'état, de l'interrupteur et du `payload`
  (`230-251`). Le profil fait UPDATE puis INSERT (`262-270`) : une colonne absente du payload n'est ni mise à NULL ni
  remise au défaut sur UPDATE ; sur INSERT elle prend le défaut de la table (false), comme avant pour un nouveau
  compte. Tous les autres champs sont toujours écrits, filtre des colonnes légales inchangé.
- **Liste privée** : page `OwnerWaitlist` supprimée ; elle lisait `launch_waitlist`
  (`git show 4571648c:src/pages/OwnerWaitlist.tsx`, l. 43), pas la liste d'attente par soirée.
  `/owner/waitlist` → `<Navigate to="/owner/ticketing" replace />` (`App.tsx:1099`), entrée de menu retirée
  (`app-shared.tsx`). `event_waitlist` (EventDetails, TicketSelection, `EventWaitlistForm`, `WaitlistSheet`) n'est pas
  touché. Plus aucune référence à `/owner/waitlist` ni `OwnerWaitlist` dans `src/`.
- **Migration `20270115100000_admin_account_discovery_hidden.sql`**, ligne à ligne :
  - l. 21-31 : table `admin_discovery_masks`, RLS activée, aucune policy, `REVOKE ALL` à PUBLIC / anon / authenticated.
    Aucun accès client.
  - l. 37-60 : `guard_admin_discovery_mask` est SECURITY DEFINER avec `search_path` fixé. Elle **ne discrimine ni sur
    `current_user` ni sur `auth.uid()`/`auth.jwt()`** : seulement sur le drapeau de transaction
    `yuno.admin_discovery_write` et l'existence d'un masque. Le DEFINER est donc légitime (et nécessaire : invoker,
    elle ne pourrait pas lire la table sans policy, et toute sauvegarde de profil organisateur lèverait 42501). Le
    drapeau n'est posable que par `set_config`, qui n'est pas exposé par PostgREST (même modèle que
    `yuno.invoice_renumber_unlock`, `yuno.night_plan_write`).
  - Elle **restaure la valeur en silence**, sans lever : un organisateur qui enregistre son profil (le payload contient
    toujours `is_public`, `OrgAppProfile.tsx:239`), `demo_live_toggle` (`20260616000000_demo_live_toggle.sql:31`, écrit
    `hidden_from_map`), le service role ou un cron ne sont jamais cassés ; sans masque, la garde ne fait rien.
    `complete_pro_signup` et la passation vitrine font des INSERT ou ne touchent pas ces colonnes : la garde, BEFORE
    UPDATE OF, ne s'y applique pas.
  - l. 63-71 : triggers `BEFORE UPDATE OF hidden_from_map` / `OF is_public` seulement. Aucun autre déclencheur du dépôt
    n'affecte `NEW.is_public` ni `NEW.hidden_from_map` (grep des migrations) : pas de conflit d'ordre.
  - l. 74-100 et 103-154 : les deux RPC commencent par `is_super_admin()` (l. 82, 111), sont SECURITY DEFINER avec
    `search_path` fixé, valident valeur, motif (≥ 4 caractères) et type de compte via `_admin_account_parts`
    (qui exige que le club / l'organisateur existe). Journal `admin_audit_log` (l. 148-150, mêmes colonnes que
    `20261218120000_admin_pros_accounts.sql:572`). Le choix `is_public` d'avant est gardé et rendu au démasquage.
  - l. 157-160 : `REVOKE … FROM PUBLIC, anon` puis `GRANT … TO authenticated` (la porte reste `is_super_admin()`).
  - **Aucune colonne ajoutée** à `organizer_profiles` ou `venues` : la règle des GRANT par colonne n'est pas concernée.
  - Horodatage : `20270115100000` est le plus récent du dépôt, absent de `main` et de toute autre branche.
    Idempotente (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS`).
- **Ce qui est masqué, exactement** : club (`hidden_from_map`) → la fiche du club sort de la liste / carte d'Explore
  (`Explore.tsx:692`) et de Welcome (`Welcome.tsx:103`), rien d'autre ne lit cette colonne (recherche, sitemap,
  page `/club`, soirées : inchangés). Organisateur (`is_public = false`) → profil `/o/` fermé par la RLS
  (`OrganizerPublicProfile.tsx:122`), recherche (`SearchOverlay.tsx:526`), sitemap et pages SEO du Worker
  (`worker/index.ts:890`, `1278`, `1561`), lien organisateur d'une co-soirée (`EventDetails.tsx:449`) ; ses soirées
  publiques restent dans Explore (le texte de la fiche le dit).
- **Front** : `discovery.tsx` utilise `ReasonDialog` et `useAdminT` du kit admin, règle pure testée
  (`discoveryRules.ts` + `__tests__/discovery.test.ts`, clés présentes en 3 langues). Avant la migration, l'appel
  `admin_account_discovery` échoue, est attrapé (`discovery.tsx:26-31`), l'état reste `null`, `discoveryAction(null)`
  rend `null` : aucun geste n'apparaît, la fiche ne casse pas. Geste caché pour un club décommissionné
  (`gestures.tsx:84`).

### Important

- **I2. Plus personne ne peut retirer la « prise en charge de la commission » d'un compte qui l'a déjà.**
  La colonne `absorb_yuno_fees` reste lue par tous les checkouts (`useAbsorbYunoFees.ts:27-39`, `Cart.tsx:168`,
  `TicketSelection.tsx:636`, `TicketCheckout.tsx`, `TableCheckout.tsx:371,601`) et le serveur ; le diff retire les deux
  seuls écrans qui l'écrivaient (OwnerVenue, OrgAppProfile) et n'ajoute aucun geste admin (seul le masquage de
  découverte en reçoit un). Un club ou organisateur qui l'avait allumée garde des frais pris en charge à vie, sans
  pouvoir l'éteindre. Correctif : vérifier en base combien de comptes ont `absorb_yuno_fees = true`, puis soit les
  remettre à false par migration (décision de Paul), soit ajouter un geste admin comme pour la découverte. Non vérifié en
  prod (lecture seule, pas de requête) : le nombre de comptes concernés reste à lire.
- **I3. Un club masqué reste visible dans la découverte par ses soirées et la recherche, alors que le geste
  s'appelle « Masquer de la découverte ».** `hidden_from_map` n'est lu que par `Explore.tsx:692` et `Welcome.tsx:103`.
  Le texte admin (`pros.ts`, `adm.pros.disc.club.hideBody`) dit bien « la carte du club sort de la liste », mais ajoute
  « ses soirées … restent ouvertes par lien », ce qui laisse croire qu'elles sortent d'Explore ; or elles y restent.
  Correctif : écrire, comme pour l'organisateur, « Ses soirées publiques restent dans Explore et la recherche ».

### Mineur

- **M3.** Organisateur masqué : l'interrupteur « Profil public » reste actif dans `OrgAppProfile.tsx:462`. S'il le
  rallume, la sauvegarde réussit, la garde remet `false` en silence, et l'écran garde « activé » jusqu'au
  rechargement. Correctif possible : relire `is_public` après la sauvegarde (le `select` de rafraîchissement
  l. ~283 ne relit que `slug`).
- **M4.** Le masque n'agit que sur UPDATE : un masque posé sur un club dont la ligne serait supprimée puis recréée ne
  suivrait pas. Hypothétique (`_admin_account_parts` exige une ligne existante, la suppression passe par la purge).

## Transverse

- Aucun test de navigation ne cite `/owner/waitlist` ni `?tab=briefing` (grep). Aucun reste de code mort dans le
  périmètre en dehors de M1. Hors périmètre attendu : rien (`src/tickets/**` relu par l'autre réviseur).
