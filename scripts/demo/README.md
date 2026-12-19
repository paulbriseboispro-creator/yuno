# Outillage démo

Prise de contrôle des comptes de démonstration Yuno (club `womber` + organisateurs)
depuis l'agent : données, sessions, et pilotage du vrai front.

```bash
node scripts/demo/audit.mjs                                  # état + verdict
node scripts/demo/drive.mjs --as owner --go /owner/dashboard --shot /tmp/o.png
node scripts/demo/drive.mjs --as organizer --go /organizer-app --headed --keep
node scripts/demo/drive.mjs --as bouncer --device iphone --shot /tmp/porte.png
node scripts/demo/drive.mjs --help
```

## Club démo = « Campana Club » : UNE commande (17/12/2026)

```bash
node scripts/demo/reset.mjs            # reconstruit le club à l'identique (~30 s), avant chaque démo
node scripts/demo/reset.mjs --live     # idem, puis « ce soir » en plein service
node scripts/demo/reset.mjs --dry      # répétition dans une transaction annulée
node scripts/demo/reset.mjs --assets   # re-téléverse logo, bannière et affiches
node scripts/demo/reset.mjs --day AAAA-MM-JJ   # force le jour de référence (tests)
node scripts/demo/audit.mjs            # le club doit sortir en vert
```

Ce qu'elle fait (périmètre : club `womber` et SES soirées, rien d'autre) :

1. **Efface toutes les soirées du club** (`venue_id` ou `partner_venue_id` = `womber`) et ce qui en dépend
   (billets, tables, guest list, visites, tunnel, factures `YUNO-`, conversions promoteur…), y compris ce
   qu'on a cliqué pendant une démo. Éteint les séries récurrentes du club (`owner_recurring_templates`).
2. **Remet le club au propre** : « Campana Club », Paris, logo (clé + C), bannière (étagère à clés),
   trois zones VIP (décision de Paul, 18/12) : Backstage 800 € / 10 pers. (tables 1 à 4, acompte 300), Patio 560 € / 8 pers.
   (tables 5 à 7, tout en ligne), Piste 360 € / 6 pers. (tables 8 et 9, règle au club). Le plan garde sa géométrie (9 tables) : la
   visite 3D du club reste valable (la commande refuse de changer la géométrie).
3. **Recrée 3 soirées aux ids fixes** (`md5('campana:<clé>:0')`), calées sur le jour de référence =
   date de Paris de (maintenant − 6 h) : la bascule se fait à 6 H du matin (fin de la plus longue soirée).
   - ce soir, `nmf` « No more Fridays » 23:30 : 322 billets, 8 tables payées, 120 invités ; réservations
     placées, à placer, une demande de table à valider, une annulée ;
   - demain, `portalis` « Campana Club w/ Portalis » 23:00 : complet (400 billets, 9 tables, 150 invités) ;
   - dans 2 jours, `parisienne` « La Parisienne » 23:30 : prévente, 276 billets, 4 tables, 78 invités.
   Billetterie de TOUTES les soirées (aussi les éditions passées) : trois paliers « Early / Regular / Late » (prix et jauges
   propres à chaque soirée), tous avec une boisson offerte avant 02:00 (`includes_drink`, `fixed_time`, `02:00`) et une
   même description courte pour les trois (« Entrée au club, avec une consommation incluse avant 02:00. ») ; l'état suit les ventes (épuisé / ouvert / à venir, visibilité `preview_upcoming` : les
   trois paliers se voient). Aucun crédit boisson nécessaire : le club est en `bouncer_notify`, la boisson se prend à la porte.
   Plus les 8 éditions précédentes de chacune (24 soirées terminées, ventes en hausse vers aujourd'hui,
   entrées scannées, tables servies avec leurs bouteilles, factures), achetées par un vivier FIXE de 700
   clients (`prenom.nom.c<n>@campana-club.example`, domaine réservé qui ne reçoit jamais d'e-mail ; avant le 18/12 :
   `@demo.womber.fr`, que `isDemoEmail` reconnaissait : la protection contre les envois repose désormais sur la
   porte par soirée `demo_event_ids()` et sur le périmètre démo du club). Mêmes données à chaque passage (vérifié par empreinte),
   seuls les horaires suivent le jour et les ids des liens suivis (créés par la base) changent.
