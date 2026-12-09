-- Règle D3 sur un plan où une table n'a qu'une CATÉGORIE (docs/audit/2026-11-24-tables-vip/DECISIONS.md) :
--   « Libre dans la même formule. Vers une autre : le pro choisit surclassement offert ou différence à régler sur place
--     (affiché sur la résa et dans l'e-mail). Jamais de nouveau débit en ligne. »
-- vip_set_table_placement n'exigeait l'ajustement que si la table du plan portait un packId différent de la formule de la
-- réservation. Les tables du nouveau plan (numéro + catégorie) et celles du club démo n'ont qu'un zoneId : un déplacement
-- vers une autre catégorie passait sans ajustement, placement_adjustment restait NULL, ni l'écran ni l'e-mail ne le disaient.
--
-- Correctif : table SANS packId → on compare son zoneId à la catégorie (zone_id) de la réservation ; catégorie différente
-- = changement de formule (formule cible : _vip_zone_default_pack), p_adjustment exigé comme aujourd'hui
-- (formula_change_requires_adjustment YU005 ; 'upgrade_free' | 'pay_on_site' + montant), mêmes colonnes écrites
-- (placement_adjustment, placement_adjustment_amount), donc même affichage et même e-mail (send-vip-confirmation).
-- Le sens du prix ne compte pas (D3 ne distingue pas) : vers une catégorie moins chère, le pro choisit aussi
-- (« surclassement offert » sans montant, ou une différence de 0 €). Même catégorie : libre. Table avec packId : inchangé.
-- vip_install_table passe par vip_set_table_placement : couvert. vip_open_walkin crée une réservation dans la catégorie
-- choisie (pas un déplacement) : non concerné. Patch ciblé de la définition VIVANTE (pas de recopie).

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION pg_temp.vip_patch(p_fn regprocedure, p_pairs text[])
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text := pg_get_functiondef(p_fn);
  i int;
BEGIN
  FOR i IN 1 .. array_length(p_pairs, 1) BY 2 LOOP
    IF position(p_pairs[i] IN v_def) = 0 THEN
      RAISE EXCEPTION 'vip_patch: texte introuvable dans % : %', p_fn, left(p_pairs[i], 80);
    END IF;
    v_def := replace(v_def, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v_def;
END;
$$;

SELECT pg_temp.vip_patch('public.vip_set_table_placement(uuid, text, text, text, numeric, text)'::regprocedure, ARRAY[
'    v_needs_adjustment := v_bound IS NOT NULL;
  END IF;
',
'    v_needs_adjustment := v_bound IS NOT NULL;
  END IF;
  -- D3 par catégorie (20270104100000) : table sans formule liée, d''une autre catégorie que la réservation = changement
  -- de formule (formule cible : _vip_zone_default_pack de sa catégorie). Même catégorie, ou table sans catégorie : libre.
  IF NOT v_needs_adjustment
     AND NULLIF(v_table->>''packId'', '''') IS NULL
     AND r.zone_id IS NOT NULL
     AND COALESCE(v_table->>''zoneId'', '''') ~* ''^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$''
     AND (v_table->>''zoneId'')::uuid <> r.zone_id THEN
    v_needs_adjustment := true;
  END IF;
']);
