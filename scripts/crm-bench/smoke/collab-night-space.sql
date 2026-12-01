DO $smoke$
DECLARE
  v_org uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9';
  v_own uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  a jsonb; b jsonb; c jsonb; d jsonb; e jsonb; f jsonb; g jsonb; t0 timestamptz;
  ms1 numeric; ms2 numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  t0 := clock_timestamp();
  a := public.get_collab_night_space('487ed847-d59b-4fb1-a717-ef8a91c1cf6e');
  ms1 := extract(milliseconds FROM clock_timestamp() - t0);
  t0 := clock_timestamp();
  b := public.get_collab_night_space('2f5bbc5d-700f-41be-998b-d9ed62211e53');
  ms2 := extract(milliseconds FROM clock_timestamp() - t0);
  c := public.get_collab_night_peek('487ed847-d59b-4fb1-a717-ef8a91c1cf6e', 'door');
  d := public.get_collab_night_peek('487ed847-d59b-4fb1-a717-ef8a91c1cf6e', 'links');
  e := public.get_collab_night_peek('487ed847-d59b-4fb1-a717-ef8a91c1cf6e', 'partners');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_own, 'role', 'authenticated')::text, true);
  f := public.get_collab_night_space('487ed847-d59b-4fb1-a717-ef8a91c1cf6e');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  g := public.get_collab_night_space('487ed847-d59b-4fb1-a717-ef8a91c1cf6e');
  RAISE EXCEPTION 'SMOKE_OK
ms upcoming=% past=%
ORG UPCOMING me=% sales=% readiness=% night=%
ORG PAST sales=% night=% recap=%
DOOR=%
LINKS=%
PARTNERS=%
OWNER me=% sales=%
STRANGER=%
BREAKDOWN=%',
    ms1, ms2, a->'me', a->'sales', a->'readiness', a->'night',
    b->'sales', b->'night', b->'recap', left(c::text, 900), left(d::text, 900), left(e::text, 600),
    f->'me', f->'sales', g, left((SELECT public.get_collab_party_breakdown('2f5bbc5d-700f-41be-998b-d9ed62211e53'))->>'totals', 600);
END
$smoke$;
