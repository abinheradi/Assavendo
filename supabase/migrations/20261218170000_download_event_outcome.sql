-- Why a download did not happen is worth keeping: a buyer who writes "ça ne marche pas" can then
-- be answered with the exact reason instead of a guess.
alter table public.download_events add column if not exists outcome text not null default 'granted';
alter table public.download_events add column if not exists detail text;
