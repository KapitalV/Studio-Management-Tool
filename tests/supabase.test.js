const test = require('node:test');
const assert = require('node:assert/strict');
delete process.env.STUDIOHISAB_SUPABASE_REF;
const cloud = require('../lib/supabase');
const storage = require('../lib/waitlist');
const notify = require('../api/notify');

const ref = 'x'.repeat(20);
const url = 'https://' + ref + '.supabase.co';
const endpoint = url + '/functions/v1/studiohisab-signups';

test('default deployment uses the selected Tokyo Edge Function as both audience and destination', async () => {
  const target = 'https://seysvzamzwpfqyeewlbx.supabase.co/functions/v1/studiohisab-signups';
  const store = cloud.createStore(undefined, async ({ audience }) => {
    assert.equal(audience, target);
    return 'test-token';
  }, async (destination, options) => {
    assert.equal(destination, target);
    assert.equal(JSON.parse(options.body).operation, 'ready');
    return Response.json({ ok: true });
  });
  assert.equal(await store.ready(), true);
});

test('production form and owner page use Supabase, never a local disk or Blob fallback', async t => {
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'production';
  process.env.BLOB_STORE_ID = 'unused';
  process.env.MAIL_DATA_DIR = __dirname;
  const save = t.mock.method(cloud, 'save', async () => {});
  t.mock.method(cloud, 'page', async offset => ({ rows: [], cursor: String(offset) }));
  t.mock.method(cloud, 'ready', async () => true);
  t.mock.method(console, 'error', () => {});
  const res = {
    setHeader() {}, end() {}, status(code) { this.code = code; return this; },
    json(body) { this.body = body; }
  };
  const req = { method: 'POST', headers: { 'content-type': 'application/json' },
    body: { email: ' Sample@Example.invalid ' } };
  await notify({ method: 'HEAD' }, res);
  assert.equal(res.code, 204);
  await notify(req, res);
  assert.equal(res.code, 200);
  assert.deepEqual(save.mock.calls[0].arguments, ['sample@example.invalid']);
  assert.equal((await storage.page('500')).cursor, '500');
  save.mock.mockImplementation(async () => { throw Error('offline'); });
  await notify(req, res);
  assert.equal(res.code, 503);
  assert.deepEqual(res.body, { ok: false });
  process.env.VERCEL_ENV = 'preview';
  delete process.env.BLOB_STORE_ID;
  assert.equal(await storage.ready(), false);
});

test('Edge Function checks identity before touching any database credentials', async () => {
  const { handle } = await import('../supabase/functions/studiohisab-signups/handler.mjs');
  let touched = false;
  const services = {
    url, verify() { throw Error('invalid identity'); },
    secret() { touched = true; }, send() { touched = true; }
  };
  const request = token => new Request(endpoint, {
    method: 'POST', headers: token ? { Authorization: 'Bearer ' + token } : {},
    body: JSON.stringify({ operation: 'page', offset: 0 })
  });
  assert.equal((await handle(request(), services)).status, 401);
  assert.equal((await handle(request('wrong'), services)).status, 403);
  assert.equal(touched, false);
});

test('production integration preserves signup time, handles duplicates and hides database errors', async () => {
  const { handle } = await import('../supabase/functions/studiohisab-signups/handler.mjs');
  const records = new Map();
  let fail = false;
  const services = {
    url, secret: () => 'sb_secret_test',
    verify(token) { assert.equal(token, 'production-test-token'); },
    async send(target, options) {
      assert.equal(options.headers.apikey, 'sb_secret_test');
      assert.equal(options.redirect, 'error');
      assert.equal(new URL(target).pathname, '/rest/v1/studiohisab_signups');
      if (fail) return new Response('private details', { status: 500 });
      if (options.method === 'HEAD') return new Response(null, { status: 200 });
      if (options.method === 'POST') {
        assert.equal(options.headers.Prefer, 'resolution=ignore-duplicates,return=minimal');
        const { email } = JSON.parse(options.body);
        records.set(email, { email, signed_up_utc: '2026-12-31T12:00:00+00:00' });
        return new Response(null, { status: 201 });
      }
      return Response.json([...records.values()]);
    }
  };
  const store = cloud.createStore(ref, async ({ audience }) => {
    assert.equal(audience, endpoint);
    return 'production-test-token';
  }, (target, options) => {
    assert.equal(target, endpoint);
    assert.equal(options.redirect, 'error');
    return handle(new Request(target, options), services);
  });
  const email = 'test+cloud@example.invalid';
  assert.equal(await store.ready(), true);
  await store.save(email);
  await store.save(email);
  assert.deepEqual(await store.page(0), {
    rows: [{ email, createdAt: '2026-12-31T12:00:00.000Z' }], cursor: null
  });
  fail = true;
  await assert.rejects(store.save(email), /Signup store unavailable/);
  await assert.rejects(store.ready(), /Signup store unavailable/);
  await assert.rejects(store.page(0), /Signup store unavailable/);
});
