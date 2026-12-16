# R2 + R3 + R7 : Mon établissement / Mon organisation, frise de mise en ligne, Assistants IA

Maquette suivie : `maquettes/reglages.html` (sections `pub`, `legal`, `ai`). Sections `team` et `sup` non construites.
Aucune migration, aucune RPC, rien dans `supabase/functions` hors `_shared/console-help-articles.ts`, rien dans `src/crm/**` (deux imports en lecture : `CLAUDE_DIRECTORY_URL` / `CLAUDE_CONNECTORS_URL`, `AI_BRAND_PATHS`).

## À lire d'abord : risques et ce qui n'a pas été fait

1. **Renommer un club (nouveau).** Le nom du lieu est modifiable. Ce que la base fait sur `UPDATE venues.name` (lu dans les migrations, rien inventé) : `sync_venue_slug` régénère le slug et garde l'ancien dans `venue_slug_aliases` (les vieux liens `/club/<ancien>` redirigent) ; `guard_name_rename_cooldown` impose 30 jours entre deux renommages **seulement si `stripe_onboarding_complete`** (club encore en onboarding : libre). Le front applique la même prudence que l'organisateur : `RenameConfirmDialog` (aperçu ancien → nouveau lien, nom à retaper) et refus anticipé via `name_changed_at` ; l'erreur `rename_cooldown:` du serveur est traduite. Le nom n'est écrit que s'il a changé. À savoir : le nom du club alimente aussi les e-mails, le CRM (`crm_space_display_name`), le SEO ; un renommage s'y propage. Le droit UPDATE de `authenticated` sur `venues.name` n'a pas été vérifié sur la prod (aucune garde trouvée dans les migrations qui le bloque).
2. **Logo** : réglé, voir « Bannière au format client » (carré arrondi 14 px des deux côtés, comme les deux pages client).
3. **Club : logo et bannière ne s'écrivent plus d'un bouton à part.** Avant : « Enregistrer le logo », « Enregistrer la bannière », « Enregistrer la position ». Maintenant : le fichier part au stockage dès qu'on le choisit (comme l'organisateur), l'URL et le point focal partent en base au « Enregistrer » de la sous-page (garde de sortie comprise). Un fichier choisi puis abandonné reste orphelin dans `venue-assets` (même comportement que l'orga). Galeries : toujours enregistrées à chaque geste.
4. **`short_description` ne s'affiche plus nulle part** (voir la liste). Un club qui n'avait QUE l'accroche courte (sans description) perd ce texte sur sa page. La colonne reste en base, plus écrite.
5. **`worker/index.ts` modifié** (SEO de `/club/:slug`) : prend effet au prochain déploiement du Worker.
6. **Pas de vérification visuelle** : interdiction de lancer un serveur. Seuls `tsc`, `eslint` et `vitest` ont tourné (verts). Voir « À regarder à l'écran ».
7. Frise : si la lecture des soirées échoue, les étapes 2 et 3 s'affichent « à faire » (la frise et « Publier ma page » restent disponibles). Pas d'état d'erreur dédié.
8. Assistants IA : « Claude : Connecté » regarde MES connexions actives dont le nom contient « claude », tous espaces confondus (la page ne savait pas filtrer par espace avant non plus). Une connexion Claude Code apparaît sous « Autres connexions ».
9. Capture d'aide `public/help/org-organization.webp` (ancien hub) et `owner-venue.webp` / `org-profile.webp` sont périmées : non refaites (pas de serveur).
10. Les clés d'aide `ohelp.ai.*` sont aussi lues par le centre d'aide du CRM (article `ai-assistants`) : leur nouveau texte parle de « Réglages → Assistants IA » (comme l'ancien) et de Claude seul.

## Bannière au format client (retour de Paul)

« Utilise pour la bannière le vrai format qu'il y aura sur la partie client. » Valeurs LUES dans les pages client, réunies dans `fields.ts` (`CLIENT_COVER_RATIO`, `CLIENT_COVER_GRADIENT`, `CLIENT_LOGO`, `coverObjectPosition`, testés) :

| Élément | Page club `src/pages/VenuePage.tsx` | Page orga `src/pages/OrganizerPublicProfile.tsx` | Éditeur |
|---|---|---|---|
| Ratio bannière | `aspectRatio: '4/3'` (l. 728, « Hero image — full-bleed 4:3 ») | `aspectRatio: '4/3'` (l. 384) | 4 / 3 |
| Cadrage | `object-cover`, `objectPosition: x% y%` du `cover_position`, sinon `center` (l. 737-743) | `object-cover`, centre (l. 393) | même `<img>` `object-cover` + même `object-position` ; point focal glissé côté club |
| Voile | dégradé l. 754 | dégradé l. 401 (identique) | même dégradé |
| Logo | 92 px, `borderRadius: 14`, bord 3 px, `marginTop: -62`, dans `px-5` (l. 784) | mêmes valeurs (l. 416) | mêmes valeurs : **carré arrondi des deux côtés** (la page club n'est pas ronde non plus ; l'écart relevé plus haut est résolu) |

Un seul rendu : aucune des deux pages n'a de variante ordinateur (pas de `md:`/`lg:` sur le héros, `PublicPage variant="immersive"` sans largeur max) ; c'est donc le rendu téléphone, plein écran, qui est reproduit. Le nom est sous le logo, comme sur la page client.

Largeur : sous-page Profil public en grille `lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]`, colonne de gauche plafonnée à 600 px (`max-w-[600px]`, pleine largeur sous 600 px) : la bannière fait au plus 600 × 450 px. Réseaux, lien de la page et visibilité restent dans la colonne de droite. Recadreur organisateur (`ImageCropperDialog` 4:3, logo carré) et point focal club inchangés.

## Les quatre étapes de la frise (R2)

Fonction pure `goLiveState` (`src/components/settings/establishment/goLive.ts`), tests `__tests__/establishment.test.ts`.

| Étape | Faite quand | Lu où |
|---|---|---|
| Profil public | logo, bannière, ville ET description **enregistrés** non vides (`isPublicProfileComplete`). Club : `logo_url`, `cover_url`, `city`, `description` ; orga : `avatar_url`, `cover_url`, `city`, `bio` | valeurs chargées / dernières enregistrées de la page |
| Première soirée | au moins une soirée de la portée, non annulée (`cancelled_at` nul et `status ≠ cancelled`). Portée = `venueOwnEventsOr(venue)` / `orgOwnEventsOr(user)` (menée ou partenaire, hors miroirs externes, même filtre que l'onboarding) | `events` |
| Vente (ex-« Billetterie », décision de Paul du 16/12) | une soirée de la portée, non annulée, **à venir** (fin > maintenant, repli début + 8 h) a quelque chose d'ouvert : billets (`ticketing_enabled` + un `ticket_rounds` `hidden = false`), OU guest list (une part `guest_lists.is_active`), OU tables (`tables_enabled` + une `table_packs.is_active` de la soirée, ou du club si `event_id` nul). Les drapeaux « Complet » (`soldOut.ts`) ne ferment PAS l'étape | `events` + `ticket_rounds` + `guest_lists` + `table_packs` (`useGoLiveSignals`, `saleSummary`) |
| Paiements | club : RPC `venue_payments_ready` lue par la frise elle-même (la porte `useVenuePaymentsReady` laisse passer sur erreur), démo = prête ; orga : `useOrganizerStripe(user.id).canSell` + lecture du profil pour savoir si elle a abouti | `useGoLiveSignals` |

Affichage : `visible = !chargement && !décommissionné && !(en ligne && 4 étapes faites)`. En ligne = club `is_hidden = false`, orga `is_public = true` (et ligne existante). Titre : « Encore N étapes avant de publier votre page » / « Tout est prêt : publiez votre page » / « Votre page est en ligne » + « Encore N étapes avant de pouvoir vendre ». Boutons : Compléter mon profil (bascule sur la sous-page qui manque), Créer ma soirée (`…/events?new=1`), Ouvrir la vente (`…/events?edit=<soirée>`, sinon `…/events?new=1`), Relier Stripe (`/owner/billing`, `/organizer-app/payments` ; caché en Console Manager, qui n'a pas de page Paiements). « Publier ma page » (club, page cachée) : même écriture `is_hidden:false`, même `capturePosthog('venue_went_live', …)`, même toast, même refus en aperçu démo. Pas de « Retirer ma page ». Orga : visibilité = interrupteur « Profil public » existant (carte Visibilité, enregistré par « Enregistrer »).

## Avant → après (rien ne se perd)

### Club `OwnerVenue.tsx` → `VenueEstablishment`

| Avant | Après |
|---|---|
| Carte « Publier ma page » (aperçu, rappel Stripe, bouton) | Dans la frise : « Publier ma page » + « Prévisualiser… » ; le rappel Stripe devient l'étape Paiements |
| Lien de la page (bio), copier / ouvrir | Profil public › « Le lien de votre page » (désormais `/club/<slug>` au lieu de l'id) |
| Liens suivis du club (`TrackedLinksManager`) | Même composant, replié sous le lien de la page |
| Logo + « Enregistrer le logo » | Logo rond sur la bannière, écrit au « Enregistrer » |
| Bannière + point focal + « Enregistrer la position » / « Enregistrer la bannière » | Bannière en grand, glisser pour cadrer, écrite au « Enregistrer » |
| Galerie (8, cadrage) | Carte « Photos », identique, écriture immédiate |
| Ville, adresse, GPS, géocodage | Adresse et informations légales › Adresse du lieu (géocodage à l'enregistrement, GPS affiché) |
| Accroche courte (160) | **Retirée** (décision de Paul) |
| Description (500) | Profil public › Description (500) |
| Style musical (puces + champ libre) | Identique |
| Âge minimum | Identique |
| Instagram, Facebook, TikTok, X, WhatsApp (`PhoneInputWithCountry`) | Profil public › Réseaux et contact, identiques |
| Bar & menu, mode boisson offerte, bars (`DRINKS_PILLAR_LIVE`) | `VenueDrinksSettings.tsx`, déplacé tel quel, toujours caché |
| Raison sociale, SIRET, TVA, préfixe, adresse légale | Adresse et informations légales › Société / TVA et factures (aperçu `FAC-AAAA-00001`) |
| Toasts `?stripe=` / `?subscription=` | Gardés |
| Nom du lieu (lecture seule) | **Modifiable** (voir risque 1) |
| 3 boutons Enregistrer + 3 gardes | 1 bouton par sous-page + 1 garde par sous-page |

### Organisateur `OrgAppProfile.tsx` + `OrgAppOrganization.tsx` → `OrgEstablishment`

| Avant | Après |
|---|---|
| Hub : carte d'identité + « Modifier » + « Voir le profil public » | Page elle-même (hero + « Voir ma page ») |
| Hub : Profil public & vitrine | Sous-page Profil public |
| Hub : Paiements (Stripe) | Menu › Ventes › Paiements (déjà) + étape Paiements de la frise |
| Hub : Équipe & rôles | Menu › Réglages › Équipe (déjà) |
| Hub : Clubs partenaires | Menu › Collaborations (déjà ; `/partners` y redirige) |
| Hub : Factures / Remboursements | Menu › Factures (déjà) ; remboursements depuis Commandes (repli `/organizer-app/refunds` toujours routé) |
| Hub : Assistance Yuno | Menu › Réglages › Assistance Yuno (déjà) |
| Hub : e-mail + Se déconnecter | Menu du compte (`org-nav-user`, déjà) |
| Couverture 4:3 + recadreur | Bannière en grand + recadreur 4:3, inchangé |
| Avatar + recadreur carré | Logo rond sur la bannière, même recadreur |
| Nom (obligatoire, verrou 30 j, double vérification) | Identique |
| Bio | Profil public › Description |
| Ville | Adresse et informations légales › Ville (maquette) |
| Instagram, Site web | Réseaux et contact |
| Interrupteur Profil public | Carte Visibilité |
| Documents de vente d'alcool (`DRINKS_PILLAR_LIVE`) | Conservé, toujours caché, même écriture (date d'attestation) |
| Facturation : nom légal, adresse, SIRET, RNA, TVA, régime, e-mail, bandeau Association, alerte « non chargées » | Adresse et informations légales, mêmes RPC (`get_organizer_legal_identity`), même validation RNA, même refus de réécrire l'identité non lue, UPDATE puis INSERT (jamais d'upsert) |
| Galerie (désactivée sans ligne) | Identique |
| Liens suivis de la page (`ProfileTrackedLinksCard`) | Colonne de droite, identique |
| Textes en dur `t(fr,en,es)` | Clés `est.*` (3 langues) |

La sous-page légale crée la ligne si elle manque (avec le nom de Profil public ; sinon « Enregistrez d'abord un nom »). `profiles.organization_name/logo` toujours mis à jour au save du Profil public.

### Assistants IA `AiAssistantsSettings.tsx` → `src/components/settings/ai/AiAssistantsPage.tsx`

| Avant | Après |
|---|---|
| Onglets Claude / ChatGPT / Gemini / Le Chat / Claude Code + pas à pas | **Retirés** ; carte Claude seule + 3 étapes ; « ChatGPT et Gemini : bientôt » en pastille |
| Adresse MCP en avant | Repliée dans « Ajout manuel (secours) » (+ lien vers les connecteurs de Claude) |
| Bouton annuaire Claude | « Connecter Claude » (même URL `claude.ai/directory/yuno-mcp`), puis relecture `mcp_my_connections` toutes les 4 s pendant 3 min, toast quand « Connecté » |
| 8 questions d'exemple | 6 cartes de la maquette (2 en « Bientôt ») |
| Liste des IA connectées avec niveau, compteurs, dates, journal | **Retirés** (décision de Paul) ; « Déconnecter » sur la carte Claude (confirmation) ; « Autres connexions (N) » replié : autres IA à moi + IA de l'équipe, chacune « Déconnecter » |
| Historique des connexions coupées | **Retiré** |
| Contrat peut / ne peut pas + lien /ai | Remplacé par la carte « Vous gardez la main » |

## Lecteurs de `short_description` touchés

- `src/pages/VenuePage.tsx` : l'accroche sous le nom lit maintenant `descriptionExcerpt(description, 140)` (coupe au mot) ; champ `shortDescription` retiré du type.
- `src/integrations/supabase/publicColumns.ts` : colonne retirée de `PUBLIC_VENUE_COLUMNS`.
- `worker/index.ts` (SEO `/club/:slug`) : colonne retirée du select, description seule (`clean()` tronque déjà).
- `src/pages/OwnerVenue.tsx` : plus lu ni écrit.
- Non touchés, autre table : `worker/index.ts` l. 804 et `AffiliateVenueForm.tsx` lisent `affiliate_venues.short_description` (clubs externes Madrid). Aucun lecteur dans `supabase/functions`, e-mails, Explore.

## Routes, menus, redirections

- `/owner/venue`, `/manager/venue` : `VenueEstablishment` ; `?tab=public|legal` (`useTabParam`, l'URL suit l'onglet).
- `/organizer-app/organization` : `OrgEstablishment` (même `?tab=`). `/organizer-app/profile` → `Navigate` vers `/organizer-app/organization?tab=public`. `OrgAppOrganization.tsx` supprimé.
- Barres : club « Mon établissement » et orga « Mon organisation » ont deux sous-entrées (Profil public `isDefault`, Adresse et informations légales) ; l'entrée orga « Profil public » à plat est retirée. `PATH_CAPABILITY` inchangé (organization et profile = `manageOrganization`).
- Liens mis à jour : `org-nav-user` (Profil public orga), widgets / guides d'onboarding (infos légales et ville → `?tab=legal`, profil → `?tab=public`), `organizerHelpContent` (`org-profile` → `/organization?tab=public`).
- `consoleSkeleton.ts` : `organization` et `ai-assistants` en squelette `form`.
- Nom provisoire de la 2ᵉ sous-page : une seule clé, `est.tab.legal`.

## Fichiers

Créés : `src/components/settings/establishment/{fields.ts, goLive.ts, useGoLiveSignals.ts, ui.tsx, GoLiveFrise.tsx, PublicHero.tsx, PageLinkRow.tsx, VenueDrinksSettings.tsx, VenueEstablishment.tsx, OrgEstablishment.tsx, __tests__/establishment.test.ts}`, `src/components/settings/ai/{connections.ts, AiAssistantsPage.tsx}`.
Modifiés : `OwnerVenue.tsx`, `OrgAppProfile.tsx`, `AiAssistantsSettings.tsx` (enveloppes), `App.tsx`, `app-shared.tsx`, `org-sidebar.tsx`, `org-nav-user.tsx`, onboarding (3), `VenuePage.tsx`, `publicColumns.ts`, `worker/index.ts`, `consoleSkeleton.ts`, `locales/{fr,en,es}.ts` (142 clés `est.*` / `aiv1.*`), `locales/help/{fr,en,es}.ts` (`ohelp.pg.venue.*`, `ohelp.org.profile.*`, `ohelp.org.organization.*`, `ohelp.ai.*`), `ownerHelpContent.ts`, `organizerHelpContent.ts`, `_shared/console-help-articles.ts` (`publish-page` réécrit, `my-venue-settings` ajouté, `ai-assistants` réécrit, liens suivis de page). Supprimé : `OrgAppOrganization.tsx`.
À redéployer : `owner-assistant` (articles), le Worker (SEO).

Vérifications : `npx tsc -p tsconfig.app.json --noEmit` vert ; `eslint` 0 erreur ; vitest `establishment.test.ts` (19), `consoleSkeleton`, `vipNavPlacement`, `crmConsoleRedirect`, `metrics` verts.

## À regarder à l'écran

1. `/owner/venue` en sombre et clair, à 375 px : bannière + logo rond qui chevauche, nom, sous-ligne ; glisser sur la bannière déplace le point rouge et marque « modifié ».
2. Choisir un logo / une bannière : envoi, aperçu, puis « Enregistrer » ; recharger : gardé.
3. Renommer un club : fenêtre de double vérification, nouveau lien, ancien lien qui redirige.
4. `?tab=legal` : adresse → GPS mis à jour ; préfixe en capitales ; changer d'onglet avec une saisie en cours : la barre « non enregistré » nomme la bonne sous-page.
5. Frise : club caché (Publier + aperçu), club en ligne incomplet, club complet (frise absente) ; boutons des étapes ; Console Manager sans bouton Stripe.
6. `/organizer-app/profile` redirige ; `/organizer-app/organization` : Visibilité, Association (bandeau), RNA invalide, compte sans ligne (sous-page légale refuse sans nom).
7. Assistants IA : « Connecter Claude » ouvre l'annuaire, la carte passe « Connecté » ; « Déconnecter » ; « Autres connexions » pour un titulaire dont l'équipe a une IA.
8. Barres latérales : sous-entrées allumées selon `?tab`.

## Corrections après revue (revue `revues/vague-3-reglages.md`, 16/12)

Vérifié : `npx vitest run src/components/settings` 45 / 45 ; `npx eslint` sur mes fichiers 0 erreur (3 avertissements préexistants : `org-sidebar` ×2, `OrgEstablishment` exhaustive-deps) ; `npx tsc -p tsconfig.app.json --noEmit` : aucune erreur dans mes fichiers, 18 erreurs dans le lot Équipe en cours d'une autre session (`team.test.ts`, `OwnerStaff.tsx`, type `RightsLive`). Aucun écran vu.

**I6, la frise ne ment plus.** `goLiveState` prend `hasEvent`, `saleOpen`, `paymentsReady` en `boolean | null` ; `null` = lecture en échec = étape « impossible à vérifier » (pastille « ? », phrase « Impossible à vérifier pour l'instant », bouton « Réessayer »), jamais « à faire » ni « fait ». `remaining` ne compte que les étapes sûres de manquer, `unknown` les autres ; la frise reste affichée tant qu'une étape n'est pas vérifiée (titre « Certaines étapes n'ont pas pu être vérifiées »), `canSell` exige vente ET paiements prouvés. Chaque lecture échoue seule : soirées en échec ⇒ « Première soirée » et « Vente » à vérifier ; une des trois lectures de vente en échec ⇒ « Vente » à vérifier, sauf si une autre a déjà trouvé quelque chose d'ouvert. Paiements club : la frise lit `venue_payments_ready` elle-même, parce que la porte d'achat `useVenuePaymentsReady` vaut vrai pendant le chargement et sur erreur (fail-open voulu pour l'achat) : la frise disait « Stripe encaisse » sans le savoir. Paiements orga : `useOrganizerStripe` avale ses erreurs ; la frise relit `profiles.stripe_connect_charges_enabled` pour savoir si la lecture a abouti, la valeur reste celle du hook (fraîche chez Stripe). Tests à jour.

**Étape « Vente » (décision de Paul).** Voir le tableau plus haut. Règle pure `saleSummary` / `openOnEvent` (testée : guest list seule, formule du club, billet visible sur billetterie éteinte = pas en vente, soirée passée ignorée). La note dit ce qui est ouvert (« Billets en vente · Guest list ouverte · Tables ouvertes ») ou ce qui manque ; « Ouvrir la vente » ouvre la fiche de la soirée concernée (`…/events?edit=<id>`, la première qui a quelque chose d'ouvert, sinon la prochaine), ou la création si aucune soirée n'est à venir. Lectures existantes, aucune RPC. Clés `est.go.step.ticketing`, `est.go.note.ticketing.*`, `est.go.cta.ticketing` retirées, `est.go.step.sale`, `est.go.note.sale.*`, `est.go.cta.sale`, `est.go.open.*` ajoutées. Aide (`ohelp.pg.venue.s4b`, `ohelp.org.organization.s1b/s2b`, 3 langues) et article `publish-page` mis à jour.

**Description.** Plus de `slice(0, 500)` : un texte n'est jamais coupé. Au-delà de 500 le compteur passe au rouge ; si le texte a été modifié, l'enregistrement est refusé (« La description dépasse 500 caractères : raccourcissez-la pour enregistrer ») ; un texte déjà plus long en base reste intact tant qu'on n'y touche pas (`descriptionBlocksSave`, testée). Organisateur : pas de limite avant la V1, aucune ajoutée.

**Nom du club (D6).** Modifiable seulement en Console Club (`mode === 'owner'`). En Console Manager le nom est affiché en lecture seule avec « Seul le propriétaire du club peut changer son nom », il n'entre jamais dans l'écriture, quels que soient les droits du manager.

**Fichiers abandonnés au stockage.** `useOrphanUploads` (`orphanUploads.ts`, règles pures testées) retient les fichiers envoyés pendant la visite ; à chaque enregistrement il supprime les essais non retenus, et au départ de la page ceux qui n'ont jamais été enregistrés. Un fichier enregistré AVANT la visite n'est jamais supprimé (il peut servir ailleurs : bannière d'accueil de la Console, e-mails déjà partis). Organisateur : la sous-page légale qui crée la ligne retient aussi logo et bannière. Au mieux, sans bloquer : un refus du stockage laisse le fichier. Ce qui marche avec les droits existants (lus dans les migrations, pas en prod) :
- organisateur, bucket `profile-photos`, dossier `<uid>/` : suppression permise (policy « Users can delete their own profile photos »), donc nettoyé ;
- club en Console Club, bucket `venue-assets`, dossiers `logos/` et `covers/` : permis par la policy large « Owners can delete venue assets » (rôle `owner`, tout le bucket, préexistante) ;
- club en Console Manager : les policies manager exigent un premier dossier = id du club, or logo et bannière vont dans `logos/` / `covers/` : un manager sans rôle owner ne peut déjà pas les ENVOYER (préexistant, non corrigé), ni les supprimer.
Limites : fermer l'onglet ou le navigateur ne laisse pas le temps de supprimer (pas de nettoyage fiable au déchargement), le fichier reste. Aucun nettoyage côté serveur n'existe ; je n'en ai pas ajouté (pas de migration).

**« Mettre en vente » (Bientôt).** Carte gardée. Son kicker dit « Bientôt », la carte est estompée, le texte est un exemple de demande ; rien ne dit que c'est possible aujourd'hui. L'aide (`ohelp.ai.s1b`) et l'article `ai-assistants` disent « ne met jamais en vente ». Rien changé.

**« Connecté » par espace (D5).** `mcp_my_connections` rend `spaces: [{key, name}]` par connexion (`20261016160000_crm_scenario_mcp.sql`, clés `venue:<id>` / `org:<uuid>`). « Connecté » porte maintenant sur l'espace ouvert (`aiSpaceKey`, lu dans `useVenueContext`, organisation d'un membre d'équipe comprise) ; une connexion Claude qui ne couvre qu'un autre espace s'affiche « Connecté sur <espace> » avec « Connecter Claude » toujours proposé (testé). Aide `ohelp.ai.s8b` et article `ai-assistants` mis à jour.

**Mineurs.** Pluriel « Autres connexions (1) » → `aiv1.othersOne` (les pluriels `supj.more`, `team.*` sont déjà passés en formes plurielles par leurs lots). Tirets cadratins retirés de `ohelp.dashboardOverview.s6b` (et sa ligne « Équipe : Dessous : » réécrite), `ohelp.supportAccess.s8b`, `ohelp.ai.s5b`, `ohelp.org.profile.s4b/s6b` (3 langues) et de l'article `support-access`. « Logo rond » corrigé en « carré arrondi » dans l'aide et l'article `my-venue-settings` (format réel de la page client). Commentaire de `org-sidebar.tsx` sur l'ancien onglet « Équipe » réécrit.

À regarder à l'écran en plus : couper le réseau sur Mon établissement (étapes « ? » + Réessayer) ; un club en guest list seule (étape Vente cochée « Guest list ouverte ») ; description existante > 500 en base ; `/manager/venue` (nom en lecture seule) ; Assistants IA d'un titulaire club + orga connecté sur un seul des deux espaces.
