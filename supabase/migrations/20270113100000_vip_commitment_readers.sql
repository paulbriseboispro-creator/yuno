-- Tables VIP : le minimum d'une table se lit partout au même endroit (14/12).
--
-- Constat : table_reservations.minimum_spend vaut 0 pour toute réservation faite EN LIGNE (le checkout ne
-- l'écrit pas) ; elle n'est > 0 que pour un ajout à la main. Le Service VIP, lui, lit l'ENGAGEMENT calculé par
-- la base (_vip_reservation_commitment, 20270107100000 : minimum_override, sinon prix de la table + différence
-- de surclassement réglée sur place). Les lecteurs restés sur la colonne se trompaient pour une réservation en
-- ligne : alerte « minimum à risque », Nuit en direct, Assistant Console, export des tables, détail d'une
-- commande de table, et deux fonctions d'analyse.
--
-- Décision (CTO, acceptée par Paul) : on ne recopie RIEN sur la réservation à l'achat (le chemin de l'argent
-- n'est pas touché). On branche les lecteurs sur le même calcul :
--   1. vip_reservation_commitments(ids[]) : la porte des lecteurs front et edge ;
--   2. get_vip_consumption_analytics et tix_ana_sales__core appellent _vip_reservation_commitment.
-- Additif : aucune colonne, aucune donnée modifiée.

-- ── 1. La porte ─────────────────────────────────────────────────────────────────────────────────────────
-- Rend l'engagement de chaque réservation demandée, à qui voit l'argent de sa soirée (_vip_sees_money, la
-- porte qui masque `commitment` dans vip_tonight) ; une réservation dont on ne voit pas l'argent est ABSENTE
-- du résultat (jamais 0). Le rôle service (edge, cron) lit tout. 2 000 réservations au plus par appel.
CREATE OR REPLACE FUNCTION public.vip_reservation_commitments(p_reservation_ids uuid[])
RETURNS TABLE (reservation_id uuid, commitment numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH ids AS (
    SELECT DISTINCT x AS id FROM unnest((p_reservation_ids)[1:2000]) AS x WHERE x IS NOT NULL
  ), res AS MATERIALIZED (
    SELECT tr.id, tr.event_id FROM public.table_reservations tr JOIN ids ON ids.id = tr.id
  ), ev AS MATERIALIZED (
    SELECT e.event_id,
           (COALESCE(auth.role() = 'service_role', false)
            OR COALESCE(public._vip_sees_money(auth.uid(), e.event_id), false)) AS ok
      FROM (SELECT DISTINCT event_id FROM res) e
  )
  SELECT r.id, public._vip_reservation_commitment(r.id)
    FROM res r JOIN ev ON ev.event_id = r.event_id
   WHERE ev.ok;
$$;
REVOKE ALL ON FUNCTION public.vip_reservation_commitments(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vip_reservation_commitments(uuid[]) TO authenticated, service_role;

COMMENT ON FUNCTION public.vip_reservation_commitments(uuid[]) IS
  'Engagement (minimum) de réservations de table : même calcul que le Service VIP (_vip_reservation_commitment). Seulement pour qui voit l''argent de la soirée. Ne jamais relire table_reservations.minimum_spend : elle vaut 0 pour une réservation en ligne.';

-- ── 2. Les deux fonctions d'analyse ─────────────────────────────────────────────────────────────────────
-- Remplacement CIBLÉ dans la définition vivante (jamais une recopie d'un ancien fichier) : une seule ligne
-- change dans chacune, le reste de la fonction, ses droits et ses gardes ne bougent pas. Rejouable : une
-- définition déjà corrigée est laissée telle quelle ; un repère introuvable fait échouer la migration.
DO $patch$
DECLARE
  v_def text;
  v_new text;
BEGIN
  -- get_vip_consumption_analytics : minimum par réservation (supplément, tables au-dessus / en dessous).
  v_def := pg_get_functiondef('public.get_vip_consumption_analytics(text, uuid, timestamptz, timestamptz, text, uuid)'::regprocedure);
  IF position('public._vip_reservation_commitment(r.id) as minimum_spend' IN v_def) = 0 THEN
    v_new := replace(v_def,
      'select r.id, r.minimum_spend, coalesce(pr.consumed, 0) as consumed',
      'select r.id, public._vip_reservation_commitment(r.id) as minimum_spend, coalesce(pr.consumed, 0) as consumed');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'get_vip_consumption_analytics : repère introuvable, rien n''est changé';
    END IF;
    EXECUTE v_new;
  END IF;

  -- tix_ana_sales__core : minimum moyen des tables (pilier Tables VIP des Analyses).
  v_def := pg_get_functiondef('public.tix_ana_sales__core(text, uuid, text, uuid, text, text, uuid)'::regprocedure);
  IF position('public._vip_reservation_commitment(tr.id) AS minimum_spend' IN v_def) = 0 THEN
    v_new := replace(v_def,
      'tr.total_price, tr.deposit, tr.minimum_spend, tr.guest_count,',
      'tr.total_price, tr.deposit, public._vip_reservation_commitment(tr.id) AS minimum_spend, tr.guest_count,');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'tix_ana_sales__core : repère introuvable, rien n''est changé';
    END IF;
    EXECUTE v_new;
  END IF;
END
$patch$;
