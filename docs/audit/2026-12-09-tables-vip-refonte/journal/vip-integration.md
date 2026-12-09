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

Six fusions dans l'ordre demandé (reservations, plan, tarifs-carte, ce-soir, app-serveur, qr-client) : **aucun
conflit** (chaque session est restée dans ses fichiers ; le journal du socle des branches était une copie antérieure,
la version du socle a gagné d'elle-même). `tsc -p tsconfig.app.json` vert après chacune. La fusion de l'app serveur
supprime l'ancienne app hôte (`src/components/vip-service/*` sauf `ServiceFloorPlan` et `serviceTypes`,
`src/hooks/useVipNight.tsx`) : rien d'autre ne l'importait.

Note d'outillage : le worktree n'avait pas `.env.local` (lien vers celui du dépôt, non suivi) ; sans lui vitest échoue
sur « supabaseUrl is required ». Lien posé.

## 2. Quatrième passe branchée

- **App serveur, argent** (`src/vip/server/money.ts`, testé) : `moneyHidden(r)` (consommé, engagement et minimum à
  NULL et `balance` présent). Alors : jauge = 1 si minimum atteint, sinon pas de jauge ; « Après ça » = « il reste X €
  inclus » / « minimum atteint » (`leftAfter`) ; addition = « à régler » de `balance.bill_due`, sans consommé ni
  formule ; listes = « reste X € » / « Min. ✓ » ; formule masquée dans la fiche client. Avec droit d'argent, « à
  régler » prend aussi `bill_due` (différence D3 comprise). Total d'une commande = `orderTotal(o)` (base, sinon ses
  lignes). Temps réel : sans droit d'argent, une consommation relit la soirée au lieu d'ajouter un montant à `consumed`.
- **Ce soir** : serveurs par `vip_event_hosts` (invités qui n'ont rien fait compris, Console exclue), consigne du soir
  lue dans `vip_tonight.brief` et écrite par `vip_set_event_brief` : l'organisateur sans club a enfin la sienne.
- **Tables et tarifs** : ordre des catégories (pastilles + flèches, `vip_reorder_categories`) ; soirée d'organisateur
  chez un club : les catégories du club en lecture (`read_only`) sous le message existant.
- `parseVipError` : les écrans passent tous par `VipRpcError.i18nKey`, les nouveaux codes sont couverts par le socle.
- Route `/q/:token` et bouton « Imprimer les QR des tables » : actifs par `import.meta.glob` dès que les fichiers sont
  là (vérifié au build, section 3).
