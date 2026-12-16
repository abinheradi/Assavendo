/* Provider catalogue for the admin AI automation: protocols, defaults and env-key resolution. */

import type { AiDomain, AiProviderRow, AiProviderRuntime, AiProtocol, SafeAiProvider } from './types';

export interface ProviderPreset {
  id: string;
  label: string;
  protocol: AiProtocol;
  base_url: string;
  default_model: string;
  domains: AiDomain[];
  /** Vercel/Supabase environment variable names checked, in order, for the key. */
  env_names: string[];
  key_hint: string;
  docs: string;
  note: string;
}

const enc = (...names: string[]): string[] =>
  names.flatMap((n) => [n, `AI_${n}`, `${n}_KEY`, `AI_${n}_KEY`]).filter((v, i, a) => a.indexOf(v) === i);

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai_chat',
    base_url: 'https://openrouter.ai/api/v1',
    default_model: 'openrouter/free',
    domains: ['research', 'drafting'],
    env_names: enc('OPENROUTER_API_KEY'),
    key_hint: 'sk-or-v1-…',
    docs: 'openrouter.ai/keys',
    note: 'openrouter/free routes each call to an available free model; paid models work with the same key.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai_chat',
    base_url: 'https://api.deepseek.com',
    default_model: 'deepseek-chat',
    domains: ['research', 'drafting'],
    env_names: enc('DEEPSEEK_API_KEY'),
    key_hint: 'sk-…',
    docs: 'platform.deepseek.com/api_keys',
    note: 'Low-cost chat models; balance is checked before each call when the API exposes it.',
  },
  {
    id: 'groq',
    label: 'Groq',
    protocol: 'openai_chat',
    base_url: 'https://api.groq.com/openai/v1',
    default_model: 'llama-3.3-70b-versatile',
    domains: ['research', 'drafting'],
    env_names: enc('GROQ_API_KEY'),
    key_hint: 'gsk_…',
    docs: 'console.groq.com/keys',
    note: 'Very fast free-tier inference with generous rate limits.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'openai_chat',
    base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    default_model: 'gemini-2.0-flash',
    domains: ['research', 'drafting'],
    env_names: enc('GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI'),
    key_hint: 'AIza…',
    docs: 'aistudio.google.com/apikey',
    note: 'OpenAI-compatible endpoint; free tier available in AI Studio.',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    protocol: 'openai_chat',
    base_url: 'https://api.mistral.ai/v1',
    default_model: 'mistral-small-latest',
    domains: ['research', 'drafting'],
    env_names: enc('MISTRAL_API_KEY'),
    key_hint: '…',
    docs: 'console.mistral.ai/api-keys',
    note: 'Free experimental tier on mistral-small / open models.',
  },
  {
    id: 'together',
    label: 'Together AI',
    protocol: 'openai_chat',
    base_url: 'https://api.together.xyz/v1',
    default_model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free',
    domains: ['research', 'drafting'],
    env_names: enc('TOGETHER_API_KEY'),
    key_hint: '…',
    docs: 'api.together.xyz/settings/api-keys',
    note: 'Several free “-Free” model endpoints are available.',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    protocol: 'openai_chat',
    base_url: 'https://api.cerebras.ai/v1',
    default_model: 'llama-3.3-70b',
    domains: ['research', 'drafting'],
    env_names: enc('CEREBRAS_API_KEY'),
    key_hint: 'csk-…',
    docs: 'cloud.cerebras.ai',
    note: 'Free tier with very high tokens/second.',
  },
  {
    id: 'sambanova',
    label: 'SambaNova Cloud',
    protocol: 'openai_chat',
    base_url: 'https://api.sambanova.ai/v1',
    default_model: 'Meta-Llama-3.3-70B-Instruct',
    domains: ['research', 'drafting'],
    env_names: enc('SAMBANOVA_API_KEY'),
    key_hint: '…',
    docs: 'cloud.sambanova.ai/apis',
    note: 'Free API tier on Llama models.',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    protocol: 'openai_chat',
    base_url: 'https://integrate.api.nvidia.com/v1',
    default_model: 'meta/llama-3.3-70b-instruct',
    domains: ['research', 'drafting'],
    env_names: enc('NVIDIA_API_KEY', 'NVIDIA_NIM_API_KEY'),
    key_hint: 'nvapi-…',
    docs: 'build.nvidia.com',
    note: 'Free developer credits, OpenAI-compatible.',
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    protocol: 'openai_chat',
    base_url: 'https://api.moonshot.ai/v1',
    default_model: 'kimi-k2-0905-preview',
    domains: ['research', 'drafting'],
    env_names: enc('MOONSHOT_API_KEY'),
    key_hint: 'sk-…',
    docs: 'platform.moonshot.ai',
    note: 'Long-context models; free trial credits.',
  },
  {
    id: 'qwen',
    label: 'Qwen (Alibaba DashScope)',
    protocol: 'openai_chat',
    base_url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    default_model: 'qwen-plus',
    domains: ['research', 'drafting'],
    env_names: enc('DASHSCOPE_API_KEY', 'QWEN_API_KEY'),
    key_hint: 'sk-…',
    docs: 'dashscope.console.aliyun.com',
    note: 'Free quota on Qwen models, OpenAI-compatible.',
  },
  {
    id: 'manus',
    label: 'Manus AI',
    protocol: 'manus_agent',
    base_url: 'https://api.manus.ai',
    default_model: 'standard',
    domains: ['research'],
    env_names: enc('MANUS_API_KEY'),
    key_hint: '…',
    docs: 'manus.im/app#settings/integrations/api-key',
    note: 'Autonomous web agent for product research; runs asynchronously and spends credits.',
  },
  {
    id: 'custom',
    label: 'Other OpenAI-compatible API',
    protocol: 'openai_chat',
    base_url: '',
    default_model: '',
    domains: ['research', 'drafting'],
    env_names: [],
    key_hint: '…',
    docs: '',
    note: 'Any endpoint exposing /chat/completions with a Bearer API key (Fireworks, GitHub Models, Ollama, …).',
  },
];

