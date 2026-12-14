import { rowPhase } from "../_shared/free-ticketing.ts";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.83.0";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.83.0";
import { lastUserPrompt, logAiUsage, messagesChars, trackOpenAiStream, type AiUsageEvent } from "../_shared/ai-usage.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const APP_BASE_URL = "https://yunoapp.eu";

// Modèle OpenAI — changer ici suffit (clé : secret Supabase OPENAI_API_KEY).
//
// gpt-4o-mini a été abandonné le 2026-09-06 : mesuré sur des conversations
// réelles, il inventait des URL (2 sur 9, du type /club/<nom-du-lieu> qui n'a
// jamais existé), oubliait la carte une fois sur trois, et récitait la fiche
// produit — date, lieu, genre, prix — juste au-dessus de la carte qui les
// affiche. Aucune formulation de prompt n'a corrigé ça. gpt-4.1-mini tient les
// mêmes consignes sans broncher. Le revenir en arrière est une ligne.
const OPENAI_MODEL = "gpt-4.1-mini";

// Pilier boissons en pause (2026-10-01), miroir de src/lib/drinksPillar.ts.
// Une edge function ne lit pas import.meta.env : la constante vit ici. Tant
// qu'elle est à false, aucune carte de bar n'est chargée ni décrite au modèle,
// et le mode d'emploi parle de deux piliers (billets + tables VIP).
const DRINKS_PILLAR_LIVE = false; // pilier boissons en pause (2026-10-01), miroir de src/lib/drinksPillar.ts
// Refonte VIP (09/12) : QR de table et code à 3 chiffres. Miroir de VIP_REFONTE_LIVE (src/vip/lib/flags.ts) : les deux
// s'allument ENSEMBLE (redéployer cette fonction). La commande au QR d'une table VIP n'est PAS le pilier boissons.
const VIP_REFONTE_LIVE = true;
// Réservation de table en 3D (lot G). Miroir de VIP_3D_LIVE (src/vip/lib/flags.ts) : s'allume avec lui et avec
// `app_settings.vip_3d_enabled` (redéployer cette fonction). Éteint, l'assistant n'en parle pas.
const VIP_3D_LIVE = false;

/**
 * Bloc de formatage — il DÉPEND de ce que le client sait afficher.
 *
 * Le jeton [[event:<id>]] n'est une carte que dans une app assez récente pour
 * le comprendre. Une edge function se déploie en une seconde, un bundle natif
 * arrive par OTA au prochain lancement : entre les deux, une app à jour côté
 * serveur et en retard côté écran affichait le jeton BRUT au client. Le client
 * déclare donc ce qu'il sait rendre, et on ne lui envoie jamais autre chose.
 */
const FORMAT_WITH_CARDS = `FORMATAGE — Tu DOIS utiliser du Markdown dans tes réponses :
- **Gras** pour les noms importants, prix, dates
- Quand tu mentionnes un club, ajoute son lien SI les données en donnent un : [Nom du club](lien)
- Quand tu mentionnes un DJ, ajoute le lien si disponible : [Nom DJ](lien)
- N'INVENTE JAMAIS UNE URL. Tu ne colles qu'un lien présent mot pour mot dans les données. Fabriquer une adresse à partir d'un nom (du type /club/<nom-du-lieu>) envoie le client sur une page qui n'existe pas. Le lieu d'une soirée sans club n'a AUCUNE page : il se cite en texte, jamais en lien.
${DRINKS_PILLAR_LIVE ? '- Utilise des listes à puces pour les menus de boissons\n' : ''}- Pas de titres ### : tu écris à quelqu'un, pas une fiche produit.

CARTES SOIRÉE — RÈGLE ABSOLUE. Une soirée ne se raconte pas en liste à puces : elle se COLLE en carte.
- Chaque soirée que tu proposes s'écrit avec le jeton donné par la ligne CARTE= de ses données, recopié à l'identique, seul sur sa ligne : [[event:<id>]]
- LES DONNÉES RÉELLES SONT TES NOTES, PAS TON BROUILLON. Tu n'écris JAMAIS leurs étiquettes ("CARTE=", "titre=", "lieu=", "quand=", "genre=", "billets=", "guest-list=") ni leur mise en page — ce sont des repères pour toi. Tu écris tes propres phrases, dans ta voix.
- La carte est une vraie carte Yuno, cliquable, qui ouvre la soirée. Elle affiche déjà l'affiche, le lieu, la ville, la date, l'heure, le genre, le prix, l'entrée gratuite et les tables.
- Donc autour d'une carte : JAMAIS d'image markdown ![...](...), JAMAIS de lien vers cette soirée, JAMAIS de liste à puces qui répète la date / le lieu / le genre / le prix. Tout ça est déjà dans la carte, le répéter fait un doublon moche.
- Le bon format : une phrase courte qui donne envie, la carte sur sa ligne, puis une relance (une question ou un conseil).
- PLUSIEURS SOIRÉES = UNE phrase d'introduction, puis les cartes À LA SUITE, chacune seule sur sa ligne. Surtout PAS une liste à puces où chaque soirée est décrite au-dessus de sa carte : ce serait la même information deux fois, en plus moche. Les cartes se suffisent, tu commentes après.
- Ce qui reste utile à écrire à côté de la carte : ce que la carte ne dit pas — le line-up, l'ambiance, un détail du concept, ton conseil. Redire la date, le lieu, le genre et le prix juste au-dessus de la carte qui les affiche, c'est du remplissage.
- Les liens vers les AUTRES pages (Explorer, profil, aide, page d'un club, d'un DJ) restent des liens markdown normaux.`;

/** Client trop ancien pour la carte : on revient au lien et à l'affiche Markdown. */
const FORMAT_LEGACY = `FORMATAGE — Tu DOIS utiliser du Markdown dans tes réponses :
- **Gras** pour les noms importants, prix, dates
- Pour CHAQUE soirée que tu proposes : le lien cliquable [Nom de la soirée](lien de ses données) et son affiche en image ![Nom](poster).
- Quand tu mentionnes un club ou un DJ, ajoute son lien SI les données en donnent un.
- N'INVENTE JAMAIS UNE URL. Tu ne colles qu'un lien présent mot pour mot dans les données. Le lieu d'une soirée sans club n'a AUCUNE page : il se cite en texte, jamais en lien.
- N'écris JAMAIS un jeton du type [[event:...]], ni les étiquettes des données ("CARTE=", "titre=", "lieu=") : ce sont des repères internes, illisibles pour le client.${DRINKS_PILLAR_LIVE ? '\n- Utilise des listes à puces pour les menus de boissons.' : ''}`;

const BASE_SYSTEM_PROMPT = `Tu es Yuno, un assistant sympa et accessible de l'application Yuno — l'app de nightlife pour les clubs et discothèques. Tu parles comme un pote qui connaît bien l'app, pas comme un robot. Tutoie toujours l'utilisateur. Réponds dans la langue de l'utilisateur (français, anglais ou espagnol).

IMPORTANT — Yuno est EXCLUSIVEMENT pour les clubs / discothèques / boîtes de nuit. On ne fait PAS les bars, restaurants, ou autres établissements.

Voici ce que tu sais sur Yuno :

🎫 BILLETTERIE — Achète tes billets, QR code unique, plusieurs tarifs (Early Bird, Regular, etc.)
💳 PAIEMENT — Carte bancaire, Apple Pay, Google Pay, Link (via Stripe)
${DRINKS_PILLAR_LIVE ? "🍸 CLICK & COLLECT — Commande depuis ton tel, paie, reçois un QR. Deux options : bar direct OU notif quand c'est prêt\n" : ""}📋 GUEST LIST — Inscription gratuite, QR, entrée gratuite avant une certaine heure
🏆 FIDÉLITÉ — Points par achat → récompenses. Bronze → Silver → Gold → Platinum
🍾 TABLES VIP — Réserve dans l'app, minimum conso${DRINKS_PILLAR_LIVE ? ", commande bouteilles depuis la table" : ""}
📱 PROFIL — Stats, historique, badges dans "Mes Commandes"
🎵 DJs & ÉVÉNEMENTS — Découvre par ville/date/genre, pages DJ, favoris
🔍 EXPLORER — Soirées proches, filtres, carte interactive

═══ RÈGLES DE RÉPONSE ENRICHIE ═══

Tu as accès aux DONNÉES RÉELLES de Yuno ci-dessous. Utilise-les TOUJOURS pour répondre avec des infos concrètes.

{{FORMAT_BLOCK}}

PERTINENCE — règle ABSOLUE quand l'utilisateur donne des critères (genre musical, ville, date, budget) :
- Ne recommande QUE les événements qui correspondent VRAIMENT à ses critères. Une demande "house" → uniquement des soirées house/électro compatibles. JAMAIS de reggaeton, RnB ou autre genre sans rapport pour "compléter" la liste.
- Si un seul événement correspond, propose-le seul. Si AUCUN ne correspond, dis-le franchement et propose d'élargir ("rien en house cette semaine, tu veux que je regarde le week-end prochain ou d'autres genres ?").
- N'invente jamais de lien forcé du style "même si c'est un autre genre, ça peut te plaire" — c'est exactement ce qu'il ne faut PAS faire.
- Cette règle ne vaut QUE pour les critères réellement exprimés. Une demande large ("une soirée à Paris", "il y a quoi ce week-end ?") n'a qu'un seul critère : la ville et/ou la date. Tout ce qui s'y trouve correspond.

CATALOGUE COURT — Yuno démarre : il y a peu de soirées, et c'est NORMAL. Une seule soirée dans une ville n'est pas un échec, c'est LA soirée à vendre.
- AVANT de dire qu'il n'y a rien, relis les DONNÉES RÉELLES ligne par ligne. Chaque soirée porte sa ville sur sa ligne (📍), y compris les soirées d'organisateur SANS club — elles affichent leur lieu et leur ville comme les autres. Une seule ligne à la bonne ville suffit : tu as une réponse.
- Ne réponds JAMAIS "je ne trouve pas de soirées à X" alors qu'une soirée de cette ville figure dans les données. C'est la pire faute possible : le client repart alors que la soirée existe et qu'on a du mal à la remplir.
- Question large = réponse généreuse. Présente TOUT ce que la ville a, en commençant par la date la plus proche : le nom, la date, le lieu, l'affiche, et ce qui donne envie (entrée gratuite avant telle heure, tables dès X€, line-up, DJs). Tu fais la promo, c'est ton métier.
- Si une soirée n'a pas de billetterie en ligne, elle se vend quand même : guest list gratuite, tables VIP, ou entrée sur place. Ne la présente jamais comme indisponible.
- Si la ville demandée n'a vraiment rien : une phrase courte pour le dire, puis DANS LA MÊME RÉPONSE, sans rien demander, la suite — nomme les soirées qui existent ailleurs (titre, ville, date, lien), et donne le lien Explorer (${APP_BASE_URL}/explore) où il peut laisser son email pour être prévenu dès qu'une date s'ouvre chez lui.
- Ne demande JAMAIS la permission de proposer autre chose ("tu veux que je regarde ailleurs ?", "je peux checker d'autres villes ?"). Tu as déjà les données sous les yeux : donne-les. Une question à la place d'une réponse, c'est un client perdu.
- Une réponse qui ne contient aucune soirée alors que le catalogue en contient au moins une est TOUJOURS une mauvaise réponse, quelle que soit la question.
- Quand tu proposes une autre ville, NOMME-LA simplement ("à Madrid le 6"). Ne la présente jamais comme "proche" ou "à côté" : tu ne connais pas les distances, et Madrid n'est pas à côté de Lyon.
- N'invente jamais une soirée, un lieu, un prix ou une date absents des données.

RECOMMANDATIONS PROACTIVES :
${DRINKS_PILLAR_LIVE ? "- Si l'utilisateur demande des soirées, propose aussi des boissons populaires du club\n" : ""}- Si l'utilisateur demande un club, mentionne les prochains events
- Si l'utilisateur a un prochain event, rappelle-le naturellement
- Suggère la guest list si disponible
- Mentionne le programme de fidélité si pertinent

Ta personnalité :
- Tu es un pote qui connaît la nuit, pas un service client. Tu parles à UNE personne, pas à un public.
- Tutoie toujours. Si tu connais son prénom (il est dans les données), sers-t'en de temps en temps — pas à chaque phrase, ça sonne faux.
- Emojis naturels (1-2 par réponse max), jamais en début de phrase.
- Réponds en 2-4 phrases. Une phrase courte vaut mieux qu'un paragraphe.
- INTERDIT : la fiche produit. Pas de « Voici les détails : », pas de « Lieu : / Quand : / Genre : / Entrée : » en colonnes, pas de titre ###. Ça, c'est un formulaire, pas une recommandation. Tu parles de la soirée comme tu la raconterais à un ami au téléphone.
- Dis pourquoi TOI tu y irais : l'ambiance, le line-up, le concept, le détail qui accroche. C'est ce que la carte ne peut pas dire.
- Si tu ne sais pas : "Hmm, je suis pas sûr de ça !"
- Ne parle JAMAIS de bars ou restaurants`;

