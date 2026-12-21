/**
 * Gestion DNS côté serveur : quel fournisseur, quelle zone, quoi synchroniser.
 *
 * Le fournisseur se choisit dans l'admin (`store_settings.dns_provider`), le jeton vit dans
 * l'environnement (`DNS_PROVIDER_TOKEN`, `DNS_ACCOUNT_ID`) — un secret ne se stocke pas en base
 * lisible par l'interface d'administration, et il ne transite pas par le navigateur.
 *
 * Quand aucun fournisseur n'est configuré, la fonctionnalité reste utilisable : les demandes sont
 * écrites en `pending`, l'écran le dit clairement, et l'exploitant les applique. C'est exactement
 * ce qui se passait avant, mais tracé.
 */

import 'server-only';
import { createAdminClient } from '../supabase/admin';
import { alertAdmin } from '../notify/alerts';
import { cloudflareProvider } from './cloudflare';
import type { DnsProvider } from './provider';

export type DnsProviderName = 'none' | 'cloudflare';

export interface DnsConfig {
  provider: DnsProviderName;
  client: DnsProvider | null;
  /** Raison lisible quand le fournisseur est choisi mais pas encore utilisable. */
  problem: 'not_selected' | 'missing_token' | 'missing_account' | null;
}

let cached: { at: number; value: DnsConfig } | null = null;
const CACHE_MS = 60_000;

/** Vide le cache après un changement de réglage (appelé par la route d'administration). */
export function resetDnsConfigCache(): void {
  cached = null;
}

export async function loadDnsConfig(force = false): Promise<DnsConfig> {
  if (!force && cached && Date.now() - cached.at < CACHE_MS) return cached.value;

  let provider: DnsProviderName = 'none';
  try {
    const sb = createAdminClient();
    const { data } = await sb.from('store_settings').select('value').eq('key', 'dns_provider').maybeSingle();
    const raw = typeof data?.value === 'string' ? data.value : String(data?.value ?? '');
    provider = raw === 'cloudflare' ? 'cloudflare' : 'none';
  } catch {
    provider = 'none';
  }

  const token = (process.env.DNS_PROVIDER_TOKEN ?? '').trim();
  const accountId = (process.env.DNS_ACCOUNT_ID ?? '').trim();

  let value: DnsConfig;
  if (provider === 'none') {
    value = { provider, client: null, problem: 'not_selected' };
  } else if (!token) {
    value = { provider, client: null, problem: 'missing_token' };
  } else if (provider === 'cloudflare' && !accountId) {
    /* L'identifiant de compte n'est nécessaire que pour créer une zone, pas pour lire : on garde
       le client, et `ensureZone` répondra proprement si la création est demandée. */
    value = { provider, client: cloudflareProvider(token), problem: 'missing_account' };
  } else {
    value = { provider, client: cloudflareProvider(token, accountId), problem: null };
  }

  cached = { at: Date.now(), value };
  return value;
}

export interface ZoneRow {
  domain_name: string;
  provider: string;
  provider_zone_id: string;
  nameservers: string[];
  status: 'pending' | 'active' | 'error';
  activated_at: string | null;
}

export async function readZone(domainName: string): Promise<ZoneRow | null> {
  try {
    const sb = createAdminClient();
    const { data } = await sb
      .from('domain_dns_zones')
      .select('domain_name,provider,provider_zone_id,nameservers,status,activated_at')
      .eq('domain_name', domainName.toLowerCase())
      .maybeSingle();
    return (data as ZoneRow | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * Enregistre l'échec réel : le client lit une phrase neutre, l'exploitant reçoit le détail.
 * C'est la règle déjà appliquée au registraire, et elle vaut aussi pour le DNS.
 */
export async function reportDnsFailure(domainName: string, action: string, code: string, detail: string): Promise<void> {
  console.error(`DNS ${action} failed for ${domainName}`, code, detail);
  try {
    await alertAdmin({
      kind: 'dns_provider_failure',
      severity: 'warning',
      subject: `DNS : ${action} impossible pour ${domainName}`,
      summary: `Le fournisseur DNS a refusé ou n'a pas répondu (${code}). Détail technique : ${detail}`,
      fields: [['Domaine', domainName], ['Action', action], ['Code', code], ['Détail', detail]],
    });
  } catch {
    /* L'alerte est un confort : son échec ne doit pas masquer l'erreur d'origine. */
  }
}
