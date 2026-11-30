import { CollabNightRoute } from '@/components/collab-space/CollabNightRoute';

/** Page d'une soirée, Console Organisateur (/organizer-app/events/:eventId). Voir `CollabNightRoute`. */
export default function OrgAppEventDetail() {
  return <CollabNightRoute side="organizer" />;
}
