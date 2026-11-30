import { describe, expect, it } from 'vitest';
import { resolvePaymentSplit, type SplitInput } from '../../../supabase/functions/_shared/payment-split.ts';
import { checkPayoutReadiness } from '../../../supabase/functions/_shared/payout-readiness.ts';
import { clubEmailInviteRules, defaultHandles, simplePrincipalTerms, type MoneyTo } from '../collabInvite';

// Parcours v3 : « Qui reçoit l'argent ? ». Les règles posées à l'acceptation
// (même forme que `_collab_promote_principal` / `accept-club-collab-invitation`)
// doivent envoyer billets ET tables sur le compte Stripe de CETTE partie, en
// charge directe, et n'exiger que ce compte-là.

const rulesFor = (lead: 'organizer' | 'venue', moneyTo: MoneyTo) =>
  clubEmailInviteRules(simplePrincipalTerms({ lead, moneyTo, handles: defaultHandles(lead) }));

const eventOf = (lead: 'organizer' | 'venue', rules: Record<string, unknown>): SplitInput['event'] => (lead === 'organizer'
  ? { id: 'ev', venue_id: null, organizer_user_id: 'org', partner_venue_id: 'club', partner_organizer_id: null, event_mode: 'co_event', revenue_split_rules: rules }
  : { id: 'ev', venue_id: 'club', organizer_user_id: null, partner_venue_id: null, partner_organizer_id: 'org', event_mode: 'co_event', revenue_split_rules: rules });

const CASES: { lead: 'organizer' | 'venue'; moneyTo: MoneyTo; account: string; kind: 'venue' | 'organizer' }[] = [
  { lead: 'organizer', moneyTo: 'creator', account: 'acct_org', kind: 'organizer' },
  { lead: 'organizer', moneyTo: 'partner', account: 'acct_club', kind: 'venue' },
  { lead: 'venue', moneyTo: 'creator', account: 'acct_club', kind: 'venue' },
  { lead: 'venue', moneyTo: 'partner', account: 'acct_org', kind: 'organizer' },
];

describe('parcours v3 : l’argent va sur le bon compte Stripe', () => {
  for (const c of CASES) {
    for (const itemType of ['ticket', 'table'] as const) {
      it(`${c.lead === 'organizer' ? 'organisateur' : 'club'} crée, argent au ${c.moneyTo === 'creator' ? 'créateur' : 'partenaire'} : ${itemType} → ${c.account}`, () => {
        const split = resolvePaymentSplit({
          itemType, grossAmount: 50, event: eventOf(c.lead, rulesFor(c.lead, c.moneyTo)),
          venueStripeAccountId: 'acct_club', organizerStripeAccountId: 'acct_org',
        });
        expect(split.splitMode).toBe('direct');
        expect(split.primary.accountId).toBe(c.account);
        expect(split.primary.kind).toBe(c.kind);
        expect(split.secondary).toBeNull();
      });
    }
    it(`${c.lead} / ${c.moneyTo} : seul le compte qui encaisse est exigé`, () => {
      const other = c.kind === 'venue'
        ? { venueStripeAccountId: 'acct_club', venueChargesEnabled: true, organizerStripeAccountId: null, organizerChargesEnabled: false }
        : { venueStripeAccountId: null, venueChargesEnabled: false, organizerStripeAccountId: 'acct_org', organizerChargesEnabled: true };
      const r = checkPayoutReadiness({ itemType: 'ticket', event: eventOf(c.lead, rulesFor(c.lead, c.moneyTo)) }, other);
      expect('split' in r).toBe(true);
    });
    it(`${c.lead} / ${c.moneyTo} : sans le compte de l’encaisseur, la vente est refusée`, () => {
      const none = { venueStripeAccountId: null, venueChargesEnabled: false, organizerStripeAccountId: null, organizerChargesEnabled: false };
      const r = checkPayoutReadiness({ itemType: 'table', event: eventOf(c.lead, rulesFor(c.lead, c.moneyTo)) }, none);
      expect(r).toEqual({ missing: c.kind });
    });
  }
});
