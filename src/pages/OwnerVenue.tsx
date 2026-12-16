import { VenueEstablishment } from '@/components/settings/establishment/VenueEstablishment';

/**
 * « Mon établissement » (Console Club /owner/venue, Console Manager
 * /manager/venue) : enveloppe de la page commune V1 Console (R2 + R3),
 * `src/components/settings/establishment/`.
 */
export default function OwnerVenue() {
  return <VenueEstablishment />;
}
