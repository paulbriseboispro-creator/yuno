import type { Triple } from '../../crm/modules/types';

// Plan 3D, côté CONSOLE (Plan de salle › onglet 3D, confirmation dans l'éditeur) — module du lot « console ».
// Clés `vip.plan3d.*`, triplets [EN, FR, ES], tutoiement dans la Console. Les mots de la maquette validée font foi (D1) ;
// aucun prix ni « offre de lancement » (D8). Posé par le socle : les lots n'ont plus à toucher à `index.ts`.
const dict: Record<string, Triple> = {
  // État « demande refusée » (D7) : mot à valider par Paul (Q5). Rien de visible d'ici là.
  'vip.plan3d.refused.TODO': ['[à valider]', '[à valider]', '[à valider]'],
};

export default dict;
