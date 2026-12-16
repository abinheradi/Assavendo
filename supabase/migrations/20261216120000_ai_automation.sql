-- AI automation: multi-provider registry (OpenAI-compatible chat APIs + Manus agent API)
-- with automatic failover on errors / exhausted credit, product research runs and
-- bilingual draft preparation. Keys entered in the admin are encrypted server-side
-- (AES-256-GCM in the app layer) and never returned in clear by the admin API.

create table if not exists public.ai_providers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  preset text not null default 'custom' check (preset in (
    'openrouter','deepseek','groq','gemini','mistral','together','cerebras','sambanova',
    'nvidia','moonshot','qwen','manus','custom'
  )),
  protocol text not null default 'openai_chat' check (protocol in ('openai_chat','manus_agent')),
  base_url text not null default '',
  model text not null default '',
  api_key_env text,
  api_key_enc text,
  api_key_hint text,
  domains text[] not null default array['drafting']::text[]
    check (cardinality(domains) between 1 and 2 and domains <@ array['research','drafting']::text[]),
  priority int not null default 100 check (priority between 0 and 1000),
  enabled boolean not null default true,
  status text not null default 'untested' check (status in ('untested','ready','cooldown','exhausted','error')),
  status_detail text,
  cooldown_until timestamptz,
  last_used_at timestamptz,
  last_checked_at timestamptz,
  last_error text,
  last_latency_ms int,
  credits_remaining numeric,
  success_count int not null default 0,
  fail_count int not null default 0,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_providers_enabled_idx on public.ai_providers(enabled, priority);
create index if not exists ai_providers_domains_idx on public.ai_providers using gin(domains);

create table if not exists public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'supplier_research' check (kind in ('supplier_research')),
  status text not null default 'queued' check (status in (
    'queued','running','awaiting_agent','succeeded','partial','failed','cancelled'
  )),
  stage text not null default 'research' check (stage in ('research','drafting','done')),
  supplier_id uuid references public.suppliers(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  brief text not null default '',
  options jsonb not null default '{}'::jsonb,
  progress jsonb not null default '{}'::jsonb,
  candidates jsonb not null default '[]'::jsonb,
  result_summary text,
  error text,
  trigger_source text not null default 'manual' check (trigger_source in ('manual','cron')),
  requested_by uuid references public.profiles(id) on delete set null,
  provider_id uuid references public.ai_providers(id) on delete set null,
  draft_provider_id uuid references public.ai_providers(id) on delete set null,
  agent_task_id text,
  agent_task_url text,
  trail jsonb not null default '[]'::jsonb,
  log jsonb not null default '[]'::jsonb,
  drafts_created int not null default 0,
  lock_epoch bigint,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_runs_created_idx on public.ai_runs(created_at desc);
create index if not exists ai_runs_status_idx on public.ai_runs(status, stage);

-- updated_at + audit triggers (keep the existing conventions)
drop trigger if exists touch_ai_providers on public.ai_providers;
create trigger touch_ai_providers before update on public.ai_providers
  for each row execute function public.touch_updated_at();
drop trigger if exists touch_ai_runs on public.ai_runs;
create trigger touch_ai_runs before update on public.ai_runs
  for each row execute function public.touch_updated_at();

-- Audit configuration changes (key material column is listed by name only, never values).
drop trigger if exists audit_ai_provider_changes on public.ai_providers;
create trigger audit_ai_provider_changes
  after insert or delete or update of name, preset, protocol, base_url, model, api_key_env, api_key_enc,
    api_key_hint, domains, priority, enabled, config
  on public.ai_providers
  for each row execute function public.audit_sensitive_row_change();

-- Row Level Security: administrators only. The service role bypasses RLS (server + cron).
alter table public.ai_providers enable row level security;
alter table public.ai_runs enable row level security;

drop policy if exists "admins manage ai providers" on public.ai_providers;
create policy "admins manage ai providers" on public.ai_providers
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins manage ai runs" on public.ai_runs;
create policy "admins manage ai runs" on public.ai_runs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on table public.ai_providers from anon;
revoke all on table public.ai_runs from anon;
