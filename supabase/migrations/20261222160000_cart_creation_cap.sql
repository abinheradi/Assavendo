-- Plafond global de création de paniers.
--
-- Vérification finale (22 décembre 2026), point « RPC publiques » : `av_cart_id(p_token, true)`
-- crée un panier pour n'importe quel jeton fourni. Le quota par jeton posé par
-- `20261222150000_supplier_fulfilment_leases` (300 opérations/minute) empêche un script de
-- marteler **un** panier, mais pas d'en créer des milliers avec des jetons différents : chaque
-- création ajoute une ligne à `carts`, et la table grossit sans limite.
--
-- Le plafond ci-dessous ne s'applique qu'à la **création** : lire, modifier ou vider un panier
-- existant continue de fonctionner même pendant une attaque. Une boutique qui reçoit plus de
-- 600 nouvelles sessions de panier par minute est de toute façon sous attaque : refuser les
-- créations est le comportement attendu, et le message d'erreur est explicite.

create or replace function public.av_cart_id(p_token uuid, p_create boolean default true)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_allowed boolean;
begin
  if p_token is not null then
    select allowed into v_allowed
      from public.av_rate_limit_hit('cart:' || p_token::text, 60000, 300);
    if not coalesce(v_allowed, true) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
  end if;

  if v_uid is not null then
    select id into v_id from public.carts where user_id = v_uid and status = 'active' limit 1;
    if v_id is null and p_create then
      select allowed into v_allowed
        from public.av_rate_limit_hit('cart:create:global', 60000, 600);
      if not coalesce(v_allowed, true) then
        raise exception 'cart_creation_limited' using errcode = 'P0001';
      end if;
      begin
        insert into public.carts(user_id) values (v_uid) returning id into v_id;
      exception when unique_violation then
        select id into v_id from public.carts where user_id = v_uid and status = 'active' limit 1;
      end;
    end if;
  else
    if p_token is null then raise exception 'guest_token_required' using errcode = '22023'; end if;
    select id into v_id from public.carts where guest_token = p_token and status = 'active' limit 1;
    if v_id is null and p_create then
      select allowed into v_allowed
        from public.av_rate_limit_hit('cart:create:global', 60000, 600);
      if not coalesce(v_allowed, true) then
        raise exception 'cart_creation_limited' using errcode = 'P0001';
      end if;
      begin
        insert into public.carts(guest_token) values (p_token) returning id into v_id;
      exception when unique_violation then
        select id into v_id from public.carts where guest_token = p_token and status = 'active' limit 1;
      end;
    end if;
  end if;
  return v_id;
end $$;

revoke all on function public.av_cart_id(uuid, boolean) from public;
revoke all on function public.av_cart_id(uuid, boolean) from anon, authenticated;
grant execute on function public.av_cart_id(uuid, boolean) to service_role;

comment on function public.av_cart_id(uuid, boolean) is
  'Résout (ou crée) le panier du client. Quota par jeton et plafond global de création ; lecture et modification d’un panier existant restent possibles pendant une attaque.';
