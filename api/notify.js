// Vercel Node.js function. The Cloudflare D1 credentials stay on the server.
module.exports = async function notify(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const reply = status => res.status(status).json({ ok: status === 200 });
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(405);
  }
  if (!req.headers["content-type"]?.startsWith("application/json") ||
      req.headers["sec-fetch-site"] === "cross-site") return reply(403);
  if (Number(req.headers["content-length"] || 0) > 2048) return reply(413);

  let body;
  try {
    body = req.body;
    if (typeof body === "string") body = JSON.parse(body);
  } catch { return reply(400); }
  if (typeof body?.email !== "string" || body.website) return reply(400);
  const email = body.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) return reply(400);

  const { CF_ACCOUNT_ID, D1_DATABASE_ID, D1_API_TOKEN } = process.env;
  if (!CF_ACCOUNT_ID || !D1_DATABASE_ID || !D1_API_TOKEN) return reply(503);
  const url = "https://api.cloudflare.com/client/v4/accounts/" +
    encodeURIComponent(CF_ACCOUNT_ID) + "/d1/database/" +
    encodeURIComponent(D1_DATABASE_ID) + "/query";
  try {
    const result = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + D1_API_TOKEN,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        sql: "INSERT INTO launch_waitlist (email) VALUES (?) ON CONFLICT(email) DO NOTHING",
        params: [email]
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!result.ok) return reply(503);
    const data = await result.json();
    return reply(data.success && data.result?.[0]?.success ? 200 : 503);
  } catch { return reply(503); }
};
