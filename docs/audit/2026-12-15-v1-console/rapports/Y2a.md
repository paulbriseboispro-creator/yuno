# Y2a : restyle Clients (C1, C2, C5)

Fichiers (src/tickets/clients/) : ClientsPage, ClientsOverview, ClientsTable, ClientDrawer, ClientSources, ClientDoor,
NightAudience, WriteModal, SegmentCatalog. Forme seulement. eslint : 0 erreur. tsc : aucune erreur dans mes fichiers
(une erreur préexistante ailleurs : analytics/CommunityTab.tsx:248). Aucune capture prise (pas de serveur ni build, consigne).

## Inventaire avant (ce qui se voit / se clique, inchangé)
- **ClientsPage** : titre + sous-titre ; lien « Importer » (si droit écriture) ; bouton « Écrire à… » (libellé selon sélection / filtre / tous) ;
  état vide (étiquette, titre, texte, bouton) ; erreurs LoadError ; puce de filtre « soirée · groupe » avec croix ; barre de sélection flottante
  (compteur, Écrire, Segment, Export, annuler) ; squelette ; fiche et fenêtre « Écrire ».
- **ClientsOverview** : carte « Base de clients » (total animé, « +N aujourd'hui », « N ce mois », courbe 30 j + infobulle, barre de répartition
  cycle de vie, 5 groupes cliquables avec nombre, %, définition, bandeau endormis + lien) ; 3 cartes : **Joignables** (étiquette, grand %, anneau,
  ligne verte « N sur M clients », phrase grise, lien « Voir les N non joignables → »), Reviennent, Dépense moyenne (delta, définition, lien) ;
  « D'où viennent vos clients » (ClientsSourceMix).
- **ClientsTable** : titre, sous-titre, recherche (+ croix), puces cycle de vie avec comptes, segments enregistrés (+ suppression), 8 filtres
  déroulants (menu, effacer, options, cases/radios), barre de total (« N clients · % de la base »), Enregistrer en segment (champ nom, Enregistrer,
  annuler), Effacer les filtres, Export, bandeau « tout sélectionner », en-têtes triables, lignes (case, avatar, nom, pastilles Ce soir / tag /
  guest list, e-mail, statut, soirées, dernière visite, dépense, joignable, chevron), squelette 8 lignes, état vide + bouton, « N sur M » et « Voir plus ».
- **ClientDrawer** : barre (position, ↑ ↓ fermer), avatar, nom, statut, « Depuis… », « Ce soir », bouton « Écrire à {prénom} », « Copier l'e-mail »,
  3 chiffres, encart historique importé, encart guest list, carte provenance, conseil du moment, porte du club, progression habitué, rythme 12 mois,
  parcours (filtres Tout/Achats/Guest list/Messages, frise, « voir plus »), coordonnées, étiquettes (+ ajout, suggestions), note, états
  chargement/erreur/introuvable.
- **ClientSources** : carte provenance de la fiche (titre, total, résumé, canaux, barres, noms) ; carte « D'où viennent » (période Tout/90 j/30 j,
  barre par famille, légende, lignes par canal dépliables avec top, état vide).
- **ClientDoor** : titre, pastille banni/ok, motif, incidents, bannir (motif, confirmer, annuler) / lever.
- **NightAudience** : titre, sous-titre, sélecteur de soirée, total, barre 3 groupes, 3 tuiles (nombre, %, billets · CA, définition), bandeau pool + lien, note.
- **WriteModal** : surtitre, titre, 2 canaux (E-mail / SMS avec chiffre), lignes « recevront / exclus », 3 messages d'état, Annuler, Préparer.
- **SegmentCatalog** : fenêtre (en-tête, onglets Recommandés/Tous, cartes cochables, pied sticky, Créer N segments) + carte « Étape suivante ».

## Ce qui a changé
- **Tailles de texte** : 134 `fontSize` en dur → tokens `--ya-fs-*` (chiffres : num-xl / lg / num / sm). Plafond 36 respecté (le 40 du
  « Joignables » était déjà à 36). `font:` des champs 14,5 → 14 ; 13,5 → 13.
- **Coins** : 20/22/24/28 → 18 (card) ou 14 (inner) : 19 occurrences ; 16/18 → tokens ; 12 → `--ya-r-tile` ; pied de fenêtres `0 0 28 28` → 18.
  Boutons ronds (fermer, effacer, enregistrer, champs de nom/étiquette, onglets de la fiche) 99 → 12 ou 8.
- **Halos** : 3 `radial-gradient` supprimés (carte Base de clients, en-tête du catalogue) + bordure en dégradé de la carte « Étape suivante ».
- **Dégradés de marque / ombres CTA** : 12 `ya-gradient-brand` → `--ya-fill` plat ; 6 `ya-shadow-cta` retirés ; ombre rouge du badge « Recommandé » retirée ;
  texte en dégradé du titre du catalogue → rouge plat.
- **clamp()** : 17 → `--ya-pad-card` (marges) ou borne haute.
- **hex / rgba** : tous les `#fff` → `--ya-on-fill` (ou `--ya-tip-fg` sur la barre de sélection) ; rgba blancs/noirs/rouges → `--ya-chip-night`,
  `--ya-sand-100`, `color-mix` sur variables ; ombre de la barre flottante → `--ya-shadow-md` ; pied du catalogue rgba + flou → `--ya-card`.
- **Cartes** : Base de clients, 3 KPI, section liste, Provenance, Box de la fiche, NightAudience → `--ya-card-bg` + bordure/ombre de la Console.
- **Boutons** :
  - « Écrire à des clients » (en-tête) : pilule à disque blanc → `CtaButton` du kit (rouge plat, coin 12, même libellé, flèche à côté, même `onClick`).
  - Idem « Écrire à {prénom} » de la fiche, et « Créer N segments » du catalogue (rouge plat 40 px, flèche sans disque).
  - Carte **Joignables** : mêmes éléments (étiquette, grand %, anneau, ligne verte, phrase grise, lien), seule la forme change (carte Console, marge 22, coin 18, plus de lift de 4 px).
  - **Fiche client** : tous les blocs et chiffres conservés ; cartes en Console, onglets du parcours en barre d'onglets (coin 12 / 8).

## Contrôles grep (par fichier)
radial-gradient 0 ; coin ≥ 20 : 0 ; clamp( : 0 ; fontSize numérique : 0 ; maxWidth 1280 : 0 ; hex : 0 ; rgba : 0 ; dégradé de marque / ombre CTA : 0.
`borderRadius: 99` restants (tous justifiés) : points, avatars, barres de progression et de répartition, pastilles d'état (Ce soir, tag, guest list,
statut de cycle, badge « Recommandé »), cases radio des filtres, disque « check » vert du catalogue, squelettes d'avatar/pastille.
`ya-tangerine` : 1 (NightAudience, couleur de série du groupe « déjà une place », à garder).

## Écarts assumés / à regarder
- Sélecteur `<select>` de soirée, champs, hover « lift » des boutons secondaires (Importer, Voir plus) gardés (déjà à la forme Console).
- Les étiquettes capitales gardent leur style inline (token `--ya-fs-label` + mono = Inter) plutôt que la classe `ya-label`.
- Les 6 icônes-disques de la fiche (34 px) et de la frise (32 px) restent rondes (pastilles d'icône).
- Fenêtres : `Modal` plafonne déjà à 18 ; le pied du catalogue est maintenant opaque (`--ya-card`).
- Non vérifié visuellement (sombre/clair, mobile) : à voir par le relecteur.
