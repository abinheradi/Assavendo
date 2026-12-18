/* Shared types for the admin AI automation layer (provider registry, runs, drafts). */

export type AiDomain = 'research' | 'drafting';
export const AI_DOMAINS: AiDomain[] = ['research', 'drafting'];

export type AiProtocol = 'openai_chat' | 'manus_agent';

export type AiRunStatus = 'queued' | 'running' | 'awaiting_agent' | 'succeeded' | 'partial' | 'failed' | 'cancelled';
export type AiRunStage = 'research' | 'drafting' | 'done';

export type AiFailureKind =
  | 'auth'
  | 'credits'
  | 'rate_limit'
  | 'model'
  | 'config'
  | 'request'
  | 'parse'
  | 'transient';

export interface AiFailure {
  kind: AiFailureKind;
  message: string;
  status?: number;
  retryAfterSec?: number;
}

export interface AiProviderRow {
  id: string;
  name: string;
  preset: string;
  protocol: AiProtocol;
  base_url: string;
  model: string;
  api_key_env: string | null;
  api_key_enc: string | null;
  api_key_hint: string | null;
  domains: string[];
  priority: number;
  enabled: boolean;
  status: 'untested' | 'ready' | 'cooldown' | 'exhausted' | 'error';
  status_detail: string | null;
  cooldown_until: string | null;
  last_used_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  last_latency_ms: number | null;
  credits_remaining: number | string | null;
  success_count: number;
  fail_count: number;
  requests_count: number;
  tokens_used: number | string;
  cost_usd: number | string;
  key_fingerprint: string | null;
  config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** Provider row enriched with the resolved secret (never leaves the server). */
export interface AiProviderRuntime extends AiProviderRow {
  key: string | null;
  key_source: 'stored' | 'env' | null;
  key_env_effective: string | null;
}

export interface SafeAiProvider {
  id: string;
  name: string;
  preset: string;
  protocol: AiProtocol;
  base_url: string;
  model: string;
  domains: string[];
  priority: number;
  enabled: boolean;
  status: 'ready' | 'cooldown' | 'exhausted' | 'error' | 'untested' | 'disabled' | 'needs_key';
  status_detail: string | null;
  retryable: boolean;
  cooldown_until: string | null;
  last_used_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  last_latency_ms: number | null;
  credits_remaining: number | null;
  success_count: number;
  fail_count: number;
  requests_count: number;
  tokens_used: number;
  cost_usd: number;
  has_key: boolean;
  key_source: 'stored' | 'env' | null;
  key_env: string | null;
  key_hint: string | null;
  config: Record<string, unknown>;
  created_at: string;
}

export interface AiRunRow {
  id: string;
  kind: string;
  status: AiRunStatus;
  stage: AiRunStage;
  supplier_id: string | null;
  category_id: string | null;
  brief: string;
  options: Record<string, unknown>;
  progress: Record<string, unknown>;
  candidates: ResearchCandidate[];
  result_summary: string | null;
  error: string | null;
  trigger_source: string;
  requested_by: string | null;
  provider_id: string | null;
  draft_provider_id: string | null;
  agent_task_id: string | null;
  agent_task_url: string | null;
  trail: TrailEntry[];
  log: LogEntry[];
  drafts_created: number;
  requests: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number | string;
  lock_epoch: number | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResearchCandidate {
  title: string;
  summary: string;
  source_url: string | null;
  image_url: string | null;
  /** Every product image displayed on the source page (first = main image). */
  image_urls?: string[];
  /** Every product video displayed on the source page (mp4/webm). */
  video_urls?: string[];
  supplier_sku: string | null;
  cost_price: number | null;
  currency: string | null;
  moq: number | null;
  lead_time_days: number | null;
  /** Parameters exactly as displayed on the source page (one "name: value" per line). */
  specs: string;
  category_slug: string | null;
  /** Category labels as the supplier names them, most specific first. */
  supplier_categories?: string[];
  /** Volume price ladder shown by the supplier ("from 40 units: 11.11"). */
  price_tiers?: Array<{ min_quantity: number; max_quantity: number | null; unit_price: number }>;
  /** Colour/size/… options offered by the supplier. */
  variants?: Array<{ name: string; sku: string | null; price: number | null; attributes?: Record<string, string> }>;
}

export interface DraftItem {
  index: number;
  title_en: string;
  title_fr: string;
  short_description_en: string;
  short_description_fr: string;
  description_en: string;
  description_fr: string;
  tags: string[];
  sku: string | null;
  unit_label: string;
  category_slug: string | null;
  suggested_price: number | null;
  image_url: string | null;
}

export interface TrailEntry {
  at: string;
  stage: 'research' | 'drafting';
  domain: AiDomain;
  provider_id: string | null;
  provider: string;
  model: string;
  outcome: 'success' | 'failed' | 'skipped';
  kind?: string;
  error?: string;
  ms?: number;
  tokens?: number;
  cost_usd?: number;
}

export interface LogEntry {
  at: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}
