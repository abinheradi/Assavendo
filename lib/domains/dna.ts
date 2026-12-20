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
export async function checkDomainAvailability(domain: string): Promise<DomainCheck | null> {
  const config = gateway();
  if (!config) return null;
  const value = domain.trim().toLowerCase();
  if (!isDomainName(value)) return { domain: value, status: 'invalid', premium: false, needsDocuments: false };

  try {
    const response = await fetch(`${config.url}/v1/domains/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ domainName: value }),
      cache: 'no-store',
      /* Sur l'instance Render gratuite, le service s'endort après 15 minutes sans trafic et
         met jusqu'à une minute à se réveiller : un délai court transformerait ce réveil en
         panne. La route qui l'appelle est elle aussi autorisée à durer (maxDuration). */
      signal: AbortSignal.timeout(50_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      /* 401 = adresse IP de la passerelle refusée par DNA, 504 = DNA muet : dans les deux cas
         on ne prétend rien sur le domaine, l'admin doit voir le problème. */
      console.error('Domain check failed', response.status, payload.error ?? 'unknown');
      return { domain: value, status: 'unknown', premium: false, needsDocuments: false };
    }
    const raw = String(payload.status || 'NONE').toUpperCase();
    const status: DomainStatus =
      raw === 'AVAILABLE' ? 'available'
        : raw === 'NOTAVAILABLE' ? 'taken'
          : raw === 'UNSUPPORTEDTLD' ? 'unsupported'
            : raw === 'INVALIDDOMAINNAME' ? 'invalid'
              : 'unknown';
    return {
      domain: value,
      status,
      premium: payload.isPremium === true,
      needsDocuments: payload.isDocumentRequired === true,
    };
  } catch (error) {
    console.error('Domain check unreachable', error instanceof Error ? error.message : 'unknown');
    return { domain: value, status: 'unknown', premium: false, needsDocuments: false };
  }
}

export interface TldPrice {
  name: string;
  registerPrice: number | null;
  renewPrice: number | null;
  currency: string;
  isRequireDocument: boolean;
}

/** Grille revendeur : gratuite chez DNA, mise en cache une heure par la passerelle. */
export async function fetchTldCatalogue(currency = 'USD'): Promise<TldPrice[] | null> {
  const config = gateway();
  if (!config) return null;
  try {
    const response = await fetch(`${config.url}/v1/products/tlds?currency=${encodeURIComponent(currency)}`, {
      headers: { Authorization: `Bearer ${config.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    if (!response.ok) {
      console.error('TLD catalogue failed', response.status);
      return null;
    }
    const payload = (await response.json()) as { items?: TldPrice[] };
    return Array.isArray(payload.items) ? payload.items : null;
  } catch (error) {
    console.error('TLD catalogue unreachable', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}
