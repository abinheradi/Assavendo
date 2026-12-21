-- ---------------------------------------------------------------------------
-- Marge sur les extensions : un réglage de la boutique, plus une variable.
--
-- La grille était vendue « coût DNA + 1 $ ». Les frais d'encaissement (2,9 % + 0,30 $) étant
-- proportionnels au prix de vente, la marge disparaissait sur les extensions chères : 322 des
-- 724 extensions se vendaient à perte. La marge devient un pourcentage du coût, réglable dans
-- Admin › Réglages › Noms de domaine, et 25 % par défaut.
-- ---------------------------------------------------------------------------

insert into public.store_settings (key, value)
values ('domain_margin_percent', to_jsonb(25))
on conflict (key) do nothing;
