/**
 * Enveloppe des ANCIENNES pages VIP (`…/tables`, `…/vip-service`) : tant que VIP_REFONTE_LIVE est faux, rend la page
 * d'avant ; ouvert, redirige vers la page VIP qui répond (vipLegacyTarget, paramètres gardés). Une seule bascule
 * pour toutes les anciennes adresses, liens de notifications, d'e-mails, de l'aide et de l'assistant compris.
 */
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { VIP_REFONTE_LIVE } from '../lib/flags';
import { vipLegacyTarget } from '../lib/routes';

export function VipLegacyRoute({ children, live = VIP_REFONTE_LIVE }: { children: ReactNode; live?: boolean }) {
  const location = useLocation();
  if (!live) return <>{children}</>;
  const target = vipLegacyTarget(location.pathname, location.search);
  return target ? <Navigate to={target} replace /> : <>{children}</>;
}
