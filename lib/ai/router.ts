/* Failover router: picks the best available provider for a domain, checks its credit
   balance when the provider exposes one, runs the call, records success/failure state
   (cooldown, exhausted, ready) and transparently moves to the next provider when a
   provider fails, is rate-limited or has no credit left. Server-only. */

import type { SupabaseClient } from '@supabase/supabase-js';
import { chatCompletion, checkCredits, createManusTask, listProviderModels, pollManusTask, sendManusMessage, testManusConnection, type ChatMessage, type ChatOutcome } from './adapters';
import { classifyHttpFailure } from './failures';
import {
  creditsApplicable,
  loadProviderRuntime,
  providerLabel,
  recordProviderFailure,
  recordProviderSuccess,
  resetProviderState,
  resolveRuntime,
  updateProviderState,
} from './registry';
import { getPreset, sortForDomain, toSafeProvider } from './presets';
import type { AiDomain, AiFailure, AiProviderRuntime, SafeAiProvider, TrailEntry } from './types';

export interface RouterAttempt {
  providerId: string;
  provider: string;
  model: string;
  outcome: 'success' | 'failed' | 'skipped';
  kind?: string;
  error?: string;
  ms?: number;
  usage?: { prompt?: number; completion?: number; costUsd?: number };
}

export interface ChatResult {
  ok: boolean;
  content?: string;
  providerId?: string;
  providerName?: string;
  model?: string;
  attempts: RouterAttempt[];
  failure?: AiFailure;
  /** True when no provider was even eligible (no key, all cooling down, wrong domain). */
  noCandidates?: boolean;
}

function trailEntry(stage: 'research' | 'drafting', domain: AiDomain, p: AiProviderRuntime, outcome: TrailEntry['outcome'], extra: Partial<TrailEntry> = {}): TrailEntry {
  return {
    at: new Date().toISOString(),
    stage,
    domain,
    provider_id: p.id,
    provider: p.name,
    model: p.model || (p.protocol === 'manus_agent' ? p.model || 'standard' : ''),
    outcome,
    ...extra,
  };
}

/** Providers for a domain ordered for failover (ready first, then untested, then recovered). */
export function orderedForDomain(runtimes: AiProviderRuntime[], domain: AiDomain, now = Date.now()): AiProviderRuntime[] {
  const safe = runtimes.map((r) => toSafeProvider(r, now));
  const orderedSafe = sortForDomain(safe, domain, now);
  const byId = new Map(runtimes.map((r) => [r.id, r]));
  return orderedSafe.map((s) => byId.get(s.id)).filter((r): r is AiProviderRuntime => Boolean(r));
}

export interface RunOptions {
  stage?: 'research' | 'drafting';
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  jsonMode?: boolean;
  /** Stop after N failed providers (default: try every eligible provider). */
  maxAttempts?: number;
  /** Providers already tried in a previous pass (e.g. reply could not be parsed). */
  exclude?: string[];
  /** Optional callback invoked after each attempt so long runs can expose progress. */
  onAttempt?: (attempt: RouterAttempt, trail: TrailEntry) => Promise<void> | void;
  trail?: TrailEntry[];
  /** Persists usage/billing on the provider row (default true; skipped for the test ping). */
  countUsage?: boolean;
}

/**
 * Runs a chat completion across every eligible provider of a domain until one succeeds.
 * Free-tier keys, paid keys with credit and agent providers all participate; a provider
 * that fails is marked (cooldown / exhausted) so it is skipped for future calls.
 */
