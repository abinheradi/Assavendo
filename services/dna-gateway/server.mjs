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
 *   POST /v1/domains/bulk-search disponibilité de 1 à 30 domaines en un appel (10 points)
 *   GET  /v1/balance             solde du compte revendeur
 *   GET  /v1/products/tlds       grille des extensions et de leurs prix (gratuit chez DNA)
 *   GET  /v1/domains/info        état, expiration, verrou, confidentialité, serveurs de noms
 *   PUT  /v1/domains/name-server  changer les serveurs de noms
 *   PUT  /v1/domains/auth-code    régénérer le code de transfert
 *   POST /v1/domains/lock|unlock  verrou de transfert
 *   POST /v1/domains/privacy      confidentialité WHOIS
 *   POST /v1/domains/renewal-mode renouvellement automatique ou expiration
 *   POST /v1/domains/renew/check   le renouvellement passerait-il, et à quel prix
 *   POST /v1/domains/renew         renouvellement réel (débite le solde) — soumis à ALLOW_PAID
 *   POST /v1/domains/register    inscription réelle (débitte le solde) — désactivée par défaut
 *
 * L'inscription est une opération payante : elle n'est armée que si ALLOW_PAID=1 et si la
 * requête porte `confirm: true`. Sans ces deux conditions la route répond 403 et rien ne
 * part chez DNA. Une inscription acceptée n'est pas une inscription terminée : le statut
 * renvoyé (`Active`, `WaitingForDocument`, …) fait foi, voir docs/DOMAINES.md.
 */
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const DNA_BASE = (process.env.DNA_API_BASE || 'https://api.domainresellerapi.com/api/v1').replace(/\/$/, '');
const DNA_KEY = String(process.env.DNA_API_KEY || '').trim();
const DNA_RESELLER = String(process.env.DNA_RESELLER_ID || '').trim();
const GATEWAY_TOKEN = String(process.env.GATEWAY_TOKEN || '').trim();
const DNA_CONFIGURED = Boolean(DNA_KEY && DNA_RESELLER);
const TIMEOUT_MS = Number(process.env.DNA_TIMEOUT_MS || 12_000);
/* Inscription = appel payant. Fermé par défaut : une variable mal recopiée ne doit pas
   pouvoir enregistrer un domaine par accident. */
const ALLOW_PAID = /^(1|true|yes|on)$/i.test(String(process.env.ALLOW_PAID || ''));

/* Le catalogue TLD est gratuit mais volumineux : on le garde une heure en mémoire. */
const TLD_TTL_MS = 60 * 60 * 1000;
const tldCache = new Map();

/* Le prix applicable est celui du groupe de prix du compte (`resellerGroupName`). Un compte
   passé en tarif remisé ne doit pas être facturé au tarif Standard : on lit donc le compte, et
   on garde la réponse une heure. */
const ACCOUNT_TTL_MS = 60 * 60 * 1000;
let accountCache = null;

async function priceGroupName(correlationId) {
  if (accountCache && Date.now() - accountCache.at < ACCOUNT_TTL_MS) return accountCache;
  const { status, payload } = await dna('/resellers/me', null, correlationId);
  const refused = whitelistError(payload);
  if (refused) return { at: Date.now(), error: refused.error, clientIp: refused.clientIp, name: null };
  if (status >= 400) {
    /* On garde ce que DNA a dit : sans le code exact, un 401 reste une devinette. */
    accountCache = null;
    return {
      at: Date.now(),
      error: 'dna_error',
      status,
      dnaError: payload?.error ?? payload?.code ?? null,
      message: payload?.message ?? payload?.reason ?? null,
      name: null,
    };
  }
  accountCache = {
    at: Date.now(),
    name: typeof payload?.resellerGroupName === 'string' ? payload.resellerGroupName : null,
    currencyCode: payload?.accountCurrency ?? null,
    status: payload?.status ?? null,
    suspended: payload?.isBalanceSuspended === true,
  };
  return accountCache;
}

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
/* Une erreur DNA arrive tantôt à plat (`{code, message}`), tantôt dans `error`. Une seule
   lecture pour les deux formes : le client ne doit jamais voir « dna_error » sans explication. */
function dnaCode(payload) {
  return payload?.error?.code ?? payload?.code ?? payload?.error ?? null;
}

function dnaMessage(payload) {
  return payload?.error?.message ?? payload?.message ?? payload?.reason ?? null;
}

