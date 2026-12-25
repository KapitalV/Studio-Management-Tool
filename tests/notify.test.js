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

const nodemailer = require("nodemailer");
const mailbox = "support@studiohisab.in";
function stub(t, sendMail = async message => ({ accepted: [message.to.address] })) {
  process.env.SMTP_PASS = "local-test-only";
  const transport = { sendMail: t.mock.fn(sendMail), close: t.mock.fn() };
  const create = t.mock.method(nodemailer, "createTransport", () => transport);
  return { ...transport, create };
}

test("reject invalid, multiple, header-injected and cross-site recipients before SMTP", async t => {
  const { create } = stub(t);
  const body = { email: "signup-test@example.invalid" };
  assert.equal(await submit(body, {method:"GET"}), 405);
  for (const email of ["incomplete", "x@y.co\r\nBcc: x@y.com", "a@x.in,b@x.in", "..@x.in", "a@-foo.com", "a@x..in"]) {
    assert.equal(await submit({email}), 400);
  }
  assert.equal(await submit({ ...body, website: "spam" }), 400);
  assert.equal(await submit("malformed"), 400);
  assert.equal(await submit(body, {headers:{"content-type":"application/json","sec-fetch-site":"cross-site"}}), 403);
  assert.equal(await submit(body, {headers:{"content-type":"application/json","content-length":"3000"}}), 413);
  assert.equal(create.mock.calls.length, 0);
});

test("unconfigured deployments report unavailable without sending", async t => {
  const { create } = stub(t);
  delete process.env.SMTP_PASS;
  assert.equal(await submit({email:"visitor@example.invalid"}), 503);
  assert.equal(create.mock.calls.length, 0);
});

test("record first, then send only the fixed confirmation, coalescing duplicate submissions", async t => {
  const { create, sendMail, close } = stub(t);
  const body = { email: "  Visitor+Test@Example.invalid ", to: "ignored@example.invalid", subject: "untrusted" };
  const results = await Promise.all([submit(body), submit(body), submit(body)]);
  assert.deepEqual(results, [200, 200, 200]);
  assert.equal(create.mock.calls.length, 1);
  const options = create.mock.calls[0].arguments[0];
  assert.equal(options.host, "smtpout.secureserver.net");
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.equal(options.auth.user, mailbox);
  assert.equal(sendMail.mock.calls.length, 2);
  const [record, receipt] = sendMail.mock.calls.map(call => call.arguments[0]);
  assert.equal(record.to.address, mailbox);
  assert.match(record.text, /visitor\+test@example.invalid/);
  assert.equal(receipt.to.address, "visitor+test@example.invalid");
  assert.equal(receipt.from.address, mailbox);
  assert.match(receipt.text, /recorded your email/);
  assert.match(receipt.html, /StudioHisab/);
  assert.doesNotMatch(JSON.stringify([record, receipt]), /untrusted|ignored|local-test-only/);
  assert.equal(close.mock.calls.length, 1);
});

test("failed authentication or rejected record never triggers confirmation and permits retry", async t => {
  const { sendMail } = stub(t, async () => { throw Object.assign(Error("redacted"), {code:"EAUTH"}); });
  t.mock.method(console, "error", () => {});
  const body = {email:"retry@example.invalid"};
  assert.equal(await submit(body), 503);
  sendMail.mock.mockImplementation(async () => ({accepted:[]}));
  assert.equal(await submit(body), 503);
  assert.equal(sendMail.mock.calls.length, 2);
  sendMail.mock.mockImplementation(async msg => ({accepted:[msg.to.address]}));
  assert.equal(await submit(body), 200);
  assert.equal(sendMail.mock.calls.length, 4);
});

test("a rejected confirmation doesn't lose the signup or repeat delivery", async t => {
  const { sendMail } = stub(t, async msg => {
    if (msg.to.address !== mailbox) throw Error("refused");
    return {accepted:[mailbox]};
  });
  t.mock.method(console, "warn", () => {});
  const body = {email:"receipt@example.invalid"};
  assert.equal(await submit(body), 200);
  assert.equal(await submit(body), 200);
  assert.equal(sendMail.mock.calls.length, 2);
});

test("limit repeated submissions from one address", async t => {
  const { sendMail } = stub(t);
  const req = {headers:{"content-type":"application/json","x-vercel-forwarded-for":"192.0.2.1"}};
  for (let i = 0; i < 6; i++) {
    assert.equal(await submit({email:"limit"+i+"@example.invalid"},req), i === 5 ? 429 : 200);
  }
  assert.equal(sendMail.mock.calls.length, 10);
});
