-- ⚠️ ORDRE DE DÉPLOIEMENT
-- Le code en production (branche main) appelle encore plusieurs de ces fonctions avec la clé
-- publique. Les révoquer avant que le correctif ne soit déployé coupait le suivi de commande,
-- le formulaire de contact et les codes promo du site en ligne. Cette migration a donc été
-- appliquée, puis les fonctions utilisées par la version en production ont été temporairement
-- réouvertes (voir docs/AUDIT_FINAL_2026-12-21.md §7.6).
-- **Après la fusion de la branche, relancer cette migration** : elle est idempotente et referme
-- les accès. Rien d'autre à faire.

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
