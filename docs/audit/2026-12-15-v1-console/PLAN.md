# V1 de la Console : plan de correction (15/12)

Source : « Erreurs à corriger Yuno » (PDF de Paul, 16 pages, 11/12). Ce plan reprend chaque point,
le rattache au code, le range dans un lot, et fixe la méthode qui prouve qu'il est fini.
Suivi point par point : `REGISTRE.md` (même dossier). Rien n'est encore codé.

Règle de Paul : la session qui pilote est en Fable ; les agents sont en Opus ou en Sonnet.

## 1. Les 30 points du document

Chaque point a un code. « Fichiers » = ce que le repérage a trouvé dans le code.

### Réglages

| Code | Demande de Paul | Ce que dit le code | Type |
|---|---|---|---|
| R1 | Retirer « Aperçu de la page client » | `OwnerVenue.tsx` l. 593-612, bloc isolé. Logo et bannière du même groupe restent | Retrait |
| R2 | « Publier ma page » devient une frise des étapes avant de pouvoir vendre (profil public, 1re soirée, billetterie, Stripe) | Les étapes existent déjà : `useOwnerOnboarding` (7 étapes, détectées seules) et `useOrganizerOnboarding` (6). Il manque un signal « billetterie ouverte », à lire dans `ticket_rounds` | Refonte |
| R3 | « Mon établissement » en deux pages : Profil public + infos légales, adresse, fiscal. Même structure que l'organisateur | Club : `OwnerVenue.tsx` (1 024 l., une page qui défile). Orga : `OrgAppProfile.tsx` (634 l., une carte) + `OrgAppOrganization.tsx` (page de liens). Deux codes pour le même besoin | Refonte + mise en commun |
| R4 | Trier l'inutile sur la page | Reste après R1, R5, R6 : profil, réseaux, galerie, infos légales. Bloc « Bar & menu » déjà masqué (pilier en pause) | Retrait |
| R5 | Supprimer « Documents d'accès » partout | Table `venue_access_documents`, bloc dans `OwnerVenue`, téléchargement dans `OrderConfirmation.tsx`, ~14 clés ×3, une phrase d'aide. **La pièce jointe à l'e-mail promise à l'écran n'a jamais été codée** | Retrait |
| R6 | Retirer « Mode marque blanche » et « Prendre en charge la commission » | `venues.hidden_from_map`, `venues.absorb_yuno_fees`, et le jumeau organisateur `organizer_profiles.absorb_yuno_fees` (`OrgAppProfile` l. 472). Sans l'écran, tout continue de marcher aux valeurs par défaut | Retrait |
| R7 | Page Assistants IA reprise de zéro : simple, explique qu'on branche son abonnement IA, liste des connecteurs (Claude seul) | `AiAssistantsSettings.tsx` (324 l.), une page pour club, manager, orga. **Le compte CRM ouvre la même page** : ne rien lui casser | Refonte |
| R8 | Staff : retirer le Briefing, mettre l'ajout d'un manager dans Équipe (plus de page Managers) | `OwnerStaff.tsx` (761 l., onglets), `TeamBriefingTab`, `OwnerManagers.tsx` (497 l.). Le briefing est aussi lu par l'app Pro (`StaffNightPanel`, `ProHome`, `NightOpening`) et par le VIP « Ce soir » | Retrait + fusion |
| R9 | Assistance Yuno : pleine largeur, style de la Console, et un journal qui note vraiment les actions importantes | `SupportAccessSettings.tsx` (384 l., `max-w-2xl`). Le journal ne note aujourd'hui que ce que Yuno écrit sur 10 tables pendant un accès. Rien sur la billetterie ni la connexion vue côté pro | Refonte + base |

### Clients

