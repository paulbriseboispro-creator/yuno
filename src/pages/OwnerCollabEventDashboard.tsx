import { CollabNightRoute } from '@/components/collab-space/CollabNightRoute';

/** Page d'une soirée partagée, Console Club (/owner/collab/event/:eventId). Voir `CollabNightRoute`. */
export default function OwnerCollabEventDashboard() {
  return <CollabNightRoute side="venue" />;
}
