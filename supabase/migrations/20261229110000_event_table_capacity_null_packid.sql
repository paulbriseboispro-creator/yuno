-- Vague D (vérification des analyses P4.9) : _event_table_capacity ne comptait pas les tables dont le plan
-- porte "packId": null (ce que l'éditeur écrit pour une table sans formule fixée) : la clé existe, donc la
-- branche « pas de packId » ne les voyait pas. Une soirée élite au plan de 43 tables rendait une capacité
-- inconnue (NULL) : plus de jauge ni de pourcentage dans les analyses. Même lecture que reserve_table_slot
-- et vip_set_table_placement : un packId absent, null ou vide = table sans formule fixée.
-- Patch ciblé de la définition VIVANTE ; échoue si le motif attendu n'y est plus.
DO $m$
DECLARE
  v_oid oid;
  v_def text;
  v_new text;
BEGIN
  SELECT p.oid INTO v_oid FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_event_table_capacity'
     AND pg_get_function_identity_arguments(p.oid) = 'p_event_id uuid';
  IF v_oid IS NULL THEN RAISE EXCEPTION '_event_table_capacity introuvable'; END IF;
  v_def := pg_get_functiondef(v_oid);
  v_new := replace(v_def,
    $old$OR (NOT (t ? 'packId')$old$,
    $new$OR (NULLIF(t->>'packId', '') IS NULL$new$);
  IF v_new = v_def THEN
    RAISE EXCEPTION '_event_table_capacity : motif « NOT (t ? ''packId'') » introuvable';
  END IF;
  EXECUTE v_new;
END
$m$;
-- Droits inchangés : CREATE OR REPLACE conserve l'ACL en place.
