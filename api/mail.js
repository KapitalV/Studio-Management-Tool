const { timingSafeEqual } = require('node:crypto');
const waitlist = require('../lib/waitlist');
const failures = new Map();

module.exports = async function mail(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const fail = status => res.status(status).json({ok:false});
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return fail(405);
  }
  const expected = process.env.MAIL_ADMIN_PASSWORD;
  if (!expected || expected.length < 16) return fail(503);
  const ip = waitlist.digest(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown');
  const now = Date.now();
  let attempts = failures.get(ip);
  if (!attempts || attempts.until <= now) attempts = {count:0, until:now + 60000};
  if (attempts.count >= 8) {
    res.setHeader('Retry-After', '60');
    return fail(429);
  }
  const auth = req.headers.authorization || '';
  const supplied = auth.startsWith('Basic ') ? Buffer.from(auth.slice(6), 'base64').toString('utf8') : '';
  if (!timingSafeEqual(Buffer.from(waitlist.digest(supplied)), Buffer.from(waitlist.digest('owner:' + expected)))) {
    if (failures.size >= 2000) failures.delete(failures.keys().next().value);
    attempts.count++;
    failures.set(ip, attempts);
    return fail(401);
  }
  failures.delete(ip);
  const cursor = req.query?.cursor;
  if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 4096)) return fail(400);
  try {
    const data = await waitlist.page(cursor);
    return res.status(200).json(data);
  } catch {
    return fail(503);
  }
};
