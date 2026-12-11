-- Smoke annulé de 20270108100000 : le propriétaire démo lit ses plans enregistrés, un inconnu rien.
DO $$
DECLARE n_owner int; n_other int; n_total int;
BEGIN
  SELECT count(*) INTO n_total FROM public.vip_saved_plans WHERE venue_id = 'womber';
  PERFORM set_config('request.jwt.claims', json_build_object('sub','a810aed8-1b10-4e41-b325-4bf07f657d72','role','authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n_owner FROM public.vip_saved_plans WHERE venue_id = 'womber';
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n_other FROM public.vip_saved_plans WHERE venue_id = 'womber';
  RESET ROLE;
  IF n_owner <> n_total THEN RAISE EXCEPTION 'owner lit % sur %', n_owner, n_total; END IF;
  IF n_other <> 0 THEN RAISE EXCEPTION 'inconnu lit %', n_other; END IF;
  RAISE EXCEPTION 'SMOKE_OK owner=% total=% inconnu=%', n_owner, n_total, n_other;
END $$;
