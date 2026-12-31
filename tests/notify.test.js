const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/notify.js");

async function submit(body, overrides = {}) {
  const req = {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "unrelated" },
    body,
    ...overrides
  };
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.data = data; }
  };
  await handler(req, res);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.deepEqual(res.data, { ok: res.statusCode === 200 });
  return res.statusCode;
}

const mail = require("../api/mail.js");
const storage = require("../lib/waitlist");
const { mkdtempSync, rmSync, readdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { randomBytes } = require("node:crypto");
delete process.env.VERCEL;
delete process.env.VERCEL_ENV;
delete process.env.BLOB_STORE_ID;
delete process.env.BLOB_READ_WRITE_TOKEN;
const dir = mkdtempSync(tmpdir() + "/studiohisab-");
process.env.MAIL_DATA_DIR = dir;
test.after(() => rmSync(dir, {recursive:true, force:true}));
test("reject invalid, multiple, header-injected and cross-site recipients before storage", async t => {
  const save = t.mock.method(storage, "save", async () => {});
  const body = { email: "signup-test@example.invalid" };
  assert.equal(await submit(body, {method:"GET"}), 405);
  for (const email of ["incomplete", "x@y.co\r\nBcc: x@y.com", "a@x.in,b@x.in", "..@x.in", "a@-foo.com", "a@x..in"]) {
    assert.equal(await submit({email}), 400);
  }
  assert.equal(await submit({ ...body, website: "spam" }), 400);
  assert.equal(await submit("malformed"), 400);
  assert.equal(await submit(body, {headers:{"content-type":"application/json","sec-fetch-site":"cross-site"}}), 403);
  assert.equal(await submit(body, {headers:{"content-type":"application/json","content-length":"3000"}}), 413);
  assert.equal(save.mock.calls.length, 0);
});

async function view(key = '', cursor) {
  const authorization = 'Bearer ' + key;
  const res = {
    headers:{}, setHeader(k,v){this.headers[k]=v;},
    status(code){this.code=code;return this;}, json(data){this.data=data;}
  };
  await mail({method:'GET', headers:{authorization},query:{cursor}},res);
  assert.match(res.headers['Cache-Control'], /no-store/);
  return res;
}

test("record locally, deduplicate, and show data only to owner", async () => {
  const email = "visitor+1@example.invalid";
  assert.equal(await submit({email:"  Visitor+1@Example.invalid "}),200);
  const first = (await storage.page()).rows[0];
  assert.equal(first.email,email);
  assert.equal(await submit({email}),200);
  assert.equal(readdirSync(dir).length,1);
  assert.ok(!readdirSync(dir)[0].includes('@'));
  assert.deepEqual(readdirSync(dir), ['signups.sqlite']);
  const db = new (require('node:sqlite').DatabaseSync)(dir+'/signups.sqlite', { readOnly:true });
  try {
    const rows = db.prepare('SELECT email, signed_up_utc AS createdAt FROM launch_waitlist').all();
    assert.deepEqual(rows.map(row => ({...row})), [first]);
  } finally { db.close(); }
  const secret = randomBytes(32).toString('hex');
  process.env.MAIL_LINK_SHA256 = storage.digest(secret);
  for (const key of ['', 'bad', '0'.repeat(64)]) {
    const result = await view(key);
    assert.equal(result.code,403);
    assert.deepEqual(result.data,{ok:false});
  }
  assert.deepEqual((await view(secret)).data.rows,[first]);
  assert.equal((await view(secret,'-1')).code,400);
  await Promise.all(Array.from({length:18},(_,i)=>storage.save('guest'+(i%12)+'@example.invalid')));
  assert.equal((await view(secret)).data.rows.length,13);
  for (const prefix of ['+',"'","=","-"]) {
    const value = prefix+'test@example.invalid';
    assert.equal(await submit({email:value}),200);
    assert.equal((await storage.page()).rows.at(-1).email,value);
  }
});

test('import previous records and preserve damaged files', async () => {
  const fs = require('node:fs');
  const folder = mkdtempSync(tmpdir()+'/studio-import-');
  process.env.MAIL_DATA_DIR = folder;
  try {
    const email = 'old@example.invalid';
    const row = {email,createdAt:new Date(0).toISOString()};
    fs.writeFileSync(folder+'/'+storage.digest(email)+'.json',JSON.stringify(row));
    await storage.save(email);
    assert.deepEqual((await storage.page()).rows,[row]);
    // Changes to the old backup must not overwrite or repopulate the new DB.
    fs.writeFileSync(folder+'/signups.csv','partial');
    assert.deepEqual((await storage.page()).rows,[row]);
    const fresh = folder+'/migration';
    fs.mkdirSync(fresh);
    process.env.MAIL_DATA_DIR = fresh;
    fs.writeFileSync(fresh+'/signups.csv','partial');
    await assert.rejects(storage.save('new@example.invalid'));
    assert.equal(fs.readFileSync(fresh+'/signups.csv','utf8'),'partial');
    const csv = 'Email,Signed up (UTC)\r\n"\'+old@example.invalid","'+row.createdAt+'"\r\n';
    fs.writeFileSync(fresh+'/signups.csv', csv);
    await Promise.all([storage.save('+OLD@example.invalid'), storage.save('+old@example.invalid')]);
    assert.deepEqual((await storage.page()).rows,[{...row,email:'+old@example.invalid'}]);
    assert.equal(fs.readFileSync(fresh+'/signups.csv','utf8'),csv);
  } finally {
    process.env.MAIL_DATA_DIR = dir;
    rmSync(folder,{force:true,recursive:true});
  }
});

test('Vercel CSV uses private conditional writes and retries collisions', async t => {
  const blob = require('@vercel/blob');
  process.env.VERCEL = '1';
  process.env.BLOB_STORE_ID = 'mock';
  let version = 0, body;
  t.mock.method(blob,'list',async()=>({blobs:[]}));
  t.mock.method(blob,'get',async(path,options)=>{
    assert.equal(path,'studiohisab/signups.csv');
    assert.deepEqual(options,{access:'private',useCache:false});
    return version ? {statusCode:200,blob:{etag:String(version)},stream:new Response(body).body} : null;
  });
  t.mock.method(blob,'put',async(path,data,options)=>{
    assert.equal(options.access,'private');
    assert.match(options.contentType,/text\/csv/);
    if (version && !options.ifMatch && options.allowOverwrite === false) throw Error('Exists');
    if (version && options.ifMatch !== String(version)) throw new blob.BlobPreconditionFailedError();
    if (!version) assert.equal(options.allowOverwrite,false);
    body = data;
    version++;
  });
  try {
    await Promise.all(['a','b','c','b'].map(n=>storage.save(n+'@example.invalid')));
    assert.equal(version,3);
    await Promise.all(['d','e'].map(n=>storage.save(n+'@example.invalid')));
    assert.equal(version,5);
    assert.equal((await storage.page()).rows.length,5);
  } finally {
    delete process.env.VERCEL;
    delete process.env.BLOB_STORE_ID;
  }
});

test("Vercel never reports success for unconfigured storage or uses temporary disk", async t => {
  t.mock.method(console,"error",()=>{});
  process.env.VERCEL='1';
  try {
    assert.equal(storage.configured(),false);
    assert.equal(await submit({email:'lost@example.invalid'}),503);
  } finally { delete process.env.VERCEL; }
});

test("limit repeated attempts", async t => {
  t.mock.method(storage,'save',async()=>{});
  const req = {headers:{"content-type":"application/json","x-vercel-forwarded-for":"192.0.2.1"}};
  for(let i=0;i<6;i++) assert.equal(await submit({email:"limit"+i+"@example.invalid"},req),i===5?429:200);
});
