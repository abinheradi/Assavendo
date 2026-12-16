/* Provider registry: database access, key resolution (stored encrypted key or env var)
   and state transitions (success / failure / test / manual reset). Server-only. */

import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret, keyFingerprint } from './crypto';
import { planFailureState } from './failures';
import { envCandidatesForRow, findEnvKey, isOnCooldown, sortForDomain, toSafeProvider } from './presets';
import type { AiDomain, AiFailure, AiProviderRow, AiProviderRuntime, SafeAiProvider } from './types';

export const PROVIDER_COLUMNS =
  'id,name,preset,protocol,base_url,model,api_key_env,api_key_enc,api_key_hint,domains,priority,enabled,status,status_detail,cooldown_until,last_used_at,last_checked_at,last_error,last_latency_ms,credits_remaining,success_count,fail_count,requests_count,tokens_used,cost_usd,key_fingerprint,config,created_at,updated_at';

export function resolveRuntime(row: AiProviderRow): AiProviderRuntime {
  let key: string | null = null;
  let source: AiProviderRuntime['key_source'] = null;
  const stored = decryptSecret(row.api_key_enc);
  if (stored) {
    key = stored;
    source = 'stored';
  } else {
    const env = findEnvKey(envCandidatesForRow(row));
    if (env) {
      key = env.value;
      source = 'env';
    }
  }
  // Effective availability: if the stored key is no longer the tested one (env var edited,
  // secret rotated), the provider must be tested again before it is trusted as "ready".
  let status: AiProviderRow['status'] = row.status;
  let statusDetail = row.status_detail;
  let cooldownUntil = row.cooldown_until;
  if (key && row.key_fingerprint && row.status === 'ready' && keyFingerprint(key) !== row.key_fingerprint) {
    status = 'untested';
    statusDetail = 'The API key changed since the last successful test.';
    cooldownUntil = null;
  }
  return {
    ...row,
    status,
    status_detail: statusDetail,
    cooldown_until: cooldownUntil,
    domains: Array.isArray(row.domains) ? row.domains : [],
    config: row.config && typeof row.config === 'object' ? row.config : {},
    key,
    key_source: source,
    key_env_effective: source === 'env' ? findEnvKey(envCandidatesForRow(row))?.name ?? row.api_key_env ?? null : row.api_key_env ?? null,
  };
}

