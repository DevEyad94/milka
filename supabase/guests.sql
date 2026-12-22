-- Guest list: lets invited guests confirm with only their phone number.
-- Run once in the SQL Editor.
create table if not exists public.guests (
  phone text primary key check (phone ~ '^\+[0-9]{8,15}$'),
  name  text not null check (char_length(name) between 2 and 80),
  created_at timestamptz not null default now()
);

alter table public.guests enable row level security;
revoke all on public.guests from anon, authenticated;
grant select, insert, update, delete on public.guests to authenticated;

-- Only admins (with the 6-digit check) can read or change the list.
create policy "admins manage guests" on public.guests
  for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2'
         and exists (select 1 from public.admins a where a.user_id = auth.uid()))
  with check ((select auth.jwt() ->> 'aal') = 'aal2'
         and exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- Visitors cannot read the table. They can only ask "who owns this exact number?"
-- and get back one name (or null). The list itself is never exposed.
create or replace function public.lookup_guest(p_phone text)
returns text
language sql stable security definer set search_path = public
as $$ select name from public.guests where phone = p_phone limit 1 $$;

revoke all on function public.lookup_guest(text) from public;
grant execute on function public.lookup_guest(text) to anon;
