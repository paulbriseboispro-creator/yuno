import type { Triple } from '../../crm/modules/types';

// Textes du socle de la refonte VIP (session `vip-socle`) : titres des six pages, sélecteur de soirée, états, couleurs
// du plan, double validation, erreurs des RPC. Clés `vip.<bloc>.*`, triplets [EN, FR, ES], tutoiement (Console).
// Les autres sessions écrivent dans LEUR module (`home.ts`, `reservations.ts`, …) avec le préfixe de leur page.
const dict: Record<string, Triple> = {
  // ── Pages ──
  'vip.page.home': ['VIP', 'VIP', 'VIP'],
  'vip.page.reservations': ['Reservations', 'Réservations', 'Reservas'],
  'vip.page.tonight': ['Tonight', 'Ce soir', 'Esta noche'],
  'vip.page.plan': ['Floor plan', 'Plan de salle', 'Plano de sala'],
  'vip.page.rates': ['Tables and prices', 'Tables et tarifs', 'Mesas y tarifas'],
  'vip.page.menu': ['Bottle menu', 'Carte des bouteilles', 'Carta de botellas'],
  'vip.page.soon': [
    'This page is being built. The current VIP pages stay available in the meantime.',
    'Cette page est en construction. Les pages VIP actuelles restent ouvertes en attendant.',
    'Esta página está en construcción. Las páginas VIP actuales siguen abiertas mientras tanto.',
  ],
  'vip.page.legacyLink': ['Open the current VIP Tables page', 'Ouvrir la page Tables VIP actuelle', 'Abrir la página Mesas VIP actual'],
  'vip.subnav.label': ['VIP pages', 'Pages VIP', 'Páginas VIP'],

  // ── Sélecteur de soirée ──
  'vip.picker.label': ['Event', 'Soirée', 'Noche'],
  'vip.picker.upcoming': ['Upcoming', 'À venir', 'Próximas'],
  'vip.picker.past': ['Past', 'Passées', 'Pasadas'],
  'vip.picker.showPast': ['Show past events', 'Voir les soirées passées', 'Ver las noches pasadas'],
  'vip.picker.live': ['Live', 'En direct', 'En directo'],
  'vip.picker.tablesClosed': ['tables not open', 'tables non ouvertes', 'mesas no abiertas'],

  // ── États vides ──
  'vip.empty.noEvents.title': ['No event with VIP tables yet', 'Aucune soirée avec des tables VIP', 'Ninguna noche con mesas VIP'],
  'vip.empty.noEvents.body': [
    'Open the tables of an event in Tables and prices: it will show up here.',
    'Ouvre les tables d’une soirée dans « Tables et tarifs » : elle apparaîtra ici.',
    'Abre las mesas de una noche en « Mesas y tarifas »: aparecerá aquí.',
  ],
  'vip.empty.noEvents.cta': ['Go to Tables and prices', 'Aller à Tables et tarifs', 'Ir a Mesas y tarifas'],
  'vip.empty.loadError': ['These figures could not be loaded.', 'Ces informations n’ont pas pu être chargées.', 'No se pudo cargar esta información.'],
  'vip.empty.retry': ['Try again', 'Réessayer', 'Reintentar'],

  // ── États d'une table du plan ──
  'vip.state.free': ['Free', 'Libre', 'Libre'],
  'vip.state.reserved': ['Reserved', 'Réservée', 'Reservada'],
  'vip.state.arrived': ['Arrived, to seat', 'Arrivé, à installer', 'Llegó, por sentar'],
  'vip.state.seated': ['Seated', 'Installée', 'Sentada'],
  'vip.state.blocked': ['Blocked', 'Bloquée', 'Bloqueada'],
  'vip.state.alert': ['Something is waiting', 'Quelque chose attend', 'Algo espera'],

  // ── Étapes d'une réservation ──
  'vip.stage.to_place': ['To place', 'À placer', 'Por ubicar'],
  'vip.stage.placed': ['Reserved', 'Réservée', 'Reservada'],
  'vip.stage.arrived': ['Arrived, to seat', 'Arrivé, à installer', 'Llegó, por sentar'],
  'vip.stage.seated': ['Seated', 'Installée', 'Sentada'],
  'vip.stage.done': ['Finished', 'Terminée', 'Terminada'],
  'vip.stage.cancelled': ['Cancelled', 'Annulée', 'Cancelada'],
  'vip.stage.no_show': ['No-show', 'Absent', 'No vino'],

  // ── Commandes de bouteilles ──
  'vip.order.preorder': ['Pre-order', 'Précommande', 'Pedido anticipado'],
  'vip.order.review': ['To review', 'À relire', 'Por revisar'],
  'vip.order.deliver': ['To deliver', 'À livrer', 'Por entregar'],
  'vip.order.delivered': ['Delivered', 'Livrée', 'Entregado'],
  'vip.order.refused': ['Refused', 'Refusée', 'Rechazado'],
  'vip.order.cancelled': ['Cancelled', 'Annulée', 'Cancelado'],
  'vip.source.client_qr': ['via the table QR', 'par le QR de la table', 'por el QR de la mesa'],
  'vip.source.server': ['taken by the server', 'prise par le serveur', 'tomado por el camarero'],
  'vip.source.preorder': ['pre-order', 'précommande', 'pedido anticipado'],
  'vip.source.console': ['from the Console', 'depuis la Console', 'desde la Consola'],

  // ── Plan 2D en lecture ──
  'vip.plan.showNames': ['Show names', 'Voir les noms', 'Ver los nombres'],
  'vip.plan.hideNames': ['Hide names', 'Cacher les noms', 'Ocultar los nombres'],
  'vip.plan.zoomIn': ['Zoom in', 'Zoomer', 'Acercar'],
  'vip.plan.zoomOut': ['Zoom out', 'Dézoomer', 'Alejar'],
  'vip.plan.fit': ['Fit the plan', 'Recentrer', 'Centrar el plano'],
  'vip.plan.empty': ['No floor plan for this event yet.', 'Pas encore de plan pour cette soirée.', 'Aún no hay plano para esta noche.'],
  'vip.plan.emptyCta': ['Draw the floor plan', 'Dessiner le plan', 'Dibujar el plano'],
  'vip.plan.fits': ['Fits', 'Convient', 'Encaja'],
  'vip.plan.aria': ['Floor plan', 'Plan de salle', 'Plano de sala'],
  'vip.plan.tableAria': ['Table {n}, {state}', 'Table {n}, {state}', 'Mesa {n}, {state}'],

  // ── Double validation ──
  'vip.confirm.back': ['Back', 'Retour', 'Volver'],
  'vip.confirm.confirm': ['Confirm', 'Confirmer', 'Confirmar'],
  'vip.confirm.working': ['One moment…', 'Un instant…', 'Un momento…'],
  'vip.confirm.changes': ['What this changes', 'Ce que ça change', 'Lo que cambia'],
  'vip.confirm.failed': ['It did not go through', 'Ça n’est pas passé', 'No se ha podido'],
  'vip.confirm.offlineQueued': [
    'No network: the action is saved and will be sent as soon as the connection returns.',
    'Pas de réseau : le geste est gardé et partira dès que la connexion revient.',
    'Sin red: la acción se guarda y se enviará en cuanto vuelva la conexión.',
  ],

  // ── Erreurs stables des RPC (codes de src/vip/lib/rpc.ts) ──
  'vip.err.vip_minimum_invalid': ['Enter an amount between 0 and 1,000,000 €.', 'Entre un montant entre 0 et 1 000 000 €.', 'Introduce un importe entre 0 y 1 000 000 €.'],
  'vip.err.not_allowed': ['You are not allowed to do this here.', 'Tu n’as pas les droits pour faire ça ici.', 'No tienes permiso para hacer esto aquí.'],
  'vip.err.reservation_not_found': ['This reservation no longer exists.', 'Cette réservation n’existe plus.', 'Esta reserva ya no existe.'],
  'vip.err.reservation_not_active': [
    'This reservation has changed in the meantime. The screen has been refreshed.',
    'Cette réservation a changé entre-temps. L’écran a été rafraîchi.',
    'Esta reserva ha cambiado mientras tanto. La pantalla se ha actualizado.',
  ],
  'vip.err.table_required': ['Choose a table first.', 'Choisis d’abord une table.', 'Elige primero una mesa.'],
  'vip.err.table_taken': ['This table has just been taken. Choose another one.', 'Cette table vient d’être prise. Choisis-en une autre.', 'Esta mesa acaba de ocuparse. Elige otra.'],
  'vip.err.table_unknown': ['This table is no longer on the plan.', 'Cette table n’est plus sur le plan.', 'Esta mesa ya no está en el plano.'],
  'vip.err.formula_change_requires_adjustment': [
    'This table belongs to another category: choose « upgrade offered » or « difference paid on site ».',
    'Cette table est d’une autre catégorie : choisis « surclassement offert » ou « différence à régler sur place ».',
    'Esta mesa es de otra categoría: elige « mejora ofrecida » o « diferencia a pagar en el local ».',
  ],
  'vip.err.order_state': ['This order has already been handled.', 'Cette commande a déjà été traitée.', 'Este pedido ya se ha gestionado.'],
  'vip.err.orders_open': [
    'Some orders are still to review or to deliver at this table.',
    'Des commandes sont encore à relire ou à livrer à cette table.',
    'Aún hay pedidos por revisar o entregar en esta mesa.',
  ],
  'vip.err.vip_plan_changed': [
    'Someone saved the plan in the meantime. Reload it before saving.',
    'Quelqu’un a enregistré le plan entre-temps. Recharge-le avant d’enregistrer.',
    'Alguien ha guardado el plano mientras tanto. Recárgalo antes de guardar.',
  ],
  'vip.err.vip_table_held': ['A client holds this table: it cannot be blocked.', 'Un client tient cette table : elle ne peut pas être bloquée.', 'Un cliente tiene esta mesa: no se puede bloquear.'],
  'vip.err.vip_category_has_tables': [
    'Tables of the plan are still in this category: move them first.',
    'Des tables du plan sont encore dans cette catégorie : déplace-les d’abord.',
    'Aún hay mesas del plano en esta categoría: muévelas primero.',
  ],
  'vip.err.vip_category_invalid': ['Check the category fields.', 'Vérifie les champs de la catégorie.', 'Revisa los campos de la categoría.'],
  'vip.err.table_is_main': ['This is already the group’s main table.', 'C’est déjà la table principale du groupe.', 'Ya es la mesa principal del grupo.'],
  'vip.err.vip_add_invalid': ['Enter the client’s name.', 'Indique le nom du client.', 'Indica el nombre del cliente.'],
  'vip.err.email_required': ['An email is needed to send the confirmation.', 'Il faut un e-mail pour envoyer la confirmation.', 'Hace falta un correo para enviar la confirmación.'],
  'vip.err.vip_moment_invalid': ['Check the moment: kind and time are required.', 'Vérifie le moment : le type et l’heure sont obligatoires.', 'Revisa el momento: el tipo y la hora son obligatorios.'],
  'vip.err.vip_moment_not_found': ['This moment no longer exists.', 'Ce moment n’existe plus.', 'Este momento ya no existe.'],
  'vip.err.vip_sale_empty': ['Add an item or an amount.', 'Ajoute un article ou un montant.', 'Añade un artículo o un importe.'],
  'vip.err.vip_sale_invalid': ['Check the amount and the payment method.', 'Vérifie le montant et le moyen de paiement.', 'Revisa el importe y el medio de pago.'],
  'vip.err.vip_menu_item_unavailable': ['This item is no longer on the menu.', 'Cet article n’est plus à la carte.', 'Este artículo ya no está en la carta.'],
  'vip.err.vip_plan_duplicate_number': ['Two tables have the same number. Give each table its own number.', 'Deux tables ont le même numéro. Donne un numéro à chaque table.', 'Dos mesas tienen el mismo número. Da un número a cada mesa.'],
  'vip.err.vip_plan_invalid': ['This plan cannot be saved as is.', 'Ce plan ne peut pas être enregistré tel quel.', 'Este plano no se puede guardar así.'],
  'vip.err.vip_rates_invalid': ['Check the prices: one of them is not valid.', 'Vérifie les prix : l’un d’eux n’est pas valable.', 'Revisa los precios: uno no es válido.'],
  'vip.err.vip_category_not_found': ['This category no longer exists.', 'Cette catégorie n’existe plus.', 'Esta categoría ya no existe.'],
  'vip.err.vip_brief_invalid': ['The note is too long (2,000 characters max).', 'La consigne est trop longue (2 000 caractères au plus).', 'La consigna es demasiado larga (2000 caracteres como máximo).'],
  'vip.err.order_not_found': ['This order no longer exists.', 'Cette commande n’existe plus.', 'Este pedido ya no existe.'],
  'vip.err.request_not_found': ['This call has already been handled.', 'Cet appel a déjà été traité.', 'Esta llamada ya se atendió.'],
  'vip.err.request_id_required': ['Something went wrong. Try again.', 'Un problème est survenu. Réessaie.', 'Algo salió mal. Inténtalo de nuevo.'],
  'vip.err.vip_saved_plan_not_found': ['This saved plan no longer exists.', 'Ce plan enregistré n’existe plus.', 'Este plano guardado ya no existe.'],
  'vip.err.vip_saved_plan_scope': ['This plan belongs to another venue or night.', 'Ce plan appartient à un autre club ou une autre soirée.', 'Este plano pertenece a otro club u otra noche.'],
  'vip.err.vip_scope_required': ['Choose a club or a night first.', 'Choisis d’abord un club ou une soirée.', 'Elige primero un club o una noche.'],
  'vip.err.vip_sections_invalid': ['Check the sections: one category is not part of this night.', 'Vérifie les secteurs : une catégorie n’est pas de cette soirée.', 'Revisa los sectores: una categoría no es de esta noche.'],
  'vip.err.vip_walkin_invalid': ['Enter the client’s name and group size.', 'Indique le nom du client et le nombre de personnes.', 'Indica el nombre del cliente y el número de personas.'],
  'vip.err.vip_order_invalid': ['Check the order: one item is not valid.', 'Vérifie la commande : un article n’est pas valable.', 'Revisa el pedido: un artículo no es válido.'],
  'vip.err.invalid_status': ['This status cannot be set here.', 'Ce statut ne peut pas être posé ici.', 'Este estado no se puede poner aquí.'],
  'vip.err.invalid_action': ['This action is not possible here.', 'Ce geste n’est pas possible ici.', 'Esta acción no es posible aquí.'],
  'vip.err.request_id_reused': ['This action was already sent.', 'Ce geste a déjà été envoyé.', 'Esta acción ya se envió.'],
  'vip.err.refused': ['This was not accepted. Nothing was done.', 'Ce geste n’a pas été accepté. Rien n’a été fait.', 'Esta acción no se aceptó. No se hizo nada.'],
  'vip.err.vip_table_blocked': ['This table is not available tonight. Choose another one.', 'Cette table n’est pas disponible ce soir. Choisis-en une autre.', 'Esta mesa no está disponible esta noche. Elige otra.'],
  'vip.err.vip_minimum_not_allowed': ['Only someone with access to money can open a table without minimum or at another amount.', 'Seul quelqu’un qui a accès à l’argent peut ouvrir une table sans minimum ou à un autre montant.', 'Solo alguien con acceso al dinero puede abrir una mesa sin mínimo o con otro importe.'],
  'vip.err.vip_zone_full': ['This category is full: no table left to sell.', 'Cette catégorie est complète : plus aucune table à vendre.', 'Esta categoría está completa: no queda ninguna mesa por vender.'],
  'vip.err.guest_count_out_of_range': ['This number of guests does not fit this table or package.', 'Ce nombre de personnes ne rentre pas dans cette table ou cette formule.', 'Este número de personas no cabe en esta mesa o fórmula.'],
  'vip.err.guest_count_below_entered': ['Some guests are already in: the number cannot go lower.', 'Des personnes sont déjà entrées : le nombre ne peut pas être plus bas.', 'Algunas personas ya han entrado: el número no puede bajar.'],
  'vip.err.guest_count_changed': ['A colleague has just changed the number of guests.', 'Un collègue vient de changer le nombre de personnes.', 'Un compañero acaba de cambiar el número de personas.'],
  'vip.err.already_seated': ['This guest is already seated.', 'Ce client est déjà installé.', 'Este cliente ya está sentado.'],
  'vip.err.placement_changed': ['A colleague has just changed this guest’s table.', 'Un collègue vient de changer la table de ce client.', 'Un compañero acaba de cambiar la mesa de este cliente.'],
  'vip.err.vip_pack_invalid': ['This package does not match this category or this night.', 'Cette formule ne correspond pas à cette catégorie ou à cette soirée.', 'Esta fórmula no corresponde a esta categoría o a esta noche.'],
  'vip.err.vip_invalid_adjustment': ['Check the supplement: amount or choice not valid.', 'Vérifie le supplément : montant ou choix non valide.', 'Revisa el suplemento: importe u opción no válidos.'],
  'vip.err.vip_zone_invalid': ['This category is no longer part of this night.', 'Cette catégorie ne fait plus partie de cette soirée.', 'Esta categoría ya no forma parte de esta noche.'],
  'vip.err.network': ['No connection. Try again in a moment.', 'Pas de connexion. Réessaie dans un instant.', 'Sin conexión. Vuelve a intentarlo en un momento.'],
  'vip.err.generic': ['Something went wrong. Try again.', 'Un problème est survenu. Réessaie.', 'Algo ha fallado. Vuelve a intentarlo.'],
};

export default dict;
