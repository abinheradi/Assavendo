/* Provider catalogue for the admin AI automation: protocols, defaults and env-key resolution. */

import type { AiDomain, AiProviderRow, AiProviderRuntime, AiProtocol, SafeAiProvider } from './types';
import { isReservedEnvName } from './crypto';

export interface ProviderPreset {
  id: string;
  label: string;
  protocol: AiProtocol;
  base_url: string;
  default_model: string;
  /** Other models offered in the picker (default_model is always proposed first). */
  suggested_models: string[];
  domains: AiDomain[];
  /** Vercel/Supabase environment variable names checked, in order, for the key. */
  env_names: string[];
  key_hint: string;
  docs: string;
  note: string;
}

/* Models have a short life: env names accept the common spellings people actually set
   (OPENROUTER_API_KEY, OPENROUTER_KEY, AI_OPENROUTER_API_KEY, GROQ_KEY…). */
const enc = (...names: string[]): string[] => {
  const out: string[] = [];
  for (const name of names) {
    const base = name.replace(/_API_KEY$|_KEY$/, '');
    for (const candidate of [name, `${base}_API_KEY`, `${base}_KEY`, `AI_${base}_API_KEY`, `AI_${base}_KEY`, `AI_${base}`]) {
      if (!out.includes(candidate)) out.push(candidate);
    }
  }
  return out;
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai_chat',
    base_url: 'https://openrouter.ai/api/v1',
    default_model: 'openrouter/free',
    suggested_models: ['openrouter/free'],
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
    default_model: 'deepseek-v4-flash',
    suggested_models: ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-chat'],
    domains: ['research', 'drafting'],
    env_names: enc('DEEPSEEK_API_KEY'),
    key_hint: 'sk-…',
    docs: 'platform.deepseek.com/api_keys',
    note: 'Low-cost models; balance is checked before each call. deepseek-chat is an alias kept for older accounts.',
  },
  {
    id: 'groq',
    label: 'Groq',
    protocol: 'openai_chat',
    base_url: 'https://api.groq.com/openai/v1',
    default_model: 'openai/gpt-oss-120b',
    suggested_models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'],
    domains: ['research', 'drafting'],
    env_names: enc('GROQ_API_KEY'),
    key_hint: 'gsk_…',
    docs: 'console.groq.com/keys',
    note: 'Very fast free-tier inference. Reasoning models: completion tokens include thinking, so budgets are raised automatically.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'openai_chat',
    base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    default_model: 'gemini-3.8-flash',
    suggested_models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash'],
    domains: ['research', 'drafting'],
    env_names: enc('GEMINI_API_KEY', 'GOOGLE_API_KEY'),
    key_hint: 'AIza…',
    docs: 'aistudio.google.com/apikey',
    note: 'OpenAI-compatible endpoint; Google moves model ids often — use the model list button to see what your key can call.',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    protocol: 'openai_chat',
    base_url: 'https://api.mistral.ai/v1',
    default_model: 'mistral-small-latest',
    suggested_models: ['mistral-small-latest', 'open-mistral-nemo', 'mistral-medium-latest'],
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
    default_model: 'openai/gpt-oss-120b',
    suggested_models: ['openai/gpt-oss-120b', 'meta-llama/Llama-3.3-70B-Instruct-Turbo'],
    domains: ['research', 'drafting'],
    env_names: enc('TOGETHER_API_KEY'),
    key_hint: '…',
    docs: 'api.together.xyz/settings/api-keys',
    note: 'Prepaid account ($5–$15 minimum); free endpoints rotate — pick from the live model list.',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    protocol: 'openai_chat',
    base_url: 'https://api.cerebras.ai/v1',
    default_model: 'gpt-oss-120b',
    suggested_models: ['gpt-oss-120b', 'qwen-3.8-27b'],
    domains: ['research', 'drafting'],
    env_names: enc('CEREBRAS_API_KEY'),
    key_hint: 'csk-…',
    docs: 'cloud.cerebras.ai',
    note: 'Very high tokens/second; the free trial requires a verified payment method and gives $5 of credit.',
  },
  {
    id: 'sambanova',
    label: 'SambaNova Cloud',
    protocol: 'openai_chat',
    base_url: 'https://api.sambanova.ai/v1',
    default_model: 'Meta-Llama-3.3-70B-Instruct',
    suggested_models: ['Meta-Llama-3.3-70B-Instruct', 'gpt-oss-120b', 'MiniMax-M2.7'],
    domains: ['research', 'drafting'],
    env_names: enc('SAMBANOVA_API_KEY'),
    key_hint: '…',
    docs: 'cloud.sambanova.ai/apis',
    note: 'Free API tier; model ids update regularly.',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    protocol: 'openai_chat',
    base_url: 'https://integrate.api.nvidia.com/v1',
    default_model: 'openai/gpt-oss-120b',
    suggested_models: ['openai/gpt-oss-120b', 'moonshotai/kimi-k3.1-pro', 'deepseek-ai/deepseek-v3.2', 'moonshotai/kimi-k2-instruct'],
    domains: ['research', 'drafting'],
    env_names: enc('NVIDIA_API_KEY', 'NVIDIA_NIM_API_KEY'),
    key_hint: 'nvapi-…',
    docs: 'build.nvidia.com',
    note: 'Free hosted models for development and evaluation (rate-limited, ~40 req/min).',
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    protocol: 'openai_chat',
    base_url: 'https://api.moonshot.ai/v1',
    default_model: 'kimi-k3',
    suggested_models: ['kimi-k3', 'kimi-k2.6', 'kimi-k2.7-code'],
    domains: ['research', 'drafting'],
    env_names: enc('MOONSHOT_API_KEY'),
    key_hint: 'sk-…',
    docs: 'platform.kimi.ai',
    note: 'Long-context models. The old moonshot-v1 and kimi-k2.5 ids were sunset on 31 August 2026.',
  },
  {
    id: 'qwen',
    label: 'Qwen (Alibaba DashScope)',
    protocol: 'openai_chat',
    base_url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    default_model: 'qwen-plus',
    suggested_models: ['qwen-plus', 'qwen-flash', 'qwen-max'],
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
    suggested_models: ['standard', 'lite', 'max'],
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
    suggested_models: [],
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
  // Never let a stored name resolve to a server/platform secret (defence in depth:
  // cleanEnvName already rejects them on write, existing rows are filtered here too).
  return list
    .map((v) => String(v).toUpperCase())
    .filter((v) => /^[A-Z][A-Z0-9_]{2,63}$/.test(v) && !isReservedEnvName(v))
    .filter((v, i, a) => a.indexOf(v) === i);
}

