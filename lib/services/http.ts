import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';

/** Error carrying a machine code and an HTTP status for the tool routes. */
export class ToolError extends Error {
  constructor(message: string, readonly code: string, readonly status = 400) {
    super(message);
    this.name = 'ToolError';
  }
}

const BLOCKED_HOST_SUFFIXES = ['.local', '.localhost', '.internal', '.home', '.lan', '.intranet', '.corp', '.test'];
const USER_AGENT = 'Mozilla/5.0 (compatible; AssavendoDiagnostic/1.0; +https://assavendo-pearl.vercel.app)';

export function isPrivateIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) return isPrivateIp(lower.slice(7));
    return false;
  }
  return false;
}

export interface NormalizedUrl {
  url: URL;
  input: string;
  guessedScheme: boolean;
}

/** Validates and normalises a visitor-supplied website address, rejecting internal targets. */
export function normalizeUrl(raw: string): NormalizedUrl | null {
  const input = String(raw ?? '').trim();
  if (!input || input.length > 500) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input);
  const candidate = hasScheme ? input : `https://${input.replace(/^\/+/, '')}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  url.hash = '';
  const host = url.hostname.toLowerCase();
  if (!host || host.length > 253 || host.includes('..')) return null;
  if (net.isIP(host) !== 0) {
    if (isPrivateIp(host)) return null;
  } else {
    if (host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) return null;
    if (!host.includes('.')) return null;
    if (!/^[a-z0-9.-]+$/.test(host)) return null;
  }
  return { url, input, guessedScheme: !hasScheme };
}

/** Normalises a bare domain name (no path) used by DNS and RDAP tools. */
export function normalizeDomain(raw: string): string | null {
  let value = String(raw ?? '').trim().toLowerCase();
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split('/')[0].split('?')[0].split('#')[0];
  if (value.includes('@')) value = value.split('@').pop() ?? '';
  value = value.replace(/:\d+$/, '').replace(/\.+$/, '');
  if (!value || value.length > 253 || value.includes('..')) return null;
  if (net.isIP(value) !== 0) return null;
  if (!value.includes('.') || !/^[a-z0-9.-]+$/.test(value) || value.startsWith('-') || value.endsWith('-')) return null;
  const tld = value.split('.').pop() ?? '';
  if (tld.length < 2) return null;
  return value;
}

async function assertPublicTarget(hostname: string): Promise<string[]> {
  if (net.isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) throw new ToolError('This address cannot be analysed.', 'blocked_target', 400);
    return [hostname];
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: false });
  } catch {
    throw new ToolError('dns_lookup_failed', 'dns_failed', 502);
  }
  const addresses = records.map((r) => r.address);
  if (!addresses.length) throw new ToolError('dns_lookup_failed', 'dns_failed', 502);
  if (addresses.some((a) => isPrivateIp(a))) throw new ToolError('This address cannot be analysed.', 'blocked_target', 400);
  return addresses;
}

export interface RedirectHop {
  from: string;
  to: string;
  status: number;
}

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  headers: Headers;
  body: Uint8Array | null;
  bodyBytes: number;
  truncated: boolean;
  redirects: RedirectHop[];
  totalMs: number;
  headersMs: number;
}

export interface SafeFetchOptions {
  method?: 'GET' | 'HEAD';
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  accept?: string;
}

function concatChunks(chunks: Uint8Array[], limit: number): Uint8Array {
  const total = Math.min(limit, chunks.reduce((sum, c) => sum + c.byteLength, 0));
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= total) break;
    const slice = chunk.byteLength > total - offset ? chunk.subarray(0, total - offset) : chunk;
    out.set(slice, offset);
    offset += slice.byteLength;
  }
  return out;
}

/** Fetches a public http(s) URL with redirect tracking, byte cap and SSRF protection. */
export async function safeFetch(normalized: NormalizedUrl, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const {
    method = 'GET',
    timeoutMs = 13_000,
    maxRedirects = 6,
    maxBytes = 2_500_000,
    accept = 'text/html,application/xhtml+xml,*/*;q=0.8',
  } = options;
  const started = Date.now();
  let current = normalized.url;
  const redirects: RedirectHop[] = [];

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await assertPublicTarget(current.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(current.toString(), {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': USER_AGENT,
          accept,
          'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8',
          'accept-encoding': 'gzip, deflate, br',
        },
      });
    } catch (error) {
      clearTimeout(timer);
      const aborted = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
      throw new ToolError(aborted ? 'timeout' : 'fetch_failed', aborted ? 'timeout' : 'fetch_failed', 504);
    }
    const headersMs = Date.now() - started;
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      try {
        await res.body?.cancel();
      } catch {
        /* body already closed */
      }
      clearTimeout(timer);
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new ToolError('bad_redirect', 'bad_redirect', 502);
      }
      if (next.protocol !== 'http:' && next.protocol !== 'https:') throw new ToolError('bad_redirect', 'bad_redirect', 502);
      if (next.username || next.password) throw new ToolError('bad_redirect', 'bad_redirect', 502);
      redirects.push({ from: current.toString(), to: next.toString(), status: res.status });
      current = next;
      if (hop === maxRedirects) throw new ToolError('too_many_redirects', 'too_many_redirects', 502);
      continue;
    }

    let body: Uint8Array | null = null;
    let bodyBytes = 0;
    let truncated = false;
    if (method !== 'HEAD' && res.body && maxBytes > 0) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          if (total + value.byteLength > maxBytes) {
            chunks.push(value.subarray(0, Math.max(0, maxBytes - total)));
            total = maxBytes;
            truncated = true;
            try {
              await reader.cancel();
            } catch {
              /* ignore */
            }
            break;
          }
          chunks.push(value);
          total += value.byteLength;
        }
      } catch {
        /* body interrupted: keep what was received */
      }
      body = concatChunks(chunks, maxBytes);
      bodyBytes = body.byteLength;
    } else if (res.body) {
      try {
        await res.body.cancel();
      } catch {
        /* ignore */
      }
    }
    clearTimeout(timer);
    return {
      finalUrl: current.toString(),
      status: res.status,
      headers: res.headers,
      body,
      bodyBytes,
      truncated,
      redirects,
      totalMs: Date.now() - started,
      headersMs,
    };
  }
  throw new ToolError('too_many_redirects', 'too_many_redirects', 502);
}

export interface TlsInfo {
  valid: boolean;
  daysLeft: number | null;
  issuer: string | null;
  subject: string | null;
  validTo: string | null;
  error: string | null;
}

/** Reads the certificate presented on port 443 without trusting it (validity is reported separately). */
export function inspectTls(hostname: string, port = 443, timeoutMs = 7000): Promise<TlsInfo> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (info: TlsInfo) => {
      if (settled) return;
      settled = true;
      resolve(info);
    };
    const fail = (error: string) =>
      finish({ valid: false, daysLeft: null, issuer: null, subject: null, validTo: null, error });
    let socket: tls.TLSSocket;
    try {
      socket = tls.connect({
        host: hostname,
        port,
        servername: net.isIP(hostname) === 0 ? hostname : undefined,
        rejectUnauthorized: false,
      });
    } catch (error) {
      fail(error instanceof Error ? error.message : 'tls_error');
      return;
    }
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      fail('timeout');
    });
    socket.once('secureConnect', () => {
      try {
        const cert = socket.getPeerCertificate();
        const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
        const daysLeft = validTo && !Number.isNaN(validTo.getTime()) ? Math.round((validTo.getTime() - Date.now()) / 86_400_000) : null;
        finish({
          valid: Boolean(socket.authorized) && daysLeft !== null && daysLeft > 0,
          daysLeft,
          issuer: (cert?.issuer?.O as string | undefined) || (cert?.issuer?.CN as string | undefined) || null,
          subject: (cert?.subject?.CN as string | undefined) || null,
          validTo: validTo ? validTo.toISOString() : null,
          error: socket.authorizationError ? String(socket.authorizationError) : null,
        });
      } catch (error) {
        fail(error instanceof Error ? error.message : 'tls_error');
      }
      socket.end();
    });
    socket.once('error', (error) => {
      socket.destroy();
      fail(error.message);
    });
  });
}

/** Returns public IPv4/IPv6 addresses for a host, or [] on failure. */
export async function resolvePublicIps(hostname: string): Promise<string[]> {
  try {
    if (net.isIP(hostname) !== 0) return isPrivateIp(hostname) ? [] : [hostname];
    const records = await dns.lookup(hostname, { all: true, verbatim: false });
    return records.map((r) => r.address).filter((a) => !isPrivateIp(a));
  } catch {
    return [];
  }
}