export async function runChatAcrossProviders(
  supabase: SupabaseClient,
  domain: AiDomain,
  messages: ChatMessage[],
  opts: RunOptions = {},
): Promise<ChatResult> {
  const stage = opts.stage ?? (domain === 'research' ? 'research' : 'drafting');
  const runtimes = await loadProviderRuntime(supabase);
  const excluded = new Set(opts.exclude ?? []);
  const eligible = orderedForDomain(runtimes, domain).filter((p) => p.protocol === 'openai_chat' && !excluded.has(p.id));
  const attempts: RouterAttempt[] = [];
  const trail = opts.trail;
  if (!eligible.length) {
    return { ok: false, attempts, noCandidates: true, failure: { kind: 'config', message: 'No AI provider is available for this task.' } };
  }
  let lastFailure: AiFailure | null = null;
  const maxAttempts = opts.maxAttempts ?? eligible.length;
  for (const provider of eligible.slice(0, Math.max(1, maxAttempts))) {
    const label = providerLabel(provider);
    // Pre-flight balance check when the provider exposes a free balance endpoint.
    // The value is carried into recordProviderSuccess so the fresh balance is persisted
    // (otherwise the stale snapshot loaded above would reset it to null).
    let preflightCredits: number | null | undefined;
    if (creditsApplicable(provider)) {
      const credit = await checkCredits(provider).catch(() => null);
      if (credit && credit.credits !== null) preflightCredits = credit.credits;
      if (credit && !credit.ok) {
        const failure: AiFailure = { kind: 'credits', message: `${label}: ${credit.detail || 'no credit remaining.'}` };
        await recordProviderFailure(supabase, provider, failure);
        const attempt: RouterAttempt = { providerId: provider.id, provider: provider.name, model: provider.model, outcome: 'failed', kind: 'credits', error: failure.message };
        attempts.push(attempt);
        const entry = trailEntry(stage, domain, provider, 'failed', { kind: 'credits', error: failure.message });
        trail?.push(entry);
        await opts.onAttempt?.(attempt, entry);
        lastFailure = failure;
        continue;
      }
      if (credit && credit.credits !== null) {
        await supabase.from('ai_providers').update({ credits_remaining: credit.credits }).eq('id', provider.id);
      }
    }

    const started = Date.now();
    let outcome = await chatCompletion(provider, messages, {
      maxTokens: opts.maxTokens,
      temperature: opts.temperature,
      timeoutMs: opts.timeoutMs,
      jsonMode: opts.jsonMode,
    });
    // Some OpenAI-compatible endpoints reject `response_format` (400): retry the same
    // provider once in plain text mode — the prompts already demand JSON output.
    if (!outcome.ok && opts.jsonMode && outcome.failure.kind === 'request' && (outcome.failure.status === 400 || outcome.failure.status === 422)) {
      outcome = await chatCompletion(provider, messages, {
        maxTokens: opts.maxTokens,
        temperature: opts.temperature,
        timeoutMs: opts.timeoutMs,
        jsonMode: false,
      });
    }
    const ms = outcome.latencyMs ?? Date.now() - started;
    if (outcome.ok) {
      const tokens = outcome.usage ? (outcome.usage.prompt ?? 0) + (outcome.usage.completion ?? 0) : 0;
      const costUsd = outcome.usage?.costUsd;
      await recordProviderSuccess(supabase, provider, {
        latencyMs: ms,
        credits: preflightCredits,
        usage: { tokens, costUsd },
        key: provider.key,
        countRequest: opts.countUsage !== false,
      });
      const attempt: RouterAttempt = { providerId: provider.id, provider: provider.name, model: outcome.model, outcome: 'success', ms, usage: outcome.usage };
      attempts.push(attempt);
      const entry = trailEntry(stage, domain, provider, 'success', { ms, tokens: tokens || undefined, cost_usd: costUsd });
      trail?.push(entry);
      await opts.onAttempt?.(attempt, entry);
      return { ok: true, content: outcome.content, providerId: provider.id, providerName: provider.name, model: outcome.model, attempts };
    }
    const failure = outcome.failure;
    await recordProviderFailure(supabase, provider, failure, { latencyMs: ms, countRequest: opts.countUsage !== false });
    const attempt: RouterAttempt = { providerId: provider.id, provider: provider.name, model: provider.model, outcome: 'failed', kind: failure.kind, error: failure.message, ms };
    attempts.push(attempt);
    const entry = trailEntry(stage, domain, provider, 'failed', { kind: failure.kind, error: failure.message, ms });
    trail?.push(entry);
    await opts.onAttempt?.(attempt, entry);
    lastFailure = failure;
  }
  return {
    ok: false,
    attempts,
    failure: lastFailure ?? { kind: 'transient', message: 'Every eligible AI provider failed.' },
  };
}