export function isOnCooldown(row: Pick<AiProviderRow, 'cooldown_until'>, now = Date.now()): boolean {
  return Boolean(row.cooldown_until && new Date(row.cooldown_until).getTime() > now);
}

/** Effective availability: a cooldown/credit window that has elapsed is ready again. */
function effectiveStatus(row: AiProviderRuntime, now: number): SafeAiProvider['status'] {
  if (!row.enabled) return 'disabled';
  if (!row.key) return 'needs_key';
  if (row.status === 'exhausted') {
    // An exhausted provider becomes eligible again once its reset window has passed.
    if (row.cooldown_until && new Date(row.cooldown_until).getTime() <= now) return 'ready';
    return 'exhausted';
  }
  if (row.status === 'cooldown') return isOnCooldown(row, now) ? 'cooldown' : 'ready';
  return row.status;
}

export function toSafeProvider(row: AiProviderRuntime, now = Date.now()): SafeAiProvider {
  const status = effectiveStatus(row, now);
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
    success_count: Number(row.success_count ?? 0),
    fail_count: Number(row.fail_count ?? 0),
    requests_count: Number(row.requests_count ?? 0),
    tokens_used: Number(row.tokens_used ?? 0) || 0,
    cost_usd: Number(row.cost_usd ?? 0) || 0,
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
