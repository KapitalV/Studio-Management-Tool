# Studio-Management-Tool

## StudioHisab launch page

Ankit Photo Studio’s launch countdown is set for 1 January 2027 at 11 AM IST.
The countdown and date disappear at the deadline. The signup remains available.

The landing page uses plain HTML, CSS and JavaScript. Serve the project root
as a static site with no build step. Open index.html to preview the design.

## Private CSV signups

POST /api/notify records a validated email and its first UTC signup time in
studiohisab/signups.csv in a private Vercel Blob store. No SMTP or mail
delivery is used. Each change uses a conditional write to avoid overwriting
concurrent signups. This single-file approach is for a small launch list.
The first read or signup imports the previous studiohisab/waitlist/ JSON
records if the CSV is absent. Keep the CSV and old backups private.
For removal requests, also remove any matching old backup.

Connect a private Blob store to Production using the default BLOB_STORE_ID
with Vercel OIDC or BLOB_READ_WRITE_TOKEN. Redeploy after connecting.
Do not connect untrusted previews. HEAD /api/notify returns 204 for present
configuration or 503 if missing. Check a real write separately.

The owner opens /mail#<random-link-key> on the HTTPS site. No login form or
password is needed. Anyone holding this private link can read the whole list.
The page removes the fragment, sends the key in an Authorization header
and keeps it for the current tab until Close list or the ten-minute timer.
Download CSV exports the current search selection, with UTC times. The
on-screen times are in India time. Plain /mail reveals no signup addresses.

For a new installation or rotation, generate a fresh 32-byte hex key locally
and set MAIL_LINK_SHA256 to the SHA-256 hex digest of the key's ASCII text.
Redeploy and retire older deployments with storage access. Never commit the
key or CSV. The initial digest in api/mail.js is for StudioHisab only.
Other deployments must configure their own digest.

## Local development

Use Node.js 22+, npm ci and npm test. On a persistent Node host, point
MAIL_DATA_DIR to a private folder outside the web root. The server creates
signups.csv there. If the host stops mid-write, check that all writers
have exited before clearing a stale signups.csv.lock directory.
