/* Passerelle Assavendo -> DomainNameAPI (DNA).
 *
 * Pourquoi elle existe : DNA n'accepte que les requêtes venues d'une adresse IP déclarée
 * dans le panneau revendeur. Vercel ne fournit pas d'adresse sortante fixe ; Render, oui
 * (les plages CIDR de sortie du service sont visibles dans Connect › Outbound).
 *
 * Elle détient la clé DNA. Le site, lui, ne connaît qu'un jeton partagé : si le jeton fuit,
 * on le remplace sans toucher au compte revendeur.
 *
 * Ce qu'elle expose, volontairement limité :
 *   GET  /health                 état du service (aucune donnée sensible)
 *   POST /v1/domains/search      disponibilité d'un domaine (lecture seule, 1 point de quota)
 *   GET  /v1/balance             solde du compte revendeur
 *   GET  /v1/products/tlds       grille des extensions et de leurs prix (gratuit chez DNA)
 *
 * Elle n'inscrit rien : l'inscription débitte le solde et exige des contacts, des serveurs
 * de noms et parfois des pièces justificatives. On l'ajoutera quand ces décisions seront prises.
 */
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const DNA_BASE = (process.env.DNA_API_BASE || 'https://api.domainresellerapi.com/api/v1').replace(/\/$/, '');
const DNA_KEY = process.env.DNA_API_KEY || '';
const DNA_RESELLER = process.env.DNA_RESELLER_ID || '';
const GATEWAY_TOKEN = process.env.GATEWAY_TOKEN || '';
const TIMEOUT_MS = Number(process.env.DNA_TIMEOUT_MS || 12_000);

/* Le catalogue TLD est gratuit mais volumineux : on le garde une heure en mémoire. */
const TLD_TTL_MS = 60 * 60 * 1000;
const tldCache = new Map();

/* DNA limite `domains/search` à 2 appels par seconde : on sérialise, une requête toutes les 550 ms. */
const MIN_GAP_MS = 550;
let lastCallAt = 0;
let queue = Promise.resolve();

const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function authorized(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  return Boolean(GATEWAY_TOKEN) && safeEqual(token, GATEWAY_TOKEN);
}

async function readJson(req, limit = 4096) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('body_too_large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Appel DNA, une requête à la fois, avec délai maximum. */
async function dna(path, body) {
  const previous = queue;
  let release;
  queue = new Promise((resolve) => { release = resolve; });
  await previous;
  try {
    const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastCallAt));
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCallAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${DNA_BASE}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'X-API-KEY': DNA_KEY,
          __reseller: String(DNA_RESELLER),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = { raw: text.slice(0, 500) }; }
      return { status: response.status, payload };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    release();
  }
}

/* Les deux erreurs de liste blanche mettent le code dans `error` (chaîne), pas dans `error.code`. */
function whitelistError(payload) {
  const error = payload?.error;
  if (error === 'IpNotWhitelisted' || error === 'IpWhitelistEmpty') {
    return { error, clientIp: payload?.clientIp ?? null, message: payload?.message ?? null };
  }
  return null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const correlationId = String(req.headers['x-correlation-id'] || '').slice(0, 80) || null;

  if (url.pathname === '/health') {
    return json(res, 200, {
      ok: true,
      dnaConfigured: Boolean(DNA_KEY && DNA_RESELLER),
      tokenConfigured: Boolean(GATEWAY_TOKEN),
      base: DNA_BASE,
      register: false,
    });
  }

  if (!authorized(req)) return json(res, 401, { error: 'unauthorized' });

  try {
    if (url.pathname === '/v1/balance' && req.method === 'GET') {
      const { status, payload } = await dna('/deposit/accounts/me', null);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      return json(res, status, payload);
    }

    if (url.pathname === '/v1/products/tlds' && req.method === 'GET') {
      const currency = (url.searchParams.get('currency') || 'USD').toUpperCase().slice(0, 3);
      const cached = tldCache.get(currency);
      if (cached && Date.now() - cached.at < TLD_TTL_MS) return json(res, 200, cached.payload);

      const { status, payload } = await dna(`/products/tlds?maxResultCount=500&currency=${currency}`, null);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', reason: payload?.reason ?? null, correlationId });

      /* On ne garde que ce qui sert à fixer un prix de vente : coût d'enregistrement et de
         renouvellement pour un an, et les deux drapeaux qui changent le parcours client. */
      const items = (Array.isArray(payload?.items) ? payload.items : []).map((entry) => {
        const group = (Array.isArray(entry?.prices) ? entry.prices : []).find((p) => p?.priceGroup === 'Standard')
          ?? (Array.isArray(entry?.prices) ? entry.prices[0] : null);
        const one = (list) => (Array.isArray(list) ? list : []).find((row) => Number(row?.period) === 1) ?? (Array.isArray(list) ? list[0] : null);
        const register = one(group?.register);
        const renew = one(group?.renew);
        return {
          name: String(entry?.name || ''),
          registerPrice: register ? Number(register.price) : null,
          renewPrice: renew ? Number(renew.price) : null,
          currency: register?.currency || renew?.currency || currency,
          registrationPeriods: Array.isArray(entry?.registrationPeriods) ? entry.registrationPeriods : [],
          isRequireDocument: entry?.isRequireDocument === true,
          isTrusteeRequired: entry?.isTrusteeRequired === true,
        };
      }).filter((item) => item.name && item.registerPrice !== null);

      const trimmed = { currency, fetchedAt: new Date().toISOString(), items };
      tldCache.set(currency, { at: Date.now(), payload: trimmed });
      return json(res, 200, trimmed);
    }

    if (url.pathname === '/v1/domains/search' && req.method === 'POST') {
      const body = await readJson(req);
      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });

      const { status, payload } = await dna('/domains/search', { domainName });
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', code: payload?.code ?? null, reason: payload?.reason ?? null, correlationId });

      /* On ne renvoie que ce dont la boutique a besoin : le prix revendeur reste interne. */
      const info = payload?.info ?? {};
      return json(res, 200, {
        domainName: info.domainName ?? domainName,
        tld: info.tld ?? domainName.split('.').pop(),
        status: String(info.status || 'NONE').toUpperCase(),
        isPremium: info.isPremium === true,
        isDocumentRequired: info.isDocumentRequired === true,
        period: Number(info.period ?? 1) || 1,
        correlationId,
      });
    }

    return json(res, 404, { error: 'not_found' });
  } catch (error) {
    if (error instanceof Error && error.message === 'body_too_large') return json(res, 413, { error: 'body_too_large' });
    if (error instanceof SyntaxError) return json(res, 400, { error: 'invalid_json' });
    if (error instanceof Error && error.name === 'AbortError') return json(res, 504, { error: 'dna_timeout', correlationId });
    console.error('gateway error', correlationId, error instanceof Error ? error.message : 'unknown');
    return json(res, 502, { error: 'dna_unreachable', correlationId });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`dna-gateway listening on ${PORT} (dna=${DNA_BASE}, configured=${Boolean(DNA_KEY && DNA_RESELLER)})`);
});
