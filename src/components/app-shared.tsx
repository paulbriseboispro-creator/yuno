import type { ReactNode } from "react";
import { DRINKS_PILLAR_LIVE } from "@/lib/drinksPillar";
import {
	LayoutGridIcon,
	BarChart3Icon,
	CalendarIcon,
	TicketIcon,
	UsersIcon,
	ShoppingCartIcon,
	FileTextIcon,
	RotateCcwIcon,
	UserCheckIcon,
	MegaphoneIcon,
	HeartIcon,
	MailIcon,
	ZapIcon,
	MessageSquareIcon,
	BellIcon,
	RadioIcon,
	SparklesIcon,
	Music2Icon,
	HandshakeIcon,
	Wine,
	Martini,
	StoreIcon,
	CreditCardIcon,
	CrownIcon,
	GiftIcon,
	WandIcon,
	HelpCircleIcon,
	ActivityIcon,
	CalculatorIcon,
	LifeBuoyIcon,
	BotIcon,
	PlugIcon,
	RocketIcon,
	ListChecksIcon,
	CoinsIcon,
	ShieldIcon,
	FolderOpenIcon,
	LayersIcon,
	PackageIcon,
	GlobeIcon,
	RepeatIcon,
	TagIcon,
	AlertTriangleIcon,
} from "lucide-react";
import { SUBSCRIPTIONS_ENABLED } from "@/lib/planFeatures";
import { SMS_MARKETING_LIVE } from "@/lib/smsMarketing";
import { META_INTEGRATION_LIVE } from "@/lib/metaIntegration";
import { VIP_REFONTE_LIVE } from "@/vip/lib/flags";
import { buildVipNavItem } from "@/vip/shared/vipNav";

export type SidebarNavItem = {
	title: string;
	path?: string;
	icon?: ReactNode;
	/** Pastille courte à droite du libellé (« Bientôt », « Beta »…). */
	badge?: string;
	isActive?: boolean;
	/** N'est active que sur sa route exacte (une racine qui préfixe toute l'app). */
	exact?: boolean;
	/** Sous-entrée qui correspond à la vue par DÉFAUT du parent : elle s'allume
	 *  quand l'URL n'a pas encore d'onglet (`/owner/analytics` = Global). */
	isDefault?: boolean;
	subItems?: SidebarNavItem[];
};

/** L'entrée « Analyses » (nouvelle) : Ventes, Trafic, Partenaires, Communauté, Gratuits, Parcours client. */
export function tixAnalysesItem(t: (key: string) => string, base: string): SidebarNavItem {
	const a = `${base}/analyses`;
	return {
		title: t('nav.analyses'),
		path: `${a}/sales`,
		icon: <BarChart3Icon />,
		badge: t('nav.analysesBadge'),
		subItems: [
			{ title: t('anf.family.sales'), path: `${a}/sales`, icon: <BarChart3Icon />, isDefault: true },
			{ title: t('anf.family.traffic'), path: `${a}/traffic`, icon: <GlobeIcon /> },
			{ title: t('nav.analysesPartners'), path: `${a}/partners`, icon: <UsersIcon /> },
			{ title: t('anf.family.community'), path: `${a}/community`, icon: <UsersIcon /> },
			{ title: t('nav.analysesFree'), path: `${a}/guestlist`, icon: <UsersIcon /> },
			{ title: t('anf.family.live'), path: `${a}/live`, icon: <RadioIcon /> },
			{ title: t('nav.analysesJourney'), path: `${a}/journey`, icon: <GlobeIcon /> },
		],
	};
}

/**
 * L'entrée « Clients » (copie du CRM) : Clients, Segments, Imports, puis les
 * deux listes que seule l'ancienne page Clients (`…/customers`) sait encore
 * montrer (clients avertis, origines) et, au club, la fidélité. Les
 * autres adresses de l'ancienne page renvoient sur `…/clients`.
 */
export function tixClientsItem(t: (key: string) => string, base: string, opts: { loyalty?: boolean } = {}): SidebarNavItem {
	const c = `${base}/clients`;
	const legacy = `${base}/customers`;
	return {
		title: t('nav.tixClients'),
		path: c,
		icon: <UsersIcon />,
		badge: t('nav.analysesBadge'),
		subItems: [
			{ title: t('nav.tixClientsAll'), path: c, icon: <UsersIcon />, isDefault: true, exact: true },
			{ title: t('nav.tixSegments'), path: `${c}/segments`, icon: <SparklesIcon /> },
			{ title: t('nav.tixImports'), path: `${c}/imports`, icon: <FolderOpenIcon /> },
			{ title: t('sidebar.customersWarned'), path: `${legacy}?tab=warned`, icon: <AlertTriangleIcon /> },
			{ title: t('customers.originsTab'), path: `${legacy}?tab=origins`, icon: <GlobeIcon /> },
			...(opts.loyalty ? [{ title: t('sidebar.loyalty'), path: `${base}/loyalty`, icon: <HeartIcon /> }] : []),
		],
	};
}

