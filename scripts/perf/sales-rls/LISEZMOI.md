# Droits de lecture des ventes : preuve et mesure

Banc de `supabase/migrations/20270119100000_sales_rls_set_based.sql`, qui fait
calculer les droits de lecture de `tickets`, `table_reservations` et
`guest_list_entries` une fois par requête au lieu d'une fois par ligne, sans
changer qui lit quoi.

Tout se joue sur la prod sans rien y laisser : les lectures « avant » sont des
SELECT, tout le reste tourne dans une transaction qui finit par
`RAISE EXCEPTION 'SMOKE_OK'` (annulée). Une étape à la fois, base calme.

```bash
node scripts/perf/sales-rls/prove.mjs ids        # qui est testé (out/ids.json, jamais commité)
node scripts/perf/sales-rls/prove.mjs fn         # my_* contre leurs originales : tous les comptes × toutes les soirées
node scripts/perf/sales-rls/prove.mjs fn synth   # idem, après avoir fabriqué les cas que les données n'ont pas
node scripts/perf/sales-rls/prove.mjs before     # lignes lisibles par identité (nombre + empreinte), ~11 min
node scripts/perf/sales-rls/prove.mjs after      # mêmes lectures, migration appliquée puis annulée
node scripts/perf/sales-rls/prove.mjs compare    # un seul écart = la migration est fausse
node scripts/perf/sales-rls/prove.mjs page       # la requête exacte de la page Commandes, avant / après
```

`before` est lourd (chaque identité relit les trois tables entières sous les
anciennes policies, jusqu'à 15 s) : ne pas le lancer pendant une soirée. `after`
et `page` tiennent 2 à 3 s un verrou exclusif sur les trois tables.

## Résultat du 18/12/2026

- `fn` : 0 écart sur 131 comptes × 98 soirées ; `fn synth` : 0 écart sur
  131 comptes × 125 soirées, toutes les branches exercées.
- `compare` : 0 écart sur 54 identités × 3 tables (tous les comptes démo, tous
  les comptes réels qui portent un droit pro, le super admin, les plus gros
  acheteurs, un anonyme).
- `page` (propriétaire du club démo, temps côté base) : une page de 1 000
  billets 1,4 s → 0,17 s ; 1 000 inscrits de guest list 1,3 s → 0,3 s.
- Lecture large par un compte sans droit : billets 2,6 s → 0,1 s, guest list
  11 s (au-delà du plafond de 8 s de l'API) → 0,35 s.

## Si une règle change

Chaque fonction `my_*` est le miroir d'une fonction par ligne (liste en tête de
la migration). Une règle changée dans l'une se reporte dans l'autre, puis
`fn` et `fn synth` se rejouent : ils comparent les deux.