| Code | Demande | Code | Type |
|---|---|---|---|
| C1 | « Tous les clients » au style Yuno Tickets, sans rien perdre | `src/tickets/clients` (6 400 l., 18 écrans). Les couleurs sont déjà celles de la Console ; ce qui reste du CRM est la **forme** : halos rouges, coins de 20 px, boutons pilule, tailles de texte en dur (~390), largeur 1 280 | Restyle |
| C2 | Fiche client au même style | `ClientDrawer.tsx` (531 l.) | Restyle |
| C3 | Segments au même style, et corriger le vide du bloc du haut | `segments/MessagesCard.tsx` l. 83-91 : le chiffre à gauche, la courbe plafonnée à 560 px à droite, un trou au milieu | Restyle + correction |
| C4 | Avertis, Meilleurs clients, Origines : trois pages refaites et rangées dans le parcours Clients | Ancienne page encore montée (`OwnerCustomers` 1 222 l., `OrgAppCustomers` 1 003 l.) pour deux onglets seulement. Origines = pays par indicatif + villes (`event_origin_cities`) + globe. Avertis = tables d'incidents et de bannis. Meilleurs = tri par dépense | Refonte |
| C5 | La carte « Joignables » garde rond, texte vert, lien | Règle générale T5 | Règle |

### Ventes et finances

| Code | Demande | Code | Type |
|---|---|---|---|
| V1 | Paiements refait de zéro : largeur, moins de texte, frais Stripe clairs. Direction à voir ensemble | Club : `OwnerBilling.tsx` (528 l., mélange abonnement + Stripe). Orga : `OrgAppPayments.tsx` + `OrgStripeConnectCard.tsx`. Deux codes. Les taux sont écrits en dur dans des textes | Refonte + mise en commun |
| V2 | Compta en pleine largeur | `OwnerAccounting.tsx` l. 465 (`max-w-5xl`) | Largeur |
| V3 | Commandes : onglets dans l'ordre Billets, Tables VIP, Guest list ; ligne billets aérée | `OwnerOrders.tsx` `ALL_TABS` + menu club. Grille `1fr 120px 80px 100px 40px` : la 1re colonne avale tout | Correction |
| V4 | Une seule liste de commandes avec filtres, au lieu de trois pages | Trois composants de ~490 l. copiés-collés, trois vocabulaires de statut, trois fenêtres de détail | Refonte |
| V5 | Remboursements : tout refaire, guider | `OwnerRefunds.tsx` (572 l., `max-w-3xl`). Aujourd'hui : menu → choisir la soirée à la main → cocher → motif. **Aucun bouton « Rembourser » depuis une commande.** La logique d'argent (`owner-refund`, `sale-refund.ts`) ne bouge pas | Refonte d'écran |

### Événements

| Code | Demande | Code | Type |
|---|---|---|---|
| E1 | Guest list : plus simple à gérer quand il y a beaucoup de listes ; les « types » incompris ; pleine largeur | `OwnerGuestList.tsx` (525 l., `max-w-4xl`) : une soirée à la fois, des cartes empilées, ni recherche ni vue d'ensemble. Les pastilles Normale / Boisson / VIP ne sont pas des quantités : elles disent ce que le lien public propose ; les quantités sont dans chaque part | Refonte |
| E2 | Billetterie : le réglage est « un enfer » ; garder la fenêtre d'un billet ; améliorer le guide ; peut-être copier un billet | `OwnerTicketing.tsx` (2 212 l.) : 8 blocs de réglage empilés par soirée, 4 modes de vente × 3 modes d'ouverture. Guide `ActivationWizardDialog` : en mode simple, un seul billet possible avant de publier | Refonte |
| E3 | La Liste privée sert à quoi ? | C'est la liste d'attente du **lancement de Yuno** (`launch_waitlist`), pas celle du club. Le club n'a plus le droit de la lire depuis mai : la page est vide pour lui. À retirer du menu club | Retrait |
| E4 | Retirer le Check-in de la Console organisateur | `OrgAppCheckin.tsx` (1 395 l.). **Attention : l'app Yuno Pro ouvre justement cette page pour la porte d'un organisateur** (`ProAppGate`), et un membre « scanneur » n'a qu'elle | Décision |
| E5 | Line-up : retirer la recherche de DJ Yuno, garder les artistes avec photo et Instagram | `DJLineupSelector` + `GuestArtistsEditor`. Piège : l'enregistrement efface puis réécrit `event_djs` ; sans l'écran il viderait les line-up existants | Retrait prudent |
| E6 | Rareté & FOMO repris de zéro, pleine largeur, et plus aucun réglage FOMO ailleurs | `OwnerScarcity.tsx` (715 l., `max-w-2xl`). Ailleurs : « Seuil dernières entrées » de la fenêtre billet (**donnée morte, aucun écran public ne la lit**), visibilité des rounds, compteur des guest lists | Refonte |
| E7 | Live Night : pour les organisateurs aussi ; sans radio staff ; « CA ce soir » douteux ; page à revoir pour suivre la soirée de loin | `OwnerLiveNight.tsx` + `useLiveNightData` (919 l., lié au club). Pas de page côté orga. Radio staff = le fil de la Console **et** les appels entre postes des apps staff (`StationCallSheet`, RPC `staff_station_call`) | Refonte |

