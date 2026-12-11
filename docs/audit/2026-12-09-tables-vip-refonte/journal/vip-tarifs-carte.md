# vip-tarifs-carte — Tables et tarifs + Carte des bouteilles (journal, 09/12/2026)

Branche `claude/vip-tarifs-carte-18c62f` (socle fusionné). Rien n'est poussé, fusionné ni déployé. Aucune migration écrite.

## Fait (commité)
- `src/vip/lib/rates.ts` (+ test, 16 cas) : ce que le client paie (acompte, frais 4 % bornés 0,99–25 €, reste au club), validation d'une catégorie, nature d'un changement (création / baisse de prix / conditions / simple habillage), tarif de soirée, familles et ordre de la carte, validation d'une bouteille.
- **Tables et tarifs** (`src/vip/rates/*`) : catégories (créer, modifier, archiver, double validation qui dit ce qui change et ce qui ne change pas, nombre de réservations payées à venir), mode avancé replié (autres formules d'une zone, modifiables, rien retiré), soirées (ouvrir / fermer, prix de la soirée en % ou par catégorie, « Complet » global et par catégorie, aperçu de ce que le client paie et de ce que le pro touche), organisateur : catégories de la soirée, « repartir d'une soirée précédente », message clair pour une soirée d'un club.
- **Carte des bouteilles** (`src/vip/menu/*`) : trois réglages (via `vip_set_menu_settings`, double validation), liste par famille (prix au clic, visible aux clients, en stock / rupture, ordre, commandée ce mois), fiche (photo recadrée 3:4 avec l'éditeur existant, brand, volume, diluant), aperçu client = vrai `VipMenuPreview`, copie de la carte d'une soirée précédente (organisateur).
- Langues `rates.ts` et `menu.ts` (EN / FR / ES).

## Prouvé (joué en vrai avec les comptes démo, front local branché à la prod)
- Club démo, par mes écrans : Silver → **Floor** (300 €, 5 pl., acompte 100), Gold → **VIP** (600, 6, 200), Platinium → **Ultra VIP** (1 500, 10, 500), couleurs de la maquette. Les identifiants ne changent pas ; la double validation a affiché « 1 réservation payée à venir » et la page publique de réservation affiche « FLOOR ».
- Création puis archivage d'une catégorie d'essai (puis suppression de sa ligne par la clé serveur pour laisser la démo propre).
- Prix de soirée +50 % sur « Yuno Reggaeton Party » : la page publique de réservation affiche Prix total 450 € (300 × 1,5), acompte 100 €, frais 4 €, « Reste 350 € à régler au club » — identique à mon aperçu. Remis aux tarifs habituels ensuite.
- Fermer puis rouvrir les tables de « La Nikoumouk » (état final : ouvertes).
- Carte : bouteille avec photo créée (club : `drink-images/womber/vip-menu/…`), cachée aux clients → disparaît de `get_table_menu` (21 → 20 références), visible côté serveur ; puis retirée. Organisateur : même chose sur « Rooftop Session » (`event-images/<id>/vip-menu/…`), photo vue dans la liste et l'aperçu, puis retirée.
- Types 0 erreur, lint 0 erreur (337 avertissements préexistants), `npx vitest run` 221 fichiers / 2 536 tests verts, `npm run build` OK.
- Captures (`captures-tarifs-carte/`, WebP ≤ 1280 px) : club et organisateur, clair et sombre, plus le club au téléphone (sombre).

## Pas prouvé
- Pas de captures « téléphone » côté organisateur ni « clair » au téléphone ; pas de capture du détail replié d'une soirée (aperçu client par catégorie) ni du mode avancé (aucun compte démo club n'a plusieurs formules actives par zone ; la zone Diamond a une formule non marquée).
- Compte manager : aucun compte démo manager (comme le socle).
- Mode « frais absorbés » du club non géré dans l'aperçu de ce que le client paie.
- Aucun paiement réel de table avec un prix de soirée (le calcul public a été lu, pas payé).
- Le démo organisateur n'a pas de soirée à venir sans club (« Rooftop Session » est passée) : l'écran a été joué dessus malgré tout.

## Demandes au socle
- `vip_menu_items` : seule policy d'écriture = propriétaire du club ou `can_manage_event_tables`. Un **manager de club** ne peut donc pas modifier la carte (alors que `vip_set_menu_settings` l'accepte). À ouvrir si le manager doit gérer la carte.
- Bucket `drink-images` : seul un `owner` ou un premier dossier = id du club écrit. Contourné sans migration (voir plus bas) ; un manager ne peut pas téléverser non plus.
- `parseVipError` ne connaît pas `vip_rates_invalid` ni `vip_category_not_found` (message générique). Le client valide avant l'appel.
- `vip_categories(event)` ne rend que les zones event-scopées : une soirée d'organisateur qui se tient dans un club n'a pas de catégories à régler ici (message affiché).
- L'ordre des catégories (`position`) n'est pas modifiable depuis mon écran (`vip_save_category` le permet, `p_position`). Après renommage la démo s'affiche VIP, Ultra VIP, Floor, Diamond.

## Choix techniques
- Photos : club → `drink-images/<club>/vip-menu/` ; organisateur sans club → `event-images/<son id>/vip-menu/` (les seuls dossiers que les policies de stockage leur ouvrent). WebP transparent 3:4 (même rendu que la carte client).
- `compressImage` (JPEG) n'est appliqué qu'aux photos JPEG : une PNG / WebP transparente perdrait sa transparence.
- Une bouteille déjà commandée n'est pas supprimée (clé étrangère) : elle est mise en rupture et cachée, et le message le dit.
- Les frais de service du checkout (4 %, 0,99–25 €) sont recopiés dans `rates.ts` (non exportés par `TableCheckout`).

## Décisions pour Paul
- Réglage « Liste écrite / Page visuelle avec photos » ajouté à la carte (hors maquette) : sans la page visuelle, les photos ne s'affichent jamais chez le client. Le mot est à valider.
- Diamond (2 tables, 800 €) : gardée telle quelle dans la démo. À fondre dans Floor depuis Plan de salle si Paul veut coller à la maquette (3 catégories).
- Libellés proposés : « Règle au club » (maquette), « Complet », « Prix de la soirée : +50 % » (maquette), « En stock » / « Cachée aux clients » (nouveaux).
