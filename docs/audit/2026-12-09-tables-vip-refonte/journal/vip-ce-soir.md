# vip-ce-soir — la page « Ce soir » de la Console VIP (journal, 09/12/2026)

Branche `claude/vip-ce-soir-a6ef02` (socle fusionné, troisième passe comprise). Rien n'est poussé, fusionné ni déployé.
Fichiers : `src/vip/tonight/*`, `src/i18n/locales/vip/modules/tonight.ts`, scripts `scripts/demo/vip-tonight-*.mjs`.

## Fait

- **Plan vivant** (`VipFloorPlan`, états et couleurs communes, pastille rouge, tables voisines tracées par le socle) ; toucher une
  table ouvre sa **fiche** : qui, depuis quand (installée à / arrivé il y a), entrés / attendus, code de table, appels et
  additions (« J'y vais » / « Fait »), commandes et leur état avec gestes, **compte de la table** (consommé, minimum, reste
  inclus : seulement si `money_visible`), historique de la table. Une réservation sans table a une fiche courte qui renvoie à
  Réservations (le placement et ses règles D2 / D3 y vivent).
- **Chiffres de l'instant** : tables installées (attendues · libres · total), personnes entrées / attendues, commandes en cours
  (à relire · à livrer), consommé (livré + ventes au comptoir, pour qui voit l'argent), catégories prises / total.
- **À traiter** avec le temps écoulé, « trop longtemps » en rouge et en tête (seuils dans `rules.ts` : arrivé non installé 5 min,
  commande à relire 3, appel 2, addition 3, à livrer 8), puis la salle par étape (installées / pas encore arrivées / à placer).
- **Fil d'activité** en direct, filtrable par serveur et par table, clic = fiche de la table. Montants du fil cachés sans accès à l'argent.
- **En service** : serveurs ayant un secteur (`vip_host_sections`) ou un geste dans les 20 dernières minutes, leurs catégories,
  lien « Inviter un serveur » (Équipe du club / du manager, Équipe de l'organisateur), dernier scan de la porte.
- **Gestes de la Console**, tous par RPC du socle + `VipConfirm` (résumé + ce que ça change) : installer, marquer arrivé,
  accepter / refuser (motif) / livrer une commande, terminer et libérer (case « libérer quand même » s'il reste des commandes ouvertes),
  séparer une table voisine. « J'y vais » / « Fait » sur un appel : directs (sans conséquence).
- **États** : aucune soirée ce soir (> 12 h avant : prochaine soirée + lien Réservations), avant l'ouverture (« commence à… », réservations,
  à placer, précommandes, serveurs), après (bilan court + lien Analyses `?e=`), **connexion perdue** (hors ligne, lecture en échec ou plus
  de nouvelles depuis 2 min 30 : bandeau avec l'heure de la dernière lecture, puis « De retour en ligne : tout est à jour »).
- **Consigne du soir** : lue et écrite via `staff_briefs` / `upsert_staff_brief` (club et manager). Rien pour l'organisateur (voir plus bas).
- Téléphone : trois onglets (Salle / À traiter / En direct), fiche en feuille du bas. Ordinateur : trois colonnes comme la maquette.

## Prouvé (démo, prod)

- **Direct sans recharger** : `scripts/demo/vip-tonight-proof.mjs` ouvre la Console (club démo) sur Ce soir puis le serveur VIP démo
  (`viphost@womber.fr`) joue ses gestes par les RPC (`vip_mark_arrived`, `vip_install_table`, `vip_take_order`, `vip_accept_order`,
  `vip_deliver_order`) ; le client joue par le QR (`vip_qr_verify_code`, `vip_qr_order`, `vip_qr_request`). Relevé réel, page jamais
  rechargée : tables installées 0 → 1 → 0, personnes entrées 0 → 6, commandes en cours 0 → 1 → 2 → 0, le fil gagne une ligne par geste,
  la pastille « appelle le serveur » / « commande à relire » apparaît puis disparaît. Captures `captures-ce-soir/`.
- **Geste de la Console** : « Accepter » sur la commande du QR → fenêtre de résumé → confirmation → `vip_table_orders.status` `confirmed`,
  fil « Commande acceptée » par Paul.
- Types, `eslint` (0 problème), `vitest run src/vip` (32 verts, dont 10 règles pures de Ce soir), `npm run build` OK. Captures : ordinateur clair et sombre, téléphone sombre (téléphone clair non capturé).

## Pas prouvé

- Le rôle « organisateur sans club » et manager : mêmes composants (la portée vient de `useVipScope`), non capturés (pas de compte manager démo, soirée organisateur non rejouée).
- La perte de connexion n'est vérifiée que par les règles pures (`isStale`) et le typage, pas en coupant vraiment le réseau.
- Refuser une commande et « libérer quand même » (commandes ouvertes) : écrits, pas joués.

## Demandes au socle (rien de bloquant)

1. **Argent non filtré dans `vip_tonight`** : `reservations[].consumed`, `total_price`, `minimum_spend` et `orders[].total_amount` sont rendus même sans
   `money_visible` (seuls `deposit`, `refund_amount` et les chiffres agrégés sont à NULL). La page les masque, mais un client REST les lirait.
   À mettre à NULL côté SQL comme le reste.
2. **Qui est en service** : aucune présence en base et `vip_event_host_user_ids` est réservée au service_role. La page lit `vip_host_sections`
   + `vip_activity` (staff) et `profiles` (noms, quand la RLS le permet, sinon le nom du fil). Une RPC `vip_event_hosts(event)` (id, nom, secteurs,
   dernier geste) donnerait aussi les serveurs invités qui n'ont encore rien fait.
3. Un geste de la Console est tracé `actor_role = 'staff'` (pas `console`) : le patron apparaît comme un serveur actif dans « En service ».
4. **Consigne du soir pour un organisateur** : `staff_briefs` est par club. Pour un organisateur (sans club) il faut une table par soirée
   (`vip_event_briefs`) ou une colonne sur `events`, plus l'écriture sous les droits de la soirée, et la lecture dans `vip_tonight`.

## Décisions pour Paul

- « Actif » = un geste dans les 20 dernières minutes (aucune vraie présence). Une vraie présence demanderait que l'app serveur annonce sa
  connexion (canal de présence Supabase) : à décider avec l'app.
- Libellés proposés (rien n'est fixé par la maquette) : « Needs you now / À traiter maintenant », « Trop longtemps », « Consigne du soir »,
  « Séparer cette table voisine », « Libérer quand même ».
- Seuils « trop longtemps » (5 / 3 / 2 / 3 / 8 min) : à valider.
- Le patron peut-il aussi installer / livrer depuis la Console ? Fait comme demandé, derrière la double validation.

## Rejouer la preuve

```bash
node scripts/demo/vip-tonight-live.mjs setup        # soirée « Amore Night » en cours, 5 réservations, secteurs du serveur
npm run dev                                         # puis, dans un autre terminal :
node scripts/demo/vip-tonight-proof.mjs <dossier>   # Console ouverte + gestes du serveur + captures
node scripts/demo/vip-tonight-live.mjs reset        # remet les horaires et la commande par QR d'origine
```
