-- Preserve the catalogue list price on each order line so savings (quantity tiers,
-- promotions) remain visible on invoices and in the customer account after price changes.

alter table public.order_items
  add column if not exists list_price_minor bigint check (list_price_minor is null or list_price_minor >= 0);

update public.order_items set list_price_minor = unit_price_minor where list_price_minor is null;

-- Signed, short-lived download links are generated server-side; grants are the only
-- capability. Restrict the token lookup RPC to consumption only (already service_role).
-- Add a helper to expire stale pending orders and release their stock reservations.
create or replace function public.av_release_expired_reservations()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with expired as (
    update public.stock_reservations set status = 'released'
     where status = 'active' and expires_at <= now()
     returning id
  ) select count(*) into n from expired;
  return jsonb_build_object('released', n);
end $$;
revoke all on function public.av_release_expired_reservations() from public;
grant execute on function public.av_release_expired_reservations() to service_role;