export interface AgentStartResult {
  ok: boolean;
  providerId?: string;
  providerName?: string;
  taskId?: string;
  taskUrl?: string | null;
  attempts: RouterAttempt[];
  failure?: AiFailure;
  noCandidates?: boolean;
}

/**
 * Starts an asynchronous Manus agent task for `research`, failing over to the next
 * available research provider (another Manus account, or any chat provider if the
 * caller falls back) when task.create is rejected or the account has no credits left.
 */
export async function startAgentAcrossProviders(
  supabase: SupabaseClient,
  prompt: string,
  schema: Record<string, unknown> | undefined,
  opts: { title?: string; trail?: TrailEntry[]; onAttempt?: RunOptions['onAttempt'] } = {},
): Promise<AgentStartResult> {
  const runtimes = await loadProviderRuntime(supabase);
  const eligible = orderedForDomain(runtimes, 'research').filter((p) => p.protocol === 'manus_agent');
  const attempts: RouterAttempt[] = [];
  const trail = opts.trail;
  if (!eligible.length) {
    return { ok: false, attempts, noCandidates: true, failure: { kind: 'config', message: 'No Manus provider is available.' } };
  }
  let lastFailure: AiFailure | null = null;
  for (const provider of eligible) {
    const label = providerLabel(provider);
    const credit = await checkCredits(provider).catch(() => null);
    if (credit && !credit.ok) {
      const failure: AiFailure = { kind: 'credits', message: `${label}: ${credit.detail || 'no credit remaining.'}` };
      await recordProviderFailure(supabase, provider, failure);
      const attempt: RouterAttempt = { providerId: provider.id, provider: provider.name, model: provider.model, outcome: 'failed', kind: 'credits', error: failure.message };
      attempts.push(attempt);
      const entry = trailEntry('research', 'research', provider, 'failed', { kind: 'credits', error: failure.message });
      trail?.push(entry);
      await opts.onAttempt?.(attempt, entry);
      lastFailure = failure;
      continue;
    }
    if (credit && credit.credits !== null) {
      await supabase.from('ai_providers').update({ credits_remaining: credit.credits }).eq('id', provider.id);
    }
    const started = Date.now();
    const created = await createManusTask(provider, prompt, { title: opts.title, schema });
    const ms = (created.ok ? Date.now() - started : created.latencyMs ?? Date.now() - started);
    if (created.ok) {
      await recordProviderSuccess(supabase, provider, { latencyMs: ms, credits: credit?.credits ?? undefined, key: provider.key });
      const attempt: RouterAttempt = { providerId: provider.id, provider: provider.name, model: provider.model, outcome: 'success', ms };
      attempts.push(attempt);
      const entry = trailEntry('research', 'research', provider, 'success', { ms });
      trail?.push(entry);
      await opts.onAttempt?.(attempt, entry);
      return { ok: true, providerId: provider.id, providerName: provider.name, taskId: created.taskId, taskUrl: created.taskUrl ?? null, attempts };
    }
    await recordProviderFailure(supabase, provider, created.failure, { latencyMs: ms });
    const attempt: RouterAttempt = { providerId: provider.id, provider: provider.name, model: provider.model, outcome: 'failed', kind: created.failure.kind, error: created.failure.message, ms };
    attempts.push(attempt);
    const entry = trailEntry('research', 'research', provider, 'failed', { kind: created.failure.kind, error: created.failure.message, ms });
    trail?.push(entry);
    await opts.onAttempt?.(attempt, entry);
    lastFailure = created.failure;
  }
  return { ok: false, attempts, failure: lastFailure ?? { kind: 'transient', message: 'Every Manus provider failed.' } };
}

