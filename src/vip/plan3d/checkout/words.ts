/**
 * Mots de « Vos infos » de la réservation en 3D (lot B), triplets [EN, FR, ES]. Le français vient de la maquette
 * validée (écran `c6`) ; ce qui y manque est marqué « proposé » et listé au journal (`journal/infos.md`). Fichier à
 * part pour ne pas toucher au module `res3d` du lot client pendant que les deux lots avancent ; à fusionner dans
 * `vip/modules/res3d.ts` au lot d'assemblage si la directrice le préfère.
 */
type Triple = readonly [en: string, fr: string, es: string];

export const TABLE3D_WORDS = {
  back: ['Back', 'Retour', 'Volver'],
  table: ['Table {n}', 'Table {n}', 'Mesa {n}'],
  personOne: ['person', 'personne', 'persona'],
  personMany: ['people', 'personnes', 'personas'],
  change: ['Change', 'Changer', 'Cambiar'],
  changeTable: ['Change table', 'Changer de table', 'Cambiar de mesa'],
  posterAlt: ['Event poster', 'Affiche de la soirée', 'Cartel de la fiesta'],
  minimum: ['Minimum spend', 'Minimum en consommation', 'Consumo mínimo'],
  // proposé (E5)
  extra: ['Extra guests · {n}', 'Personnes en plus · {n}', 'Personas extra · {n}'],
  // proposé
  discount: ['Code {code}', 'Code {code}', 'Código {code}'],
  fee: ['Service fee', 'Frais de service', 'Gastos de servicio'],
  total: ['Total', 'Total', 'Total'],
  perPerson: ["You're {n} · {amount} per person", 'Vous êtes {n} · {amount} par personne', 'Sois {n} · {amount} por persona'],
  deposit: ['Deposit online', 'Acompte en ligne', 'Depósito online'],
  // proposé : table payée en entier en ligne (formule sans acompte)
  paidOnline: ['Paid online', 'Payé en ligne', 'Pagado online'],
  atClub: ['At the club, on the night', 'Au club, le soir même', 'En el club, esa misma noche'],
  // proposé : formule « réglé sur place »
  onSite: [
    'Nothing to pay online: everything is settled at the club, on the night.',
    'Rien à payer en ligne : tout se règle au club, le soir même.',
    'Nada que pagar online: todo se paga en el club, esa misma noche.',
  ],
  // proposé
  arrival: ['Arrive before {time}', 'Arrivée avant {time}', 'Llegada antes de las {time}'],
  // proposé (Q2 : gardés, repliés)
  more: ['Promo code, note for the club', 'Code promo, remarque pour le club', 'Código promocional, nota para el club'],
  infos: ['Your details', 'Vos infos', 'Tus datos'],
  haveAccount: ['Already have an account?', 'Déjà un compte ?', '¿Ya tienes cuenta?'],
  logIn: ['Log in', 'Se connecter', 'Iniciar sesión'],
  // proposé : « Connectée · Lucie » de la maquette, sans accord de genre
  connected: ['Logged in · {name}', 'Connecté · {name}', 'Conectado · {name}'],
  cta: ['Continue to payment', 'Continuer vers le paiement', 'Continuar al pago'],
  // proposé : formule réglée sur place (rien ne part chez Stripe)
  ctaOnSite: ['Confirm my table', 'Confirmer ma table', 'Confirmar mi mesa'],
  // Champs : libellés de la maquette (c6)
  firstName: ['First name', 'Prénom', 'Nombre'],
  lastName: ['Last name', 'Nom', 'Apellido'],
  email: ['Email', 'E-mail', 'E-mail'],
  phone: ['Phone · to reach you on the night', 'Téléphone · pour vous joindre le soir même', 'Teléfono · para avisarte esa noche'],
  birth: ['Date of birth · 18 or over', 'Date de naissance · 18 ans ou plus', 'Fecha de nacimiento · 18 años o más'],
  firstNamePh: ['Lucy', 'Lucie', 'Lucía'],
  lastNamePh: ['Fernandez', 'Fernandez', 'Fernández'],
  emailPh: ['lucy@email.com', 'lucie@email.com', 'lucia@email.com'],
  dayPh: ['DD', 'JJ', 'DD'],
  monthPh: ['MM', 'MM', 'MM'],
  yearPh: ['YYYY', 'AAAA', 'AAAA'],
  day: ['Day', 'Jour', 'Día'],
  month: ['Month', 'Mois', 'Mes'],
  year: ['Year', 'Année', 'Año'],
  // proposé : refus d'âge, et la correction d'adresse proposée
  underage: ['You must be 18 or over to book a table.', 'Il faut avoir 18 ans ou plus pour réserver une table.', 'Hay que tener 18 años o más para reservar una mesa.'],
  emailFix: ['Did you mean {email}?', 'Vouliez-vous dire {email} ?', '¿Querías decir {email}?'],
  emailFixYes: ['Fix', 'Corriger', 'Corregir'],
  // Case d'accord, jamais précochée (« d' » devant une voyelle en français : `optInText`)
  optIn: ["Get {name}'s upcoming events by email (optional)", 'Recevoir les prochaines soirées de {name} par e-mail (facultatif)', 'Recibir las próximas fiestas de {name} por e-mail (opcional)'],
  // Phrase sous le bouton : {terms} et {privacy} sont des liens
  termsBefore: ['By continuing, you confirm you are 18 or over and accept the ', 'En continuant, vous certifiez avoir 18 ans ou plus et acceptez les ', 'Al continuar, confirmas que tienes 18 años o más y aceptas las '],
  termsLink: ['terms of sale', 'conditions de vente', 'condiciones de venta'],
  termsAnd: [' and the ', ' et la ', ' y la '],
  privacyLink: ['privacy policy', 'politique de confidentialité', 'política de privacidad'],
  termsEnd: ['.', '.', '.'],
  // SPEC 2.2, point 6
  taken: ['Table {table} is already taken', 'La table {table} est déjà prise', 'La mesa {table} ya está reservada'],
} as const satisfies Record<string, Triple>;

export type Table3dWordKey = keyof typeof TABLE3D_WORDS;

const INDEX = { en: 0, fr: 1, es: 2 } as const;

/** Mot dans la langue choisie, `{clé}` remplacées. */
export function table3dWord(lang: string, key: Table3dWordKey, vars?: Record<string, string | number>): string {
  const i = INDEX[(lang in INDEX ? lang : 'en') as keyof typeof INDEX];
  let s: string = TABLE3D_WORDS[key][i];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Texte exact de la case d'accord (affiché ET gardé comme preuve) : « d'Amoris », « de Casanova ». */
export function optInText(lang: string, name: string): string {
  const n = name.trim();
  const s = table3dWord(lang, 'optIn', { name: n });
  return lang === 'fr' && /^[aeiouàâäéèêëîïôöùûüœæ]/i.test(n) ? s.replace(`de ${n}`, `d'${n}`) : s;
}