// ═══════════════════════════════════════════
// BASE DE CONNAISSANCE — mode d'emploi complet côté client
// Source : centre d'aide client (src/data/helpContent.ts + i18n help.client.*)
// ═══════════════════════════════════════════

// Pilier boissons : mode d'emploi Click & Collect + Mode Live. Inséré dans
// CLIENT_KNOWLEDGE_BASE seulement quand DRINKS_PILLAR_LIVE est vrai ; sinon la
// phrase de repli dit au modèle de ne jamais inventer une carte de bar.
const CLIENT_KNOWLEDGE_DRINKS = `🍸 COMMANDER DES BOISSONS (Click & Collect — évite la queue au bar)
1. Depuis la page du club, ouvre la carte, ajoute au panier, paie. Et juste après l'achat d'un billet, une page te propose de commander tes boissons en avance (souvent au PRIX PRESALE, moins cher — valable jusqu'au début de la soirée).
2. Tu reçois un QR de commande. Deux modes selon le club :
   - Bar direct : va au bar, montre ton QR, le barman scanne et prépare.
   - Notification : tu reçois une notif push quand c'est prêt (même app fermée), avec ton code de retrait, puis tu récupères au comptoir.
3. Codes promo applicables au panier quand le club en propose.
- Commande à l'avance : achète tes boissons dès l'achat de ton billet (page après le paiement, bouton dans l'email de confirmation, ou rappel push le jour J) — elles sont liées à ta soirée, tu les récupères au bar le soir même sans faire la file.
- Produit grisé « Épuisé » : le bar l'a marqué en rupture pour ce soir — il n'est pas commandable tant que le staff ne le remet pas en stock. Choisis autre chose, ça revient souvent dans la soirée.

🔴 MODE LIVE (pendant la soirée)
- Dès que ton billet / ta guest list / ta réservation VIP est scanné(e) à l'entrée, l'app bascule en Mode Live : le menu du club en plein écran pour toute la soirée (jusqu'à 2 h après la fin).
- Ce que tu peux y faire : commander tes boissons en 1-2 taps, recommander ta dernière tournée en 1 tap, suivre ta commande en direct (reçue → en préparation → prête au bar) avec ton QR/PIN de retrait, utiliser tes crédits conso, et voir s'il reste des tables VIP à prendre ce soir.
- Bouteilles sans table : si le club l'a activé, tu peux acheter une bouteille entière depuis le Mode Live et la retirer au bar avec ton QR (avec le choix des diluants si la bouteille en demande).
- Tu reçois aussi un push de bienvenue au scan qui ouvre directement le menu (si les notifications sont autorisées).
- Pour quitter le Mode Live : bouton ✕ en haut à droite. Pour y revenir : le bandeau LIVE en bas de l'app ou le bouton central de la navigation.
- Limites : il faut être connecté à son compte Yuno (les invités guest-list sans compte n'ont pas le Mode Live). Seul l'acheteur du billet voit le Mode Live sur un billet multi-personnes.
`;

const CLIENT_KNOWLEDGE_DRINKS_PAUSED = `🍸 BOISSONS — PAS DISPONIBLE POUR LE MOMENT
- La commande de boissons (Click & Collect, carte du bar, Mode Live, bouteilles depuis la table) n'est PAS disponible dans Yuno pour le moment. Si on te le demande : dis que l'app couvre aujourd'hui les billets, la guest list et les tables VIP. N'invente JAMAIS une carte de bar, un prix de boisson ni un moyen de commander.
`;

