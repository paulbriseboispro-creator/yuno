import type { Triple } from '../../crm/modules/types';

// Réservation de table en 3D, côté CLIENT (page Billets, plein écran, « Vos infos ») — module des lots « client » et
// « infos ». Clés `vip.res3d.*`, triplets [EN, FR, ES]. Les mots de la maquette validée font foi (D1) ; aucun prix ni
// « offre de lancement » (D8). Posé vide par le socle : les lots n'ont plus à toucher à `index.ts`.
// Une clé marquée « PROVISOIRE » n'est pas dans la maquette : proposée dans journal/client.md (« Mots à valider »).
const dict: Record<string, Triple> = {
  // ── Lot A : page Billets (aperçu) ──
  'vip.res3d.badge': ['3D view', 'Vue 3D', 'Vista 3D'],
  'vip.res3d.cta': ['Book a table', 'Réserver une table', 'Reservar una mesa'],
  'vip.res3d.from': ['from {price}', 'dès {price}', 'desde {price}'],
  'vip.res3d.minShort': ['min. {price}', 'min. {price}', 'mín. {price}'],
  'vip.res3d.free1': ['{n} free', '{n} libre', '{n} libre'],
  'vip.res3d.freeN': ['{n} free', '{n} libres', '{n} libres'],
  'vip.res3d.full': ['Full', 'Complet', 'Completo'],
  'vip.res3d.openAria': ['Book a table: open the room', 'Réserver une table : ouvrir la salle', 'Reservar una mesa: abrir la sala'],

  // ── Repères de la salle ──
  'vip.res3d.mark.dj': ['DJ', 'DJ', 'DJ'],
  'vip.res3d.mark.bar': ['Bar', 'Bar', 'Barra'],
  'vip.res3d.mark.entrance': ['Entrance', 'Entrée', 'Entrada'],
  'vip.res3d.mark.stage': ['Stage', 'Scène', 'Escenario'],
  'vip.res3d.mark.wc': ['Toilets', 'Toilettes', 'Baños'],
  'vip.res3d.mark.dancefloor': ['Dance floor', 'Piste', 'Pista'],
  'vip.res3d.mark.vip': ['VIP', 'VIP', 'VIP'],

  // ── Le calque ──
  'vip.res3d.dialog': ['Choose my table', 'Choisir ma table', 'Elegir mi mesa'],
  'vip.res3d.back': ['Back', 'Retour', 'Atrás'],
  'vip.res3d.group': ['Group', 'Groupe', 'Grupo'],
  'vip.res3d.groupN': ['{n} ppl', '{n} pers.', '{n} pers.'],
  'vip.res3d.list': ['List', 'Liste', 'Lista'],
  'vip.res3d.refit': ['Whole room', 'Toute la salle', 'Toda la sala'],
  'vip.res3d.refitAria': ['See the whole room again', 'Revoir toute la salle', 'Volver a ver toda la sala'],

  // « Vous serez combien ? »
  'vip.res3d.g.kicker': ['Book a table', 'Réserver une table', 'Reservar una mesa'],
  'vip.res3d.g.title': ['How many of you?', 'Vous serez combien ?', '¿Cuántos seréis?'],
  'vip.res3d.g.person': ['person', 'personne', 'persona'],
  'vip.res3d.g.people': ['people', 'personnes', 'personas'],
  'vip.res3d.g.less': ['One person fewer', 'Une personne de moins', 'Una persona menos'],
  'vip.res3d.g.more': ['One person more', 'Une personne de plus', 'Una persona más'],
  'vip.res3d.g.seeN': ['See the {n} tables for {g}', 'Voir les {n} tables pour {g}', 'Ver las {n} mesas para {g}'],
  // PROVISOIRE : la maquette n'écrit pas le singulier (« Voir les 1 table » ne se dit pas).
  'vip.res3d.g.see1': ['See the table for {g}', 'Voir la table pour {g}', 'Ver la mesa para {g}'],
  'vip.res3d.g.none': ['No free table for {g}', 'Aucune table libre pour {g}', 'Ninguna mesa libre para {g}'],

  // Cartes du bas
  'vip.res3d.s.zones': ['Zones for you', 'Zones pour vous', 'Zonas para vosotros'],
  'vip.res3d.s.prices': ['{zone} · {n} prices', '{zone} · {n} prix', '{zone} · {n} precios'],
  'vip.res3d.z.pricesTables1': ['{p} prices · {n} table', '{p} prix · {n} table', '{p} precios · {n} mesa'],
  'vip.res3d.z.pricesTablesN': ['{p} prices · {n} tables', '{p} prix · {n} tables', '{p} precios · {n} mesas'],
  'vip.res3d.z.tablesFor1': ['{n} table for {g}', '{n} table pour {g}', '{n} mesa para {g}'],
  'vip.res3d.z.tablesForN': ['{n} tables for {g}', '{n} tables pour {g}', '{n} mesas para {g}'],
  'vip.res3d.z.tooSmall': ['Too small for {g}', 'Trop petite pour {g}', 'Demasiado pequeña para {g}'],
  'vip.res3d.z.upTo': ['Up to {n} ppl', "Jusqu'à {n} pers.", 'Hasta {n} pers.'],
  'vip.res3d.z.waitlist': ['Waiting list', "Liste d'attente", 'Lista de espera'],
  'vip.res3d.lbl.minimum': ['minimum {price}', 'minimum {price}', 'mínimo {price}'],

  // Carte d'une table
  'vip.res3d.t.title': ['Table {n}', 'Table {n}', 'Mesa {n}'],
  'vip.res3d.t.minimum': ['Minimum spend', 'Minimum en consommation', 'Consumo mínimo'],
  'vip.res3d.t.upTo': ['Up to {n} ppl', "Jusqu'à {n} pers.", 'Hasta {n} pers.'],
  'vip.res3d.t.perPerson': ['from {price}/person', 'dès {price}/pers.', 'desde {price}/pers.'],
  'vip.res3d.t.depositToday': ['Deposit today', "Acompte aujourd'hui", 'Depósito hoy'],
  // PROVISOIRE : formule payée en entier en ligne (la maquette n'a que des acomptes).
  'vip.res3d.t.payToday': ['To pay today', "À régler aujourd'hui", 'A pagar hoy'],
  'vip.res3d.t.onSite': ['Paid at the club', 'Réglé sur place', 'Se paga en el club'],
  'vip.res3d.t.minimumShort': ['Minimum', 'Minimum', 'Mínimo'],
  'vip.res3d.t.places': ['Seats', 'Places', 'Plazas'],
  'vip.res3d.t.taken': ['Already booked tonight.', 'Déjà réservée ce soir.', 'Ya reservada esta noche.'],
  'vip.res3d.t.freeChip': ['Table {n} · free', 'Table {n} · libre', 'Mesa {n} · libre'],
  'vip.res3d.t.tooSmall': ['Up to {cap} people: you are {g}.', "Jusqu'à {cap} personnes : vous êtes {g}.", 'Hasta {cap} personas: sois {g}.'],
  'vip.res3d.t.bigger': ['See the tables big enough', 'Voir les tables assez grandes', 'Ver las mesas suficientemente grandes'],
  'vip.res3d.t.full': ['Full tonight.', 'Complet ce soir.', 'Completo esta noche.'],
  'vip.res3d.t.book': ['Book table {n}', 'Réserver la table {n}', 'Reservar la mesa {n}'],
  'vip.res3d.t.ring': ['{i} of {n}', '{i} sur {n}', '{i} de {n}'],
  'vip.res3d.t.share': ['Share this table', 'Partager cette table', 'Compartir esta mesa'],
  'vip.res3d.t.prev': ['Previous table', 'Table précédente', 'Mesa anterior'],
  'vip.res3d.t.next': ['Next table', 'Table suivante', 'Mesa siguiente'],
  'vip.res3d.t.switch': ['Change table', 'Changer de table', 'Cambiar de mesa'],
  'vip.res3d.t.viewType': ['View type', 'Type de vue', 'Tipo de vista'],
  'vip.res3d.t.seatView': ['Seated view', 'Vue assise', 'Vista sentada'],
  'vip.res3d.t.onPlan': ['On the plan', 'Sur le plan', 'En el plano'],
  // D10 : le club place lui-même ses clients.
  'vip.res3d.t.clubPlaces': ['The club seats you in this zone', 'Le club vous place dans cette zone', 'El club os sienta en esta zona'],
  'vip.res3d.t.bookZone': ['Book in {zone}', 'Réserver en {zone}', 'Reservar en {zone}'],

  // Vue assise
  'vip.res3d.look.dj': ['See the DJ', 'Voir le DJ', 'Ver al DJ'],
  'vip.res3d.look.bar': ['The bar', 'Le bar', 'La barra'],
  // PROVISOIRE : repères absents de la maquette (seuls DJ et bar y sont).
  'vip.res3d.look.entrance': ['The entrance', "L'entrée", 'La entrada'],
  'vip.res3d.look.stage': ['The stage', 'La scène', 'El escenario'],
  'vip.res3d.look.wc': ['Toilets', 'Les toilettes', 'Los baños'],
  'vip.res3d.look.dancefloor': ['The dance floor', 'La piste', 'La pista'],
  'vip.res3d.look.vip': ['VIP', 'Le carré VIP', 'La zona VIP'],
  'vip.res3d.look.center': ['Recenter', 'Recentrer', 'Recentrar'],

  // Étiquettes des autres tables, comparaison
  'vip.res3d.tag.taken': ['Booked', 'Réservée', 'Reservada'],
  'vip.res3d.tag.max': ['{n} ppl max', '{n} pers. max', '{n} pers. máx.'],
  'vip.res3d.tag.same': ['Same price', 'Même prix', 'Mismo precio'],
  'vip.res3d.tag.aria': ['Table {n}, {zone}, {value}', 'Table {n}, {zone}, {value}', 'Mesa {n}, {zone}, {value}'],
  'vip.res3d.cmp.yours': ['Your table', 'Votre table', 'Tu mesa'],
  'vip.res3d.cmp.better': ['Better placed', 'Mieux placée', 'Mejor situada'],
  'vip.res3d.cmp.cheaper': ['Cheaper', 'Moins chère', 'Más barata'],
  'vip.res3d.cmp.downWhy': ['{d} less, still big enough for you', '{d} de moins, toujours assez grande pour vous', '{d} menos, sigue siendo suficiente para vosotros'],
  'vip.res3d.cmp.minimum': ['Minimum', 'Minimum', 'Mínimo'],
  'vip.res3d.cmp.places': ['Seats', 'Places', 'Plazas'],
  'vip.res3d.cmp.deposit': ['Deposit', 'Acompte', 'Depósito'],
  'vip.res3d.cmp.onSite': ['At the club', 'Sur place', 'En el club'],
  'vip.res3d.cmp.keep': ['Keep table {n}', 'Garder la table {n}', 'Quedarme con la mesa {n}'],
  'vip.res3d.cmp.see': ['See table {n}', 'Voir la table {n}', 'Ver la mesa {n}'],
  'vip.res3d.cmp.close': ['Close', 'Fermer', 'Cerrar'],

  // Liste accessible
  'vip.res3d.l.title': ['All tables', 'Toutes les tables', 'Todas las mesas'],
  'vip.res3d.l.free': ['Free', 'Libre', 'Libre'],
  'vip.res3d.l.taken': ['Booked', 'Réservée', 'Reservada'],
  'vip.res3d.l.blocked': ['Unavailable', 'Indisponible', 'No disponible'],
  'vip.res3d.l.small': ['Too small', 'Trop petite', 'Demasiado pequeña'],
  'vip.res3d.l.full': ['Full', 'Complet', 'Completo'],
  'vip.res3d.l.zone': ['Zone · {zone}', 'Zone · {zone}', 'Zona · {zone}'],

  // Messages courts
  'vip.res3d.toast.zoneFull': ['{zone} · full', '{zone} · complet', '{zone} · completo'],
  'vip.res3d.toast.noneBig': ['No table big enough for your group', 'Aucune table assez grande pour votre groupe', 'Ninguna mesa suficientemente grande para vuestro grupo'],
  'vip.res3d.toast.blocked': ['Table {n}: not available tonight', 'Table {n} : pas disponible ce soir', 'Mesa {n}: no disponible esta noche'],
  'vip.res3d.toast.taken': ['Table {n} · already booked', 'Table {n} · déjà réservée', 'Mesa {n} · ya reservada'],
  'vip.res3d.toast.sharedTaken': ['Table {n} is already taken', 'La table {n} est déjà prise', 'La mesa {n} ya está cogida'],
  // PROVISOIRE : retour du partage (la maquette écrit « Lien copié : … »).
  'vip.res3d.toast.copied': ['Link copied', 'Lien copié', 'Enlace copiado'],
  'vip.res3d.share.text': ['Table {n} · {event}', 'Table {n} · {event}', 'Mesa {n} · {event}'],

  // Aperçu de l'admin (preview/AdminPreview.tsx) : rien n'est réservé.
  'vip.res3d.preview.title': ['Customer preview', 'Aperçu client', 'Vista del cliente'],
  'vip.res3d.preview.chose': [
    'Preview: the customer would now go to payment. Nothing was booked.',
    "Aperçu : le client passerait maintenant au paiement. Rien n'a été réservé.",
    'Vista previa: el cliente pasaría ahora al pago. No se ha reservado nada.',
  ],

  // Replis (SPEC 2.5)
  // PROVISOIRE : « Message discret + bouton Voir le plan simple » ; le message n'est pas écrit dans la SPEC.
  'vip.res3d.err.read': ['The 3D view could not open.', "La vue 3D n'a pas pu s'ouvrir.", 'La vista 3D no ha podido abrirse.'],
  'vip.res3d.err.simple': ['See the simple plan', 'Voir le plan simple', 'Ver el plano simple'],
};

export default dict;
