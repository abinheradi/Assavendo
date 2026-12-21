-- Ce que le client a réglé sur son domaine, tel que le registraire l'a confirmé.
--
-- Les réglages vivent chez le registraire : cette colonne n'est qu'un cache d'affichage, lu
-- quand la passerelle dort (plan gratuit) pour que l'écran « Mes domaines » s'ouvre quand même.
-- Aucune décision (verrou, renouvellement) ne se prend ici : la source de vérité reste l'état
-- relu après chaque changement.

alter table public.domain_registrations
  add column if not exists management jsonb not null default '{}'::jsonb;

comment on column public.domain_registrations.management is
  'Dernier état de gestion connu : lockStatus, privacyProtection, renewalMode, status, remainingDays, expiry, checkedAt.';