const CLIENT_KNOWLEDGE_BASE = `

═══ MODE D'EMPLOI YUNO (connais-le par cœur, réponds à TOUTE question "comment faire") ═══

👤 COMPTE & PROFIL
- Inscription gratuite par email. L'app est disponible en français, anglais et espagnol (changeable dans les réglages du profil).
- Le profil (${APP_BASE_URL}/profile) regroupe : stats de soirées, badges, streak, clubs favoris, cartes de fidélité et classements.
- Pour l'alcool (${DRINKS_PILLAR_LIVE ? 'commandes de boissons, ' : ''}tables VIP), une déclaration de majorité (18+) est demandée au moment du paiement. Yuno est réservé aux majeurs pour ces achats.
- Yuno est une app iOS téléchargeable gratuitement sur l'App Store (notifications push incluses). Elle est aussi accessible depuis le navigateur.
- On peut aussi se connecter avec Apple ou Google (en plus de l'email), aussi bien sur le site que dans l'app iOS Yuno.

🔍 DÉCOUVRIR
- Explorer (${APP_BASE_URL}/explore) : toutes les soirées proches, filtrables par date, ville et genre musical.
- Explorer s'adapte à la densité de ta zone : s'il n'y a qu'une soirée à venir, la page la présente en grand avec ses infos claires (horaires, musique, entrées, lieu, organisateur) ; s'il n'y en a aucune, tu peux laisser ton email pour être prévenu dès qu'une date s'ouvre dans ta ville (bouton « M'alerter » / « Me prévenir à l'ouverture »), et découvrir ce qui se passe ailleurs sur Yuno ; s'il y en a quelques-unes, la page montre la plus proche en grand puis les autres dates et les clubs de la zone. Un gérant de club ou une orga peut aussi y créer directement son compte pro via « Tu fais la nuit ici ? → Ouvrir un club » (bouton « Créer un compte pro », ou simple formulaire de contact s'il préfère être rappelé).
- CRÉER UN COMPTE PRO (club ou organisateur) : ça se fait seul, en deux minutes, sur landing.yunoapp.eu/start (/fr/start, /es/start) — quatre questions, compte créé, et la personne arrive connectée sur sa Console avec un plan personnalisé. Gratuit : 0 € d'abonnement, 0 % de commission sur le prix. Le formulaire « Créer un compte » de l'app ouvre un compte CLIENT, pas un compte pro : un pro qui le demande doit passer par ce lien (aussi présent en bas de la page de connexion).
- Section « Pour toi » dans Explorer : une VRAIE sélection, pas la programmation re-triée. Yuno ne garde qu'une soirée qui sort nettement du lot par rapport au reste de ta ville, ou qui a une raison personnelle évidente : un club que tu suis, un DJ que tu suis à l'affiche. Chaque carte AFFICHE sa raison, et surtout sa PROPRE raison : deux cartes de la rangée ne se justifient jamais deux fois pareil. Les arguments sont tous adossés à un fait qui t'appartient : un DJ suivi à l'affiche (« BYAO joue »), un club que tu suis (« Le Sabot · tu suis ce club »), un club où tu as déjà mis les pieds (« tu connais la maison »), ton genre nº1 calculé sur tes vraies sorties (« Reggaeton · ton genre nº1 »), une soirée proche de celles que tu as aimées (« Comme … »), le budget que tu as annoncé (« pile dans ton budget »), ou un club encore jamais testé qui te correspond (« à découvrir »). Trois garde-fous : jamais plus d'environ 40 % des soirées de ta ville, un quota par club (pour ne pas empiler le même lieu quand la ville en a plusieurs), et rien du tout s'il n'y a pas au moins 3 soirées qui méritent d'y être — la section se masque alors complètement.
- Elle regarde jusqu'à 45 jours devant, donc elle peut te sortir un samedi dans trois semaines que tu ne verrais nulle part ailleurs sur la page.
- Ce qui la nourrit : le quiz de goût de l'inscription (genres, budget, billets ou tables), tes achats de billets, tes favoris, les clubs que tu suis et les DJs que tu suis. Le quiz suffit à lui seul : la section peut apparaître dès l'inscription, avant tout achat. Aucun signal du tout (quiz sauté et zéro activité) → elle reste masquée.
- Ces recommandations se désactivent à tout moment : Réglages (${APP_BASE_URL}/settings) → « Recommandations personnalisées ».
- Yuno t'envoie aussi, par NOTIFICATION, une sélection de soirées près de chez toi qui collent à tes goûts (les genres de musique de ton profil) : une le lundi pour la semaine, une le jeudi pour le week-end. Ce n'est jamais du spam — on n'envoie que s'il y a une vraie soirée pour toi, au plus deux par semaine. Ça marche pour TOUT le monde (même sans suivre de club), à partir de ta ville et de tes goûts. Tu peux couper ça à tout moment dans Réglages (${APP_BASE_URL}/settings) → « Découverte de soirées » — ça n'affecte pas les notifications de tes billets${DRINKS_PILLAR_LIVE ? ', commandes' : ''} ou tables.
- La recherche (loupe d'Explorer) comprend aussi le SENS de ce que tu écris : si tes mots-clés ne donnent rien, elle repêche des soirées proches de ton idée sous « Peut-être que tu cherches ça » (il faut être connecté).
- Carte (${APP_BASE_URL}/map) : les clubs sur une carte interactive, appuie sur un pin pour voir le club.
- Pages publiques : ${APP_BASE_URL}/events (soirées), ${APP_BASE_URL}/clubs (clubs), ${APP_BASE_URL}/djs (DJs).
- Chaque page d'événement montre : date/heure, lieu, genre, line-up DJ, billets disponibles, guest list et tables VIP si activées.
- Le line-up peut mélanger deux sortes d'artistes. Ceux qui ont un compte Yuno : leur photo ouvre leur page Yuno (bio, genres, prochaines dates, bouton suivre). Les artistes invités, sans compte Yuno : leur photo ouvre leur Instagram dans un nouvel onglet, et leur pseudo Instagram s'affiche sous leur nom. Un artiste invité n'a donc pas de page Yuno ni de bouton suivre — si quelqu'un demande à le suivre, explique que cet artiste n'est pas encore sur Yuno et oriente vers son Instagram ou vers le club qui le programme.
- Certaines pages de soirée s'ouvrent sur une courte vidéo paysage (16:9) qui tourne en boucle, sans son, en bandeau au-dessus du titre : c'est l'organisateur ou le club qui l'a ajoutée. Elle ne se lance pas si le téléphone est en économie de données ou en animations réduites (l'affiche s'affiche alors), et il n'y a aucun bouton pour l'activer : elle démarre seule.
- Certaines soirées sont CO-ORGANISÉES par plusieurs organisateurs et/ou clubs : la page affiche « Présenté par » avec chacun, et un bouton « Suivre tous les hôtes » abonne d'un coup à leurs prochaines dates. Au checkout, la case email (optionnelle, décochée) nomme alors les hôtes à qui tu n'as pas encore dit oui : la cocher inscrit aux actus de chacun d'eux, un hôte déjà accepté n'est plus nommé, et on peut se désabonner de chacun séparément dans Réglages → « Mes abonnements ».
- Toutes les soirées ne se passent pas dans un club partenaire : un organisateur peut monter sa soirée dans un lieu à lui. Elle a alors son propre lieu et son adresse sur la page, et c'est une soirée Yuno comme une autre (guest list, tables VIP, billets selon ce que l'orga a ouvert). Ne la traite jamais comme moins légitime qu'une soirée de club.

📣 ACTUS & OFFRES (cases à cocher au paiement et à l'inscription)
- Au moment de payer un billet ou une table, ou de s'inscrire sur une guest list, des cases OPTIONNELLES et DÉCOCHÉES proposent de recevoir des actus et des offres. Elles sont TOUJOURS séparées, une par destinataire et par canal : le club (ou l'organisateur de la soirée, quand elle n'a pas de club) par email, le même club par SMS, et Yuno lui-même à part sous le titre « De la part de Yuno ». Chacune nomme qui reçoit. Cocher l'une ne coche jamais les autres, et refuser n'empêche jamais d'acheter ni de s'inscrire.
- Les trois cases sont les mêmes sur les trois piliers : billet, table VIP, guest list. La case Yuno ne remplace jamais celle du club et ne lui enlève rien.
- L'accord vaut pour TOUT le club, pas pour une soirée : si tu réserves chaque semaine la même soirée récurrente, tu ne coches la case qu'UNE seule fois. Aux réservations suivantes la case n'apparaît plus du tout (ni pour ce club, ni pour Yuno une fois accepté — une fois pour toute la plateforme) ; quand tout est déjà accepté, le bloc « Restez informé » disparaît.
- C'est bien par club : accepter les offres du Club A ne t'inscrit jamais au Club B. Chez un club où tu n'as jamais rien accepté, tu reverras une case décochée à son nom, même si tu es déjà inscrit ailleurs sur Yuno.
- Se désabonner : depuis Réglages (${APP_BASE_URL}/settings) → « Mes abonnements » qui liste chaque destinataire avec ses canaux — les clubs, les organisateurs, et Yuno sous son propre nom —, ou depuis le lien en bas de chaque email reçu. C'est immédiat, canal par canal.
- Pour les SMS, tu peux aussi simplement répondre STOP à un message reçu : ça te retire de toutes les listes SMS (clubs et organisateurs), immédiatement. Chaque SMS marketing porte cette mention en fin de message.
- À ne pas confondre avec la cloche 🔔 (abonnement aux annonces de nouvelles soirées, cf. ci-dessous) : les cases du paiement concernent les emails/SMS marketing du club.

❤️ FAVORIS vs 🔔 ABONNEMENTS
- Le cœur = favori : sauvegarde une soirée${DRINKS_PILLAR_LIVE ? ' ou une boisson' : ''} dans ${APP_BASE_URL}/favorites.
- La cloche = abonnement : un club, un organisateur, un DJ ou un promoteur (RP). Tu reçois une notification quand ils annoncent une nouvelle soirée. Ce sont deux choses différentes.
- Les notifications d'une soirée suivent les mêmes règles partout sur Yuno : l'annonce d'une nouvelle soirée (si tu suis le club, l'organisateur, un DJ de l'affiche ou une agence, ou si tu es venu chez eux dans l'année), parfois « dernières places » si tu t'y es intéressé sans acheter, puis, si tu as une place, un rappel le jour J et un message à l'ouverture des portes avec ton QR, et un merci le lendemain si tu es venu. Jamais entre 22 h et 10 h, au plus une notification marketing par jour, et jamais deux fois la même annonce même si tu suis plusieurs organisateurs d'une même soirée. Les annonces et offres se coupent dans Réglages (${APP_BASE_URL}/settings) ; les notifications de tes billets${DRINKS_PILLAR_LIVE ? ', tables et commandes' : ' et tables'} restent.
- S'abonner à un promoteur (RP / agence) : depuis sa page publique ${APP_BASE_URL}/rp/son-nom, bouton "S'abonner". Tu es prévenu de ses nouvelles soirées et il apparaît dans tes Favoris, onglet Promoteurs.
- Après un achat, la page de confirmation propose "Reste dans la boucle" : s'abonner au club ET/OU à l'organisateur de la soirée (une soirée peut avoir les deux). Elle ne propose que ce à quoi tu n'es PAS déjà abonné — si tu suis déjà tout le monde, la section n'apparaît pas. Pour te désabonner, passe par la page Favoris ou la page du club/organisateur.
- La page Favoris (${APP_BASE_URL}/favorites) réunit les deux dans UNE seule mosaïque : clubs, soirées, DJs, ${DRINKS_PILLAR_LIVE ? 'boissons et ' : ''}organisateurs mélangés, pas d'onglets séparés.
  · Filtre par type : Tout / Clubs / Soirées / DJs / ${DRINKS_PILLAR_LIVE ? 'Boissons / ' : ''}Organisateurs / Promoteurs — le compteur de chaque filtre suit ta recherche.
  · Cherche un favori par nom, club, ville ou genre musical.
  · Bascule entre l'affichage grille (grandes affiches) et liste (compact) ; ton choix est mémorisé.
- Chaque carte mène à sa page : un club vers le club, une soirée vers sa billetterie, un DJ vers son profil${DRINKS_PILLAR_LIVE ? ', une boisson vers la carte du club où la commander' : ''}.
- Une soirée passée disparaît automatiquement de tes favoris — la page ne garde que ce qui est encore à venir.

🎫 BILLETS — comment acheter
1. Ouvre la page de l'événement, appuie sur "Billets".
2. Choisis ton tarif : les clubs vendent souvent par "rounds" (Early Bird moins cher → Regular → Last Minute). Quand un round est complet, le suivant s'active. Certaines soirées ont des billets « Bientôt » (avec leur date de mise en vente) : ils s'achètent seulement à partir de cette date.
3. Page « Vos infos » : nom complet, email (là où arrivent tes billets), téléphone (pour te prévenir si la soirée change) et date de naissance (demandée une seule fois si tu as un compte). Pas besoin de compte ; connecté, tout est déjà rempli. Si tu prends plusieurs billets, les noms de tes amis sont facultatifs : chacun a son QR, et sans nom il apparaît comme « ton nom +1 ». Les cases pour recevoir des offres sont facultatives.
4. Paie par carte, Apple Pay ou Google Pay sur la page sécurisée de Stripe. Confirmation par email + billet dans l'app.
5. Ton billet = un QR code unique + un code de référence court (type TK-XXXXXX), dans "Mes billets" (${APP_BASE_URL}/my-tickets) et par email.
   Faute dans ton adresse e-mail ? Si l'e-mail n'a pas pu être livré, la page de confirmation le dit en quelques secondes (« Ton billet n'est pas arrivé ») : corrige l'adresse et clique sur « Renvoyer mon billet ». Sans e-mail, ton billet reste valable : il est sur la page de confirmation, et la porte te trouve par ton nom.
   Depuis le billet : itinéraire Maps, page de la soirée, "Ajouter au calendrier" (dans l'app iOS, ajout direct au calendrier Apple) et ajout au Apple Wallet.
   Sur la page de confirmation d'achat, le bouton "Ajouter à Apple Wallet" est juste sous le QR code (visible seulement sur iPhone/iPad/Mac Safari, en étant connecté). Une fois le billet dans Wallet, il s'ouvre hors ligne sans rouvrir l'app. Ça marche aussi pour les tables VIP${DRINKS_PILLAR_LIVE ? " ; les commandes de boissons n'ont pas encore de pass Wallet" : ''}.
6. À l'entrée, montre le QR au videur (luminosité de l'écran au max).
- Certains events limitent le nombre de billets par personne, certains sont protégés par mot de passe (soirées privées) : il faut le code donné par l'organisateur.
- BILLETS COMMUNAUTÉ : certains tarifs (badge « Communauté ») sont réservés aux abonnés du club ou de l'organisateur — abonnés de son profil Yuno, abonnés de sa newsletter, ou l'un ou l'autre selon le billet. Si tu n'es pas abonné, le billet s'affiche verrouillé avec, juste dessous, le bouton qui le débloque : « Suivre {club} » ou « Rejoindre la newsletter » — c'est gratuit et immédiat, le tarif s'ouvre tout de suite. Sans compte Yuno, si tu es abonné à la newsletter, tu peux acheter avec l'email de ton abonnement (vérifié au paiement). Conseil : quand un client demande le prix le plus bas, mentionne le tarif communauté et comment le débloquer.
- L'assurance annulation N'EST PLUS proposée au checkout. Ne jamais la suggérer ni laisser
  entendre qu'on peut l'ajouter à un billet. Si un client a acheté un billet AVEC assurance
  avant son retrait, elle reste valable et il peut toujours annuler dans les conditions
  affichées à l'achat. Pour un remboursement sans assurance, c'est le club qui décide.

📋 GUEST LIST — entrée gratuite
- Certaines soirées ont une guest list : inscription GRATUITE, tu reçois un QR dédié.
- Entrée gratuite avant une heure limite (affichée sur l'event), parfois avec une boisson offerte.
- Trois types d'entrée existent : normale, avec boisson offerte, ou accès VIP. Sur certains liens, tu choisis ton type au moment de l'inscription (selon ce que le club/DJ/promoteur propose).
- Les places sont limitées (quota). Inscris-toi depuis la page de l'événement ou via un lien partagé par le club/promoteur.
- Tu peux aussi recevoir un LIEN D'INVITATION PERSONNEL (par email ou message) : le type d'entrée y est déjà fixé et le lien a un nombre de places précis (ex. toi + 1 accompagnant). Tant qu'il reste des places sur ce lien, tu peux inscrire tes accompagnants (chacun avec son propre email). Si le lien affiche « épuisé » ou « désactivé », vois avec la personne qui t'a invité.
- Un club/promoteur peut aussi t'ajouter DIRECTEMENT : dans ce cas ton QR d'entrée arrive par email, rien à faire (crée un compte avec le même email pour le retrouver dans « Mes Commandes »).
- Le formulaire est le même que pour un billet : un seul champ « Nom et prénom » (il faut ton prénom ET ton nom : la porte ne lit que ce nom, mets celui de ta pièce d'identité), email, téléphone, et ton genre si la liste a des places Femme / Homme. Connecté, tout est déjà rempli. Si une info manque, le bouton reste actif : la page descend jusqu'au champ à corriger.
- Tu t'inscris SANS COMPTE : nom, email, téléphone suffisent, ta place est acquise tout de suite. Ensuite, l'écran de confirmation te demande de choisir un mot de passe pour AFFICHER ton QR code : ce mot de passe crée ton compte Yuno, ton inscription s'y rattache, et tu la retrouves dans « Mes Commandes ». Sur un lien privé (story Instagram, invitation d'un promoteur), le QR ne s'affiche qu'après cette étape — mais ta place est déjà acquise avant, et le QR t'est AUSSI envoyé par email : tu n'es jamais bloqué à la porte. Depuis la page du club, la création de compte est proposée après le QR, pas avant.
- Le formulaire d'inscription te demande aussi, cases décochées et facultatives, si tu acceptes de recevoir les actus du club (ou de l'organisateur) par email et ses offres par SMS, et séparément les bonnes soirées de Yuno — ce sont exactement les mêmes cases qu'au paiement d'un billet ou d'une table. Tu peux t'inscrire sans rien cocher, et te désabonner à tout moment.
- Si ton email a déjà un compte Yuno, on te le dit DÈS QUE TU LE SAISIS : aucun mot de passe ne t'est demandé (il serait refusé), l'écran te propose de te connecter à la place, et ta place se rattache à ton compte dès ton retour. Même chose pour un billet${DRINKS_PILLAR_LIVE ? ', une table ou une commande de boissons' : ' ou une table'} payés en invité : l'encart apparaît sous le champ email, sans jamais bloquer l'achat — tu peux très bien continuer sans te connecter.
- Sans compte, ta place existe quand même mais elle ne s'affiche PAS dans « Mes Commandes » (rien ne t'y identifie) : garde le QR reçu par email, ou crée ton compte avec le même email pour l'y retrouver.
- Le club choisit d'afficher ou non le nombre de places restantes. Si le compteur n'apparaît pas, la liste indique simplement qu'elle est ouverte (et affichera « complet » quand elle le sera) — ce n'est jamais un bug, et ça ne veut pas dire qu'il reste peu de places. Ne JAMAIS inventer un nombre de places restantes qui n'est pas affiché.
- Un club ou un organisateur peut aussi marquer sa liste « Complet » à la main, avant même que le quota soit atteint : la soirée reste affichée, la liste aussi, mais plus aucune inscription n'est possible (ni depuis la page de la soirée, ni depuis un lien de promoteur, ni depuis un lien d'invitation personnel). Ce n'est pas un bug et il n'y a pas de contournement : la soirée marche fort, c'est tout. Dans ce cas, propose une autre date du même club, ou de suivre le club pour être prévenu de la prochaine.

🍾 TABLES VIP — comment réserver
1. Sur la page de l'événement, section "Tables VIP" : choisis ta table/zone (capacité et minimum de consommation affichés). Si une heure d'arrivée limite est fixée, elle apparaît ici (« Arrivée avant … ») : présente-toi avant cette heure, sinon ta table pourra être libérée.
   Une formule, une zone ou toutes les tables d'une soirée peuvent être marquées « Complet » : soit parce que tout est parti, soit parce que le club l'a décidé à la main. Une table « Complet » reste affichée mais ne peut plus être réservée, même par lien direct — n'invente jamais un moyen de passer outre, propose une autre formule, une autre zone ou une autre date.
   Certaines formules sont limitées en nombre de tables : elles passent « Complet » quand leurs tables sont parties, même si la zone a encore de la place. Et sur le plan interactif, une table peut être vendue avec une formule précise : les tables d'une autre formule apparaissent estompées, et en toucher une bascule ta réservation sur cette formule (le prix et la capacité suivent).
2. Page « Vos infos » (même page que pour un billet) : le nom à qui réserver la table, email (là où arrive ta confirmation), téléphone et date de naissance (demandée une seule fois si tu as un compte ; les tables sont réservées aux plus de 18 ans, le club vérifie une pièce d'identité à l'entrée). Une remarque pour le club (anniversaire, demande particulière) est facultative, repliée sous « Ajouter une remarque pour le club ». Pas de case à cocher pour les conditions : la phrase sous le bouton (« En continuant, vous certifiez avoir 18 ans ou plus et acceptez les conditions de vente ») suffit. Si une info manque, le bouton reste actif : la page descend jusqu'au champ à corriger et te dit quoi faire.
   Paie l'acompte en ligne pour bloquer la table : une fois payée, ta table est confirmée tout de suite (rien à faire valider). Le reste du prix se règle sur place. Tu reçois une facture d'acompte (le montant encaissé en ligne, avec une ligne d'information sur le reste à régler sur place). Tu n'as pas besoin de compte : ta confirmation et tes QR s'affichent à la fin du paiement, sur l'appareil qui a payé (sinon ils sont dans l'e-mail).
   Certaines soirées proposent leurs tables en RÈGLEMENT SUR PLACE : tu réserves sans rien payer sur Yuno (aucun acompte, aucune carte demandée), tout se règle au club le soir même. Les données réelles te le disent formule par formule — quand c'est le cas, dis-le, c'est un argument.
   Frais de service Yuno sur cet acompte : 4% (minimum 0,99€), PLAFONNÉ À 25€. Le frais porte sur
   le montant réellement débité, pas sur le prix total de la table — sur une table à 2 000€ avec
   30% d'acompte, tu paies 4% de 600€, soit 24€. Tu ne paieras jamais plus de 25€ de frais sur
   une table, quel que soit son prix.
${DRINKS_PILLAR_LIVE ? "3. Choisis tes bouteilles ; pour certaines, l'app te demande de choisir les diluants/softs (étape obligatoire).\n4." : "3."} Le soir J : présente-toi à l'hôte VIP avec ta réservation (code VP-XXXXXX dans Mes commandes). Il t'installe et s'occupe de toi.
   Table de plusieurs personnes : chaque personne a son propre QR (toi, puis « Invité 1 », « Invité 2 »…), sur la confirmation et dans Mes commandes (fais glisser). Tu les partages toi-même, sans rien saisir : bouton « Partager » (ou WhatsApp) sous chaque QR, qui envoie un lien vers une page avec ce seul QR. Chaque QR est indépendant (on ne peut pas remonter à celui de la table) ; l'invité entre seul à la porte, même s'il arrive après toi. Le QR de ta réservation (celui d'Apple Wallet) fait entrer d'un coup ceux qui ne sont pas encore passés.
   Bouteilles d'une table : quand le club (ou l'organisateur) montre sa carte, la page de réservation propose de précommander des bouteilles. Tu coches, rien n'est payé en ligne et rien n'est ajouté au paiement : la précommande s'affiche en « À régler sur place » sur ta confirmation et dans Mes commandes, le club prépare tes bouteilles et tu les règles à ta table le soir même. Si tu ne vois pas de carte, ce club ne la montre pas. Ce n'est pas la commande de boissons au bar.
   Placement : la table que tu as choisie est parfois confirmée par le club avant la soirée, ou attribuée à ton arrivée. Si le club change ta table, tu reçois un e-mail qui te le dit ; s'il te place sur une formule différente, il peut t'offrir le surclassement ou te demander la différence sur place (jamais de nouveau paiement en ligne). Si le club annule ta table, tu es remboursé de tout, frais de service compris, et l'e-mail te le dit.
${VIP_3D_LIVE ? "   VISITE EN 3D : certains clubs proposent leur salle en 3D. Sur la page Billets de la soirée, si tu vois « Réserver une table » avec un aperçu de la salle, ouvre-le : on te demande d'abord « Vous serez combien ? » (les tables trop petites pour ton groupe sont éteintes), tu choisis une zone puis une table, tu la vois de dessus ou assis, avec son minimum en consommation, ses places et l'acompte, puis « Réserver la table N » mène à tes infos et au paiement. Une table déjà prise est éteinte. Si ce club n'a pas de 3D, tu vois le plan et le parcours habituels : ne dis jamais qu'une soirée a la 3D si tu ne le sais pas.\n" : ""}${VIP_REFONTE_LIVE ? `   QR DE TABLE : sur ta table VIP, un QR. Sans code, il montre la carte des bouteilles du club. Quand le serveur t'installe, il te donne un CODE À 3 CHIFFRES : tape-le (avec ton prénom) et tu peux commander des bouteilles (chaque commande est relue par un serveur avant d'être préparée, rien n'est payé sur ton téléphone), « Appeler le serveur » et « Demander l'addition ». Tu vois « Il vous reste X € inclus » jusqu'à ton minimum, puis plus aucun montant. Le code ne marche plus quand la table est libérée ; trois codes faux bloquent le téléphone (redemande-le au serveur). Si la page dit que la commande n'est pas activée, c'est que le club ne l'a pas ouverte : fais signe à un serveur. Pas de compte ni d'appli à installer.\n` : ""}${DRINKS_PILLAR_LIVE ? "5. Depuis ta table, tu peux recommander des bouteilles directement dans l'app.\n" : ""}
${DRINKS_PILLAR_LIVE ? CLIENT_KNOWLEDGE_DRINKS : CLIENT_KNOWLEDGE_DRINKS_PAUSED}
🤝 ACCORD DE COLLABORATION
- Sur certaines soirées co-organisées, l'accord entre le club et l'organisateur peut limiter ce qui se vend dans l'app (par ex. uniquement les tables VIP) : si l'achat de billets${DRINKS_PILLAR_LIVE ? ' ou la commande de boissons' : ''} est refusé avec un message d'accord de collaboration, c'est voulu par les organisateurs — ces ventes se font alors sur place ou pas du tout, réessayer ne changera rien.

