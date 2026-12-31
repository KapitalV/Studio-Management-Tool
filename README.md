# Studio-Management-Tool

## StudioHisab launch page

Ankit Photo Studio’s launch countdown is set for 1 January 2027 at 11 AM IST.
The countdown and date disappear at the deadline. The signup remains available.

The landing page uses plain HTML, CSS and JavaScript. Serve the project root
as a static site with no build step. Open index.html to preview the design.

## Live signups on Supabase

In production, the website posts to `/api/notify` on Vercel. This handler
validates the address and calls the `studiohisab-signups` Edge Function.
The function verifies a Vercel production token for this specific API,
then uses Supabase's server-side credentials to write the email and UTC time
to `public.studiohisab_signups`. The email is the primary key. Repeated
signups return success and keep the original signup time.

The table has row level security enabled. Anonymous and authenticated
visitors have no table privileges. The owner can see the list in Supabase
Table Editor or use the existing private /mail link described below.
No confirmation email is sent.

For a new installation, review the single SQL migration under
`supabase/migrations` and run it once in the intended project. Deploy
only `studiohisab-signups` with `supabase functions deploy studiohisab-signups
--project-ref <ref> --use-api`. The gateway's Supabase JWT check is off
for this function because its handler verifies a Vercel token instead.
Review the Vercel issuer and production subject in the function before
changing projects. The public project reference in `lib/supabase.js` can
be overridden by `STUDIOHISAB_SUPABASE_REF`. Never put a Supabase secret
key in the repository, frontend, or owner shortcut.

`HEAD /api/notify` on production returns 204 only when the Edge Function
can reach the table. A failed operation returns 503. A production outage
does not redirect signups into local storage or the legacy CSV. Preview
deployments do not use the production integration.

## Local SQLite signups

Use Node.js 24 and run `npm ci` once. Start with `npm start` or double-click
`Start StudioHisab.cmd` on Windows. Leave the server running while using
the form. Press Ctrl+C to stop it. Run `npm test` to use temporary test data.

- Open [the local form](http://127.0.0.1:4318/) and select **Notify me**.
- On Windows open `%LOCALAPPDATA%\StudioHisab\Open signups.url` to view,
  search or export signups. Keep this shortcut private. Each server start
  replaces its key. Reopen the shortcut if the owner session expires.
- The database is `%LOCALAPPDATA%\StudioHisab\signups.sqlite` on Windows
  and `~/.local/share/StudioHisab/signups.sqlite` elsewhere. The table
  `launch_waitlist` stores one row per email and the first UTC signup time.
  To use a different private directory, set `MAIL_DATA_DIR` before running
  `npm start`. It must be outside the project. The .url file contains the
  owner URL on platforms without Windows shortcut support.

On first use, the database imports the previous local `signups.csv` in
that directory or, if absent, the previous JSON records. These files stay
untouched. Keep them private and account for them when removing records.
The SQLite file contains personal data. Use a private Windows account and
back it up only to a private location with the local server stopped.
Never commit a filled database, a CSV export, or an owner link.

The server listens only on this PC. Signups from the public Vercel site
do not reach this database. Deploying the source does not connect your PC.

## Legacy private CSV storage

For older deployments with Blob configured, the previous store records
a validated email and its first UTC signup time in
studiohisab/signups.csv in a private Vercel Blob store. No SMTP or mail
delivery is used. Each change uses a conditional write to avoid overwriting
concurrent signups. This single-file approach is for a small launch list.
The first read or signup imports the previous studiohisab/waitlist/ JSON
records if the CSV is absent. Keep the CSV and old backups private.
For removal requests, also remove any matching old backup.

The legacy store uses BLOB_STORE_ID with Vercel OIDC or BLOB_READ_WRITE_TOKEN.
Do not connect untrusted previews. Production uses Supabase independently
of these settings. Earlier CSV files are not automatically copied to Supabase.

## Owner access

Open [the owner page](https://www.studiohisab.in/mail) and paste the private
link or key. Alternatively, choose the owner text file containing that link.
The browser reads the file locally. Only the access key goes to the same-site
mail API in the Authorization header. A shortcut to `/mail#<random-link-key>`
also opens the list. Anyone with the link or file can read all signups.
Keep both private and outside the project.

The page removes the fragment and keeps access in the current tab until
**Lock list** or the ten-minute limit. Reloading and refreshing do not
extend the limit. **Refresh** reads the latest signups from Supabase.
Download CSV exports the current search selection, with UTC times. The
on-screen times are in India time. Plain /mail reveals no signup addresses.

For a new installation or rotation, generate a fresh 32-byte hex key locally
and set MAIL_LINK_SHA256 to the SHA-256 hex digest of the key's ASCII text.
Redeploy and retire older deployments with storage access. Never commit the
key or CSV. The default digests in api/mail.js are for StudioHisab only.
Other deployments must configure their own digest.
