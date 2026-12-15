-- Pausing a supplier must atomically stop its live physical listings and shipping quotes.
create or replace function public.pause_supplier_fulfilment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status <> 'active' and old.status = 'active' then
    update public.products set active = false, updated_at = now()
      where supplier_id = new.id and kind = 'physical' and active = true;
    update public.shipping_zones set active = false, updated_at = now()
      where supplier_id = new.id and active = true;
  end if;
  return new;
end;
$$;
revoke all on function public.pause_supplier_fulfilment() from public;
drop trigger if exists pause_supplier_fulfilment_after_status_change on public.suppliers;
create trigger pause_supplier_fulfilment_after_status_change
after update of status on public.suppliers
for each row execute function public.pause_supplier_fulfilment();