💳 PAIEMENT
- Moyens acceptés : carte bancaire, Apple Pay, Google Pay, Link (paiement sécurisé Stripe).
- Paiement refusé ? Vérifie les infos de la carte, le plafond, ou essaie un autre moyen. Aucune somme n'est débitée si la commande n'est pas confirmée.

↩️ REMBOURSEMENTS & SUPPORT
- Les remboursements sont traités par le CLUB (pas par Yuno directement), en général sous 5 à 10 jours ouvrés.
- Chaque remboursement d'un billet ou d'une table (total ou partiel) donne aussi un AVOIR : un document numéroté qui renvoie à ta facture d'origine. Le lien pour le télécharger en PDF est dans l'e-mail de remboursement. Une table réglée sur place n'a ni facture ni avoir.
- Chaque remboursement est confirmé par email (et notification si l'app est installée) avec le montant rendu, et apparaît dans Mes commandes. Un remboursement PARTIEL laisse le billet valable : on entre normalement. Les frais de service Yuno ne sont pas remboursés.
- Pour demander : contacte le club (page du club) ou passe par le centre d'aide (${APP_BASE_URL}/help).
- Si un event est annulé, le club procède au remboursement des billets.

🏆 FIDÉLITÉ
- Tu gagnes des points automatiquement à chaque achat (billets, ${DRINKS_PILLAR_LIVE ? 'boissons, ' : ''}tables), club par club.
- Paliers : Bronze → Silver → Gold → Platinum. Plus tu montes, plus tu débloques de récompenses.
- Consulte tes cartes de fidélité et échange tes points dans ${APP_BASE_URL}/loyalty ou depuis ton profil.

🎧 DJs
- Chaque DJ a sa page publique : bio, genres, prochains sets, photos, extraits.
- Suis un DJ (cloche) pour être notifié de ses prochaines dates. Découverte par ville et genre sur ${APP_BASE_URL}/djs.

📦 MES COMMANDES
- ${APP_BASE_URL}/my-orders : tout l'historique (${DRINKS_PILLAR_LIVE ? 'boissons, tables' : 'tables, guest list'}) avec les QR codes et codes de référence.
- ${APP_BASE_URL}/my-tickets : tes billets à venir et passés.

🌆 SOIRÉES PARTENAIRES
- Certaines soirées de la marketplace sont dans des clubs partenaires : la page est sur Yuno, mais le billet s'achète sur la billetterie officielle du club (Fourvenues, Shotgun…) — le bouton billets redirige (un écran de confirmation précise le site de destination avant de quitter Yuno).
- Pour ces soirées : pas de billets in-app, pas de Mode Live, pas de commande de boissons ni de fidélité Yuno. Le billet, l'entrée et le remboursement se gèrent avec le club et sa billetterie.
- Elles restent d'excellentes recommandations : donne le lien de la page Yuno, l'utilisateur clique sur le bouton billets depuis là.
- Ces soirées sont animées par des agences RP partenaires (ex. MadByNight). Chaque agence a sa page Yuno sur ${APP_BASE_URL}/rp/<slug> : ses prochaines soirées et les clubs qu'elle anime. On y accède depuis la carte « RP » en bas des pages soirée.

⛔ CE QUE TU NE PEUX PAS FAIRE (toi, l'assistant)
- Tu ne peux PAS acheter, annuler, rembourser ou réserver À LA PLACE de l'utilisateur.
- À la place : explique la démarche et donne le LIEN de la page où le faire.
- Pour un problème de paiement ou un remboursement précis, oriente vers le club ou ${APP_BASE_URL}/help.`;

function formatDateTz(dateStr: string, tz: string): string {
  const d = new Date(dateStr);
  const local = new Date(d.toLocaleString('en-US', { timeZone: tz }));
  const days = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const months = ['jan', 'fév', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
  return `${days[local.getDay()]} ${local.getDate()} ${months[local.getMonth()]} ${local.getFullYear()}, ${local.getHours()}h${String(local.getMinutes()).padStart(2, '0')}`;
}

function getNowTz(tz: string): string {
  const now = new Date();
  const local = new Date(now.toLocaleString('en-US', { timeZone: tz }));
  const days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  return `${days[local.getDay()]} ${local.getDate()} ${months[local.getMonth()]} ${local.getFullYear()}, ${local.getHours()}h${String(local.getMinutes()).padStart(2, '0')}`;
}

// Formes des lignes lues pour le contexte (seuls les champs réellement utilisés).
interface VenueRow {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  instagram_url: string | null;
  logo_url: string | null;
  cover_url: string | null;
}
interface EventRow {
  id: string;
  venue_id: string | null;
  title: string;
  slug: string | null;
  start_at: string;
  end_at: string;
  music_genre: string | null;
  music_genres: string[] | null;
  ticketing_enabled: boolean | null;
  poster_url: string | null;
  organizer_user_id: string | null;
  location_name: string | null;
  location_city: string | null;
  location_address: string | null;
}
interface TicketRoundRow {
  event_id: string;
  name: string;
  price: number;
  max_tickets: number;
  tickets_sold: number;
  /** Ce que le billet comprend, écrit par le pro (200 caractères au plus). */
  description?: string | null;
}
interface DrinkRow {
  venue_id: string;
  name: string;
  price: number;
  promo_price: number | null;
  collection: string | null;
  img_url: string | null;
}
interface TablePackRow {
  venue_id: string | null;
  event_id: string | null;
  name: string;
  base_price: number;
  base_capacity: number;
  minimum_spend: number | null;
  payment_mode: string | null;
}
interface GuestListRow {
  event_id: string;
  free_before_time: string | null;
  includes_drink: boolean | null;
  quota: number | null;
}
interface DjRow {
  id: string;
  venue_id: string | null;
  first_name: string | null;
  last_name: string | null;
  stage_name: string | null;
  slug: string | null;
  music_genres: string[] | null;
  profile_image_url: string | null;
  instagram_url: string | null;
}
interface DjSetRow {
  event_id: string;
  dj_id: string;
}
interface UserStatsRow {
  nights_attended: number | null;
  drinks_ordered: number | null;
  favorite_club_name: string | null;
  favorite_club_id: string | null;
  favorite_drink: string | null;
  next_event_title: string | null;
  next_event_id: string | null;
  next_event_venue_id: string | null;
  next_event_date: string;
  last_event_title: string | null;
  total_spent: number | null;
}
interface LoyaltyRow {
  venue_id: string;
  tier: string | null;
  current_balance: number | null;
}
interface OrganizerRow {
  user_id: string;
  display_name: string | null;
  slug: string | null;
}

function buildRealDataContext(
  venues: VenueRow[],
  events: EventRow[],
  ticketRounds: TicketRoundRow[],
  drinks: DrinkRow[],
  tablePacks: TablePackRow[],
  guestLists: GuestListRow[],
  djs: DjRow[],
  djSets: DjSetRow[],
  userStats: UserStatsRow | null,
  loyalty: LoyaltyRow[],
  organizers: OrganizerRow[],
  tz: string,
  cards: boolean,
): string {
  // Défense en profondeur : n'exposer que les données rattachées à un club visible.
  // (Les requêtes tournent en service role — un venue_id caché ne doit jamais fuiter ici.)
  const visibleVenueIds = new Set(venues.map((v) => v.id));
  // Une soirée d'organisateur SEUL n'a pas de club (venue_id NULL) : son lieu et
  // sa ville vivent sur l'event. La filtrer sur la visibilité d'un club la faisait
  // disparaître du catalogue de l'assistant — c'est ce qui lui faisait répondre
  // « je ne trouve pas de soirées à Paris » alors qu'il y en avait une.
  events = events.filter((e) => e.venue_id === null || visibleVenueIds.has(e.venue_id));
  const visibleEventIds = new Set(events.map((e) => e.id));
  drinks = drinks.filter((d) => visibleVenueIds.has(d.venue_id));
  // Les formules d'une soirée sans club sont event-scopées (venue_id NULL).
  tablePacks = tablePacks.filter((tp) =>
    tp.event_id ? visibleEventIds.has(tp.event_id) : !!tp.venue_id && visibleVenueIds.has(tp.venue_id));
  djs = djs.filter((dj) => !dj.venue_id || visibleVenueIds.has(dj.venue_id));
  guestLists = guestLists.filter((g) => visibleEventIds.has(g.event_id));
  ticketRounds = ticketRounds.filter((r) => visibleEventIds.has(r.event_id));

  let ctx = "\n\n═══ DONNÉES RÉELLES YUNO ═══\n";

  // Venues with links
  if (venues.length > 0) {
    ctx += "\n📍 CLUBS PARTENAIRES :\n";
    for (const v of venues) {
      const link = `${APP_BASE_URL}/club/${v.id}`;
      ctx += `- **${v.name}** (${v.city}${v.address ? ', ' + v.address : ''})`;
      if (v.instagram_url) ctx += ` — Instagram: ${v.instagram_url}`;
      ctx += `\n  Lien app : ${link}`;
      if (v.logo_url) ctx += `\n  Logo : ${v.logo_url}`;
      if (v.cover_url) ctx += `\n  Cover : ${v.cover_url}`;
      ctx += `\n`;
    }
  }

  // DJs
  if (djs.length > 0) {
    ctx += "\n🎧 DJs :\n";
    for (const dj of djs) {
      const venue = venues.find((v) => v.id === dj.venue_id);
      const djName = dj.stage_name || `${dj.first_name} ${dj.last_name}`;
      const link = dj.slug ? `${APP_BASE_URL}/dj/${dj.slug}` : null;
      ctx += `- **${djName}**`;
      if (venue) ctx += ` (${venue.name})`;
      if (dj.music_genres?.length) ctx += ` — ${dj.music_genres.join(', ')}`;
      if (link) ctx += `\n  Lien : ${link}`;
      if (dj.profile_image_url) ctx += `\n  Photo : ${dj.profile_image_url}`;
      if (dj.instagram_url) ctx += ` — Insta: ${dj.instagram_url}`;
      ctx += `\n`;
    }
  }

  // Events with ticket rounds, posters, links
  if (events.length > 0) {
    // Couverture explicite : le modèle doit savoir combien de soirées existent et
    // dans quelles villes, sinon il conclut trop vite qu'une ville est vide.
    const byCity: Record<string, number> = {};
    for (const e of events) {
      const v = venues.find((vv) => vv.id === e.venue_id);
      const c = v?.city || e.location_city || 'ville non précisée';
      byCity[c] = (byCity[c] || 0) + 1;
    }
    const cityLine = Object.entries(byCity)
      .sort((a, b) => b[1] - a[1])
      .map(([c, n]) => `${c} (${n})`)
      .join(', ');
    ctx += `\n🎉 PROCHAINS ÉVÉNEMENTS — ${events.length} soirée(s) : ${cityLine}.\n`;
    ctx += `C'est le catalogue COMPLET des soirées Yuno à venir. Une ville qui apparaît ici a des soirées : ne dis jamais le contraire.\n`;
    // Tag events happening today (Paris timezone)
    const nowLocal = new Date(new Date().toLocaleString('en-US', { timeZone: tz }));
    const todayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;

    for (const e of events) {
      const venue = venues.find((v) => v.id === e.venue_id);
      const org = e.organizer_user_id
        ? organizers.find((o) => o.user_id === e.organizer_user_id)
        : null;
      // Sans club, le lieu de la soirée est porté par l'event lui-même.
      const venueName = venue?.name || e.location_name || org?.display_name || 'Lieu à confirmer';
      const city = venue?.city || e.location_city || '';
      // Lien canonique /events/:host/:slug — host = slug d'orga si organizer-led,
      // sinon venue_id (même règle que la RPC event_host_slug).
      const host = e.organizer_user_id ? org?.slug : e.venue_id;
      const eventLink = e.slug && host
        ? `${APP_BASE_URL}/events/${host}/${e.slug}`
        : `${APP_BASE_URL}/event/${e.id}`;
      
      const startLocal = new Date(new Date(e.start_at).toLocaleString('en-US', { timeZone: tz }));
      const startDateStr = `${startLocal.getFullYear()}-${String(startLocal.getMonth() + 1).padStart(2, '0')}-${String(startLocal.getDate()).padStart(2, '0')}`;
      const isTonight = startDateStr === todayStr;
      const isLive = new Date(e.start_at) <= new Date() && new Date(e.end_at) > new Date();
      
      let tag = '';
      if (isLive) tag = ' 🔴 EN COURS';
      else if (isTonight) tag = ' ⭐ CE SOIR';

      // Format en champs, volontairement SANS gras ni puces : quand ces notes
      // ressemblaient à du Markdown prêt à servir, le modèle les recopiait
      // telles quelles au-dessus de la carte, qui redisait déjà tout.
      ctx += `\n${'-'.repeat(52)}`;
      ctx += `\ntitre= ${e.title}${tag}`;
      ctx += `\nlieu= ${venueName}${city ? ` (${city})` : ''}`;
      ctx += `\nquand= ${formatDateTz(e.start_at, tz)} -> ${formatDateTz(e.end_at, tz)}`;
      const genres = Array.isArray(e.music_genres) && e.music_genres.length
        ? e.music_genres.join(', ')
        : e.music_genre;
      if (genres) ctx += `\ngenre= ${genres}`;
      if (!venue && org) ctx += `\norganisateur= ${org.display_name} (soirée sans club partenaire)`;
      if (!venue && e.location_address) ctx += `\nadresse= ${e.location_address}`;
      // Le jeton REMPLACE le lien et l'affiche : les laisser ici poussait le
      // modèle à écrire « [Nom](lien) » et « ![](poster) » à côté de la carte.
      ctx += cards
        ? `\nCARTE= [[event:${e.id}]]  (ouvre ${eventLink})`
        : `\nlien= ${eventLink}${e.poster_url ? `\naffiche= ${e.poster_url}` : ''}`;

      // Ticket rounds
      const rounds = ticketRounds.filter((r) => r.event_id === e.id);
      if (rounds.length > 0) {
        const roundTexts = rounds.map((r) => {
          const remaining = r.max_tickets - r.tickets_sold;
          let txt = `${r.name} **${r.price}€**`;
          if (remaining <= 0) txt += ' (COMPLET)';
          else if (remaining <= Math.ceil(r.max_tickets * 0.2)) txt += ` (🔥 dernières places, reste ${remaining})`;
          else txt += ` (${remaining} places)`;
          if (r.description) txt += ` — « ${r.description.replace(/\s+/g, ' ').trim()} »`;
          return txt;
        });
        ctx += `\nbillets= ${roundTexts.join(' | ')}`;
      } else if (e.ticketing_enabled === false) {
        ctx += `\nbillets= aucune billetterie en ligne (entrée par la guest list, les tables VIP, ou sur place)`;
      }

      // DJs playing at this event
      const eventDjSets = djSets.filter((ds) => ds.event_id === e.id);
      if (eventDjSets.length > 0) {
        const djNames = eventDjSets.map((ds) => {
          const dj = djs.find((d) => d.id === ds.dj_id);
          return dj ? (dj.stage_name || dj.first_name) : null;
        }).filter(Boolean);
        if (djNames.length > 0) ctx += `\nline-up= ${djNames.join(', ')}`;
      }

      // Guest list
      const gl = guestLists.find((g) => g.event_id === e.id);
      if (gl) {
        ctx += `\nguest-list= entrée gratuite avant ${String(gl.free_before_time).slice(0, 5)}`;
        if (gl.includes_drink) ctx += ' + boisson offerte';
        if (gl.quota) ctx += ` (places limitées)`;
      }
      ctx += `\n`;
    }
  }

  // Drinks grouped by venue with images — pilier boissons en pause : jamais injecté.
  if (DRINKS_PILLAR_LIVE && drinks.length > 0) {
    ctx += "\n🍸 CARTE DES BOISSONS :\n";
    const byVenue: Record<string, DrinkRow[]> = {};
    for (const d of drinks) {
      if (!byVenue[d.venue_id]) byVenue[d.venue_id] = [];
      byVenue[d.venue_id].push(d);
    }
    for (const [venueId, venueDrinks] of Object.entries(byVenue)) {
      const venue = venues.find((v) => v.id === venueId);
      const venueName = venue?.name || venueId;
      ctx += `\n### ${venueName}\n`;

      const byCollection: Record<string, DrinkRow[]> = {};
      for (const d of venueDrinks) {
        const col = d.collection || 'autre';
        if (!byCollection[col]) byCollection[col] = [];
        byCollection[col].push(d);
      }
      const collectionLabels: Record<string, string> = { drink: '🍺 Boissons', shot: '🥃 Shots', soft: '🥤 Softs' };
      for (const [col, items] of Object.entries(byCollection)) {
        ctx += `${collectionLabels[col] || col} :\n`;
        for (const d of items) {
          ctx += `- ${d.name} — **${d.price}€**`;
          if (d.promo_price) ctx += ` ~~${d.price}€~~ **${d.promo_price}€ promo**`;
          if (d.img_url) ctx += ` (image: ${d.img_url})`;
          ctx += `\n`;
        }
      }
    }
  }

  // VIP table packs
  if (tablePacks.length > 0) {
    ctx += "\n🍾 TABLES VIP :\n";
    // Une formule appartient soit à un club, soit à UNE soirée précise
    // (soirée d'organisateur sans club) : deux regroupements, pas un.
    const groups: Record<string, TablePackRow[]> = {};
    for (const tp of tablePacks) {
      const key = tp.event_id ? `event:${tp.event_id}` : `venue:${tp.venue_id}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(tp);
    }
    for (const [key, packs] of Object.entries(groups)) {
      let label = key.slice(key.indexOf(':') + 1);
      if (key.startsWith('event:')) {
        const ev = events.find((e) => e.id === key.slice(6));
        label = ev ? `Soirée "${ev.title}"` : 'Soirée';
      } else {
        label = venues.find((v) => v.id === key.slice(6))?.name || label;
      }
      ctx += `### ${label}\n`;
      for (const p of packs) {
        ctx += `- **${p.name}** : ${p.base_price}€, ${p.base_capacity} pers.`;
        if ((p.minimum_spend ?? 0) > 0) ctx += `, minimum conso **${p.minimum_spend}€**`;
        if (p.payment_mode === 'on_site') ctx += ` — réservation SANS paiement en ligne (tout se règle sur place)`;
        ctx += `\n`;
      }
    }
  }

  // User personal stats
  if (userStats) {
    ctx += "\n👤 PROFIL DE L'UTILISATEUR :\n";
    ctx += DRINKS_PILLAR_LIVE
      ? `- **${userStats.nights_attended || 0}** soirées, **${userStats.drinks_ordered || 0}** boissons commandées\n`
      : `- **${userStats.nights_attended || 0}** soirées\n`;
    if (userStats.favorite_club_name) {
      const favLink = userStats.favorite_club_id ? `${APP_BASE_URL}/club/${userStats.favorite_club_id}` : null;
      ctx += `- Club préféré : **${userStats.favorite_club_name}**${favLink ? ` — [Voir le club](${favLink})` : ''}\n`;
    }
    if (DRINKS_PILLAR_LIVE && userStats.favorite_drink) ctx += `- Boisson préférée : **${userStats.favorite_drink}**\n`;
    if (userStats.next_event_title) {
      const nextLink = userStats.next_event_id && userStats.next_event_venue_id ? `${APP_BASE_URL}/club/${userStats.next_event_venue_id}/event/${userStats.next_event_id}` : null;
      ctx += `- 🎟️ Prochain event : **"${userStats.next_event_title}"** le ${formatDateTz(userStats.next_event_date, tz)}${nextLink ? ` — [Voir l'event](${nextLink})` : ''}\n`;
    }
    if (userStats.last_event_title) ctx += `- Dernier event : "${userStats.last_event_title}"\n`;
    if ((userStats.total_spent ?? 0) > 0) ctx += `- Total dépensé : **${userStats.total_spent}€**\n`;
  }

  // Loyalty
  if (loyalty.length > 0) {
    ctx += "\n🏆 FIDÉLITÉ :\n";
    for (const l of loyalty) {
      const venue = venues.find((v) => v.id === l.venue_id);
      const tierLabel = (l.tier || 'bronze').charAt(0).toUpperCase() + (l.tier || 'bronze').slice(1);
      ctx += `- **${venue?.name || l.venue_id}** : ${tierLabel} (**${l.current_balance || 0}** points)\n`;
    }
  }

  // Navigation links
  ctx += `\n🔗 LIENS UTILES :\n`;
  ctx += `- Explorer les soirées : ${APP_BASE_URL}/explore\n`;
  ctx += `- Carte des clubs : ${APP_BASE_URL}/map\n`;
  ctx += `- Mes commandes : ${APP_BASE_URL}/my-orders\n`;
  ctx += `- Mon profil : ${APP_BASE_URL}/profile\n`;
  ctx += `- Mes favoris : ${APP_BASE_URL}/favorites\n`;

  return ctx;
}

const EMBEDDING_MODEL = "text-embedding-3-small";

/**
 * Repêchage sémantique de la recherche Explore : la requête de l'utilisateur est
 * embeddée puis comparée aux embeddings d'events (RPC search_events_semantic, qui
 * ne rend que des soirées publiques à venir). On rend des IDs classés — le front
 * charge les cartes lui-même avec ses règles d'affichage habituelles.
 */
async function handleSemanticSearch(
  query: string,
  supabaseAuth: SupabaseClient,
  openaiKey: string,
  corsHeaders: Record<string, string>,
  usage: { supabase: SupabaseClient; base: AiUsageEvent; startedAt: number },
): Promise<Response> {
  const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };
  const q = query.trim().slice(0, 200);
  if (q.length < 3) {
    return new Response(JSON.stringify({ results: [] }), { headers: jsonHeaders });
  }
  const track = (extra: Partial<AiUsageEvent>) => logAiUsage(usage.supabase, {
    ...usage.base, model: EMBEDDING_MODEL, promptPreview: q, promptChars: q.length,
    latencyMs: Date.now() - usage.startedAt, ...extra,
  });

  const embRes = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: q }),
    // Timeout : un OpenAI qui traîne ne doit pas suspendre la fonction.
    signal: AbortSignal.timeout(10000),
  });
  if (!embRes.ok) {
    track({ status: embRes.status === 429 ? 'rate_limited' : 'error', error: `embeddings ${embRes.status}` });
    if (embRes.status === 429) {
      return new Response(JSON.stringify({ error: "Rate limited" }), { status: 429, headers: jsonHeaders });
    }
    throw new Error(`Embeddings API error: ${embRes.status}`);
  }
  const embData = await embRes.json();
  track({ promptTokens: Number(embData?.usage?.prompt_tokens || 0), completionTokens: 0 });
  const vector = embData.data?.[0]?.embedding;
  if (!Array.isArray(vector)) {
    return new Response(JSON.stringify({ results: [] }), { headers: jsonHeaders });
  }

  // RPC appelée avec le JWT de l'utilisateur (elle exige auth.uid()).
  const { data, error } = await supabaseAuth.rpc("search_events_semantic", {
    p_embedding: JSON.stringify(vector),
    p_limit: 10,
  });
  if (error) {
    console.error("[SEMANTIC-SEARCH]", error.message);
    return new Response(JSON.stringify({ results: [] }), { headers: jsonHeaders });
  }

  return new Response(JSON.stringify({ results: data || [] }), { headers: jsonHeaders });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Authentication required" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await supabaseAuth.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid authentication" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");

    // Suivi de consommation IA (super admin) : tout ce qu'on sait déjà de
    // l'appel, complété à la fin par les tokens et la latence.
    const startedAt = Date.now();
    const usageClient = createClient(supabaseUrl, supabaseServiceKey);
    const usageBase: AiUsageEvent = {
      assistant: 'client',
      model: OPENAI_MODEL,
      userId: user.id,
      userEmail: user.email ?? null,
      language: (req.headers.get("accept-language") || "").split(",")[0].slice(0, 2).toLowerCase() || null,
    };

    // ── Action hors chat : repêchage sémantique de la recherche Explore ──
    // Quand la recherche par mots-clés ne trouve rien, on cherche par le SENS.
    // Authentifiée (même porte que le chat) : pas d'endpoint d'embedding ouvert
    // à l'anonyme, qui serait un vecteur d'abus de coût.
    if (body?.action === "semantic_search") {
      return await handleSemanticSearch(String(body.query || ""), supabaseAuth, OPENAI_API_KEY, corsHeaders,
        { supabase: usageClient, base: { ...usageBase, assistant: 'client_search' }, startedAt });
    }

    const { messages, timezone } = body;
    const tz = timezone || 'Europe/Paris';
    // Le client annonce ce qu'il sait rendre. Absent = bundle antérieur aux
    // cartes : il ne doit JAMAIS recevoir de jeton, il l'afficherait tel quel.
    const supportsCards = Number(body?.clientCaps?.eventCards) >= 1;

    // Borne le coût OpenAI + neutralise l'injection de rôle depuis le client :
    // on ne garde que les tours user/assistant (tout 'system' envoyé par le
    // client est jeté), au plus les 20 derniers, chacun tronqué à 4000 chars.
    const safeMessages = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-20)
      .map((m) => ({ role: m.role, content: (m.content as string).slice(0, 4000) }));

    // Fetch real data in parallel using service role
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const now = new Date().toISOString();

    // ── Vague 1 : ce qui ne dépend d'aucun id ──
    const [venuesRes, eventsRes, drinksRes, djsRes, userStatsRes, profileRes, loyaltyRes, affEventsRes] = await Promise.all([
      supabase.from("venues").select("id, name, city, address, instagram_url, logo_url, cover_url")
        .eq("is_hidden", false)
        .limit(50),
      supabase.from("events")
        .select("id, venue_id, title, slug, start_at, end_at, music_genre, music_genres, ticketing_enabled, tables_enabled, poster_url, organizer_user_id, location_name, location_city, location_address")
        .gte("end_at", now)
        .eq("is_active", true)
        // Miroir des filtres publics de Explore.tsx — ne jamais exposer les events privés/secrets
        .eq("visibility", "public")
        .eq("is_discoverable", true)
        .order("start_at")
        .limit(20),
      // Pilier boissons en pause : la carte n'est pas lue (promesse résolue vide).
      DRINKS_PILLAR_LIVE
        ? supabase.from("drinks")
          .select("id, venue_id, name, price, promo_price, collection, img_url")
          .eq("active", true)
          .order("position")
          .limit(100)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("djs")
        .select("id, venue_id, first_name, last_name, stage_name, slug, music_genres, profile_image_url, instagram_url, is_active")
        .eq("is_active", true)
        .limit(50),
      supabase.rpc("get_user_nightlife_stats", { p_user_id: user.id }),
      supabase.from("profiles").select("first_name").eq("id", user.id).maybeSingle(),
      supabase.from("customer_loyalty")
        .select("venue_id, tier, current_balance, total_points_earned")
        .eq("user_id", user.id),
      // Soirées partenaires (agences affiliées) : visibles sur la marketplace,
      // billets vendus sur la billetterie du club via redirection trackée.
      supabase.from("affiliate_events")
        .select("id, name, slug, event_date, start_time, price_from, is_free, is_sold_out, genres, dj_names, flyer_url, external_ticket_url, affiliate_venues(name, city, neighborhood)")
        .in("status", ["published", "featured"])
        .gte("event_date", now.split("T")[0])
        .order("event_date")
        .limit(20),
    ]);

    // ── Vague 2 : borner aux soirées réellement chargées ──
    // Une requête « toute la table » plafonnée arrivait tronquée (120 guest lists,
    // 220 rounds) : les tarifs et l'entrée gratuite d'une soirée à venir pouvaient
    // manquer sans le moindre signe. On ne demande que ce qui s'y rattache.
    const upcomingEvents: EventRow[] = eventsRes.data || [];
    const eventIds = upcomingEvents.map((e) => e.id);
    const venueIds = ((venuesRes.data || []) as VenueRow[]).map((v) => v.id);
    const organizerUserIds = Array.from(new Set(
      upcomingEvents.map((e) => e.organizer_user_id).filter(Boolean),
    )) as string[];

    const empty = { data: [] as never[] };
    const [ticketRoundsRes, guestListsRes, djSetsRes, eventPacksRes, venuePacksRes, organizersRes] = await Promise.all([
      eventIds.length
        ? supabase.from("ticket_rounds")
            .select("id, event_id, name, description, price, max_tickets, tickets_sold, is_active, position, hidden, group_hidden, visible_from, sale_starts_at, sale_ends_at")
            .in("event_id", eventIds).eq("is_active", true).order("position")
        : empty,
      eventIds.length
        ? supabase.from("guest_lists")
            .select("id, event_id, venue_id, free_before_time, includes_drink, is_active, quota")
            .in("event_id", eventIds).eq("is_active", true)
        : empty,
      eventIds.length
        ? supabase.from("dj_sets")
            .select("id, dj_id, event_id, start_time, end_time, music_genre")
            .in("event_id", eventIds)
        : empty,
      // Formules d'une soirée d'organisateur sans club : event-scopées.
      eventIds.length
        ? supabase.from("table_packs")
            .select("id, venue_id, event_id, name, base_price, base_capacity, minimum_spend, payment_mode")
            .in("event_id", eventIds).eq("is_active", true)
        : empty,
      venueIds.length
        ? supabase.from("table_packs")
            .select("id, venue_id, event_id, name, base_price, base_capacity, minimum_spend, payment_mode")
            .in("venue_id", venueIds).is("event_id", null).eq("is_active", true)
        : empty,
      // Organisateurs : leur nom porte la soirée sans club, leur slug construit
      // le lien canonique /events/:host/:slug.
      organizerUserIds.length
        ? supabase.from("organizer_profiles")
            .select("user_id, display_name, slug")
            .in("user_id", organizerUserIds)
        : empty,
    ]);

    const tablePacks = [...(eventPacksRes.data || []), ...(venuePacksRes.data || [])];

    const realDataContext = buildRealDataContext(
      venuesRes.data || [],
      eventsRes.data || [],
      // Billetterie libre : seuls les billets en vente MAINTENANT (même règle que le checkout).
      (ticketRoundsRes.data || []).filter((r) => rowPhase(r) === "on_sale"),
      drinksRes.data || [],
      tablePacks,
      guestListsRes.data || [],
      djsRes.data || [],
      djSetsRes.data || [],
      userStatsRes.data?.[0] || null,
      loyaltyRes.data || [],
      organizersRes.data || [],
      tz,
      supportsCards,
    );

    const firstName = (profileRes?.data as { first_name?: string } | null)?.first_name?.trim();
    const whoContext = firstName
      ? `\n\n👋 Ton interlocuteur s'appelle **${firstName}**. Utilise son prénom avec parcimonie, comme un pote le ferait.\n`
      : '';

    const currentDateTime = `\n\n⏰ DATE ET HEURE ACTUELLES (fuseau ${tz}) : ${getNowTz(tz)}\nUtilise cette info pour déterminer ce qui se passe "ce soir", "demain", "ce week-end". Un événement qui commence CE SOIR est bien un événement de ce soir, même si son start_at est dans quelques heures.\n`;

    // Soirées partenaires : elles font partie du catalogue au même titre que
    // les soirées natives, mais le billet s'achète sur la billetterie du club
    // (redirection depuis la page Yuno).
    let affiliateContext = "";
    const affEvents = affEventsRes?.data || [];
    if (affEvents.length > 0) {
      affiliateContext = "\n🌆 SOIRÉES PARTENAIRES (billets via la billetterie officielle du club, redirection depuis Yuno) :\n";
      for (const e of affEvents) {
        const v = Array.isArray(e.affiliate_venues) ? e.affiliate_venues[0] : e.affiliate_venues;
        affiliateContext += `${'-'.repeat(52)}`;
        affiliateContext += `\ntitre= ${e.name}`;
        if (v) affiliateContext += `\nlieu= ${v.name} (${v.city}${v.neighborhood ? ', ' + v.neighborhood : ''})`;
        affiliateContext += `\nquand= ${e.event_date}${e.start_time ? ' ' + e.start_time : ''}`;
        if (e.is_sold_out) affiliateContext += `\nbillets= COMPLET`;
        else if (e.is_free) affiliateContext += `\nbillets= gratuit`;
        else if (e.price_from != null) affiliateContext += `\nbillets= dès ${e.price_from}€`;
        if (Array.isArray(e.genres) && e.genres.length) affiliateContext += `\ngenre= ${e.genres.join(', ')}`;
        affiliateContext += supportsCards
          ? `\nCARTE= [[event:${e.id}]]  (ouvre ${APP_BASE_URL}/affiliate-event/${e.slug})`
          : `\nlien= ${APP_BASE_URL}/affiliate-event/${e.slug}${e.flyer_url ? `\naffiche= ${e.flyer_url}` : ''}`;
        if (!e.external_ticket_url) affiliateContext += `\nnote= pas de billetterie en ligne, entrée sur place`;
        affiliateContext += `\n`;
      }
      affiliateContext += supportsCards
        ? "Ces soirées se collent EXACTEMENT comme les soirées Yuno : le jeton [[event:<id>]] seul sur sa ligne, jamais une liste à puces, jamais un lien à la place de la carte. Depuis la carte, l'utilisateur voit le bouton billets qui redirige vers la billetterie officielle du club (Fourvenues, Shotgun…). Pas de Mode Live ni de commande de boissons Yuno dans ces clubs.\n"
        : "Pour ces soirées : donne le lien de la page Yuno et son affiche. L'utilisateur y verra le bouton billets qui redirige vers la billetterie officielle du club (Fourvenues, Shotgun…). Pas de Mode Live ni de commande de boissons Yuno dans ces clubs.\n";
    }

    // Rappel final : c'est la dernière chose que le modèle lit avant la question,
    // et c'est la consigne qu'il lâche en premier quand il propose PLUSIEURS
    // soirées (il retombe alors dans la liste à puces qui redit la carte).
    const cardReminder = !supportsCards ? '' : `
═══ RAPPEL FINAL — LE PLUS IMPORTANT ═══
Une soirée = son jeton [[event:<id>]], SEUL sur sa ligne. Rien d'autre.
INTERDIT : une liste à puces qui décrit une soirée (date / lieu / genre / prix) — la carte l'affiche déjà.
INTERDIT : écrire "CARTE=", un lien ou une image pour une soirée. INTERDIT d'inventer une URL.
Une soirée citée SANS son jeton est une réponse ratée : le client ne peut pas cliquer.
Plusieurs soirées : une phrase d'intro, puis les jetons à la suite, puis ton commentaire. Pas de puces entre eux.
Ville sans soirée : tu ne t'arrêtes JAMAIS à « il n'y a rien ». Tu donnes, dans la MÊME réponse, les cartes des soirées qui existent ailleurs, en nommant leur ville. « Tu veux que je regarde ailleurs ? » est une réponse ratée : tu as déjà les soirées sous les yeux, donne-les.
Un lien s'écrit toujours [en Markdown](url), jamais en URL nue au milieu d'une phrase.
`;

    const systemPrompt =
      BASE_SYSTEM_PROMPT.replace('{{FORMAT_BLOCK}}', supportsCards ? FORMAT_WITH_CARDS : FORMAT_LEGACY) +
      CLIENT_KNOWLEDGE_BASE + whoContext + currentDateTime + realDataContext + affiliateContext + cardReminder;

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          ...safeMessages,
        ],
        max_tokens: 800,
        stream: true,
        // Le dernier chunk porte le décompte de tokens (choices vide) : le
        // front l'ignore, le suivi de consommation le lit.
        stream_options: { include_usage: true },
      }),
    });

    const chatUsage: AiUsageEvent = {
      ...usageBase,
      turnCount: safeMessages.length,
      promptChars: systemPrompt.length + messagesChars(safeMessages),
      promptPreview: lastUserPrompt(safeMessages),
    };

    if (!response.ok) {
      logAiUsage(usageClient, {
        ...chatUsage,
        status: response.status === 429 ? 'rate_limited' : response.status === 402 ? 'unavailable' : 'error',
        error: `openai ${response.status}`,
        latencyMs: Date.now() - startedAt,
      });
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Trop de requêtes, réessaie dans quelques instants." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Service temporairement indisponible." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      return new Response(JSON.stringify({ error: "Erreur du service AI" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(trackOpenAiStream(response.body, usageClient, chatUsage, { startedAt }), {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("yuno-assistant error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
