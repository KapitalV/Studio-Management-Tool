const nodemailer = require("nodemailer");
const { createHash } = require("node:crypto");

const mailbox = "support@studiohisab.in";
const from = { name: "StudioHisab by Ankit Photo Studio", address: mailbox };
const launch = Date.parse("2027-01-01T11:00:00+05:30");

// Best-effort limits within each warm Vercel instance. Store only short-lived keys.
const attempts = new Map();
const recent = new Map();
function remember(map, key, value) {
  if (map.size >= 2000 && !map.has(key)) map.delete(map.keys().next().value);
  map.set(key, value);
}
function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}
function limited(req) {
  const ip = req.headers["x-vercel-forwarded-for"] || req.socket?.remoteAddress;
  if (!ip) return false;
  const key = digest(ip);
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

function confirmation(address, now) {
  const title = "You’re on the StudioHisab list!";
  const intro = "Thanks for signing up. We’ve recorded your email address.";
  const next = now < launch
    ? "We’ll email you when StudioHisab launches on 1 January 2027 at 11 AM IST."
    : "We’ll email you with the latest StudioHisab launch update.";
  const help = "Didn’t sign up? Reply to this email and we’ll remove your address.";
  return {
    from, to: { address }, subject: title,
    text: [title, intro, next, "Ankit Photo Studio\nhttps://studiohisab.in", help].join("\n\n"),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f5f3fb;padding:24px 12px;font:16px/1.6 Arial,sans-serif;color:#231937">
      <div style="max-width:500px;margin:auto;background:#fff;border-radius:16px;overflow:hidden">
        <div style="padding:20px 24px;background:#180e2f;color:#fff;font-size:21px;font-weight:bold">Studio<span style="color:#cda7ff">Hisab</span></div>
        <div style="padding:24px"><h1 style="margin:0;font-size:24px;line-height:1.3">${title}</h1>
        <p>${intro}</p><p>${next}</p>
        <p><b>Ankit Photo Studio</b><br><a href="https://studiohisab.in" style="color:#6631be">StudioHisab.in</a></p>
        <p style="border-top:1px solid #ece6f6;padding-top:16px;margin-bottom:0;color:#645c70;font-size:13px">${help}</p></div>
      </div></body></html>`
  };
}

async function deliver(email, pass) {
  const smtp = nodemailer.createTransport({
    host: "smtpout.secureserver.net", port: 465, secure: true,
    auth: { user: mailbox, pass },
    pool: true, maxConnections: 1, maxMessages: 2,
    connectionTimeout: 5000, greetingTimeout: 4000, socketTimeout: 7000,
    disableFileAccess: true, disableUrlAccess: true
  });
  const now = new Date();
  try {
    const record = await smtp.sendMail({
      from, to: { address: mailbox }, subject: "StudioHisab launch signup",
      text: `Email: ${email}\nRequested: StudioHisab launch announcement\nTime: ${now.toISOString()}`
    });
    if (!record.accepted?.includes(mailbox)) return false;
    // The signup is already recorded. A failed receipt must not prompt a repeat signup.
    if (email !== mailbox) {
      try {
        const receipt = await smtp.sendMail(confirmation(email, now));
        if (!receipt.accepted?.includes(email)) console.warn("Confirmation declined");
      } catch {
        console.warn("Confirmation unavailable");
      }
    }
    return true;
  } finally {
    smtp.close();
  }
}

module.exports = async function notify(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const reply = status => res.status(status).json({ ok: status === 200 });
  const pass = process.env.SMTP_PASS;
  if (req.method === "HEAD") return res.status(pass ? 204 : 503).end();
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
  if (!pass) return reply(503);
  if (limited(req)) {
    res.setHeader("Retry-After", "60");
    return reply(429);
  }

  const key = digest(email);
  let entry = recent.get(key);
  if (!entry || entry.until <= Date.now()) {
    entry = { until: Date.now() + 3600000, result: deliver(email, pass).catch(error => {
      console.error(error?.code === "EAUTH" ? "Signup SMTP authentication failed" : "Signup SMTP unavailable");
      return false;
    }) };
    remember(recent, key, entry);
  }
  const accepted = await entry.result;
  if (!accepted) recent.delete(key);
  return reply(accepted ? 200 : 503);
};