Réponse sur « CA ce soir » : ce chiffre additionne ce qui est passé par Yuno pour la soirée (billets payés
hors frais, acomptes de tables, bar quand il existera). Ce n'est pas le chiffre d'affaires du club : Yuno ne
voit ni la caisse ni le bar. Il sera renommé (proposition : « Ventes Yuno de la soirée ») et les remboursements
en seront déduits.

### Analyses

| Code | Demande | Code | Type |
|---|---|---|---|
| A1 | Tout garder, tout passer au style Yuno Tickets | `src/tickets/analytics` (9 600 l.). Même constat que C1 : couleurs déjà justes, forme CRM (~550 tailles en dur, 11 halos, boutons pilule) | Restyle |
| A2 | Supprimer « Parcours client » | `journey/` (1 987 l.), 3 routes, 1 entrée de menu, 1 lien, textes d'aide. Les fonctions en base restent | Retrait |
| A3 | En direct : paniers et étapes de paiement faux, lieux faux, et ne compter que les gens sur une page du club ou de ses soirées | Cinq causes repérées, voir § 6 | Correction de fond |

### Transverse

| Code | Demande | Code | Type |
|---|---|---|---|
| T1 | Renommer « Owner » en « Club » | Le nom visible est déjà « Console Club » presque partout. Restent ~270 lignes de texte (aide surtout). L'adresse `/owner` : 700 occurrences + e-mails | Texte |
| T2 | Pages communes : même design et mêmes fonctions | 40 routes partagent déjà un seul composant. 15 métiers ont encore deux codes, voir § 5 | Mise en commun |
| T3 | Squelettes de chargement : pleine taille, beaux, animés | Six systèmes différents. Celui de la Console est une pulsation fixe, plafonné à `max-w-4xl`. Un vrai balayage existe déjà, mais pour l'app client seulement | Socle |
| T4 | Toutes les pages en pleine largeur | ~55 pages plafonnées, de 640 à 1 680 px | Socle |
| T5 | Restyle = le design seulement, jamais les éléments | Garanti par l'inventaire avant / après, § 3 | Règle |

## 2. Les lots, dans l'ordre

Un lot ne commence que si le précédent dont il dépend est « Revu ». Deux agents ne touchent jamais le même fichier.

