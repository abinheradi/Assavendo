/**
 * Le suivi de commande est lu par des clients, pas par l'exploitant : un statut brut ou un
 * message du registraire qui fuit ici est un incident de confiance. Ces tests verrouillent
 * cette règle.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fulfillmentStatusLabel,
  orderStatusLabel,
  paymentStatusLabel,
  publicEventLabel,
  publicEvents,
} from '../lib/orders/labels.ts';

test('les statuts sont traduits dans les deux langues', () => {
  assert.equal(orderStatusLabel('paid', 'fr'), 'payée');
  assert.equal(orderStatusLabel('paid', 'en'), 'paid');
  assert.equal(paymentStatusLabel('partially_refunded', 'fr'), 'partiellement remboursé');
  assert.equal(fulfillmentStatusLabel('fulfilled', 'fr'), 'préparée');
});

test('un statut inconnu ne fuit jamais la valeur technique', () => {
  const label = orderStatusLabel('weird_internal_state', 'fr');
  assert.equal(label, 'en cours');
  assert.ok(!label.includes('weird'));
});

test('un statut absent rend un tiret, pas "undefined"', () => {
  assert.equal(orderStatusLabel(null, 'fr'), '—');
  assert.equal(orderStatusLabel(undefined, 'en'), '—');
});

test('seuls les événements publics sont montrés, sans message', () => {
  const events = [
    { type: 'created', message: 'internal', created_at: '2026-01-01T00:00:00Z' },
    { type: 'dna_debug', message: 'Error 10020: already renewed', created_at: '2026-01-02T00:00:00Z' },
    { type: 'paid', message: 'pi_3QAx internal', created_at: '2026-01-03T00:00:00Z' },
  ];
  const visible = publicEvents(events);
  assert.deepEqual(visible.map((e) => e.type), ['created', 'paid']);
  for (const event of visible) {
    assert.equal(Object.prototype.hasOwnProperty.call(event, 'message'), true);
    assert.ok(publicEventLabel(event.type, 'fr'));
  }
});

test('un type inconnu n’a pas de libellé : rien ne s’affiche', () => {
  assert.equal(publicEventLabel('dna_debug', 'fr'), null);
  assert.equal(publicEventLabel('dna_debug', 'en'), null);
});

test('tous les types publics ont un libellé FR et EN', () => {
  for (const type of ['created', 'paid', 'shipped', 'delivered', 'refunded', 'cancelled', 'domain_registered']) {
    assert.ok(publicEventLabel(type, 'fr'), type);
    assert.ok(publicEventLabel(type, 'en'), type);
  }
});
