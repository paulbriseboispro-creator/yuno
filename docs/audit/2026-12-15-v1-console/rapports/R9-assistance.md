# R9 · Assistance Yuno : pleine largeur, et un journal qui dit vraiment ce qui a changé

Maquette : `maquettes/reglages.html#sup`. Accord de Paul pour la migration (16/12).
Rien n'est appliqué en prod, rien n'est commité.

## Risques, à lire d'abord

1. **Coût du trigger hors assistance : quasi nul, mais il s'ajoute à des tables chaudes.** Le trigger est
   désormais posé sur `email_campaigns` (mise à jour à chaque tranche d'envoi par le worker), `ticket_rounds`
   (`tickets_sold` à chaque achat) et `venues`. Hors assistance il fait : lecture du claim `session_id`
   (GUC, aucune requête) ; s'il est vide (service role, cron, edge) → sortie. Sinon `is_support_session()`
   (sonde sur l'index partiel `idx_support_sessions_auth`, comme avant sur les 13 tables déjà couvertes). Le
   bloc `EXCEPTION` (sous-transaction) et tout le reste ne s'exécutent qu'en session d'assistance. Les ventes
   et les envois passent par la clé service : ils sortent au premier test.
2. **Journal en insertion seule** (corrigé après revue, B1) : une ligne par modification, toujours ; aucune
   ligne réécrite. Le regroupement se fait à la lecture (voir « Corrections après revue »).
3. **Le trigger change de clé pour `organizer_profiles`** : `row_pk` = `user_id` (la table n'a pas de
   colonne `id` ; avant, `row_pk` était NULL).
4. **Lecture réservée au titulaire ciblé**, comme la policy `support_audit_select`. `p_venue_id` /
   `p_organizer_user_id` ne servent qu'à refuser une portée qui n'est pas la sienne : la page ne les passe
   pas (un manager lit SON journal, comme aujourd'hui).
5. **Ce que l'agent écrit dans `detail` n'est jamais rendu tel quel** (raison interne `why`, référence de
   conversation, arguments, avant / après bruts). `_support_journal_detail` reconstruit une forme sûre. MAIS
   la policy `support_audit_select` laisse toujours le pro lire la colonne brute par PostgREST : c'est déjà
   le cas aujourd'hui, la migration ne l'aggrave pas. À trancher : retirer le SELECT direct au pro une fois
   `get_support_journal` en ligne (le CRM le lit encore, voir plus bas).
6. **Répétition à faire avant d'appliquer** (voir « À appliquer »). Le SQL n'a pas été joué : pas de base
   locale. `CREATE TRIGGER` sur 12 tables prend un verrou court sur chacune (`email_campaigns` comprise) :
   appliquer hors d'un envoi en cours, avec `SET lock_timeout`.

## Ce qui a été fait

| Fichier | Rôle |
|---|---|
| `supabase/migrations/20270116100000_support_audit_detail.sql` | liste blanche, trigger réécrit (définition vivante relue le 16/12 : identique au dépôt), 12 triggers ajoutés, `get_support_journal` |
| `scripts/demo/smoke-support-journal.sql` | smoke annulé (`SMOKE_OK`), compte démo `womber` |
| `src/lib/supportJournal.ts` + `__tests__/supportJournal.test.ts` | phrases, formats, regroupement des sessions, repli (11 tests verts) |
| `src/components/settings/support/*` | `useSupportAccess`, `SupportAccessCard`, `SupportScopeCard`, `SupportJournalCard`, `SupportGrantHistory` |
| `src/pages/SupportAccessSettings.tsx` | la page, pleine largeur |
| `rapports/R9-i18n.json` | 340 clés `supj.*` (fr / en / es) |

`npx eslint` : 0 problème sur ces fichiers. `tsc -p tsconfig.app.json` : aucune erreur dans ces fichiers (les 3
erreurs restantes sont dans `settings/establishment/*`, l'autre agent).

## Liste blanche des colonnes (`_support_audit_watch`)

Un UPDATE qui ne touche aucune de ces colonnes n'écrit RIEN. Valeurs tronquées à 200 caractères ; un
document ou une liste plus longs deviennent « … » (le journal dit seulement que le champ a changé).

| Table | Colonnes notées | Écartées volontairement |
|---|---|---|
| events | title, description, start_at, end_at, timezone, is_active, status, cancelled_at, visibility, published_at, event_type, music_genres, poster_url, image_url, video_url, location_name/address/city, location_is_secret, reveal_address_in_email, ticketing_enabled, ticket_selling_mode, max_tickets, max_tickets_per_person, presale_start_at, public_sale_start_at, rounds_visibility, free_chain_visibility, requires_access_code, sale_password_enabled, waitlist_enabled, tables_enabled, tables_mode, tickets/tables/guest_list_sold_out, entry_target | access_code (secret), partage collab, slug, search_title |
| ticket_rounds | name, description, price, max_tickets, is_active, hidden, visible_from, sale_starts_at, sale_ends_at, includes_drink, drink_cutoff_time, entry_deadline, manually_sold_out, ticket_type, is_group, group_size, opens_after_round_id, group_id | tickets_sold, position, group_label (recopié par la base) |
| ticket_groups | name, description, hidden | position |
| guest_lists | holder_label, quota (+ female, male, normal, drink, table), free_before_time, entry_deadline, includes_drink, is_active, visible_on_club_page, manually_sold_out, show_remaining, entry_kind | share_token |
| guest_list_entries | status, entry_type, entry_scanned | **nom, e-mail, téléphone, QR, genre** : un invité se lit « Invité ajouté à la liste X » |
| guest_list_invites | label, entry_type, max_uses, revoked_at | token, guest_name, guest_email |
| guest_list_templates | name, quotas, free_before_time, entry_deadline, includes_drink, is_default, visible_on_club_page | |
| table_packs | name, description, base_price, base_capacity, extra_person_price, max_extra_persons, deposit, deposit_type, minimum_spend, included_items, tables_count, payment_mode, arrival_deadline, is_active | position |
| table_zones | name, price, color, tables_count | |
| venue_floor_plans | layout (nom seul), background_image_url | |
| organizer_profiles | display_name, bio, city, avatar_url, cover_url, instagram_url, website_url, is_public, home_banner, gallery_images | tout le légal et le financier (déjà bloqué) |
| venues | name, city, address, description, short_description, logo_url, cover_url, réseaux (4), music_genre, min_age, gallery_images, home_banner, timezone, is_hidden | Stripe, légal, invoice_prefix, whatsapp_number (un numéro) |
| tracked_links | label, utm_source, utm_medium, is_active, archived_at, partner_name, partner_role, partner_shows_revenue | code, partner_contact, partner_token |
| promo_codes | code, label, discount_type, discount_value, applies_to, max_uses, starts_at, ends_at, is_active | |
| email/sms/contact_list_imports | list_name, superseded_at | consentement, compteurs |
| event_guest_artists | name, photo_url, instagram_handle | clics |
| event_djs | (création / retrait seulement, nom du DJ en label) | |
| email_campaign_templates | name, subject | blocs, thème |
| email_campaigns | name, subject, status, scheduled_at | blocs, audience, compteurs (l'Email Studio enregistre à chaque frappe) |
| sms_campaigns | name, status, scheduled_at | texte, compteurs |
| manager_permissions | les 23 droits `can_*` (prénom du manager en label) | |
| staff_invitations | role, status, display_name, manager_permissions | email, token |
| org_members | role, invitation_status, can_view_finance, can_refund, can_export, can_manage_team (prénom en label) | member_email, invitation_token, scanner_pin_hash |

Le passage d'une campagne en « sending » n'est pas doublé : `get_support_journal` masque cette ligne quand
`send-campaign` a écrit son `campaign_send` pour la même campagne (10 minutes). Une écriture de l'agent
(`agent_write`) que le trigger a notée dans les 5 secondes n'apparaît qu'une fois (la ligne du trigger, qui
a le nom de l'objet).

## Ce que le journal ne note toujours pas

- Tables sans trigger : `crm_segments`, `tix_segments`, `contact_segments` (sauf écriture de l'agent),
  `email_automations` (recettes !), `push_campaigns`, `dj_sets`, `promoters`, `event_cohosts`,
  `recurring` (modèles de séries), `table_reservations` manuelles, `crm_*_settings`, `crm_signup_pages`,
  `crm_scenarios`. Candidats évidents au prochain lot : `email_automations` et `push_campaigns`.
- Le contenu d'un e-mail (blocs, audience) : seulement nom, objet, statut, programmation.
- Les lectures faites dans la Console par Paul (seul l'agent journalise ses lectures, `agent_read`).
- Un envoi de TEST d'e-mail.

## Avant → après de l'écran

| Avant | Après |
|---|---|
| `max-w-2xl`, colonne unique, barre maison | pleine largeur ; `OwnerHeader` (club, manager), en-tête de page (organisateur) ; deux colonnes dès `lg` : à gauche Accès, « Ce que cet accès couvre », Autorisations passées (repliées) ; à droite le Journal |
| spinner | `OwnerPageSkeleton variant="detail"` |
| boutons même en session d'assistance (le serveur refusait) | carte en lecture seule en session d'assistance et en aperçu démo |
| « Refuser » ouvrait « Couper l'accès ? » | fenêtre propre au refus (`supj.refuseConfirm*`) |
| journal : « Modifié · Soirée » | « Billet « First Release » modifié » + « House Of Masquerade · Prix 12,00 € → 15,00 € » ; au-delà de deux changements, les noms seulement ; une création dit un fait (« 50 places ») |
| sessions : deux lignes | « Session ouverte par Yuno » + « Fermée à 15:58 · 28 minutes » ou « En cours » |
| actions de l'agent : « Modifié · rpc/… » | lecture « Yuno a consulté : … » (filtre Sessions, jamais une modification), « Geste refusé », envoi, action |
| pas de filtre | Tout / Modifications / Sessions, pastille Yuno / Vous / Session, 40 lignes puis « Voir N lignes de plus » |
| contrat sur 7 lignes | 4 « oui » / 3 « non » de la maquette, plus « Importer vos listes de contacts » et « Préparer et envoyer une campagne e-mail, à votre demande (jamais un SMS) » : vérifié (`20260915170000`, `send-campaign` accepte la session, `send-sms-campaign` la refuse) |

Toutes les RPC d'action sont inchangées : `request_support_help`, `approve_support_grant` (dont `?approve=`),
`revoke_support_grant`. Sans la migration, la page lit l'ancienne table directement (`rowsFromDirectRead`),
sans message d'erreur.

Mots hors maquette, à valider : « Session ouverte par l'assistant de Yuno » (session de l'agent), « Yuno a
consulté : … », « Geste refusé », « Modifié puis remis comme avant », la ligne sous « Demander à Yuno… ».

## À appliquer par le pilote

1. **Textes** : fusionner `rapports/R9-i18n.json` dans `src/i18n/locales/{fr,en,es}.ts` (clés `supj.*`). Les
   clés `supportAccess.*` existantes restent utilisées (titre, états, boutons, confirmations) ;
   `supportAccess.obj.*`, `scopeCan*`, `scopeCant*`, `log.approved/revoked/sessionOpened/sessionEnded`,
   `logTitle`, `logEmpty`, `askCta` ne sont plus lues par cette page.
2. **Répétition**, une seule à la fois, après `pg_stat_activity` :
   `node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-support-journal.sql 20270116100000_support_audit_detail.sql`
   Attendu : `SMOKE_OK journal=[…]` avec trois lignes (billet : prix v → v+3, puis v+3 → v+5 ; soirée :
   titre), auteur `yuno`. Puis `supabase db lint --linked` après application, et `NOTIFY pgrst, 'reload schema'`.
3. **Aide** (le discours change : le journal dit ce qui a changé, couvre billets, profil du club, équipe,
   campagnes ; la page dit « jamais un SMS ») :
   - `ohelp.supportAccess.*` (fr / en / es, `src/i18n/locales/help/*.ts`), article `support-access` de
     `src/data/ownerHelpContent.ts` : section « journal » (exemple « Modifié · Guest list » à remplacer par
     « Billet « First Release » modifié · prix 12 € → 15 € »), filtres, liste « ce que l'accès couvre »
     (ajouter imports de contacts et campagne e-mail à la demande), libellé du bouton « Demander à Yuno de
     configurer mon compte ».
   - `supabase/functions/_shared/console-help-articles.ts` ligne ~552 (« Assistance Yuno ») : même
     correction (journal détaillé, imports, e-mail oui / SMS non, nouveau libellé du bouton), puis
     redéployer `owner-assistant`.
   - Article CRM ligne ~720 : seulement si la page CRM passe à `get_support_journal`.
4. **CRM** (non touché) : `src/crm/pages/account/AccountSupport.tsx` lit encore `admin_support_audit` en
   direct et affiche « Modifié · email_campaigns » (nom de table brut). Il gagnerait à appeler
   `get_support_journal` et à réutiliser `buildJournal` / `entryTitle` / `entryNote` de
   `src/lib/supportJournal.ts` avec ses propres clés ou les `supj.*`.
5. **Reste (revue I5)** : la policy `support_audit_select` laisse toujours le pro lire la table brute
   (`actor_id`, et pour l'agent `why`, `ref`, `args`, `result`). Non touchée : le CRM la lit encore. À retirer
   (lecture par la RPC seule) une fois `AccountSupport.tsx` passé à `get_support_journal`.

## Corrections après revue (`revues/vague-3-reglages.md`)

- **B1, fusion en base : retirée.** Le trigger n'écrit plus que des `INSERT`, une ligne par modification avec
  ses valeurs avant → après ; plus d'`UPDATE admin_support_audit`, plus de `created_at` réécrit. Le bruit
  reste borné : un UPDATE qui ne touche aucune colonne de la liste blanche n'écrit toujours rien (autosave,
  compteurs, `updated_at`). Le smoke attend désormais 3 lignes (deux changements de prix, un titre).
- **Regroupement à la lecture** (`buildJournal`, `src/lib/supportJournal.ts`) : mêmes session, table et ligne
  (`row_pk`, désormais rendu par `get_support_journal`), fenêtre FIXE de 2 minutes à partir de la première
  modification (jamais glissante). L'entrée prend l'heure de la première et dit, pour chaque colonne, la valeur
  de départ et la valeur finale ; « Modifié N fois » se déplie et montre chaque étape avec son heure et ses
  valeurs. Argent, quantités, statuts, mise en vente, dates de vente et droits d'argent (`NEVER_SUMMARIZED`)
  montrent TOUTES leurs valeurs dans la ligne (« Prix 12,00 € → 15,00 € → 18,00 € »), même quand la ligne
  liste plus de deux colonnes. Un aller-retour se dit : « Prix : changé puis remis à 12,00 € (12,00 € →
  15,00 € → 12,00 €) ».
- **I2** : une demande en attente s'affiche SOUS la carte de l'accès actif ou de la session en cours ; « Couper
  l'accès » reste visible tant qu'un accès vit. Une session en cours sans accord actif garde sa carte (sans
  bouton de coupure, il n'y a rien à couper).
- **`confirm` de l'agent** : les mots du titulaire qui ont autorisé un geste se lisent en clair (« Fait à votre
  demande : « … » »), sur les lignes `agent_rpc`, `agent_edge`, `agent_write`, et reportés sur la ligne du
  trigger quand l'`agent_write` qu'elle double est masquée. La raison interne (`why`), la référence et les
  arguments bruts ne sortent toujours pas.
- **Pluriels** : `supj.more`, `supj.s.closed`, `supj.s.places`, `supj.s.tables` ont leur forme `.one`, choisie
  par `Intl.PluralRules` (`pluralKey`). Nouvelles clés dans les trois langues (locales et `R9-i18n.json`) :
  `supj.times`, `supj.s.revertedTo`, `supj.s.revertedName`, `supj.s.confirm` (+ les `.one`). `supj.s.reverted`
  n'est plus lue.
- **Filtre** : « Sessions » devient « Accès et sessions » (il contient aussi accords, lectures et refus).
- **Tirets cadratins** : aucun dans mes fichiers ni mes clés (un seul retiré du commentaire de tête de la page).
- **I5** : non traité, voir « À appliquer », point 5.

Vérifications : `npx vitest run src/lib/__tests__/supportJournal.test.ts` 18 tests verts (fenêtre fixe, fenêtre
qui ne glisse pas, aller-retour, argent jamais masqué, pluriel, `confirm`) ; eslint sans problème sur mes
fichiers ; `tsc -p tsconfig.app.json` sans erreur dans mes fichiers (restent `VenueEstablishment.tsx` et
`OwnerStaff.tsx`, autre lot).
