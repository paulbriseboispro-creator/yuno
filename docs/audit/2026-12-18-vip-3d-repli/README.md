# Réservation de table en 3D : le repli 2D sur un réseau moyen (18/12)

Page Billets de « No more Fridays » (club démo), téléphone émulé (iPhone, CPU ÷4), cache vidé, réseau bridé par CDP
(`Network.emulateNetworkConditions`, service worker contourné).

## Ce qui faisait tomber la 3D

L'aperçu ne pèse que 113 Ko (`top.webp` 89 Ko + `top_light.webp` 25 Ko, Supabase Storage, `cache-control: private,
no-cache`). Mais il ne partait qu'au **montage** de la section, ~8 s après la lecture du paquet (la page attend ses
autres lectures), en même temps que l'affiche, le texte de la 3D (section `vip`, 67 Ko) et le code du calque (16 Ko).
Le délai de 4 s comptait depuis ce montage.

| Réseau | Avant (yunoapp.eu) | Après (cette branche) |
|---|---|---|
| Normal | 3D, aperçu en 0,1 s | — |
| 3G rapide (562 ms, 180 Ko/s) | 3D, aperçu en 2,1 s après montage (limite) | 3D, aperçu prêt **3,4 s avant** le montage |
| Salle (900 ms, 90 Ko/s) | **plan 2D** : aperçu en 4,07 s, délai 4 s (`before-club.jpg`) | 3D, aperçu prêt 4,9 s avant le montage (`after-club.jpg`) |
| 3G lente (2 s, 50 Ko/s) | **plan 2D** | 3D, aperçu prêt 11 s avant le montage (`after-slow3g.jpg`) |

## Ce qui a changé

- L'aperçu et la section `vip` se préchargent dès que le paquet est lu (page Billets) et dès la page de la soirée.
- Patience 15 s au lieu de 4 s, avec un squelette animé (rien en « réduire les animations ») ; une image en échec est
  redemandée une fois.
- Le code du calque se précharge après l'aperçu, plus en même temps.
- Inchangé : contrat de `get_event_vip_3d`, chemin de paiement, repli « économie de données ».

## Aperçu « Ce que voient vos clients » de la Console : salle rognée (18/12)

Le calque intégré (`embed`) reprenait la bande de cadrage du plein écran : sous une barre de 96 px, jusqu'à 26 px SOUS
le haut de la carte du bas. Sans carte ouverte, la bande finissait 26 px sous le cadre : la salle était rognée en bas et
décentrée. `fitBand` (`model.ts`, testé) : en intégré, sous le titre mesuré, jusqu'au bas du cadre moins 16 px (ou au-dessus
de la carte quand elle est là) ; plein écran client inchangé. Captures `console-before-1440.jpg`, `console-after-1440.jpg`,
`console-after-430.jpg`.
## « Complet » aligné sur le paiement (oui de Paul, 18/12)

La 3D comptait les tables libres du plan ; le paiement (`create-table-checkout`) refuse une catégorie dès que ses
réservations actives, placées ou non, atteignent `table_zones.tables_count`. Salon : 2 tables, 2 réservations payées
dont une sans table : la 2D disait « Complet », la 3D « 1 libre » et le paiement aurait refusé. La 3D applique
désormais la même règle, depuis une source unique lue aussi par la 2D (`zoneTablesLeft`, `src/lib/tableZoneCapacity.ts`) :
`after-salon-complet.jpg`. Les compteurs « libres » sont plafonnés aux places restantes : Bord de piste (2 tables, 1
réservation payée sans table) affiche « 1 libre », plus « 2 libres ».
