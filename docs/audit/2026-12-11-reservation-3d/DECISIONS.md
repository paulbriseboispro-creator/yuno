# Réservation de table en 3D — décisions

> **15/12, Paul : prix de la salle Casanova chez OUI.JADORE confirmés** (« Oui, ces prix ») : Backstage (tables 1 à 4)
> 400 €, patio (5 à 7) 320 €, piste (8 et 9) 280 €, acompte 50 % (200 / 160 / 140 €), 8 personnes au plus. Les NOMS des
> trois catégories et le oui pour écrire chez OUI.JADORE ne sont pas encore donnés.

## Décisions de Paul du 13/12/2026 (elles font foi)

Elles l'emportent sur les recommandations du tableau d'origine, gardé plus bas pour mémoire. Règle générale de Paul :
« notre simulation d'aujourd'hui est top, on se base sur ça » : la maquette validée fait foi pour tout le reste.
Là où `SPEC.md` dit autre chose (2.4, 3.1, 4.1, tableau des états « Voir quand même », lot 7), c'est ce tableau qui gagne.

| # | Décision de Paul |
|---|---|
| D1 | Les mots de la maquette validée (boutons, pastille, question du nombre de personnes). Rien à renommer. |
| D2 | Déjà tranchée (11/12) : aperçu sur la page Billets, plan à l'horizontale, pivot en plein écran. |
| D3 | **Non.** Un club sans plan 3D garde le parcours 2D d'aujourd'hui, tel quel. Pas de lot « même parcours en 2D » (lot 7 et écran `c7` abandonnés). |
| D4 | Seul ce qui déplace quelque chose dans la salle coupe la 3D (table, mur, élément). Prix, catégorie, couleur, capacité, numéro, nom, blocage, étiquettes, photo de fond ne la coupent pas. Les numéros de table ne sont jamais cuits dans les images. |
| D5 | Si le club remet son plan exactement comme avant, l'écran propose « Réactiver la 3D » (un clic, la base vérifie que c'est identique). |
| D6 | **Paul est prévenu.** Quand un club touche à son plan et que cela coupe la 3D, une notification arrive dans son admin (`emit_admin_notification`, avec `dedup_key`, type au catalogue et dans `adminNotifLink`). |
| D7 | **Les organisateurs peuvent demander une 3D.** La demande arrive à Paul, qui accepte ou refuse au cas par cas. |
| D8 | **Toujours gratuit.** Aucun prix, aucune mention d'« offre de lancement » ou d'offre limitée, nulle part. |
| D9 | Sans objet : c'est Paul qui modélise. Pas d'écran de refus à construire ; une vérification simple à la livraison suffit. |
| D10 | Club qui place lui-même ses clients : on choisit une zone, la carte dit que le club place dans cette zone. |
| D11 | Déjà tranchée (11/12) : le nombre de personnes est demandé en premier, le plan n'allume que les tables assez grandes. |
| D12 | **Une table prise est éteinte.** Pas de « Voir quand même », pas de visite. |
| D13 | Par défaut : avec « Réduire les animations » du téléphone, la 3D reste, sans vols ni respiration (fondus courts). À confirmer par Paul, ne bloque rien. |

Hors périmètre de cette zone : la page de confirmation après paiement et l'étape « Créer un compte » des tables (zone
« Après paiement », qui possède `OrderConfirmation.tsx`, `VerifyTicketPayment.tsx`, `VerifyTablePayment.tsx`). Les vols
vidéo gardent leurs anneaux blancs. Aucun rendu Blender sans le oui de Paul.

---

## Tableau d'origine (11-12/12, recommandations de la session maquette, pour mémoire)

Chaque décision a ma recommandation en premier. Rien n'est codé avant tes réponses.
Déjà décidé par toi (rappel, pas rouvert) : la 3D est une option pour le CLIENT ; le club gère en 2D ; aperçu sur la
page de la soirée + calque plein écran ; c'est toi qui fabriques chaque 3D ; onglets « 2D » / « 3D » dans Plan de
salle ; demande → notification super admin ; toute modification du plan 2D coupe la 3D.

