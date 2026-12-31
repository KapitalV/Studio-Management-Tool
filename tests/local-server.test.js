const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { start } = require('../local-server');
const storage = require('../lib/waitlist');

delete process.env.VERCEL;
delete process.env.BLOB_STORE_ID;
delete process.env.BLOB_READ_WRITE_TOKEN;

function dataFolder(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'studiohisab-http-'));
  process.env.MAIL_DATA_DIR = dir;
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function owner(instance) {
  const shortcut = readFileSync(instance.shortcut, 'utf8');
  const url = new URL(shortcut.split('URL=')[1].trim());
  assert.equal(url.origin, instance.base);
  assert.equal(url.pathname, '/mail');
  return { headers: { Authorization: 'Bearer ' + url.hash.slice(1) } };
}

test('local form, private owner list and database survive a server restart', async t => {
  const dir = dataFolder(t);
  let instance = await start(0);
  try {
    const base = instance.base;
    const auth = owner(instance);
    assert.equal(instance.server.address().address, '127.0.0.1');
    assert.match(await (await fetch(base)).text(), /action="\/api\/notify"/);
    assert.match(await (await fetch(base + '/assets/signup.js')).text(), /setup\("\/api\/notify"\)/);
    assert.equal((await fetch(base + '/api/notify', { method: 'HEAD' })).status, 204);
    assert.equal((await fetch(base + '/api/mail')).status, 403);
    for (const file of ['/signups.sqlite', '/Open%20signups.url', '/lib/waitlist.js', '/.git/config']) {
      assert.equal((await fetch(base + file)).status, 404);
    }
    async function post(email, origin = base) {
      return fetch(base + '/api/notify', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ email, website: '' })
      });
    }
    assert.equal((await post('test@example.invalid', 'https://other.invalid')).status, 403);
    assert.equal((await post('bad address')).status, 400);
    assert.equal((await post('x'.repeat(3000))).status, 413);
    assert.deepEqual(await (await post(' Local.Test+1@Example.invalid ')).json(), { ok: true });
    const first = await (await fetch(base + '/api/mail', auth)).json();
    assert.equal(first.rows.length, 1);
    assert.equal(first.rows[0].email, 'local.test+1@example.invalid');
    assert.equal(new Date(first.rows[0].createdAt).toISOString(), first.rows[0].createdAt);
    await new Promise(resolve => instance.server.close(resolve));

    instance = await start(0);
    assert.equal((await fetch(instance.base + '/api/mail', auth)).status, 403);
    await storage.save(first.rows[0].email);
    const response = await fetch(instance.base + '/api/mail', owner(instance));
    assert.deepEqual(await response.json(), first);
    const db = new DatabaseSync(path.join(dir, 'signups.sqlite'), { readOnly: true });
    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.equal(db.prepare('SELECT count(*) AS n FROM launch_waitlist').get().n, 1);
    } finally { db.close(); }
  } finally {
    await new Promise(resolve => instance.server.close(resolve));
  }
});

test('owner pagination neither repeats nor drops signups', async t => {
  const dir = dataFolder(t);
  await storage.page();
  const db = new DatabaseSync(path.join(dir, 'signups.sqlite'));
  try {
    db.exec('BEGIN');
    const add = db.prepare('INSERT INTO launch_waitlist (email) VALUES (?)');
    for (let i = 0; i <= 1000; i++) add.run('guest' + i + '@example.invalid');
    db.exec('COMMIT');
  } finally { db.close(); }
  const first = await storage.page();
  const last = await storage.page(first.cursor);
  assert.equal(first.rows.length, 1000);
  assert.equal(first.cursor, '1000');
  assert.equal(last.cursor, null);
  assert.deepEqual(last.rows.map(r => r.email), ['guest1000@example.invalid']);
});

test('storage inside the project is refused', async () => {
  process.env.MAIL_DATA_DIR = path.resolve(__dirname, '../assets');
  await assert.rejects(start(0), /outside the project/);
});
