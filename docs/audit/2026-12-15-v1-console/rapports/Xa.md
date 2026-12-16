# Xa — R6 (marque blanche, commission), R4 (inventaire), E3 (Liste privée), masquage par le super admin

Aucune migration appliquée, aucune requête sur la base, aucun changement git. ESLint sur les fichiers touchés : 0 erreur (warnings `exhaustive-deps` déjà présents, plus un `only-export-components` sur `src/admin/pros/discovery.tsx`, qui exporte un hook et un composant comme `gestures.tsx`). Vitest `src/admin/pros/__tests__/discovery.test.ts` : 3/3.

## 1. Ce qui a été retiré (Console des pros)

### `src/pages/OwnerVenue.tsx` (lignes avant modification)
- 760-781 : groupe « 4. Visibilité » entier (`GroupHeader` `owner.sectionVisibility` + carte « Mode marque blanche » `owner.hiddenFromMapTitle`, écriture `venues.hidden_from_map`). Le groupe ne contenait que cette carte : en-tête retiré aussi.
- 810-827 : carte « Prendre en charge la commission Yuno » (`owner.absorbFeesTitle`, écriture `venues.absorb_yuno_fees`).
- État `hiddenFromMap` / `absorbFees` (217, 233), leurs `set…` au chargement (270, 280), les deux colonnes retirées de la lecture (253).
- Icônes lucide devenues inutiles : `EyeOff`, `Receipt`.

### `src/pages/organizer-app/OrgAppProfile.tsx`
- 469-478 : carte « Prendre en charge la commission Yuno » (`organizer_profiles.absorb_yuno_fees`).
- Le champ sort aussi du type `OrgProfile` (44), du défaut (89), de la lecture (101), du chargement (129) et de l'écriture (`payload`, 250) : l'enregistrement du profil n'écrit plus jamais la colonne, la valeur stockée reste.
- L'interrupteur « Profil public » (`is_public`) reste au pro (non demandé) ; voir § 2 pour le masque de Yuno qui le verrouille.

Lecteurs intacts : checkouts, `fees.ts`, Explore (`src/pages/Explore.tsx:692`), Welcome (`src/pages/Welcome.tsx:103`), `src/lib/explore/catalog.ts` lisent toujours les valeurs stockées. Fait de la prod (compte du pilote) : seuls ZZG et le club démo « Yuno » ont `hidden_from_map = true`, personne n'a `absorb_yuno_fees` : aucune remise à zéro.

### E3 — Liste privée du club
- `src/pages/OwnerWaitlist.tsx` : fichier supprimé (lisait `launch_waitlist`, vide pour un club depuis mai).
- `src/App.tsx` : import paresseux `OwnerWaitlist` (144) retiré ; route `/owner/waitlist` (≈1100) = `<Navigate to="/owner/ticketing" replace />`.
- `src/components/app-shared.tsx` : sous-entrée « Liste privée » de Billetterie (166) retirée, import `ListChecksIcon` retiré.
- Non touchés, comme demandé : la liste d'attente de l'admin (`launch_waitlist`, Yuno Links, Maintenance), la vente privée / prévente par soirée (`event_waitlist`, `EventRegistrationsViewer`, modes de vente), les routes publiques `/…/waitlist` des soirées (`App.tsx` 732, 792).

### Demande de l'agent « Briefing »
- `src/components/app-shared.tsx:326` : sous-entrée Staff `?tab=briefing` retirée. Restent Équipe (défaut), Activité, Managers. `MegaphoneIcon` reste utilisé ailleurs dans le fichier.
- `src/components/org-sidebar.tsx` : rien à changer pour ce lot.

## 2. Masquer un club ou un organisateur : ce qui existait, ce qui est ajouté

