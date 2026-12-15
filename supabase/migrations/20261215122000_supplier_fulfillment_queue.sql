create table public.fulfillment_jobs (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id) on delete cascade,
 supplier_id uuid not null references public.suppliers(id) on delete restrict,
 status text not null default 'pending' check(status in ('pending','submitted','accepted','shipped','delivered','failed','cancelled')),
 supplier_order_ref text,
 tracking_number text,
 tracking_url text,
 last_error text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(order_id,supplier_id)
);
create index fulfillment_jobs_status_created_idx on public.fulfillment_jobs(status,created_at);
alter table public.fulfillment_jobs enable row level security;
create policy "admins read fulfillment jobs" on public.fulfillment_jobs for select to authenticated using (public.is_admin());
create policy "admins update fulfillment jobs" on public.fulfillment_jobs for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins insert fulfillment jobs" on public.fulfillment_jobs for insert to authenticated with check (public.is_admin());
create trigger audit_fulfillment_job_changes after insert or update or delete on public.fulfillment_jobs for each row execute function public.audit_sensitive_row_change();
