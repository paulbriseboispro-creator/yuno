# Journal du lot S (socle de la réservation de table en 3D)

Branche : `claude/stoic-lehmann-1f5c89` (partie de `claude/resa-3d-mise-en-place-fc3ff6`, fusionnée en avance rapide).

## Pause du 13/12 (à la demande de Paul, wifi coupé)

État au moment de la pause : travail EN COURS, rien n'est prouvé.

### Écrit (commit d'étape, non vérifié)

- `supabase/migrations/20270110100000_vip_3d_socle.sql` : complète à la lecture, JAMAIS jouée. Horodatage libre sur
  `origin/main` (dernière : `20270109100000`).
- `scripts/demo/smoke-vip-3d-socle.sql` : scénario complet écrit, JAMAIS joué. Le bloc des cas partagés
  (`-- FIXTURES:BEGIN` / `END`) est encore vide (`{}`) : le smoke s'arrête sur `SMOKE_SETUP` tant qu'il n'est pas rempli.
- `src/vip/plan3d/` : `types.ts`, `fingerprint.ts`, `manifest.ts`, `tableStates.ts`, `urls.ts`, `api.ts`, et
  `__tests__/fixtures/plan-fingerprints.json` (16 cas, valeurs attendues calculées par le miroir TypeScript ; la base ne
  les a pas encore confirmées).

### Reste à faire, dans l'ordre

1. `scripts/vip-3d/sync-fingerprint-fixtures.mjs` : recopie le JSON des cas dans le bloc du smoke.
2. Répétition : migration PUIS smoke dans une transaction annulée (API `database/query`, jeton dans le `.env.local` du
   dépôt principal ; regarder `pg_stat_activity` avant). Corriger ce qui tombe. Points à surveiller : contrainte sur
   `notification_type` des trois tables de notifications, insertion directe dans `storage.objects`, création des
   policies sur `storage.objects`.
3. Tests vitest de `src/vip/plan3d/` (empreinte contre les cas, fichier de scène, états de table, adresses, codes
   d'erreur, bloc du smoke identique au JSON).
4. Fichiers partagés de 2.9 : `VIP_3D_LIVE` et `useVip3dVisible()` dans `src/vip/lib/flags.ts` ; événements `vip_3d_*`
   dans `YunoEvent` et cas `plan3d` de `funnelRowFor` ; cinq types de notification (`NOTIF_CATALOGUE`, `adminNotifLink`,
   lien côté pro, `notif.type.*` ×3) ; modules i18n `vip/modules/res3d.ts`, `plan3d.ts`, `admin/modules/plans3d.ts` ;
   entrée « Plans 3D » de `src/admin/nav.ts` et route `/admin/pros/plans-3d` (page d'attente).
5. `npx vitest run src/vip`, `npm run lint`, `npm run build`, un à la fois. Commits. Journal final.

### Choix déjà pris (à relire par la directrice)

- Empreinte = sha256 d'un texte canonique (`vip-geo-1`, une ligne par table / mur / élément, triées). Positions et
  tailles arrondies à l'unité, rotation au degré. L'id d'un mur ou d'un élément ne compte pas (souvent un rang).
- `get_event_vip_3d` rend NULL pour une soirée en mode `basic` (E11) ; `client_picks` = réglage du club ; elle rend
  aussi `plan_tables` (id, catégorie, formule, capacité ; le numéro seulement si le client choisit sa table).
- Le navigateur convertit les numéros en ids (`manifestToTableIds`) ; la base ne reçoit que des ids et contrôle.
- Le contrôle de livraison lit lui-même le seau (`storage.objects`) : fichiers présents, poids.
- Dossier d'un paquet : `v-<club>/<paquet>/` ou `o-<organisateur>/<paquet>/`.
- Seau public sans policy de lecture pour les visiteurs (un fichier se lit par son adresse, pas de liste publique).
- Rejouer la même coupure (même paquet, même nouveau plan) ne renvoie pas d'alerte : même `dedup_key`.
- Aucune fonction existante modifiée.

### Non joué, à dire tel quel si ce n'est pas fait

- Refus en accès assisté (`vip_3d_set_visible`, `vip_3d_reactivate`) : écrit, pas dans le smoke.
- Interrupteur éteint pour une soirée HORS démo : lu dans le code, pas dans le smoke (périmètre démo seulement).

## Mots à valider (textes provisoires)

| Où | Texte provisoire |
|---|---|
| Notification au pro, refus (Q5) | « [à valider] » (titre et message) |
| Notification au pro, 3D en ligne | « Votre plan 3D est en ligne » / « Vos clients peuvent maintenant visiter la salle et choisir leur table en 3D. » |
| Notification au pro, coupure (club) | « Votre plan 3D est désactivé » / « Votre plan 2D a changé : vos clients voient le plan 2D jusqu'à la mise à jour de la 3D. » |
| Notification au pro, coupure (soirée d'organisateur) | « Votre plan 3D est désactivé pour cette soirée » / « Le plan 2D de la soirée a changé : vos clients voient le plan 2D. » |
| Alerte admin, demande | « Demande de plan 3D : <nom> » |
| Alerte admin, coupure | « Plan 3D coupé : <nom> » |
