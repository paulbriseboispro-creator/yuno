# Journal du lot D (admin des plans 3D, Pros › Plans 3D)

Branche : `claude/inspiring-feistel-523752` (partie de `claude/resa-3d-mise-en-place-fc3ff6`, avec la suite du socle
`claude/stoic-lehmann-1f5c89` fusionnée). Rien de poussé, aucune migration appliquée.

## Fait (14/12)

| Livrable | Où |
|---|---|
| Migration (NON appliquée) | `supabase/migrations/20270112100000_vip_3d_switch.sql` : `admin_vip_3d_set_enabled(p_enabled, p_reason)` (interrupteur `app_settings.vip_3d_enabled`, motif ≥ 4 caractères, ligne `admin_audit_log` `platform_switch_set` / `vip_3d_enabled`) et `admin_vip_3d_plan_drift()` (plan changé depuis la demande, pour la liste). REVOKE / GRANT explicites |
| Smoke annulé | `scripts/demo/smoke-vip-3d-admin.sql` |
| Liste (a1) | `src/admin/pros/plans3d/Plans3dPage.tsx` : filtres `?f=`, `?open=<demande>`, `?package=<paquet>`, plans 3D sans demande, interrupteur général sous le tableau |
| Demande (a2) | `RequestView.tsx` (demande, plan 2D à reproduire, historique), `Delivery.tsx` (dépôt, pré-contrôle, envoi, rapport, activer / désactiver), `CheckReport.tsx`, `CardTitle.tsx` |
| Interrupteur | `EnabledSwitch.tsx` (fenêtre à motif, rappel du second verrou `VIP_3D_LIVE`) |
| Fiche d'un pro | `AccountVip3dLine.tsx`, une ligne dans `AccountPage.tsx` (rien si le pro n'a jamais demandé de 3D) |
| Règles pures | `model.ts` (filtres, états, portée, export .zip, pré-contrôle, dates de la maquette), `words.ts`, `data.ts` |
| Textes ×3 | `src/i18n/locales/admin/modules/plans3d.ts` |
| Tests | `src/admin/pros/__tests__/plans3d.test.ts` (20) |
| Captures | `captures/lot-d/` : `a1-{fr,en,es}-{dark,light}`, `a2-…` (paquet contrôlé), `a2-drop-fr-dark` (pré-contrôle d'un dossier déposé), `a2-refuse-fr-dark`, `a1-switch-fr-dark`, et `a1-compare` / `a2-compare` (maquette à gauche, écran réel à droite) |

Choix : **une fonction à part** pour l'interrupteur plutôt qu'étendre `admin_set_platform_switch` : aucune réécriture
de la porte vivante de la maintenance et des paiements, codes d'erreur de la famille 3D, même forme de journal.

## Prouvé

- **Migration + smoke répétés trois fois sur la base liée dans UNE transaction annulée** (base au calme avant, socle et
  suite déjà en prod). Dernière sortie : `SMOKE_OK vip-3d-admin : interrupteur et écart des plans : sans droit refusés,
  sans motif refusé, allumé puis éteint, 2 lignes au journal · demande listée (plan inchangé), ouverte, passée en
  fabrication, notée · paquet enregistré (1 avertissement), activé, demande livrée · coupé par Yuno (le club ne rallume
  pas), rallumé, 4 lignes au journal (interrupteur au départ : f)`. Périmètre démo (`womber`) seulement.
- `npx vitest run src/admin src/vip` : 29 fichiers, 435 tests verts. `npm run lint` : 0 erreur. `npm run build` : vert.
  `tsc -p tsconfig.app.json` : aucune erreur dans les fichiers du lot.
- **Écrans vus en vrai** sur un banc local (AdminApp complet, coquille comprise, client Supabase simulé, supprimé après) :
  liste, demande, paquet contrôlé, dépôt d'un dossier avec deux fichiers manquants (envoi grisé), fenêtre de refus,
  fenêtre de l'interrupteur. Trois langues en entier et deux thèmes : aucune clé brute. Envoi simulé jusqu'à
  l'enregistrement sans erreur.

## Non prouvé

- **Vrai téléversement dans le seau `vip-3d`** (policies `storage.objects`, 50 Mo, types, cache d'un an) et parcours
  cliqué par un super admin. Recette pour Paul, sur la démo `womber`, une fois la migration appliquée :
  1. Console du club démo › Plan de salle › 3D : « Demander mon plan 3D » (ou la demande existe déjà).
  2. `/admin/pros/plans-3d` : la ligne apparaît ; l'ouvrir ; « Passer en fabrication » ; « Télécharger le plan (.zip) »
     (plan.json, tables.csv, empreinte).
  3. Glisser le dossier du paquet Casanova au format v1 (lot E), dont `manifest.json` porte l'empreinte de
     `fingerprint.txt` ; le rapport doit être vert (une table sans vue assise = ligne ambre, pas bloquante) ;
     « Envoyer et contrôler » ; vérifier dans Supabase › Storage › `vip-3d/v-womber/<paquet>/` les fichiers.
  4. « Activer » avec un motif ; la notification « Votre plan 3D est en ligne » arrive au club ; « Désactiver » ; « Rallumer ».
- **Aperçu client** : le calque du lot A n'est pas dans cette branche ; le bouton est masqué tant que
  `src/vip/plan3d/preview/AdminPreview.tsx` (export par défaut `({ vip3d, onClose })`) n'existe pas. Contrat à respecter
  par le lot A.
- **Ligne 3D de la fiche d'un pro** : compilée et testée en type, pas vue à l'écran (le banc ne simulait pas `admin_account`).
- Photo de fond dans le .zip : récupérée par `fetch` de son adresse publique, non jouée.

## Écarts avec la maquette (a1, a2)

- **Kit de l'admin** : titre de page à 22 px avec son filet rouge, filtres en pastilles rondes, états en pastille sans
  cadre, cartes du kit ; la coquille (barre latérale, fil d'Ariane du haut) est la vraie.
- **Table sans vue assise = avertissement ambre (!)**, pas une croix rouge, et « Activer » reste possible : plan 2.8
  (« D9 : simple ») l'emporte sur la maquette qui la bloquait.
- **Deux temps** : déposer → « Envoyer et contrôler » (la base doit voir les fichiers dans le seau) → « Activer ». La
  maquette montrait « Aperçu client » et « Activer » directement après le dépôt.
- **Ajouts** demandés hors maquette : bouton « Refuser » (D7, motif obligatoire), mention « Organisateur » sous le nom
  d'une ligne d'organisateur, pastille « Plan changé depuis la demande », section « 3D pour les clients »
  (interrupteur général) et « Plans 3D sans demande » sous le tableau.
- Phrase sous « Activer » : « notification au pro » au lieu de « au club » (les organisateurs reçoivent aussi la 3D).
- L'en-tête de colonne garde « Club » (maquette) alors que la liste compte aussi des organisateurs.

## Mots à valider

| Où | Texte provisoire |
|---|---|
| État « refusée » (Q5) : filtre, état, historique | `adm.p3d.st.refused.TODO` / `adm.p3d.f.refused` = « [à valider] » (3 langues) |
| Bouton | « Refuser » ; fenêtre « Refuser cette demande ? » ; toast « Demande refusée » |
| Interrupteur | « 3D pour les clients », « Allumée », « Éteinte (démo seulement) », « Allumer », « Éteindre », et le rappel du second verrou |
| Livraison | « Envoyer et contrôler », « Rallumer », « Coupée par Yuno », « Plans 3D sans demande » |
| Fiche d'un pro | « Plan 3D », « Voir dans Plans 3D » |
