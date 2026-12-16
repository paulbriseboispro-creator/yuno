# Y2b : restyle Segments + Imports (Yuno Tickets › Clients)

16/12/2026. 9 fichiers de `src/tickets/clients/` (segments/ x6, imports/ x3). Forme seulement : aucun élément, libellé, clé i18n, donnée, gestionnaire, ordre changé. Aucune capture prise (pas de build ni de serveur, consigne du brief) : rendu sombre/clair à vérifier visuellement.

## Inventaire avant (ce qui se voit et se clique, inchangé)

- SegmentsPage : titre + sous-titre ; bouton « Nouveau segment » (écrivains seulement) ; erreur de chargement + « Réessayer » ; état vide (étiquette, titre, texte, bouton vers Imports) ; squelette ; onglets Ensemble / Qui répond le mieux / Derniers envois (avec compteurs) ; volet fiche, WriteModal, catalogue.
- MessagesCard : titre, sous-titre, sélecteur de période ; chiffre de ventes + delta + acheteurs ; courbe avec repères d'envoi et infobulle, légende (début, point d'envoi, aujourd'hui) ; 4 étapes (reçus, cliqués, billetterie, achetés) avec barre, %, définition ; constat + « Comparer » .
- SegmentsTable : titre/sous-titre, pastilles Tous / Auto / À vous (compteurs), en-têtes triables, 2 groupes (têtes + sous-titres), ligne par segment (nom, règle, clients + variation, joignables + barre, cliquent, ventes, courbe, chevron), squelettes, état « aucun segment à vous » + bouton, pied (texte + lien « Tous les clients »).
- BestView : sélecteur de mesure, titre/sous-titre de mesure, classement en barres (nom, envois, barre, valeur), état vide, note ; matrice (7 colonnes, cases teintées).
- SendsView : titre, sélecteur de canal, pastilles de segment (compteurs), résumé, tableau paginé (message, segment, reçus, clics, achats, ventes), ligne dépliable à 4 étapes, état vide + « Effacer les filtres », « Voir N de plus ».
- SegmentDrawer : en-tête (position, précédent, suivant, fermer), nom (renommable), badge, mise à jour ; Écrire / Voir les clients / Exporter / menu ⋯ (renommer, supprimer) ; période ; 4 tuiles ; qui ; évolution (entrés, sortis, net, courbe, infobulle, état maigre) ; réponse aux messages (barres + repère moyenne + constat, état sans envoi) ; derniers envois + lien ; joindre ; d'où ils viennent.
- ImportsPage : racine + champ fichier masqué + assistant / accueil.
- ImportsHome : en-tête ; carte « ventes Yuno » (pastille état, schéma, titre, ligne, 3 points, bouton « Voir les clients ») ; carte fichier (schéma, 3 étapes, bouton choisir, modèle, zone de dépôt) ; bandeau « Zéro doublon » (règles + testeur : champ, puces, résultats existe / nouveau / invalide, ajouter) ; « Derniers ajouts » (lignes, annuler, legacy, vide, squelettes) ; fenêtre de confirmation d'annulation ; erreur.
- ImportWizard : 4 étapes (fil d'étapes), dépôt, lecture, colonnes (sélecteurs, exemples, alerte clé, consentement, attestation), vérification (analyse animée, barre, seaux dépliables, mode compléter/garder, note exemple, boutons, export lignes à corriger), terminé (4 compteurs, progression, erreurs, étape suivante, boutons), panneau « Zéro doublon ».

## Ce qui a changé (par nombre)

Tous fichiers : 5 marges `clamp()` → `--ya-pad-card` ; tailles de texte en dur → `--ya-fs-*` (page, card, sub, body, small, cap, label, num-xl/lg/num/sm) ; coins ≥ 20 → `--ya-r-inner` / `--ya-r-card` (18 carte, 14 imbriquée, 12 tuile/bouton, 8 onglet, 6 chip) ; fonds de carte → recette (fond + bordure 1 px + ombre de la Console) ; `ya-gradient-brand` → `ya-fill`, ombres de CTA retirées ; `#fff` sur rouge → `--ya-on-fill`, sur fond nuit → `--ya-text-on-night`.
- **Boutons pilule à disque blanc** (4 + 2) → bouton primaire plat rouge, coin 12, 40 px, même libellé, icône à droite sans disque : « Nouveau segment » (icône + conservée), « Écrire à… » du volet, « Choisir un fichier » (icône upload), « Voir mes clients » de l'étape finale, `BrandBtn` de l'assistant (utilisé par « Vérifier », « Ajouter »…). Boutons ronds 99 → coin 12 : flèches du volet, ⋯, « Changer de fichier ». Sélecteur mode d'import → barre d'onglets Console (coin 12/8).
- **Halos** : 2 `radial-gradient` rouges retirés (MessagesCard, carte « ventes Yuno »), `NIGHT_BG` (2 halos) remplacé par `--ya-night-bg` + filet `--ya-night-border` dans ImportsHome et ImportWizard.
- **rgba/hex** : tous résolus en variables ou `color-mix()` sur variables (ombre du point de courbe → `--ya-red-halo`, cases de la matrice et anneaux du testeur → `color-mix` de la même teinte, ligne de balayage de l'analyse). Plus aucun `#`/`rgba(` hors `radial-gradient` en commentaire : 0.
- ImportsHome : `small ? 14.5 : 15` → tokens ; panneau « testeur » sur `--ya-chip-night`.

## Correctif demandé par le fondateur : bloc du haut de Segments (MessagesCard)

Cause : la ligne du chiffre à gauche et la courbe à droite (`maxWidth: 560`, `justify-content: space-between`) laissaient un trou central sur grand écran, plus marge de 32 px et écarts de 24 px. Maintenant : la courbe prend toute la largeur restante (`flex: 1 1 340px; min-width: 0`, plus de plafond ni de `space-between`), alignement centré, hauteur 84 → 96 (infobulle recalée), écart entre blocs de la carte 24 → 18 (`--ya-gap-card`), marge 22. Aucun élément ajouté ni retiré. Sous 640 px la courbe passe sous le chiffre comme avant.

## Contrôles (grep du guide, sur les 9 fichiers)

radial-gradient 0 · coin ≥ 20 : 0 · `clamp(` : 0 · gradient-brand / shadow-cta / tangerine : 0 · chiffre > 36 : 0 · `maxWidth: 1280` : 0 · `fontSize` en dur : 0 · hex en dur : 0 · rgba : 0. `npx eslint src/tickets/clients/segments src/tickets/clients/imports` : 0 problème.

`borderRadius: 99` restants (légitimes) : pastilles d'état et badges, points, barres de progression/jauges, puces de critères, disques d'icône de canal / d'étape / de statut, bouton rond de la zone de dépôt (icône animée), avatars du schéma.

## Écarts assumés / à surveiller

- Aucune capture : à vérifier en sombre et clair, téléphone et bureau (la ligne de balayage de l'analyse et les cases de matrice utilisent `color-mix`, supporté par les navigateurs cibles).
- `NIGHT_BG` reste exporté dans `imports/zeroRules.ts` (hors liste) avec ses 2 halos ; plus aucun lecteur dans mes fichiers, à supprimer par le propriétaire du fichier. Vérifier qu'aucun autre fichier ne l'importe.
- Autres fichiers hors liste de Clients encore à l'ancien style (NightAudience, SegmentCatalog, WriteModal) : non touchés.
- Le vert « check » du panneau nuit est passé de `#7CE0A2` à `--ya-green-500` (même famille, un peu plus saturé).
