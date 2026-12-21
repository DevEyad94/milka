-- Run once in the SQL Editor on an existing database: allow up to 50 guests per reply.
alter table public.rsvp drop constraint if exists rsvp_guests_check;
alter table public.rsvp add constraint rsvp_guests_check check (guests between 0 and 50);
