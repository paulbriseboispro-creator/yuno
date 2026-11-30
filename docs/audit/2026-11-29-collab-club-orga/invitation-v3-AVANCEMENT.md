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
