# Studio-Management-Tool

## StudioHisab launch page

Ankit Photo Studio’s launch countdown is set for 1 January 2027 at 11 AM IST.
The countdown and date disappear at the deadline. The signup remains available.

The landing page uses plain HTML, CSS and JavaScript. Serve the project root
as a static site with no build step. Open index.html to preview the design.

## Email signup on Vercel

The form posts to /api/notify. The Node.js function writes to a Cloudflare D1
database using the HTTP API. The private preview's database is separate.

1. Create a D1 database and run db/0000_waitlist.sql once on the new database.
2. Set CF_ACCOUNT_ID, D1_DATABASE_ID and D1_API_TOKEN in Vercel's server
   environment. Use a token with D1 write access for your account. Keep the
   token out of Git and all browser code.
3. Redeploy the Vercel project. Submit a test address twice and check that
   launch_waitlist contains one row.

Without a database connection, the form shows an error. No emails are sent
automatically. Use the list only for the launch announcement.
