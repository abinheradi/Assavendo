-- Coupons : la limite d'utilisation était calculée, jamais réservée.
--
-- `av_get_coupon` renvoie `redemption_count` = nombre de lignes de `coupon_redemptions`, et la
-- vérification se fait au calcul du panier. Mais l'enregistrement de l'utilisation n'arrivait
-- qu'à la livraison, et rien ne l'empêchait d'être écrit deux fois : deux paiements simultanés
-- sous la dernière place passaient tous les deux, et un nouveau passage de la livraison pouvait
-- compter la même commande deux fois — gonflant le compteur et bloquant le coupon trop tôt.
--
-- Correctifs : une contrainte (une commande = une utilisation) et une fonction qui décide et
-- écrit dans la même transaction, sous verrou de la ligne du coupon.

create unique index if not exists coupon_redemptions_coupon_order_key
  on public.coupon_redemptions (coupon_id, order_id)
  where order_id is not null;

create or replace function public.av_redeem_coupon(
  p_code text,
  p_order_id uuid,
  p_customer_id uuid,
  p_email text,
  p_amount_minor bigint,
  p_currency text
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  coupon public.coupons%rowtype;
  used integer;
begin
  select * into coupon from public.coupons
   where code = upper(btrim(coalesce(p_code, '')))
   for update;
  if not found then
    return 'unknown_coupon';
  end if;

  /* Idempotence : une même commande ne consomme qu'une place, quel que soit le nombre de
     passages de la livraison (webhook rejoué, page de confirmation). */
  if exists (select 1 from public.coupon_redemptions r where r.coupon_id = coupon.id and r.order_id = p_order_id) then
    return 'already_redeemed';
  end if;

  select count(*) into used from public.coupon_redemptions r where r.coupon_id = coupon.id;
  if coupon.max_redemptions is not null and used >= coupon.max_redemptions then
    return 'limit_reached';
  end if;

  insert into public.coupon_redemptions (coupon_id, order_id, customer_id, customer_email, amount_minor, currency)
  values (coupon.id, p_order_id, p_customer_id, p_email, greatest(0, coalesce(p_amount_minor, 0)), upper(coalesce(p_currency, 'EUR')))
  on conflict (coupon_id, order_id) do nothing;

  return 'ok';
end;
$function$;

revoke all on function public.av_redeem_coupon(text, uuid, uuid, text, bigint, text) from public;
grant execute on function public.av_redeem_coupon(text, uuid, uuid, text, bigint, text) to service_role;
