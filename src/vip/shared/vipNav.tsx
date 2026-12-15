/**
 * Entrée « VIP » des barres latérales (club, organisateur ; onglets pour le manager), rangée dans le groupe
 * Événements (Soirées côté organisateur) juste après Guest List, comme les autres piliers (décision de Paul du 15/12).
 * L'entrée est une vraie destination (la Vue d'ensemble) et ses six pages sont ses sous-entrées ; `Vue d'ensemble`
 * porte `exact` (son chemin préfixe les cinq autres) et `isDefault`.
 * Une page VIP ajoutée (ex. la 3D) se range ICI, dans ORDER, jamais comme une entrée à part.
 */
import { CircleDot, Euro, Gem, List, Map as MapIcon, Wine } from 'lucide-react';
import type { SidebarNavItem } from '@/components/app-shared';
import { vipHref, type VipPage } from '../lib/routes';
import type { VipScope } from '../lib/types';

const ICONS: Record<VipPage, JSX.Element> = {
  home: <Gem />, reservations: <List />, tonight: <CircleDot />, plan: <MapIcon />, rates: <Euro />, menu: <Wine />,
};
const ORDER: { page: VipPage; key: string }[] = [
  { page: 'home', key: 'sidebar.vip.home' },
  { page: 'reservations', key: 'sidebar.vip.reservations' },
  { page: 'tonight', key: 'sidebar.vip.tonight' },
  { page: 'plan', key: 'sidebar.vip.plan' },
  { page: 'rates', key: 'sidebar.vip.rates' },
  { page: 'menu', key: 'sidebar.vip.menu' },
];

export function buildVipNavItem(t: (key: string) => string, prefix: VipScope['prefix'], opts: { preview?: boolean } = {}): SidebarNavItem {
  return {
    title: t('sidebar.group.vip'),
    path: vipHref(prefix, 'home'),
    icon: <Gem />,
    ...(opts.preview ? { badge: t('sidebar.vip.newBadge') } : {}),
    subItems: ORDER.map(({ page, key }) => ({
      title: t(key),
      path: vipHref(prefix, page),
      icon: ICONS[page],
      ...(page === 'home' ? { exact: true, isDefault: true } : {}),
    })),
  };
}
