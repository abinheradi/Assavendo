/**
 * Interrogation de la disponibilité d'un domaine, via la passerelle Render.
 *
 * La clé DomainNameAPI n'est jamais ici : seul le jeton de la passerelle circule, et
 * uniquement côté serveur. Sans passerelle configurée, tout retombe silencieusement sur
 * le comportement actuel (vérification manuelle) — c'est volontaire, le tunnel de commande
 * ne doit pas dépendre d'un service externe.
 */
const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

export type DomainStatus = 'available' | 'taken' | 'unsupported' | 'invalid' | 'unknown';

export interface DomainCheck {
  domain: string;
  status: DomainStatus;
  premium: boolean;
  needsDocuments: boolean;
}

export function isDomainName(value: string): boolean {
  return DOMAIN_RE.test(value.trim());
}

function gateway(): { url: string; token: string } | null {
  const url = (process.env.DNA_GATEWAY_URL || '').replace(/\/$/, '');
  const token = process.env.DNA_GATEWAY_TOKEN || '';
  if (!url || !token) return null;
  return { url, token };
}

export function dnaGatewayConfigured(): boolean {
  return gateway() !== null;
}

/** Renvoie null quand la passerelle n'est pas configurée : aucun appel n'est tenté. */
/** Ce que la passerelle a répondu, y compris quand elle a refusé : sans le motif, un écran
    « à vérifier » ne dit pas si le service dort, si l'IP est refusée ou si le quota est épuisé. */
export interface CheckOutcome {
  check: DomainCheck | null;
  status: number | null;
  error: string | null;
  message: string | null;
}

export async function checkDomainAvailability(domain: string): Promise<DomainCheck | null> {
  const outcome = await checkDomainDetailed(domain);
  return outcome.check;
}

