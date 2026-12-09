-- Smoke de 20270107100000_vip_reservation_minimum.sql, en transaction ANNULÉE (RAISE EXCEPTION 'SMOKE_OK …').
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-reservation-minimum.sql 20270107100000_vip_reservation_minimum.sql
--   (ou migration + smoke concaténés dans un seul appel à l API de requête). Joué le 10/12 : SMOKE_OK.
-- Réservation démo payée en ligne (800 € de table, 800 € d'acompte), propriétaire du club démo.
DO $$
DECLARE
  v_res uuid := '040c788b-34fa-400b-a151-40550921a830';
  v_ev uuid := '6c3f9b60-e085-4f51-a301-fceacdbcf034';
  v_owner uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  v_req uuid := gen_random_uuid();
  b jsonb; t jsonb; o jsonb; o2 jsonb; v_log int; v_ok boolean;
  out text := '';
BEGIN
  -- 0. État de départ : engagement 800, payé 800, rien consommé.
  b := public._vip_table_balance(v_res);
  out := out || format('départ %s | ', b);
  IF (b->>'bill_due')::numeric <> 0 OR (b->>'included_left')::numeric <> 800 THEN RAISE EXCEPTION 'départ inattendu %', b; END IF;

  -- 1. D-P4-2 : un remboursement partiel de 300 € fait payer 300 € sur place (payé en ligne net = 500).
  UPDATE public.table_reservations SET refund_amount = 300 WHERE id = v_res;
  b := public._vip_table_balance(v_res);
  out := out || format('remb300 %s | ', b);
  IF (b->>'bill_due')::numeric <> 300 THEN RAISE EXCEPTION 'bill_due ne déduit pas le remboursement : %', b; END IF;

  -- 2. Le propriétaire passe le minimum à 500 € (geste rejouable).
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  SET LOCAL ROLE authenticated;
  o := public.vip_set_reservation_minimum(v_res, 500, v_req);
  o2 := public.vip_set_reservation_minimum(v_res, 500, v_req);   -- rejoué : même réponse, pas de 2e trace
  IF o <> (o2 - 'replayed') OR (o2->>'replayed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'rejeu différent % / %', o, o2; END IF;
  b := o->'balance';
  out := out || format('min500 %s | ', b);
  IF (b->>'included_left')::numeric <> 500 OR (b->>'bill_due')::numeric <> 0 THEN RAISE EXCEPTION 'min 500 inattendu %', b; END IF;
  t := public.vip_tonight(v_ev, NULL);
  SELECT x INTO t FROM jsonb_array_elements(t->'reservations') x WHERE x->>'id' = v_res::text;
  IF (t->>'commitment')::numeric <> 500 OR (t->>'minimum_override')::numeric <> 500 OR (t->>'commitment_default')::numeric <> 800 THEN
    RAISE EXCEPTION 'vip_tonight ne suit pas %', t; END IF;

  -- 3. Écriture directe refusée (seule la RPC écrit minimum_override).
  BEGIN
    UPDATE public.table_reservations SET minimum_override = 10 WHERE id = v_res;
    v_ok := false;
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'écriture directe acceptée'; END IF;

  -- 4. Lever le minimum : plus de reste inclus, plus de « minimum atteint », minimum_lifted.
  o := public.vip_set_reservation_minimum(v_res, 0, gen_random_uuid());
  b := o->'balance';
  out := out || format('levé %s | ', b);
  IF b->'included_left' <> 'null'::jsonb OR (b->>'minimum_lifted')::boolean IS NOT TRUE OR (b->>'bill_due')::numeric <> 0 THEN
    RAISE EXCEPTION 'levée inattendue %', b; END IF;

  -- 5. Retour à la règle normale.
  o := public.vip_set_reservation_minimum(v_res, NULL, gen_random_uuid());
  IF (o->>'commitment')::numeric <> 800 THEN RAISE EXCEPTION 'reset inattendu %', o; END IF;

  -- 6. Montant invalide refusé.
  BEGIN
    PERFORM public.vip_set_reservation_minimum(v_res, -1, gen_random_uuid());
    RAISE EXCEPTION 'négatif accepté';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  RESET ROLE;

  -- 7. Un inconnu est refusé.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', (gen_random_uuid())::text, true);
  BEGIN
    PERFORM public.vip_set_reservation_minimum(v_res, 100, gen_random_uuid());
    RAISE EXCEPTION 'inconnu accepté';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- 8. Traces : 3 lignes (levé, changé, reset), console ou staff.
  SELECT count(*) INTO v_log FROM public.vip_activity WHERE reservation_id = v_res AND kind IN ('minimum_lifted', 'minimum_changed', 'minimum_reset');
  IF v_log <> 3 THEN RAISE EXCEPTION 'traces : % au lieu de 3', v_log; END IF;

  -- 9. D-I6 : manager@womber.fr en « Service VIP » seul (lancer `create-manager-account.mjs --service` avant) :
  --    lit Ce soir et la Vue d'ensemble, jamais l'argent, jamais la carte ni les gestes « tables ».
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'b165e6c1-af30-4e06-93fd-97048284730d', 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', 'b165e6c1-af30-4e06-93fd-97048284730d', true);
  IF EXISTS (SELECT 1 FROM public.manager_permissions WHERE user_id = 'b165e6c1-af30-4e06-93fd-97048284730d' AND venue_id = 'womber'
               AND can_manage_vip_service AND NOT can_manage_tables) THEN
    t := public.vip_tonight(v_ev, 1);
    IF (t->>'money_visible')::boolean THEN RAISE EXCEPTION 'manager service voit l''argent'; END IF;
    PERFORM public.vip_overview('womber', NULL, 5);
    PERFORM public.vip_event_hosts(v_ev);
    BEGIN
      PERFORM public.vip_menu_admin('womber', NULL);
      RAISE EXCEPTION 'carte ouverte au manager service';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM public.vip_set_reservation_minimum(v_res, 10, gen_random_uuid());
      RAISE EXCEPTION 'minimum ouvert au manager service';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    out := out || 'manager service OK | ';
  ELSE
    out := out || 'manager service NON TESTÉ (permissions) | ';
  END IF;

  RAISE EXCEPTION 'SMOKE_OK %', out;
END $$;