| # | Question | Ma recommandation | Autres choix |
|---|---|---|---|
| D1 | **Noms visibles** | Client : bouton **« Réserver une table »** (avec « dès 300 € »), pastille **« Vue 3D »** sur le plan, question **« Vous serez combien ? »**, bouton **« Voir les N tables pour 6 »**. Club : onglet **« 3D »**, option **« Plan 3D »**, « Demander mon plan 3D ». EN : « Book a table » / « How many of you? » ; ES : « Reservar una mesa » / « ¿Cuántos seréis? » | « Vue immersive », « Visiter la salle » |
| D2 | **Où vit l'aperçu ?** | **Tranchée par Paul (11/12)** : sur la page `/billets`, en tête des Tables VIP, plan à l'horizontale ; l'entrée en plein écran se fait par un pivot animé. La page de la soirée ne change pas | — |
| D3 | **Un club SANS 3D a-t-il le même parcours, avec le plan 2D ?** (bouton unique, « Vous serez combien ? », plan 2D plein écran, table pré-choisie au paiement) | **Oui** : ton idée d'un bouton qui ouvre « dans tous les cas » le plan va dans ce sens, et la page Billets n'a plus qu'une forme. À construire juste après la 3D (lot 7) | Non : la 2D garde formule d'abord, plan au paiement |
| D4 | **Qu'est-ce qui coupe la 3D ?** | Ce qui **déplace quelque chose dans la salle** : ajouter / retirer / déplacer / tourner / redimensionner une table, un mur, un élément (bar, DJ, scène, entrée…). **Ne coupe pas** : prix, catégorie d'une table, couleur, capacité, numéro et nom de table, blocage, étiquettes, photo de fond. Condition : tu ne cuis **jamais** les numéros de table dans les images (la page les dessine) | Toute différence du plan, même un prix (plus simple mais coupe la 3D pour rien, et le club n'ose plus toucher à son plan) |
| D5 | **Si le club remet son plan exactement comme avant** (il annule sa modification) | La 3D ne revient pas seule, mais l'écran propose « Réactiver la 3D » (un clic du club, la base vérifie que c'est bien identique) | Elle revient toute seule ; ou il faut toujours une nouvelle demande |
| D6 | **Quand un plan change et coupe la 3D, es-tu prévenu ?** | **Non** : seule la demande du club te notifie ; la liste Pros › Plans 3D montre « À mettre à jour » | Une alerte à chaque coupure |
| D7 | **Organisateurs** | 3D du **club** seulement. Une soirée d'organisateur chez un club 3D a la 3D du club ; une soirée avec son plan propre ou un organisateur sans club : 2D. Pas d'onglet 3D dans la Console Organisateur | Proposer aussi la 3D aux organisateurs (plan par soirée : beaucoup de travail pour une nuit) |
| D8 | **Prix de l'option** | **Offerte pendant le lancement**, aucun prix affiché ; on fixe un prix quand tu sais combien de temps te prend un club | Payante dès le départ (abonnement, ou frais de fabrication) |
| D9 | **Paquet incomplet** (une table sans vue assise) | **Refusé** à la livraison : chaque table du plan a sa position sur la vue de haut ET sa vue assise | Accepté, la table sans vue s'ouvre sur la carte seule |
| D10 | **Club qui place lui-même ses clients** (le client ne choisit pas sa table) | La 3D reste une visite : on choisit une **zone**, la carte dit « Le club vous place dans cette zone » | Pas de 3D pour ces clubs |
| D11 | **Taille du groupe** | **Tranchée par Paul (11/12)** : toujours demandée en premier, en plein écran ; le plan n'allume que les tables assez grandes | — |
| D12 | **Table prise : peut-on quand même la visiter ?** | Oui, par « Voir quand même » (on ne vend pas un rêve qu'on cache) ; pas de bouton de réservation | Non, aucune vue pour une table prise |
| D13 | **« Réduire les animations »** | La 3D reste, sans vols ni respiration (fondus courts) | Retomber sur la 2D |
