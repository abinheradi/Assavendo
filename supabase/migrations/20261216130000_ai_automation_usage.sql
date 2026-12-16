-- AI automation, second pass: usage / billing counters, key fingerprints and an expanded
-- preset list. Purely additive: existing rows keep working with zeroed counters.

-- 1) Per-provider counters (reliability + requests + tokens + cost when the API reports it).
alter table public.ai_providers
  add column if not exists requests_count bigint not null default 0,
  add column if not exists tokens_used bigint not null default 0,
  add column if not exists cost_usd numeric(14,6) not null default 0;

-- 2) Fingerprint of the key that was last tested successfully. When an environment
--    variable changes, the provider falls back to "untested" until it is tested again.
alter table public.ai_providers
  add column if not exists key_fingerprint text;

-- 3) Per-run usage totals (shown in the run detail and in the header statistics).
alter table public.ai_runs
  add column if not exists requests int not null default 0,
  add column if not exists tokens_in bigint not null default 0,
  add column if not exists tokens_out bigint not null default 0,
  add column if not exists cost_usd numeric(14,6) not null default 0;

-- 4) Preset list is now: any OpenAI-compatible endpoint (custom) plus named presets.
--    The original list stays valid; nothing to relax. Index the counters for cheap ordering.
create index if not exists ai_providers_cost_idx on public.ai_providers(cost_usd desc) where cost_usd > 0;

-- 5) High-frequency counter columns are intentionally NOT part of the audit trigger columns
--    (they are not configuration); the existing audit_ai_provider_changes trigger is unchanged.
