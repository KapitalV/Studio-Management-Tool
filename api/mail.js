const {timingSafeEqual} = require('node:crypto');
const waitlist = require('../lib/waitlist');

// Only the digest of the owner's random link goes in the repository.
const ownerDigest = 'f5852813c1a10c3065dc4705934d07d7bfe4e0945f6eeccd956294eb2453b499';
module.exports = async function mail(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  const fail = status => res.status(status).json({ok:false});
  if (req.method !== 'GET') {
    res.setHeader('Allow','GET');
    return fail(405);
  }
  const site = ['studiohisab.in','www.studiohisab.in'].includes(req.headers.host);
  const expected = process.env.MAIL_LINK_SHA256 ?? (site ? ownerDigest : '');
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
  if (!token || !/^[a-f0-9]{64}$/.test(expected) ||
      !timingSafeEqual(Buffer.from(waitlist.digest(token)),Buffer.from(expected))) return fail(403);
  const cursor = req.query?.cursor;
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^\d{1,9}$/.test(cursor))) return fail(400);
  try { return res.status(200).json(await waitlist.page(cursor)); }
  catch { return fail(503); }
};
