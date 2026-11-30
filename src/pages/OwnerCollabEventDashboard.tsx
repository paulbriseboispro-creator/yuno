import { useSearchParams } from 'react-router-dom';
import CollabEventDetail from '@/components/collab/CollabEventDetail';
import { OwnerHeader } from '@/components/OwnerHeader';
import { CollabNightSpace } from '@/components/collab-space/CollabNightSpace';
import { benchNight } from '@/components/collab-space/bench';

/**
 * Club co-event dashboard (/owner/collab/event/:eventId). Renders the shared
 * collaboration dashboard in venue scope — adopting the organizer's layout, with
 * every transparency surface mirrored so the club and the organizer see the same
 * information about the night.
 *
 * Prototype v3 (30/11) : `?v3=<scénario>` montre la nouvelle page avec les
 * données du banc local, en développement seulement.
 */
export default function OwnerCollabEventDashboard() {
  const [params] = useSearchParams();
  const v3 = benchNight(params.get('v3'));
  if (v3) {
    return (
      <div className="min-h-screen dashboard-gradient-bg">
        <OwnerHeader title="Collaboration" />
        <div className="mx-auto w-full max-w-[1680px] px-3 py-4 sm:px-6 sm:py-6 lg:px-8"><CollabNightSpace m={v3} /></div>
      </div>
    );
  }
  return <CollabEventDetail viewerRole="venue" />;
}
