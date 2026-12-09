/**
 * Choix de la table par le CLIENT (page publique de réservation), dessiné par le plan partagé de la refonte VIP
 * (`VipFloorPlan`) : murs, éléments, formes rondes, photo seulement si le pro l'a laissée visible, comme dans la Console.
 * Même interface et mêmes règles que l'ancien `ClientFloorPlanPicker` (que garde le mode lecture d'ailleurs) :
 *  - table prise (réservée, demandée) ou hors service : jamais choisissable ;
 *  - table de la catégorie du client, assez grande : entourée, un appui la choisit ;
 *  - table d'une autre catégorie ou liée à une autre formule : à demi estompée, un appui propose de changer (upsell) ;
 *  - table trop petite : à demi estompée, un appui dit pourquoi.
 * Rien ici ne touche au paiement : le prix vient toujours de la formule, et le serveur reste juge (create-table-checkout).
 */
import { useEffect, useMemo } from 'react';
import { Check, SkipForward } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage, useLocaleSection } from '@/contexts/LanguageContext';
import { capturePosthog } from '@/lib/posthog';
import type { FloorPlanTable, VenueFloorPlan } from '@/types';
import { VipFloorPlan } from '@/vip/shared/VipFloorPlan';
import { clientTableAction, planBounds, toPlanV2 } from '@/vip/lib/plan';
import type { PlanTable } from '@/vip/lib/types';
import { VIP_STATE_COLORS } from '@/vip/lib/states';

type ClientTable = FloorPlanTable & { zoneName?: string; zoneColor?: string };

interface ClientVipPlanPickerProps {
  floorPlan: VenueFloorPlan;
  /** La soirée du plan : son ouverture se compte dans Analyses › Trafic. */
  eventId?: string | null;
  unavailableTableIds: Set<string>;
  selectedTableId: string | null;
  onSelectTable: (tableId: string | null) => void;
  onSkip: () => void;
  /** Catégorie du client : les autres tables proposent un changement (onUpsellTable). */
  primaryZoneId?: string;
  onUpsellTable?: (table: ClientTable) => void;
  guestCount?: number;
  /** Formule du checkout : une table liée à une AUTRE formule connue bascule via onUpsellTable. */
  packId?: string;
  packNames?: Record<string, string>;
  /** Cadre cette catégorie sur le plan. */
  focusZone?: { zoneId: string; nonce: number } | null;
  /** Noms ACTUELS des catégories (zone → nom) : le plan garde le nom écrit au moment de l'enregistrement (« Silver »
   *  après un renommage en « Floor »), il ne fait pas foi. */
  zoneNames?: Record<string, string>;
  /** Couleurs ACTUELLES des catégories (zone → couleur) : même raison que zoneNames, pour le dessin et la légende. */
  zoneColors?: Record<string, string>;
}


