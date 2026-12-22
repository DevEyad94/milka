-- Lets the admin change a reply, or record one for a guest who answered by phone.
-- Run once in the SQL Editor.
grant update (attending, guests) on public.rsvp to authenticated;
grant insert (name, phone, attending, guests) on public.rsvp to authenticated;

drop policy if exists "admins update replies" on public.rsvp;
create policy "admins update replies" on public.rsvp
  for update to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2'
         and exists (select 1 from public.admins a where a.user_id = auth.uid()))
  with check ((select auth.jwt() ->> 'aal') = 'aal2'
         and exists (select 1 from public.admins a where a.user_id = auth.uid()));

drop policy if exists "admins add replies" on public.rsvp;
create policy "admins add replies" on public.rsvp
  for insert to authenticated
  with check ((select auth.jwt() ->> 'aal') = 'aal2'
         and exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- Guests can change their own reply by sending it again with the same phone number.
-- Note: the phone number is the only check, so someone who knows it could change that reply.
-- The name stored first is kept; only the attendance and count change.
create or replace function public.submit_reply(p_phone text, p_name text, p_attending boolean, p_guests int)
returns text
language plpgsql security definer set search_path = public
as $$
declare was_new boolean;
begin
  insert into public.rsvp (name, phone, attending, guests)
  values (coalesce((select g.name from public.guests g where g.phone = p_phone), p_name),
          p_phone, p_attending, case when p_attending then greatest(p_guests, 1) else 0 end)
  on conflict (phone) do update
    set attending = excluded.attending, guests = excluded.guests
  returning (xmax = 0) into was_new;
  return case when was_new then 'new' else 'updated' end;
end $$;

revoke all on function public.submit_reply(text, text, boolean, int) from public;
grant execute on function public.submit_reply(text, text, boolean, int) to anon;