export async function checkDomainDetailed(domain: string): Promise<CheckOutcome> {
  const config = gateway();
  if (!config) return { check: null, status: null, error: 'gateway_unconfigured', message: null };
  const value = domain.trim().toLowerCase();
  if (!isDomainName(value)) {
    return { check: { domain: value, status: 'invalid', premium: false, needsDocuments: false }, status: null, error: null, message: null };
  }

  try {
    const response = await fetch(`${config.url}/v1/domains/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ domainName: value }),
      cache: 'no-store',
      /* Sur l'instance Render gratuite, le service s'endort après 15 minutes sans trafic et
         met jusqu'à une minute à se réveiller : un délai court transformerait ce réveil en
         panne. La route qui l'appelle est elle aussi autorisée à durer (maxDuration). */
      signal: AbortSignal.timeout(20_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      /* 401 = adresse IP de la passerelle refusée par DNA, 504 = DNA muet : dans les deux cas
         on ne prétend rien sur le domaine, l'admin doit voir le problème. */
      console.error('Domain check failed', response.status, payload.error ?? 'unknown');
      return {
        check: { domain: value, status: 'unknown', premium: false, needsDocuments: false },
        status: response.status,
        error: String(payload.error ?? 'dna_error'),
        message: [payload.code, payload.reason, payload.message].filter(Boolean).join(' ') || null,
      };
    }
    const raw = String(payload.status || 'NONE').toUpperCase();
    const status: DomainStatus =
      raw === 'AVAILABLE' ? 'available'
        : raw === 'NOTAVAILABLE' ? 'taken'
          : raw === 'UNSUPPORTEDTLD' ? 'unsupported'
            : raw === 'INVALIDDOMAINNAME' ? 'invalid'
              : 'unknown';
    return {
      check: {
        domain: value,
        status,
        premium: payload.isPremium === true,
        needsDocuments: payload.isDocumentRequired === true,
      },
      status: response.status,
      error: null,
      message: null,
    };
  } catch (error) {
    console.error('Domain check unreachable', error instanceof Error ? error.message : 'unknown');
    return {
      check: { domain: value, status: 'unknown', premium: false, needsDocuments: false },
      status: null,
      error: 'gateway_unreachable',
      message: error instanceof Error ? error.message : 'unknown',
    };
  }
}

export interface TldPrice {
  name: string;
  registerPrice: number | null;
  renewPrice: number | null;
  currency: string;
  isRequireDocument: boolean;
  /** Durées vendables : `[1,2,3]`. Une extension sans 1 an ne peut pas être vendue ici. */
  registrationPeriods: number[];
  /* Extension dont le registre impose un mandataire : son coût s'ajoute au prix affiché. */
  isTrusteeRequired: boolean;
  /* L'extension vend la confidentialité WHOIS. Sans elle, l'interrupteur ne doit pas exister. */
  isPrivacyAvailable?: boolean;
  trusteePrice: number | null;
  priceGroup: string | null;
}

export interface TldCatalogueResult {
  ok: boolean;
  items?: TldPrice[];
  status?: number;
  error?: string;
  priceGroup?: string | null;
  accountSuspended?: boolean;
  /** Nombre d'extensions annoncé par DNA (le catalogue complet, pas la page reçue). */
  totalCount?: number | null;
}

/**
 * Grille revendeur : gratuite chez DNA, mise en cache une heure par la passerelle.
 *
 * La version détaillée garde la raison d'un échec (statut HTTP, code d'erreur) : sans elle, une
 * grille vide ne dit pas si la passerelle dort, si l'IP est refusée ou si le compte est
 * suspendu — et on finit par chercher au hasard.
 */
export async function fetchTldCatalogueDetailed(currency = 'USD'): Promise<TldCatalogueResult> {
  const config = gateway();
  if (!config) return { ok: false, error: 'gateway_unconfigured' };
  try {
    const response = await fetch(`${config.url}/v1/products/tlds?currency=${encodeURIComponent(currency)}`, {
      headers: { Authorization: `Bearer ${config.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      items?: TldPrice[];
      error?: string;
      code?: string;
      reason?: string;
      message?: string;
      priceGroup?: string;
      accountSuspended?: boolean;
      clientIp?: string;
      dnaError?: string | null;
      dnaStatus?: number | null;
      stage?: string | null;
      totalCount?: number;
      returnedCount?: number;
    };
    if (!response.ok) {
      /* On remonte la chaîne complète : « 401 InvalidApiKey (resellers/me): Invalid API key »
         se corrige, « dna_error » ne dit rien. */
      const detail = [
        payload.stage ? `(${payload.stage})` : '',
        payload.dnaError || payload.error || payload.code || payload.reason || '',
        payload.message || '',
      ].filter(Boolean).join(' ').trim();
      console.error('TLD catalogue failed', response.status, detail || 'unknown');
      return {
        ok: false,
        status: response.status,
        error: detail || payload.error || payload.code || payload.reason || `http_${response.status}`,
        priceGroup: payload.priceGroup ?? null,
        accountSuspended: payload.accountSuspended === true,
      };
    }
    if (!Array.isArray(payload.items)) return { ok: false, status: response.status, error: 'empty_catalogue' };
    return {
      ok: true,
      items: payload.items,
      status: response.status,
      priceGroup: payload.priceGroup ?? null,
      accountSuspended: payload.accountSuspended === true,
      totalCount: typeof payload.totalCount === 'number' ? payload.totalCount : payload.items.length,
    };
  } catch (error) {
    console.error('TLD catalogue unreachable', error instanceof Error ? error.message : 'unknown');
    return { ok: false, error: 'gateway_unreachable' };
  }
}

export async function fetchTldCatalogue(currency = 'USD'): Promise<TldPrice[] | null> {
  const result = await fetchTldCatalogueDetailed(currency);
  return result.ok && result.items ? result.items : null;
}

export interface DomainRegistrationRequest {
  domainName: string;
  period: number;
  nameServers: string[];
  contacts: unknown[];
  tldAttributes?: Record<string, unknown>;
}

export interface DomainRegistrationResult {
  ok: boolean;
  status: number;
  domainId?: string | null;
  statusName?: string | null;
  expirationDate?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  correlationId?: string | null;
}

/**
 * Inscription réelle : débitte le solde du compte revendeur.
 * La passerelle refuse l'appel si ALLOW_PAID n'est pas armé — c'est voulu.
 */
export async function registerDomain(request: DomainRegistrationRequest): Promise<DomainRegistrationResult> {
  const config = gateway();
  if (!config) return { ok: false, status: 0, errorCode: 'gateway_unconfigured' };
  const correlationId = `order-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const response = await fetch(`${config.url}/v1/domains/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json', 'X-Correlation-ID': correlationId },
      body: JSON.stringify({ ...request, confirm: true }),
      cache: 'no-store',
      signal: AbortSignal.timeout(90_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        errorCode: typeof payload.code === 'string' ? payload.code : typeof payload.error === 'string' ? payload.error : 'registration_failed',
        errorMessage: typeof payload.message === 'string' ? payload.message : null,
        correlationId,
      };
    }
    return {
      ok: true,
      status: 200,
      domainId: typeof payload.domainId === 'string' ? payload.domainId : null,
      statusName: typeof payload.status === 'string' ? payload.status : null,
      expirationDate: typeof payload.expirationDate === 'string' ? payload.expirationDate : null,
      correlationId,
    };
  } catch (error) {
    console.error('Domain registration unreachable', error instanceof Error ? error.message : 'unknown');
    return { ok: false, status: 0, errorCode: 'gateway_unreachable', correlationId };
  }
}