export function getPreset(id: string): ProviderPreset {
  return PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];
}

export function envForPreset(preset: ProviderPreset, name: string): string {
  const slug = String(name || preset.id)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30) || 'AI';
  const base = `AI_${slug}_API_KEY`;
  return [base, ...preset.env_names].filter((v, i, a) => a.indexOf(v) === i)[0] ?? base;
}

/** Finds the first environment variable among candidates that holds a non-empty key. */
export function findEnvKey(names: string[]): { name: string; value: string } | null {
  for (const name of names) {
    const value = process.env[name];
    if (value && value.trim()) return { name, value: value.trim() };
  }
  return null;
}

export function envCandidatesForRow(row: Pick<AiProviderRow, 'preset' | 'api_key_env' | 'name'>): string[] {
  const preset = getPreset(row.preset);
  const list: string[] = [];
  if (row.api_key_env) list.push(row.api_key_env);
  if (preset.env_names.length) list.push(...preset.env_names);
  if (!list.length) list.push(envForPreset(preset, row.name));
  return list.filter((v, i, a) => a.indexOf(v) === i);
}

export function isOnCooldown(row: Pick<AiProviderRow, 'cooldown_until'>, now = Date.now()): boolean {
  return Boolean(row.cooldown_until && new Date(row.cooldown_until).getTime() > now);
}

export function toSafeProvider(row: AiProviderRuntime, now = Date.now()): SafeAiProvider {
  let status: SafeAiProvider['status'];
  if (!row.enabled) status = 'disabled';
  else if (!row.key) status = 'needs_key';
  else if (row.status === 'exhausted') status = 'exhausted';
  else if (isOnCooldown(row, now)) status = 'cooldown';
  else status = row.status;
  return {
    id: row.id,
    name: row.name,
    preset: row.preset,
    protocol: row.protocol,
    base_url: row.base_url,
    model: row.model,
    domains: row.domains,
    priority: row.priority,
    enabled: row.enabled,
    status,
    status_detail: row.status_detail,
    retryable: status === 'cooldown' || status === 'exhausted' || status === 'error',
    cooldown_until: row.cooldown_until,
    last_used_at: row.last_used_at,
    last_checked_at: row.last_checked_at,
    last_error: row.last_error,
    last_latency_ms: row.last_latency_ms,
    credits_remaining: row.credits_remaining === null || row.credits_remaining === undefined ? null : Number(row.credits_remaining),
    success_count: row.success_count,
    fail_count: row.fail_count,
    has_key: Boolean(row.key),
    key_source: row.key_source,
    key_env: row.key_env_effective,
    key_hint: row.api_key_hint,
    config: row.config ?? {},
    created_at: row.created_at,
  };
}

export function providerReady(row: SafeAiProvider): boolean {
  return row.status === 'ready';
}

/** A recovered provider (cooldown/credit window elapsed) becomes a candidate again. */
export function recoveredFromWindow(row: SafeAiProvider, now = Date.now()): boolean {
  if (row.status !== 'cooldown' && row.status !== 'exhausted') return false;
  if (!row.cooldown_until) return false;
  return new Date(row.cooldown_until).getTime() <= now;
}

export function isAvailableForDomain(row: SafeAiProvider, domain: AiDomain, now = Date.now()): boolean {
  if (!row.enabled || !row.has_key || !row.domains.includes(domain)) return false;
  if (row.status === 'ready' || row.status === 'untested') return true;
  return recoveredFromWindow(row, now);
}

/**
 * Orders candidates for a domain: ready providers first (lowest priority number wins,
 * then the least recently used so equal-priority keys share the load), then untested
 * providers, then providers whose cooldown / credit window has elapsed.
 */
export function sortForDomain(rows: SafeAiProvider[], domain: AiDomain, now = Date.now()): SafeAiProvider[] {
  const rank = (r: SafeAiProvider) => (r.status === 'ready' ? 0 : r.status === 'untested' ? 1 : 2);
  return rows
    .filter((r) => isAvailableForDomain(r, domain, now))
    .sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (rank(a) === 0) {
        const la = a.last_used_at ? new Date(a.last_used_at).getTime() : 0;
        const lb = b.last_used_at ? new Date(b.last_used_at).getTime() : 0;
        if (la !== lb) return la - lb;
      }
      return a.created_at.localeCompare(b.created_at);
    });
}

export function protocolForPreset(id: string): AiProtocol {
  return id === 'manus' ? 'manus_agent' : 'openai_chat';
}
