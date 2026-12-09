-- Tables VIP, intégration (D-I2 et D-P4-2, décisions déléguées par Paul le 10/12). Additive, patchs ciblés des
-- définitions VIVANTES (pas de recopie). Contenu :
--   1. « Lever le minimum » / « Modifier le minimum » d'une réservation : colonne table_reservations.minimum_override
--      (NULL = la règle normale : prix de la table + différence à régler sur place ; 0 = minimum levé ; > 0 = minimum
--      choisi), écrite par la seule RPC vip_set_reservation_minimum (gardée, rejouable, tracée dans vip_activity).
--      L'ancienne page écrivait table_reservations.minimum_spend en direct ; minimum_spend reste tenu en miroir pour
--      les anciens écrans tant qu'ils vivent.
--   2. Engagement d'une réservation = UNE règle, _vip_reservation_commitment, lue par la balance (serveur, page QR) et
--      par vip_tonight.commitment (Console).
--   3. D-P4-2 : bill_due déduit le remboursement partiel (payé en ligne = acompte − déjà remboursé).
--   4. Page QR : « Il vous reste X € inclus » suit la même balance (elle ignorait la différence D3 et ignorera un
--      minimum levé ou modifié sinon).
--   5. Compte démo manager (D-I3) : le CHECK des liens d'aperçu démo accepte la cible « manager ».
--   6. D-I6 : un manager qui n'a que « Service VIP » (manager_permissions.can_manage_vip_service) travaille le service
--      comme un hôte VIP : Vue d'ensemble, Ce soir, Réservations, équipe. Avant, AUCUNE porte VIP ne lisait ce droit
--      (refus partout). Plan, Tables et tarifs et la carte restent aux droits « tables ».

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

-- ── 1. La colonne ─────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.table_reservations ADD COLUMN IF NOT EXISTS minimum_override numeric;
DO $$ BEGIN
  ALTER TABLE public.table_reservations
    ADD CONSTRAINT table_reservations_minimum_override_chk CHECK (minimum_override IS NULL OR minimum_override >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Un client (Console, app) n'écrit jamais minimum_override en direct : seulement par la RPC (trace + droits d'argent).
-- INVOKER et sur current_user : un trigger de garde DEFINER se désactiverait lui-même.
CREATE OR REPLACE FUNCTION public.guard_table_reservation_minimum_override()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.minimum_override IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.minimum_override END)
     AND current_user IN ('authenticated', 'anon')
     AND COALESCE(current_setting('yuno.vip_minimum_write', true), '') <> 'on' THEN
    RAISE EXCEPTION 'minimum_override_rpc_only' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_table_reservation_minimum_override ON public.table_reservations;
CREATE TRIGGER trg_guard_table_reservation_minimum_override
  BEFORE INSERT OR UPDATE OF minimum_override ON public.table_reservations
  FOR EACH ROW EXECUTE FUNCTION public.guard_table_reservation_minimum_override();

