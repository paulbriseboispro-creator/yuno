/**
 * Groupe « VIP » des barres latérales (club, organisateur ; onglets pour le manager), entre Événements et Ventes &
 * finances (exception assumée à la règle des cinq groupes, décision de Paul). Six entrées à plat, une par page ;
 * `Vue d'ensemble` porte `exact` (son chemin préfixe les cinq autres).
 */
import { CircleDot, Euro, Gem, List, Map as MapIcon, Wine } from 'lucide-react';
import type { SidebarNavGroup } from '@/components/app-shared';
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

export function buildVipNavGroup(t: (key: string) => string, prefix: VipScope['prefix'], opts: { preview?: boolean } = {}): SidebarNavGroup {
  return {
    label: t('sidebar.group.vip'),
    items: ORDER.map(({ page, key }) => ({
      title: t(key),
      path: vipHref(prefix, page),
      icon: ICONS[page],
      ...(page === 'home' ? { exact: true } : {}),
      ...(page === 'home' && opts.preview ? { badge: t('sidebar.vip.newBadge') } : {}),
    })),
  };
}
