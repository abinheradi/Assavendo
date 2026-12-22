import test from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, rateLimit } from '../lib/rate-limit.ts';

test('la limite laisse passer max appels puis refuse', () => {
  const key = `t-${Math.random()}`;
  for (let i = 0; i < 3; i += 1) {
    assert.equal(rateLimit(key, { max: 3, windowMs: 60_000 }).ok, true);
  }
  const blocked = rateLimit(key, { max: 3, windowMs: 60_000 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds > 0);
});

test('la fenêtre se réinitialise', async () => {
  const key = `t-${Math.random()}`;
  assert.equal(rateLimit(key, { max: 1, windowMs: 30 }).ok, true);
  assert.equal(rateLimit(key, { max: 1, windowMs: 30 }).ok, false);
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(rateLimit(key, { max: 1, windowMs: 30 }).ok, true);
});

test('deux clés ne partagent pas le compteur', () => {
  assert.equal(rateLimit('a-key', { max: 1, windowMs: 60_000 }).ok, true);
  assert.equal(rateLimit('b-key', { max: 1, windowMs: 60_000 }).ok, true);
});

test('l’adresse cliente se lit derrière un proxy', () => {
  const request = new Request('https://www.assavendo.store/api/x', {
    headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
  });
  assert.equal(clientIp(request), '10.0.0.1');
  assert.equal(clientIp(new Request('https://www.assavendo.store/api/x')), 'unknown');
});

test('un en-tête forgé ne change pas l’adresse retenue', () => {
  /* Le client écrit « 1.2.3.4 » ; la plateforme ajoute la vraie adresse derrière. */
  const spoofed = new Request('https://www.assavendo.store/api/x', {
    headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.7' },
  });
  assert.equal(clientIp(spoofed), '198.51.100.7');

  /* L’en-tête de la plateforme fait foi, quel que soit ce que le client a envoyé. */
  const platform = new Request('https://www.assavendo.store/api/x', {
    headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.7', 'x-vercel-forwarded-for': '198.51.100.7' },
  });
  assert.equal(clientIp(platform), '198.51.100.7');

  /* `x-real-ip` reste prioritaire sur un XFF forgé. */
  const real = new Request('https://www.assavendo.store/api/x', {
    headers: { 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '198.51.100.9' },
  });
  assert.equal(clientIp(real), '198.51.100.9');
});
