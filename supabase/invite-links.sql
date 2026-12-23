-- Personal invite links (?g=code). Run once in the SQL Editor,
-- after guests.sql and edit-replies.sql.

-- Every guest gets a random code; existing guests are filled in too.
alter table public.guests add column if not exists code text not null
  default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
create unique index if not exists guests_code_key on public.guests (code);

-- The link holder sees that guest's name and current reply, never the phone number.
create or replace function public.guest_by_code(p_code text)
returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object('name', g.name, 'attending', r.attending, 'guests', r.guests)
  from public.guests g left join public.rsvp r on r.phone = g.phone
  where g.code = p_code
$$;

create or replace function public.reply_by_code(p_code text, p_attending boolean, p_guests int)
returns text
language plpgsql security definer set search_path = public
as $$
declare g public.guests; was_new boolean;
begin
  select * into g from public.guests where code = p_code;
  if not found then return null; end if;
  insert into public.rsvp (name, phone, attending, guests)
  values (g.name, g.phone, p_attending, case when p_attending then greatest(p_guests, 1) else 0 end)
  on conflict (phone) do update
    set attending = excluded.attending, guests = excluded.guests
  returning (xmax = 0) into was_new;
  return case when was_new then 'new' else 'updated' end;
end $$;

revoke all on function public.guest_by_code(text) from public;
revoke all on function public.reply_by_code(text, boolean, int) from public;
grant execute on function public.guest_by_code(text) to anon;
grant execute on function public.reply_by_code(text, boolean, int) to anon;

-- A phone number no longer reveals a name.
drop function if exists public.lookup_guest(text);

-- The general form still records a first reply. A listed guest's reply can only be
-- changed through their personal link; unlisted numbers can still change theirs.
create or replace function public.submit_reply(p_phone text, p_name text, p_attending boolean, p_guests int)
returns text
language plpgsql security definer set search_path = public
as $$
declare listed text; was_new boolean; n int;
begin
  select name into listed from public.guests where phone = p_phone;
  n := case when p_attending then greatest(p_guests, 1) else 0 end;
  if listed is not null then
    insert into public.rsvp (name, phone, attending, guests)
    values (listed, p_phone, p_attending, n)
    on conflict (phone) do nothing;
    return case when found then 'new' else 'locked' end;
  end if;
  insert into public.rsvp (name, phone, attending, guests)
  values (p_name, p_phone, p_attending, n)
  on conflict (phone) do update
    set attending = excluded.attending, guests = excluded.guests
  returning (xmax = 0) into was_new;
  return case when was_new then 'new' else 'updated' end;
end $$;
