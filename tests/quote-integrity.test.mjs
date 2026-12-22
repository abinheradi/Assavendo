/**
 * Le devis fixe le montant débité : sa signature est la seule chose qui distingue un devis
 * calculé par la boutique d'un devis fabriqué. On vérifie ici qu'elle tient, et qu'elle refuse
 * exactement ce qu'elle doit refuser.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.QUOTE_SIGNING_SECRET = 'test-signing-secret-0123456789';

const { signQuotePayload, verifyQuotePayload, canonicalJson } = await import('../lib/commerce/quote-integrity.ts');

function sample(overrides = {}) {
  return {
    lines: [
      { key: 'p1:base', productId: '11111111-1111-1111-1111-111111111111', quantity: 1, effectiveUnitPriceMinor: 1199, lineTotalMinor: 1199 },
    ],
    subtotalMinor: 1199,
    discountMinor: 0,
    shippingMinor: 0,
    taxMinor: 0,
    totalMinor: 1199,
    display: { subtotalMinor: 1199, discountMinor: 0, shippingMinor: 0, taxMinor: 0, totalMinor: 1199 },
    currency: 'USD',
    baseCurrency: 'USD',
    ...overrides,
  };
}

test('un devis signé par la boutique est accepté', () => {
  const signed = signQuotePayload(sample());
  assert.ok(signed.integrity && /^[0-9a-f]{64}$/.test(signed.integrity.sig));
  assert.deepEqual(verifyQuotePayload(signed), { ok: true });
});

test('changer un montant invalide la signature', () => {
  const signed = signQuotePayload(sample());
  const tampered = {
    ...signed,
    display: { ...signed.display, totalMinor: 1 },
  };
  assert.deepEqual(verifyQuotePayload(tampered), { ok: false, reason: 'invalid' });
});

test('changer une ligne invalide la signature', () => {
  const signed = signQuotePayload(sample());
  signed.lines[0].effectiveUnitPriceMinor = 1;
  assert.deepEqual(verifyQuotePayload(signed), { ok: false, reason: 'invalid' });
});

test('un devis sans signature est refusé (écriture directe en base)', () => {
  assert.deepEqual(verifyQuotePayload(sample()), { ok: false, reason: 'missing' });
  assert.deepEqual(verifyQuotePayload({ ...sample(), integrity: {} }), { ok: false, reason: 'invalid' });
  assert.deepEqual(verifyQuotePayload(null), { ok: false, reason: 'missing' });
});

test('l’ordre des clés ne change pas la signature', () => {
  const a = { b: 1, a: [1, 2, { d: 4, c: 3 }] };
  const b = { a: [1, 2, { c: 3, d: 4 }], b: 1 };
  assert.equal(canonicalJson(a), canonicalJson(b));
  const first = signQuotePayload(sample()).integrity.sig;
  const reordered = signQuotePayload(
    Object.fromEntries(Object.entries(sample()).reverse()),
  ).integrity.sig;
  assert.equal(first, reordered);
});

test('la signature survit à un aller-retour JSON (ce que fait la base)', () => {
  /* Le devis est écrit en JSONB puis relu : JSON.parse(JSON.stringify(...)) reproduit le même
     aller-retour (clés réordonnées par Postgres, valeurs numériques identiques). Si la
     signature ne survivait pas, chaque paiement serait refusé. */
  const signed = signQuotePayload(sample({ notes: undefined }));
  const roundTripped = JSON.parse(JSON.stringify(signed));
  assert.deepEqual(verifyQuotePayload(roundTripped), { ok: true });
});

test('un secret différent produit une signature différente, donc un refus', () => {
  const signed = signQuotePayload(sample());
  process.env.QUOTE_SIGNING_SECRET = 'another-secret';
  assert.deepEqual(verifyQuotePayload(signed), { ok: false, reason: 'invalid' });
  process.env.QUOTE_SIGNING_SECRET = 'test-signing-secret-0123456789';
});
