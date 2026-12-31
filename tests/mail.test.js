const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const mail = require('../api/mail');
const store = require('../lib/waitlist');

test('owner access is checked before reading Supabase, including on subsequent pages', async t => {
  const secret = randomBytes(32).toString('hex');
  process.env.MAIL_LINK_SHA256 = store.digest(secret);
  const page = t.mock.method(store, 'page', async () => ({ rows: [], cursor: null }));
  async function call(authorization, cursor, method = 'GET') {
    const res = {
      headers: {}, setHeader(k,v) { this.headers[k]=v; },
      status(code) { this.code = code; return this; }, json(data) { this.data = data; }
    };
    await mail({ method, headers: { host: 'www.studiohisab.in', authorization },
      query: { cursor, key: secret } }, res);
    assert.equal(res.headers['Cache-Control'], 'private, no-store');
    assert.match(res.headers['X-Robots-Tag'], /noindex/);
    return res;
  }
  for (const header of [undefined, 'Bearer bad', 'Bearer ' + '0'.repeat(64), 'Basic ' + secret]) {
    const result = await call(header, '500');
    assert.equal(result.code, 403);
    assert.deepEqual(result.data, { ok: false });
  }
  const owner = 'Bearer ' + secret;
  assert.equal((await call(owner, '10x')).code, 400);
  assert.equal((await call(owner, '500', 'POST')).code, 405);
  assert.equal(page.mock.calls.length, 0);
  assert.equal((await call(owner, '500')).code, 200);
  assert.deepEqual(page.mock.calls[0].arguments, ['500']);
  process.env.MAIL_LINK_SHA256 = store.digest('new key');
  assert.equal((await call(owner)).code, 403);
  assert.equal(page.mock.calls.length, 1);
});