export async function loadProviderRuntime(supabase: SupabaseClient): Promise<AiProviderRuntime[]> {
  const { data, error } = await supabase
    .from('ai_providers')
    .select(PROVIDER_COLUMNS)
    .order('priority', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Could not load AI providers: ${error.message}`);
  return ((data ?? []) as AiProviderRow[]).map(resolveRuntime);
}

export async function loadSafeProviders(supabase: SupabaseClient, now = Date.now()): Promise<SafeAiProvider[]> {
  const rows = await loadProviderRuntime(supabase);
  return rows
    .map((r) => toSafeProvider(r, now))
    .sort((a, b) => a.priority - b.priority || a.created_at.localeCompare(b.created_at));
}

export function isFreeModel(preset: string, model: string): boolean {
  const m = (model || '').trim().toLowerCase();
  if (!m) return false;
  if (preset === 'openrouter') return m === 'openrouter/free' || m.endsWith(':free');
  return false;
}

/** Whether a provider exposes a free balance endpoint worth checking before calls. */
export function creditsApplicable(provider: Pick<AiProviderRuntime, 'preset' | 'protocol' | 'model' | 'config'>): boolean {
  if (provider.config && provider.config.check_credits === false) return false;
  if (provider.config && provider.config.check_credits === true) return true;
  if (provider.protocol === 'manus_agent') return true;
  if (provider.preset === 'deepseek') return true;
  if (provider.preset === 'openrouter') return !isFreeModel(provider.preset, provider.model);
  return false;
}
export function creditsEndpointKnown(provider: Pick<AiProviderRuntime, 'preset' | 'protocol'>): boolean {
  return provider.protocol === 'manus_agent' || provider.preset === 'deepseek' || provider.preset === 'openrouter';
}

export interface ProviderStateUpdate {
  status?: AiProviderRow['status'];
  status_detail?: string | null;
  cooldown_until?: string | null;
  last_error?: string | null;
  last_used_at?: string;
  last_checked_at?: string;
  last_latency_ms?: number | null;
  credits_remaining?: number | null;
  success_count?: number;
  fail_count?: number;
  requests_count?: number;
  tokens_used?: number;
  cost_usd?: number;
  key_fingerprint?: string | null;
}

export async function updateProviderState(supabase: SupabaseClient, id: string, patch: ProviderStateUpdate): Promise<void> {
  if (!Object.keys(patch).length) return;
  const { error } = await supabase.from('ai_providers').update(patch).eq('id', id);
  if (error) console.error('AI provider state update failed', error.message);
}

export interface UsageInfo {
  /** One completion request (billed or not). */
  requests?: number;
  tokens?: number;
  costUsd?: number;
}

export async function recordProviderSuccess(
  supabase: SupabaseClient,
  provider: AiProviderRow,
  info: { latencyMs?: number; credits?: number | null; detail?: string | null; usage?: UsageInfo; key?: string | null; countRequest?: boolean },
): Promise<void> {
  const nowIso = new Date().toISOString();
  const usage = info.usage ?? {};
  const requests = Number(provider.requests_count ?? 0) + (info.countRequest === false ? 0 : Math.max(1, Math.round(usage.requests ?? 1)));
  const currentTokens = Number(provider.tokens_used ?? 0) || 0;
  const currentCost = Number(provider.cost_usd ?? 0) || 0;
  const key = info.key !== undefined ? info.key : null;
  await updateProviderState(supabase, provider.id, {
    status: 'ready',
    status_detail: info.detail ?? null,
    cooldown_until: null,
    last_error: null,
    last_used_at: nowIso,
    last_checked_at: nowIso,
    last_latency_ms: info.latencyMs ?? null,
    credits_remaining: info.credits !== undefined ? info.credits : (provider.credits_remaining as number | null) ?? null,
    success_count: Number(provider.success_count ?? 0) + 1,
    requests_count: requests,
    tokens_used: currentTokens + Math.max(0, Math.round(usage.tokens ?? 0)),
    cost_usd: Math.round((currentCost + Math.max(0, Number(usage.costUsd ?? 0))) * 1e6) / 1e6,
    ...(key ? { key_fingerprint: keyFingerprint(key) } : {}),
  });
}

export async function recordProviderFailure(
  supabase: SupabaseClient,
  provider: AiProviderRow,
  failure: AiFailure,
  extra: { latencyMs?: number; countRequest?: boolean } = {},
): Promise<void> {
  const plan = planFailureState(failure);
  const nowIso = new Date().toISOString();
  const patch: ProviderStateUpdate = {
    last_error: failure.message.slice(0, 500),
    last_used_at: nowIso,
    fail_count: Number(provider.fail_count ?? 0) + 1,
    requests_count: Number(provider.requests_count ?? 0) + (extra.countRequest === false ? 0 : 1),
  };
  if (extra.latencyMs !== undefined) patch.last_latency_ms = extra.latencyMs;
  if (plan.status) patch.status = plan.status;
  if (plan.status_detail !== undefined) patch.status_detail = plan.status_detail;
  if (plan.cooldown_until !== undefined) patch.cooldown_until = plan.cooldown_until;
  if (failure.kind === 'credits') patch.credits_remaining = 0;
  await updateProviderState(supabase, provider.id, patch);
}

export async function resetProviderState(supabase: SupabaseClient, id: string): Promise<void> {
  await updateProviderState(supabase, id, {
    status: 'untested',
    status_detail: null,
    cooldown_until: null,
    last_error: null,
    credits_remaining: null,
  });
}

/** Providers that should currently be considered for a domain, in failover order. */
export function domainOrder(safe: SafeAiProvider[], domain: AiDomain, now = Date.now()): SafeAiProvider[] {
  return sortForDomain(safe, domain, now);
}

export function providerLabel(row: Pick<AiProviderRow, 'name' | 'model' | 'protocol'>): string {
  if (row.protocol === 'manus_agent') return `${row.name} · Manus agent${row.model ? ` (${row.model})` : ''}`;
  return `${row.name}${row.model ? ` · ${row.model}` : ''}`;
}

export function onCooldown(row: AiProviderRow, now = Date.now()): boolean {
  return isOnCooldown(row, now);
}
