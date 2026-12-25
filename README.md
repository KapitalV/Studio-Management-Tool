# Studio-Management-Tool

## StudioHisab launch page

Ankit Photo Studio’s launch countdown is set for 1 January 2027 at 11 AM IST.
The countdown and date disappear at the deadline. The signup remains available.

The landing page uses plain HTML, CSS and JavaScript. Serve the project root
as a static site with no build step. Open index.html to preview the design.

## Private launch list

The landing page sends a signup to POST /api/notify. The site collects
email addresses and UTC signup times without sending any emails. No SMTP
credentials are used. A duplicate keeps the first signup time.

### Vercel

Connect a **private** Vercel Blob store to Production for this project.
Use the default BLOB_STORE_ID with Vercel OIDC or BLOB_READ_WRITE_TOKEN
provided by the integration. Avoid connecting untrusted previews.
Add MAIL_ADMIN_PASSWORD as a sensitive Production variable using a
unique, random password of at least 16 characters. Redeploy Production.

Visit /mail over HTTPS to sign in, search, and download a CSV of the
visible selection. The public shell has no data. The server only returns
addresses after checking the password. Lock the list when finished.
The admin page displays India time and exports UTC timestamps. No passwords
or addresses belong in Git. Previous inbox messages are not imported.

HEAD /api/notify reports 204 when storage is configured, 503 otherwise.
To verify writes, submit an address you own and check /mail. Short-term
rate limits are per function instance. Use Vercel Firewall for a shared
limit if needed. Each address has one private file under studiohisab/waitlist/.
Delete an applicable file from the private storage dashboard for an opt-out.

### Local use and testing

Use Node.js 22+ and npm ci. Run npm test for isolated local tests.
On a persistent self-hosted Node server, set MAIL_DATA_DIR to a private
writable directory outside the served project, plus MAIL_ADMIN_PASSWORD.
The function handlers use this folder only outside Vercel.