/**
 * État de la passerelle, sans jeton (route `/health`).
 *
 * `register` répond à la seule question qui compte avant une vente réelle : la passerelle
 * acceptera-t-elle de dépenser le solde revendeur ? Sans ce drapeau armé, un client paierait
 * un domaine que le registraire refuserait de créer.
 */
export async function fetchGatewayHealth(): Promise<{
  ok: boolean;
  status: number | null;
  register: boolean | null;
  dnaConfigured?: boolean | null;
  tokenConfigured?: boolean | null;
  error?: string;
} | null> {
  const config = gateway();
  if (!config) return null;
  try {
    const response = await fetch(`${config.url}/health`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      ok: response.ok,
      status: response.status,
      register: typeof payload.register === 'boolean' ? payload.register : null,
      dnaConfigured: typeof payload.dnaConfigured === 'boolean' ? payload.dnaConfigured : null,
      tokenConfigured: typeof payload.tokenConfigured === 'boolean' ? payload.tokenConfigured : null,
      error: response.ok ? undefined : `HTTP ${response.status}`,
    };
  } catch (error) {
    return { ok: false, status: 0, register: null, error: error instanceof Error ? error.message : 'unreachable' };
  }
}

export interface DomainInfo {
  domainName: string;
  status: string | null;
  statusReason: string | null;
  expirationDate: string | null;
  remainingDay: number | null;
  renewalMode: string | null;
  nameservers: string[];
  /** Réglages que le client pilote lui-même. */
  lockStatus?: boolean | null;
  privacyProtection?: boolean | null;
  rgpStatus?: string | null;
}

