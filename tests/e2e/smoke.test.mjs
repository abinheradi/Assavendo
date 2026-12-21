/**
 * Fumée de bout en bout : les routes qui doivent répondre, celles qui doivent refuser, et les
 * en-têtes de sécurité. Ce n'est pas un test de navigateur — c'est le filet qui attrape une
 * régression de routage, une garde d'API perdue ou une CSP cassée, en dix secondes.
 *
 * Utilisation :
 *   npm run build && npm run start -- -p 3100 &
 *   BASE_URL=http://127.0.0.1:3100 npm run test:e2e
 *
 * Sans BASE_URL, les tests sont ignorés : ils ne doivent pas faire échouer une CI qui n'a pas
 * démarré de serveur.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL?.replace(/\/$/, '') || '';
const skip = BASE ? false : 'BASE_URL non défini — démarrez le serveur pour lancer la fumée.';

/* Une adresse par exécution : deux passages de la suite ne se bloquent pas mutuellement sur la
   limite de débit, et le test de la limite peut épuiser son quota sans gêner les autres. */
const RUN_IP = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
function ipHeader() {
  return { 'x-forwarded-for': RUN_IP };
}

async function get(path, init) {
  const res = await fetch(`${BASE}${path}`, { redirect: 'manual', headers: ipHeader(), ...init });
  const body = await res.text();
  return { res, body };
}

test('accueil français : 200, langue, CSP, cache CDN', { skip }, async () => {
  const { res, body } = await get('/fr');
  assert.equal(res.status, 200);
  assert.ok(body.length > 2000, 'page vide');
  const csp = res.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("default-src 'self'"), 'CSP absente ou trop large');
  assert.ok(csp.includes("frame-ancestors 'none'"), 'framing autorisé');
  assert.ok((res.headers.get('strict-transport-security') || '').includes('max-age='), 'HSTS absent');
  assert.ok(body.includes('noscript') || body.includes('<main'), 'document inattendu');
});

test('accueil anglais : 200 et contenu anglais', { skip }, async () => {
  const { res, body } = await get('/en');
  assert.equal(res.status, 200);
  assert.ok(/shop|services|contact/i.test(body));
});

test('sitemap et robots', { skip }, async () => {
  const sitemap = await get('/sitemap.xml');
  assert.equal(sitemap.res.status, 200);
  assert.ok(sitemap.body.includes('<urlset'));
  assert.ok(sitemap.body.includes('/fr/domaines'), 'page domaines absente du sitemap');
  const robots = await get('/robots.txt');
  assert.equal(robots.res.status, 200);
  assert.ok(robots.body.includes('/admin'));
});

test('boutique et fiche produit', { skip }, async () => {
  const shop = await get('/fr/shop');
  assert.equal(shop.res.status, 200);
  const match = shop.body.match(/href="\/fr\/product\/([a-z0-9-]+)"/);
  if (match) {
    const product = await get(`/fr/product/${match[1]}`);
    assert.equal(product.res.status, 200);
    assert.ok(product.body.includes('application/ld+json'), 'données structurées absentes');
  }
});

test('API de démarrage : config et catalogue', { skip }, async () => {
  const config = await get('/api/config');
  assert.equal(config.res.status, 200);
  const payload = JSON.parse(config.body);
  assert.ok(payload.settings, 'settings absents');
  assert.equal(JSON.stringify(payload).includes('SERVICE_ROLE'), false, 'fuite de secret');
  const catalog = await get('/api/catalog');
  assert.equal(catalog.res.status, 200);
});

test('API d’administration : refus sans session ni second facteur', { skip }, async () => {
  for (const path of ['/api/admin/env/status', '/api/admin/alerts', '/api/admin/dashboard']) {
    const { res, body } = await get(path);
    /* 405 est acceptable : la route n'expose pas de GET, donc rien à lire. */
    assert.ok([401, 403, 405].includes(res.status), `${path} répond ${res.status}`);
    assert.ok(!/SUPABASE_SERVICE_ROLE_KEY|sk_live|sk_test/.test(body), `${path} laisse fuiter un secret`);
  }
  for (const [method, path] of [['PATCH', '/api/admin/orders'], ['POST', '/api/admin/domains/registration'], ['PUT', '/api/admin/settings']]) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...ipHeader() },
      body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000000', status: 'delivered' }),
    });
    assert.ok([401, 403, 405].includes(res.status), `${method} ${path} non protégé : ${res.status}`);
  }
});

test('suivi de commande : validation puis refus propre', { skip }, async () => {
  const bad = await fetch(`${BASE}/api/orders/lookup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...ipHeader() },
    body: JSON.stringify({ orderNumber: '', email: 'nope' }),
  });
  assert.equal(bad.status, 400);
  const unknown = await fetch(`${BASE}/api/orders/lookup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...ipHeader() },
    body: JSON.stringify({ orderNumber: 'AV-00000000-00000', email: 'nobody@example.com', locale: 'en' }),
  });
  /* 404 en production. 502 seulement si la base n'est pas configurée dans l'environnement de
     test : la route doit alors répondre proprement, jamais par une trace serveur. */
  assert.ok([404, 502, 503].includes(unknown.status), `réponse inattendue : ${unknown.status}`);
  const body = await unknown.json();
  assert.ok(!/SQL|postgres|supabase/i.test(JSON.stringify(body)), 'message technique exposé');
});

test('limite de débit : le formulaire de contact finit par refuser', { skip }, async () => {
  let limited = false;
  for (let i = 0; i < 8; i += 1) {
    const res = await fetch(`${BASE}/api/contact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...ipHeader() },
      body: JSON.stringify({ name: 'Probe', email: 'probe@example.com', message: 'Test de limite de débit automatisé.', locale: 'fr' }),
    });
    if (res.status === 429) {
      limited = true;
      assert.ok(res.headers.get('retry-after'), 'Retry-After manquant');
      break;
    }
  }
  assert.ok(limited, 'la limite de débit ne s’est pas déclenchée');
});

test('DNS client : session obligatoire, domaine obligatoire, aucune fuite', { skip }, async () => {
  const noDomain = await fetch(`${BASE}/api/account/domains/dns`, { headers: ipHeader() });
  assert.equal(noDomain.status, 400);
  const anonymous = await fetch(`${BASE}/api/account/domains/dns?domain=exemple.com`, { headers: ipHeader() });
  assert.equal(anonymous.status, 401);
  const body = await anonymous.json();
  assert.ok(!/cloudflare|token|SQL|postgres/i.test(JSON.stringify(body)), 'message technique exposé');
  const post = await fetch(`${BASE}/api/account/domains/dns`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...ipHeader() },
    body: JSON.stringify({ domain: 'exemple.com', action: 'create', type: 'A', host: '@', content: '76.76.21.21' }),
  });
  assert.equal(post.status, 401);
  const adminDns = await fetch(`${BASE}/api/admin/dns`, { headers: ipHeader() });
  assert.ok([401, 403].includes(adminDns.status), `console DNS non protégée : ${adminDns.status}`);
});

test('page inconnue : 404 propre, pas une trace serveur', { skip }, async () => {
  const { res, body } = await get('/fr/cette-page-n-existe-pas');
  assert.equal(res.status, 404);
  assert.ok(!/at Object|node_modules|TypeError/.test(body), 'trace technique exposée');
});

test('pages personnelles : non indexables', { skip }, async () => {
  const { res } = await get('/fr/cart');
  assert.equal(res.status, 200);
  const robots = res.headers.get('x-robots-tag') || '';
  assert.ok(robots.includes('noindex'), 'panier indexable');
});
