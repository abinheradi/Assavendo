-- Checkout diagnostics: every failed (and successful) attempt is recorded so a
-- production failure can be explained without server logs. Service-role only.
create table if not exists public.checkout_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  stage text not null,
  ok boolean not null default false,
  quote_id uuid,
  order_id uuid,
  locale text,
  status_code integer,
  message text,
  detail jsonb
);

create index if not exists checkout_events_created_at_idx on public.checkout_events (created_at desc);
create index if not exists checkout_events_ok_idx on public.checkout_events (ok, created_at desc);

alter table public.checkout_events enable row level security;

-- Administrators may read the trail from the dashboard; nobody writes from the client.
drop policy if exists "admins read checkout events" on public.checkout_events;
create policy "admins read checkout events" on public.checkout_events
  for select to authenticated using (public.is_admin());
