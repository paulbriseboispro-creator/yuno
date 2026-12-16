import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Wine, ShoppingCart } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { useVenueContext } from '@/hooks/useVenueContext';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { supabase } from '@/integrations/supabase/client';
import { OwnerDrinkOrders } from '@/components/owner/OwnerDrinkOrders';
import { UnifiedOrders } from '@/components/orders/unified/UnifiedOrders';

// ─── Yuno Design Tokens ───────────────────────────────────────────────────────
const RED  = '#E8192C';
const T1   = 'rgb(var(--ink)/var(--ink-a96,0.96))';
const T3   = 'rgb(var(--ink)/var(--ink-a36,0.36))';
const BORDER = 'rgb(var(--ink)/0.085)';

/**
 * Commandes : billets, tables VIP et guest list dans UNE liste
 * (`UnifiedOrders`, filtre de type ; `?tab=tickets|vip|guestlist` le choisit,
 * `?focus=<id>` ouvre le tiroir d'une commande). Les boissons gardent leur
 * onglet à part, et seulement quand le pilier vit (`DRINKS_PILLAR_LIVE`).
 */
export default function OwnerOrders() {
  const { t } = useLanguage();
  const { venueId, organizerUserId, scope, loading: venueLoading } = useVenueContext();
  const isOrganizerScope = scope === 'organizer';
  const [searchParams, setSearchParams] = useSearchParams();
  const focusOrderId = searchParams.get('focus') ?? undefined;

  // Organizers don't run a bar — no drinks tab. Et tant que le pilier boissons
  // est en pause (src/lib/drinksPillar.ts), le club non plus.
  const showDrinks = DRINKS_PILLAR_LIVE && !isOrganizerScope;
  const requestedTab = searchParams.get('tab');
  // Pilier vivant : la page ouvre sur les boissons, comme avant.
  const drinksOpen = showDrinks && (requestedTab === 'drinks' || !requestedTab);

  // Organizer scope: gather the event ids this organizer can see sales for —
  // events they lead, plus club-led co-events they partner on (except org_hosted,
  // where the club alone manages sales). Mirrors the ticketing scope, minus the
  // date filter (orders are a full sales history, past events included).
  const [orgEventIds, setOrgEventIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!isOrganizerScope || !organizerUserId) return;
    let active = true;
    (async () => {
      const { data } = await supabase
        .from('events')
        .select('id')
        .or(`and(organizer_user_id.eq.${organizerUserId},external_source.is.null),and(partner_organizer_id.eq.${organizerUserId},event_mode.neq.org_hosted)`);
      if (active) setOrgEventIds((data ?? []).map((e) => e.id));
    })();
    return () => { active = false; };
  }, [isOrganizerScope, organizerUserId]);

  if (isOrganizerScope) {
    if (!organizerUserId || orgEventIds === null) return <OwnerPageSkeleton variant="list" />;
  } else if (venueLoading || !venueId) {
    return <OwnerPageSkeleton variant="list" />;
  }

  const switchTo = (tab: 'drinks' | 'sales') => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    next.set('tab', tab === 'drinks' ? 'drinks' : 'all');
    return next;
  }, { replace: true });

  return (
    <div className={isOrganizerScope ? '' : 'min-h-screen pb-28'} style={isOrganizerScope ? undefined : { background: 'var(--sf-000000)' }}>
      {/* Ambient vignette (venue scope only — org scope inherits the app layout). */}
      {!isOrganizerScope && (
        <div className="fixed inset-0 pointer-events-none z-0"
          style={{ background: 'radial-gradient(120% 60% at 50% -10%,rgb(var(--ink)/.025),transparent 55%)' }} />
      )}

      {!isOrganizerScope && <OwnerHeader title={t('owner.ordersManagement')} />}

      <div className="relative z-10 w-full px-4 sm:px-6 lg:px-8 pt-4 sm:pt-2">
        {/* Boissons : l'onglet d'avant, à part, seulement quand le pilier vit. */}
        {showDrinks && (
          <div className="flex gap-0.5 mb-5" style={{ borderBottom: `1px solid ${BORDER}` }}>
            {([['drinks', t('owner.drinks'), Wine], ['sales', t('ord.tab.sales'), ShoppingCart]] as const).map(([key, label, Icon]) => {
              const on = key === 'drinks' ? drinksOpen : !drinksOpen;
              return (
                <button
                  key={key}
                  onClick={() => switchTo(key)}
                  className="relative inline-flex items-center gap-2 px-4 py-3 text-[13.5px] font-[560] transition-colors duration-150 cursor-pointer"
                  style={{ color: on ? T1 : T3 }}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                  {on && <span className="absolute left-3 right-3 rounded-full" style={{ bottom: -1, height: 2, background: RED }} />}
                </button>
              );
            })}
          </div>
        )}

        {drinksOpen && venueId ? (
          <OwnerDrinkOrders venueId={venueId} focusOrderId={focusOrderId} />
        ) : isOrganizerScope ? (
          <UnifiedOrders eventIds={orgEventIds ?? []} showTitle />
        ) : (
          <UnifiedOrders venueId={venueId} showTitle={false} />
        )}
      </div>
    </div>
  );
}
