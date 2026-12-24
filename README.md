# Nikah invitation

Arabic invitation page with RSVP, and a private dashboard. Hosting: GitHub Pages. Data: Supabase.

- `index.html` - invitation and RSVP form
- `admin.html` - dashboard (sign-in required)
- `config.js` - Supabase URL and publishable key
- `supabase/` - database scripts

## Supabase
1. Create a project.
2. SQL Editor: run `supabase/schema.sql`.
3. Authentication: turn off new user sign-ups.
4. Authentication > Users: add your user (email and a strong password).
5. SQL Editor: run `supabase/add-admin.sql` with your email.
6. Put the project URL and publishable key in `config.js`.

## Guest list (optional)
Run `supabase/guests.sql`, then upload `name, phone` lines in the dashboard.

## Personal invite links
Run `supabase/invite-links.sql` (after `guests.sql` and `edit-replies.sql`; run it again if you rerun `edit-replies.sql`). Each listed guest gets a `?g=code` link that shows their name and lets them reply or change their reply. Anyone holding a link can do the same, so send each only to its guest. The dashboard's WhatsApp buttons include the link. Deleting the guest list cancels all links. Add `&rsvp` to a link for a confirmation-only page (the reminder button does this). Opening that page records "attending, 1 person" if the guest has not replied; they can then change it.

## Changing replies
Run `supabase/edit-replies.sql`. Guests can then resend the form with the same phone to change their reply, and the dashboard can edit any reply. After `invite-links.sql`, listed guests can change theirs only through their personal link.

## GitHub Pages
Settings > Pages > Deploy from a branch > `main` / root.
Invitation: `https://USERNAME.github.io/REPO/` - dashboard: add `admin.html`.

## Security
- Admin sign-in uses a password plus a 6-digit authenticator code (set up on first login). After enrolling, run `supabase/require-mfa.sql` so the database enforces it.
- The dashboard signs out after 10 minutes of inactivity.
- Visitors can only add replies; they cannot read, change or delete them.
- Only users listed in `admins` can read or delete replies.
- Never commit the secret or `service_role` key.
