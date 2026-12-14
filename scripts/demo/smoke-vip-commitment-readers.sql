-- Smoke de 20270113100000_vip_commitment_readers.sql, en transaction ANNULÉE (RAISE EXCEPTION 'SMOKE_OK …').
--   avant  : node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-commitment-readers.sql
--   après  : node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-commitment-readers.sql 20270113100000_vip_commitment_readers.sql
-- Club démo `womber`, propriétaire owner@womber.fr. Rend les chiffres des deux fonctions d'analyse (à comparer
-- avant / après) ; après la migration, vérifie aussi la porte vip_reservation_commitments.
DO $$
DECLARE
  v_owner uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';   -- owner@womber.fr
  v_bouncer uuid := 'c9559229-023c-470e-b5e2-339c0708b061'; -- bouncer@womber.fr (ne voit pas l'argent)
  v_after boolean := to_regprocedure('public.vip_reservation_commitments(uuid[])') IS NOT NULL;
  v_ids uuid[];
  a jsonb; s jsonb; v_n int; v_bad int; v_sum numeric; v_ok boolean; v_txt text;
  out text := CASE WHEN to_regprocedure('public.vip_reservation_commitments(uuid[])') IS NOT NULL THEN 'APRÈS' ELSE 'AVANT' END || ' | ';
BEGIN
  -- Réservations du club démo (soirées du club ou accueillies par lui).
  SELECT array_agg(tr.id) INTO v_ids
    FROM public.table_reservations tr JOIN public.events e ON e.id = tr.event_id
   WHERE 'womber' IN (e.venue_id, e.partner_venue_id);

  -- D'où vient l'écart : réservations payées qui ont une consommation servie, et dont l'engagement ≠ la colonne.
  SELECT format('écarts engagement≠colonne parmi les tables servies : en ligne (colonne 0) %s, manuelles %s, surclassées %s | ',
           count(*) FILTER (WHERE COALESCE(tr.minimum_spend, 0) = 0 AND COALESCE(tr.purchase_source, '') <> 'manual'),
           count(*) FILTER (WHERE COALESCE(tr.purchase_source, '') = 'manual'),
           count(*) FILTER (WHERE tr.minimum_spend > 0 AND tr.placement_adjustment = 'pay_on_site'))
    INTO v_txt
    FROM public.table_reservations tr
   WHERE tr.id = ANY (v_ids) AND tr.status = 'paid'
     AND EXISTS (SELECT 1 FROM public.vip_consumption_facts f WHERE f.table_reservation_id = tr.id)
     AND public._vip_reservation_commitment(tr.id) IS DISTINCT FROM COALESCE(tr.minimum_spend, 0);
  out := out || v_txt;

  -- Les deux fonctions d'analyse, lues comme le propriétaire.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  a := public.get_vip_consumption_analytics('womber');
  IF (a->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'analytics refusée %', a; END IF;
  out := out || format('conso VIP : totals.revenue %s · upsell %s | ', a->'totals'->>'revenue', a->'upsell');
  s := public.tix_ana_sales('womber', NULL, '12m', NULL, 'all', 'tables');
  out := out || format('Analyses tables 12 m : %s | ', (SELECT jsonb_path_query_first(s, '$.**.min_spend')));
  out := out || format('n %s, engagé %s | ', (SELECT jsonb_path_query_first(s, '$.**.tables_block.n')), (SELECT jsonb_path_query_first(s, '$.**.tables_block.engaged')));

  IF v_after THEN
    -- Propriétaire : une ligne par réservation, égale au calcul du Service VIP.
    EXECUTE 'SELECT count(*), count(*) FILTER (WHERE c.commitment IS DISTINCT FROM public._vip_reservation_commitment(c.reservation_id)), sum(c.commitment)
               FROM public.vip_reservation_commitments($1) c' INTO v_n, v_bad, v_sum USING v_ids;
    IF v_n <> cardinality(v_ids) OR v_bad <> 0 THEN RAISE EXCEPTION 'porte propriétaire : % lignes sur %, % fausses', v_n, cardinality(v_ids), v_bad; END IF;
    out := out || format('porte propriétaire %s réservations, somme %s | ', v_n, v_sum);

    -- Pas de régression pour une réservation ajoutée à la main : engagement = ce que la colonne affichait
    -- (hors surclassement réglé sur place, où l'engagement ajoute la différence).
    EXECUTE 'SELECT count(*) FROM public.vip_reservation_commitments($1) c JOIN public.table_reservations tr ON tr.id = c.reservation_id
              WHERE tr.minimum_spend > 0 AND tr.minimum_override IS NULL AND tr.placement_adjustment IS DISTINCT FROM ''pay_on_site''
                AND c.commitment <> tr.minimum_spend' INTO v_bad USING v_ids;
    IF v_bad <> 0 THEN RAISE EXCEPTION '% réservations manuelles changent de minimum', v_bad; END IF;

    -- Le videur du club ne voit pas l'argent : aucune ligne.
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_bouncer, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_bouncer::text, true);
    EXECUTE 'SELECT count(*) FROM public.vip_reservation_commitments($1)' INTO v_n USING v_ids;
    IF v_n <> 0 THEN RAISE EXCEPTION 'le videur lit % engagements', v_n; END IF;

    -- Un inconnu : aucune ligne.
    PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
    EXECUTE 'SELECT count(*) FROM public.vip_reservation_commitments($1)' INTO v_n USING v_ids;
    IF v_n <> 0 THEN RAISE EXCEPTION 'un inconnu lit % engagements', v_n; END IF;

    -- Sans session : aucune ligne.
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    EXECUTE 'SELECT count(*) FROM public.vip_reservation_commitments($1)' INTO v_n USING v_ids;
    IF v_n <> 0 THEN RAISE EXCEPTION 'sans session : % engagements', v_n; END IF;

    -- Rôle service (edge, cron) : tout.
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
    PERFORM set_config('request.jwt.claim.role', 'service_role', true);
    EXECUTE 'SELECT count(*) FROM public.vip_reservation_commitments($1)' INTO v_n USING v_ids;
    IF v_n <> cardinality(v_ids) THEN RAISE EXCEPTION 'service : % lignes sur %', v_n, cardinality(v_ids); END IF;

    -- Droits : anon n'exécute pas la porte ; les helpers privés restent privés.
    SELECT has_function_privilege('anon', 'public.vip_reservation_commitments(uuid[])', 'EXECUTE')
        OR has_function_privilege('authenticated', 'public._vip_reservation_commitment(uuid)', 'EXECUTE')
        OR has_function_privilege('authenticated', 'public.tix_ana_sales__core(text, uuid, text, uuid, text, text, uuid)', 'EXECUTE')
        OR NOT has_function_privilege('authenticated', 'public.get_vip_consumption_analytics(text, uuid, timestamptz, timestamptz, text, uuid)', 'EXECUTE')
      INTO v_ok;
    IF v_ok THEN RAISE EXCEPTION 'droits inattendus'; END IF;
    out := out || 'videur 0, inconnu 0, sans session 0, service tout, droits OK | ';
  END IF;

  RAISE EXCEPTION 'SMOKE_OK %', out;
END $$;
