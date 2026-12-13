import type { Triple } from '../../crm/modules/types';
import socle from './socle';
import home from './home';
import reservations from './reservations';
import tonight from './tonight';
import plan from './plan';
import rates from './rates';
import menu from './menu';
import qr from './qr';
import server from './server';
import res3d from './res3d';
import plan3d from './plan3d';

/**
 * Toutes les clés de la refonte VIP (`vip.*`) : le socle, puis un module par session (chacune n'écrit que le sien).
 * Une clé définie deux fois est une erreur (test `vipLocales.test.ts`).
 */
export const VIP_MODULES: Record<string, Record<string, Triple>> = { socle, home, reservations, tonight, plan, rates, menu, qr, server, res3d, plan3d };

export const VIP_DICT: Record<string, Triple> = Object.assign({}, ...Object.values(VIP_MODULES));

export function pickLanguage(index: 0 | 1 | 2): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(VIP_DICT)) out[k] = v[index];
  return out;
}
