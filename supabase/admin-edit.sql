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