export type SidebarNavGroup = {
	label: string;
	items: SidebarNavItem[];
};

// `metaLive` vient de useMetaIntegrationLive() (AppSidebar) : la pastille
// « Bientôt » suit ce que le compte voit vraiment, pas la constante seule.
// `vip` vient de useVipRefonteVisible() (src/vip/lib/flags.ts) : l'entrée « VIP » de la refonte (groupe Événements), montrée au super
// admin et à la démo tant que VIP_REFONTE_LIVE est faux. À l'ouverture, l'ancienne entrée « Tables VIP » s'efface.
export function buildNavGroups(t: (key: string) => string, metaLive: boolean = META_INTEGRATION_LIVE, tixAnalyses = false, tixClients = false, vip = false): SidebarNavGroup[] {
	const groups: SidebarNavGroup[] = [
		{
			// Pilotage : où on regarde avant d'agir.
			label: t('sidebar.group.overview'),
			items: [
				{
					title: t('sidebar.dashboard'),
					path: "/owner/dashboard",
					icon: <LayoutGridIcon />,
				},
				// Les Analyses (src/tickets/analytics) ont remplacé l'ancienne Analytics le
				// 24/10 (lot 8) : `/owner/analytics` renvoie vers elles. L'interrupteur
				// TIX_ANALYSES_LIVE (src/lib/ticketsAnalyses.ts) est à true.
				...(tixAnalyses ? [tixAnalysesItem(t, "/owner")] : []),
				{
					title: t('sidebar.liveNight'),
					path: "/owner/live",
					icon: <RadioIcon />,
				},
			],
		},
		{
			// Les soirées et les trois piliers qui s'y vendent. Les sous-entrées
			// pointent sur les onglets de préparation (?tab=), pas sur des filtres.
			label: t('sidebar.group.events'),
			items: [
				{
					title: t('sidebar.evenings'),
					path: "/owner/events",
					icon: <CalendarIcon />,
					subItems: [
						{ title: t('owner.ev.tabEvents'), path: "/owner/events?tab=events", icon: <CalendarIcon />, isDefault: true },
						{ title: t('owner.ev.tabRecurring'), path: "/owner/events?tab=recurring", icon: <RepeatIcon /> },
						{ title: t('sidebar.collaborations'), path: "/owner/collaborations", icon: <HandshakeIcon /> },
						{ title: t('sidebar.scarcityFOMO'), path: "/owner/scarcity", icon: <SparklesIcon /> },
					],
				},
				{
					title: t('sidebar.ticketing'),
					path: "/owner/ticketing",
					icon: <TicketIcon />,
					subItems: [
						{ title: t('tickets.events'), path: "/owner/ticketing?tab=events", icon: <CalendarIcon />, isDefault: true },
						{ title: t('tickets.presets'), path: "/owner/ticketing?tab=presets", icon: <FolderOpenIcon /> },
						{ title: t('nav.promoCodes'), path: "/owner/promo-codes", icon: <TagIcon /> },
						{ title: t('waitlist.title'), path: "/owner/waitlist", icon: <ListChecksIcon /> },
					],
				},
				{
					title: t('sidebar.guestList'),
					path: "/owner/guest-list",
					icon: <UsersIcon />,
					subItems: [
						{ title: t('guestList.tabs.events'), path: "/owner/guest-list?tab=events", icon: <CalendarIcon />, isDefault: true },
						{ title: t('guestList.tabs.templates'), path: "/owner/guest-list?tab=templates", icon: <FolderOpenIcon /> },
					],
				},
				// Les six pages VIP de la refonte, rangées comme les autres piliers (src/vip/shared/vipNav.tsx).
				...(vip ? [buildVipNavItem(t, "/owner", { preview: !VIP_REFONTE_LIVE })] : []),
				// Ancienne entrée Tables VIP : retirée quand la refonte VIP est ouverte à tous (src/vip/lib/flags.ts).
				...(VIP_REFONTE_LIVE ? [] : [{
					title: t('sidebar.vipTables'),
					path: "/owner/tables",
					icon: <Wine />,
					subItems: [
						{ title: t('tables.events'), path: "/owner/tables?tab=events", icon: <CalendarIcon />, isDefault: true },
						{ title: t('tables.zones'), path: "/owner/tables?tab=zones", icon: <LayersIcon /> },
						{ title: t('tables.packs'), path: "/owner/tables?tab=packs", icon: <PackageIcon /> },
						{ title: t('tables.presets'), path: "/owner/tables?tab=presets", icon: <FolderOpenIcon /> },
						{ title: t('sidebar.vipService'), path: "/owner/vip-service", icon: <CrownIcon /> },
					],
				}]),
				// Le bar : la carte et ce qu'on vend en plus. Deux jobs jumeaux,
				// d'où un parent qui les nomme tous les deux. Pilier boissons en
				// pause (src/lib/drinksPillar.ts) : l'entrée dort avec lui.
				...(DRINKS_PILLAR_LIVE ? [{
					title: t('sidebar.bar'),
					path: "/owner/menu",
					icon: <Martini />,
					subItems: [
						{ title: t('sidebar.drinkMenu'), path: "/owner/menu", icon: <Martini /> },
						{ title: t('sidebar.upsells'), path: "/owner/upsell", icon: <GiftIcon /> },
						{ title: t('upsell.tabPromos'), path: "/owner/upsell?tab=promos", icon: <TagIcon /> },
					],
				}] : []),
				{
					title: t('sidebar.djs'),
					path: "/owner/djs",
					icon: <Music2Icon />,
					subItems: [
						{ title: t('owner.calendar'), path: "/owner/djs?tab=calendar", icon: <CalendarIcon />, isDefault: true },
						{ title: t('owner.djList'), path: "/owner/djs?tab=djs", icon: <Music2Icon /> },
						{ title: t('sidebar.bookDJ'), path: "/owner/book-dj", icon: <WandIcon /> },
					],
				},
			],
		},
		{
			// L'argent qui rentre : ce qui a été vendu, puis ce qui en découle.
			label: t('sidebar.group.sales'),
			items: [
				{
					title: t('sidebar.orders'),
					path: "/owner/orders",
					icon: <ShoppingCartIcon />,
					subItems: [
						// Boissons en tête tant que le bar vit ; sinon la billetterie ouvre la page.
						...(DRINKS_PILLAR_LIVE ? [{ title: t('owner.drinks'), path: "/owner/orders?tab=drinks", icon: <Martini />, isDefault: true }] : []),
						{ title: t('sidebar.tickets'), path: "/owner/orders?tab=tickets", icon: <TicketIcon />, isDefault: !DRINKS_PILLAR_LIVE },
						{ title: t('owner.gl.tab'), path: "/owner/orders?tab=guestlist", icon: <UsersIcon /> },
						{ title: t('owner.tablesVIP'), path: "/owner/orders?tab=vip", icon: <Wine /> },
						{ title: t('sidebar.refunds'), path: "/owner/refunds", icon: <RotateCcwIcon /> },
					],
				},
				{
					title: t('sidebar.invoicing'),
					path: "/owner/invoices",
					icon: <FileTextIcon />,
					subItems: [
						{ title: t('sidebar.invoices'), path: "/owner/invoices", icon: <FileTextIcon /> },
						{ title: t('sidebar.accounting'), path: "/owner/accounting", icon: <CalculatorIcon /> },
					],
				},
				{
					// Abonnement coupé (lancement) : la page /owner/billing ne montre
					// que Stripe Connect → l'entrée s'appelle « Paiements ».
					title: t(SUBSCRIPTIONS_ENABLED ? 'sidebar.subscription' : 'plan.payments'),
					path: "/owner/billing",
					icon: <CreditCardIcon />,
				},
			],
		},
		{
			// Les gens, puis chaque canal pour leur parler.
			label: t('sidebar.group.marketingCRM'),
			items: [
				...(tixClients ? [tixClientsItem(t, "/owner", { loyalty: true })] : []),
				{
					title: t('sidebar.emailMarketing'),
					path: "/owner/campaigns",
					icon: <MailIcon />,
					subItems: [
						{ title: t('sidebar.emailCampaigns'), path: "/owner/campaigns", icon: <MailIcon /> },
						{ title: t('sidebar.emailAutomations'), path: "/owner/campaigns/automations", icon: <ZapIcon /> },
						{ title: t('sidebar.contactBase'), path: "/owner/campaigns/contacts", icon: <UsersIcon /> },
						{ title: t('sidebar.emailHealth'), path: "/owner/campaigns/health", icon: <ActivityIcon /> },
					],
				},
				{
					title: t('sidebar.smsMarketing'),
					path: "/owner/sms-campaigns",
					icon: <MessageSquareIcon />,
					badge: SMS_MARKETING_LIVE ? undefined : t('smsc.soonBadge'),
					subItems: [
						{ title: t('sidebar.smsCampaigns'), path: "/owner/sms-campaigns", icon: <MessageSquareIcon /> },
						{ title: t('sidebar.smsCredits'), path: "/owner/sms", icon: <CoinsIcon /> },
					],
				},
				{
					// Automatiques = ce que Yuno envoie pour les soirées (moteur de
					// notifications) ; Campagnes = les envois du club (crédits).
					title: t('sidebar.push'),
					path: "/owner/push",
					icon: <BellIcon />,
					subItems: [
						{ title: t('pe.tabs.auto'), path: "/owner/push?tab=auto", icon: <ZapIcon />, isDefault: true },
						{ title: t('pe.tabs.campaigns'), path: "/owner/push?tab=campaigns", icon: <MegaphoneIcon /> },
					],
				},
				{
					title: t('sidebar.ads'),
					path: "/owner/ads",
					icon: <RocketIcon />,
					badge: metaLive ? undefined : t('integ.buildingBadge'),
				},
				{
					// Les quatre pages du programme promoteur n'étaient atteignables
					// que par des cartes au milieu de la page d'accueil du programme.
					title: t('sidebar.promoters'),
					path: "/owner/promoters",
					icon: <MegaphoneIcon />,
					subItems: [
						{ title: t('sidebar.promoterTemplates'), path: "/owner/promoters/templates", icon: <FileTextIcon /> },
						{ title: t('sidebar.promoterTeams'), path: "/owner/promoters/teams", icon: <UsersIcon /> },
						{ title: t('owner.announcements'), path: "/owner/promoters/announcements", icon: <MegaphoneIcon /> },
						{ title: t('sidebar.promoterFinance'), path: "/owner/promoters/finance", icon: <CoinsIcon /> },
						{ title: t('sidebar.agencies'), path: "/owner/agencies", icon: <HandshakeIcon /> },
					],
				},
			],
		},
		{
			label: t('sidebar.group.settings'),
			items: [
				{
					title: t('sidebar.myVenue'),
					path: "/owner/venue",
					icon: <StoreIcon />,
				},
				{
					title: t('sidebar.staff'),
					path: "/owner/staff",
					icon: <UserCheckIcon />,
					subItems: [
						{ title: t('ownerteam.tabTeam'), path: "/owner/staff?tab=team", icon: <UserCheckIcon />, isDefault: true },
						{ title: t('ownerteam.tabBriefing'), path: "/owner/staff?tab=briefing", icon: <MegaphoneIcon /> },
						{ title: t('ownerteam.tabActivity'), path: "/owner/staff?tab=activity", icon: <ActivityIcon /> },
						{ title: t('managers.title'), path: "/owner/managers", icon: <ShieldIcon /> },
					],
				},
				{
					// Connexions externes (Meta Pixel + Conversions API…).
					title: t('sidebar.integrations'),
					path: "/owner/integrations",
					icon: <PlugIcon />,
					badge: metaLive ? undefined : t('integ.buildingBadge'),
				},
				{
					// Assistants IA (serveur MCP) : brancher ChatGPT, Claude, Gemini ou
					// Le Chat sur les chiffres du club, voir et couper les accès.
					title: t('sidebar.aiAssistants'),
					path: "/owner/ai-assistants",
					icon: <BotIcon />,
				},
				{
					// Accès assisté Yuno : consentement, journal, révocation.
					title: t('sidebar.supportAccess'),
					path: "/owner/support-access",
					icon: <LifeBuoyIcon />,
				},
			],
		},
	];
	return groups;
}

export function buildFooterNavLinks(t: (key: string) => string): SidebarNavItem[] {
	return [
		{
			title: t('sidebar.helpSupport'),
			path: "/owner/help",
			icon: <HelpCircleIcon />,
		},
		{
			title: t('sidebar.backToProfile'),
			path: "/profile",
			icon: <ActivityIcon />,
		},
	];
}
