"use client";

import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Link } from "react-router-dom";
import { NavGroup } from "@/components/nav-group";
import { SidebarIdentity } from "@/components/sidebar-identity";
import { buildFooterNavLinks, buildNavGroups } from "@/components/app-shared";
import { useLanguage } from "@/contexts/LanguageContext";
import { useOwnerVenueContext } from "@/contexts/OwnerVenueContext";
import { useMetaIntegrationLive } from "@/lib/metaIntegration";
import { useTixAnalysesLive, useTixClientsLive } from "@/lib/ticketsAnalyses";
import { useVipRefonteVisible } from "@/vip/lib/flags";
import { SidebarProThemeSwitch } from "@/components/ProThemeSwitch";
import { buildCrmNavGroups } from "@/components/crm/crmNav";
import { useAccountProductFor } from "@/lib/crmProduct";
import { OpenCrmSidebarLink } from "@/components/crm/OpenCrmSidebarLink";
import { pruneTicketsMarketingNav } from "@/lib/ticketsMarketing";

export function AppSidebar() {
	const { t } = useLanguage();
	const { venue, venueId } = useOwnerVenueContext();
	const metaLive = useMetaIntegrationLive();
	const tixAnalyses = useTixAnalysesLive();
	const tixClients = useTixClientsLive();
	const vip = useVipRefonteVisible();
	// Yuno CRM : un club qui garde sa billetterie a sa propre barre.
	const { isCrm, hasCrm } = useAccountProductFor({ venueId });
	const navGroups = isCrm ? buildCrmNavGroups(t, "/owner", metaLive) : pruneTicketsMarketingNav(buildNavGroups(t, metaLive, tixAnalyses, tixClients, vip));
	const footerNavLinks = buildFooterNavLinks(t);

	return (
		<Sidebar collapsible="icon" variant="floating">
			<SidebarIdentity
				to="/owner/dashboard"
				name={venue?.name}
				logoUrl={venue?.logoUrl}
				subtitle={`${t(isCrm ? 'crm.space' : 'sidebar.space.club')}${venue?.city ? ` · ${venue.city}` : ''}`}
			/>
			<SidebarContent>
				{navGroups.map((group, index) => (
					<NavGroup key={`sidebar-group-${index}`} {...group} />
				))}
			</SidebarContent>
			<SidebarFooter>
				<SidebarProThemeSwitch />
				<SidebarMenu>
					{/* Compte à deux produits : le passage vers la Console CRM. */}
					{hasCrm && !isCrm && venueId && <OpenCrmSidebarLink scopeKey={`venue:${venueId}`} />}
					{footerNavLinks.map((item) => (
						<SidebarMenuItem key={item.title}>
							<SidebarMenuButton asChild className="text-muted-foreground" size="sm">
								<Link to={item.path ?? "#"}>
									{item.icon}
									<span>{item.title}</span>
								</Link>
							</SidebarMenuButton>
						</SidebarMenuItem>
					))}
				</SidebarMenu>
			</SidebarFooter>
		</Sidebar>
	);
}
