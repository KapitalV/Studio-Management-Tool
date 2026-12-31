const waitlist = require("../lib/waitlist");

// Best-effort limits within each warm Vercel instance. Store only short-lived keys.
const attempts = new Map();
function remember(map, key, value) {
  if (map.size >= 2000 && !map.has(key)) map.delete(map.keys().next().value);
  map.set(key, value);
}
function limited(req) {
  const ip = req.headers["x-vercel-forwarded-for"] || req.socket?.remoteAddress;
  if (!ip) return false;
  const key = waitlist.digest(ip);
  const now = Date.now();
  let bucket = attempts.get(key);
  if (!bucket || bucket.until <= now) {
    bucket = { until: now + 60000, count: 0 };
    remember(attempts, key, bucket);
  }
  return ++bucket.count > 5;
}

function validAddress(address) {
  if (address.length > 254 || address.includes("..")) return false;
  const [local, domain, extra] = address.split("@");
  if (extra !== undefined || !domain || local.length > 64 ||
      !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) ||
      local.startsWith(".") || local.endsWith(".")) return false;
  const labels = domain.split(".");
  return labels.length > 1 && /^[a-z]{2,63}$/.test(labels.at(-1)) &&
    labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

module.exports = async function notify(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const reply = status => res.status(status).json({ ok: status === 200 });
  if (req.method === "HEAD") {
    try {
      const ready = await waitlist.ready();
      if (!ready) res.setHeader('X-Signup-Status', 'unconfigured');
      return res.status(ready ? 204 : 503).end();
    } catch (error) {
      const states = new Map([['identity', 'identity'], ['denied', 'denied'],
        ['Signup store unavailable', 'storage']]);
      res.setHeader('X-Signup-Status', states.get(error.message) || 'connection');
      return res.status(503).end();
    }
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, HEAD");
    return reply(405);
  }
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "") ||
      req.headers["sec-fetch-site"] === "cross-site") return reply(403);
  if (Number(req.headers["content-length"] || 0) > 2048) return reply(413);

  let body;
  try {
    body = req.body;
    if (typeof body === "string") body = JSON.parse(body);
  } catch { return reply(400); }
  if (typeof body?.email !== "string" || body.website || /[\r\n]/.test(body.email)) return reply(400);
  const email = body.email.trim().toLowerCase();
  if (!validAddress(email)) return reply(400);
  if (limited(req)) {
    res.setHeader("Retry-After", "60");
    return reply(429);
  }

  try {
    await waitlist.save(email);
    return reply(200);
  } catch {
    console.error("Private waitlist storage is unavailable");
    return reply(503);
  }
};
