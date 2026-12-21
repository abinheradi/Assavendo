-- L'enregistrement des domaines écrivait dans le vide.
--
-- `lib/domains/registration.ts` écrit la ligne de suivi avec
--   insert ... on conflict (domain_name) do update
-- mais la table n'avait **aucune contrainte d'unicité** sur `domain_name`. PostgreSQL refuse
-- alors l'ordre (« no unique or exclusion constraint matching the ON CONFLICT specification »),
-- l'erreur n'était pas vérifiée, et rien n'était écrit. Conséquence mesurée en production :
-- `domain_registrations` était **vide** alors que plusieurs commandes de domaine étaient payées.
-- Donc : aucun suivi client, aucune relance de renouvellement, aucun chemin de reprise pour
-- l'exploitant, et un domaine non enregistré pouvait être marqué « livré » sans que personne
-- ne le voie.

-- 1. Normalisation : le code stocke déjà en minuscules, on aligne l'existant avant la contrainte.
update public.domain_registrations
   set domain_name = lower(btrim(domain_name))
 where domain_name <> lower(btrim(domain_name));

-- 2. La contrainte attendue par l'upsert (PostgREST la lit pour résoudre `on_conflict=domain_name`).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.domain_registrations'::regclass
      and conname = 'domain_registrations_domain_name_key'
  ) then
    alter table public.domain_registrations
      add constraint domain_registrations_domain_name_key unique (domain_name);
  end if;
end $$;

-- 3. Les lectures de l'espace client et du tableau de bord passent par `order_id`.
create index if not exists domain_registrations_order_id_idx on public.domain_registrations (order_id);
