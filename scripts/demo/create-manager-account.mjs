#!/usr/bin/env node
// Compte démo MANAGER du club démo (décision D-I3, déléguée par Paul le 10/12) : manager@womber.fr.
//
// Rôle `manager` du club `womber`, permissions « tables » (Réservations, Plan, Tables et tarifs, carte) et
// « service VIP » (Ce soir), SANS finance ni analytique (il ne voit aucun montant), jamais admin.
// Sert à vérifier la Console Manager de la refonte VIP et à la montrer.
//
//   node scripts/demo/create-manager-account.mjs            # crée / répare (rejouable)
//   node scripts/demo/create-manager-account.mjs --service  # variante « Service VIP seul » (D-I6), à remettre après
//
// Idempotent : un compte déjà là n'est pas recréé, ses accès sont REPOSÉS (toute autre permission remise à faux).
// Pas de mot de passe connu : le pilote (drive.mjs) ouvre la session par lien magique (mintSession). La bascule
// DemoSwitcher (edge demo-login) exige le mot de passe démo partagé : à poser par Paul s'il veut la bascule en un clic.
import crypto from 'node:crypto';
import { adminFetch, adminListUsers, rest, invalidateScope, DEMO_VENUE_ID } from './lib.mjs';

const EMAIL = 'manager@womber.fr';
const serviceOnly = process.argv.includes('--service');

const users = await adminListUsers();
let manager = users.find((u) => (u.email || '').toLowerCase() === EMAIL);
if (!manager) {
  const res = await adminFetch('admin/users', {
    method: 'POST',
    body: JSON.stringify({
      email: EMAIL,
      email_confirm: true,
      password: `Yuno-${crypto.randomBytes(18).toString('base64url')}`,
      user_metadata: { first_name: 'Maxime', last_name: 'Manager' },
    }),
  });
  if (!res.ok) {
    console.error(`création refusée : ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
    process.exit(1);
  }
  manager = res.body;
  console.log(`créé : ${EMAIL} → ${manager.id}`);
} else {
  console.log(`déjà là : ${EMAIL} → ${manager.id}`);
}
invalidateScope();

// Profil : prénom affiché dans le fil « Ce soir ».
await rest.patch(`profiles?id=eq.${manager.id}`, { first_name: 'Maxime', last_name: 'Manager' })
  .catch((err) => console.log(`profil : non modifié (${String(err.message).slice(0, 160)})`));

// Rôle manager (jamais admin).
const roles = await rest.get(`user_roles?select=role&user_id=eq.${manager.id}`);
if (!roles.some((r) => r.role === 'manager')) {
  await rest.post('user_roles', { user_id: manager.id, role: 'manager' });
  console.log('rôle manager ajouté');
}
if (roles.some((r) => r.role === 'admin' || r.role === 'owner')) {
  console.error('ATTENTION : ce compte porte un rôle admin / owner — à retirer à la main, refus de continuer.');
  process.exit(1);
}

// Permissions : tables + service VIP (ou service VIP seul), tout le reste à faux.
const perms = {
  can_manage_events: false, can_manage_menu: false, can_manage_staff: false, can_manage_promoters: false,
  can_manage_djs: false, can_manage_tables: !serviceOnly, can_manage_tickets: false, can_view_analytics: false,
  can_view_orders: false, can_view_finance: false, can_view_customers: false, can_manage_loyalty: false,
  can_manage_upsell: false, can_manage_guest_list: false, can_manage_invoices: false, can_manage_venue: false,
  can_manage_refunds: false, can_manage_crm: false, can_view_hype: false, can_manage_scarcity: false,
  can_manage_organizations: false, can_view_live: false, can_manage_vip_service: true,
};
const mp = await rest.get(`manager_permissions?select=id&user_id=eq.${manager.id}&venue_id=eq.${DEMO_VENUE_ID}`);
if (mp.length === 0) {
  await rest.post('manager_permissions', { user_id: manager.id, venue_id: DEMO_VENUE_ID, ...perms });
  console.log(`club ${DEMO_VENUE_ID} : manager ajouté`);
} else {
  await rest.patch(`manager_permissions?id=eq.${mp[0].id}&venue_id=eq.${DEMO_VENUE_ID}`, perms);
  console.log(`club ${DEMO_VENUE_ID} : permissions reposées`);
}
console.log(serviceOnly ? 'permissions : service VIP SEUL (D-I6)' : 'permissions : tables + service VIP, sans finance ni analytique');
