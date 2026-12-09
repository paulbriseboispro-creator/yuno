# vip-tarifs-carte — Tables et tarifs + Carte des bouteilles (journal, 09/12/2026)

Branche `claude/vip-tarifs-carte-18c62f` (socle fusionné). Rien n'est poussé, fusionné ni déployé.

## Écrit (commité)
- `src/vip/lib/rates.ts` (+ test, 16 cas) : règles pures (ce que le client paie, validation d'une catégorie, nature du changement, tarif de soirée, familles de la carte, ordre).
- `src/vip/rates/*` : catégories (créer, modifier, archiver, double validation), mode avancé (autres formules d'une zone), soirées (ouvrir / fermer, prix en % ou par catégorie, Complet global et par catégorie, aperçu client), copie des catégories d'une soirée précédente (organisateur).
- `src/vip/menu/*` : réglages, liste par famille, fiche avec photo 3:4, aperçu client (vrai `VipMenuPreview`), copie de carte (organisateur).
- Langues `rates.ts` et `menu.ts` (EN / FR / ES).

## Constats techniques
- Stockage des photos : `drink-images` n'écrit que pour le rôle `owner` / super admin ou un premier dossier = id du club. Club : `drink-images/<club>/vip-menu/` ; organisateur sans club : `event-images/<son id>/vip-menu/`. Aucune migration.
- Écriture de `vip_menu_items` : propriétaire du club ou gestionnaire de tables de la soirée seulement ; un manager de club ne peut pas modifier la carte (demande au socle).
- `compressImage` convertit en JPEG : appliqué aux seuls JPEG (une PNG / WebP transparente garderait un fond noir).
- `vip_rates_invalid` n'est pas dans les codes connus de `parseVipError` (message générique ; la validation est faite avant l'appel).
- Les frais de service du checkout (4 %, 0,99 à 25 €) sont recopiés dans `rates.ts` (non exportés par `TableCheckout`). Mode « frais absorbés » non géré dans l'aperçu.

## Reste à faire / à prouver
Types et lint, jeu en vrai (démo club puis organisateur), captures, démo propre, build, suite complète.

## Décisions pour Paul
- Choix « liste écrite / page visuelle » ajouté aux réglages de la carte (hors maquette) : sans lui les photos ne s'affichent jamais chez le client.
