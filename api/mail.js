const {timingSafeEqual} = require('node:crypto');
const waitlist = require('../lib/waitlist');

// Only the hashes of random 256-bit links are stored here. An explicit
// MAIL_LINK_SHA256 replaces all default links, including on localhost.
const ownerDigests = [
  'f5852813c1a10c3065dc4705934d07d7bfe4e0945f6eeccd956294eb2453b499',
  '99ed2eedfb15a241bbaa1af0c518b10dabc2356ebd036ffc77e3b163f316a09a'
];
module.exports = async function mail(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  const fail = status => res.status(status).json({ok:false});
  if (req.method !== 'GET') {
    res.setHeader('Allow','GET');
    return fail(405);
  }
  const site = ['studiohisab.in','www.studiohisab.in'].includes(req.headers.host);
  const override = process.env.MAIL_LINK_SHA256;
  const expected = override !== undefined ? [override] : (site ? ownerDigests : []);
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
  if (!token) return fail(403);
  const actual = Buffer.from(waitlist.digest(token));
  if (!expected.some(hash => /^[a-f0-9]{64}$/.test(hash) &&
      timingSafeEqual(actual, Buffer.from(hash)))) return fail(403);
  const cursor = req.query?.cursor;
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^\d{1,9}$/.test(cursor))) return fail(400);
  try { return res.status(200).json(await waitlist.page(cursor)); }
  catch { return fail(503); }
};
