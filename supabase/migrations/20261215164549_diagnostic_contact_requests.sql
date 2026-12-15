-- Contact requests coming from the public diagnostic block (/services problems and test results)
-- and the contact page. Submitted through the security-definer RPC with the public anon key;
-- only administrators can read or update the rows (RLS below).
create table public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  locale text not null default 'fr' check (locale in ('fr','en')),
  name text not null check (char_length(name) between 2 and 120),
  email text not null check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  phone text check (phone is null or char_length(phone) <= 40),
  website text check (website is null or char_length(website) <= 300),
  problem_slug text check (problem_slug is null or problem_slug ~ '^[a-z0-9-]{2,80}$'),
  problem_title text check (problem_title is null or char_length(problem_title) <= 200),
  test_tool text check (test_tool is null or test_tool ~ '^[a-z-]{2,40}$'),
  test_target text check (test_target is null or char_length(test_target) <= 300),
  message text not null check (char_length(message) between 10 and 4000),
  source text not null default 'services' check (source in ('services','contact')),
  status text not null default 'new' check (status in ('new','read','answered','archived')),
  admin_note text check (admin_note is null or char_length(admin_note) <= 2000)
);
create index contact_requests_status_created_idx on public.contact_requests(status, created_at desc);
create index contact_requests_created_idx on public.contact_requests(created_at desc);
alter table public.contact_requests enable row level security;
create policy "admins read contact requests" on public.contact_requests for select to authenticated using (public.is_admin());
create policy "admins update contact requests" on public.contact_requests for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins delete contact requests" on public.contact_requests for delete to authenticated using (public.is_admin());
drop trigger if exists touch_contact_requests on public.contact_requests;
create trigger touch_contact_requests before update on public.contact_requests for each row execute function public.touch_updated_at();

-- Public submission entry point: validates and inserts without exposing the table to anon.
create or replace function public.av_submit_contact_request(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  v_name text := btrim(coalesce(payload->>'name', ''));
  v_email text := lower(btrim(coalesce(payload->>'email', '')));
  v_message text := btrim(coalesce(payload->>'message', ''));
  v_locale text := case when payload->>'locale' = 'en' then 'en' else 'fr' end;
  v_source text := case when payload->>'source' = 'contact' then 'contact' else 'services' end;
  v_slug text := nullif(btrim(coalesce(payload->>'problemSlug', '')), '');
  v_tool text := nullif(btrim(coalesce(payload->>'testTool', '')), '');
  v_phone text := nullif(btrim(coalesce(payload->>'phone', '')), '');
  v_website text := nullif(btrim(coalesce(payload->>'website', '')), '');
  v_target text := nullif(btrim(coalesce(payload->>'testTarget', '')), '');
  v_title text := nullif(btrim(coalesce(payload->>'problemTitle', '')), '');
begin
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'invalid_name'; end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'invalid_email'; end if;
  if char_length(v_message) < 10 or char_length(v_message) > 4000 then raise exception 'invalid_message'; end if;
  if v_slug is not null and v_slug !~ '^[a-z0-9-]{2,80}$' then v_slug := null; end if;
  if v_tool is not null and v_tool !~ '^[a-z-]{2,40}$' then v_tool := null; end if;
  insert into public.contact_requests(locale, name, email, phone, website, problem_slug, problem_title, test_tool, test_target, message, source)
  values (v_locale, left(v_name, 120), left(v_email, 254), left(v_phone, 40), left(v_website, 300), v_slug, left(v_title, 200), v_tool, left(v_target, 300), left(v_message, 4000), v_source)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.av_submit_contact_request(jsonb) from public;
grant execute on function public.av_submit_contact_request(jsonb) to anon, authenticated;
