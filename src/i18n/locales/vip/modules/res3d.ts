import type { Triple } from '../../crm/modules/types';

// Réservation de table en 3D, côté CLIENT (page Billets, plein écran, « Vos infos ») — module des lots « client » et
// « infos ». Clés `vip.res3d.*`, triplets [EN, FR, ES]. Les mots de la maquette validée font foi (D1) ; aucun prix ni
// « offre de lancement » (D8). Posé vide par le socle : les lots n'ont plus à toucher à `index.ts`.
const dict: Record<string, Triple> = {
};

export default dict;