async function dna(path, body, correlationId, method) {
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
        method: method || (body ? 'POST' : 'GET'),
        headers: {
          'X-API-KEY': DNA_KEY,
          __reseller: String(DNA_RESELLER),
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(correlationId ? { 'X-Correlation-ID': correlationId } : {}),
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
      dnaConfigured: DNA_CONFIGURED,
      tokenConfigured: Boolean(GATEWAY_TOKEN),
      base: DNA_BASE,
      register: ALLOW_PAID,
    });
  }

  if (!authorized(req)) return json(res, 401, { error: 'unauthorized' });

  try {
    if (url.pathname === '/v1/account' && req.method === 'GET') {
      const { status, payload } = await dna('/resellers/me', null, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) {
        return json(res, status, {
          error: 'dna_error',
          dnaError: payload?.error ?? payload?.code ?? null,
          message: payload?.message ?? payload?.reason ?? null,
          correlationId,
        });
      }
      return json(res, 200, {
        name: payload?.name ?? null,
        companyName: payload?.companyName ?? null,
        resellerGroupName: payload?.resellerGroupName ?? null,
        status: payload?.status ?? null,
        isBalanceSuspended: payload?.isBalanceSuspended === true,
        correlationId,
      });
    }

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

      if (!DNA_CONFIGURED) {
        return json(res, 503, {
          error: 'dna_not_configured',
          message: 'DNA_API_KEY et/ou DNA_RESELLER_ID sont vides sur Render.',
          correlationId,
        });
      }

      /* Le groupe de prix du compte décide quelle colonne de `prices` s'applique. */
      const account = await priceGroupName(correlationId);
      if (account?.error) {
        return json(res, account.status ?? 502, {
          error: account.error,
          stage: 'resellers/me',
          dnaStatus: account.status ?? null,
          dnaError: account.dnaError ?? null,
          message: account.message ?? null,
          clientIp: account.clientIp ?? null,
          correlationId,
        });
      }
      const groupName = account?.name || 'Standard';

      /* Le catalogue complet fait plusieurs centaines d'entrées (736 au dernier relevé) et
         `maxResultCount` plafonne à 500 : un seul appel n'en rapporte qu'une partie, ce qui
         donnait une liste tronquée sans le dire. On pagine jusqu'à `totalCount` — l'endpoint
         est gratuit et hors quota. */
      const PAGE = 500;
      const MAX_PAGES = 8;
      const rawItems = [];
      let totalCount = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { status, payload } = await dna(
          `/products/tlds?maxResultCount=${PAGE}&skipCount=${page * PAGE}&currency=${currency}`,
          null,
          correlationId,
        );
        const refused = whitelistError(payload);
        if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
        if (status >= 400) {
          return json(res, status, {
            error: 'dna_error',
            stage: 'products/tlds',
            dnaStatus: status,
            dnaError: payload?.error ?? payload?.code ?? null,
            message: payload?.message ?? payload?.reason ?? null,
            correlationId,
          });
        }
        if (typeof payload?.totalCount === 'number') totalCount = payload.totalCount;
        const pageItems = Array.isArray(payload?.items) ? payload.items : [];
        rawItems.push(...pageItems);
        if (pageItems.length < PAGE) break;
        if (totalCount !== null && rawItems.length >= totalCount) break;
      }

      /* On ne garde que ce qui sert à fixer un prix de vente : coût d'enregistrement et de
         renouvellement pour un an, et les deux drapeaux qui changent le parcours client. */
      const items = rawItems.map((entry) => {
        const groups = Array.isArray(entry?.prices) ? entry.prices : [];
        const group = groups.find((p) => p?.priceGroup === groupName) ?? groups[0] ?? null;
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
          /* Certaines extensions ne vendent pas de confidentialité WHOIS : le site doit le
             savoir avant d'afficher un interrupteur qui échouerait. */
          isPrivacyAvailable: entry?.isPrivacyAvailable === true,
          isTrusteeRequired: entry?.isTrusteeRequired === true,
          trusteePrice: (() => {
            const list = Array.isArray(group?.trustee) ? group.trustee : [];
            const row = list.find((item) => Number(item?.period) === 1) ?? list[0] ?? null;
            return row ? Number(row.price) : null;
          })(),
          priceGroup: groupName,
        };
      }).filter((item) => item.name && item.registerPrice !== null);

      const trimmed = {
        currency,
        priceGroup: groupName,
        accountCurrency: account?.currencyCode ?? null,
        accountSuspended: account?.suspended === true,
        totalCount: totalCount ?? rawItems.length,
        returnedCount: rawItems.length,
        fetchedAt: new Date().toISOString(),
        items,
      };
      tldCache.set(currency, { at: Date.now(), payload: trimmed });
      return json(res, 200, trimmed);
    }

    if (url.pathname === '/v1/domains/name-servers' && req.method === 'PUT') {
      const body = await readJson(req, 8192);
      const domainName = String(body.domainName || '').trim().toLowerCase();
      const servers = (Array.isArray(body.nameServers) ? body.nameServers : [])
        .map((host) => String(host || '').trim().toLowerCase())
        .filter((host) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host));
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });
      const unique = Array.from(new Set(servers));
      if (unique.length < 2 || unique.length > 13) return json(res, 400, { error: 'invalid_name_servers' });

      const { status, payload } = await dna(
        '/domains/dns/name-server',
        /* dnssecMode 2 = on retire d'abord les DS : le domaine ne devient jamais injoignable. */
        { domainName, nameServers: unique, dnssecMode: 2 },
        correlationId,
        'PUT',
      );
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) {
        return json(res, status, {
          error: 'dna_error',
          dnaError: payload?.error ?? payload?.code ?? null,
          message: payload?.message ?? payload?.reason ?? null,
          correlationId,
        });
      }
      return json(res, 200, { ok: true, domainName, nameServers: unique });
    }

    if (url.pathname === '/v1/domains/auth-code' && req.method === 'PUT') {
      const body = await readJson(req, 4096);
      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });
      const { status, payload } = await dna('/domains/auth', { domainName }, correlationId, 'PUT');
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) {
        return json(res, status, {
          error: 'dna_error',
          dnaError: payload?.error ?? payload?.code ?? null,
          message: payload?.message ?? payload?.reason ?? null,
          correlationId,
        });
      }
      const code = payload?.authCode ?? payload?.auth_code ?? payload?.code ?? null;
      if (!code) return json(res, 502, { error: 'auth_code_missing', correlationId });
      return json(res, 200, { domainName, authCode: String(code) });
    }

    if (url.pathname === '/v1/domains/bulk-search' && req.method === 'POST') {
      if (!DNA_CONFIGURED) return json(res, 503, { error: 'dna_not_configured', correlationId });
      const body = await readJson(req, 8192);
      const requested = (Array.isArray(body.domainNames) ? body.domainNames : [])
        .map((name) => String(name || '').trim().toLowerCase())
        .filter((name) => DOMAIN_RE.test(name));
      if (!requested.length) return json(res, 400, { error: 'invalid_domain_name' });
      /* DNA plafonne à 30 par appel (code 10036 au-delà) : on tronque plutôt que d'échouer. */
      const names = Array.from(new Set(requested)).slice(0, 30);

      const { status, payload } = await dna('/domains/bulk-search', names.map((domainName) => ({ domainName })), correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', code: payload?.code ?? null, reason: payload?.reason ?? null, correlationId });

      /* `infos` peut être plus court que la demande : on rapproche par nom, jamais par index. */
      const infos = Array.isArray(payload?.infos) ? payload.infos : [];
      const results = names.map((domainName) => {
        const info = infos.find((entry) => String(entry?.domainName || '').toLowerCase() === domainName) ?? null;
        return {
          domainName,
          tld: String(info?.tld || domainName.split('.').pop() || ''),
          status: String(info?.status || 'NONE').toUpperCase(),
          isPremium: info?.isPremium === true,
          isDocumentRequired: info?.isDocumentRequired === true,
          period: Number(info?.period ?? 1) || 1,
          price: typeof info?.price === 'number' ? info.price : null,
          currency: info?.currency ?? null,
        };
      });

      return json(res, 200, { results, correlationId });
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

    if (url.pathname === '/v1/domains/info' && req.method === 'GET') {
      const domainName = String(url.searchParams.get('domainName') || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });

      const { status, payload } = await dna(`/domains/info?domainName=${encodeURIComponent(domainName)}`, null, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', code: payload?.code ?? payload?.error?.code ?? null, message: payload?.message ?? payload?.error?.message ?? null, correlationId });

      /* On ne renvoie pas l'authCode (secret de transfert) ni les contacts complets. */
      return json(res, 200, {
        domainName: payload?.domainName ?? domainName,
        status: payload?.status ?? null,
        statusReason: payload?.statusReason ?? null,
        startDate: payload?.startDate ?? null,
        expirationDate: payload?.expirationDate ?? null,
        remainingDay: payload?.remainingDay ?? null,
        rgpStatus: payload?.rgpStatues ?? null,
        renewalMode: payload?.renewalMode ?? null,
        lockStatus: payload?.lockStatus ?? null,
        privacyProtection: payload?.privacyProtectionStatus === true,
        nameservers: Array.isArray(payload?.nameservers) ? payload.nameservers : [],
        correlationId,
      });
    }

    /* Verrou, confidentialité, mode de renouvellement : trois réglages que le client pilote
       lui-même depuis son compte. Aucun n'est payant, tous répondent 204 chez DNA : on renvoie
       l'état demandé, le client relit la valeur réelle via /v1/domains/info. */
    if (
      (url.pathname === '/v1/domains/lock' || url.pathname === '/v1/domains/unlock')
      && req.method === 'POST'
    ) {
      const body = await readJson(req, 4096);
      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });
      const locked = url.pathname.endsWith('/lock');

      const { status, payload } = await dna(`/domains/${locked ? 'lock' : 'unlock'}`, { domainName }, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', dnaError: dnaCode(payload), message: dnaMessage(payload), correlationId });
      if (status === 204 || status === 200) return json(res, 200, { ok: true, domainName, lockStatus: locked });
      return json(res, status, { error: 'dna_error', message: `unexpected_status_${status}`, correlationId });
    }

    if (url.pathname === '/v1/domains/privacy' && req.method === 'POST') {
      const body = await readJson(req, 4096);
      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });
      /* `privacyStatus` doit être présent : DNA refuse l'absence au lieu de prendre un défaut. */
      if (typeof body.privacyStatus !== 'boolean') return json(res, 400, { error: 'privacy_status_required' });

      const { status, payload } = await dna('/domains/privacy', { domainName, privacyStatus: body.privacyStatus }, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', dnaError: dnaCode(payload), message: dnaMessage(payload), correlationId });
      if (status === 204 || status === 200) return json(res, 200, { ok: true, domainName, privacyProtection: body.privacyStatus });
      return json(res, status, { error: 'dna_error', message: `unexpected_status_${status}`, correlationId });
    }

    if (url.pathname === '/v1/domains/renewal-mode' && req.method === 'POST') {
      const body = await readJson(req, 4096);
      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });
      const mode = String(body.renewalMode || '').trim();
      if (mode !== 'AutoRenew' && mode !== 'AutoExpire') return json(res, 400, { error: 'invalid_renewal_mode' });

      const { status, payload } = await dna('/domains/renewal-mode', { domainName, renewalMode: mode }, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', dnaError: dnaCode(payload), message: dnaMessage(payload), correlationId });
      if (status === 204 || status === 200) return json(res, 200, { ok: true, domainName, renewalMode: mode });
      return json(res, status, { error: 'dna_error', message: `unexpected_status_${status}`, correlationId });
    }

    /* Renouvellement : le contrôle est gratuit, le renouvellement débite le solde. Les deux
       sont protégés comme l'inscription — `confirm: true` et ALLOW_PAID côté passerelle. */
    if (url.pathname === '/v1/domains/renew/check' && req.method === 'POST') {
      const body = await readJson(req, 4096);
      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });
      const period = Number(body.period ?? 1);
      if (!Number.isInteger(period) || period < 1 || period > 10) return json(res, 400, { error: 'invalid_period' });

      const { status, payload } = await dna('/domains/renew/check', { domainName, period }, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) return json(res, status, { error: 'dna_error', dnaError: dnaCode(payload), message: dnaMessage(payload), correlationId });
      return json(res, 200, {
        domainName,
        renewable: payload?.renewabilityStatus === true,
        renewalLock: payload?.renewalLock === true,
        errorMessageKey: payload?.errorMessageKey ?? null,
        isPremium: payload?.isPremium === true,
        premiumPrice: payload?.premiumPrice ?? null,
        premiumCurrency: payload?.premiumCurrency ?? null,
        correlationId,
      });
    }

    if (url.pathname === '/v1/domains/renew' && req.method === 'POST') {
      if (!ALLOW_PAID) return json(res, 403, { error: 'paid_disabled', message: 'Set ALLOW_PAID=1 on the gateway to renew domains.' });
      const body = await readJson(req, 4096);
      if (body.confirm !== true) return json(res, 400, { error: 'confirm_required' });
      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });
      const period = Number(body.period ?? 1);
      if (!Number.isInteger(period) || period < 1 || period > 10) return json(res, 400, { error: 'invalid_period' });

      const { status, payload } = await dna('/domains/renew', { domainName, period }, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });
      if (status >= 400) {
        return json(res, status, { error: 'dna_error', dnaError: dnaCode(payload), message: dnaMessage(payload), correlationId });
      }
      return json(res, 200, {
        domainName,
        success: payload?.success === true,
        status: payload?.status ?? null,
        /* La date vient du registre : on ne calcule jamais une échéance en ajoutant un an. */
        expirationDate: payload?.expirationDate ?? null,
        correlationId,
      });
    }

    if (url.pathname === '/v1/domains/register' && req.method === 'POST') {
      if (!ALLOW_PAID) return json(res, 403, { error: 'paid_disabled', message: 'Set ALLOW_PAID=1 on the gateway to register domains.' });
      const body = await readJson(req, 16_384);
      if (body.confirm !== true) return json(res, 400, { error: 'confirm_required' });

      const domainName = String(body.domainName || '').trim().toLowerCase();
      if (!DOMAIN_RE.test(domainName)) return json(res, 400, { error: 'invalid_domain_name' });

      const period = Number(body.period);
      if (!Number.isInteger(period) || period < 1 || period > 10) return json(res, 400, { error: 'invalid_period' });

      const nameServers = (Array.isArray(body.nameServers) ? body.nameServers : [])
        .map((host) => String(host || '').trim().toLowerCase())
        .filter((host) => DOMAIN_RE.test(host));
      if (nameServers.length < 1) return json(res, 400, { error: 'nameservers_required' });

      const contacts = Array.isArray(body.contacts) ? body.contacts : [];
      if (!contacts.length || contacts.length > 4) return json(res, 400, { error: 'contacts_required' });
      const missing = contacts.findIndex((c) => !c || !c.firstName || !c.lastName || !c.eMail || !c.address || !c.city || !c.country || !c.phoneCountryCode || !c.phone);
      if (missing !== -1) return json(res, 400, { error: 'contact_incomplete', index: missing });

      const request = {
        domainName,
        period,
        nameServers,
        contacts: contacts.map((c) => ({
          contactType: c.contactType || 'Registrant',
          firstName: String(c.firstName),
          lastName: String(c.lastName),
          ...(c.companyName ? { companyName: String(c.companyName) } : {}),
          eMail: String(c.eMail),
          address: String(c.address),
          city: String(c.city),
          state: String(c.state || c.city),
          postalCode: String(c.postalCode || ''),
          country: String(c.country).toUpperCase(),
          phoneCountryCode: String(c.phoneCountryCode).replace(/\D/g, ''),
          phone: String(c.phone).replace(/\D/g, ''),
        })),
        ...(body.tldAttributes && typeof body.tldAttributes === 'object' ? { tldAttributes: body.tldAttributes } : {}),
        ...(body.useTrusteeContact === true ? { useTrusteeContact: true } : {}),
      };

      const { status, payload } = await dna('/domains/register-with-contacts', request, correlationId);
      const refused = whitelistError(payload);
      if (refused) return json(res, 401, { error: refused.error, clientIp: refused.clientIp, message: refused.message, correlationId });

      const dnaError = payload?.error ?? null;
      if (status >= 400 || (dnaError && typeof dnaError === 'object')) {
        return json(res, status >= 400 ? status : 422, {
          error: 'dna_error',
          code: dnaError?.code ?? payload?.code ?? null,
          message: dnaError?.message ?? payload?.reason ?? payload?.message ?? null,
          details: dnaError?.details ?? null,
          correlationId,
        });
      }

      /* Un 200 dit « accepté », pas « en ligne » : on renvoie le statut tel quel. */
      return json(res, 200, {
        success: payload?.success !== false,
        domainId: payload?.domainId ?? null,
        domainName,
        status: payload?.status ?? null,
        expirationDate: payload?.expirationDate ?? null,
        message: payload?.message ?? null,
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
