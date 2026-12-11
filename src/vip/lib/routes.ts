/**
 * Les six pages VIP de la Console et la table des redirections des anciennes adresses (pure, testée).
 * Adresses : `${prefix}/vip`, `${prefix}/vip/reservations`, `…/tonight`, `…/plan`, `…/rates`, `…/menu`,
 * prefix ∈ /owner, /manager, /organizer-app.
 */
import type { VipScope } from './types';

export type VipPage = 'home' | 'reservations' | 'tonight' | 'plan' | 'rates' | 'menu';

export const VIP_PAGES: { page: VipPage; segment: string; navKey: string; titleKey: string }[] = [
  { page: 'home', segment: '', navKey: 'sidebar.vip.home', titleKey: 'vip.page.home' },
  { page: 'reservations', segment: 'reservations', navKey: 'sidebar.vip.reservations', titleKey: 'vip.page.reservations' },
  { page: 'tonight', segment: 'tonight', navKey: 'sidebar.vip.tonight', titleKey: 'vip.page.tonight' },
  { page: 'plan', segment: 'plan', navKey: 'sidebar.vip.plan', titleKey: 'vip.page.plan' },
  { page: 'rates', segment: 'rates', navKey: 'sidebar.vip.rates', titleKey: 'vip.page.rates' },
  { page: 'menu', segment: 'menu', navKey: 'sidebar.vip.menu', titleKey: 'vip.page.menu' },
];

/** Adresse d'une page VIP, avec la soirée choisie (`?event=`) quand il y en a une. */
export function vipHref(prefix: VipScope['prefix'], page: VipPage, eventId?: string | null): string {
  const seg = VIP_PAGES.find((p) => p.page === page)?.segment ?? '';
  const path = seg ? `${prefix}/vip/${seg}` : `${prefix}/vip`;
  return eventId ? `${path}?event=${encodeURIComponent(eventId)}` : path;
}

/** Préfixe de Console d'une adresse (/owner/…, /manager/…, /organizer-app/…), sinon null. */
export function consolePrefixOf(pathname: string): VipScope['prefix'] | null {
  if (pathname === '/owner' || pathname.startsWith('/owner/')) return '/owner';
  if (pathname === '/manager' || pathname.startsWith('/manager/')) return '/manager';
  if (pathname === '/organizer-app' || pathname.startsWith('/organizer-app/')) return '/organizer-app';
  return null;
}

/** Onglets de l'ancien Service VIP → page qui répond. */
const VIP_SERVICE_TABS: Record<string, VipPage> = {
  overview: 'home', reservations: 'reservations', placement: 'reservations', menu: 'menu', staff: 'tonight', settings: 'rates',
};
/** Onglets de l'ancienne page Tables VIP → page qui répond. */
const TABLES_TABS: Record<string, VipPage> = {
  events: 'rates', zones: 'rates', packs: 'rates', presets: 'rates', rooms: 'plan',
};

/**
 * Où mène une ANCIENNE adresse VIP (`…/tables`, `…/vip-service`, leurs `?tab=`) : la nouvelle adresse, paramètres
 * gardés (`event`, `edit`…) sauf `tab`, ou null si l'adresse n'est pas une ancienne page VIP. Appliquée seulement
 * quand l'interrupteur VIP_REFONTE_LIVE est ouvert (src/vip/lib/flags.ts).
 */
export function vipLegacyTarget(pathname: string, search = ''): string | null {
  const prefix = consolePrefixOf(pathname);
  if (!prefix) return null;
  const rest = pathname.slice(prefix.length).replace(/\/+$/, '');
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const tab = params.get('tab') ?? '';
  let page: VipPage | null = null;
  if (rest === '/vip-service') page = VIP_SERVICE_TABS[tab] ?? 'home';
  else if (rest === '/tables') page = TABLES_TABS[tab] ?? 'rates';
  if (!page) return null;
  params.delete('tab');
  const seg = VIP_PAGES.find((p) => p.page === page)!.segment;
  const path = seg ? `${prefix}/vip/${seg}` : `${prefix}/vip`;
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Page VIP d'une adresse (`/owner/vip/plan` → plan), sinon null. */
export function vipPageOf(pathname: string): VipPage | null {
  const prefix = consolePrefixOf(pathname);
  if (!prefix) return null;
  const rest = pathname.slice(prefix.length).replace(/\/+$/, '');
  if (rest === '/vip') return 'home';
  const m = rest.match(/^\/vip\/([a-z]+)$/);
  if (!m) return null;
  return VIP_PAGES.find((p) => p.segment === m[1])?.page ?? null;
}

/** L'ancienne page qui répond aujourd'hui à la question de chaque nouvelle page. */
export function vipLegacyHref(prefix: VipScope['prefix'], page: VipPage): string {
  const service = `${prefix}/vip-service`;
  const tables = `${prefix}/tables`;
  switch (page) {
    case 'reservations': return prefix === '/organizer-app' ? service : `${service}?tab=reservations`;
    case 'menu': return prefix === '/organizer-app' ? tables : `${service}?tab=menu`;
    case 'plan':
    case 'rates': return tables;
    default: return service;
  }
}

/**
 * Pages VIP qu'un compte peut ouvrir (D-I6, 10/12). Un manager sans le droit « tables » (seulement « Service VIP ») ne
 * voit ni Plan de salle, ni Tables et tarifs, ni la Carte (la base la réserve aux droits « tables ») : pas d'onglet, pas
 * de lien, pas de page qui mène à un refus serveur.
 * Club et organisateur : toutes. Pur, testé.
 */
export function vipPagesAllowed(mode: VipScope['mode'], manager?: { canManageTables: boolean } | null): Set<VipPage> {
  const all = new Set<VipPage>(VIP_PAGES.map((p) => p.page));
  if (mode !== 'manager' || !manager || manager.canManageTables) return all;
  all.delete('plan');
  all.delete('rates');
  all.delete('menu');
  return all;
}
