-- Les quatre fonctions ci-dessous sont appelées uniquement par le serveur, avec la clé de
-- service. Pourtant PostgreSQL accorde EXECUTE à PUBLIC par défaut : elles étaient donc
-- joignables en direct via PostgREST avec la clé anonyme, en contournant la limitation de débit
-- et les vérifications de la route.
--   · av_lookup_order       révélait les commandes par numéro + e-mail (énumération) ;
--   · av_redeem_coupon      laissait consommer la place d'un code sur une commande arbitraire ;
--   · av_claim_stripe_event laissait bloquer un événement Stripe avant sa livraison légitime.
do $$
declare fn text;
begin
  foreach fn in array array['av_lookup_order', 'av_redeem_coupon', 'av_claim_stripe_event', 'av_release_stripe_event'] loop
    execute format('revoke all on function public.%I from public', fn);
    execute format('revoke all on function public.%I from anon', fn);
    execute format('revoke all on function public.%I from authenticated', fn);
    execute format('grant execute on function public.%I to service_role', fn);
  end loop;
end $$;
