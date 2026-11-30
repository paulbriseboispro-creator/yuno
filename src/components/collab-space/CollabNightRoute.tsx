import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { collabEventHref } from '@/lib/collabTrail';
import { Loader2 } from 'lucide-react';
import CollabEventDetail from '@/components/collab/CollabEventDetail';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OrgPage, T3 } from '@/components/org-ui';
import { useAuth } from '@/hooks/useAuth';
import { CollabNightSpace } from './CollabNightSpace';
import { benchNight } from './bench';
import { useCollabNightSpace } from './useCollabNightSpace';
import type { Side } from './model';

/**
 * La page d'une soirée partagée (espace v3) : la même pour le club et
 * l'organisateur. Retombe sur l'ancienne page (`CollabEventDetail`) pour une
 * soirée solo ou à contrat Yuno, et quand l'adresse porte `?classic=1`.
 * `?v3=<scénario>` montre le banc local (développement seulement).
 */
export function CollabNightRoute({ side }: { side: Side }) {
  const { eventId } = useParams<{ eventId: string }>();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const bench = benchNight(params.get('v3'));
  const classicAsked = params.get('classic') === '1';
  // Développement : `?force=1` montre la nouvelle page sur une soirée à contrat (les soirées démo en ont toutes un).
  const force = import.meta.env.DEV && params.get('force') === '1';
  const q = useCollabNightSpace(bench || classicAsked ? undefined : eventId, side, user?.id, force);

  const chrome = (child: React.ReactNode) => side === 'venue'
    ? (
      <div className="min-h-screen dashboard-gradient-bg">
        <OwnerHeader title="Collaboration" />
        <div className="mx-auto w-full max-w-[1680px] px-3 py-4 sm:px-6 sm:py-6 lg:px-8">{child}</div>
      </div>
    )
    : <OrgPage className="mx-auto w-full max-w-[1680px] sm:px-6 lg:px-8">{child}</OrgPage>;

  // Anciens liens (`?tab=tickets|tables|guestlist|invoices`, alertes déjà émises) : les listes vivent dans « Ventes ».
  const legacyTab = params.get('tab');
  if (eventId && legacyTab && ['guestlist', 'tickets', 'tables', 'invoices'].includes(legacyTab)) {
    return <Navigate replace to={`${collabEventHref(side, eventId, 'sales')}?tab=${legacyTab}`} />;
  }
  if (bench) return chrome(<CollabNightSpace m={bench} />);
  if (classicAsked || q.data?.classic || q.data?.notFound || q.isError) return <CollabEventDetail viewerRole={side} />;
  if (!q.data?.model) {
    return chrome(<div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" style={{ color: T3 }} /></div>);
  }
  return chrome(<CollabNightSpace m={q.data.model} />);
}
