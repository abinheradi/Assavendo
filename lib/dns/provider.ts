/**
 * Abstraction du fournisseur DNS.
 *
 * Le site ne parle jamais directement à Cloudflare (ou à un autre) : il parle à cette interface.
 * Changer de fournisseur = écrire un adaptateur, sans toucher à l'écran client, aux routes ni aux
 * tables. C'est la même règle que pour le registraire et pour Stripe.
 *
 * Deux idées structurent ce fichier :
 *  · **aucun message brut du fournisseur ne remonte au client** — les erreurs sont traduites ici,
 *    le détail réel part dans les journaux et dans l'alerte à l'exploitant ;
 *  · **les valeurs sont validées avant l'appel** — un enregistrement refusé par le fournisseur
 *    après coup donne un écran qui ment ; une validation en amont donne un message clair.
 */

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'CAA';

export const DNS_RECORD_TYPES: DnsRecordType[] = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'CAA'];

export interface DnsRecordInput {
  type: DnsRecordType;
  /** '@' pour la racine, sinon le sous-domaine seul (www, mail, _dmarc). */
  host: string;
  content: string;
  ttl: number;
  /** MX uniquement (0-65535). */
  priority?: number | null;
}

export interface DnsRecordState extends DnsRecordInput {
  id: string;
  providerRecordId: string | null;
}

export interface DnsZone {
  /** Identifiant interne chez le fournisseur. */
  id: string;
  /** Serveurs de noms annoncés pour la zone. */
  nameservers: string[];
}

export type DnsFailureCode =
  | 'unconfigured'
  | 'refused'
  | 'unavailable'
  | 'zone_missing'
  | 'invalid_record';

export type DnsResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: DnsFailureCode; detail: string };

export interface DnsProvider {
  /** Nom stable, stocké en base ('cloudflare'). */
  readonly name: string;
  /** Crée la zone si elle n'existe pas et renvoie ses serveurs de noms. */
  ensureZone(domainName: string): Promise<DnsResult<DnsZone>>;
  /** Vérifie le jeton et renvoie le nombre de zones visibles (0 si aucune). */
  verify(): Promise<DnsResult<{ zones: number; account: boolean }>>;
  /** Zone existante, ou null si elle n'a jamais été créée. */
  findZone(domainName: string): Promise<DnsResult<DnsZone | null>>;
  listRecords(zoneId: string, domainName: string): Promise<DnsResult<DnsRecordState[]>>;
  createRecord(zoneId: string, domainName: string, input: DnsRecordInput): Promise<DnsResult<DnsRecordState>>;
  updateRecord(zoneId: string, domainName: string, providerRecordId: string, input: DnsRecordInput): Promise<DnsResult<DnsRecordState>>;
  deleteRecord(zoneId: string, providerRecordId: string): Promise<DnsResult<{ deleted: true }>>;
}

/* ------------------------------------------------------------------ validation */

const HOST_RE = /^(@|\*|[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?)*)$/;
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_RE = /^[0-9a-f:]+$/i;

export type ValidationIssue = 'type' | 'host' | 'content' | 'ttl' | 'priority';

/** Une adresse IP, v4 ou v6 : un CNAME ou un MX ne peuvent pas en contenir. */
function isIpAddress(value: string): boolean {
  return IPV4_RE.test(value) || (value.includes(':') && IPV6_RE.test(value));
}

/**
 * Vérifie un enregistrement avant tout appel réseau.
 *
 * Les règles sont celles qui produisent un refus réel chez les fournisseurs : un CNAME sur la
 * racine, une adresse qui n'est pas une IP dans un A, un MX sans priorité, un TXT de plus de
 * 2048 caractères (au-delà, il est découpé et ne correspond plus à ce que le client voit).
 */
export function validateRecord(input: Partial<DnsRecordInput> & { type?: string }): ValidationIssue | null {
  const type = String(input.type ?? '').toUpperCase() as DnsRecordType;
  if (!DNS_RECORD_TYPES.includes(type)) return 'type';

  const host = String(input.host ?? '').trim().toLowerCase();
  if (!host) return 'host';
  if (host.length > 253 || !HOST_RE.test(host)) return 'host';

  const content = String(input.content ?? '').trim();
  if (!content || content.length > 2048) return 'content';

  const ttl = Number(input.ttl ?? 3600);
  if (!Number.isFinite(ttl) || ttl < 60 || ttl > 86400) return 'ttl';

  if (type === 'A' && !IPV4_RE.test(content)) return 'content';
  if (type === 'AAAA' && !(content.includes(':') && IPV6_RE.test(content) && content.length <= 45)) return 'content';
  if (type === 'CNAME') {
    /* La racine ne peut pas porter de CNAME : les registres le refusent, et un nom de domaine
       vendu sans adresse IP resterait alors « cassé » sans explication. */
    if (host === '@') return 'host';
    if (isIpAddress(content)) return 'content';
    if (!DOMAIN_RE.test(content.replace(/\.$/, '').toLowerCase())) return 'content';
  }
  if (type === 'MX') {
    const priority = input.priority === null || input.priority === undefined ? Number.NaN : Number(input.priority);
    if (!Number.isFinite(priority) || priority < 0 || priority > 65535) return 'priority';
    /* Un MX pointe vers un nom d'hôte, jamais vers une adresse IP. */
    if (isIpAddress(content)) return 'content';
    if (!DOMAIN_RE.test(content.replace(/\.$/, '').toLowerCase())) return 'content';
  }
  if (type === 'CAA') {
    /* Forme acceptée : « 0 issue "letsencrypt.org" ». */
    if (!/^[0-2]\s+(issue|issuewild|iodef)\s+"[^"]{1,255}"$/.test(content)) return 'content';
  }
  return null;
}

/** Normalise ce que le client a saisi : minuscules, racine en '@', TTL par défaut. */
export function normalizeRecord(input: Partial<DnsRecordInput> & { type?: string }): DnsRecordInput {
  const type = String(input.type ?? '').toUpperCase() as DnsRecordType;
  const rawHost = String(input.host ?? '').trim().toLowerCase().replace(/\.$/, '');
  const host = rawHost === '' || rawHost === '@' ? '@' : rawHost;
  const ttl = Number(input.ttl ?? 3600);
  return {
    type,
    host,
    content: String(input.content ?? '').trim(),
    ttl: Number.isFinite(ttl) ? Math.min(86400, Math.max(60, Math.round(ttl))) : 3600,
    priority: type === 'MX' ? Number(input.priority ?? 10) : null,
  };
}

/** Nom complet affiché au client (« @ » → le domaine lui-même). */
export function recordFqdn(domainName: string, host: string): string {
  return host === '@' ? domainName : `${host}.${domainName}`;
}
