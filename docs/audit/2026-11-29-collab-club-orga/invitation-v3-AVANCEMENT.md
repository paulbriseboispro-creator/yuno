# Invitation v3 — journal

Chantier : refaire la CRÉATION et l'INVITATION d'une soirée en collaboration club × organisateur, de « j'ajoute un
partenaire » à « il a accepté ». Rien après l'acceptation (page de la co-soirée, hub, frise : Paul le fera).
Branche : `claude/collab-invite-funnel-f58386` (son worktree), partie de `5fc3c4c4` (correctifs de l'audit).
Les autres rapports de l'audit (BILAN, audit-1 à 7, maquette v2 refusée) sont dans le même dossier du dépôt principal,
non suivis par git.
Maquette : `maquette/invitation-v3.html` (+ captures `maquette/invitation-v3-*.png`).

## 30/11 — Étape 1 : l'existant (lecture seule)

### Ce qui existe
- Formulaire de soirée : `src/components/collab/EventPartnersField.tsx` (rôles Lieu / Invité / Partenaire / Co-gestion,
  modes Co-soirée / Location / Le club pilote), puis `MoneyAgreementPicker` (Réglé entre vous / Encadré par Yuno).
  Règles pures dans `src/lib/collabInvite.ts` ; envoi dans `src/components/collab/sendPartnerInvites.ts`.
- Partenaire sur Yuno → `invite_event_cohost(principal, terms)` → à l'acceptation `respond_event_cohost_invitation`
  → `_collab_promote_principal` (rattache le club ou l'orga, pose le mode, l'accord d'argent).
- Club pas sur Yuno → edge `invite-club-collab` → page `/club-invitation` → edge `accept-club-collab-invitation`
  (crée le club, rattache la soirée, applique l'accord « entre vous » si choisi).
- Orga pas sur Yuno, club qui mène → `create_cohost_email_invite` → `/accept-cohost` (crée l'espace orga).
- Espace invité → `create_event_guest_pass` → `/h/<jeton>` (marche que ce soit un club ou une orga qui mène).

### Le modèle de Paul posé sur ce moteur
1. **« Le créateur reçoit tout »** = l'accord « réglé entre vous » existant, avec billets ET tables encaissés par le
   créateur (100/0 sur les deux). Aucun changement serveur : `principal_terms = {agreement:'external', tickets:<créateur>,
   tables:<créateur>}`. Différence avec aujourd'hui : le défaut actuel donne les tables au club ; il donnera tout au créateur.
   Le bar reste au club (pilier en pause, sans effet).
2. **« L'autre reçoit »** = le même accord avec billets et tables encaissés par le partenaire. Marche pour un partenaire en
   COMPTE COMPLET, qui doit relier Stripe : tant qu'il ne l'a pas fait, la vente en ligne reste fermée (porte « paiements
   prêts » par pilier ; les formules de table « réglées sur place » restent ouvertes). Impossible pour un ESPACE INVITÉ :
   il n'a pas de compte Stripe, Yuno ne lui verse rien. Le choix y est donc retiré (« l'argent va au créateur »).
3. **Transparence** : un partenaire principal voit déjà les montants sur les pages de la co-soirée
   (`coorg_sees_event_money` : rôle `partner`). L'espace invité les voit avec `show_revenue = true` (on le force).
   Trou connu (décision 6 du bilan) : dans les Analyses du club, une soirée qu'il ne fait qu'accueillir reste à 0 €.
   Ce trou est dans le tableau de bord, hors périmètre ; à corriger avec lui.
4. **Les deux ensembles existent déjà en base** : `collab_responsibilities` a deux domaines
   (`src/utils/collabResponsibilities.ts`, miroir de `collab_domain_holder`) :
   - `operations` = billetterie complète + tables VIP + plan + lieu, accès, horaires → **Opérations** de Paul ;
   - `design` = titre, description, affiche, genres, line-up, visibilité → **le second ensemble** (nom à choisir).
   Le créateur garde la main sur tout (le domaine limite surtout le partenaire ; pour un club créateur la base le limite
   aussi, on écrit donc `both` quand « le partenaire s'en occupe », et le côté du créateur sinon). D'où l'écran :
   « Casanova s'occupe de : Opérations / <second> », au lieu d'un tableau à trois valeurs.
5. **Ce que le serveur ne sait pas encore faire** : `_collab_promote_principal` et `accept-club-collab-invitation`
   ignorent toute répartition choisie et posent celle du mode (`both / both` en Co-soirée). Il faut que la répartition
   voyage avec l'invitation (dans `principal_terms` / `default_split_rules`) et soit appliquée à l'acceptation :
   **une migration** (`_collab_promote_principal`) et **un déploiement de fonction** (`accept-club-collab-invitation`).
   Le mode devient toujours `co_event` (les droits sont portés par la répartition, plus par le mode).

### Ce que le modèle de Paul ne couvre pas, et où le ranger (sans rien supprimer)
| Existe aujourd'hui | Proposition |
|---|---|
| Contrat Yuno (pourcentages, virement, signatures) | Retiré de la création. Reste joignable APRÈS l'acceptation, par l'avenant de la co-soirée (zone de Paul). |
| Barème sur le CA + décompte | Idem (déjà un avenant). |
| Modes « Location de salle » / « Le club pilote » | Plus proposés. Toujours `co_event` + répartition. Les soirées existantes gardent leur mode. |
| Co-organisation à 3 et plus (Partenaire / Co-gestion) | Un petit lien sous le champ : « Ajouter une autre organisation » (rôle Partenaire, comme aujourd'hui). |
| « Ce que voient tes partenaires » (Tout / Volumes) | Retiré de la création : toujours « Tout ». Reste réglable sur la page Co-organisation. |
| Contrat de l'espace invité (%, délai) | Retiré de la création (« pas de contrat »). Reste dans la carte de l'espace invité, après coup. |
| Places de guest list, porte, langue, photo de l'espace invité | Langue = celle du créateur ; porte = « les deux » ; le reste après coup dans la carte de l'espace invité. |
| Soirée privée | Pas de partenaire principal possible (règle serveur). Le bloc le dit en une ligne. |

### Non vérifié à ce stade
- Promoteurs : aucun des deux domaines ne les garde aujourd'hui (à confirmer au code avant de promettre « promoteurs »).
- Ce que voit un partenaire déjà sur Yuno à l'invitation (notification + carte « À traiter » du hub) : inchangé, hors maquette.

## 30/11 — Étape 2 : maquette
- `maquette/invitation-v3.html`, capture `maquette/invitation-v3-full.png` (Chrome headless, rendu vérifié).
- Trois questions dans le formulaire de la soirée : avec qui (Yuno, ou par e-mail : compte complet / espace invité),
  ce que le partenaire gère (cases Opérations / <second>), qui reçoit l'argent (créateur par défaut).
- Espace invité : les deux dernières questions disparaissent (il n'encaisse pas, ne gère ni billets ni tables).
- Noms proposés pour le second ensemble : Création (préférence), Promotion, Image.
- **Arrêt : en attente de la validation de Paul et de son choix de nom.** Aucun code écrit.

## 30/11 — Choix de Paul : le second ensemble s'appelle « Promotion »

## 30/11 — Étape 2 bis : le parcours dans la vraie app (consigne de Paul relayée par la session d'audit)
Paul veut le design DANS l'interface existante, pas une page à part. Prototype d'écran sur la branche, rien en base, rien poussé :
- `src/components/collab/CollabPartnerBlock.tsx` : le nouveau bloc (vrais composants de la Console).
- `src/pages/OwnerEvents.tsx` : le bloc remplace « Avec qui fais-tu cette soirée ? », « Ce que voient tes partenaires » et
  « Partage de l'argent » sur une soirée sans lieu / organisateur. La co-organisation à plusieurs reste derrière
  « Ajouter une autre organisation ». Venir de l'annuaire (`?with=`) pré-remplit le nouveau bloc.
- `src/pages/ClubInvitation.tsx` : une invitation v3 dit « Vous gérez » et « L'argent », plus de « conditions proposées ».
- Règles pures `src/lib/collabInvite.ts` (parcours v3) + `src/lib/__tests__/collabInviteV3.test.ts` (8 tests verts).
- Captures : `maquette/captures-v3/` (app locale sur la branche, comptes démo, sombre, bureau et téléphone ;
  les deux pages du partenaire avec la réponse du serveur simulée dans le navigateur, aucune invitation créée).
- Contrôles faits : types 0 erreur, lint 0 erreur sur les fichiers touchés, tests du fichier verts. Pas encore : build,
  suite complète, mode d'emploi, assistants, 3 langues des pages partenaire (textes en ligne fr/en/es déjà là).

Reste avant la mise en ligne (si Paul valide) :
1. Migration : `_collab_promote_principal` applique `principal_terms.responsibilities` (sinon les cases n'ont aucun effet).
2. Fonction `accept-club-collab-invitation` : appliquer `responsibilities` de l'invitation, et ne pas la recopier dans le
   partage (elle reste aujourd'hui dans `default_split_rules`). Puis la redéployer.
3. E-mail d'invitation du club (`invite-club-collab`) aligné sur la page (« Vous gérez / L'argent »).
4. Mode d'emploi `ohelp.*` et article des assistants.
**Arrêt : en attente de la validation visuelle de Paul.**

## 30/11 — Paul valide le parcours ; les deux pages d'invitation refaites en DA publique
« Tout est parfait, juste les deux invitations ne sont pas belles et premium avec le style Yuno. »
- `src/components/invitation/InvitationLayout.tsx` : mise en page commune (wordmark, affiche entière puis titre Space Grotesk
  géant, métadonnées mono, filet rouge, lignes « Vous gérez / L'argent », « La suite » numérotée, bouton d'affiche rouge).
  Le titre n'est jamais posé SUR l'affiche (un flyer porte son propre texte). Sans affiche : scène sombre au halo rouge.
- `ClubInvitation.tsx` et `GuestInvitePage.tsx` l'utilisent. Nouveaux mots de l'espace invité dans
  `_shared/guest-space-words.ts` (`guestSpace.invite.badge|from|rowSpace|rowAccount`, 3 langues).
- Captures 11 à 15 remplacées (avec et sans affiche, téléphone et bureau).

## 30/11 — Étape 3 : le code (go de Paul : « Oui, continue »)
Fait sur la branche, rien en ligne :
- **Migration `20261230100000_collab_invite_responsibilities.sql`** (NON appliquée) : `_collab_principal_terms` garde
  `responsibilities` (valeurs contrôlées) ; `_collab_promote_principal` l'applique à l'acceptation (sinon le préréglage du
  mode, comme avant) ; `get_cohost_email_invite` rend `role` et `principal_terms`. Les trois partent des définitions
  VIVANTES de la prod (lues le 30/11, identiques au dépôt). **Répétée sur la prod dans une transaction annulée** :
  invitation simulée sur une soirée démo d'`organizer@womber.fr` avec le club démo, acceptation → répartition
  `{design: organizer, operations: both}`, mode `co_event`, billets et tables 100 % organisateur. Vérifié ensuite que la
  prod n'a pas changé.
- **Fonction `accept-club-collab-invitation`** (NON déployée) : pose la répartition de l'invitation sur la soirée, ne la
  recopie plus dans un contrat. `deno check` OK.
- **Fonction `invite-club-collab` + `_shared/email-templates.ts`** (NON déployée) : l'e-mail d'une invitation v3 dit
  « Vous gérez / L'argent », plus de « conditions » ni de « contrat ». `deno check` OK.
- **Page `/accept-cohost`** (club → organisateur par e-mail) : même mise en page que les deux autres invitations, et
  « Vous gérez / L'argent » quand c'est l'organisateur de la soirée (capture 16).
- **Hub › Nouvelle collaboration › « Une soirée déjà créée »** (`InviteToEventStep`) : même bloc que le formulaire.
- **Mode d'emploi** (3 langues) : `ohelp.ev.collab.s3b`, `ohelp.ev.collab.s11b`, `ohelp.org.collab.s3b`,
  `ohelp.org.collab.s10b`, `ohelp.org.partners.s4b`, `ohelp.org.events.s3b`.
  **Assistant Console** : articles collaborations, « qui fait quoi » et co-organisation (`console-help-articles.ts`).
- **Contrôles** : types 0 erreur ; lint 0 erreur (335 avertissements, déjà là) ; 2 474 tests verts ; build OK.

## Mise en ligne (à faire avec le go de Paul, dans CET ordre)
1. Migration : `supabase db push --linked` (après `--dry-run` qui ne doit lister QUE `20261230100000`), puis
   `supabase db lint --linked --level error`.
2. Fonctions : `supabase functions deploy accept-club-collab-invitation invite-club-collab owner-assistant`
   (`invite-organizer-collab` aussi : elle embarque `email-templates.ts`, inchangé pour elle mais à garder aligné).
3. Le front (fusion sur main → Cloudflare). Si le front part AVANT la migration, une invitation envoyée entre-temps perd
   sa répartition (le partenaire co-gère tout, comme aujourd'hui) : rien ne casse, mais faire la base d'abord.

## Ce qui n'a PAS été essayé en vrai
- Aucune vraie invitation envoyée ni acceptée (ni e-mail, ni compte créé). La répétition SQL prouve la base ; les pages du
  partenaire ont été photographiées avec la réponse du serveur simulée.
- « Le partenaire reçoit l'argent » : jamais vu un vrai paiement encaissé par le club dans ce mode.
- Bloc « Ajouter une autre organisation » (co-organisation à plusieurs) : réutilise l'ancien champ, non rephotographié.
- Reste connu, hors parcours : aucune notification à l'organisateur quand un club accepte par e-mail (bilan, point 4).

## 30/11 — Double vérification demandée par Paul (rôles, argent) — prête, NON déployée
Paul : « on ne déploie pas encore, on le fera avec le redesign de l'espace de gestion de la soirée collab ».

**Rôles, rejoués sur la prod en transaction annulée** (fonctions de droits vivantes, en se mettant à la place de chacun) :
| Cas | Résultat |
|---|---|
| A. Orga crée, club sur Yuno, club = Opérations, argent au créateur | club rattaché ; répartition `{design: organizer, operations: both}` ; club change l'affiche → REFUSÉ (« domaine design confié à l'autre partie ») ; club change les tables → OK ; orga change les deux → OK ; billets et tables 100 % orga |
| D. Club crée, orga sur Yuno, orga = Promotion, argent au partenaire | orga rattaché ; `{design: both, operations: venue}` ; orga change l'affiche → OK ; orga change les tables → REFUSÉ ; club change les deux → OK ; billets et tables 100 % orga |
Le créateur garde toujours la main (coché = « les deux », décoché = le créateur seul).
Club par e-mail (fonction `accept-club-collab-invitation`) : rattachement + répartition + partage écrits en UNE mise à jour
(rejouée sur la prod puis annulée : `agreement external` reconnu). Avant, le partage était une 2ᵉ écriture : son échec
aurait bloqué toute vente en silence. Orga par e-mail : `accept_cohost_email_invite` → `respond_event_cohost_invitation`
→ `_collab_promote_principal`, même chemin que A/D (lu dans la prod). Espace invité : la soirée reste à son créateur,
aucun changement de droits ni d'argent.

**Argent** (lu dans `payment-split.ts`, `payout-readiness.ts`, `create-ticket-checkout`, `create-table-checkout`) :
« réglé entre vous » 100/0 ⇒ paiement DIRECT sur le seul compte Stripe de la partie choisie, billets comme tables ; la
porte « paiements prêts » n'exige que ce compte. Nouveau test `collabInviteV3Payments.test.ts` (16 cas : 2 sens × 2 choix
d'argent × billets/tables + comptes exigés). Une option de bar payée en plus pourrait faire toucher les deux parties
(vente refusée proprement) : impossible aujourd'hui, le pilier boissons est en pause.
Avant l'acceptation, la soirée est encore celle du créateur : ses ventes lui reviennent, même si l'argent doit aller au
partenaire ensuite. L'écran le dit maintenant (avertissement orange).

**Contrôles** : types 0 erreur ; lint 0 erreur ; 2 490 tests verts ; build OK ; `deno check` des 4 fonctions OK.

**À trancher par Paul (existait déjà, devient plus visible)** :
1. Par défaut l'argent va au créateur, donc à l'orga pour les TABLES, alors que le club tient les Opérations. Seul
   l'encaisseur rembourse : le club ne pourra ni annuler ni rembourser une table payée en ligne (point 2 du bilan).
2. « Le partenaire voit toutes les ventes et les revenus » est vrai sur les pages de la co-soirée et dans l'espace invité ;
   dans les Analyses, un club qui accueille voit encore 0 € (point 6 du bilan) — à régler avec le redesign du tableau de bord.
3. Aucune notification à l'organisateur quand un club accepte par e-mail (bilan, point 4).

## 30/11 — Le club qui tient les tables rembourse une table encaissée par l'orga (demande de Paul) — NON déployé
« Si le club gère les tables et demande un remboursement, que ça le fasse depuis le compte de l'orga ; si pas possible,
une notif + une demande de remboursement du montant au client pour la commande. »
- **Règle** (`_shared/sale-refund.ts`, testée : `partnerOpsRefund.test.ts`) : `partnerOpsRefundAllowed` = une TABLE,
  encaissée par l'organisateur, le club a les Opérations (`operationsHolder`, miroir de `collab_domain_holder`), et
  l'appelant rembourse pour ce club (propriétaire ou manager « Remboursements »). Les billets restent à leur encaisseur.
- **`owner-refund`** (remboursement ET annulation de table) : autorisé « pour le compte de » l'organisateur. Le
  remboursement passe sur la vente telle qu'elle a été payée, donc sur le compte Stripe de l'organisateur (même chemin,
  même verrou, même plafond qu'un remboursement fait par lui).
  - Réussi → notification `collab_refund_by_partner` à l'organisateur (montant, client, soirée).
  - Refusé par Stripe → verrou rendu, notification `collab_refund_request` (priorité haute, montant + client + soirée,
    lien vers Remboursements), et le club lit « la demande lui est envoyée » (pas une erreur rouge).
- **Écrans** : Remboursements du club = ligne « Tables encaissées par X : vous les remboursez depuis son compte Stripe,
  X est prévenu » ; annulation dans le Service VIP = message `tblg.err.refundRequested` en cas de refus. Notifications :
  catalogue + lien vers Remboursements. Mode d'emploi (`ohelp.pg.refunds.s1b`, 3 langues) et article assistant.
- Vérifié en base (transaction annulée) : le club partenaire voit bien les réservations de tables de la soirée.
- Contrôles : types 0, lint 0 erreur, 2 493 tests, build OK, `deno check owner-refund owner-assistant` OK.
- À déployer avec le reste : `owner-refund` (en plus de la liste ci-dessus).
- Pas essayé en vrai : un remboursement réel sur le compte d'un organisateur depuis le club.