### Les drapeaux, précisément
| Drapeau | Effet | Qui le change |
|---|---|---|
| `venues.is_hidden` | Club ENTIER hors ligne : page du club, soirées, achat refusés au public (« Event not found ») ; exclu d'Explore (`catalog.ts:107`). C'est l'état « pas encore en ligne ». | Super admin : fiche du pro › « Masquer le club » (`admin_account_set_flag`, flag `hidden`, motif, journal). **Le pro peut le défaire** : la carte « Publier ma page » d'`OwnerVenue` (≈472-480) remet `is_hidden = false`. |
| `venues.hidden_from_map` | Discret : la carte du club sort de la liste / carte d'Explore (`Explore.tsx:692`) et de Welcome (`Welcome.tsx:103`). Page, soirées, ventes restent ouvertes par lien. Ses soirées publiques découvrables restent dans le fil d'Explore (le fil filtre `is_discoverable`, pas le club). | Avant ce lot : le pro seul (interrupteur « Mode marque blanche »). Aucun geste admin. |
| `organizer_profiles.is_public` | Profil `/o/` (RLS), recherche (`SearchOverlay.tsx:526`), mentions partenaire (`EventDetails.tsx:449`), carte de zone. Ne retire PAS ses soirées d'Explore. | Le pro (« Profil public » dans `OrgAppProfile`). Aucun geste admin. |
| `events.discovery_status = 'rejected'` | Une soirée d'organisateur hors d'Explore, durable (le pro ne la remet pas en la retouchant). | Super admin : Clients › Soirées › « Dépublier » (`admin_set_event_published`), soirée par soirée. |

Conclusion : il existait un geste admin pour mettre un club hors ligne (`is_hidden`, réversible par le pro), mais AUCUN pour le retirer seulement de la découverte (`hidden_from_map`), et aucun pour un organisateur.

### Ajouté
- Fiche du pro (`/admin/pros/venue:<id>` ou `org:<uuid>`), menu « Autres gestes » : **« Masquer de la découverte »** / **« Remettre dans la découverte »** (club et organisateur, pas une agence, pas un club décommissionné). Fenêtre `ReasonDialog`, motif obligatoire.
  - `src/admin/pros/discovery.tsx` (hook `useAccountDiscovery`, `DiscoveryDialog`), `src/admin/pros/discoveryRules.ts` (règle pure `discoveryAction`), branché dans `src/admin/pros/gestures.tsx`.
  - Textes `adm.pros.disc.{club,org}.{hide,hideBody,show,showBody}` dans `src/i18n/locales/admin/modules/pros.ts` (EN/FR/ES).
  - Test `src/admin/pros/__tests__/discovery.test.ts`.
  - Si la migration n'est pas encore appliquée, la lecture échoue en silence et le geste n'apparaît pas (rien ne casse).
- Utilisation par le fondateur : Pros › ouvrir la fiche › « ⋯ » › « Masquer de la découverte » › motif › confirmer. Pour un organisateur, retirer ensuite ses soirées publiques une par une dans Clients › Soirées › « Dépublier » (le texte de la fenêtre le dit).

### Migration `supabase/migrations/20270115100000_admin_account_discovery_hidden.sql` — **NON APPLIQUÉE**
- Table `admin_discovery_masks` (`scope_key` PK `venue:<id>` | `org:<uuid>`, `hidden_at`, `hidden_by`, `reason`, `previous_public`) ; RLS activée sans policy ; `REVOKE ALL` de PUBLIC, anon, authenticated.
- Garde `guard_admin_discovery_mask()` (SECURITY DEFINER, lit la table sans policy ; ne discrimine ni sur `current_user` ni sur le rôle) : déclencheurs `trg_guard_admin_discovery_mask` `BEFORE UPDATE OF hidden_from_map ON venues` et `BEFORE UPDATE OF is_public ON organizer_profiles`. Si un masque existe et que l'écriture ne vient pas de la RPC admin (drapeau de transaction `yuno.admin_discovery_write`), la valeur est rétablie : un organisateur qui enregistre son profil, ou un ancien bundle du club, ne lève pas le masque. REVOKE de la fonction pour PUBLIC, anon, authenticated.
- `admin_account_discovery(p_key)` (STABLE, SECURITY DEFINER, `is_super_admin()`) : `{supported, kind, hidden, masked_by_admin, hidden_at, reason}` (club : `hidden_from_map` ; organisateur : `NOT is_public`).
- `admin_set_account_discovery_hidden(p_key, p_hidden, p_reason)` (SECURITY DEFINER) : `is_super_admin()`, motif ≥ 4 caractères, club ou organisateur seulement (`unsupported` sinon). Club : `hidden_from_map = p_hidden`. Organisateur : masquer = `is_public = false` en gardant son choix d'avant dans `previous_public` ; démasquer = ce choix rendu (sinon `true`). Masque posé (upsert) ou retiré. Ligne `admin_audit_log` action `pro_account_discovery_hidden`, `entity_type 'pro_account'`, metadata `{value, before, reason}`. Rend l'état relu.
- `REVOKE ALL … FROM PUBLIC, anon` puis `GRANT EXECUTE … TO authenticated` pour les deux RPC.
- ZZG et le club démo gardent `hidden_from_map = true`, sans ligne de masque : la fiche propose « Remettre dans la découverte » ; « Masquer » posera alors aussi le verrou.