-- ── 2. Engagement : une seule règle ───────────────────────────────────────────────────────────────────────────────────
-- Normal = prix de la table + différence à régler sur place (D3, un surclassement offert n'ajoute rien).
-- Choisi par l'équipe = minimum_override (0 = levé).
CREATE OR REPLACE FUNCTION public._vip_reservation_commitment(p_reservation_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT round(COALESCE(tr.minimum_override,
                        GREATEST(COALESCE(tr.total_price, 0), 0)
                        + CASE WHEN tr.placement_adjustment = 'pay_on_site'
                               THEN GREATEST(COALESCE(tr.placement_adjustment_amount, 0), 0) ELSE 0 END), 2)
    FROM public.table_reservations tr WHERE tr.id = p_reservation_id;
$$;
REVOKE ALL ON FUNCTION public._vip_reservation_commitment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_reservation_commitment(uuid) TO service_role;

-- ── 3. Balance (serveur, page QR) : minimum choisi + remboursement partiel ────────────────────────────────────────────
--   included_left   = engagement − consommé, jamais négatif (NULL sans engagement ou minimum levé) ;
--   minimum_reached = consommé ≥ engagement (NULL sans engagement ou minimum levé) ;
--   bill_due        = max(consommé, engagement) − payé en ligne NET (acompte − déjà remboursé), jamais négatif ;
--   minimum_lifted  = l'équipe a levé le minimum (true) ; sinon false.
CREATE OR REPLACE FUNCTION public._vip_table_balance(p_reservation_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH r AS (
    SELECT public._vip_reservation_commitment(tr.id) AS commitment,
           tr.minimum_override = 0 AS lifted,
           CASE WHEN tr.payment_mode = 'on_site' OR tr.purchase_source IN ('manual', 'walkin') THEN 0
                ELSE GREATEST(COALESCE(tr.deposit, 0) - COALESCE(tr.refund_amount, 0), 0) END AS paid_online,
           (SELECT COALESCE(sum(c.total_price), 0) FROM public.vip_consumptions c
             WHERE c.table_reservation_id = tr.id) AS consumed
      FROM public.table_reservations tr WHERE tr.id = p_reservation_id)
  SELECT jsonb_build_object(
           'included_left', CASE WHEN r.commitment > 0 THEN round(GREATEST(r.commitment - r.consumed, 0), 2) END,
           'minimum_reached', CASE WHEN r.commitment > 0 THEN r.consumed >= r.commitment END,
           'bill_due', round(GREATEST(GREATEST(r.consumed, r.commitment) - r.paid_online, 0), 2),
           'minimum_lifted', COALESCE(r.lifted, false))
    FROM r;
$$;
REVOKE ALL ON FUNCTION public._vip_table_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_table_balance(uuid) TO service_role;

-- ── 4. vip_tonight (Console) : engagement par la règle unique, minimum choisi visible de qui voit l'argent ───────────
SELECT pg_temp.vip_patch('public.vip_tonight(uuid, integer)'::regprocedure, ARRAY[
  '''commitment'', CASE WHEN v_money THEN round(GREATEST(COALESCE(r.total_price, 0), 0)',
  '''commitment'', CASE WHEN v_money THEN public._vip_reservation_commitment(r.id) END,
        ''minimum_override'', CASE WHEN v_money THEN r.minimum_override END,
        ''commitment_default'', CASE WHEN v_money THEN round(GREATEST(COALESCE(r.total_price, 0), 0)']);

-- ── 5. Page QR : le reste inclus vient de la balance ; minimum_lifted (aucun montant) pour ne pas dire « atteint » ──────────────────────────────────────────────────────────────────
SELECT pg_temp.vip_patch('public.vip_qr_status(text)'::regprocedure, ARRAY[
  'v_left := COALESCE(r.total_price, 0)
          - COALESCE((SELECT sum(total_price) FROM public.vip_consumptions WHERE table_reservation_id = c.reservation_id), 0);',
  'v_left := COALESCE((public._vip_table_balance(c.reservation_id) ->> ''included_left'')::numeric, 0);',
  '''included_left'', CASE WHEN v_left > 0 THEN round(v_left, 2) END,',
  '''included_left'', CASE WHEN v_left > 0 THEN round(v_left, 2) END,
    ''minimum_lifted'', COALESCE((public._vip_table_balance(c.reservation_id) ->> ''minimum_lifted'')::boolean, false),']);

-- ── 6. Le geste ───────────────────────────────────────────────────────────────────────────────────────────────────────
-- p_minimum : NULL = revenir à la règle normale, 0 = lever, > 0 = ce minimum. Qui gère les tables de la soirée ET voit
-- son argent (un serveur, un manager sans finance ni analytique n'y touchent pas). Réservation vivante seulement.
-- Rejouable par p_request_id. Fil : minimum_lifted / minimum_changed / minimum_reset, detail {amount: nouveau minimum,
-- total: ancien} (vip_tonight retire ces deux clés pour qui ne voit pas l'argent).
CREATE OR REPLACE FUNCTION public.vip_set_reservation_minimum(p_reservation_id uuid, p_minimum numeric, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_prev jsonb;
  r public.table_reservations%ROWTYPE;
  v_before numeric;
  v_after numeric;
  v_kind text;
  v_res jsonb;
BEGIN
  IF p_minimum IS NOT NULL AND (p_minimum < 0 OR p_minimum > 1000000) THEN
    RAISE EXCEPTION 'vip_minimum_invalid' USING ERRCODE = '22023';
  END IF;
  v_prev := public._vip_gesture_begin(p_request_id, 'set_minimum');
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  r := public._vip_lock_reservation(p_reservation_id, false);
  IF NOT public._vip_sees_money(auth.uid(), r.event_id) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF r.status NOT IN ('paid', 'confirmed') OR COALESCE(r.vip_status, 'waiting') IN ('finished', 'no_show', 'denied') THEN
    RAISE EXCEPTION 'reservation_not_active' USING ERRCODE = 'YU008';
  END IF;
  v_before := public._vip_reservation_commitment(r.id);
  PERFORM set_config('yuno.vip_minimum_write', 'on', true);
  UPDATE public.table_reservations
     SET minimum_override = CASE WHEN p_minimum IS NULL THEN NULL ELSE round(p_minimum, 2) END,
         minimum_spend = CASE WHEN p_minimum IS NULL THEN total_price ELSE round(p_minimum, 2) END
   WHERE id = r.id;
  PERFORM set_config('yuno.vip_minimum_write', 'off', true);
  v_after := public._vip_reservation_commitment(r.id);
  v_kind := CASE WHEN p_minimum IS NULL THEN 'minimum_reset' WHEN p_minimum = 0 THEN 'minimum_lifted' ELSE 'minimum_changed' END;
  PERFORM public._vip_log(r.event_id, v_kind, 'staff', r.id, NULL, NULL, jsonb_build_object('amount', v_after, 'total', v_before));
  v_res := jsonb_build_object('reservation_id', r.id, 'commitment', v_after, 'minimum_override', p_minimum,
                              'balance', public._vip_table_balance(r.id));
  RETURN public._vip_gesture_end(p_request_id, 'set_minimum', v_res);
END;
$$;
REVOKE ALL ON FUNCTION public.vip_set_reservation_minimum(uuid, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_set_reservation_minimum(uuid, numeric, uuid) TO authenticated, service_role;

-- ── 7. Liens d'aperçu démo : cible « manager » (compte manager@womber.fr, D-I3) ───────────────────────────────────────
ALTER TABLE public.demo_preview_links DROP CONSTRAINT IF EXISTS demo_preview_links_target_account_check;
ALTER TABLE public.demo_preview_links ADD CONSTRAINT demo_preview_links_target_account_check CHECK (target_account = ANY (ARRAY[
  'owner', 'organizer', 'bde', 'crm', 'promoter', 'agency', 'dj', 'affiliate', 'bouncer', 'barman', 'cloakroom', 'vip_host',
  'manager']));

-- ── 8. Manager « Service VIP » seul (D-I6) : niveau hôte VIP ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._vip_manager_runs_service(p_uid uuid, p_venue text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL AND p_venue IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.manager_permissions mp
     WHERE mp.user_id = p_uid AND mp.venue_id = p_venue AND mp.can_manage_vip_service);
$$;
REVOKE ALL ON FUNCTION public._vip_manager_runs_service(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_manager_runs_service(uuid, text) TO service_role;

-- Gestes et lectures du service (p_allow_vip_host) : le manager « Service VIP » du club, comme son hôte VIP.
SELECT pg_temp.vip_patch('public._can_manage_table_reservation(uuid, uuid, uuid, boolean)'::regprocedure, ARRAY[
  '    IF p_allow_vip_host AND public.has_role(p_uid, ''vip_host'') AND public.get_user_venue_id(p_uid) = v THEN',
  '    IF p_allow_vip_host AND public._vip_manager_runs_service(p_uid, v) THEN
      RETURN true;
    END IF;
    IF p_allow_vip_host AND public.has_role(p_uid, ''vip_host'') AND public.get_user_venue_id(p_uid) = v THEN']);

-- Vue d'ensemble du club (lecture).
SELECT pg_temp.vip_patch('public.vip_overview(text, uuid, integer)'::regprocedure, ARRAY[
  'IF NOT ((p_venue_id IS NOT NULL AND public._vip_can_manage(v_uid, p_venue_id, NULL))',
  'IF NOT ((p_venue_id IS NOT NULL AND (public._vip_can_manage(v_uid, p_venue_id, NULL) OR public._vip_manager_runs_service(v_uid, p_venue_id)))']);

-- Équipe de la soirée (lecture, « Ce soir »).
SELECT pg_temp.vip_patch('public.vip_event_hosts(uuid)'::regprocedure, ARRAY[
  '          OR (v_club IS NOT NULL AND public._vip_can_manage(v_uid, v_club, NULL))) THEN',
  '          OR (v_club IS NOT NULL AND public._vip_can_manage(v_uid, v_club, NULL))
          OR (v_club IS NOT NULL AND public._vip_manager_runs_service(v_uid, v_club))) THEN']);
