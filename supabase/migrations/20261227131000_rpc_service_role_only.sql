-- ⚠️ ORDRE DE DÉPLOIEMENT
-- Le code en production (branche main) appelle encore plusieurs de ces fonctions avec la clé
-- publique. Les révoquer avant que le correctif ne soit déployé coupait le suivi de commande,
-- le formulaire de contact et les codes promo du site en ligne. Cette migration a donc été
-- appliquée, puis les fonctions utilisées par la version en production ont été temporairement
-- réouvertes (voir docs/AUDIT_FINAL_2026-12-21.md §7.6).
-- **Après la fusion de la branche, relancer cette migration** : elle est idempotente et referme
-- les accès. Rien d'autre à faire.

-- Deuxième passe de moindre privilège : les fonctions ci-dessous ne sont appelées que par les
-- routes serveur (clé de service). Exécutables par `anon`, elles permettaient de contourner les
-- plafonds de débit et, pour certaines, de lire des données personnelles.
--   · av_coupon_customer_redemptions / av_has_prior_paid_order : prennent un e-mail en paramètre —
--     en direct, elles disaient si une personne a déjà commandé (fuite d'information) ;
--   · av_get_coupon : interrogeait la base des codes promo sans passer par le panier ;
--   · av_reserve_inventory / av_commit_order_stock / av_release_order_stock : modifiaient le stock
--     d'une commande arbitraire ;
--   · av_submit_contact_request : écrivait des demandes en contournant la limitation de débit ;
--   · av_consume_download / av_get_download_grant : consommaient un quota de téléchargement ;
--   · pause_supplier_fulfilment, admin_convert_accounting_currency : actions d'administration.
do $$
declare fn text; sig text;
begin
  foreach fn in array array[
    'av_coupon_customer_redemptions',
    'av_has_prior_paid_order',
    'av_get_coupon',
    'av_reserve_inventory',
    'av_commit_order_stock',
    'av_release_order_stock',
    'av_release_expired_reservations',
    'av_submit_contact_request',
    'av_consume_download',
    'av_get_download_grant',
    'pause_supplier_fulfilment',
    'admin_convert_accounting_currency'
  ] loop
    /* Une par signature : certaines fonctions ont plusieurs surcharges, et un REVOKE sans liste
       d'arguments échoue alors sur « function name is not unique ». */
    for sig in
      select p.oid::regprocedure::text
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = fn
    loop
      execute format('revoke all on function %s from public', sig);
      execute format('revoke all on function %s from anon', sig);
      execute format('revoke all on function %s from authenticated', sig);
      execute format('grant execute on function %s to service_role', sig);
    end loop;
  end loop;
end $$;