export function ClientVipPlanPicker({
  floorPlan, eventId, unavailableTableIds, selectedTableId, onSelectTable, onSkip, primaryZoneId, onUpsellTable,
  guestCount, packId, packNames, focusZone, zoneNames, zoneColors,
}: ClientVipPlanPickerProps) {
  useLocaleSection('vip');
  const { t } = useLanguage();
  useEffect(() => {
    if (eventId) capturePosthog('floor_plan_opened', { event_id: eventId, pillar: 'tables' });
  }, [eventId]);

  const plan = useMemo(() => toPlanV2(floorPlan.layout), [floorPlan.layout]);
  const rawTables = useMemo(() => ((floorPlan.layout?.tables || []) as ClientTable[]).map((tb) => (
    tb.zoneId && zoneNames?.[tb.zoneId] ? { ...tb, zoneName: zoneNames[tb.zoneId] } : tb
  )), [floorPlan.layout, zoneNames]);
  const ctx = useMemo(() => ({ unavailable: unavailableTableIds, primaryZoneId, packId, packNames, guestCount }),
    [unavailableTableIds, primaryZoneId, packId, packNames, guestCount]);
  const { highlight, pickable } = useMemo(() => {
    const h: string[] = [];
    const p: string[] = [];
    for (const tb of plan.tables) {
      const a = clientTableAction(tb, ctx);
      if (a === 'select') h.push(tb.id);
      else if (a === 'upsell' || a === 'too_small') p.push(tb.id);
    }
    return { highlight: h, pickable: p };
  }, [plan.tables, ctx]);
  // Légende : les catégories PRÉSENTES sur le plan, dans l'ordre où elles apparaissent, avec leur couleur actuelle.
  const legendCategories = useMemo(() => {
    const seen = new Map<string, { zone_id: string; name: string; color: string }>();
    for (const tb of rawTables) {
      if (!tb.zoneId || seen.has(tb.zoneId)) continue;
      const name = zoneNames?.[tb.zoneId] ?? tb.zoneName;
      const color = zoneColors?.[tb.zoneId] ?? tb.zoneColor;
      if (name && color) seen.set(tb.zoneId, { zone_id: tb.zoneId, name, color });
    }
    return [...seen.values()];
  }, [rawTables, zoneNames, zoneColors]);
  const blockedIds = useMemo(() => plan.tables.filter((tb) => tb.blocked).map((tb) => tb.id), [plan.tables]);

  const onTableClick = (tb: PlanTable) => {
    const action = clientTableAction(tb, ctx);
    const raw = rawTables.find((r) => r.id === tb.id);
    if (action === 'none') return;
    if (action === 'too_small') {
      const max = (tb.capacity || 0) + (tb.maxExtraPersons || 0);
      toast.info(t('vipCheckout.tooSmallMessage').replace('{name}', tb.name).replace('{max}', String(max)));
      return;
    }
    if (action === 'upsell' && onUpsellTable && raw) { onUpsellTable(raw); return; }
    onSelectTable(selectedTableId === tb.id ? null : tb.id);
  };

  const selected = rawTables.find((tb) => tb.id === selectedTableId);
  const selectedPack = selected?.packId ? packNames?.[selected.packId] : undefined;
  const showBackground = plan.background?.visible !== false;
  // Le cadre prend les proportions de la salle (bornées) : une salle en long ne flotte plus au milieu d'un cadre haut.
  const ratio = useMemo(() => {
    const b = planBounds(plan, 24);
    return b.width > 0 && b.height > 0 ? Math.min(1.6, Math.max(0.75, b.width / b.height)) : 1;
  }, [plan]);

  return (
    <div className="space-y-4">
      {selected && (
        <div className="flex items-center gap-3 rounded-2xl border py-2.5 pl-3 pr-2"
          style={{ background: 'rgba(232,25,44,0.08)', borderColor: 'rgba(232,25,44,0.32)' }}>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: 'rgba(232,25,44,0.18)' }}>
            <Check className="h-4 w-4 text-primary" strokeWidth={2.5} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-mono uppercase" style={{ fontSize: '9px', letterSpacing: '0.08em', color: 'var(--tx-9a9a9a)', lineHeight: 1.2 }}>
              {t('vipCheckout.tableSelected')}
            </div>
            <div className="mt-0.5 truncate font-display font-bold uppercase text-white" style={{ fontSize: '15px', letterSpacing: '-0.01em', lineHeight: 1.1 }}>
              {selected.name}
            </div>
            {(selected.zoneName || selectedPack) && (
              <div className="truncate font-mono uppercase" style={{ fontSize: '9px', letterSpacing: '0.06em', color: 'var(--tx-9a9a9a)' }}>
                {[selected.zoneName, selectedPack && selectedPack.trim().toLowerCase() !== (selected.zoneName || '').trim().toLowerCase() ? selectedPack : null].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
          <button type="button" onClick={() => onSelectTable(null)} className="shrink-0 rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em]"
            style={{ color: 'var(--tx-9a9a9a)', background: 'rgba(255,255,255,0.06)' }}>
            {t('common.change')}
          </button>
        </div>
      )}

      <div className="relative overflow-hidden rounded-[10px] border border-white/[0.08]" style={{ width: '100%', aspectRatio: String(ratio), maxHeight: 'min(70vh, 520px)' }}>
        <VipFloorPlan
          layout={floorPlan.layout}
          categories={legendCategories}
          blockedIds={blockedIds}
          takenIds={unavailableTableIds}
          mode="pick"
          highlightIds={highlight}
          pickableIds={pickable}
          selectedId={selectedTableId}
          onTableClick={onTableClick}
          focusZoneId={focusZone?.zoneId ?? null}
          backgroundUrl={floorPlan.backgroundImageUrl ?? null}
          showBackground={showBackground}
        />
      </div>

      {legendCategories.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-2 px-1 font-mono uppercase" style={{ fontSize: '9px', letterSpacing: '0.06em' }}>
          {legendCategories.map((c) => (
            <span key={c.zone_id} className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full border-2" style={{ borderColor: c.color }} />
              <span className="text-[var(--tx-9a9a9a)]">{c.name}</span>
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-x-3 gap-y-2 px-1 font-mono uppercase" style={{ fontSize: '9px', letterSpacing: '0.06em' }}>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2" style={{ borderColor: '#FFFFFF', background: VIP_STATE_COLORS.freeFill }} /><span className="text-[var(--tx-9a9a9a)]">{t('vipCheckout.available')}</span></span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: VIP_STATE_COLORS.reserved, opacity: 0.35 }} /><span className="text-[var(--tx-9a9a9a)]">{t('vipCheckout.unavailable')}</span></span>
        {primaryZoneId && <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 opacity-60" style={{ borderColor: '#A1A1AA' }} /><span className="text-[var(--tx-9a9a9a)]">{t('vipCheckout.otherZone')}</span></span>}
      </div>

      <button type="button" onClick={onSkip}
        className="flex h-11 w-full items-center justify-center rounded-full bg-white/[0.06] font-mono text-[10px] font-bold uppercase tracking-[0.10em] text-[var(--tx-9a9a9a)] transition-colors hover:bg-white/[0.10] active:scale-[0.98]">
        <SkipForward className="mr-2 h-4 w-4" />
        {t('vipCheckout.skipPlacement')}
      </button>
    </div>
  );
}
