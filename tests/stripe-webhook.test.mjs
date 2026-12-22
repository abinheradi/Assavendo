/**
 * Deux endpoints Stripe live peuvent coexister le temps de la bascule. Chacun a son secret de
 * signature ; le code doit accepter l'un ou l'autre sans jamais accepter autre chose.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWebhookSecrets } from '../lib/commerce/stripe-webhook.ts';

test('un seul secret est accepté', () => {
  assert.deepEqual(parseWebhookSecrets('whsec_abc'), ['whsec_abc']);
});

test('plusieurs secrets séparés par une virgule', () => {
  assert.deepEqual(parseWebhookSecrets('whsec_abc, whsec_def'), ['whsec_abc', 'whsec_def']);
});

test('les vides, espaces et doublons sont ignorés', () => {
  assert.deepEqual(parseWebhookSecrets('  whsec_a ,, whsec_a ,  '), ['whsec_a']);
  assert.deepEqual(parseWebhookSecrets(''), []);
  assert.deepEqual(parseWebhookSecrets(null), []);
  assert.deepEqual(parseWebhookSecrets(undefined), []);
});
