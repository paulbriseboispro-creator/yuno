import { useState, useEffect } from 'react';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { Link } from 'react-router-dom';
import { useManagerVenueContext } from '@/contexts/ManagerVenueContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { OwnerHeader } from '@/components/OwnerHeader';
import { LanguageSelector } from '@/components/LanguageSelector';
import { motion } from 'framer-motion';
import { supabase } from '@/integrations/supabase/client';
import {
  Bot,
  Calendar,
  UtensilsCrossed,
  Users,
  Ticket,
  LayoutGrid,
  BarChart3,
  ShoppingCart,
  Music,
  Megaphone,
  Sparkles,
  Gift,
  TrendingUp,
  UserCheck,
  FileText,
  Building2,
  RotateCcw,
  Zap,
  Radio,
  Crown
} from 'lucide-react';
import { ticketsMarketingHidden } from '@/lib/ticketsMarketing';
import { useVipRefonteVisible, VIP_REFONTE_LIVE } from '@/vip/lib/flags';

// ─── Yuno Design Tokens ───────────────────────────────────────────────────────
const RED      = '#E8192C';
const T1       = 'rgb(var(--ink)/var(--ink-a96,0.96))';
const T2       = 'rgb(var(--ink)/var(--ink-a58,0.58))';
const T3       = 'rgb(var(--ink)/var(--ink-a36,0.36))';
const C_FAINT  = 'rgb(var(--ink)/0.06)';
const BORDER   = 'rgb(var(--ink)/0.085)';
const CARD_BG  = 'linear-gradient(180deg,rgb(var(--sheen)/.045) 0%,rgb(var(--sheen)/.008) 100%),var(--sf-0a0a0c)';
const INNER_BG = 'rgb(var(--ink)/0.032)';
const CARD_SHADOW = '0 1px 0 rgb(var(--sheen)/.05) inset,0 18px 40px -28px rgb(0 0 0/calc(.9*var(--pro-shadow-a)))';

type CardGroup = 'overview' | 'events' | 'sales' | 'marketingCRM' | 'settings';
const GROUP_ORDER: CardGroup[] = ['overview', 'events', 'sales', 'marketingCRM', 'settings'];

interface DashboardCard {
  id: string;
  group: CardGroup;
  title: string;
  description: string;
  icon: React.ReactNode;
  path: string;
  permission: boolean;
}