## 3. Inventaire restant (R4)

### « Mon établissement » (`/owner/venue`), dans l'ordre
1. Carte « Publier ma page » (`owner.publishTitle`), seulement si le club est `is_hidden`.
2. **Apparence** : lien bio Insta/TikTok (`tlink.bioTitle`), lien de la page club (`tlink.venueTitle`), logo rond, bannière, galerie.
3. **Profil** : infos du lieu (`owner.venueInfo`).
4. **Réseaux sociaux**.
5. (Bar & carte, boisson offerte, bars : masqués, pilier boissons en pause.)
6. **Informations légales**.
Plus de groupe Visibilité ni de carte commission.

### Profil public organisateur (`/organizer-app/profile`)
Carte unique : bannière, logo + nom (+ URL publique), bio, ville, Instagram / site, « Profil public » (interrupteur), (documents de vente d'alcool masqués, pilier en pause), Informations de facturation. Puis Galerie et Liens suivis de la page.

## 4. Mentions pour la passe d'aide (non modifiées)
- `src/i18n/locales/help/fr.ts:2086` (`ohelp.pg.venue.s3b`) : décrit « Mode marque blanche » ; mêmes clés en `en.ts` / `es.ts`.
- `src/i18n/locales/help/fr.ts:1654` (`ohelp.org.profile.s4b`) : « Prendre en charge la commission Yuno » ; aussi `ohelp.org.profile.s2b` (1650) qui liste la carte ; en/es idem.
- `src/i18n/locales/help/fr.ts:2193` et 2179-2185 (`ohelp.waitlistMgmt.*`, « Liste privée et prévente ») : parle de la vente privée PAR SOIRÉE (fonction gardée) ; vérifier qu'aucune phrase n'envoie vers la page club retirée. Article `waitlist-management` dans `src/data/ownerHelpContent.ts:693-704`, mot-clé « liste privée » (699).
- `src/i18n/locales/help/fr.ts:72` (`ohelp.dashboardOverview.s6b`) : la barre « Staff — Dessous : Équipe…, Br(iefing) » ; et `2056` (`ohelp.pg.staff.s5b`), onglet Briefing (lot de l'agent Briefing).
- `supabase/functions/_shared/console-help-articles.ts:385-390` : article `waitlist` (« Liste d'attente », `path: "/owner/waitlist"`), décrit une liste d'attente de soirée complète ; chemin désormais redirigé vers la Billetterie. Redéployer `owner-assistant` après correction.
- `owner-assistant` : aucun outil ne lit ni n'écrit `hidden_from_map`, `absorb_yuno_fees` ou la Liste privée (les `fee_absorbed` lus sont ceux des tables VIP, autre chose). `yuno-assistant` : aucune mention.
- Clés i18n devenues inutilisées (laissées) : `owner.sectionVisibility(Desc)`, `owner.hiddenFromMapTitle/Description`, `owner.venueHidden/venueVisible`, `owner.absorbFeesTitle/Description/On/Off`, `waitlist.*` de la page club, `ownerteam.tabBriefing` (si l'agent Briefing ne l'utilise plus).
