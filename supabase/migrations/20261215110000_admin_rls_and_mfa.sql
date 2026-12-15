-- Admin access is determined only by the server-controlled profile role. Client self-updates are constrained to customer.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'); $$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create policy "admins manage products" on public.products for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage categories" on public.categories for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage suppliers" on public.suppliers for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage settings" on public.store_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage exchange rates" on public.exchange_rates for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins read orders" on public.orders for select to authenticated using (public.is_admin());
create policy "admins update orders" on public.orders for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage order items" on public.order_items for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins read profiles" on public.profiles for select to authenticated using (public.is_admin());
create policy "admins read audit log" on public.audit_log for select to authenticated using (public.is_admin());
create policy "admins read stripe events" on public.stripe_events for select to authenticated using (public.is_admin());
