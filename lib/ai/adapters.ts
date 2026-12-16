/* Server-side adapters for the two provider protocols:
   - openai_chat: OpenAI-compatible /chat/completions (OpenRouter, DeepSeek, Groq, Gemini, …)
   - manus_agent: Manus API v2 asynchronous agent tasks
   Every function returns a normalised success/failure object; nothing throws on
   provider errors so the router can fail over to the next provider. */

import { classifyHttpFailure, classifyNetworkError, classifyTimeout } from './failures';
import type { AiFailure, AiProviderRuntime } from './types';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatSuccess {
  ok: true;
  content: string;
  model: string;
  latencyMs: number;
  usage?: { prompt?: number; completion?: number; costUsd?: number };
}

export interface AdapterFailure {
  ok: false;
  failure: AiFailure;
  model?: string;
  latencyMs?: number;
}

export type ChatOutcome = ChatSuccess | AdapterFailure;

export interface CreditCheck {
  ok: boolean;
  credits: number | null;
  detail: string;
}

const DEFAULT_TIMEOUT_MS = 35_000;

/** https anywhere, or plain http only for a loopback host (local Ollama, LM Studio, vLLM…). */
export function isAllowedBaseUrl(base: string): boolean {
  try {
    const u = new URL(base);
    if (u.protocol === 'https:') return Boolean(u.hostname);
    if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname.toLowerCase());
    return false;
  } catch {
    return false;
  }
}

export function chatEndpoint(provider: Pick<AiProviderRuntime, 'base_url' | 'protocol'>): string | null {
  const base = (provider.base_url || '').trim().replace(/\/+$/, '');
  if (!base || !isAllowedBaseUrl(base)) return null;
  if (provider.protocol === 'manus_agent') return `${base}/v2`;
  if (/\/chat\/completions$/.test(base)) return base;
  return `${base}/chat/completions`;
}

