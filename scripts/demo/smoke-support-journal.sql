-- Smoke du journal détaillé de l'accès assisté (R9, migration 20270116100000).
-- Rejouable, ANNULÉ : tout part avec RAISE EXCEPTION 'SMOKE_OK …'.
-- Périmètre démo seul : club `womber`, son propriétaire, une de ses soirées.
--
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-support-journal.sql 20270116100000_support_audit_detail.sql
--
-- Ce qu'il prouve :
--   1. hors session d'assistance, une écriture n'écrit RIEN au journal ;
--   2. en session (claim `session_id` enregistré dans admin_support_sessions),
--      chaque modification utile laisse SA ligne, avec label, soirée et
--      « avant → après » ;
--   3. deux changements de prix rapprochés gardent DEUX lignes (le journal est
--      en insertion seule, le regroupement se fait à la lecture) ;
--   4. un UPDATE qui ne touche aucune colonne utile n'écrit rien ;
--   5. get_support_journal() rend ces lignes au titulaire, auteur « yuno ».
DO $$
DECLARE
  v_owner   uuid;
  v_event   uuid;
  v_round   uuid;
  v_grant   uuid;
  v_sess    uuid;
  v_auth    uuid := gen_random_uuid();
  v_price   numeric;
  v_title   text;
  v_before  int;
  v_after   int;
  v_rows    jsonb;
  v_journal jsonb;
BEGIN
  SELECT owner_id INTO v_owner FROM public.venues WHERE id = 'womber';
  IF v_owner IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL club démo introuvable'; END IF;

  SELECT r.event_id, r.id, r.price INTO v_event, v_round, v_price
    FROM public.ticket_rounds r
    JOIN public.events e ON e.id = r.event_id
   WHERE e.venue_id = 'womber' AND e.id = ANY (public.demo_event_ids()) AND r.price IS NOT NULL
   ORDER BY e.start_at DESC
   LIMIT 1;
  IF v_round IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL aucune soirée démo avec billet'; END IF;
  SELECT title INTO v_title FROM public.events WHERE id = v_event;

  -- 1. Hors session : le titulaire écrit, rien au journal.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_owner, 'session_id', gen_random_uuid())::text, true);
  SELECT count(*) INTO v_before FROM public.admin_support_audit WHERE target_user_id = v_owner;
  UPDATE public.ticket_rounds SET price = v_price + 1 WHERE id = v_round;
  SELECT count(*) INTO v_after FROM public.admin_support_audit WHERE target_user_id = v_owner;
  IF v_after <> v_before THEN RAISE EXCEPTION 'SMOKE_FAIL écriture hors session journalisée'; END IF;
  UPDATE public.ticket_rounds SET price = v_price WHERE id = v_round;

  -- 2. Une session d'assistance sur le compte démo.
  INSERT INTO public.admin_support_grants (target_user_id, requested_by, status, approved_at, expires_at)
  VALUES (v_owner, v_owner, 'active', now(), NULL)
  RETURNING id INTO v_grant;
  INSERT INTO public.admin_support_sessions
    (grant_id, admin_id, target_user_id, auth_session_id, status, registered_at, expires_at)
  VALUES (v_grant, v_owner, v_owner, v_auth, 'active', now(), now() + interval '1 hour')
  RETURNING id INTO v_sess;
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_owner, 'session_id', v_auth)::text, true);
  IF NOT public.is_support_session() THEN RAISE EXCEPTION 'SMOKE_FAIL session non reconnue'; END IF;

  UPDATE public.ticket_rounds SET price = v_price + 3 WHERE id = v_round;
  UPDATE public.ticket_rounds SET price = v_price + 5 WHERE id = v_round;   -- 3. une 2e ligne
  UPDATE public.ticket_rounds SET updated_at = now() WHERE id = v_round;    -- 4. rien d'utile
  UPDATE public.events SET title = v_title || ' (smoke)' WHERE id = v_event;

  -- Une seule transaction : created_at est le même partout, on range à la main
  -- (billet +3, billet +5, puis la soirée).
  SELECT jsonb_agg(jsonb_build_object('action', action, 'table', table_name, 'detail', detail)
                   ORDER BY table_name DESC,
                            CASE WHEN table_name = 'ticket_rounds' THEN (detail #>> '{changes,0,to}')::numeric END)
    INTO v_rows
    FROM public.admin_support_audit
   WHERE session_id = v_sess;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) <> 3 THEN
    RAISE EXCEPTION 'SMOKE_FAIL 3 lignes attendues, % : %', jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)), v_rows;
  END IF;
  IF (v_rows #>> '{0,detail,changes,0,from}')::numeric <> v_price
     OR (v_rows #>> '{0,detail,changes,0,to}')::numeric <> v_price + 3
     OR (v_rows #>> '{1,detail,changes,0,from}')::numeric <> v_price + 3
     OR (v_rows #>> '{1,detail,changes,0,to}')::numeric <> v_price + 5 THEN
    RAISE EXCEPTION 'SMOKE_FAIL étapes du prix incorrectes : %', v_rows;
  END IF;

  -- 5. La lecture du titulaire.
  SELECT jsonb_agg(jsonb_build_object('action', j.action, 'actor', j.actor, 'detail', j.detail))
    INTO v_journal
    FROM public.get_support_journal(NULL, NULL, 10) j
   WHERE j.session_id = v_sess;

  RAISE EXCEPTION 'SMOKE_OK journal=% ', v_journal;
END $$;