4. **`--live`** : avance le début de « ce soir » si besoin, fait entrer ~60 % des billets et inscrits, puis
   joue le service par les RPC du socle VIP avec `viphost@womber.fr` : 5 arrivées, 4 tables installées,
   bouteilles livrées, une à livrer, une commande du client à relire (par le QR de sa table), une addition
   demandée. À lancer juste avant de montrer « Ce soir » ; la prochaine reconstruction remet tout.

Entre minuit et 6 h, « ce soir » est la soirée commencée la veille ; à partir de 6 h, c'est celle du jour
(avant le 17/12 la bascule était à midi : une démo du matin tombait sur une soirée terminée). Sans
`--live`, la page « Ce soir » s'ouvre à partir de 12 h avant le début (« Pas encore ouverte »).

**Passage automatique (Mac de Paul, 17/12)** : l'agent launchd `eu.yunoapp.demo-reset`
(`~/Library/LaunchAgents/eu.yunoapp.demo-reset.plist` → `~/.yuno-demo/reset-daily.sh`) lance la reconstruction à
6 h 05, puis 9 h 05, 12 h 05, 18 h 05 et à l'ouverture de session, mais UNE seule fois par jour de référence
(`~/.yuno-demo/last-day`) : un second passage effacerait ce qui a été cliqué en démo. Journal : `~/.yuno-demo/reset.log`.
Il ne lance jamais `--live`. Le script pointe sur Node `~/.fnm/node-versions/v22.23.0` : à corriger si Node change.
Retirer : `launchctl bootout gui/$(id -u)/eu.yunoapp.demo-reset` puis supprimer le plist.

