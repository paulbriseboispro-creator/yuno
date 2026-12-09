# Audit 3 — Bouteilles / menu d'une table VIP (24/11/2026, lecture seule)

## Verdict : B (éteint avec le pilier, rien ne casse la vente) + 3 incohérences à connaître

### Vérifié OK
- Service VIP (club et orga) : les précommandes SONT visibles en prod, non gatées : useVipNight.tsx:244 (status preorder inclus), useOrganizerVipData.ts:65, OwnerVipService.tsx:196, OrgAppVipService.tsx:127, vip-service/ServiceOrdersTab.tsx:97, VipHomeTab.tsx:97, VipEventBar.tsx:125. Validation = useVipNight.tsx:761.
- vip_table_orders accepte 'preorder' : migration 20260929233000_vip_host_team_service.sql:48-51.
- Précommande = réglée À LA TABLE, jamais en ligne : total_price/acompte inchangés (create-table-checkout 931-960, 1206-1238 insèrent vip_table_orders status 'preorder' + items). Donc rien dans le CA (fees.ts tableRevenue 66-70), rien dans la facture. Cohérent.
- Lecture anon du menu : migration 20260715130000 (vip_menu_items actifs + vip_menu_eligibility). Colonnes venues vip_menu_visibility/vip_preorder_enabled/display_mode dans publicColumns.ts:46 et lues dans TableCheckout.
- La migration 20261002100000 n'a PAS touché vip_menu_visibility / vip_preorder_enabled : la config éventuelle d'un club survit.

### Gates (visible en prod ?)
| Point d'entrée | Fichier:ligne | Prod |
|---|---|---|
| Vitrine menu + précommande au checkout table | src/pages/TableCheckout.tsx:1231 `DRINKS_PILLAR_LIVE && venue?.id && <VipMenuPreview…>` | INVISIBLE |
| Onglet « Carte » (VipMenuManager) du Service VIP club | src/pages/OwnerVipService.tsx:253 (rendu :365) | INVISIBLE (seul endroit où on crée menu, éligibilité par pack/zone, bouteilles incluses is_included, visibilité, interrupteur précommande) |
| Route /owner/menu, /manager/menu | App.tsx:1113, 1213 (drinksRoute) + app-shared.tsx:196 | redirige /owner/dashboard |
| Page conso à table /vip-menu/:venueId | App.tsx:1194 | redirige /explore |
| Teaser boissons page soirée | EventDetails.tsx:1847 | invisible (EventDrinksTeaser, bar, pas bouteilles de table) |
| Libellé revenu Service VIP | VipOverviewTab.tsx:190 | "revenueTables" (cosmétique) |
| Service VIP : files, précommandes, QuickAdd | non gatés | VISIBLE |
| Création du pack (OwnerTables.tsx:286) | non gaté | VISIBLE mais écrit `included_bottles_quota: 0` en dur |

### Constats
IMPORTANT
1. Aucun écran de création du menu bouteilles n'est joignable : VipMenuManager n'est monté que dans l'onglet gaté (OwnerVipService.tsx:365). Organisateur seul (sans club) : aucun écran du tout, et vip_menu_items est venue-scopée (venue_id) → pas de menu possible sans club (src/hooks/useOrganizerVipData.ts lit seulement). Pour Amoris × Casanova, le menu se configure côté CLUB (Casanova) uniquement.
2. create-table-checkout/index.ts:931 et :1206 testent `event.venue_id`, alors que le front résout `venue_id ?? partner_venue_id` (TableCheckout.tsx:345). Soirée MENÉE par l'orga chez un club partenaire (venue_id NULL) : la sélection du client est silencieusement perdue (aucune ligne vip_table_orders). À corriger avant de rouvrir.
3. Prix NON relus en base : unitPrice/quantity viennent du navigateur (index.ts:933, 953 ; payload :48-52). Aucune vérification que menuItemId appartient au club, que vip_preorder_enabled est vrai, ni des bornes de quantité. Impact limité (montant jamais encaissé en ligne, hôte valide la précommande) mais le hôte lit un total falsifiable.
4. `included_bottles_quota` n'est écrit nulle part dans l'UI (OwnerTables.tsx:286 → 0 ; l'affichage « N bouteilles » TicketSelection.tsx:1364 / EventDetails.tsx:658 ne s'allume qu'avec une valeur posée en base). « Bouteilles incluses » = en pratique texte de la description du pack, ou is_included via VipMenuManager (gaté).
MINEUR
5. Réglages du Service VIP (OwnerVipService.tsx:455) montre VipQRCodeSection : QR vers /vip-menu/:venueId, qui redirige /explore quand le pilier dort → QR imprimé inutilisable. Le garder masqué/ne pas l'imprimer.
6. Le client n'a aucun récap de sa précommande après achat : OrderConfirmation et send-vip-confirmation n'en parlent pas ; VipOrderTracking vit seulement dans VipMenu.tsx (route paused).
7. Précommande insérée sur la réservation `pending` (avant paiement, :1206) : abandon = lignes supprimées en cascade (FK ON DELETE CASCADE) ; OK.
8. VipMenuManager contient deux réglages « bar » : interrupteur vente solo / Mode Live (VipMenuManager.tsx:501-507, 589-596, update venues.solo_bottle_sale_enabled :406). Rouvrir l'onglet tel quel exposerait le Mode Live → à masquer.

## Plan minimal (rouvrir SEULEMENT les bouteilles de table)
1. src/lib/drinksPillar.ts : ajouter `export const VIP_BOTTLES_LIVE = true` (ne pas toucher DRINKS_PILLAR_LIVE ni les miroirs Deno/worker).
2. src/pages/TableCheckout.tsx:1231 : `VIP_BOTTLES_LIVE && venue?.id`.
3. src/pages/OwnerVipService.tsx:253 : `VIP_BOTTLES_LIVE ? [menu tab]` (idem manager si l'onglet y existe).
4. src/components/owner/VipMenuManager.tsx : masquer sous `DRINKS_PILLAR_LIVE` le bloc vente solo (501-510) et le toggle par item (589-596) ; l'écran ne doit pas dépendre d'autre chose du pilier (vérifié : seulement tables vip_menu_*, drink-images).
5. supabase/functions/create-table-checkout/index.ts (:931 et :1206) : `const poVenueId = event.venue_id ?? event.partner_venue_id`, relire prix via vip_menu_items/vip_menu_eligibility (custom_price) filtrés sur ce venue, exiger venues.vip_preorder_enabled, borner quantités ; redéployer la fonction.
6. src/pages/OwnerVipService.tsx:455 : masquer VipQRCodeSection (ou garder /vip-menu fermé).
7. Optionnel : afficher une ligne de récap précommande sur la confirmation table.
Ne pas toucher : route /vip-menu, /owner/menu, /cart, Mode Live, create-checkout (bar), le Service VIP (déjà ouvert).
Pour Casanova le 24/11 : même sans code, le club peut vendre les tables ; les bouteilles se règlent au club hors Yuno (menu consultable seulement après le plan ci-dessus). Impossible de vérifier en lecture seule si Casanova a déjà des vip_menu_items / vip_preorder_enabled en base.
