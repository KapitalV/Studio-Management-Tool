# Studio-Management-Tool

## StudioHisab launch page

Ankit Photo Studio’s launch countdown is set for 1 January 2027 at 11 AM IST.
The countdown and date disappear at the deadline. The signup remains available.

The landing page uses plain HTML, CSS and JavaScript. Serve the project root
as a static site with no build step. Open index.html to preview the design.

## Email signup on Vercel

The form posts to `/api/notify`. Each valid signup sends a record to
`support@studiohisab.in` followed by a confirmation to the visitor.
Search the support inbox for "StudioHisab launch signup" to find the list.
The mailbox is the record of signups. The old D1 schema is unused.

1. Activate `support@studiohisab.in` in GoDaddy Professional Email. Check the
   domain records under Manage → Set Mail Destination and test webmail.
2. In Vercel's project settings, add `SMTP_PASS` as a sensitive Production
   environment variable. Use the mailbox password. Keep credentials out of
   Git, client code and messages. The sender also serves as the SMTP login.
   The server uses smtpout.secureserver.net over TLS on port 465.
3. Redeploy Production. A HEAD request to `/api/notify` returns 204 when the
   secret is present and 503 when missing. This does not verify the password.
4. Sign up with an address you control. Check both inboxes, including spam.
   The page reports success once SMTP accepts the support record. Failures
   sending the visitor confirmation are logged without the address or password.

The handler limits attempts and suppresses duplicates per warm function
instance. Consider a Vercel Firewall rate limit on POST /api/notify for
traffic across instances. Remove duplicates and opt-outs before sending
the launch announcement separately. The countdown does not send a campaign.

## Tests

Run `npm ci` and `npm test` on Node.js 20 or newer. Tests mock SMTP and
do not require credentials or send email.
