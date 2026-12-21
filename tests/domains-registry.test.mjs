/**
 * Passerelle du registraire : ce qu'elle renvoie quand elle répond, et quand elle refuse.
 *
 * Ces tests existent à cause d'un incident réel : la vérification groupée tombait, la recherche
 * affichait « À vérifier » sur toutes les extensions et plus aucun bouton d'achat n'apparaissait.
 * Sans le motif d'échec, on ne pouvait pas distinguer « service endormi » de « nom déjà pris ».
 * On vérifie donc que le refus est conservé, jamais transformé en résultat inventé.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {
  bulkCheckDetailed,
  checkDomainDetailed,
  dnaGatewayConfigured,
} from '../lib/domains/dna.ts';

function startGateway(handler) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const { status, payload } = handler(req.url ?? '', body ? JSON.parse(body) : {});
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

test('vérification groupée : les statuts du registraire sont traduits, le premium est conservé', async () => {
  const { server, url } = await startGateway((path, body) => {
    if (path !== '/v1/domains/bulk-search') return { status: 404, payload: { error: 'not_found' } };
    return {
      status: 200,
      payload: {
        results: (body.domainNames ?? []).map((domainName) => ({
          domainName,
          tld: domainName.split('.').pop(),
          status: domainName.startsWith('pris') ? 'NOTAVAILABLE' : domainName.startsWith('premium') ? 'AVAILABLE' : 'AVAILABLE',
          isPremium: domainName.startsWith('premium'),
          isDocumentRequired: domainName.endsWith('.fr'),
        })),
      },
    };
  });
  process.env.DNA_GATEWAY_URL = url;
  process.env.DNA_GATEWAY_TOKEN = 'jeton-de-test';
  try {
    assert.equal(dnaGatewayConfigured(), true);
    const outcome = await bulkCheckDetailed(['libre.com', 'pris.com', 'premium.com', 'libre.fr']);
    assert.equal(outcome.error, null);
    assert.equal(outcome.results?.length, 4);
    const byName = new Map(outcome.results.map((row) => [row.domainName, row]));
    assert.equal(byName.get('libre.com').status, 'available');
    assert.equal(byName.get('pris.com').status, 'taken');
    assert.equal(byName.get('premium.com').premium, true);
    assert.equal(byName.get('libre.fr').needsDocuments, true);
  } finally {
    server.close();
  }
});

test('vérification groupée refusée : le motif est rendu, aucun résultat inventé', async () => {
  const { server, url } = await startGateway(() => ({
    status: 401,
    payload: { error: 'client_ip_not_whitelisted', message: 'Adresse IP inconnue' },
  }));
  process.env.DNA_GATEWAY_URL = url;
  process.env.DNA_GATEWAY_TOKEN = 'jeton-de-test';
  try {
    const outcome = await bulkCheckDetailed(['libre.com']);
    assert.equal(outcome.results, null, 'aucune ligne ne doit être fabriquée');
    assert.equal(outcome.status, 401);
    assert.equal(outcome.error, 'client_ip_not_whitelisted');
    assert.match(String(outcome.message), /IP/);
  } finally {
    server.close();
  }
});

test('vérification d’un nom : la réponse du registraire passe, le refus est daté', async () => {
  let mode = 'ok';
  const { server, url } = await startGateway((path) => {
    if (path !== '/v1/domains/search') return { status: 404, payload: { error: 'not_found' } };
    if (mode === 'refus') return { status: 504, payload: { error: 'dna_error', code: '5030', reason: 'timeout' } };
    return { status: 200, payload: { domainName: 'libre.com', status: 'AVAILABLE', isPremium: false, isDocumentRequired: false } };
  });
  process.env.DNA_GATEWAY_URL = url;
  process.env.DNA_GATEWAY_TOKEN = 'jeton-de-test';
  try {
    const ok = await checkDomainDetailed('libre.com');
    assert.equal(ok.check?.status, 'available');
    assert.equal(ok.error, null);

    mode = 'refus';
    const refused = await checkDomainDetailed('libre.com');
    /* Jamais `available` sur un refus : le client pourrait payer un nom déjà pris. */
    assert.equal(refused.check?.status, 'unknown');
    assert.equal(refused.status, 504);
    assert.equal(refused.error, 'dna_error');
    assert.match(String(refused.message), /timeout/);
  } finally {
    server.close();
  }
});

test('passerelle injoignable : erreur explicite, pas de statut silencieux', async () => {
  process.env.DNA_GATEWAY_URL = 'http://127.0.0.1:1';
  process.env.DNA_GATEWAY_TOKEN = 'jeton-de-test';
  const outcome = await bulkCheckDetailed(['libre.com']);
  assert.equal(outcome.results, null);
  assert.equal(outcome.error, 'gateway_unreachable');

  const single = await checkDomainDetailed('libre.com');
  assert.equal(single.check?.status, 'unknown');
  assert.equal(single.error, 'gateway_unreachable');
});
