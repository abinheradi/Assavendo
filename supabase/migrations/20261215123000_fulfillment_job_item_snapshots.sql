alter table public.fulfillment_jobs add column items_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(items_snapshot)='array');
