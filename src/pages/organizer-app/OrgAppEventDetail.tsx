import { useSearchParams } from 'react-router-dom';
import CollabEventDetail from '@/components/collab/CollabEventDetail';
import { OrgPage } from '@/components/org-ui';
import { CollabNightSpace } from '@/components/collab-space/CollabNightSpace';
import { benchNight } from '@/components/collab-space/bench';

/**
 * Organizer event detail (/organizer-app/events/:eventId). Renders the shared
 * collaboration dashboard in organizer scope — the same page the club sees at
 * /owner/collab/event/:eventId, so both entities have identical transparency.
 *
 * Prototype v3 (30/11) : `?v3=<scénario>` montre la nouvelle page avec les
 * données du banc local, en développement seulement.
 */
export default function OrgAppEventDetail() {
  const [params] = useSearchParams();
  const v3 = benchNight(params.get('v3'));
  if (v3) return <OrgPage className="mx-auto w-full max-w-[1680px] sm:px-6 lg:px-8"><CollabNightSpace m={v3} /></OrgPage>;
  return <CollabEventDetail viewerRole="organizer" />;
}
