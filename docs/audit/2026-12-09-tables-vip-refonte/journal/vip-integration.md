# vip-integration — assemblage de la refonte Tables VIP (journal, 09/12/2026)

Branche `claude/vip-integration-7ba7b3`, partie du socle (`edcea948`, quatrième passe). Rien poussé, rien fusionné
dans `main`, rien déployé, aucune migration appliquée (les neuf du chantier le sont déjà par l'orchestrateur).

## 0. Lu avant d'assembler

- SPEC, journal du socle jusqu'à la quatrième passe, sections « pas prouvé / demandes / décisions » des six journaux.
- Demandes des sessions déjà réglées par le socle (passes 3 et 4) : `OfflineBanner` hors `/vip-host`,
  `focusZoneIds`, moments, vente au comptoir, numéros en double, push serveur, argent masqué dans `vip_tonight`,
  `vip_event_hosts`, consigne du soir organisateur, catégories du club en lecture, ordre des catégories, droits du
  manager sur la carte, route `/q/:token`, bouton d'impression (par `import.meta.glob`), page publique sur
  `VipFloorPlan`.
- Ce qu'il reste à brancher à l'assemblage (quatrième passe) : app serveur sur `balance` + total recalculé, types
  `consumed` nullable, route / impression actives, Ce soir sur `vip_event_hosts` et `brief`, `parseVipError` et ordre
  des catégories côté Tables et tarifs, catégories `read_only`.

## 1. Fusions
