# Journal du lot D (admin des plans 3D) — étape en cours, arrêt demandé le 14/12 (limite de crédits)

- **Fait** : migration `20270112100000_vip_3d_switch.sql` (`admin_vip_3d_set_enabled`, `admin_vip_3d_plan_drift`) + smoke `scripts/demo/smoke-vip-3d-admin.sql`, répétés avec succès en transaction annulée (rien appliqué) ; écrans `src/admin/pros/plans3d/*` (liste, demande, export .zip, livraison + pré-contrôle, activer / désactiver, interrupteur général), ligne 3D dans `AccountPage.tsx`, textes ×3, 19 tests verts (`src/admin/pros/__tests__/plans3d.test.ts`), `tsc` sans erreur sur ces fichiers.
- **En cours** : banc local de captures (fichiers NON commités : `vite.bench.config.ts`, `bench-p3d.html`, `bench-p3d/`), mock Supabase pas encore écrit.
- **Prochaine étape** : finir le banc, captures clair et sombre dans `captures/lot-d/`, puis supprimer les fichiers du banc.
- **Ensuite** : `npx vitest run src/admin src/vip`, `npm run lint`, `npm run build` (un à la fois), compléter ce journal (prouvé / non prouvé / mots à valider / écarts, recette de téléversement réel pour Paul).
- **Contrat posé pour le lot A** : aperçu client = `src/vip/plan3d/preview/AdminPreview.tsx`, export par défaut `({ vip3d, onClose })` (chargé par `import.meta.glob`, bouton masqué tant qu'il est absent).
