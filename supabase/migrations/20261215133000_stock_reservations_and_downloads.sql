-- Temporary stock reservations (started at checkout, expire automatically), public
-- availability view, and atomic digital download consumption.

create table if not exists public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity numeric(12,3) not null check (quantity > 0),
  status text not null default 'active' check (status in ('active','committed','released')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists stock_reservations_order_idx on public.stock_reservations(order_id);
create index if not exists stock_reservations_lookup_idx on public.stock_reservations(product_id, status, expires_at);

alter table public.stock_reservations enable row level security;
drop policy if exists "admins read stock reservations" on public.stock_reservations;
create policy "admins read stock reservations" on public.stock_reservations for select to authenticated
  using (public.is_admin());

create or replace view public.product_availability as
  select p.id as product_id,
         p.inventory_count,
         coalesce(sum(r.quantity) filter (where r.status = 'active' and r.expires_at > now()), 0) as reserved_quantity
    from public.products p
    left join public.stock_reservations r on r.product_id = p.id
   where p.status = 'published'
   group by p.id, p.inventory_count;
grant select on public.product_availability to anon, authenticated;

create or replace function public.av_reserve_inventory(p_order uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  item jsonb;
  v_product uuid;
  v_qty numeric;
  v_inv int;
  v_track boolean;
  v_backorder boolean;
  v_reserved numeric;
  v_ttl int := 15;
  v_count int := 0;
begin
  select coalesce((value #>> '{}')::int, 15) into v_ttl from public.store_settings where key = 'reservation_ttl_minutes';
  v_ttl := greatest(5, least(coalesce(v_ttl, 15), 120));
  if p_items is null or jsonb_typeof(p_items) <> 'array' then return jsonb_build_object('reserved', 0); end if;
  for item in select * from jsonb_array_elements(p_items) loop
    v_product := (item->>'product_id')::uuid;
    v_qty := (item->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then continue; end if;
    select inventory_count, track_inventory, backorder_allowed into v_inv, v_track, v_backorder
      from public.products where id = v_product for update;
    if not found or not coalesce(v_track, false) or v_backorder or v_inv is null then continue; end if;
    select coalesce(sum(quantity), 0) into v_reserved from public.stock_reservations
      where product_id = v_product and status = 'active' and expires_at > now() and order_id <> p_order;
    if (v_inv - v_reserved) < v_qty then
      raise exception 'insufficient_stock:%', v_product using errcode = 'P0001';
    end if;
    insert into public.stock_reservations(order_id, product_id, quantity, expires_at)
      values (p_order, v_product, v_qty, now() + make_interval(mins => v_ttl));
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('reserved', v_count, 'ttl_minutes', v_ttl);
end $$;

create or replace function public.av_commit_order_stock(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select product_id, quantity from public.stock_reservations where order_id = p_order and status = 'active' loop
    update public.products
       set inventory_count = greatest(coalesce(inventory_count, 0) - ceil(r.quantity)::int, 0), updated_at = now()
     where id = r.product_id and track_inventory = true;
    n := n + 1;
  end loop;
  update public.stock_reservations set status = 'committed' where order_id = p_order and status = 'active';
  return jsonb_build_object('committed', n);
end $$;

create or replace function public.av_release_order_stock(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update public.stock_reservations set status = 'released' where order_id = p_order and status = 'active';
  return jsonb_build_object('released', true);
end $$;

create or replace function public.av_consume_download(p_token uuid, p_ip_hash text default null, p_user_agent text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.download_grants%rowtype; f public.product_files%rowtype; v_reason text := null;
begin
  select * into g from public.download_grants where token = p_token for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if g.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  if g.expires_at is not null and g.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if g.max_downloads is not null and g.download_count >= g.max_downloads then return jsonb_build_object('ok', false, 'reason', 'limit_reached'); end if;
  select * into f from public.product_files where id = g.file_id;
  if not found or not f.active then return jsonb_build_object('ok', false, 'reason', 'file_unavailable'); end if;
  update public.download_grants
     set download_count = download_count + 1, last_download_at = now()
   where id = g.id;
  insert into public.download_events(grant_id, ip_hash, user_agent)
    values (g.id, p_ip_hash, left(p_user_agent, 300));
  return jsonb_build_object('ok', true, 'bucket', f.storage_bucket, 'path', f.storage_path, 'title', g.title, 'version', f.version);
end $$;

revoke all on function public.av_reserve_inventory(uuid, jsonb) from public;
revoke all on function public.av_commit_order_stock(uuid) from public;
revoke all on function public.av_release_order_stock(uuid) from public;
revoke all on function public.av_consume_download(uuid, text, text) from public;
grant execute on function public.av_reserve_inventory(uuid, jsonb) to service_role;
grant execute on function public.av_commit_order_stock(uuid) to service_role;
grant execute on function public.av_release_order_stock(uuid) to service_role;
grant execute on function public.av_consume_download(uuid, text, text) to service_role;

insert into public.store_settings(key, value) values ('reservation_ttl_minutes', '15'::jsonb)
on conflict (key) do nothing;
