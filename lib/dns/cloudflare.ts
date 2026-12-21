/**
 * Adaptateur Cloudflare (API v4).
 *
 * Un jeton restreint suffit : `Zone › DNS › Modifier`, `Zone › Zone › Lire`, `Zone › Zone ›
 * Modifier`. L'adaptateur ne journalise jamais le jeton, ne renvoie jamais le message brut de
 * Cloudflare au client, et retente une fois les erreurs réseau (pas les refus de droits).
 */

import type { DnsProvider, DnsRecordInput, DnsRecordState, DnsResult, DnsZone } from './provider';

const API = 'https://api.cloudflare.com/client/v4';
const TIMEOUT_MS = 12_000;

interface CfEnvelope<T> {
  success: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: T;
  result_info?: { total_count?: number };
}

interface CfZone {
  id: string;
  name: string;
  name_servers?: string[];
  status?: string;
}

interface CfRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  ttl: number;
  priority?: number | null;
}

/** Traduit un refus Cloudflare en code interne, sans jamais exposer le texte brut. */
function failure(status: number, body: CfEnvelope<unknown> | null): DnsResult<never> {
  const first = body?.errors?.[0];
  const detail = `http ${status}${first?.code ? ` / ${first.code}` : ''}${first?.message ? ` — ${first.message}` : ''}`;
  if (status === 401 || status === 403) return { ok: false, code: 'refused', detail };
  if (status === 404) return { ok: false, code: 'zone_missing', detail };
  if (status === 429 || status >= 500) return { ok: false, code: 'unavailable', detail };
  return { ok: false, code: 'refused', detail };
}

export function cloudflareProvider(token: string, accountId?: string): DnsProvider {
  async function call<T>(path: string, init?: RequestInit & { retry?: boolean }): Promise<DnsResult<T>> {
    const url = `${API}${path}`;
    const attempt = async (): Promise<DnsResult<T>> => {
      let response: Response;
      try {
        response = await fetch(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...(init?.headers ?? {}),
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        return { ok: false, code: 'unavailable', detail: error instanceof Error ? error.message : 'network' };
      }
      const body = (await response.json().catch(() => null)) as CfEnvelope<T> | null;
      if (!response.ok || !body?.success) {
        /* 429 et 5xx sont des incidents passagers : une seule reprise, espacée, reste utile. */
        if ((response.status === 429 || response.status >= 500) && init?.retry !== false) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          return call<T>(path, { ...init, retry: false });
        }
        return failure(response.status, body);
      }
      return { ok: true, value: body.result as T };
    };
    return attempt();
  }

  function toState(record: CfRecord, domainName: string): DnsRecordState {
    const suffix = `.${domainName}`;
    const host = record.name === domainName ? '@' : record.name.endsWith(suffix) ? record.name.slice(0, -suffix.length) : record.name;
    return {
      id: record.id,
      providerRecordId: record.id,
      type: record.type as DnsRecordState['type'],
      host,
      content: record.content,
      ttl: record.ttl,
      priority: record.priority ?? null,
    };
  }

  function toPayload(input: DnsRecordInput): Record<string, unknown> {
    return {
      type: input.type,
      name: input.host === '@' ? '@' : input.host,
      content: input.content,
      ttl: input.ttl,
      ...(input.type === 'MX' ? { priority: input.priority ?? 10 } : {}),
    };
  }

  async function findZone(domainName: string): Promise<DnsResult<DnsZone | null>> {
    const result = await call<CfZone[]>(`/zones?name=${encodeURIComponent(domainName)}&per_page=5`);
    if (!result.ok) return result;
    const zone = (result.value ?? []).find((z) => z.name.toLowerCase() === domainName.toLowerCase());
    return { ok: true, value: zone ? { id: zone.id, nameservers: zone.name_servers ?? [] } : null };
  }

  return {
    name: 'cloudflare',

    /**
     * Contrôle de connexion depuis l'admin : le jeton est-il valide, et voit-il au moins les zones
     * du compte ? On lit `result_info.total_count` plutôt que la liste, pour ne rien télécharger.
     */
    async verify(): Promise<DnsResult<{ zones: number; account: boolean }>> {
      let response: Response;
      try {
        response = await fetch(`${API}/zones?per_page=1`, {
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        return { ok: false, code: 'unavailable', detail: error instanceof Error ? error.message : 'network' };
      }
      const body = (await response.json().catch(() => null)) as CfEnvelope<unknown> | null;
      if (!response.ok || !body?.success) return failure(response.status, body);
      /* L'identifiant de compte sert uniquement à créer une zone : s'il est faux, le test doit le
         dire maintenant plutôt qu'au premier domaine vendu. */
      let account = true;
      if (accountId) {
        try {
          const check = await fetch(`${API}/accounts/${encodeURIComponent(accountId)}`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          account = check.ok;
        } catch {
          account = false;
        }
      }
      return { ok: true, value: { zones: Number(body.result_info?.total_count ?? 0), account } };
    },

    findZone,

    async ensureZone(domainName: string): Promise<DnsResult<DnsZone>> {
      const existing = await findZone(domainName);
      if (!existing.ok) return existing;
      if (existing.value) {
        /* Les serveurs de noms peuvent manquer dans la réponse de recherche : on relit la zone. */
        if (existing.value.nameservers.length) return { ok: true, value: existing.value };
        const zone = await call<CfZone>(`/zones/${existing.value.id}`);
        if (!zone.ok) return zone;
        return { ok: true, value: { id: zone.value.id, nameservers: zone.value.name_servers ?? [] } };
      }
      if (!accountId) return { ok: false, code: 'unconfigured', detail: 'account id missing' };
      const created = await call<CfZone>('/zones', {
        method: 'POST',
        body: JSON.stringify({ name: domainName, account: { id: accountId }, type: 'full', jump_start: false }),
      });
      if (!created.ok) return created;
      return { ok: true, value: { id: created.value.id, nameservers: created.value.name_servers ?? [] } };
    },

    async listRecords(zoneId: string, domainName: string): Promise<DnsResult<DnsRecordState[]>> {
      const result = await call<CfRecord[]>(`/zones/${zoneId}/dns_records?per_page=200`);
      if (!result.ok) return result;
      /* `toState` a besoin du nom de zone pour réduire « www.exemple.com » à « www ». */
      return { ok: true, value: (result.value ?? []).map((r) => toState(r, domainName)) };
    },

    async createRecord(zoneId: string, domainName: string, input: DnsRecordInput): Promise<DnsResult<DnsRecordState>> {
      const result = await call<CfRecord>(`/zones/${zoneId}/dns_records`, {
        method: 'POST',
        body: JSON.stringify(toPayload(input)),
      });
      if (!result.ok) return result;
      return { ok: true, value: toState(result.value, domainName) };
    },

    async updateRecord(zoneId: string, domainName: string, providerRecordId: string, input: DnsRecordInput): Promise<DnsResult<DnsRecordState>> {
      const result = await call<CfRecord>(`/zones/${zoneId}/dns_records/${providerRecordId}`, {
        method: 'PUT',
        body: JSON.stringify(toPayload(input)),
      });
      if (!result.ok) return result;
      return { ok: true, value: toState(result.value, domainName) };
    },

    async deleteRecord(zoneId: string, providerRecordId: string): Promise<DnsResult<{ deleted: true }>> {
      const result = await call<{ id: string }>(`/zones/${zoneId}/dns_records/${providerRecordId}`, { method: 'DELETE' });
      if (!result.ok) return result;
      return { ok: true, value: { deleted: true } };
    },
  };
}
