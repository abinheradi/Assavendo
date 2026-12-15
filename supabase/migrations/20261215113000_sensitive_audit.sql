-- Record security-relevant mutations without copying PII or secret values into the audit trail.
create or replace function public.audit_sensitive_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  before_row jsonb;
  after_row jsonb;
  row_id text;
  changed_keys jsonb;
begin
  if tg_op <> 'INSERT' then before_row := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then after_row := to_jsonb(new); end if;
  row_id := coalesce(after_row->>'id', after_row->>'key', before_row->>'id', before_row->>'key');

  if tg_op = 'INSERT' then
    select coalesce(jsonb_agg(key order by key), '[]'::jsonb)
      into changed_keys from jsonb_object_keys(after_row) as keys(key)
      where key <> 'api_secret_ref';
  elsif tg_op = 'DELETE' then
    select coalesce(jsonb_agg(key order by key), '[]'::jsonb)
      into changed_keys from jsonb_object_keys(before_row) as keys(key)
      where key <> 'api_secret_ref';
  else
    select coalesce(jsonb_agg(coalesce(n.key, o.key) order by coalesce(n.key, o.key)), '[]'::jsonb)
      into changed_keys
      from jsonb_each(after_row) n
      full join jsonb_each(before_row) o using (key)
      where n.value is distinct from o.value and coalesce(n.key, o.key) <> 'api_secret_ref';
  end if;

  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    row_id,
    jsonb_build_object('changed_keys', changed_keys)
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.audit_sensitive_row_change() from public;

drop trigger if exists audit_products_changes on public.products;
create trigger audit_products_changes after insert or update or delete on public.products
for each row execute function public.audit_sensitive_row_change();
drop trigger if exists audit_supplier_changes on public.suppliers;
create trigger audit_supplier_changes after insert or update or delete on public.suppliers
for each row execute function public.audit_sensitive_row_change();
drop trigger if exists audit_store_setting_changes on public.store_settings;
create trigger audit_store_setting_changes after insert or update or delete on public.store_settings
for each row execute function public.audit_sensitive_row_change();
drop trigger if exists audit_order_changes on public.orders;
create trigger audit_order_changes after insert or update or delete on public.orders
for each row execute function public.audit_sensitive_row_change();
