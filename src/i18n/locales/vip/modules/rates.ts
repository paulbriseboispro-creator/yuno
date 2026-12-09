import type { Triple } from '../../crm/modules/types';

// Textes de la page « rates » de la refonte VIP — module de la session `vip-tarifs-carte`. Clés `vip.rates.*`,
// triplets [EN, FR, ES], tutoiement dans la Console. Convention : docs/audit/2026-12-09-tables-vip-refonte/journal/vip-socle.md.
const dict: Record<string, Triple> = {
  // ── Catégories ──
  'vip.rates.cats.title': ['Your table categories', 'Tes catégories de tables', 'Tus categorías de mesas'],
  'vip.rates.cats.lead': [
    'A table belongs to a category. Price, seats and deposit are set here, once.',
    'Une table appartient à une catégorie. Le prix, les places et l’acompte se règlent ici, une seule fois.',
    'Una mesa pertenece a una categoría. El precio, las plazas y el depósito se ajustan aquí, una sola vez.',
  ],
  'vip.rates.cats.leadOrga': [
    'These are the categories of the event chosen on the right. You can start again from a previous event.',
    'Voici les catégories de la soirée choisie à droite. Tu peux repartir de celles d’une soirée précédente.',
    'Estas son las categorías de la noche elegida a la derecha. Puedes partir de las de una noche anterior.',
  ],
  'vip.rates.cats': ['Categories', 'Catégories', 'Categorías'],
  'vip.rates.order.label': ['Order shown to clients and servers:', 'Ordre vu par les clients et les serveurs :', 'Orden que ven clientes y camareros:'],
  'vip.rates.order.left': ['Move earlier', 'Avancer', 'Adelantar'],
  'vip.rates.order.right': ['Move later', 'Reculer', 'Retrasar'],
  'vip.rates.cats.new': ['New category', 'Nouvelle catégorie', 'Nueva categoría'],
  'vip.rates.cats.toPlan': ['Place the tables on the floor plan →', 'Placer les tables sur le plan de salle →', 'Colocar las mesas en el plano →'],
  'vip.rates.cats.empty.title': ['No category yet', 'Aucune catégorie pour l’instant', 'Todavía no hay categorías'],
  'vip.rates.cats.empty.body': [
    'Create your first category (for example Floor or VIP) to start selling tables.',
    'Crée ta première catégorie (par exemple Floor ou VIP) pour commencer à vendre des tables.',
    'Crea tu primera categoría (por ejemplo Floor o VIP) para empezar a vender mesas.',
  ],
  'vip.rates.name': ['Name', 'Nom', 'Nombre'],
  'vip.rates.namePlaceholder': ['Category name', 'Nom de la catégorie', 'Nombre de la categoría'],
  'vip.rates.color': ['Colour', 'Couleur', 'Color'],
  'vip.rates.seats': ['Seats', 'Places', 'Plazas'],
  'vip.rates.price': ['Table price (€)', 'Prix de la table (€)', 'Precio de la mesa (€)'],
  'vip.rates.payment': ['Client payment', 'Paiement du client', 'Pago del cliente'],
  'vip.rates.deposit': ['Deposit (€)', 'Acompte (€)', 'Depósito (€)'],
  'vip.rates.depositError': ['The deposit must be above 0 and not above the price.', 'L’acompte doit être supérieur à 0 et ne pas dépasser le prix.', 'El depósito debe ser mayor que 0 y no superar el precio.'],
  'vip.rates.pay.deposit': ['Online deposit', 'Acompte en ligne', 'Depósito online'],
  'vip.rates.pay.full': ['All online', 'Tout en ligne', 'Todo online'],
  'vip.rates.pay.onSite': ['Settled at the club', 'Règle au club', 'Se paga en el club'],
  'vip.rates.hint.deposit': ['{rest} left to settle at the club.', 'Reste {rest} à régler au club.', 'Quedan {rest} por pagar en el club.'],
  'vip.rates.hint.full': ['The client pays {amount} when booking.', 'Le client paie {amount} à la réservation.', 'El cliente paga {amount} al reservar.'],
  'vip.rates.hint.onSite': [
    'The client books without paying. No Stripe account required.',
    'Le client réserve sans payer. Aucun compte Stripe requis.',
    'El cliente reserva sin pagar. No hace falta cuenta de Stripe.',
  ],
  'vip.rates.tablesOnPlan': ['{n} tables', '{n} tables', '{n} mesas'],
  'vip.rates.save': ['Save', 'Enregistrer', 'Guardar'],
  'vip.rates.create': ['Create the category', 'Créer la catégorie', 'Crear la categoría'],
  'vip.rates.archive': ['Archive', 'Archiver', 'Archivar'],
  'vip.rates.yes': ['Yes', 'Oui', 'Sí'],
  'vip.rates.no': ['No', 'Non', 'No'],
  'vip.rates.toast.saved': ['Category saved.', 'Catégorie enregistrée.', 'Categoría guardada.'],
  'vip.rates.toast.created': ['Category created.', 'Catégorie créée.', 'Categoría creada.'],
  'vip.rates.toast.archived': ['Category archived.', 'Catégorie archivée.', 'Categoría archivada.'],
  'vip.rates.toast.eventRates': ['Event rates updated.', 'Tarif de la soirée enregistré.', 'Tarifa de la noche guardada.'],

  // ── Double validation ──
  'vip.rates.confirm.terms.title': ['Change the terms of {name}?', 'Changer les conditions de {name} ?', '¿Cambiar las condiciones de {name}?'],
  'vip.rates.confirm.priceDown.title': ['Lower the price of {name}?', 'Baisser le prix de {name} ?', '¿Bajar el precio de {name}?'],
  'vip.rates.confirm.upcoming': ['Paid reservations on upcoming events', 'Réservations payées sur des soirées à venir', 'Reservas pagadas en noches futuras'],
  'vip.rates.confirm.changes.new': [
    'New bookings follow these terms straight away.',
    'Les nouvelles réservations suivent ces conditions tout de suite.',
    'Las nuevas reservas siguen estas condiciones desde ya.',
  ],
  'vip.rates.confirm.changes.kept': [
    'Reservations already paid keep the terms they were bought with.',
    'Les réservations déjà payées gardent les conditions avec lesquelles elles ont été achetées.',
    'Las reservas ya pagadas conservan las condiciones con las que se compraron.',
  ],
  'vip.rates.confirm.changes.events': [
    'An event with its own price keeps it: only the usual rate changes.',
    'Une soirée qui a son propre prix le garde : seul le tarif habituel change.',
    'Una noche con su propio precio lo conserva: solo cambia la tarifa habitual.',
  ],
  'vip.rates.confirm.archive.title': ['Archive {name}?', 'Archiver {name} ?', '¿Archivar {name}?'],
  'vip.rates.confirm.tablesPlan': ['Tables still on the floor plan', 'Tables encore sur le plan', 'Mesas aún en el plano'],
  'vip.rates.confirm.archive.stops': [
    'The category is no longer offered for sale, on any event.',
    'La catégorie n’est plus proposée à la vente, sur aucune soirée.',
    'La categoría deja de ofrecerse a la venta, en cualquier noche.',
  ],
  'vip.rates.confirm.archive.kept': [
    'Reservations already paid are not touched: they keep their terms.',
    'Les réservations déjà payées ne sont pas touchées : elles gardent leurs conditions.',
    'Las reservas ya pagadas no se tocan: conservan sus condiciones.',
  ],
  'vip.rates.confirm.archive.plan': [
    'Not possible while tables of this category are still on the floor plan: move them to another category first.',
    'Impossible tant que des tables de cette catégorie sont sur le plan : change-les de catégorie d’abord.',
    'No es posible mientras haya mesas de esta categoría en el plano: cámbialas de categoría antes.',
  ],

  // ── Mode avancé ──
  'vip.rates.adv.title': ['{n} other formula(s) in this category', '{n} autre(s) formule(s) dans cette catégorie', '{n} fórmula(s) más en esta categoría'],
  'vip.rates.adv.lead': [
    'Your account sells several formulas in this category. They stay on sale exactly as they are; you can edit them here.',
    'Ton compte vend plusieurs formules dans cette catégorie. Elles restent en vente telles quelles ; tu peux les modifier ici.',
    'Tu cuenta vende varias fórmulas en esta categoría. Siguen a la venta tal cual; puedes modificarlas aquí.',
  ],
  'vip.rates.adv.inactive': ['Not on sale', 'Pas en vente', 'No está a la venta'],
  'vip.rates.adv.sold': ['On sale', 'En vente', 'A la venta'],
  'vip.rates.adv.confirm.title': ['Change the formula {name}?', 'Modifier la formule {name} ?', '¿Modificar la fórmula {name}?'],

  // ── Par soirée ──
  'vip.rates.events.title': ['Per event', 'Par soirée', 'Por noche'],
  'vip.rates.events.lead': [
    'The rates above apply everywhere. Change them for one event only if it deserves it.',
    'Les tarifs ci-dessus valent partout. Change-les pour une soirée seulement si elle le mérite.',
    'Las tarifas de arriba valen en todas partes. Cámbialas para una noche solo si lo merece.',
  ],
  'vip.rates.events.none': ['No upcoming event.', 'Aucune soirée à venir.', 'Ninguna noche próxima.'],
  'vip.rates.events.col.event': ['Event', 'Soirée', 'Noche'],
  'vip.rates.events.col.open': ['Tables on sale', 'Tables en vente', 'Mesas a la venta'],
  'vip.rates.events.col.rates': ['Rates', 'Tarifs', 'Tarifas'],
  'vip.rates.events.col.soldOut': ['Sold out', 'Complet', 'Completo'],
  'vip.rates.events.details': ['Show what the client sees', 'Voir ce que verra le client', 'Ver lo que verá el cliente'],
  'vip.rates.events.standard': ['Usual rates', 'Tarifs habituels', 'Tarifas habituales'],
  'vip.rates.events.percent': ['Event price: {p} %', 'Prix de la soirée : {p} %', 'Precio de la noche: {p} %'],
  'vip.rates.events.custom': ['Event price', 'Prix de la soirée', 'Precio de la noche'],
  'vip.rates.events.change': ['Change', 'Changer', 'Cambiar'],
  'vip.rates.events.open': ['Open the tables', 'Ouvrir les tables', 'Abrir las mesas'],
  'vip.rates.events.close': ['Close the tables', 'Fermer les tables', 'Cerrar las mesas'],
  'vip.rates.events.markSoldOut': ['Mark as sold out', 'Marquer complet', 'Marcar completo'],
  'vip.rates.events.reopen': ['Reopen the sale', 'Rouvrir la vente', 'Reabrir la venta'],
  'vip.rates.events.needCategory': ['Create a category first.', 'Crée d’abord une catégorie.', 'Crea primero una categoría.'],
  'vip.rates.events.needPayments': [
    'Set up online payments first (Payments), or set the categories to “Settled at the club”.',
    'Configure d’abord les paiements en ligne (Paiements), ou mets les catégories en « Règle au club ».',
    'Configura primero los pagos online (Pagos), o pon las categorías en « Se paga en el club ».',
  ],
  'vip.rates.confirm.open.title': ['Open the tables of {event}?', 'Ouvrir les tables de {event} ?', '¿Abrir las mesas de {event}?'],
  'vip.rates.confirm.open.starts': [
    'Clients can book tables for this event from now on.',
    'Les clients peuvent réserver des tables pour cette soirée dès maintenant.',
    'Los clientes pueden reservar mesas para esta noche desde ya.',
  ],
  'vip.rates.confirm.open.rates': [
    'Your categories and this event’s rates are used as shown below.',
    'Tes catégories et le tarif de cette soirée s’appliquent, comme montré dessous.',
    'Se aplican tus categorías y la tarifa de esta noche, como se ve abajo.',
  ],
  'vip.rates.confirm.close.title': ['Close the tables of {event}?', 'Fermer les tables de {event} ?', '¿Cerrar las mesas de {event}?'],
  'vip.rates.confirm.close.stops': [
    'The tables disappear from the event page: no new booking.',
    'Les tables disparaissent de la page de la soirée : plus de nouvelle réservation.',
    'Las mesas desaparecen de la página de la noche: no más reservas nuevas.',
  ],
  'vip.rates.confirm.close.kept': [
    'Reservations already made are not cancelled.',
    'Les réservations déjà faites ne sont pas annulées.',
    'Las reservas ya hechas no se cancelan.',
  ],
  'vip.rates.confirm.soldOut.title': ['Mark {event} sold out?', 'Marquer {event} complet ?', '¿Marcar {event} como completo?'],
  'vip.rates.confirm.soldOut.shows': [
    'The page stays online and shows “Sold out” for tables.',
    'La page reste en ligne et affiche « Complet » pour les tables.',
    'La página sigue online y muestra « Completo » para las mesas.',
  ],
  'vip.rates.confirm.soldOut.staff': [
    'You can still place a client by hand: only self-service is closed.',
    'Tu peux toujours placer un client à la main : seul le libre-service est fermé.',
    'Aún puedes ubicar a un cliente a mano: solo se cierra el autoservicio.',
  ],
  'vip.rates.confirm.reopen.title': ['Reopen the sale of {event}?', 'Rouvrir la vente de {event} ?', '¿Reabrir la venta de {event}?'],
  'vip.rates.confirm.reopen.sells': [
    'Clients can book the tables again (except categories marked sold out one by one).',
    'Les clients peuvent de nouveau réserver (sauf les catégories marquées complètes une à une).',
    'Los clientes pueden volver a reservar (salvo las categorías marcadas completas una a una).',
  ],

  // ── Prix de la soirée ──
  'vip.rates.rates.title': ['Rates for {event}', 'Tarif de {event}', 'Tarifa de {event}'],
  'vip.rates.rates.lead': [
    'Applies to this event only. The usual rates of your categories do not change.',
    'Vaut pour cette soirée seulement. Les tarifs habituels de tes catégories ne changent pas.',
    'Vale solo para esta noche. Las tarifas habituales de tus categorías no cambian.',
  ],
  'vip.rates.rates.mode.standard': ['Usual rates', 'Tarifs habituels', 'Tarifas habituales'],
  'vip.rates.rates.mode.percent': ['A percentage', 'Un pourcentage', 'Un porcentaje'],
  'vip.rates.rates.mode.custom': ['A price per category', 'Un prix par catégorie', 'Un precio por categoría'],
  'vip.rates.rates.percent': ['Change in % (e.g. 50 for +50 %, -20 for -20 %)', 'Variation en % (ex. 50 pour +50 %, -20 pour -20 %)', 'Variación en % (p. ej. 50 para +50 %, -20 para -20 %)'],
  'vip.rates.rates.percentError': ['Between -90 and +500.', 'Entre -90 et +500.', 'Entre -90 y +500.'],
  'vip.rates.rates.changes.new': [
    'New bookings for this event pay these prices.',
    'Les nouvelles réservations de cette soirée paient ces prix.',
    'Las nuevas reservas de esta noche pagan estos precios.',
  ],
  'vip.rates.rates.changes.kept': [
    'Reservations already paid keep the price they paid.',
    'Les réservations déjà payées gardent le prix payé.',
    'Las reservas ya pagadas conservan el precio pagado.',
  ],
  'vip.rates.rates.apply': ['Apply to this event', 'Appliquer à cette soirée', 'Aplicar a esta noche'],

  // ── Aperçu client ──
  'vip.rates.preview.title': ['What the client will see and pay', 'Ce que le client verra et paiera', 'Lo que verá y pagará el cliente'],
  'vip.rates.preview.client': ['Online now: {pay} (including {fee} service fee)', 'En ligne maintenant : {pay} (dont {fee} de frais de service)', 'Online ahora: {pay} (incl. {fee} de gastos de servicio)'],
  'vip.rates.preview.rest': ['{rest} left to settle at the club', 'Reste {rest} à régler au club', 'Quedan {rest} por pagar en el club'],
  'vip.rates.preview.nothingLeft': ['Nothing left to pay at the club', 'Plus rien à régler au club', 'Nada más que pagar en el club'],
  'vip.rates.preview.onSite': ['Nothing online. {rest} settled at the club', 'Rien en ligne. {rest} réglés au club', 'Nada online. {rest} en el club'],
  'vip.rates.preview.club': ['You take in {amount}', 'Tu touches {amount}', 'Cobras {amount}'],
  'vip.rates.preview.note': [
    'The service fee is paid by the client on top: it is not part of what you take in.',
    'Les frais de service sont payés par le client en plus : ils ne font pas partie de ce que tu touches.',
    'Los gastos de servicio los paga el cliente aparte: no forman parte de lo que cobras.',
  ],

  // ── Organisateur ──
  'vip.rates.noEvent.title': ['No event yet', 'Aucune soirée pour l’instant', 'Todavía no hay noches'],
  'vip.rates.noEvent.body': [
    'Your tables belong to an event: create one first, then come back to set its categories.',
    'Tes tables appartiennent à une soirée : crée-en une, puis reviens régler ses catégories.',
    'Tus mesas pertenecen a una noche: crea una y vuelve para ajustar sus categorías.',
  ],
  'vip.rates.noEvent.cta': ['Create an event', 'Créer une soirée', 'Crear una noche'],
  'vip.rates.copy.button': ['Start from a previous event', 'Repartir d’une soirée précédente', 'Partir de una noche anterior'],
  'vip.rates.copy.title': ['Copy the categories of another event?', 'Recopier les catégories d’une autre soirée ?', '¿Copiar las categorías de otra noche?'],
  'vip.rates.copy.lead': [
    'Names, colours, seats, prices and deposits are copied. Tables are placed afterwards on the floor plan.',
    'Noms, couleurs, places, prix et acomptes sont recopiés. Les tables se placent ensuite sur le plan.',
    'Se copian nombres, colores, plazas, precios y depósitos. Las mesas se colocan después en el plano.',
  ],
  'vip.rates.copy.from': ['Copy from', 'Recopier depuis', 'Copiar desde'],
  'vip.rates.copy.changes': ['The other event is not changed.', 'L’autre soirée n’est pas modifiée.', 'La otra noche no cambia.'],
  'vip.rates.copy.confirm': ['Copy the categories', 'Recopier les catégories', 'Copiar las categorías'],
  'vip.rates.copy.done': ['Categories copied.', 'Catégories recopiées.', 'Categorías copiadas.'],
  'vip.rates.club.title': ['This event takes place in a club', 'Cette soirée se déroule dans un club', 'Esta noche se celebra en un club'],
  'vip.rates.club.body': [
    'Its categories and prices are the club’s: they are set by the club, not here.',
    'Ses catégories et ses tarifs sont ceux du club : c’est le club qui les règle, pas toi ici.',
    'Su categorías y sus tarifas son los del club: los ajusta el club, no tú aquí.',
  ],
};

export default dict;