export default function ManagerDashboard() {
  const { venue, permissions } = useManagerVenueContext();
  const { t } = useLanguage();
  // Refonte VIP : la tuile « VIP » (six pages, onglets en tête de page) ; l'ancienne « Tables VIP » s'efface à l'ouverture.
  const vipRefonte = useVipRefonteVisible();
  const [quickStats, setQuickStats] = useState<Record<string, number>>({});

  // Fetch quick stats for dashboard cards
  useEffect(() => {
    if (!venue?.id) return;

    const fetchQuickStats = async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Le CA du jour était calculé ici toutes les minutes sans jamais être
      // affiché : retiré (plan de simplification, 25/09).
      const [ordersRes, ticketsRes] = await Promise.all([
        // Pending orders count
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('venue_id', venue.id)
          .eq('status', 'paid')
          .is('served_at', null),
        // Tickets sold today
        supabase
          .from('tickets')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'paid')
          .in('event_id', 
            (await supabase.from('events').select('id').eq('venue_id', venue.id).is('external_source', null)).data?.map(e => e.id) || []
          )
          .gte('created_at', today.toISOString()),
      ]);

      const stats: Record<string, number> = {};
      if (ordersRes.count !== null) stats.orders = ordersRes.count;
      if (ticketsRes.count !== null) stats.tickets = ticketsRes.count;
      
      setQuickStats(stats);
    };

    fetchQuickStats();
    const interval = setInterval(fetchQuickStats, 60_000);
    return () => clearInterval(interval);
  }, [venue?.id]);

  // Même ordre et mêmes noms que le menu du club (`buildNavGroups`, app-shared.tsx) :
  // Vue d'ensemble, Soirées, Ventes, Marketing & clients, Réglages. Une tuile
  // n'existe que si sa page existe : Finances, CRM et Organisateurs menaient à
  // des adresses supprimées (/manager/finance, /manager/crm, /manager/organizations).
  const dashboardCards: DashboardCard[] = [
    // ── Vue d'ensemble ──
    {
      id: 'analytics', group: 'overview',
      title: t('nav.analyses'),
      description: t('manager.statsPerformance'),
      icon: <BarChart3 className="h-6 w-6" />,
      path: '/manager/analyses/sales',
      permission: permissions.canViewAnalytics,
    },
    {
      id: 'live', group: 'overview',
      title: t('sidebar.liveNight'),
      description: t('manager.liveDesc'),
      icon: <Radio className="h-6 w-6" />,
      path: '/manager/live',
      permission: permissions.canViewLive,
    },
    // ── Soirées ──
    {
      id: 'events', group: 'events',
      title: t('sidebar.evenings'),
      description: t('manager.createManageEvents'),
      icon: <Calendar className="h-6 w-6" />,
      path: '/manager/events',
      permission: permissions.canManageEvents,
    },
    {
      id: 'scarcity', group: 'events',
      title: t('sidebar.scarcityFOMO'),
      description: t('manager.scarcityDesc'),
      icon: <Zap className="h-6 w-6" />,
      path: '/manager/scarcity',
      permission: permissions.canManageScarcity,
    },
    {
      id: 'tickets', group: 'events',
      title: t('sidebar.ticketing'),
      description: t('manager.salesEntryControl'),
      icon: <Ticket className="h-6 w-6" />,
      path: '/manager/ticketing',
      permission: permissions.canManageTickets,
    },
    {
      id: 'guest-list', group: 'events',
      title: t('sidebar.guestList'),
      description: t('manager.guestLists'),
      icon: <UserCheck className="h-6 w-6" />,
      path: '/manager/guest-list',
      permission: permissions.canManageGuestList,
    },
    {
      id: 'vip', group: 'events',
      title: t('sidebar.group.vip'),
      description: t('manager.reservationsZones'),
      icon: <LayoutGrid className="h-6 w-6" />,
      path: '/manager/vip',
      // Un manager au seul « Service VIP » garde son accès après la bascule (Réservations, Ce soir).
      permission: (permissions.canManageTables || permissions.canManageVipService) && vipRefonte,
    },
    {
      id: 'tables', group: 'events',
      title: t('sidebar.vipTables'),
      description: t('manager.reservationsZones'),
      icon: <LayoutGrid className="h-6 w-6" />,
      path: '/manager/tables',
      permission: permissions.canManageTables && !VIP_REFONTE_LIVE,
    },
    {
      id: 'vip-service', group: 'events',
      title: t('sidebar.vipService'),
      description: t('manager.vipServiceDesc'),
      icon: <Crown className="h-6 w-6" />,
      path: '/manager/vip-service',
      // À la bascule VIP, la tuile « VIP » (refonte) la remplace : sinon deux tuiles mènent au même endroit.
      permission: permissions.canManageVipService && !VIP_REFONTE_LIVE,
    },
    {
      id: 'menu', group: 'events',
      title: t('sidebar.drinkMenu'),
      description: t('manager.editMenu'),
      icon: <UtensilsCrossed className="h-6 w-6" />,
      path: '/manager/menu',
      permission: permissions.canManageMenu && DRINKS_PILLAR_LIVE,
    },
    {
      id: 'upsell', group: 'events',
      title: t('sidebar.upsells'),
      description: t('manager.offersPromotions'),
      icon: <TrendingUp className="h-6 w-6" />,
      path: '/manager/upsell',
      permission: permissions.canManageUpsell && DRINKS_PILLAR_LIVE,
    },
    {
      id: 'djs', group: 'events',
      title: t('sidebar.djs'),
      description: t('manager.manageArtists'),
      icon: <Music className="h-6 w-6" />,
      path: '/manager/djs',
      permission: permissions.canManageDJs,
    },
    // ── Ventes ──
    {
      id: 'orders', group: 'sales',
      title: t('sidebar.orders'),
      description: t('manager.manageOrders'),
      icon: <ShoppingCart className="h-6 w-6" />,
      path: '/manager/orders',
      permission: permissions.canViewOrders,
    },
    // Remboursements : on rembourse depuis la commande et l'historique s'ouvre
    // depuis le haut de Commandes. La tuile ne reste que pour qui rembourse SANS
    // voir Commandes : sans elle, ce manager n'aurait plus aucun chemin.
    {
      id: 'refunds', group: 'sales',
      title: t('manager.refunds'),
      description: t('manager.manageRefunds'),
      icon: <RotateCcw className="h-6 w-6" />,
      path: '/manager/refunds',
      permission: permissions.canManageRefunds && !permissions.canViewOrders,
    },
    {
      id: 'invoices', group: 'sales',
      title: t('sidebar.invoicing'),
      description: t('manager.invoiceManagement'),
      icon: <FileText className="h-6 w-6" />,
      path: '/manager/invoices',
      permission: permissions.canManageInvoices,
    },
    // ── Marketing & clients ──
    {
      id: 'customers', group: 'marketingCRM',
      title: t('nav.tixClients'),
      description: t('manager.customerBase'),
      icon: <Users className="h-6 w-6" />,
      path: '/manager/clients',
      permission: permissions.canViewCustomers,
    },
    {
      id: 'loyalty', group: 'marketingCRM',
      title: t('sidebar.loyalty'),
      description: t('manager.loyaltyProgram'),
      icon: <Gift className="h-6 w-6" />,
      path: '/manager/loyalty',
      permission: permissions.canManageLoyalty,
    },
    {
      id: 'promoters', group: 'marketingCRM',
      title: t('sidebar.promoters'),
      description: t('manager.affiliatesCommissions'),
      icon: <Megaphone className="h-6 w-6" />,
      path: '/manager/promoters',
      permission: permissions.canManagePromoters,
    },
    // ── Réglages ──
    {
      id: 'venue', group: 'settings',
      title: t('sidebar.myVenue'),
      description: t('manager.venueSettings'),
      icon: <Building2 className="h-6 w-6" />,
      path: '/manager/venue',
      permission: permissions.canManageVenue,
    },
    {
      id: 'staff', group: 'settings',
      title: t('team.title'),
      description: t('manager.manageTeam'),
      icon: <Users className="h-6 w-6" />,
      path: '/manager/staff',
      permission: permissions.canManageStaff,
    },
    {
      // Brancher son IA (ChatGPT, Claude…) sur les chiffres du club : ouvert à
      // qui lit déjà l'analytique, la finance ou les clients (même règle que
      // _mcp_user_spaces côté serveur).
      id: 'ai-assistants', group: 'settings',
      title: t('sidebar.aiAssistants'),
      description: t('aiSettings.tileDesc'),
      icon: <Bot className="h-6 w-6" />,
      path: '/manager/ai-assistants',
      permission: permissions.canViewAnalytics || permissions.canViewFinance || permissions.canViewCustomers || permissions.canManageCrm,
    },
  ];

  const allowedCards = dashboardCards.filter(card => card.permission && !ticketsMarketingHidden(card.path));

  return (
    <div className="min-h-screen pb-28" style={{ background: 'var(--sf-000000)' }}>
      {/* Vignette ambiante */}
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{ background: 'radial-gradient(120% 60% at 50% -10%,rgb(var(--ink)/.025),transparent 55%)' }}
      />

      <OwnerHeader
        title={t('manager.title')}
        showBackButton={true}
        backTo="/profile"
        rightContent={<LanguageSelector />}
      />

      <div className="relative z-10 w-full px-4 sm:px-6 lg:px-8 pt-2 space-y-4">
        {venue && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            style={{
              background: CARD_BG,
              border: `1px solid ${BORDER}`,
              borderRadius: 18,
              boxShadow: CARD_SHADOW,
              padding: 22,
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <div className="flex items-center gap-4">
              {venue.logoUrl ? (
                <div className="relative flex-none">
                  <div className="absolute inset-0 rounded-full blur-xl" style={{ background: 'rgba(232,25,44,0.18)' }} />
                  <img
                    src={venue.logoUrl}
                    alt={venue.name}
                    className="relative h-16 w-16 rounded-full object-cover"
                    style={{ border: '2px solid rgba(232,25,44,0.3)' }}
                  />
                </div>
              ) : (
                <div
                  className="h-16 w-16 rounded-full flex items-center justify-center flex-none"
                  style={{ background: 'rgba(232,25,44,0.1)', border: '1px solid rgba(232,25,44,0.2)' }}
                >
                  <Sparkles className="h-8 w-8" style={{ color: RED }} />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <h2 style={{ color: T1, fontSize: 22, fontWeight: 640, letterSpacing: '-0.02em', margin: 0 }} className="truncate">
                  {venue.name}
                </h2>
                <p style={{ color: T2, fontSize: 13, marginTop: 2 }}>{venue.city}</p>
                <p style={{ color: T3, fontSize: 11.5, marginTop: 4 }}>
                  {allowedCards.length} {t('manager.permissionsGranted')}
                </p>
              </div>
            </div>
          </motion.div>
        )}

        {allowedCards.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            className="text-center py-16"
          >
            <div
              className="w-20 h-20 mx-auto mb-4 rounded-full flex items-center justify-center"
              style={{ background: C_FAINT, border: `1px solid ${BORDER}` }}
            >
              <Users className="h-10 w-10" style={{ color: 'rgb(var(--ink)/var(--ink-a20,0.2))' }} />
            </div>
            <h3 style={{ color: T1, fontSize: 17, fontWeight: 600, marginBottom: 6 }}>
              {t('manager.noAccessConfigured')}
            </h3>
            <p style={{ color: T3, fontSize: 13 }} className="max-w-sm mx-auto">
              {t('manager.contactOwner')}
            </p>
          </motion.div>
        ) : (
          <div className="space-y-5">
          {GROUP_ORDER.map((group) => {
            const cards = allowedCards.filter((c) => c.group === group);
            if (cards.length === 0) return null;
            return (
          <section key={group}>
          <h2 className="mb-2.5" style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            {t(`sidebar.group.${group}`)}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {cards.map((card, index) => (
              <motion.div
                key={card.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: index * 0.04 }}
              >
                <Link to={card.path} className="group block h-full">
                  <div
                    className="h-full transition-all duration-150"
                    style={{
                      background: INNER_BG,
                      border: `1px solid ${BORDER}`,
                      borderRadius: 14,
                      overflow: 'hidden',
                      padding: '20px 22px',
                    }}
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div
                        className="w-10 h-10 flex items-center justify-center rounded-xl flex-none"
                        style={{ background: C_FAINT, border: `1px solid ${BORDER}`, color: T2 }}
                      >
                        {card.icon}
                      </div>
                      {card.id === 'orders' && quickStats.orders !== undefined && quickStats.orders > 0 && (
                        <div
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold tabular-nums"
                          style={{ border: '1px solid rgba(232,25,44,0.4)', background: 'rgba(232,25,44,0.1)', color: RED }}
                        >
                          {quickStats.orders}
                        </div>
                      )}
                      {card.id === 'tickets' && quickStats.tickets !== undefined && quickStats.tickets > 0 && (
                        <div
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold tabular-nums"
                          style={{ border: `1px solid ${BORDER}`, background: C_FAINT, color: T1 }}
                        >
                          {quickStats.tickets} {t('manager.today')}
                        </div>
                      )}
                    </div>
                    <h3
                      style={{ color: T1, fontSize: 15.5, fontWeight: 600, letterSpacing: '-0.01em', margin: 0 }}
                    >
                      {card.title}
                    </h3>
                    <p style={{ color: T3, fontSize: 12.5, marginTop: 4 }}>
                      {card.description}
                    </p>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
          </section>
            );
          })}
          </div>
        )}
      </div>
    </div>
  );
}
