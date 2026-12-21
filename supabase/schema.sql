create table public.rsvp (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 2 and 80),
  phone text not null unique check (phone ~ '^\+[0-9]{8,15}$'),
  attending boolean not null,
  guests int not null check (guests between 0 and 50),
  created_at timestamptz not null default now()
);

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.rsvp enable row level security;
alter table public.admins enable row level security;

revoke all on public.rsvp, public.admins from anon, authenticated;
grant insert (name, phone, attending, guests) on public.rsvp to anon;
grant select, delete on public.rsvp to authenticated;
grant select on public.admins to authenticated;

create policy "guests can reply" on public.rsvp
  for insert to anon with check (true);

create policy "admin sees own row" on public.admins
  for select to authenticated using (user_id = auth.uid());

create policy "admins read replies" on public.rsvp
  for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

create policy "admins delete replies" on public.rsvp
  for delete to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));