/** Polls an agent task with the provider that created it. */
export async function pollAgentTask(supabase: SupabaseClient, providerId: string, taskId: string) {
  const { data, error } = await supabase.from('ai_providers').select('*').eq('id', providerId).maybeSingle();
  if (error || !data) return { ok: false as const, failure: { kind: 'config', message: 'The agent provider that started this task no longer exists.' } as AiFailure };
  const runtime = resolveRuntime(data as never);
  const result = await pollManusTask(runtime, taskId);
  if (!result.ok) {
    await recordProviderFailure(supabase, runtime, result.failure, { countRequest: false });
    return result;
  }
  if (result.info.status === 'stopped' && result.info.creditsUsed !== null) {
    // Manus bills credits per task: reflect the final consumption on the provider row.
    const { data: fresh } = await supabase.from('ai_providers').select('credits_remaining').eq('id', providerId).maybeSingle();
    const before = fresh ? Number((fresh as { credits_remaining?: number | null }).credits_remaining) : NaN;
    const patch: { credits_remaining?: number } = {};
    if (fresh && (fresh as { credits_remaining?: number | null }).credits_remaining !== null && Number.isFinite(before)) {
      patch.credits_remaining = Math.max(0, Math.round((before - result.info.creditsUsed) * 1000) / 1000);
    }
    if (Object.keys(patch).length) await updateProviderState(supabase, providerId, patch);
  }
  return result;
}

/** Sends a follow-up message to an agent task (e.g. "you have all the information, please finish"). */
export async function nudgeAgentTask(supabase: SupabaseClient, providerId: string, taskId: string, message: string) {
  const { data, error } = await supabase.from('ai_providers').select('*').eq('id', providerId).maybeSingle();
  if (error || !data) return { ok: false as const };
  const runtime = resolveRuntime(data as never);
  return sendManusMessage(runtime, taskId, message);
}

/** Lists the models a provider key can call (admin model picker). */
export async function listModelsForProvider(supabase: SupabaseClient, providerId: string): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  const { data, error } = await supabase.from('ai_providers').select('*').eq('id', providerId).maybeSingle();
  if (error || !data) return { ok: false, error: 'Provider not found.' };
  const runtime = resolveRuntime(data as never);
  if (runtime.protocol === 'manus_agent') {
    return { ok: true, models: (getPreset(runtime.preset).suggested_models ?? ['standard', 'lite', 'max']) };
  }
  const result = await listProviderModels(runtime);
  if (!result.ok) return { ok: false, error: result.failure.message };
  return { ok: true, models: result.models };
}

/** Picks the best model from a live list when the configured one is not offered (cheap heuristic). */
export function pickFallbackModel(models: string[], preset: string, current: string): string | null {
  if (!models.length) return null;
  const lower = models.map((m) => m.toLowerCase());
  const hasCurrent = current && lower.includes(current.toLowerCase());
  if (hasCurrent) return null;
  const prefer = preset === 'openrouter'
    ? [/:free$/i, /gpt-oss/i, /llama.*(70b|maverick|scout|8b|3\.3|4)/i, /qwen/i, /mistral|mixtral|gemma|deepseek|glm|kimi/i]
    : [/gpt-oss-120b/i, /gpt-oss/i, /(llama.*(70b|3\.3|4|maverick|scout))/i, /qwen.*(plus|max|27b|32b|30b|235b)/i, /deepseek.*(chat|v3|v4|flash)/i, /kimi/i, /mistral|mixtral/i, /gemma/i];
  for (const re of prefer) {
    const hit = models.find((m) => re.test(m));
    if (hit) return hit;
  }
  // Never return an obviously non-chat endpoint.
  const chat = models.find((m) => !/(embed|whisper|tts|rerank|moderation|image|dall|audio|vision-only|guard)/i.test(m));
  return chat ?? models[0];
}

