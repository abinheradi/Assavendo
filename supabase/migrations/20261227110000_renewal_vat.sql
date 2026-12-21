-- TVA sur les renouvellements de domaine.
--
-- Le renouvellement était débité sans aucune taxe, alors que le taux applicable à l'exploitant
-- est une décision comptable qui n'avait nulle part où être saisie. Le taux est maintenant un
-- réglage de l'administration (`store_vat_rate`, 0 par défaut : rien ne change tant qu'il n'est
-- pas renseigné) et la part de taxe est conservée sur la ligne de renouvellement, pour la facture
-- et la comptabilité.
--
-- `amount_minor` reste le montant **total débité** ; `tax_minor` en est la part de TVA.
alter table public.domain_renewals
  add column if not exists tax_minor integer not null default 0;

comment on column public.domain_renewals.tax_minor is 'Part de TVA incluse dans amount_minor (réglage store_vat_rate au moment du débit).';
