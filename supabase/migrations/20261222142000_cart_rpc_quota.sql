-- Seconde passe d'audit (22 décembre 2026) — quota au niveau de la RPC panier.
--
-- Les RPC panier sont publiques par construction (le jeton de panier est la capacité). Elles sont
-- appelables directement via PostgREST, donc sans passer par la limitation des routes Next : un
-- script pouvait marteler `av_cart_add` indéfiniment. Le compteur partagé (déjà utilisé par les
-- routes) est appelé ici aussi, par panier : 120 écritures par minute et par panier, très
-- au-dessus d'un usage humain, très en dessous d'un script.
--
-- Limite assumée : un script qui crée un panier neuf à chaque requête n'est arrêté que par la
-- limitation par adresse des routes. Ce quota protège la boucle sur un même panier.

create or replace function public.av_cart_add(
  p_token uuid,
  p_product_id uuid,
  p_variant_id uuid,
  p_quantity numeric,
  p_customer_input text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cart uuid; v_key text; v_ok boolean := false; v_kind text; v_variant uuid; v_input text;
  v_allowed boolean;
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity > 100000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  select allowed into v_allowed
    from public.av_rate_limit_hit('cart:add:' || coalesce(p_token::text, 'anon'), 60000, 120);
  if not coalesce(v_allowed, true) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select true, customer_input_kind into v_ok, v_kind
    from public.products p
   where p.id = p_product_id
     and p.status = 'published'
     and p.visible
     and not p.b2b_only
     and (p.publish_at is null or p.publish_at <= now())
     and (p.unpublish_at is null or p.unpublish_at > now());
  if not coalesce(v_ok, false) then
    raise exception 'product_unavailable' using errcode = 'P0002';
  end if;
  if p_variant_id is not null then
    select id into v_variant from public.product_variants
      where id = p_variant_id and product_id = p_product_id and active;
    if v_variant is null then raise exception 'variant_unavailable' using errcode = 'P0002'; end if;
  end if;
  v_input := public.av_normalize_customer_input(v_kind, p_customer_input);
  if v_kind is not null and v_input is null then
    raise exception 'customer_input_required' using errcode = '22023';
  end if;
  v_cart := public.av_cart_id(p_token, true);
  v_key := p_product_id::text || ':' || coalesce(p_variant_id::text, 'base')
    || case when v_input is null then '' else ':' || md5(v_input) end;
  insert into public.cart_items(cart_id, product_id, variant_id, line_key, quantity, customer_input)
    values (v_cart, p_product_id, p_variant_id, v_key, p_quantity, v_input)
    on conflict (cart_id, line_key) do update
      set quantity = least(public.cart_items.quantity + excluded.quantity, 100000), updated_at = now();
  return public.av_cart_json(v_cart);
end $$;

revoke all on function public.av_cart_add(uuid, uuid, uuid, numeric, text) from public;
revoke all on function public.av_cart_add(uuid, uuid, uuid, numeric, text) from anon, authenticated;
grant execute on function public.av_cart_add(uuid, uuid, uuid, numeric, text) to anon, authenticated, service_role;
