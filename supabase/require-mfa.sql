-- Run AFTER you have signed in at admin.html once and enrolled the authenticator app.
-- From then on the database itself refuses to show or delete replies unless the
-- session passed the 6-digit check (aal2), even if the password leaks.
drop policy if exists "admins read replies" on public.rsvp;
drop policy if exists "admins delete replies" on public.rsvp;

create policy "admins read replies" on public.rsvp
  for select to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2'
         and exists (select 1 from public.admins a where a.user_id = auth.uid()));

create policy "admins delete replies" on public.rsvp
  for delete to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2'
         and exists (select 1 from public.admins a where a.user_id = auth.uid()));
