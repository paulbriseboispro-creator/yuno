import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage, useLocaleSection } from '@/contexts/LanguageContext';
import { translate } from '@/i18n/orgTranslate';
import { Eye, Crown, Loader2 } from 'lucide-react';
import { VipFloorPlan, VipPlanLegend } from '@/vip/shared/VipFloorPlan';
import type { VipReservation } from '@/vip/lib/types';
import { OwnerVipOrders } from '@/components/owner/OwnerVipOrders';
import { CollabOperationsPreview } from './CollabOperationsPreview';
import type { VenueFloorPlan } from '@/types';

const T1 = 'rgb(var(--ink)/var(--ink-a96,0.96))';
const T3 = 'rgb(var(--ink)/var(--ink-a36,0.36))';

type ResaRow = {
  id: string;
  zone_id: string | null;
  event_id: string;
  user_email: string | null;
  full_name: string | null;
  status: string;
  vip_status: string | null;
  assigned_table_id: string | null;
  extra_table_ids: string[] | null;
  requested_table_id: string | null;
  placement_status: string | null;
  checked_in_at: string | null;
  entry_scanned: boolean | null;
};

/** Ce que le plan lit d'une réservation : son état et le PRÉNOM seul (jamais le nom entier, aucun montant). */
type PlanReservation = Pick<VipReservation, 'id' | 'status' | 'vip_status' | 'assigned_table_id' | 'extra_table_ids'
  | 'requested_table_id' | 'placement_status' | 'checked_in_at' | 'entry_scanned' | 'full_name' | 'short_name'>;

/**
 * Aperçu LECTURE SEULE des tables VIP, pour la partie qui ne tient pas
 * l'opérationnel. Montre EXACTEMENT ce que voit / gère le club :
 *
 *  - plan de salle interactif (élite) quand le club en a publié un. Le plan est
 *    VENUE-scopé (event_id NULL, ouvert par `venues.vip_placement_enabled`), pas
 *    event-scopé : on réplique le fallback event→venue de la réservation cliente,
 *    sinon le plan du club reste invisible et l'aperçu dit « aucune table » à tort.
 *  - sur ce plan, l'état RÉEL de chaque table et le PRÉNOM de la personne qui la
 *    tient, avec le MÊME dessin que la Console (VipFloorPlan : table prise pleine à
 *    la couleur de sa catégorie, halo = arrivé, coche = installée). Le prénom seul,
 *    jamais le nom entier ni un montant : l'autre partie ne voit rien de plus.
 *  - sinon (mode basic), la liste des packs via CollabOperationsPreview.
 *
 * Puis, en dessous, la liste des réservations VIP. Aucune écriture : on ne fait
 * que lire `table_reservations`, `venue_floor_plans` et `venues`, tout ce que le
 * partenaire organisateur a déjà le droit de lire (policies partner organizer /
 * vip_placement_enabled).
 */