export interface TestResult {
  ok: boolean;
  latencyMs: number;
  credits?: number | null;
  detail?: string;
  error?: string;
  kind?: string;
  status?: number;
}

/** Tests a provider's key and model with the cheapest possible call. */
export async function testProvider(supabase: SupabaseClient, providerId: string): Promise<TestResult | null> {
  const { data, error } = await supabase.from('ai_providers').select('*').eq('id', providerId).maybeSingle();
  if (error || !data) return null;
  const runtime = resolveRuntime(data as never);
  if (!runtime.key) {
    const failure: AiFailure = { kind: 'config', message: 'No API key is stored for this provider and no environment variable is set.' };
    await supabase
      .from('ai_providers')
      .update({ status: 'error', status_detail: failure.message, last_error: failure.message, last_checked_at: new Date().toISOString() })
      .eq('id', providerId);
    return { ok: false, latencyMs: 0, error: failure.message, kind: 'config' };
  }
  if (runtime.protocol === 'manus_agent') {
    const result = await testManusConnection(runtime);
    if (result.ok) {
      const detail = result.credits === null ? 'Manus key accepted.' : `Manus key accepted — ${result.credits} credits available.`;
      await recordProviderSuccess(supabase, data as never, { latencyMs: result.latencyMs, credits: result.credits, detail, key: runtime.key, countRequest: false });
      return { ok: true, latencyMs: result.latencyMs, credits: result.credits, detail };
    }
    await recordProviderFailure(supabase, data as never, result.failure, { latencyMs: result.latencyMs, countRequest: false });
    return { ok: false, latencyMs: result.latencyMs ?? 0, error: result.failure.message, kind: result.failure.kind, status: result.failure.status };
  }
  const pre = creditsApplicable(runtime) ? await checkCredits(runtime).catch(() => null) : null;
  const outcome: ChatOutcome = await chatCompletion(
    runtime,
    [
      { role: 'system', content: 'You are a connectivity test. Reply with the single word OK.' },
      { role: 'user', content: 'Reply OK.' },
    ],
    { maxTokens: 32, temperature: 0, timeoutMs: 25_000 },
  );
  if (outcome.ok) {
    const creditDetail = pre ? ` ${pre.detail}` : '';
    const credits = pre && pre.credits !== null ? pre.credits : undefined;
    const detail = `Key and model accepted (${outcome.latencyMs} ms).${creditDetail}`.trim();
    if (pre && !pre.ok) {
      // The key and model work, but the account has no credit left: record it as exhausted.
      const failure: AiFailure = { kind: 'credits', message: `${providerLabel(runtime)}: ${pre.detail}` };
      await recordProviderFailure(supabase, data as never, failure, { latencyMs: outcome.latencyMs });
      return { ok: false, latencyMs: outcome.latencyMs, credits: pre.credits, error: failure.message, kind: 'credits' };
    }
    await recordProviderSuccess(supabase, data as never, { latencyMs: outcome.latencyMs, credits, detail, key: runtime.key, countRequest: false });
    return { ok: true, latencyMs: outcome.latencyMs, credits, detail };
  }
  await recordProviderFailure(supabase, data as never, outcome.failure, { latencyMs: outcome.latencyMs, countRequest: false });
  return {
    ok: false,
    latencyMs: outcome.latencyMs ?? 0,
    error: outcome.failure.message,
    kind: outcome.failure.kind,
    status: outcome.failure.status,
  };
}

export { resetProviderState };

/** Helper used by routes to turn any thrown error string into a failure object. */
export function failureFromUnknown(error: unknown, label: string): AiFailure {
  const message = error instanceof Error ? error.message : String(error);
  return { kind: 'transient', message: `${label}: ${message.slice(0, 200)}` };
}

export { classifyHttpFailure };
