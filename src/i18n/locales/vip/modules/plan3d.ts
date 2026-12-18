import type { Triple } from '../../crm/modules/types';

// Plan 3D, côté CONSOLE (Plan de salle › onglet 3D, confirmation dans l'éditeur) — module du lot « console ».
// Clés `vip.plan3d.*`, triplets [EN, FR, ES]. Les mots de la maquette validée font foi (D1), donc le vouvoiement
// de la maquette en français ; aucun prix ni « offre de lancement » (D8). Une clé marquée « mot à valider » n'est pas
// dans la maquette : elle est proposée dans docs/audit/2026-12-11-reservation-3d/journal/console.md.
const dict: Record<string, Triple> = {
  // État « demande refusée » (D7) : mot à valider par Paul (Q5). Rien de visible d'ici là.
  'vip.plan3d.refused.TODO': ['[à valider]', '[à valider]', '[à valider]'],

  // ── Onglets et pastilles ────────────────────────────────────────────────────────────────────────
  'vip.plan3d.tabs.label': ['Floor plan views', 'Vues du plan de salle', 'Vistas del plano de sala'],
  'vip.plan3d.tab.2d': ['2D', '2D', '2D'],
  'vip.plan3d.tab.3d': ['3D', '3D', '3D'],
  'vip.plan3d.pill.requested': ['Requested', 'Demandée', 'Solicitado'],
  'vip.plan3d.pill.active': ['Active', 'Active', 'Activo'],
  'vip.plan3d.pill.outdated': ['To update', 'À mettre à jour', 'Por actualizar'],
  'vip.plan3d.pill.online': ['Live', 'En ligne', 'En línea'],
  'vip.plan3d.pill.3dActive': ['3D active', '3D active', '3D activo'],

  // ── p1 : jamais demandé ───────────────────────────────────────────────────────────────────────
  'vip.plan3d.intro.badge': ['Yuno Tickets option', 'Option Yuno Tickets', 'Opción Yuno Tickets'],
  'vip.plan3d.intro.title': ['Your venue in 3D', 'Votre salle en 3D', 'Tu sala en 3D'],
  'vip.plan3d.intro.body': [
    'Your clients see your venue as if they were there: they walk around, sit at a table, look at the DJ and choose their table before paying. Yuno builds it from your plan and your photos.',
    'Vos clients voient votre salle comme s\'ils y étaient : ils se promènent, s\'assoient à une table, regardent le DJ et choisissent leur table avant de payer. Yuno la fabrique à partir de votre plan et de vos photos.',
    'Tus clientes ven tu sala como si estuvieran allí: se pasean, se sientan a una mesa, miran al DJ y eligen su mesa antes de pagar. Yuno la fabrica a partir de tu plano y de tus fotos.',
  ],
  'vip.plan3d.intro.step1': ['You request your 3D plan.', 'Vous demandez votre plan 3D.', 'Solicitas tu plano 3D.'],
  'vip.plan3d.intro.step2': [
    'Yuno contacts you: photos or a video of the empty venue.',
    'Yuno vous contacte : photos ou vidéo de la salle vide.',
    'Yuno te contacta: fotos o un vídeo de la sala vacía.',
  ],
  'vip.plan3d.intro.step3': ['Your 3D is live on all your events.', 'Votre 3D est en ligne sur toutes vos soirées.', 'Tu 3D está en línea en todas tus noches.'],
  'vip.plan3d.intro.step3Org': [
    'Your 3D is live on every event that uses this plan.',
    'Votre 3D est en ligne sur toutes vos soirées qui reprennent ce plan.',
    'Tu 3D está en línea en todas tus noches que usan este plano.',
  ],
  'vip.plan3d.intro.note': [
    'Your 2D plan must be up to date: the 3D follows its tables. You still manage everything in 2D; prices, categories and availability update themselves in the 3D.',
    'Votre plan 2D doit être à jour : la 3D suit ses tables. Vous gérez toujours tout en 2D ; prix, catégories et disponibilités se mettent à jour seuls dans la 3D.',
    'Tu plano 2D debe estar al día: el 3D sigue sus mesas. Sigues gestionando todo en 2D; precios, categorías y disponibilidad se actualizan solos en el 3D.',
  ],
  'vip.plan3d.intro.ask': ['Request my 3D plan', 'Demander mon plan 3D', 'Solicitar mi plano 3D'],
  'vip.plan3d.intro.example': ['See the example', 'Voir l\'exemple', 'Ver el ejemplo'],
  'vip.plan3d.intro.exampleTag': ['Example · Casanova, Madrid', 'Exemple · Casanova, Madrid', 'Ejemplo · Casanova, Madrid'],
  // Mot à valider : pas de plan 2D à envoyer.
  'vip.plan3d.intro.noPlan': [
    'Draw your 2D plan first (2D tab): the 3D is built from its tables.',
    'Dessinez d\'abord votre plan 2D (onglet 2D) : la 3D se fabrique à partir de ses tables.',
    'Dibuja primero tu plano 2D (pestaña 2D): el 3D se fabrica a partir de sus mesas.',
  ],

  // ── p2 : demande envoyée / en fabrication ─────────────────────────────────────────────────────
  'vip.plan3d.req.title': ['Request sent', 'Demande envoyée', 'Solicitud enviada'],
  'vip.plan3d.req.lead': [
    'Yuno will contact you within 48 h to prepare your 3D plan.',
    'Yuno vous contacte sous 48 h pour préparer votre plan 3D.',
    'Yuno te contacta en 48 h para preparar tu plano 3D.',
  ],
  'vip.plan3d.req.leadBuilding': ['Yuno is preparing your 3D plan.', 'Yuno prépare votre plan 3D.', 'Yuno está preparando tu plano 3D.'],
  'vip.plan3d.req.step1': ['Request sent', 'Demande envoyée', 'Solicitud enviada'],
  'vip.plan3d.req.step1Small': ['{date} at {time} · by {name}', '{date} à {time} · par {name}', '{date} a las {time} · por {name}'],
  'vip.plan3d.req.step2': ['Yuno contacts you', 'Yuno vous contacte', 'Yuno te contacta'],
  'vip.plan3d.req.step2Small': [
    'Photos or video of the empty venue, plan check',
    'Photos ou vidéo de la salle vide, vérification du plan',
    'Fotos o vídeo de la sala vacía, revisión del plano',
  ],
  'vip.plan3d.req.step3': ['Building', 'Fabrication', 'Fabricación'],
  'vip.plan3d.req.step3Small': ['A few days', 'Quelques jours', 'Unos días'],
  'vip.plan3d.req.step4': ['Live', 'En ligne', 'En línea'],
  'vip.plan3d.req.step4Small': ['You get a notification', 'Vous recevez une notification', 'Recibes una notificación'],
  'vip.plan3d.req.contact': ['Contact', 'Contact', 'Contacto'],
  'vip.plan3d.req.planSent': ['Plan sent', 'Plan envoyé', 'Plano enviado'],
  'vip.plan3d.req.planLine': ['Plan of {date} · {n} tables · {c} categories', 'Plan du {date} · {n} tables · {c} catégories', 'Plano del {date} · {n} mesas · {c} categorías'],
  'vip.plan3d.req.remind': [
    'If you change your 2D plan in the meantime, let us know: the 3D follows your tables.',
    'Si vous modifiez votre plan 2D pendant ce temps, dites-le nous : la 3D suit vos tables.',
    'Si cambias tu plano 2D mientras tanto, avísanos: el 3D sigue tus mesas.',
  ],
  'vip.plan3d.req.cancel': ['Cancel the request', 'Annuler la demande', 'Cancelar la solicitud'],
  'vip.plan3d.req.cancelTitle': ['Cancel your 3D plan request?', 'Annuler votre demande de plan 3D ?', '¿Cancelar tu solicitud de plano 3D?'],
  'vip.plan3d.req.cancelChange': [
    'Yuno will not contact you for this request. You can ask again later.',
    'Yuno ne vous contactera pas pour cette demande. Vous pourrez en refaire une plus tard.',
    'Yuno no te contactará por esta solicitud. Podrás pedirlo de nuevo más tarde.',
  ],
  'vip.plan3d.req.cancelled': ['Request cancelled.', 'Demande annulée.', 'Solicitud cancelada.'],
  'vip.plan3d.req.meanwhile': ['Meanwhile', 'Pendant ce temps', 'Mientras tanto'],
  'vip.plan3d.req.meanwhileBody': [
    'Your clients see your 2D plan, as today. Nothing changes for your sales.',
    'Vos clients voient votre plan 2D, comme aujourd\'hui. Rien ne change pour vos ventes.',
    'Tus clientes ven tu plano 2D, como hoy. Nada cambia para tus ventas.',
  ],
  'vip.plan3d.req.sentOn': ['Request sent on {date}', 'Demande envoyée le {date}', 'Solicitud enviada el {date}'],

  // ── Fenêtre de demande ─────────────────────────────────────────────────────────────────────────
  'vip.plan3d.ask.title': ['Request my 3D plan', 'Demander mon plan 3D', 'Solicitar mi plano 3D'],
  'vip.plan3d.ask.titleUpdate': ['Request an update of my 3D', 'Demander la mise à jour de ma 3D', 'Solicitar la actualización de mi 3D'],
  'vip.plan3d.ask.lead': [
    'Yuno contacts you to prepare your venue in 3D.',
    'Yuno vous contacte pour préparer votre salle en 3D.',
    'Yuno te contacta para preparar tu sala en 3D.',
  ],
  'vip.plan3d.ask.leadUpdate': [
    'Yuno rebuilds the 3D for your new plan. Meanwhile, your clients see the 2D plan.',
    'Yuno refait la 3D pour votre nouveau plan. En attendant, vos clients voient le plan 2D.',
    'Yuno rehace el 3D para tu nuevo plano. Mientras tanto, tus clientes ven el plano 2D.',
  ],
  'vip.plan3d.ask.contact': ['Contact', 'Contact', 'Contacto'],
  'vip.plan3d.ask.phone': ['Phone', 'Téléphone', 'Teléfono'],
  'vip.plan3d.ask.email': ['Email', 'E-mail', 'Correo'],
  'vip.plan3d.ask.message': ['Message (optional)', 'Message (facultatif)', 'Mensaje (opcional)'],
  'vip.plan3d.ask.messagePh': [
    'Best time to come by, access to the venue…',
    'Meilleur moment pour passer, accès à la salle…',
    'Mejor momento para pasar, acceso a la sala…',
  ],
  'vip.plan3d.ask.send': ['Send the request', 'Envoyer la demande', 'Enviar la solicitud'],
  'vip.plan3d.ask.cancel': ['Cancel', 'Annuler', 'Cancelar'],
  'vip.plan3d.ask.sent': ['Request sent. Yuno will contact you.', 'Demande envoyée. Yuno vous contacte.', 'Solicitud enviada. Yuno te contacta.'],
  // Mots à valider (organisateur : quel plan envoyer).
  'vip.plan3d.ask.planEvent': ['Plan of “{title}”', 'Plan de la soirée « {title} »', 'Plano de la noche «{title}»'],
  'vip.plan3d.ask.planSaved': ['Saved plan “{name}”', 'Plan enregistré « {name} »', 'Plano guardado «{name}»'],
  'vip.plan3d.ask.planSavedLine': ['{n} tables', '{n} tables', '{n} mesas'],
  'vip.plan3d.ask.contactMissing': [
    'Enter a name, and a phone number or an email.',
    'Indiquez un nom, et un téléphone ou un e-mail.',
    'Indica un nombre, y un teléfono o un correo.',
  ],

  // ── p3 : 3D active ─────────────────────────────────────────────────────────────────────────────
  'vip.plan3d.active.title': ['3D plan', 'Plan 3D', 'Plano 3D'],
  'vip.plan3d.active.previewTag': ['What your clients see · tonight', 'Ce que voient vos clients · ce soir', 'Lo que ven tus clientes · esta noche'],
  'vip.plan3d.active.since': ['Live since', 'En ligne depuis', 'En línea desde'],
  'vip.plan3d.active.madeFor': ['Made for', 'Fait pour', 'Hecho para'],
  'vip.plan3d.active.madeForValue': ['your plan of {date} ({n} tables)', 'votre plan du {date} ({n} tables)', 'tu plano del {date} ({n} mesas)'],
  'vip.plan3d.active.show': ['Show the 3D to my clients', 'Montrer la 3D à mes clients', 'Mostrar el 3D a mis clientes'],
  'vip.plan3d.active.showHint': ['Off, your clients see the 2D plan.', 'Éteinte, vos clients voient le plan 2D.', 'Apagado, tus clientes ven el plano 2D.'],
  // Ligne « Vue en 3D » (lot F). Mots à valider : la maquette dit « Vu par 412 clients · 38 tables choisies », mais la
  // mesure compte des VISITES (pas des clients), les visites qui ont choisi une table, et les réservations nées d'elles.
  'vip.plan3d.stats.label': ['Seen in 3D', 'Vue en 3D', 'Vista en 3D'],
  'vip.plan3d.stats.opened': ['{n} visits', '{n} visites', '{n} visitas'],
  'vip.plan3d.stats.openedOne': ['{n} visit', '{n} visite', '{n} visita'],
  'vip.plan3d.stats.chosen': ['{n} tables chosen', '{n} tables choisies', '{n} mesas elegidas'],
  'vip.plan3d.stats.chosenOne': ['{n} table chosen', '{n} table choisie', '{n} mesa elegida'],
  'vip.plan3d.stats.reserved': ['{n} booked', '{n} réservées', '{n} reservadas'],
  'vip.plan3d.stats.reservedOne': ['{n} booked', '{n} réservée', '{n} reservada'],
  'vip.plan3d.stats.openedZero': ['{n} visits', '{n} visite', '{n} visitas'],
  'vip.plan3d.stats.chosenZero': ['{n} tables chosen', '{n} table choisie', '{n} mesas elegidas'],
  'vip.plan3d.stats.reservedZero': ['{n} booked', '{n} réservée', '{n} reservadas'],
  // Mot à valider : la maquette ne dessine que l'interrupteur éteint.
  'vip.plan3d.active.showHintOn': ['On, your clients choose their table in 3D.', 'Allumée, vos clients choisissent leur table en 3D.', 'Encendido, tus clientes eligen su mesa en 3D.'],
  'vip.plan3d.active.note': [
    'Indicative view: decoration and lighting may differ on the night. Changing a price, a category or blocking a table does not affect the 3D. Moving, adding or removing a table, a wall or an element turns it off until Yuno updates it.',
    'Vue indicative : la décoration et l\'éclairage peuvent différer le soir même. Changer un prix, une catégorie ou bloquer une table ne touche pas la 3D. Déplacer, ajouter ou retirer une table, un mur ou un élément la désactive jusqu\'à sa mise à jour par Yuno.',
    'Vista orientativa: la decoración y la iluminación pueden variar la misma noche. Cambiar un precio, una categoría o bloquear una mesa no afecta al 3D. Mover, añadir o quitar una mesa, una pared o un elemento lo desactiva hasta que Yuno lo actualice.',
  ],
  'vip.plan3d.active.shown': ['The 3D is shown to your clients.', 'La 3D est montrée à vos clients.', 'El 3D se muestra a tus clientes.'],
  'vip.plan3d.active.hidden': ['Your clients now see the 2D plan.', 'Vos clients voient maintenant le plan 2D.', 'Tus clientes ven ahora el plano 2D.'],

  // ── p4 : 3D coupée ─────────────────────────────────────────────────────────────────────────────
  'vip.plan3d.cut.banner': [
    'Your 2D plan changed on {date}: the 3D is no longer shown to your clients',
    'Votre plan 2D a changé le {date} : la 3D n\'est plus montrée à vos clients',
    'Tu plano 2D cambió el {date}: el 3D ya no se muestra a tus clientes',
  ],
  'vip.plan3d.cut.bannerBody': [
    'They see your 2D plan. Yuno must update the 3D so that it matches your venue again.',
    'Ils voient votre plan 2D. Yuno doit mettre la 3D à jour pour qu\'elle corresponde de nouveau à votre salle.',
    'Ven tu plano 2D. Yuno debe actualizar el 3D para que vuelva a corresponder con tu sala.',
  ],
  // Mot à valider : coupure pour UNE soirée d'organisateur.
  'vip.plan3d.cut.bannerEvent': [
    'The 2D plan of this event changed on {date}: the 3D is no longer shown to your clients for this event',
    'Le plan 2D de cette soirée a changé le {date} : la 3D n\'est plus montrée à vos clients pour cette soirée',
    'El plano 2D de esta noche cambió el {date}: el 3D ya no se muestra a tus clientes para esta noche',
  ],
  // Mots à valider : 3D coupée par Yuno.
  'vip.plan3d.cut.bannerYuno': [
    'Yuno turned off your 3D: it is no longer shown to your clients',
    'Yuno a désactivé votre 3D : elle n\'est plus montrée à vos clients',
    'Yuno ha desactivado tu 3D: ya no se muestra a tus clientes',
  ],
  'vip.plan3d.cut.bannerYunoBody': [
    'They see your 2D plan. Contact Yuno to find out more.',
    'Ils voient votre plan 2D. Contactez Yuno pour en savoir plus.',
    'Ven tu plano 2D. Contacta con Yuno para saber más.',
  ],
  'vip.plan3d.cut.changedTitle': ['What changed since your 3D', 'Ce qui a changé depuis votre 3D', 'Qué ha cambiado desde tu 3D'],
  'vip.plan3d.cut.askUpdate': ['Request the update', 'Demander la mise à jour', 'Solicitar la actualización'],
  'vip.plan3d.cut.backToPlan': ['Back to my plan', 'Revenir à mon plan', 'Volver a mi plano'],
  'vip.plan3d.cut.hint': [
    'If you put your plan back exactly as before, you can turn the 3D back on in one click.',
    'Si vous remettez votre plan exactement comme avant, vous pourrez réactiver la 3D d\'un clic.',
    'Si vuelves a dejar tu plano exactamente como antes, podrás reactivar el 3D con un clic.',
  ],
  'vip.plan3d.cut.restored': ['Your plan matches the 3D again', 'Votre plan est revenu à celui de la 3D', 'Tu plano vuelve a ser el del 3D'],
  'vip.plan3d.cut.reactivate': ['Turn the 3D back on', 'Réactiver la 3D', 'Reactivar el 3D'],
  'vip.plan3d.cut.reactivated': ['The 3D is back on.', 'La 3D est réactivée.', 'El 3D vuelve a estar activo.'],
  'vip.plan3d.cut.previewTag': ['3D plan of {date} · off', 'Plan 3D du {date} · désactivé', 'Plano 3D del {date} · desactivado'],
  'vip.plan3d.cut.noDiff': [
    'The tables, walls or elements of your plan have moved.',
    'Des tables, des murs ou des éléments de votre plan ont bougé.',
    'Se han movido mesas, paredes o elementos de tu plano.',
  ],

  // Étiquettes de l'écart (table au féminin, mur / élément au masculin). « Ajoutée », « Déplacée », « Modifié » viennent
  // de la maquette ; les autres sont des mots à valider.
  'vip.plan3d.diff.table.added': ['Added', 'Ajoutée', 'Añadida'],
  'vip.plan3d.diff.table.removed': ['Removed', 'Retirée', 'Quitada'],
  'vip.plan3d.diff.table.moved': ['Moved', 'Déplacée', 'Movida'],
  'vip.plan3d.diff.table.rotated': ['Rotated', 'Tournée', 'Girada'],
  'vip.plan3d.diff.table.resized': ['Resized', 'Redimensionnée', 'Redimensionada'],
  'vip.plan3d.diff.item.added': ['Added', 'Ajouté', 'Añadido'],
  'vip.plan3d.diff.item.removed': ['Removed', 'Retiré', 'Quitado'],
  'vip.plan3d.diff.item.moved': ['Modified', 'Modifié', 'Modificado'],
  'vip.plan3d.diff.table': ['Table {n}', 'Table {n}', 'Mesa {n}'],
  // Les murs : « pared » est féminin en espagnol (mots à valider).
  'vip.plan3d.diff.wall.added': ['Added', 'Ajouté', 'Añadida'],
  'vip.plan3d.diff.wall.removed': ['Removed', 'Retiré', 'Quitada'],
  'vip.plan3d.diff.walls': ['{n} walls', '{n} murs', '{n} paredes'],
  'vip.plan3d.diff.wallsOne': ['1 wall', '1 mur', '1 pared'],

  // ── p5 : confirmation dans l'éditeur ───────────────────────────────────────────────────────────
  'vip.plan3d.cut.confirmTitle': ['Your 3D plan will be turned off', 'Votre plan 3D sera désactivé', 'Tu plano 3D se desactivará'],
  'vip.plan3d.cut.confirmLead': [
    'You {changes}: the 3D no longer matches your venue. Your clients will see the 2D plan until Yuno updates the 3D.',
    'Vous {changes} : la 3D ne correspond plus à votre salle. Vos clients verront le plan 2D jusqu\'à ce que Yuno mette la 3D à jour.',
    '{changes}: el 3D ya no corresponde a tu sala. Tus clientes verán el plano 2D hasta que Yuno actualice el 3D.',
  ],
  'vip.plan3d.cut.confirmLeadGeneric': [
    'This change no longer matches your venue in 3D. Your clients will see the 2D plan until Yuno updates the 3D.',
    'Ce changement ne correspond plus à votre salle en 3D. Vos clients verront le plan 2D jusqu\'à ce que Yuno mette la 3D à jour.',
    'Este cambio ya no corresponde a tu sala en 3D. Tus clientes verán el plano 2D hasta que Yuno actualice el 3D.',
  ],
  // Morceaux de la phrase (« Vous déplacez la table 4 et ajoutez la table 10 »).
  'vip.plan3d.phrase.moved': ['move table {n}', 'déplacez la table {n}', 'mueves la mesa {n}'],
  'vip.plan3d.phrase.movedMany': ['move tables {n}', 'déplacez les tables {n}', 'mueves las mesas {n}'],
  'vip.plan3d.phrase.added': ['add table {n}', 'ajoutez la table {n}', 'añades la mesa {n}'],
  'vip.plan3d.phrase.addedMany': ['add tables {n}', 'ajoutez les tables {n}', 'añades las mesas {n}'],
  'vip.plan3d.phrase.removed': ['remove table {n}', 'retirez la table {n}', 'quitas la mesa {n}'],
  'vip.plan3d.phrase.removedMany': ['remove tables {n}', 'retirez les tables {n}', 'quitas las mesas {n}'],
  'vip.plan3d.phrase.rotated': ['rotate table {n}', 'tournez la table {n}', 'giras la mesa {n}'],
  'vip.plan3d.phrase.rotatedMany': ['rotate tables {n}', 'tournez les tables {n}', 'giras las mesas {n}'],
  'vip.plan3d.phrase.resized': ['resize table {n}', 'changez la taille de la table {n}', 'cambias el tamaño de la mesa {n}'],
  'vip.plan3d.phrase.resizedMany': ['resize tables {n}', 'changez la taille des tables {n}', 'cambias el tamaño de las mesas {n}'],
  'vip.plan3d.phrase.walls': ['change the walls', 'modifiez les murs', 'modificas las paredes'],
  'vip.plan3d.phrase.elements': ['change elements ({n})', 'modifiez des éléments ({n})', 'modificas elementos ({n})'],
  'vip.plan3d.cut.row3d': ['3D', '3D', '3D'],
  'vip.plan3d.cut.row3dValue': ['Turned off when saved', 'Désactivée dès l\'enregistrement', 'Desactivado al guardar'],
  'vip.plan3d.cut.askCheckbox': ['Request the update from Yuno', 'Demander la mise à jour à Yuno', 'Solicitar la actualización a Yuno'],
  'vip.plan3d.cut.saveGo': ['Save and turn off the 3D', 'Enregistrer et désactiver la 3D', 'Guardar y desactivar el 3D'],
  'vip.plan3d.cut.updateAsked': ['Update requested from Yuno.', 'Mise à jour demandée à Yuno.', 'Actualización solicitada a Yuno.'],
  'vip.plan3d.save.untouched': ['This change does not affect your 3D.', 'Ce changement ne touche pas votre 3D.', 'Este cambio no afecta a tu 3D.'],
  'vip.plan3d.save.restored': ['Your plan matches the 3D again', 'Votre plan est revenu à celui de la 3D', 'Tu plano vuelve a ser el del 3D'],
  'vip.plan3d.save.inspectorHint': [
    'Changing the category, seats or number does not affect your 3D.',
    'Changer la catégorie, les places ou le numéro ne touche pas votre 3D.',
    'Cambiar la categoría, las plazas o el número no afecta a tu 3D.',
  ],
  'vip.plan3d.loses.title': ['This event will not have the club\'s 3D', 'Cette soirée n\'aura pas la 3D du club', 'Esta noche no tendrá el 3D del club'],
  'vip.plan3d.loses.change': [
    'With its own plan, this event shows the 2D plan to your clients.',
    'Avec son plan propre, cette soirée montre le plan 2D à vos clients.',
    'Con su propio plano, esta noche muestra el plano 2D a tus clientes.',
  ],
  'vip.plan3d.loses.row': ['3D', '3D', '3D'],
  'vip.plan3d.loses.rowValue': ['Club 3D lost for this event', 'Plus de 3D du club pour cette soirée', 'Sin el 3D del club para esta noche'],

  // ── Organisateur : ses salles 3D (D7) ──────────────────────────────────────────────────────────
  'vip.plan3d.org.rooms': ['Your 3D venues', 'Vos salles en 3D', 'Tus salas en 3D'],
  'vip.plan3d.org.roomsLead': [
    'A 3D is shown on each of your events whose plan is exactly this one.',
    'Une 3D est montrée sur chacune de vos soirées dont le plan est exactement celui-ci.',
    'Un 3D se muestra en cada una de tus noches cuyo plano es exactamente este.',
  ],
  'vip.plan3d.org.roomLine': ['Plan of {date} · {n} tables', 'Plan du {date} · {n} tables', 'Plano del {date} · {n} mesas'],
  'vip.plan3d.org.pickEvent': [
    'Choose an event at the top to see its 3D, or request a 3D for one of your saved plans.',
    'Choisissez une soirée en haut pour voir sa 3D, ou demandez une 3D pour un de vos plans enregistrés.',
    'Elige una noche arriba para ver su 3D, o solicita un 3D para uno de tus planos guardados.',
  ],

  // Mot à valider : la soirée de l'en-tête est celle du club qui l'accueille.
  'vip.plan3d.org.foreignEvent': [
    'This event belongs to the club that hosts it: its 3D is requested by the club. You can request a 3D for one of your saved plans.',
    'Cette soirée est celle du club qui l\'accueille : sa 3D se demande depuis le compte du club. Vous pouvez demander une 3D pour un de vos plans enregistrés.',
    'Esta noche es la del club que la acoge: su 3D se solicita desde la cuenta del club. Puedes solicitar un 3D para uno de tus planos guardados.',
  ],

  // ── Aperçu « comme un client » (mots à valider) ────────────────────────────────────────────────
  'vip.plan3d.preview.title': ['Your venue in 3D', 'Votre salle en 3D', 'Tu sala en 3D'],
  'vip.plan3d.preview.exampleTitle': ['Example: Casanova', 'Exemple : Casanova', 'Ejemplo: Casanova'],
  'vip.plan3d.preview.subtitle': ['Preview, nothing is booked', 'Aperçu, rien n\'est réservé', 'Vista previa, no se reserva nada'],
  'vip.plan3d.preview.chose': [
    'Preview: your client would now go to payment. Nothing was booked.',
    'Aperçu : votre client passerait maintenant au paiement. Rien n\'a été réservé.',
    'Vista previa: tu cliente pasaría ahora al pago. No se ha reservado nada.',
  ],

  // ── Aperçu en direct de p3 (validés par Paul le 15/12 ; la maquette disait « · ce soir ») ──
  'vip.plan3d.live.forNight': ['What your clients see · {date}', 'Ce que voient vos clients · {date}', 'Lo que ven tus clientes · {date}'],
  'vip.plan3d.live.noNight': ['What your clients see', 'Ce que voient vos clients', 'Lo que ven tus clientes'],
  // Aperçu en panne (mots à valider)
  'vip.plan3d.live.failedLoad': ['The 3D preview could not load. A new version of the Console may be online: reload the page.', 'L\'aperçu 3D n\'a pas pu se charger. Une nouvelle version de la Console est peut-être en ligne : rechargez la page.', 'La vista previa 3D no se pudo cargar. Puede que haya una nueva versión de la Consola: recarga la página.'],
  'vip.plan3d.live.failedImage': ['Your venue in 3D could not be shown. Reload the page; if it keeps happening, write to Yuno.', 'La salle en 3D n\'a pas pu s\'afficher. Rechargez la page ; si ça continue, écrivez à Yuno.', 'La sala en 3D no se pudo mostrar. Recarga la página; si sigue pasando, escribe a Yuno.'],
  'vip.plan3d.live.reload': ['Reload the page', 'Recharger la page', 'Recargar la página'],
  // Simulation client dans une fenêtre iPhone 16 Pro. Bouton validé par Paul le 18/12 (« Voir la simulation »).
  'vip.plan3d.sim.open': ['See the simulation', 'Voir la simulation', 'Ver la simulación'],
  // Titre de la fenêtre : MOT À VALIDER PAR PAUL (« Simulation client » ou « Vue client · iPhone »), clé provisoire.
  'vip.plan3d.sim.title': ['Client simulation', 'Simulation client', 'Simulación cliente'],
  'vip.plan3d.sim.close': ['Close', 'Fermer', 'Cerrar'],

  // ── Erreurs (mots à valider sauf mention) ──────────────────────────────────────────────────────
  'vip.plan3d.err.support': [
    'Not possible during assisted access: only the account holder can do this.',
    'Impossible pendant un accès assisté : seul le titulaire du compte peut le faire.',
    'No es posible durante un acceso asistido: solo el titular de la cuenta puede hacerlo.',
  ],
  'vip.plan3d.err.preview': [
    'Demo preview: nothing is saved.',
    'Aperçu de démonstration : rien n\'est enregistré.',
    'Vista previa de demostración: no se guarda nada.',
  ],
  'vip.plan3d.err.requestOpen': ['A request is already in progress.', 'Une demande est déjà en cours.', 'Ya hay una solicitud en curso.'],
  'vip.plan3d.err.planRequired': ['Draw your 2D plan first.', 'Dessinez d\'abord votre plan 2D.', 'Dibuja primero tu plano 2D.'],
  'vip.plan3d.err.planDiffers': [
    'Your plan is no longer exactly the one of the 3D.',
    'Votre plan n\'est plus exactement celui de la 3D.',
    'Tu plano ya no es exactamente el del 3D.',
  ],
  'vip.plan3d.err.load': ['The 3D state could not be loaded.', 'L\'état de la 3D n\'a pas pu être chargé.', 'No se ha podido cargar el estado del 3D.'],
  'vip.plan3d.err.updateNotSent': [
    'The plan is saved, but the update request did not go: send it from the 3D tab.',
    'Le plan est enregistré, mais la demande de mise à jour n\'est pas partie : envoyez-la depuis l\'onglet 3D.',
    'El plano está guardado, pero la solicitud de actualización no se ha enviado: envíala desde la pestaña 3D.',
  ],
};

export default dict;
