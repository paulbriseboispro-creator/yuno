/**
 * Mots de « Vos infos » de la réservation en 3D (lot B), triplets [EN, FR, ES]. Le français vient de la maquette
 * validée (écran `c6`) ; ce qui y manque est marqué « proposé » et listé au journal (`journal/infos.md`). Fichier à
 * part pour ne pas toucher au module `res3d` du lot client pendant que les deux lots avancent ; à fusionner dans
 * `vip/modules/res3d.ts` au lot d'assemblage si la directrice le préfère.
 */
type Triple = readonly [en: string, fr: string, es: string];

export const TABLE3D_WORDS = {
  back: ['Back', 'Retour', 'Volver'],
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

