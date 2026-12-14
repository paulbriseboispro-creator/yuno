-- Réservation de table en 3D : les notifications envoyées au PRO en français, anglais ou espagnol.
-- Suite de 20270110100000_vip_3d_socle.sql (appliquée le 14/12, jamais modifiée).
--
-- Même mécanisme que les autres notifications du projet (e-mail de vente non livré, récap de la veille) : la langue est
-- celle du PROFIL du destinataire (`profiles.preferred_language`, lue par `_pro_notif_lang`), français par défaut ; le
-- texte est écrit dans la ligne de notification au moment où elle est émise. Destinataire : le propriétaire du club
-- (flux du club, rôle owner) ou l'organisateur.
--
-- Une seule fonction existante change : `_vip_3d_notify_pro` (même signature, aide interne du socle). Elle choisit
-- désormais le titre et le message d'après le TYPE de la notification ; ses trois appelants (déclencheur de coupure,
-- activation, refus) ne sont pas touchés, leurs textes français d'origine ne servent plus que de repli pour un type
-- inconnu. Les alertes du super admin ne changent pas (titres en français, libellés par type traduits côté front).

-- Textes d'une notification 3D du pro. p_kind : 'live' | 'outdated' | 'outdated_event' | 'refused'.
-- Le refus d'une demande reste un repère « [à valider] » dans les trois langues : Paul n'a pas encore validé le mot (Q5).
CREATE OR REPLACE FUNCTION public._vip_3d_notify_text(p_kind text, p_lang text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_kind
    WHEN 'live' THEN CASE p_lang
      WHEN 'en' THEN jsonb_build_object('title', 'Your 3D floor plan is live',
                                        'message', 'Your customers can now tour the room and pick their table in 3D.')
      WHEN 'es' THEN jsonb_build_object('title', 'Tu plano 3D ya está en línea',
                                        'message', 'Tus clientes ya pueden visitar la sala y elegir su mesa en 3D.')
      ELSE jsonb_build_object('title', 'Votre plan 3D est en ligne',
                              'message', 'Vos clients peuvent maintenant visiter la salle et choisir leur table en 3D.') END
    WHEN 'outdated' THEN CASE p_lang
      WHEN 'en' THEN jsonb_build_object('title', 'Your 3D floor plan is switched off',
                                        'message', 'Your 2D floor plan changed: your customers see the 2D plan until the 3D is updated.')
      WHEN 'es' THEN jsonb_build_object('title', 'Tu plano 3D está desactivado',
                                        'message', 'Tu plano 2D ha cambiado: tus clientes ven el plano 2D hasta que se actualice el 3D.')
      ELSE jsonb_build_object('title', 'Votre plan 3D est désactivé',
                              'message', 'Votre plan 2D a changé : vos clients voient le plan 2D jusqu''à la mise à jour de la 3D.') END
    WHEN 'outdated_event' THEN CASE p_lang
      WHEN 'en' THEN jsonb_build_object('title', 'Your 3D floor plan is switched off for this event',
                                        'message', 'The event''s 2D floor plan changed: your customers see the 2D plan.')
      WHEN 'es' THEN jsonb_build_object('title', 'Tu plano 3D está desactivado para este evento',
                                        'message', 'El plano 2D del evento ha cambiado: tus clientes ven el plano 2D.')
      ELSE jsonb_build_object('title', 'Votre plan 3D est désactivé pour cette soirée',
                              'message', 'Le plan 2D de la soirée a changé : vos clients voient le plan 2D.') END
    WHEN 'refused' THEN jsonb_build_object('title', '[à valider]', 'message', '[à valider]')
  END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_notify_text(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_notify_text(text, text) TO service_role;

-- Notification au pro : club (flux du club, rôle owner) ou organisateur, dans la langue de son profil.
-- p_title / p_message : repli pour un type que `_vip_3d_notify_text` ne connaît pas.
CREATE OR REPLACE FUNCTION public._vip_3d_notify_pro(
  p_venue_id text, p_organizer_user_id uuid, p_type text, p_title text, p_message text, p_priority text,
  p_reference_id uuid, p_event_id uuid, p_metadata jsonb, p_dedup_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_lang text;
  v_text jsonb;
  v_title text;
  v_message text;
BEGIN
  IF p_venue_id IS NULL AND p_organizer_user_id IS NULL THEN RETURN; END IF;
  v_lang := public._pro_notif_lang(CASE WHEN p_venue_id IS NOT NULL
                                        THEN (SELECT v.owner_id FROM public.venues v WHERE v.id = p_venue_id)
                                        ELSE p_organizer_user_id END);
  v_text := public._vip_3d_notify_text(
    CASE p_type
      WHEN 'vip_3d_live' THEN 'live'
      WHEN 'vip_3d_refused' THEN 'refused'
      WHEN 'vip_3d_outdated' THEN CASE WHEN p_venue_id IS NULL AND p_event_id IS NOT NULL THEN 'outdated_event' ELSE 'outdated' END
    END, v_lang);
  v_title := COALESCE(v_text->>'title', p_title);
  v_message := COALESCE(v_text->>'message', p_message);

  IF p_venue_id IS NOT NULL THEN
    PERFORM public.emit_staff_notification(p_venue_id, 'owner', p_type, v_title, v_message, p_priority,
                                           'vip_3d', p_reference_id, p_event_id, COALESCE(p_metadata, '{}'::jsonb), p_dedup_key);
  ELSE
    PERFORM public.emit_organizer_notification(p_organizer_user_id, p_type, v_title, v_message, p_priority,
                                               'vip_3d', p_reference_id, p_event_id, COALESCE(p_metadata, '{}'::jsonb), p_dedup_key);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._vip_3d_notify_pro(text, uuid, text, text, text, text, uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._vip_3d_notify_pro(text, uuid, text, text, text, text, uuid, uuid, jsonb, text) TO service_role;
