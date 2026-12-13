import type { AdminDict } from './types';

// Pros › Plans 3D (`/admin/pros/plans-3d`) — [EN, FR, ES]. Module du lot « admin » de la réservation en 3D ; posé par
// le socle avec la page d'attente. Clés `adm.p3d.*`.
const dict: AdminDict = {
  'adm.p3d.title': ['Which 3D floor plans are requested, and which are live?', 'Quels plans 3D sont demandés, et lesquels sont en ligne ?', '¿Qué planos 3D se han pedido y cuáles están en línea?'],
  'adm.p3d.subtitle': [
    'Requests from clubs and organisers, packages delivered, 3D plans switched off because a 2D plan changed.',
    'Demandes des clubs et des organisateurs, paquets livrés, plans 3D coupés parce qu\'un plan 2D a changé.',
    'Solicitudes de clubs y organizadores, paquetes entregados, planos 3D desactivados porque cambió un plano 2D.',
  ],
  'adm.p3d.soon.title': ['This page is being built', 'Cette page est en construction', 'Esta página está en construcción'],
  'adm.p3d.soon.body': [
    'The list of requests and the delivery of a package arrive with the next step.',
    'La liste des demandes et la livraison d\'un paquet arrivent avec la prochaine étape.',
    'La lista de solicitudes y la entrega de un paquete llegan con el siguiente paso.',
  ],
};

export default dict;
