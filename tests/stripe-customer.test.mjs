/**
 * Un identifiant de client Stripe n'existe que dans le mode où il a été créé.
 *
 * Le 21 décembre 2026, la bascule test → live a laissé en base un `cus_…` de test : le checkout
 * répondait « Le paiement sécurisé n'a pas pu démarrer » et le portail client refusait de
 * s'ouvrir, avec un message Stripe incompréhensible. On vérifie ici que l'absence est reconnue
 * — et qu'une panne réseau, elle, n'est pas prise pour une absence.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { isMissingStripeCustomer } from '../lib/commerce/stripe-customer.ts';

test('reconnaît un client absent par le code Stripe', () => {
  assert.equal(isMissingStripeCustomer({ code: 'resource_missing', message: 'No such customer' }), true);
});

test('reconnaît un client absent par le message, sans code', () => {
  assert.equal(isMissingStripeCustomer(new Error("[req_9XzTMeIU2Uk7sp] No such customer: 'cus_VqjSXG1ljNKpwb'")), true);
  assert.equal(isMissingStripeCustomer("No such customer: 'cus_x'"), true);
});

test('une panne n’est pas une absence : le client est conservé', () => {
  assert.equal(isMissingStripeCustomer(new Error('Request timed out')), false);
  assert.equal(isMissingStripeCustomer({ code: 'api_connection_error', message: 'socket hang up' }), false);
  assert.equal(isMissingStripeCustomer(null), false);
  assert.equal(isMissingStripeCustomer(undefined), false);
  assert.equal(isMissingStripeCustomer(new Error('Your card was declined.')), false);
});
