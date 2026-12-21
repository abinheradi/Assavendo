-- ---------------------------------------------------------------------------
-- État `test` sur le suivi des domaines.
--
-- Une commande payée avec la clé Stripe de test n'a encaissé aucun argent : elle ne doit pas
-- consommer le solde revendeur ni créer un domaine réel. La ligne de suivi est écrite en `test`
-- pour que l'exploitant voie pourquoi rien n'a été enregistré, sans fausser les compteurs
-- (renouvellements, domaines enregistrés, délégation DNS).
-- ---------------------------------------------------------------------------

alter table public.domain_registrations
  drop constraint if exists domain_registrations_state_check;

alter table public.domain_registrations
  add constraint domain_registrations_state_check
  check (state in ('pending', 'registered', 'failed', 'test'));

comment on column public.domain_registrations.state is
  'pending = enregistrement demandé, registered = créé chez le registraire, failed = refusé, test = commande payée en mode test Stripe (aucun enregistrement réel).';
