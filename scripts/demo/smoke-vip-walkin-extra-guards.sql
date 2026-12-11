-- Smoke annulé de 20270109100000 (Yuno Electronic Body, club démo womber). Rien ne reste : RAISE 'SMOKE_OK' à la fin.
--  - manager@womber.fr (tables + service VIP, sans argent) : table ouverte à 0 € ou à 250 € refusée, au minimum de la
--    catégorie VIP (600 €) acceptée ;
--  - owner : 250 € accepté ;
--  - table voisine bloquée refusée ;
--  - vip_qr_open rend l'identifiant de la table.
DO $$
DECLARE
  v_ev uuid := 'a012a525-ce64-4cc2-ab81-f2715030e07d';
  v_mgr uuid := 'b165e6c1-af30-4e06-93fd-97048284730d';
  v_owner uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72';
  v_paul uuid := '563b069c-9b91-4354-92af-1421bf96c54b';
  t21 text := '1293be0e-2b53-4226-8d21-694ed1393d29';
  t24 text := 'fc102bc6-d04f-450c-901e-a92d8af0ff4e';
  t23 text := '712f0774-bee7-4fdf-afe0-126cb1b1ed28';
  v_err text; v_res jsonb; v_qr jsonb;
BEGIN
  -- 1. manager, sans minimum : refusé
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_mgr::text, true);
  v_err := NULL;
  BEGIN
    PERFORM public.vip_open_walkin(v_ev, t21, 'Smoke', 'Zero', 2, gen_random_uuid(), NULL, NULL, NULL, NULL, 0, 0);
  EXCEPTION WHEN others THEN v_err := SQLERRM; END;
  IF v_err IS DISTINCT FROM 'vip_minimum_not_allowed' THEN RAISE EXCEPTION 'manager 0 € : attendu refus, eu %', v_err; END IF;
  -- 2. manager, autre montant : refusé
  v_err := NULL;
  BEGIN
    PERFORM public.vip_open_walkin(v_ev, t21, 'Smoke', 'Autre', 2, gen_random_uuid(), NULL, NULL, NULL, NULL, 250, 250);
  EXCEPTION WHEN others THEN v_err := SQLERRM; END;
  IF v_err IS DISTINCT FROM 'vip_minimum_not_allowed' THEN RAISE EXCEPTION 'manager 250 € : attendu refus, eu %', v_err; END IF;
  -- 3. manager, minimum de la catégorie : accepté
  v_res := public.vip_open_walkin(v_ev, t21, 'Smoke', 'Categorie', 2, gen_random_uuid(), NULL, NULL, NULL, NULL, 600, 600);
  IF v_res->>'reservation_id' IS NULL THEN RAISE EXCEPTION 'manager 600 € : pas de réservation (%)', v_res; END IF;
  -- 4. owner, autre montant : accepté
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  v_res := public.vip_open_walkin(v_ev, t24, 'Smoke', 'Owner', 2, gen_random_uuid(), NULL, NULL, NULL, NULL, 250, 250);
  IF v_res->>'reservation_id' IS NULL THEN RAISE EXCEPTION 'owner 250 € : pas de réservation (%)', v_res; END IF;
  -- 5. table voisine bloquée : refusée ; libre : acceptée
  INSERT INTO public.vip_table_blocks (event_id, table_id, reason, blocked_by) VALUES (v_ev, t23, 'smoke', v_owner);
  v_err := NULL;
  BEGIN
    PERFORM public.vip_set_extra_table(v_paul, t23, true, gen_random_uuid());
  EXCEPTION WHEN others THEN v_err := SQLERRM; END;
  IF v_err IS DISTINCT FROM 'vip_table_blocked' THEN RAISE EXCEPTION 'voisine bloquée : attendu refus, eu %', v_err; END IF;
  DELETE FROM public.vip_table_blocks WHERE event_id = v_ev AND table_id = t23;
  v_res := public.vip_set_extra_table(v_paul, t23, true, gen_random_uuid());
  IF NOT (v_res->>'changed')::boolean THEN RAISE EXCEPTION 'voisine libre : pas prise (%)', v_res; END IF;
  -- 6. vip_qr_open rend l'id de la table
  -- jeton du QR démo de Paul (scripts/demo/vip-qr-demo.mjs)
  v_qr := public.vip_qr_open('a7d1b7e822dec4a08cd9faf3');
  IF (v_qr->>'ok')::boolean AND v_qr->'table'->>'id' IS NULL THEN RAISE EXCEPTION 'vip_qr_open sans id : %', v_qr; END IF;
  RAISE EXCEPTION 'SMOKE_OK walkin manager refusé 0/250 accepté 600, owner 250, voisine bloquée refusée, qr id=%', COALESCE(v_qr->'table'->>'id', '(QR démo absent)');
END $$;