export async function fetchDomainInfo(domainName: string): Promise<DomainInfo | null> {
  const config = gateway();
  if (!config) return null;
  try {
    const response = await fetch(`${config.url}/v1/domains/info?domainName=${encodeURIComponent(domainName)}`, {
      headers: { Authorization: `Bearer ${config.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as DomainInfo;
  } catch (error) {
    console.error('Domain info unreachable', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}

export interface DomainBulkResult {
  domainName: string;
  tld: string;
  status: 'available' | 'taken' | 'unsupported' | 'invalid' | 'unknown';
  premium: boolean;
  needsDocuments: boolean;
}

const STATUS_MAP: Record<string, DomainBulkResult['status']> = {
  AVAILABLE: 'available',
  NOTAVAILABLE: 'taken',
  UNSUPPORTEDTLD: 'unsupported',
  INVALIDDOMAINNAME: 'invalid',
};

export interface BulkCheckOutcome {
  /** `null` quand la vérification n'a pas abouti : jamais de résultat inventé. */
  results: DomainBulkResult[] | null;
  status: number | null;
  error: string | null;
  message: string | null;
  /** Vrai quand rien n'est branché : ce n'est pas une panne, c'est un choix de configuration. */
  unconfigured?: boolean;
}

/**
 * Jusqu'à 30 noms en un seul appel (10 points de quota, 2 appels/s).
 * Les entrées absentes de la réponse sont renvoyées `unknown`, jamais `available`.
 */
export async function bulkCheckDetailed(names: string[]): Promise<BulkCheckOutcome> {
  const config = gateway();
  if (!config) return { results: null, status: null, error: 'gateway_unconfigured', message: null, unconfigured: true };
  const wanted = names.map((name) => name.trim().toLowerCase()).filter(isDomainName).slice(0, 30);
  if (!wanted.length) return { results: [], status: null, error: null, message: null };
  try {
    const response = await fetch(`${config.url}/v1/domains/bulk-search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ domainNames: wanted }),
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    if (!response.ok) {
      const failure = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      console.error('Bulk search failed', response.status, failure.error ?? 'unknown');
      return {
        results: null,
        status: response.status,
        /* 401 = IP de la passerelle refusée par DNA ; 503 = passerelle sans clé ; 504 = DNA muet. */
        error: String(failure.error ?? 'dna_error'),
        message: [failure.code, failure.reason, failure.message].filter(Boolean).join(' ') || null,
      };
    }
    const payload = (await response.json()) as { results?: Array<Record<string, unknown>> };
    const results = Array.isArray(payload.results) ? payload.results : [];
    return {
      status: response.status,
      error: null,
      message: null,
      results: wanted.map((domainName) => {
      const row = results.find((entry) => String(entry.domainName) === domainName) ?? null;
      const raw = String(row?.status ?? 'NONE').toUpperCase();
      return {
        domainName,
        tld: String(row?.tld ?? domainName.split('.').pop() ?? ''),
        status: STATUS_MAP[raw] ?? 'unknown',
        premium: row?.isPremium === true,
        needsDocuments: row?.isDocumentRequired === true,
      };
      }),
    };
  } catch (error) {
    console.error('Bulk search unreachable', error instanceof Error ? error.message : 'unknown');
    return {
      results: null,
      status: null,
      error: 'gateway_unreachable',
      message: error instanceof Error ? error.message : 'unknown',
    };
  }
}

/** Compatibilité : les appelants qui n'ont besoin que du résultat. */
export async function bulkCheckDomains(names: string[]): Promise<DomainBulkResult[] | null> {
  const outcome = await bulkCheckDetailed(names);
  return outcome.results;
}

export interface GatewayOutcome {
  ok: boolean;
  status: number;
  error?: string;
  message?: string;
}

/**
 * Change les serveurs de noms d'un domaine.
 *
 * Le code envoie `dnssecMode: 2` (retrait des DS avant bascule) : si le client n'a pas reproduit
 * ses clés chez le nouveau fournisseur, un changement « à l'identique » rendrait le domaine
 * injoignable. Mieux vaut perdre le DNSSEC quelques heures que le site.
 */
export async function updateNameServers(domainName: string, nameServers: string[]): Promise<GatewayOutcome> {
  const config = gateway();
  if (!config) return { ok: false, status: 0, error: 'gateway_unconfigured' };
  try {
    const response = await fetch(`${config.url}/v1/domains/name-servers`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ domainName, nameServers }),
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: String(payload.error ?? 'dna_error'),
        message: [payload.dnaError, payload.message].filter(Boolean).join(' ') || undefined,
      };
    }
    return { ok: true, status: response.status };
  } catch (error) {
    return { ok: false, status: 0, error: 'gateway_unreachable', message: error instanceof Error ? error.message : 'unknown' };
  }
}

