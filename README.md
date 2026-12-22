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
Run `supabase/guests.sql`, then upload `name, phone` lines in the dashboard. Listed guests confirm with only their phone number. Anyone who types a listed number sees that guest's name.

## Changing replies
Run `supabase/edit-replies.sql`. Guests can then resend the form with the same phone to change their reply, and the dashboard can edit any reply. The phone number is the only check for guests.

## GitHub Pages
Settings > Pages > Deploy from a branch > `main` / root.
Invitation: `https://USERNAME.github.io/REPO/` - dashboard: add `admin.html`.

## Security
- Admin sign-in uses a password plus a 6-digit authenticator code (set up on first login). After enrolling, run `supabase/require-mfa.sql` so the database enforces it.
- The dashboard signs out after 10 minutes of inactivity.
- Visitors can only add replies; they cannot read, change or delete them.
- Only users listed in `admins` can read or delete replies.
- Never commit the secret or `service_role` key.
