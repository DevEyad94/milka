-- Run after creating your user in Authentication > Users. Use your own email.
insert into public.admins (user_id)
select id from auth.users where email = 'you@example.com';