Les semis `seed-past-nights.sql`, `seed-upcoming-sales.sql` et `seed-event-funnel.sql` sont
**remplacés pour le club** par cette commande (ils restent pour les soirées de l'organisateur démo).
Ne pas les relancer sur le club : ils semaient d'anciennes soirées récurrentes qui n'existent plus.

## Le staff de Campana Club (lot 2, 17/12/2026)

Rejoué à chaque `reset.mjs` (noms, titres, langue, secteurs de ce soir) ; `--live` ajoute les gestes du service.
Connexion pendant la démo : le sélecteur de comptes démo habituel (`DemoSwitcher`, `src/lib/demoSession.ts`),
ou `drive.mjs --as <rôle> --device iphone`.

| Rôle (compte) | Nom affiché | Écran | À montrer |
|---|---|---|---|
| Serveuse VIP (`viphost@`) | Léa Marchand, secteur **Backstage** | `/vip-host` | Julia R. à la porte → « Les installer à la 1 » (feuille de confirmation, puis la Console « Ce soir » passe à 5 tables installées) ; commande à relire (Thomas, par le QR) ; addition demandée (Hugo) |
| Responsable de salle (`manager@`) | Maxime Delorme, secteurs **Patio + Piste** | `/manager/vip` | réservations, placement, plan ; il figure comme 2ᵉ serveur dans « En direct » de la Console |
| Chef de porte (`bouncer@`) | Mehdi Cissé | `/bouncer` | onglet Liste → chercher un nom → « Faire entrer » (compteur +1) ; 273 entrées, guest list 68/120, tables VIP 5/8 |
| Vestiaire (`cloakroom@`) | Océane Lambert | `/cloakroom` | 6 dépôts en cours (cintres 101-106), entrées de la porte |
| Barman (`barman@`) | Antoine Roche | — | pilier boissons en pause : nom propre seulement, jamais mis en scène |

- **Un seul vrai serveur existe** (`viphost@`) : le deuxième « serveur » est le compte manager, à qui l'on pose des
  secteurs (`vip_set_host_sections` accepte n'importe quel utilisateur). Aucun compte créé.
- **« Apple Review » n'apparaît plus sur « Ce soir »** (18/12, décision de Paul) : le rôle `vip_host` a été retiré à
  `apple-review-pro@`. Il garde owner, bouncer, barman, cloakroom, mais n'ouvre plus l'écran du serveur VIP : à
  rendre (`user_roles`) avant une soumission App Store de Yuno Pro qui montre cet écran au testeur.
- **Répéter un autre jour** : `node scripts/demo/reset.mjs --day AAAA-MM-JJ --live` force le jour de référence.
- Captures : `captures-campana/21-…` (serveuse), `22a` (manager), `23…` (porte, liste, recherche), `24` (vestiaire),
  `25` (Console « Ce soir »), `26` / `27` (Plan de salle 2D / visite 3D active).

## La charte

**Le périmètre démo est la seule chose que cet outillage a le droit d'écrire.**
La prod héberge des clubs réels (Amoris, WOH) dans la MÊME base. Périmètre =
club `womber` + les comptes `@womber.fr` + les soirées qui appartiennent à l'un
ou à l'autre. C'est le périmètre de `is_demo_email()` / `demo_venue_ids()` /
`demo_event_ids()`, la porte que le super admin utilise déjà.

`lib.mjs` l'applique par une garde : `rest.post` / `rest.patch` / `rest.del`
refusent toute requête qui n'est pas épinglée au périmètre par un prédicat
explicite. La lecture, elle, est libre. En cas de doute, la garde refuse — une
garde qui laisse passer ne sert à rien.

Ce qui ne se fait jamais, garde ou pas :

- **Aucun rôle `admin` sur un compte `@womber.fr`.** `demo-login` est publique
  (`verify_jwt = false`) : un compte privilégié derrière elle rouvrirait une
  escalade totale. Corrigé le 2026-08-25, ne pas rejouer.
- **Aucune donnée réelle importée sur un compte démo.** Le mot de passe démo a
  été livré en clair dans des bundles publiés ; tout ce qui vit là est
  consultable par qui l'a lu.
- **Aucun envoi réel** (campagne email, SMS, push) depuis un compte démo : les
  workers d'envoi le refusent (`demo_no_send`) depuis le 2026-09-27.
- **Contacts de démo** : `organizer@womber.fr` = vraie base de 12 328 contacts
  MASQUÉE À LA SOURCE (`restore-masked-contacts.sql`) ; club `womber` = 1 200
  fictifs (`node scripts/demo/seed-demo-contacts.mjs`). Puis
  `seed-demo-engagement.sql` (historique d'ouvertures / clics) et « Actualiser »
  dans Contacts. Jamais une vraie identité importée en clair sur un compte démo.
- **Pas de rotation du mot de passe démo** (`scripts/rotate-demo-password.mjs`) :
  les bundles déjà publiés le portent en dur.
- **Les liens d'aperçu sont lecture seule CÔTÉ SERVEUR** (2026-09-27, cf.
  CLAUDE.md « Lien démo = lecture seule imposée par le serveur »). Les sessions
  de `mintSession` ne sont PAS des aperçus : l'agent garde l'écriture, mais
  comme tout compte @womber.fr il ne peut ni relier Meta / Stripe, ni acheter,
  ni toucher aux identifiants du compte (gelés en base).

## Ce que l'outillage sait faire

| Levier | Comment |
|---|---|
| Lire / écrire les données démo | `rest.get/post/patch/del` (`lib.mjs`), service_role + garde de périmètre |
| Ouvrir une session pour n'importe quel rôle | `mintSession(email)` — lien magique signé côté serveur, **sans mot de passe** |
| Appeler une edge function comme un pro démo | `callEdge(nom, corps, accessToken)` (pose l'`Origin` attendue par le CORS-lock) |
| Piloter le vrai front connecté | `drive.mjs` — Chrome via CDP, `click` / `mouse` / `fill` / `type` / `key` / `waitFor` / `shot` |
| Rejouer le décompte à barème sans rien écrire | `supabase db query --linked -f scripts/demo/smoke-night-closing.sql` (DO annulé) |
| Acheter de bout en bout | checkout **simulé** : un acheteur `@womber.fr` ne touche jamais Stripe |

## Pièges déjà payés

- **`verify` veut `token_hash`, pas `token`.** Avec `token`, GoTrue attend l'OTP
  à 6 chiffres et répond `otp_expired` sur un jeton haché — message trompeur.
- **`OnboardingGate` teste la chaîne exacte `'true'`.** Poser `'1'` (ou
  `JSON.stringify(true)`, qui donne `'"true"'`) laisse le quiz de goûts
  recouvrir tout l'écran, y compris un dashboard pro.
- **`#root` reçoit un enfant dès la première frame.** S'arrêter là donne une
  capture noire. `waitForBoot` attend du texte, puis la disparition des
  `.animate-pulse` — sinon on capture une page de rectangles gris.
- **Le semis passe par `Page.addScriptToEvaluateOnNewDocument`**, pas par un
  `setItem` après navigation : il survit ainsi aux rechargements de la SPA.
- **La langue ne suit pas `localStorage.language`.** `LanguageContext`
  resynchronise depuis `profiles.preferred_language` au montage ; chaque compte
  démo a la sienne (le videur répond en anglais). Pour changer vraiment de
  langue, écrire en base.
- **Ni Playwright ni Puppeteer sur cette machine**, et le binaire `browse` de
  gstack sort en 137. CDP en direct avec le `WebSocket` natif de Node 22.

## Club démo (`womber`) : rafraîchir les ventes — REMPLACÉ par `reset.mjs` (17/12/2026)

> Section historique : depuis le 17/12 le club se reconstruit par `node scripts/demo/reset.mjs`.

Les soirées récurrentes se régénèrent sans vente : sans semis, accueil, Analytics,
Compta, Promoteurs et Service VIP retombent à 0 €. Trois scripts, **dans cet ordre,
un à la fois** (API Management `POST /v1/projects/<ref>/database/query` avec le
contenu du fichier, `SUPABASE_ACCESS_TOKEN` de `.env.local`, ~1 min en tout) :

1. `seed-past-nights.sql` : les soirées des 45 derniers jours en entier (billets,
   tables, guest list, porte, visites, ventes promoteur, factures), et reprend la
   prévente semée quand elles étaient à venir ;
2. `seed-upcoming-sales.sql` : la prévente des 40 prochains jours ;
3. `seed-event-funnel.sql` : le tunnel d'achat sur les visites semées, et ~55 % des
   acheteurs abonnés à l'email du club.

Acheteurs = un vivier fixe (`prenom.nom.p<n>@demo.womber.fr` passées,
`…v<n>@…` à venir) : les mêmes reviennent, d'où fidélité et segments. Aucune
commande au bar (pilier en pause). « Triple Collab Night » garde son propre semis
(`seed-triple-collab.sql`). La carte « À faire aujourd'hui » de l'accueil est un
cache du jour (`venue_ai_actions`) : effacer la ligne du jour du club pour qu'elle
se recalcule sur les nouveaux chiffres.

## Compte démo Yuno CRM (`crm@womber.fr`) : à rafraîchir avant un call

```bash
bash scripts/demo/refresh-crm-demo.sh     # ~6 min, rejouable, borné au compte démo
```

Tout est **ancré sur la date du jour** : prochaine soirée dans 3 jours (à J-3, d'où la
tâche « Relancer les habitués »), 12 soirées hebdomadaires avant elle + 12 bimensuelles
d'historique (~7 mois : sans elles personne n'est « endormi »), ventes jusqu'à
maintenant (heure comprise), envois et SMS positionnés par rapport à leur soirée,
automatisations allumées depuis 7 semaines. Le calendrier avance, les données semées
non : **relancer le script si la dernière exécution date de plus de 3-4 jours**
(sinon « −x % vs période précédente », « Shotgun synchronisé · 2 oct. », plus de
tâches). Ordre : `seed-crm-demo` (billets) → `seed-crm-sms` → `seed-crm-messages` →
`seed-crm-nights` → `seed-crm-links` → automatisations (`.ts` puis `.sql`) → contenu des
e-mails (`.ts`) → `seed-crm-extras` (réglages, pages d'inscription, imports, segments
et leur historique de taille, grand livre des Yunits, équipe, Instagram en brouillon,
NPS, notifications lues, statistiques de la base) → `seed-crm-journeys` (Scénarios :
« Fidèles sans place » et « Acheteurs absents » en ligne avec leurs chiffres rejoués
sur les vraies soirées de la démo, le SMS des absents soumis à la règle des 20 h du moteur,
« Reconquête en 2 temps » en pause, « Invités en guest list → payants » en brouillon ;
il efface et recrée TOUS les scénarios du compte démo, et ses e-mails sont des copies
de ceux des recettes). Après mise en ligne, le moteur fait avancer ces scénarios
comme pour un vrai compte, sans jamais rien envoyer (« aurait été envoyé »).

- L'API de requêtes coupe à ~100 s (erreur 524 côté client, le serveur va au bout) :
  le script attend la fin de la passe automatisations, réessaie une passe en cas
  d'interblocage et finit par `ANALYZE` (sans lui les analyses passent de 4 à 25 s).
- Les e-mails d'acheteurs sont **sans accent** (`translate`) : un `é` rend l'adresse
  invalide et gonfle « contacts injoignables ».
- SMS : affichés « Bientôt » en production (décision du 05/10), donc ils ne débitent
  AUCUN Yunit dans le grand livre de la démo. En local, `VITE_CRM_SMS_LIVE=1`.
- Aucun envoi réel, aucun appel Stripe / Shotgun / Meta : tout est lu en base.
- **C'est une écriture lourde sur une prod fragile** (machine de 426 Mo, panne du 05/10 :
  `docs/SUPABASE_PROD_HEALTH.md`) : la lancer SEUL, après un coup d'œil à
  `pg_stat_activity`, jamais pendant une migration ni un autre test SQL lourd, et pas
  en boucle. Une fois par call suffit.

## Piloter le front : `click` ou `mouse` ?

- `page.click('text=…')` fait un `el.click()` : parfait pour un bouton ordinaire.
- `page.mouse('text=…' | '[role="combobox"]' | 'any=Texte')` envoie de VRAIS
  événements souris (`Input.dispatchMouseEvent`) : indispensable pour tout ce
  qui ouvre sur `pointerdown` — Select / DropdownMenu / Popover Radix ne
  s'ouvrent jamais sur `el.click()`. `any=` vise n'importe quel élément visible
  (une ligne de liste), `index` choisit le n-ième. Si l'élément reste hors du
  viewport après défilement (les dashboards pro défilent dans un conteneur
  interne), `mouse` retombe sur `el.click()` : un clic souris hors champ ne
  touche rien, et c'est exactement comme ça que le bouton « Déclarer et
  envoyer » a été « cliqué » trois fois sans effet.
- `page.type(texte)` frappe dans l'élément qui a le focus ; `page.fill(sel, v)`
  passe par le setter natif + `input` (React suit) et convient à tous les
  champs contrôlés, y compris `type="number"`.
- Un checkout ou une RPC met 2 à 6 s : attendre le changement d'URL ou un
  toast (`[data-sonner-toast]`), jamais un `sleep` fixe.

## Soirée à trois parties jouée le 2026-09-29

« Triple Collab Night » (sam. 03/10, club `womber` × Organisateur Démo × Asso Yuno)
a été créée de zéro dans le vrai front : soirée club en brouillon → co-event
proposé à Organisateur Démo (contrat pré-signé par le club) → signature orga →
billetterie (preset 3 paliers) → Asso Yuno invitée en co-hôte éditeur, accepte →
un lien de vente par partie → accord 55/35/10 validé par les trois → parts de
guest list (liste maison tenue par l'orga, part « Asso Yuno ») → tables VIP →
publication (`published_at` antidaté de 4 j par sécurité). Ventes, inscrits,
clics et visites : `q.sh scripts/demo/seed-triple-collab.sql` (rejouable).

## Parcours collab joué le 2026-09-21

Soirée « Goya Thursday » (club `womber` × `organizer@womber.fr`, barème Goya
`flat`) : proposition depuis `/owner/collaborations` (conditions financières
dans le dialogue), signature depuis `/organizer-app/collaborations` → « Examiner »
→ « Lire et signer le contrat », achats clients (`apple-review@`, `apple-demo2@`,
`promo.lea@`), porte `/bouncer` (onglet List, un tap = un scan), puis dates
poussées dans le passé pour le décompte : club déclare, organisateur accepte
(IBAN posé dans `/organizer-app/payments`), club « J'ai effectué le virement »,
organisateur « Oui, bien reçu ». Les scripts de séance vivaient dans le
scratchpad ; la mécanique réutilisable est ci-dessus.

