import { OrgEstablishment } from '@/components/settings/establishment/OrgEstablishment';

/**
 * « Mon organisation » (Console Organisateur /organizer-app/organization) :
 * enveloppe de la page commune V1 Console (R2 + R3). Elle remplace l'ancien hub
 * de liens (OrgAppOrganization) ET l'ancienne page « Profil public » ;
 * /organizer-app/profile redirige ici, sur la sous-page « Profil public ».
 */
export default function OrgAppProfile() {
  return <OrgEstablishment />;
}
