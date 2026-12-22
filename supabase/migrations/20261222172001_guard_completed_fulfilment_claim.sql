-- Empêche une reprise concurrente d'acquérir le bail d'une commande déjà clôturée.
-- Compatible avec les commandes existantes : aucune donnée n'est modifiée.

create or replace function public.av_claim_order_fulfilment(
  p_order uuid,
  p_lease_seconds integer default 300
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid := gen_random_uuid();
  v_until timestamptz;
begin
  update public.orders o
     set fulfilment_lease_owner = v_owner,
         fulfilment_lease_until = now() + make_interval(secs => greatest(p_lease_seconds, 60))
   where o.id = p_order
     and o.payment_status = 'paid'
     and o.fulfilment_completed_at is null
     and (o.fulfilment_lease_until is null or o.fulfilment_lease_until < now())
  returning o.fulfilment_lease_until into v_until;

  if v_until is null then
    return jsonb_build_object('claimed', false);
  end if;

  return jsonb_build_object('claimed', true, 'owner', v_owner, 'until', v_until);
end
$$;

revoke all on function public.av_claim_order_fulfilment(uuid, integer) from public;
revoke all on function public.av_claim_order_fulfilment(uuid, integer) from anon, authenticated;
grant execute on function public.av_claim_order_fulfilment(uuid, integer) to service_role;

comment on function public.av_claim_order_fulfilment(uuid, integer) is
  'Réclame exclusivement une commande payée dont la livraison n''est pas terminée et dont aucun bail actif n''est détenu.';