**Vague 0, le socle (en série, d'abord).** Tout le reste s'appuie dessus.
- S1 Pleine largeur : une seule règle de page (marges, largeur) appliquée aux ~55 pages. T4, V2.
- S2 Squelette : un seul composant animé pour la Console, une forme par famille de page (liste, tableau de chiffres, formulaire, fiche). T3.
- S3 Kit de style : faire tomber la forme CRM à la source (`theme.css`, `kit.tsx`, `anaUi.tsx` : boutons, coins, halos, tailles de texte nommées). Prépare A1 et C1-C3.
- S4 Nom : « Club » partout où « Owner » se lit. T1.

**Vague 1, les retraits (en parallèle, rapides, peu risqués).**
- X1 Réglages : R1, R5, R6, R4.
- X2 Staff : briefing (R8, Console + apps staff), radio staff et appels de poste (E7 partie retrait).
- X3 Soirées : E5 line-up, E3 Liste privée, seuil mort du billet (E6 partie retrait).
- X4 Analyses : A2 Parcours client. Commandes : V3.

**Vague 2, les restyles sans changement (en parallèle).**
- Y1 Analyses, onglet par onglet (A1).
- Y2 Clients, fiche, Segments, Imports (C1, C2, C3, C5).

**Vague 3, les refontes (une maquette validée par Paul avant tout code).** Quatre équipes.
- Équipe Réglages : R2 + R3 (page commune club / orga en deux sous-pages, frise), R7, R8 (manager dans Équipe), R9.
- Équipe Ventes : V1 Paiements (page commune), V4 + V5 (une liste de commandes, le remboursement part de la commande).
- Équipe Soirées : E2 Billetterie, E1 Guest list, E6 Rareté & FOMO.
- Équipe Suivi : E7 Live Night (club + orga), A3 En direct, C4 (Meilleurs clients, Avertis, Origines).

**Vague 4, l'assemblage.** Mode d'emploi (3 langues), assistants IA, `CLAUDE.md`, recette complète des deux
consoles, canal bêta, tour de Paul, mise en ligne.

## 3. La méthode : corriger, vérifier, prouver

Chaque point suit les mêmes sept étapes. Son état vit dans `REGISTRE.md`.

1. **Fiche.** La demande de Paul recopiée mot pour mot, puis « c'est fini quand… » en phrases vérifiables. Pour
   un restyle : l'**inventaire** de chaque élément de la page (chiffres, boutons, filtres, liens, états vides),
   relevé avant de toucher au code.
2. **Maquette** (refontes seulement). Cliquable, aux vraies données de la démo, validée par Paul. Pas de code avant.
3. **Construction.** Un agent, une branche, une liste fermée de fichiers. Les fichiers partagés par tous (menus,
   routes, dictionnaires de langue) ne sont modifiés que par la session qui pilote : l'agent livre ses textes
   dans un fichier à part (3 langues) et une note de menu.
4. **Contrôles automatiques.** Build, lint à zéro erreur, tests, `check-selects.py` si une requête change, un à la
   fois (jamais plusieurs contrôles lourds en parallèle).
5. **Revue par un autre agent** (Opus), qui n'a pas écrit le code : il lit le diff contre la fiche, coche
   l'inventaire élément par élément, cherche ce qui a été cassé à côté.
6. **Preuve à l'écran.** Captures par le compte démo (`scripts/demo/drive.mjs`) : Console Club et Console
   Organisateur, thème sombre et clair, grand écran et téléphone, page pleine et page vide, squelette compris.
   Avant / après côte à côte.
7. **Validation de Paul**, par vague, sur les captures puis sur le canal bêta.

États : À faire → Fiche → Maquette validée → Construit → Contrôlé → Revu → Prouvé → Validé.
Un point n'avance pas sans la pièce de l'étape (fichier, capture, sortie de test) rangée dans le dossier.
Une erreur croisée en chemin se corrige ou s'inscrit au registre, même si elle n'est pas dans le PDF.

Garde-fous qui ne bougent pas : aucune logique d'argent modifiée (remboursement, frais, Stripe) ; aucune table
ni colonne supprimée (on retire l'écran, pas la donnée) ; migrations répétées hors prod avant d'être appliquées,
avec l'accord de Paul ; le compte CRM, Madrid, les DJ et les agences ne sont pas touchés.

## 4. Qui fait quoi

| Travail | Modèle | Pourquoi |
|---|---|---|
| Pilotage, fiches, assemblage, menus, routes, langues | Fable (cette session) | Vue d'ensemble, fichiers partagés |
| Refontes, SQL de l'En direct, tout ce qui frôle l'argent, revues | Opus | Jugement |
| Retraits, largeurs, passes de restyle, textes, captures | Sonnet | Volume, règles claires |

## 5. Réponse à l'hypothèse de Paul (T2)

Oui, elle est juste. Le code le fait déjà pour 40 pages : une seule page, qui sait si elle sert un club ou un
organisateur. Là où il y a deux codes, les deux consoles ont divergé, et c'est exactement là que le PDF trouve
des défauts. Mettre en commun retire du code et empêche qu'une correction oublie l'autre console.

Deux codes pour un métier, et ce que le plan en fait :

| Métier | Club | Organisateur | Dans la V1 |
|---|---|---|---|
| Établissement / profil | `OwnerVenue` | `OrgAppProfile` + `OrgAppOrganization` | Une page (R3) |
| Paiements | `OwnerBilling` | `OrgAppPayments` | Une page (V1) |
| Équipe | `OwnerStaff` + `OwnerManagers` | `OrgAppTeam` | Même structure (R8) |
| Soirée en direct | `OwnerLiveNight` | `OrgAppEventLive` | Une page (E7) |
| Anciens clients | `OwnerCustomers` | `OrgAppCustomers` | Supprimés après C4 |
| Accueil, campagnes, SMS, aide, guide de démarrage, anciennes tables | deux codes | deux codes | Pas dans le PDF : hors V1 |

L'adresse `/owner` reste (700 liens, dont ceux des e-mails déjà envoyés). Seul le nom visible change.

## 6. En direct : ce qui est cassé (A3)

1. **Lieu.** Il vient de l'adresse IP, par un service gratuit (ipapi.co) appelé depuis le serveur. En 4G ou
   derrière un VPN, l'IP désigne la passerelle de l'opérateur, pas la personne. Le service refuse aussi des
   appels sans que rien ne le note. Piste : le pays et la ville que Cloudflare donne déjà à chaque visite, sans
   service tiers ; et ne placer un point que si le lieu est connu.
2. **Périmètre.** Une visite compte pour le club ET pour l'organisateur de la même soirée, et le navigateur peut
   garder l'étiquette d'une page précédente. Piste : le serveur décide du périmètre depuis la page réellement
   ouverte.
3. **Paniers et paiements.** Le compteur ne garde que la dernière étape de chacun : quelqu'un qui passe au
   paiement sort des paniers. Fenêtres différentes (10 min pour les étapes, 75 s pour « en ce moment »). Un
   visiteur qui part payer dans son app bancaire disparaît.
4. **Étape jamais écrite** quand la page de paiement est la première de l'onglet, ou quand le suivi change
   d'identifiant en route.
5. **Erreurs avalées** côté serveur : une étape qui échoue ne laisse aucune trace.

Avant de corriger : mesurer en prod (lecture seule) combien de visites n'ont ni lieu ni étape, pour chiffrer
chaque cause.

## 7. Décisions attendues de Paul

1. **Check-in organisateur (E4).** L'app Yuno Pro ouvre cette page web pour la porte d'un organisateur. Proposition :
   la retirer du menu de la Console, la garder pour l'app Pro et les scanneurs.
2. **Nom de la deuxième sous-page de « Mon établissement » (R3).** À choisir ensemble. Pistes : « Informations
   légales », « Société et facturation ».
3. **Journal d'Assistance (R9).** Je comprends : noter tout ce que Yuno fait dans le compte pendant un accès
   (connexion, soirée créée, billetterie ouverte, tarif modifié…). À confirmer.
4. **Radio staff (E7).** « Disparaît de partout » inclut-il les appels entre postes des apps staff (renfort,
   sécurité, arrivée VIP) ? Proposition : oui.
5. **Briefing (R8).** Retiré aussi de l'app Pro (la « consigne du soir » à l'ouverture) ? Proposition : oui, les
   données restent en base.
6. **Marque blanche et commission (R6).** Les comptes qui les ont déjà allumées : on remet à zéro, ou on laisse ?
   Je compte d'abord combien il y en a.
7. **Liste privée (E3).** Proposition : retirée du menu club.
8. **Commandes (V4, V5).** Une liste unique, et le remboursement part de la commande elle-même. La page
   Remboursements devient l'historique. À valider sur maquette.
9. **Paiements (V1).** Séance de travail ensemble avant la maquette, comme demandé.
10. **Console Manager** (`/manager`, troisième console) : elle suit le club partout. À confirmer.