export function CollabTablesPreview({
  eventId,
  showChrome = true,
  showReservations = true,
}: {
  eventId: string;
  /** Bandeau « Aperçu — lecture seule ». Coupé quand un dialogue l'affiche déjà. */
  showChrome?: boolean;
  /** Liste des réservations VIP sous le plan. */
  showReservations?: boolean;
}) {
  const { language } = useLanguage();
  const tt = (fr: string, en: string, es?: string) => translate(language, fr, en, es);
  const [floorPlan, setFloorPlan] = useState<VenueFloorPlan | null>(null);
  const [placementEnabled, setPlacementEnabled] = useState(false);
  const [mode, setMode] = useState<string | null>(null);
  const [reservations, setReservations] = useState<PlanReservation[]>([]);
  const vipWords = useLocaleSection('vip');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { data: ev } = await supabase
        .from('events')
        .select('venue_id, partner_venue_id, tables_mode')
        .eq('id', eventId)
        .maybeSingle();
      const effVenueId = ev?.venue_id ?? ev?.partner_venue_id ?? null;

      // Plan : event-scopé d'abord, puis venue-scopé (event_id NULL) — même
      // résolution que la réservation cliente.
      const { data: fpEvent } = await supabase
        .from('venue_floor_plans')
        .select('id, venue_id, layout, background_image_url')
        .eq('event_id', eventId)
        .maybeSingle();
      let fp = fpEvent;
      if (!fp && effVenueId) {
        const { data: fpVenue } = await supabase
          .from('venue_floor_plans')
          .select('id, venue_id, layout, background_image_url')
          .eq('venue_id', effVenueId)
          .is('event_id', null)
          .maybeSingle();
        fp = fpVenue ?? null;
      }

      // Le placement interactif est porté par le club (venue), pas par l'event.
      let placement = false;
      if (effVenueId) {
        const { data: v } = await supabase.from('venues').select('vip_placement_enabled').eq('id', effVenueId).maybeSingle();
        placement = !!(v as { vip_placement_enabled?: boolean } | null)?.vip_placement_enabled;
      }

      // Réservations actives → placements sur le plan (prénom + état de table).
      const { data: resa } = await supabase
        .from('table_reservations')
        .select('id, zone_id, event_id, user_email, full_name, status, vip_status, assigned_table_id, extra_table_ids, requested_table_id, placement_status, checked_in_at, entry_scanned')
        .eq('event_id', eventId)
        .in('status', ['pending', 'paid', 'confirmed']);

      if (!active) return;
      setMode((ev as { tables_mode?: string | null } | null)?.tables_mode ?? null);
      setPlacementEnabled(placement);
      setFloorPlan(fp ? {
        id: fp.id,
        venueId: (fp as { venue_id?: string }).venue_id ?? '',
        backgroundImageUrl: fp.background_image_url ?? null,
        layout: (fp.layout ?? { tables: [] }) as VenueFloorPlan['layout'],
        createdAt: '', updatedAt: '',
      } : null);
      setReservations(((resa as unknown as ResaRow[] | null) ?? []).map((r): PlanReservation => {
        // Même prénom qu'avant (premier mot du nom, sinon de l'adresse), jamais le nom entier.
        const firstName = (r.full_name || r.user_email?.split('@')[0] || tt('Invité', 'Guest', 'Invitado')).split(' ')[0];
        return {
          id: r.id,
          status: r.status,
          vip_status: r.vip_status,
          assigned_table_id: r.assigned_table_id,
          extra_table_ids: r.extra_table_ids ?? [],
          requested_table_id: r.requested_table_id,
          placement_status: r.placement_status,
          checked_in_at: r.checked_in_at,
          entry_scanned: !!r.entry_scanned,
          full_name: firstName,
          short_name: firstName,
        } as PlanReservation;
      }));
      setLoading(false);
    })();
    return () => { active = false; };
  }, [eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasInteractive = (floorPlan?.layout?.tables?.length ?? 0) > 0 && placementEnabled && mode !== 'basic';

  if (loading || !vipWords) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: T3 }} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {showChrome && (
        <div className="flex items-center gap-1.5" style={{ color: T3, fontSize: 11 }}>
          <Eye className="h-3.5 w-3.5" />
          {tt('Aperçu — lecture seule', 'Preview — read only', 'Vista previa — solo lectura')}
        </div>
      )}

      {hasInteractive && floorPlan ? (
        <>
          <div className="relative overflow-hidden rounded-[14px]" style={{ height: 'min(60vh, 420px)' }}>
            <VipFloorPlan
              layout={floorPlan.layout}
              reservations={reservations as VipReservation[]}
              backgroundUrl={floorPlan.backgroundImageUrl}
              showBackground={!!floorPlan.backgroundImageUrl}
              showNames
              overlay={<VipPlanLegend className="absolute bottom-3 left-3 max-w-[calc(100%-70px)]" />}
            />
          </div>
          <p style={{ color: T3, fontSize: 11, lineHeight: 1.45 }}>
            {tt(
              'Plan interactif du club — état en direct : tables réservées ou demandées, et le prénom des personnes placées. Vous ne pouvez pas le modifier.',
              'Club interactive plan — live state: reserved or requested tables, and the first name of seated guests. You cannot edit it.',
              'Plano interactivo del club — estado en vivo: mesas reservadas o solicitadas y el nombre de las personas sentadas. No puedes editarlo.',
            )}
          </p>
        </>
      ) : (
        // Pas de plan interactif publié → mode basic : liste des packs.
        <CollabOperationsPreview eventId={eventId} kind="tables" showChrome={false} />
      )}

      {showReservations && (
        <div>
          <h3 className="mb-2 flex items-center gap-1.5" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>
            <Crown className="h-4 w-4" style={{ color: T3 }} />
            {tt('Réservations VIP', 'VIP reservations', 'Reservas VIP')}
          </h3>
          {/* eventIds = périmètre organisateur (lecture) — jamais les actions club. */}
          <OwnerVipOrders eventIds={[eventId]} />
        </div>
      )}
    </div>
  );
}

export default CollabTablesPreview;