function appUrl(): string {
  return (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://assavendo-pearl.vercel.app').replace(/\/+$/, '');
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<{ res: Response } | { error: unknown; timedOut: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' });
    return { res };
  } catch (error) {
    const aborted = (error as { name?: string })?.name === 'AbortError';
    return { error, timedOut: aborted };
  } finally {
    clearTimeout(timer);
  }
}

function extractContent(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const obj = json as Record<string, unknown>;
  const choices = obj.choices;
  if (Array.isArray(choices) && choices.length) {
    const message = (choices[0] as Record<string, unknown>)?.message as Record<string, unknown> | undefined;
    const content = message?.content;
    let text = '';
    if (typeof content === 'string') text = content;
    else if (Array.isArray(content)) {
      text = content
        .map((part) => (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string' ? (part as Record<string, unknown>).text : ''))
        .join('');
    }
    if (text.trim()) return text;
    // Reasoning models (gpt-oss, qwen, deepseek…) may leave `content` empty while the
    // usable text sits in `reasoning_content` / `reasoning`; use it as a last resort.
    const reasoning = message?.reasoning_content ?? message?.reasoning;
    if (typeof reasoning === 'string' && reasoning.trim()) return reasoning;
    const refusal = message?.refusal;
    if (typeof refusal === 'string' && refusal.trim()) return refusal;
  }
  const output = obj.output;
  if (typeof output === 'string') return output;
  return '';
}

/** Sends a follow-up message to a Manus task (used to unblock an agent waiting for input). */
export async function sendManusMessage(provider: AiProviderRuntime, taskId: string, content: string): Promise<{ ok: true } | AdapterFailure> {
  const label = `${provider.name} (Manus agent)`;
  if (!provider.key) return { ok: false, failure: { kind: 'config', message: `${provider.name}: no API key configured.` } };
  const base = (provider.base_url || '').trim().replace(/\/+$/, '');
  const result = await fetchWithTimeout(
    `${base}/v2/task.sendMessage`,
    { method: 'POST', headers: manusHeaders(provider.key), body: JSON.stringify({ task_id: taskId, message: { content } }) },
    20_000,
  );
  if ('error' in result) {
    const failure = result.timedOut ? classifyTimeout(label) : classifyNetworkError(label, String((result.error as Error)?.message ?? 'unknown'));
    return { ok: false, failure };
  }
  const raw = await result.res.text().catch(() => '');
  if (!result.res.ok) return { ok: false, failure: classifyHttpFailure(result.res.status, raw, result.res.headers, label) };
  let json: Record<string, unknown> | null = null;
  try {
    json = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (json && json.ok === false) return { ok: false, failure: classifyHttpFailure(result.res.status, raw, result.res.headers, label) };
  return { ok: true };
}

/** Validates a Manus API key by reading the available credit balance. */
export async function testManusConnection(
  provider: AiProviderRuntime,
  timeoutMs = 15_000,
): Promise<{ ok: true; credits: number | null; latencyMs: number } | AdapterFailure> {
  const started = Date.now();
  const label = `${provider.name} (Manus agent)`;
  if (!provider.key) return { ok: false, failure: { kind: 'config', message: `${provider.name}: no API key configured.` } };
  const base = (provider.base_url || '').trim().replace(/\/+$/, '');
  if (!isAllowedBaseUrl(base)) return { ok: false, failure: { kind: 'config', message: `${provider.name}: invalid base URL.` } };
  const result = await fetchWithTimeout(`${base}/v2/usage.availableCredits`, { headers: manusHeaders(provider.key) }, timeoutMs);
  const latencyMs = Date.now() - started;
  if ('error' in result) {
    const failure = result.timedOut ? classifyTimeout(label) : classifyNetworkError(label, String((result.error as Error)?.message ?? 'unknown'));
    return { ok: false, failure, latencyMs };
  }
  const raw = await result.res.text().catch(() => '');
  let json: Record<string, unknown> | null = null;
  try {
    json = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!result.res.ok || !json || json.ok === false) {
    return { ok: false, failure: classifyHttpFailure(result.res.status, raw, result.res.headers, label), latencyMs };
  }
  const data = (json.data ?? {}) as Record<string, unknown>;
  const total = Number(data.total_credits);
  return { ok: true, credits: Number.isFinite(total) ? total : null, latencyMs };
}

/** One chat completion call against an OpenAI-compatible provider. */
export async function chatCompletion(
  provider: AiProviderRuntime,
  messages: ChatMessage[],
  opts: { maxTokens?: number; temperature?: number; timeoutMs?: number; jsonMode?: boolean } = {},
): Promise<ChatOutcome> {
  const started = Date.now();
  const model = (provider.model || '').trim();
  const label = `${provider.name}${model ? ` (${model})` : ''}`;
  if (!provider.key) return { ok: false, failure: { kind: 'config', message: `${provider.name}: no API key configured.` } };
  if (!model) return { ok: false, failure: { kind: 'config', message: `${provider.name}: no model configured.` } };
  const endpoint = chatEndpoint(provider);
  if (!endpoint) return { ok: false, failure: { kind: 'config', message: `${provider.name}: invalid base URL.` } };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${provider.key}`,
  };
  if (provider.preset === 'openrouter') {
    headers['HTTP-Referer'] = appUrl();
    headers['X-Title'] = 'Assavendo Admin';
  }
  const cfg = (provider.config && typeof provider.config === 'object' ? provider.config : {}) as Record<string, unknown>;
  const cfgMax = Number(cfg.max_tokens);
  const maxTokens = opts.maxTokens ?? (Number.isFinite(cfgMax) && cfgMax > 0 ? Math.floor(cfgMax) : 1600);
  const body: Record<string, unknown> = {
    model,
    messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens: maxTokens,
    stream: false,
  };
  if (opts.jsonMode) body.response_format = { type: 'json_object' };
  // Reasoning models spend part of the completion budget thinking; allow a tunable effort.
  const effort = typeof cfg.reasoning_effort === 'string' ? cfg.reasoning_effort : '';
  if (effort && ['low', 'medium', 'high', 'minimal'].includes(effort)) body.reasoning_effort = effort;
  if (provider.preset === 'openrouter') body.usage = { include: true };

  const result = await fetchWithTimeout(
    endpoint,
    { method: 'POST', headers, body: JSON.stringify(body) },
    opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  const latencyMs = Date.now() - started;
  if ('error' in result) {
    const failure = result.timedOut ? classifyTimeout(label) : classifyNetworkError(label, String((result.error as Error)?.message ?? 'unknown'));
    return { ok: false, failure, model, latencyMs };
  }
  const { res } = result;
  const rawBody = await res.text().catch(() => '');
  if (!res.ok) {
    const failure = classifyHttpFailure(res.status, rawBody, res.headers, label);
    return { ok: false, failure: { ...failure, retryAfterSec: failure.retryAfterSec }, model, latencyMs };
  }
  let json: unknown = null;
  try {
    json = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return { ok: false, failure: { kind: 'parse', status: res.status, message: `${label}: invalid JSON from provider.` }, model, latencyMs };
  }
  const obj = json as Record<string, unknown> | null;
  if (obj && obj.error) {
    // Some gateways return 200 with an error object (e.g. OpenRouter upstream failures).
    const failure = classifyHttpFailure(res.status === 200 ? 502 : res.status, rawBody, res.headers, label);
    return { ok: false, failure, model, latencyMs };
  }
  const content = extractContent(json).trim();
  const choice = Array.isArray(obj?.choices) ? ((obj?.choices as unknown[])[0] as Record<string, unknown>) : null;
  const finish = typeof choice?.finish_reason === 'string' ? choice.finish_reason : '';
  if (!content) {
    return {
      ok: false,
      failure: {
        kind: 'parse',
        status: res.status,
        message: finish === 'length'
          ? `${label}: empty reply (token budget exhausted by reasoning).`
          : `${label}: empty reply from provider.`,
      },
      model,
      latencyMs,
    };
  }
  const usage = (obj?.usage && typeof obj.usage === 'object' ? obj.usage : null) as Record<string, unknown> | null;
  const cost = usage ? Number(usage.cost) : NaN;
  return {
    ok: true,
    content,
    model: typeof obj?.model === 'string' && obj.model ? obj.model : model,
    latencyMs,
    usage: usage
      ? {
          prompt: Number(usage.prompt_tokens ?? 0) || undefined,
          completion: Number(usage.completion_tokens ?? 0) || undefined,
          costUsd: Number.isFinite(cost) && cost >= 0 ? cost : undefined,
        }
      : undefined,
  };
}

/** Reads the remaining credit / balance when the provider exposes a free endpoint. */
export async function checkCredits(provider: AiProviderRuntime, timeoutMs = 12_000): Promise<CreditCheck | null> {
  if (!provider.key) return null;
  const base = (provider.base_url || '').trim().replace(/\/+$/, '');
  if (provider.protocol === 'manus_agent') {
    const result = await fetchWithTimeout(`${base}/v2/usage.availableCredits`, { headers: { 'x-manus-api-key': provider.key, Accept: 'application/json' } }, timeoutMs);
    if ('error' in result) return null;
    const json = (await result.res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!result.res.ok || !json) return null;
    if (json.ok === false) return null;
    const data = json.data as Record<string, unknown> | undefined;
    const total = Number(data?.total_credits);
    if (!Number.isFinite(total)) return null;
    return { ok: total > 0, credits: total, detail: `Manus credits: ${total}` };
  }
  if (provider.preset === 'openrouter') {
    const result = await fetchWithTimeout(`${base}/key`, { headers: { Authorization: `Bearer ${provider.key}`, Accept: 'application/json' } }, timeoutMs);
    if ('error' in result) return null;
    const json = (await result.res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!result.res.ok || !json) return null;
    const data = (json.data ?? json) as Record<string, unknown>;
    if (data.limit_remaining !== null && data.limit_remaining !== undefined) {
      const remaining = Number(data.limit_remaining);
      if (Number.isFinite(remaining)) return { ok: remaining > 0, credits: remaining, detail: `OpenRouter credits remaining: ${remaining}` };
    }
    // Unlimited key (prepaid usage without hard limit): nothing blocks the call.
    return { ok: true, credits: null, detail: 'OpenRouter key has no credit cap.' };
  }
  if (provider.preset === 'deepseek') {
    const result = await fetchWithTimeout(`${base}/user/balance`, { headers: { Authorization: `Bearer ${provider.key}`, Accept: 'application/json' } }, timeoutMs);
    if ('error' in result) return null;
    const json = (await result.res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!result.res.ok || !json) return null;
    const available = json.is_available;
    const infos = Array.isArray(json.balance_infos) ? (json.balance_infos as Array<Record<string, unknown>>) : [];
    const totals = infos.map((i) => Number(i.total_balance)).filter((n) => Number.isFinite(n));
    const total = totals.length ? totals.reduce((a, b) => a + b, 0) : null;
    const ok = available === true && (total === null || total > 0);
    return { ok, credits: total, detail: `DeepSeek balance: ${total ?? 'unknown'}` };
  }
  return null;
}

/** Lists the model ids exposed by an OpenAI-compatible endpoint (best-effort, never throws). */
export async function listProviderModels(provider: AiProviderRuntime, timeoutMs = 12_000): Promise<{ ok: true; models: string[] } | AdapterFailure> {
  const label = `${provider.name}`;
  if (!provider.key) return { ok: false, failure: { kind: 'config', message: `${provider.name}: no API key configured.` } };
  const base = (provider.base_url || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  if (!/^https?:\/\//i.test(base)) return { ok: false, failure: { kind: 'config', message: `${provider.name}: invalid base URL.` } };
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${provider.key}` };
  if (provider.preset === 'openrouter') {
    headers['HTTP-Referer'] = appUrl();
    headers['X-Title'] = 'Assavendo Admin';
  }
  const result = await fetchWithTimeout(`${base}/models`, { headers }, timeoutMs);
  if ('error' in result) {
    const failure = result.timedOut ? classifyTimeout(label) : classifyNetworkError(label, String((result.error as Error)?.message ?? 'unknown'));
    return { ok: false, failure };
  }
  const raw = await result.res.text().catch(() => '');
  let json: Record<string, unknown> | null = null;
  try {
    json = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!result.res.ok || !json) return { ok: false, failure: classifyHttpFailure(result.res.status, raw, result.res.headers, label) };
  const list = (Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : Array.isArray(json) ? json : []) as Array<Record<string, unknown>>;
  const models = list
    .map((m) => (typeof m === 'string' ? m : typeof m?.id === 'string' ? m.id : typeof m?.name === 'string' ? m.name : ''))
    .filter((m): m is string => Boolean(m))
    .sort((a, b) => a.localeCompare(b));
  return { ok: true, models: Array.from(new Set(models)).slice(0, 500) };
}

/* -------------------------------------------------------------------------- */
/* Manus agent API v2                                                         */
/* -------------------------------------------------------------------------- */

export interface ManusTaskInfo {
  taskId: string;
  status: string;
  hasRunningBackgroundJobs: boolean;
  creditsUsed: number | null;
  waitType: string | null;
  waitEventId: string | null;
  lastMessage: string | null;
  structured: Record<string, unknown> | null;
  structuredOk: boolean | null;
  structuredError: string | null;
  taskUrl: string | null;
  stopReason: string | null;
}

function manusHeaders(key: string): Record<string, string> {
  return { 'x-manus-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' };
}

export async function createManusTask(
  provider: AiProviderRuntime,
  prompt: string,
  opts: { title?: string; schema?: Record<string, unknown>; timeoutMs?: number } = {},
): Promise<{ ok: true; taskId: string; taskUrl: string | null } | AdapterFailure> {
  const started = Date.now();
  const label = `${provider.name} (Manus agent)`;
  if (!provider.key) return { ok: false, failure: { kind: 'config', message: `${provider.name}: no API key configured.` } };
  const base = (provider.base_url || '').trim().replace(/\/+$/, '');
  if (!isAllowedBaseUrl(base)) return { ok: false, failure: { kind: 'config', message: `${provider.name}: invalid base URL.` } };
  const body: Record<string, unknown> = {
    message: { content: prompt },
    agent_profile: provider.model || 'standard',
    title: (opts.title || 'Assavendo product research').slice(0, 120),
  };
  if (opts.schema) body.structured_output_schema = opts.schema;
  const result = await fetchWithTimeout(
    `${base}/v2/task.create`,
    { method: 'POST', headers: manusHeaders(provider.key), body: JSON.stringify(body) },
    opts.timeoutMs ?? 25_000,
  );
  const latencyMs = Date.now() - started;
  if ('error' in result) {
    const failure = result.timedOut ? classifyTimeout(label) : classifyNetworkError(label, String((result.error as Error)?.message ?? 'unknown'));
    return { ok: false, failure, latencyMs };
  }
  const raw = await result.res.text().catch(() => '');
  let json: Record<string, unknown> | null = null;
  try {
    json = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!result.res.ok || !json || json.ok === false) {
    const failure = classifyHttpFailure(result.res.status, raw, result.res.headers, label);
    return { ok: false, failure, latencyMs };
  }
  const taskId = typeof json.task_id === 'string' ? json.task_id : '';
  if (!taskId) return { ok: false, failure: { kind: 'parse', message: `${label}: task.create returned no task_id.` }, latencyMs };
  return { ok: true, taskId, taskUrl: typeof json.task_url === 'string' && /^https?:\/\//i.test(json.task_url) ? json.task_url : null };
}

/** Polls a Manus task: task.detail for status, task.listMessages for results. */
export async function pollManusTask(provider: AiProviderRuntime, taskId: string, timeoutMs = 15_000): Promise<{ ok: true; info: ManusTaskInfo } | AdapterFailure> {
  const label = `${provider.name} (Manus agent)`;
  if (!provider.key) return { ok: false, failure: { kind: 'config', message: `${provider.name}: no API key configured.` } };
  const base = (provider.base_url || '').trim().replace(/\/+$/, '');
  const headers = manusHeaders(provider.key);
  const detailRes = await fetchWithTimeout(`${base}/v2/task.detail?task_id=${encodeURIComponent(taskId)}`, { headers }, timeoutMs);
  if ('error' in detailRes) {
    const failure = detailRes.timedOut ? classifyTimeout(label) : classifyNetworkError(label, String((detailRes.error as Error)?.message ?? 'unknown'));
    return { ok: false, failure };
  }
  const detailRaw = await detailRes.res.text().catch(() => '');
  let detailJson: Record<string, unknown> | null = null;
  try {
    detailJson = detailRaw ? (JSON.parse(detailRaw) as Record<string, unknown>) : null;
  } catch {
    detailJson = null;
  }
  if (!detailRes.res.ok || !detailJson || detailJson.ok === false) {
    return { ok: false, failure: classifyHttpFailure(detailRes.res.status, detailRaw, detailRes.res.headers, label) };
  }
  const task = (detailJson.task ?? {}) as Record<string, unknown>;
  const status = typeof task.status === 'string' ? task.status : 'running';

  const info: ManusTaskInfo = {
    taskId,
    status,
    hasRunningBackgroundJobs: task.has_running_background_jobs === true,
    creditsUsed: Number.isFinite(Number(task.credit_usage)) && task.credit_usage !== undefined && task.credit_usage !== null ? Number(task.credit_usage) : null,
    waitType: null,
    waitEventId: null,
    lastMessage: null,
    structured: null,
    structuredOk: null,
    structuredError: null,
    taskUrl: typeof task.task_url === 'string' && /^https?:\/\//i.test(task.task_url) ? task.task_url : null,
    stopReason: typeof task.stop_reason === 'string' ? task.stop_reason : null,
  };
  const directStructured = task.structured_output as Record<string, unknown> | undefined;
  if (directStructured && typeof directStructured === 'object') {
    const value = directStructured.value;
    if (directStructured.success === true && value && typeof value === 'object') {
      info.structured = value as Record<string, unknown>;
      info.structuredOk = true;
    } else if (directStructured.success === false) {
      info.structuredOk = false;
      info.structuredError = typeof directStructured.error === 'string' ? directStructured.error : 'Structured extraction failed.';
    }
  }

  // Read the event history only when the task stopped/waiting/errored (saves API quota while it runs).
  if (status !== 'running' || !info.structured) {
    const msgRes = await fetchWithTimeout(
      `${base}/v2/task.listMessages?task_id=${encodeURIComponent(taskId)}&order=desc&limit=20`,
      { headers },
      timeoutMs,
    );
    if ('error' in msgRes) {
      const failure = msgRes.timedOut ? classifyTimeout(label) : classifyNetworkError(label, String((msgRes.error as Error)?.message ?? 'unknown'));
      return { ok: false, failure };
    }
    const msgRaw = await msgRes.res.text().catch(() => '');
    let msgJson: Record<string, unknown> | null = null;
    try {
      msgJson = msgRaw ? (JSON.parse(msgRaw) as Record<string, unknown>) : null;
    } catch {
      msgJson = null;
    }
    if (!msgRes.res.ok || !msgJson || msgJson.ok === false) {
      return { ok: false, failure: classifyHttpFailure(msgRes.res.status, msgRaw, msgRes.res.headers, label) };
    }
    const messages = (Array.isArray(msgJson.messages) ? msgJson.messages : Array.isArray(msgJson.data) ? msgJson.data : []) as Array<Record<string, unknown>>;
    for (const msg of messages) {
      const type = String(msg.type ?? '');
      if (type === 'structured_output_result') {
        const so = (msg.structured_output_result ?? msg.structured_output ?? msg) as Record<string, unknown>;
        const value = so.value;
        if (so.success === true && value && typeof value === 'object') {
          info.structured = value as Record<string, unknown>;
          info.structuredOk = true;
        } else if (so.success === false) {
          info.structuredOk = false;
          info.structuredError = typeof so.error === 'string' ? so.error : 'Structured extraction failed.';
        }
      } else if (type === 'assistant_message' && !info.lastMessage) {
        const am = (msg.assistant_message ?? {}) as Record<string, unknown>;
        if (typeof am.content === 'string' && am.content.trim()) info.lastMessage = am.content.trim().slice(0, 4000);
      } else if (type === 'status_update') {
        const su = (msg.status_update ?? {}) as Record<string, unknown>;
        const detail = (su.status_detail ?? {}) as Record<string, unknown>;
        if (status === 'waiting') {
          if (typeof detail.waiting_for_event_type === 'string') info.waitType = detail.waiting_for_event_type;
          if (typeof detail.waiting_for_event_id === 'string') info.waitEventId = detail.waiting_for_event_id;
        }
        if (typeof detail.stop_reason === 'string' && !info.stopReason) info.stopReason = detail.stop_reason;
      } else if (type === 'error_message') {
        const em = (msg.error_message ?? {}) as Record<string, unknown>;
        if (typeof em.content === 'string' && em.content.trim()) info.structuredError = em.content.trim().slice(0, 400);
      }
    }
  }
  return { ok: true, info };
}
