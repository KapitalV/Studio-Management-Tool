const http = require('node:http');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { readFileSync, writeFileSync } = require('node:fs');
const { homedir } = require('node:os');
const path = require('node:path');
const notify = require('./api/notify');
const mail = require('./api/mail');
const waitlist = require('./lib/waitlist');

const host = '127.0.0.1';
const files = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'],
  ['/mail', 'mail.html'], ['/mail.html', 'mail.html'],
  ...['signup.js', 'mail.js', 'style.css', 'mail.css', 'equipment.webp',
      'favicon.svg', 'manrope.woff2'].map(name => ['/assets/' + name, 'assets/' + name])
]);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.webp': 'image/webp'
};

async function serve(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'");
  const authority = host + ':' + req.socket.localPort;
  if (req.headers.host !== authority ||
      (req.headers.origin && req.headers.origin !== 'http://' + authority)) {
    return res.writeHead(403).end();
  }
  const url = new URL(req.url, 'http://' + authority);
  if (url.pathname === '/api/notify' || url.pathname === '/api/mail') {
    res.status = code => { res.statusCode = code; return res; };
    res.json = data => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
    };
    if (url.pathname === '/api/mail') {
      req.query = Object.fromEntries(url.searchParams);
      return mail(req, res);
    }
    // Only the socket identifies the local client. Never trust proxy headers.
    delete req.headers['x-vercel-forwarded-for'];
    if (req.method === 'POST') {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 2048) return res.status(413).json({ ok: false });
        chunks.push(chunk);
      }
      req.body = Buffer.concat(chunks).toString('utf8');
    }
    return notify(req, res);
  }
  const file = files.get(url.pathname);
  if (!file) return res.writeHead(404).end();
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  res.setHeader('Content-Type', types[path.extname(file)]);
  res.end(readFileSync(path.join(__dirname, file)));
}

async function start(port = 4318) {
  if (process.env.VERCEL) throw Error('Local server cannot run on Vercel');
  process.env.MAIL_DATA_DIR ||= path.join(process.env.LOCALAPPDATA ||
    path.join(homedir(), '.local', 'share'), 'StudioHisab');
  const dir = path.resolve(process.env.MAIL_DATA_DIR);
  const key = randomBytes(32).toString('hex');
  process.env.MAIL_LINK_SHA256 = waitlist.digest(key);
  await waitlist.page(); // Create or migrate the database before accepting submissions.
  const server = http.createServer((req, res) => {
    serve(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  server.listen(port, host);
  await once(server, 'listening');
  const base = 'http://' + host + ':' + server.address().port;
  const shortcut = path.join(dir, 'Open signups.url');
  try {
    writeFileSync(shortcut, '[InternetShortcut]\r\nURL=' + base + '/mail#' + key + '\r\n',
      { mode: 0o600 });
  } catch (err) {
    server.close();
    throw err;
  }
  return { server, base, shortcut };
}

if (require.main === module) {
  start().then(({ base, shortcut }) => {
    console.log('Local signup form:', base);
    console.log('Open your private list using:', shortcut);
    console.log('Press Ctrl+C to stop the server.');
  }).catch(err => {
    console.error('Could not start StudioHisab:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { start };
