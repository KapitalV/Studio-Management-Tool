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

async function view(password = '', cursor) {
  const authorization = 'Basic ' + Buffer.from('owner:' + password).toString('base64');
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
  delete process.env.MAIL_ADMIN_PASSWORD;
  assert.equal((await view()).code,503);
  const secret = randomBytes(20).toString('hex');
  process.env.MAIL_ADMIN_PASSWORD = secret;
  for (const password of ['', 'bad']) {
    const result = await view(password);
    assert.equal(result.code,401);
    assert.deepEqual(result.data,{ok:false});
  }
  const result = await view(secret);
  assert.equal(result.code,200);
  assert.deepEqual(result.data.rows,[first]);
  for(let i=0;i<51;i++) await storage.save('guest'+i+'@example.invalid');
  const a = await view(secret);
  const b = await view(secret,a.data.cursor);
  assert.equal(a.data.rows.length,50);
  assert.equal(b.data.rows.length,2);
  assert.equal(b.data.cursor,null);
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