/** Régénère et renvoie le code d'autorisation de transfert (preuve de propriété du client). */
export async function fetchAuthCode(domainName: string): Promise<{ ok: boolean; authCode?: string; error?: string; message?: string }> {
  const config = gateway();
  if (!config) return { ok: false, error: 'gateway_unconfigured' };
  try {
    const response = await fetch(`${config.url}/v1/domains/auth-code`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ domainName }),
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || typeof payload.authCode !== 'string') {
      return {
        ok: false,
        error: String(payload.error ?? 'dna_error'),
        message: [payload.dnaError, payload.message].filter(Boolean).join(' ') || undefined,
      };
    }
    return { ok: true, authCode: payload.authCode };
  } catch (error) {
    return { ok: false, error: 'gateway_unreachable', message: error instanceof Error ? error.message : 'unknown' };
  }
}

/**
 * Les trois réglages de gestion d'un domaine, sans paiement.
 *
 * `action` décrit l'intention du client (« verrouiller », « activer la confidentialité », …) et
 * non le nom d'un point d'API : la traduction en appel registraire reste dans la passerelle.
 */
export type DomainSettingAction =
  | { kind: 'lock'; locked: boolean }
  | { kind: 'privacy'; enabled: boolean }
  | { kind: 'renewal'; mode: 'AutoRenew' | 'AutoExpire' };

export async function applyDomainSetting(
  domainName: string,
  action: DomainSettingAction,
): Promise<GatewayOutcome> {
  const config = gateway();
  if (!config) return { ok: false, status: 0, error: 'gateway_unconfigured' };

  const route = action.kind === 'lock'
    ? (action.locked ? '/v1/domains/lock' : '/v1/domains/unlock')
    : action.kind === 'privacy'
      ? '/v1/domains/privacy'
      : '/v1/domains/renewal-mode';

  const body = action.kind === 'lock'
    ? { domainName }
    : action.kind === 'privacy'
      ? { domainName, privacyStatus: action.enabled }
      : { domainName, renewalMode: action.mode };

  try {
    const response = await fetch(`${config.url}${route}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: String(payload.error ?? 'dna_error'),
        message: [payload.dnaError, payload.message].filter(Boolean).join(' ') || undefined,
      };
    }
    return { ok: true, status: response.status };
  } catch (error) {
    return { ok: false, status: 0, error: 'gateway_unreachable', message: error instanceof Error ? error.message : 'unknown' };
  }
}

/**
 * Renouvellement réel, une année.
 *
 * `check` d'abord (gratuit) : il évite de débiter une carte pour un renouvellement que le
 * registre refusera (verrou de renouvellement, blocage pour trop d'anticipation…). La date
 * d'expiration renvoyée par le registre est la seule qui compte : on ne l'additionne jamais.
 */
export async function renewDomain(
  domainName: string,
  options: { period?: number; check?: boolean } = {},
): Promise<{ ok: boolean; expirationDate?: string | null; status?: string | null; error?: string; message?: string }> {
  const config = gateway();
  if (!config) return { ok: false, error: 'gateway_unconfigured' };
  const period = options.period ?? 1;

  const call = async (path: string, body: Record<string, unknown>) => {
    const response = await fetch(`${config.url}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { response, payload };
  };

  try {
    if (options.check !== false) {
      const { response, payload } = await call('/v1/domains/renew/check', { domainName, period });
      if (!response.ok) {
        return {
          ok: false,
          error: String(payload.dnaError ?? payload.error ?? 'renew_check_failed'),
          message: String(payload.message ?? ''),
        };
      }
      if (payload.renewable !== true) {
        return { ok: false, error: String(payload.errorMessageKey ?? 'not_renewable'), message: 'not_renewable' };
      }
    }

    const { response, payload } = await call('/v1/domains/renew', { domainName, period, confirm: true });
    if (!response.ok) {
      return {
        ok: false,
        error: String(payload.dnaError ?? payload.error ?? 'renew_failed'),
        message: String(payload.message ?? ''),
      };
    }
    return {
      ok: true,
      expirationDate: typeof payload.expirationDate === 'string' ? payload.expirationDate : null,
      status: typeof payload.status === 'string' ? payload.status : null,
    };
  } catch (error) {
    return { ok: false, error: 'gateway_unreachable', message: error instanceof Error ? error.message : 'unknown' };
  }
}
